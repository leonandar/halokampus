import { hash } from "@node-rs/argon2";
import { ROLES, type Role } from "@hk/shared";
import type { Ctx } from "../context.js";
import { HttpError } from "../http/auth.js";
import { appendAudit, appendEvent } from "./ledger.js";
import { releaseTicket } from "./governance.js";

/** User management for Admin TI (FR-42). Admin never sees conversations, only accounts. */

export const MIN_PASSWORD = 10;
type Actor = { id: string; role: Role };

function assertRole(role: unknown): Role {
  if (!(ROLES as readonly string[]).includes(String(role))) throw new HttpError(400, "invalid_role", "Peran tidak dikenal");
  return role as Role;
}
function assertPassword(pw: unknown): string {
  const p = String(pw ?? "");
  if (p.length < MIN_PASSWORD) throw new HttpError(400, "weak_password", `Kata sandi minimal ${MIN_PASSWORD} karakter`);
  return p;
}
async function getUser(ctx: Ctx, id: string) {
  const u = await ctx.db.user.findUnique({ where: { id } });
  if (!u) throw new HttpError(404, "not_found", "Pengguna tidak ditemukan");
  return u;
}
/** The last active admin cannot be deactivated or moved to another role: nobody could manage accounts afterwards. */
async function assertNotLastAdmin(ctx: Ctx, user: { id: string; roleCode: string; active: boolean }) {
  if (user.roleCode !== "admin" || !user.active) return;
  const others = await ctx.db.user.count({ where: { roleCode: "admin", active: true, id: { not: user.id } } });
  if (others === 0) throw new HttpError(409, "last_admin", "Tidak dapat dilakukan: ini satu-satunya Admin TI yang aktif");
}
async function audit(ctx: Ctx, actor: Actor, action: string, userId: string, detail?: Record<string, unknown>) {
  await appendAudit(ctx.db, { at: ctx.clock.now(), actorType: "user", actorId: actor.id, actorRole: actor.role, action, resourceType: "user", resourceId: userId, detail });
}
async function endSessions(ctx: Ctx, userId: string): Promise<number> {
  return (await ctx.db.staffSession.deleteMany({ where: { userId } })).count;
}

/**
 * Tickets a user is still handling go back to their queue, so a deactivated or re-roled
 * account does not leave applicants waiting on nobody. Returns how many were released.
 */
async function releaseOpenTickets(ctx: Ctx, userId: string, actor: Actor, reason: string): Promise<number> {
  const open = await ctx.db.ticketAssignment.findMany({ where: { userId, releasedAt: null }, include: { ticket: true } });
  let n = 0;
  for (const a of open) {
    const t = a.ticket;
    if (t.status === "T2_ACTIVE") {
      await releaseTicket(ctx, t.id, actor, reason);
      n++;
    } else if (t.status === "T3_ACTIVE") {
      const now = ctx.clock.now();
      await ctx.db.ticketAssignment.update({ where: { id: a.id }, data: { releasedAt: now } });
      await appendEvent(ctx.db, { occurredAt: now, type: "handling_ended", ticketId: t.id, tier: "T3", category: t.category, channel: t.lastChannelCode, actorType: "staff", actorId: userId, payload: { by: "release" }, isDummy: t.isDummy });
      await ctx.db.ticket.update({ where: { id: t.id }, data: { status: "T3_WAITING", assignedUserId: null } });
      await appendEvent(ctx.db, { occurredAt: now, type: "ticket_returned", ticketId: t.id, tier: "T3", category: t.category, channel: t.lastChannelCode, actorType: actor.role, actorId: actor.id, payload: { to: "queue" }, isDummy: t.isDummy });
      await appendAudit(ctx.db, { at: now, actorType: "user", actorId: actor.id, actorRole: actor.role, action: "ticket.release", resourceType: "ticket", resourceId: t.id, detail: { reason, fromUser: userId } });
      ctx.realtime.toStaff("queue.update", { ticketId: t.id, status: "T3_WAITING" });
      n++;
    } else {
      // Assignment left over on a ticket that already moved on: just close it.
      await ctx.db.ticketAssignment.update({ where: { id: a.id }, data: { releasedAt: ctx.clock.now() } });
    }
  }
  return n;
}

export async function listUsers(ctx: Ctx) {
  const now = ctx.clock.now();
  const users = await ctx.db.user.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, email: true, name: true, roleCode: true, active: true, totpEnabled: true, presence: true, isDummy: true, failedLogins: true, lockedUntil: true, createdAt: true },
  });
  const sessions = await ctx.db.staffSession.groupBy({ by: ["userId"], where: { expiresAt: { gt: now } }, _count: { _all: true } });
  const tickets = await ctx.db.ticketAssignment.groupBy({ by: ["userId"], where: { releasedAt: null }, _count: { _all: true } });
  const sCount = new Map(sessions.map((s) => [s.userId, s._count._all]));
  const tCount = new Map(tickets.map((t) => [t.userId, t._count._all]));
  return users.map((u) => ({
    ...u,
    locked: Boolean(u.lockedUntil && u.lockedUntil > now),
    lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
    activeSessions: sCount.get(u.id) ?? 0,
    openTickets: tCount.get(u.id) ?? 0,
  }));
}

export async function createUser(ctx: Ctx, actor: Actor, b: { email?: string; name?: string; role?: string; password?: string }) {
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "invalid_email", "Email tidak valid");
  const role = assertRole(b.role);
  const password = assertPassword(b.password);
  const name = String(b.name ?? "").trim() || email;
  if (await ctx.db.user.findUnique({ where: { email } })) throw new HttpError(409, "email_taken", "Email sudah dipakai pengguna lain");
  const user = await ctx.db.user.create({ data: { email, name, roleCode: role, passwordHash: await hash(password) } });
  await audit(ctx, actor, "user.create", user.id, { role });
  return { id: user.id };
}

export async function updateUser(ctx: Ctx, actor: Actor, id: string, b: { name?: string; role?: string }) {
  const user = await getUser(ctx, id);
  const data: { name?: string; roleCode?: Role } = {};
  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name) throw new HttpError(400, "invalid_name", "Nama wajib diisi");
    if (name !== user.name) data.name = name;
  }
  let released = 0;
  if (b.role !== undefined) {
    const role = assertRole(b.role);
    if (role !== user.roleCode) {
      if (id === actor.id) throw new HttpError(409, "self_role", "Anda tidak dapat mengubah peran akun sendiri");
      await assertNotLastAdmin(ctx, user);
      data.roleCode = role;
    }
  }
  if (!Object.keys(data).length) return { ok: true, changed: false };
  await ctx.db.user.update({ where: { id }, data });
  if (data.roleCode) {
    // Permissions come from the role: open sessions and claimed tickets must not outlive it.
    await endSessions(ctx, id);
    released = await releaseOpenTickets(ctx, id, actor, "Peran petugas diubah oleh Admin TI");
  }
  await audit(ctx, actor, data.roleCode ? "user.role_change" : "user.update", id, { ...(data.roleCode ? { from: user.roleCode, to: data.roleCode } : {}), ...(data.name ? { nameChanged: true } : {}), releasedTickets: released });
  return { ok: true, changed: true, releasedTickets: released };
}

export async function setUserActive(ctx: Ctx, actor: Actor, id: string, active: boolean) {
  const user = await getUser(ctx, id);
  if (!active && id === actor.id) throw new HttpError(409, "self_deactivate", "Anda tidak dapat menonaktifkan akun sendiri");
  if (!active) await assertNotLastAdmin(ctx, user);
  await ctx.db.user.update({ where: { id }, data: { active, ...(active ? { failedLogins: 0, lockedUntil: null } : { presence: "offline" }) } });
  let released = 0;
  if (!active) {
    await endSessions(ctx, id);
    released = await releaseOpenTickets(ctx, id, actor, "Akun petugas dinonaktifkan oleh Admin TI");
  }
  await audit(ctx, actor, active ? "user.activate" : "user.deactivate", id, { releasedTickets: released });
  return { ok: true, releasedTickets: released };
}

export async function resetUserPassword(ctx: Ctx, actor: Actor, id: string, password: unknown) {
  await getUser(ctx, id);
  const pw = assertPassword(password);
  await ctx.db.user.update({ where: { id }, data: { passwordHash: await hash(pw), failedLogins: 0, lockedUntil: null } });
  const ended = id === actor.id ? 0 : await endSessions(ctx, id);
  await audit(ctx, actor, "user.password_reset", id, { endedSessions: ended });
  return { ok: true };
}

export async function unlockUser(ctx: Ctx, actor: Actor, id: string) {
  await getUser(ctx, id);
  await ctx.db.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
  await audit(ctx, actor, "user.unlock", id);
  return { ok: true };
}

export async function resetUserTwoFactor(ctx: Ctx, actor: Actor, id: string) {
  const user = await getUser(ctx, id);
  if (!user.totpEnabled && !user.totpSecretEnc) return { ok: true, changed: false };
  await ctx.db.user.update({ where: { id }, data: { totpEnabled: false, totpSecretEnc: null } });
  const ended = id === actor.id ? 0 : await endSessions(ctx, id);
  await audit(ctx, actor, "user.2fa_reset", id, { endedSessions: ended });
  return { ok: true, changed: true };
}

export async function revokeUserSessions(ctx: Ctx, actor: Actor, id: string) {
  await getUser(ctx, id);
  if (id === actor.id) throw new HttpError(409, "self_sessions", "Gunakan tombol Keluar untuk mengakhiri sesi Anda sendiri");
  const ended = await endSessions(ctx, id);
  await ctx.db.user.update({ where: { id }, data: { presence: "offline" } });
  await audit(ctx, actor, "user.sessions_revoke", id, { endedSessions: ended });
  return { ok: true, endedSessions: ended };
}
