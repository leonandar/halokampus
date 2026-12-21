import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN, CP, CP2, LOW_CONFIDENCE, PASSWORD, STAFF, createHarness, type Harness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => h?.close());
beforeEach(async () => h.reset());

const db = () => h.ctx.db;
const idOf = async (email: string) => (await db().user.findUniqueOrThrow({ where: { email } })).id;
const loginStatus = async (email: string, password = PASSWORD) => (await h.http.post("/api/auth/login").send({ email, password })).status;
const auditActions = async (resourceId: string) => (await db().auditLog.findMany({ where: { resourceType: "user", resourceId }, orderBy: { seq: "asc" } })).map((a) => a.action);

describe("FR-42 user management (Admin TI)", () => {
  it("lists users with status, sessions and open tickets; only admin may manage", async () => {
    const admin = await h.login(ADMIN);
    await h.login(CP);
    const r = await admin.get("/api/admin/users");
    expect(r.status).toBe(200);
    expect(r.body.minPassword).toBe(10);
    const cp = r.body.items.find((u: any) => u.email === CP);
    expect(cp).toMatchObject({ roleCode: "cp", active: true, locked: false, openTickets: 0 });
    expect(cp.activeSessions).toBeGreaterThanOrEqual(1);
    const staff = await h.login(STAFF);
    expect((await staff.get("/api/admin/users")).status).toBe(403);
    expect((await staff.post(`/api/admin/users/${cp.id}/unlock`)).status).toBe(403);
  });

  it("creates a user, rejects a duplicate email and a short password", async () => {
    const admin = await h.login(ADMIN);
    const ok = await admin.post("/api/admin/users", { email: "Baru@Kampus.ac.id", name: "Petugas Baru", role: "staff", password: "SandiAwal-2026" });
    expect(ok.status).toBe(200);
    expect(await loginStatus("baru@kampus.ac.id", "SandiAwal-2026")).toBe(200);
    expect((await admin.post("/api/admin/users", { email: "baru@kampus.ac.id", name: "X", role: "cp", password: "SandiAwal-2026" })).body.error).toBe("email_taken");
    expect((await admin.post("/api/admin/users", { email: "lain@kampus.ac.id", name: "X", role: "cp", password: "pendek" })).body.error).toBe("weak_password");
    expect((await admin.post("/api/admin/users", { email: "lain@kampus.ac.id", name: "X", role: "superuser", password: "SandiAwal-2026" })).body.error).toBe("invalid_role");
  });

  it("changing a role ends the user's sessions and returns their claimed ticket to the queue", async () => {
    const c = await h.customer();
    await c.ask(LOW_CONFIDENCE);
    const t = await db().ticket.findFirstOrThrow({ orderBy: { number: "desc" } });
    const cp = await h.login(CP);
    await cp.post("/api/presence", { status: "online" });
    expect((await cp.post(`/api/tickets/${t.id}/claim`)).status).toBe(200);
    const admin = await h.login(ADMIN);
    const r = await admin.post(`/api/admin/users/${cp.userId}`, { name: "CP Satu (Staf)", role: "staff" });
    expect(r.body).toMatchObject({ ok: true, changed: true, releasedTickets: 1 });
    expect((await db().ticket.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("T2_WAITING");
    expect((await cp.get("/api/auth/me")).status).toBe(401);
    expect((await db().user.findUniqueOrThrow({ where: { id: cp.userId } })).roleCode).toBe("staff");
    expect(await auditActions(cp.userId)).toContain("user.role_change");
  });

  it("deactivating ends sessions and blocks login; reactivating restores it", async () => {
    const admin = await h.login(ADMIN);
    const cp2 = await h.login(CP2);
    expect((await admin.post(`/api/admin/users/${cp2.userId}/active`, { active: false })).status).toBe(200);
    expect((await cp2.get("/api/auth/me")).status).toBe(401);
    expect(await loginStatus(CP2)).not.toBe(200);
    expect((await admin.post(`/api/admin/users/${cp2.userId}/active`, { active: true })).status).toBe(200);
    expect(await loginStatus(CP2)).toBe(200);
  });

  it("deactivating a staff member returns their Tier-3 ticket to the staff queue", async () => {
    const c = await h.customer();
    await c.ask("Pembayaran saya gagal tapi saldo sudah terpotong");
    const t = await db().ticket.findFirstOrThrow({ orderBy: { number: "desc" } });
    expect(t.status).toBe("T3_WAITING");
    const staff = await h.login(STAFF);
    await staff.post("/api/presence", { status: "online" });
    expect((await staff.post(`/api/tickets/${t.id}/claim`)).status).toBe(200);
    const admin = await h.login(ADMIN);
    expect((await admin.post(`/api/admin/users/${staff.userId}/active`, { active: false })).body.releasedTickets).toBe(1);
    const after = await db().ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(after).toMatchObject({ status: "T3_WAITING", assignedUserId: null });
  });

  it("resets a password (ending sessions and unlocking), unlocks, resets 2FA, revokes sessions", async () => {
    const admin = await h.login(ADMIN);
    const cpId = await idOf(CP);
    for (let i = 0; i < 5; i++) await h.http.post("/api/auth/login").send({ email: CP, password: "salah" });
    expect(await loginStatus(CP)).toBe(423);
    expect((await admin.get("/api/admin/users")).body.items.find((u: any) => u.id === cpId).locked).toBe(true);
    expect((await admin.post(`/api/admin/users/${cpId}/unlock`)).status).toBe(200);
    expect(await loginStatus(CP)).toBe(200);

    const cp = await h.login(CP);
    expect((await admin.post(`/api/admin/users/${cpId}/password`, { password: "pendek" })).body.error).toBe("weak_password");
    expect((await admin.post(`/api/admin/users/${cpId}/password`, { password: "SandiBaru-2026x" })).status).toBe(200);
    expect((await cp.get("/api/auth/me")).status).toBe(401);
    expect(await loginStatus(CP)).toBe(401);
    expect(await loginStatus(CP, "SandiBaru-2026x")).toBe(200);

    await db().user.update({ where: { id: cpId }, data: { totpEnabled: true, totpSecretEnc: "x" } });
    expect((await admin.post(`/api/admin/users/${cpId}/reset-2fa`)).body.changed).toBe(true);
    expect((await db().user.findUniqueOrThrow({ where: { id: cpId } })).totpEnabled).toBe(false);

    await h.http.post("/api/auth/login").send({ email: CP, password: "SandiBaru-2026x" });
    const rv = await admin.post(`/api/admin/users/${cpId}/sessions/revoke`);
    expect(rv.body.endedSessions).toBeGreaterThanOrEqual(1);
    expect(await auditActions(cpId)).toEqual(expect.arrayContaining(["user.unlock", "user.password_reset", "user.2fa_reset", "user.sessions_revoke"]));
    // Audit details never carry the password itself.
    const rows = await db().auditLog.findMany({ where: { resourceId: cpId } });
    expect(JSON.stringify(rows.map((r) => r.detail))).not.toContain("SandiBaru");
  });

  it("protects the admin's own account and the last active admin", async () => {
    const admin = await h.login(ADMIN);
    expect((await admin.post(`/api/admin/users/${admin.userId}/active`, { active: false })).body.error).toBe("self_deactivate");
    expect((await admin.post(`/api/admin/users/${admin.userId}`, { role: "staff" })).body.error).toBe("self_role");
    expect((await admin.post(`/api/admin/users/${admin.userId}/sessions/revoke`)).body.error).toBe("self_sessions");
    // Defence in depth: even a request that is not from the admin themself cannot remove the last active admin.
    const svc = await import("../src/services/users.js");
    const other = { id: await idOf(STAFF), role: "admin" as const };
    await expect(svc.setUserActive(h.ctx, other, admin.userId, false)).rejects.toMatchObject({ code: "last_admin" });
    await expect(svc.updateUser(h.ctx, other, admin.userId, { role: "staff" })).rejects.toMatchObject({ code: "last_admin" });
    // With a second admin it is allowed.
    await admin.post("/api/admin/users", { email: "admin2@kampus.ac.id", name: "Admin Dua", role: "admin", password: "SandiAdmin-2026" });
    const admin2Id = await idOf("admin2@kampus.ac.id");
    expect((await admin.post(`/api/admin/users/${admin2Id}/active`, { active: false })).status).toBe(200);
    expect((await admin.post("/api/admin/users/00000000-0000-0000-0000-000000000000/unlock")).status).toBe(404);
  });
});
