import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.js";
import { get, openDb, setSetting, type DB } from "../src/db.js";
import { seedDemo } from "../src/seed.js";
import { processOutbox, type Mail } from "../src/notifier.js";
import { sendReminders } from "../src/service.js";

const mails: Mail[] = [];
const was: { target: string; message: string }[] = [];
const signCalls: FormData[] = [];
async function fakeFetch(url: string, init: RequestInit): Promise<Response> {
  if (url === "https://esign.test/api/sign/pdf") {
    const fd = init.body as FormData;
    signCalls.push(fd);
    const auth = new Headers(init.headers).get("authorization");
    if (auth !== `Basic ${Buffer.from("fip:rahasia-api").toString("base64")}`) return new Response("{}", { status: 401 });
    if (fd.get("passphrase") !== "benar") return Response.json({ error: "Passphrase anda salah", status_code: 2031 }, { status: 400 });
    const pdf = Buffer.from(await (fd.get("file") as Blob).arrayBuffer());
    return new Response(Buffer.concat([pdf, Buffer.from("\n%BSrE-signed\n")]), { headers: { "content-type": "application/pdf", id_dokumen: "DOC-1" } });
  }
  if (url === "https://api.fonnte.com/send") {
    const b = new URLSearchParams(init.body as URLSearchParams);
    was.push({ target: b.get("target")!, message: b.get("message")! });
    return Response.json({ status: true });
  }
  return new Response("not found", { status: 404 });
}

let server: Server;
let base = "";
let db: DB;
let dir = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "ujian-"));
  db = openDb(":memory:");
  seedDemo(db);
  for (const [k, v] of [
    ["tte.mode", "bsre"], ["tte.url", "https://esign.test"], ["tte.username", "fip"], ["tte.password", "rahasia-api"],
    ["notif.email", "aktif"], ["notif.wa", "aktif"], ["wa.provider", "fonnte"], ["wa.token", "tok"], ["app.url", "https://ujian.test"],
  ]) setSetting(db, k!, v!);
  server = createServer(createApp({
    db, uploadDir: join(dir, "up"), secret: "uji", demo: true, secureCookie: false,
    deps: { fetch: fakeFetch, sendMail: async (_db, m) => void mails.push(m) },
  }));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

class Client {
  jar = new Map<string, string>();
  csrf = "";
  async req(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(base + path, { ...init, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const [k, v] = kv!.split("=");
      if (/Max-Age=0/.test(c)) this.jar.delete(k!);
      else this.jar.set(k!, v!);
    }
    return res;
  }
  async page(path: string) {
    const res = await this.req(path);
    const body = await res.text();
    const m = body.match(/name="_csrf" value="([^"]+)"/);
    if (m) this.csrf = m[1]!;
    return { res, body };
  }
  async post(path: string, data: Record<string, string>) {
    const res = await this.req(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _csrf: this.csrf, ...data }),
    });
    expect(res.status, `${path} ${JSON.stringify(data)}`).toBe(303);
    const flash = decodeURIComponent(res.headers.getSetCookie().find((c) => c.startsWith("up_flash="))?.split(";")[0]?.slice(9) ?? "");
    return { res, flash };
  }
  async upload(path: string, jenis: string, name: string) {
    const fd = new FormData();
    fd.set("_csrf", this.csrf);
    fd.set("jenis", jenis);
    fd.set("berkas", new File([new TextEncoder().encode("%PDF-1.4 uji")], name, { type: "application/pdf" }));
    const res = await this.req(path, { method: "POST", body: fd });
    expect(res.status).toBe(303);
    return decodeURIComponent(res.headers.getSetCookie().find((c) => c.startsWith("up_flash="))?.split(";")[0]?.slice(9) ?? "");
  }
}

async function as(email: string) {
  const c = new Client();
  await c.page("/masuk");
  await c.post("/masuk", { email, demo: "1" });
  await c.page("/");
  return c;
}
const uid = (email: string) => get<{ id: number }>(db, "SELECT id FROM users WHERE email = ?", email)!.id;
const status = (id: number) => get<{ status: string }>(db, "SELECT status FROM registrations WHERE id = ?", id)!.status;

describe("alur SOP end-to-end lewat HTTP (7 pelaksana)", () => {
  it("menolak POST tanpa token CSRF dan mengalihkan tamu ke halaman masuk", async () => {
    const c = new Client();
    expect((await c.req("/")).headers.get("location")).toBe("/masuk");
    await c.page("/masuk");
    const r = await c.req("/masuk", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "email=x&password=y" });
    expect(r.status).toBe(403);
  });

  it("menjalankan tahap 1a sampai 6c hingga selesai", async () => {
    const mhs = await as("mahasiswa@demo.local");
    await mhs.page("/pendaftaran/baru");
    await mhs.post("/pendaftaran/baru", {
      judul: "Model Kepemimpinan Transformasional Kepala Sekolah untuk Mutu Pembelajaran",
      prodi: "S3 Manajemen Pendidikan",
      angkatan: "2024",
      promotor_id: String(uid("promotor@demo.local")),
      kopromotor_id: String(uid("kopromotor@demo.local")),
    });
    const id = get<{ id: number }>(db, "SELECT id FROM registrations ORDER BY id DESC")!.id;
    const P = `/pendaftaran/${id}`;
    expect(status(id)).toBe("DRAF");

    // 1a: tanpa proposal tidak bisa diajukan
    await mhs.page(P);
    expect((await mhs.post(`${P}/aksi`, { aksi: "ajukan_pengesahan" })).flash).toMatch(/err\|.*proposal/);
    expect(await mhs.upload(`${P}/unggah`, "proposal", "proposal.pdf")).toMatch(/^ok/);
    await mhs.post(`${P}/aksi`, { aksi: "ajukan_pengesahan" });
    expect(status(id)).toBe("MENUNGGU_PROMOTOR");

    // Mahasiswa lain tidak dapat melihat
    const lain = await as("mahasiswa2@demo.local");
    expect((await lain.page(P)).res.status).toBe(404);

    // 1b–1d: pengesahan berjenjang
    for (const e of ["promotor", "kopromotor", "koorprodi.mp", "dekan"]) {
      const c = await as(`${e}@demo.local`);
      await c.page(P);
      await c.post(`${P}/aksi`, { aksi: "setujui_lembar" });
    }
    expect(status(id)).toBe("LEMBAR_DISAHKAN");
    // Koord. prodi lain tidak berhak
    const koorLain = await as("koorprodi.ip@demo.local");
    expect((await koorLain.page(P)).res.status).toBe(404);

    // 2: proposal terkunci; unggah KRS & DHS lalu kirim
    await mhs.page(P);
    expect(await mhs.upload(`${P}/unggah`, "proposal", "lain.pdf")).toMatch(/terkunci/);
    await mhs.upload(`${P}/unggah`, "krs", "krs.pdf");
    await mhs.post(`${P}/aksi`, { aksi: "kirim_pendaftaran" });
    expect((await mhs.post(`${P}/aksi`, { aksi: "kirim_pendaftaran" })).flash).toMatch(/err/);
    await mhs.upload(`${P}/unggah`, "dhs", "dhs.pdf");
    await mhs.post(`${P}/aksi`, { aksi: "kirim_pendaftaran" });
    expect(status(id)).toBe("MENUNGGU_VERIFIKASI");

    // 3: admin mengembalikan, mahasiswa kirim ulang, admin verifikasi
    const admin = await as("admin@demo.local");
    await admin.page(P);
    await admin.post(`${P}/aksi`, { aksi: "kembalikan_berkas", catatan: "DHS buram" });
    expect(status(id)).toBe("DIKEMBALIKAN");
    await mhs.page(P);
    await mhs.upload(`${P}/unggah`, "dhs", "dhs-jelas.pdf");
    await mhs.post(`${P}/aksi`, { aksi: "kirim_pendaftaran" });
    await admin.page(P);
    expect((await admin.post(`${P}/aksi`, { aksi: "verifikasi_lengkap" })).flash).toMatch(/err/);
    await admin.post(`${P}/periksa`, { ok_proposal: "on", ok_krs: "on", ok_dhs: "on", ok_lembar: "on" });
    await admin.post(`${P}/aksi`, { aksi: "verifikasi_lengkap" });
    expect(status(id)).toBe("TERVERIFIKASI");

    // 4a–4c: tim penguji
    await admin.page(P);
    await admin.post(`${P}/penguji`, {
      n: "3",
      penguji_0: String(uid("penguji1@demo.local")), peran_0: "Ketua Penguji",
      penguji_1: String(uid("penguji2@demo.local")), peran_1: "Sekretaris",
      penguji_2: String(uid("penguji3@demo.local")), peran_2: "Penguji Utama",
    });
    await admin.post(`${P}/aksi`, { aksi: "ajukan_penguji" });
    const koor = await as("koorprodi.mp@demo.local");
    await koor.page(P);
    await koor.post(`${P}/aksi`, { aksi: "teruskan_penguji" });
    const dekan = await as("dekan@demo.local");
    await dekan.page(P);
    await dekan.post(`${P}/aksi`, { aksi: "setujui_penguji" });
    expect(status(id)).toBe("PENJADWALAN");

    // 5: slot, ketersediaan, tetapkan jadwal
    await admin.page(P);
    await admin.post(`${P}/slot`, { mulai: "2099-03-02T09:00", selesai: "2099-03-02T11:00" });
    const slot = get<{ id: number; mulai: string }>(db, "SELECT id, mulai FROM slots WHERE reg_id = ?", id)!;
    expect(slot.mulai).toBe("2099-03-02T02:00:00.000Z"); // 09.00 WIB
    for (const e of ["promotor", "kopromotor", "penguji1", "penguji2", "penguji3"]) {
      const c = await as(`${e}@demo.local`);
      await c.page(P);
      await c.post(`${P}/ketersediaan`, { slot_id: String(slot.id), bisa: "1" });
    }
    await admin.page(P);
    await admin.post(`${P}/jadwal`, { slot_id: String(slot.id), mode: "daring" });
    expect((await admin.post(`${P}/aksi`, { aksi: "tetapkan_jadwal" })).flash).toMatch(/Zoom/);
    await admin.post(`${P}/jadwal`, { slot_id: String(slot.id), mode: "daring", zoom_link: "https://zoom.us/j/123", zoom_meeting_id: "123" });
    await admin.post(`${P}/aksi`, { aksi: "tetapkan_jadwal" });
    expect(status(id)).toBe("JADWAL_DISEPAKATI");

    // 6a: nomor surat, output, minta TTD
    await admin.page(P);
    await admin.post(`${P}/surat`, { nomor_undangan: "B/101/UN34.11/PP.03/2099", nomor_sk: "55/UN34.11/KPT/2099", zoom_link: "https://zoom.us/j/123" });
    for (const d of ["undangan", "berita-acara", "form-penilaian", "daftar-hadir", "zoom", "sk"]) {
      const r = await admin.page(`${P}/dokumen/${d}`);
      expect(r.res.status, d).toBe(200);
    }
    expect((await admin.page(`${P}/dokumen/undangan`)).body).toContain("DRAFT");
    // Mahasiswa belum boleh melihat output sebelum distribusi
    expect((await mhs.page(`${P}/dokumen/undangan`)).res.status).toBe(403);
    await admin.post(`${P}/aksi`, { aksi: "ajukan_ttd" });

    // 6b: TTE BSrE undangan & SK sekaligus
    await dekan.page(P);
    expect((await dekan.post(`${P}/aksi`, { aksi: "ttd_undangan" })).flash).toMatch(/formulir TTE/);
    const draft = await dekan.req(`${P}/pdf/sk`);
    expect(draft.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await draft.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await dekan.post(`${P}/tte`, { passphrase: "salah" })).flash).toMatch(/Passphrase anda salah/);
    expect(status(id)).toBe("MENUNGGU_TTD_DEKAN");
    await dekan.post(`${P}/tte`, { passphrase: "benar" });
    expect(status(id)).toBe("SIAP_DISTRIBUSI");
    const last = signCalls.at(-1)!;
    expect(last.get("nik")).toBe("3404000000000001");
    expect(last.get("tampilan")).toBe("visible");
    expect(Number(last.get("width"))).toBeGreaterThan(Number(last.get("xAxis")));
    expect(signCalls.filter((f) => f.get("passphrase") === "benar")).toHaveLength(2);
    const und = (await admin.page(`${P}/dokumen/undangan`)).body;
    expect(und).toContain("Ditandatangani secara elektronik");
    expect(und).not.toContain('class="draft"');
    const signed = await admin.req(`${P}/tte/sk`);
    expect((await signed.text())).toContain("%BSrE-signed");
    // Mahasiswa belum boleh mengunduh sebelum distribusi
    expect((await mhs.req(`${P}/tte/sk`)).status).toBe(403);

    // 6c: distribusi & konfirmasi penerimaan
    await admin.page(P);
    await admin.post(`${P}/aksi`, { aksi: "distribusikan" });
    expect(status(id)).toBe("TERDISTRIBUSI");
    const penerima = ["mahasiswa", "promotor", "kopromotor", "penguji1", "penguji2", "penguji3", "keuangan"];
    for (const e of penerima) {
      const c = await as(`${e}@demo.local`);
      const pg = await c.page(P);
      expect(pg.res.status, e).toBe(200);
      expect((await c.page(`${P}/dokumen/sk`)).res.status, e).toBe(200);
      await c.page(P);
      await c.post(`${P}/terima`, {});
    }
    expect(status(id)).toBe("SELESAI");

    // Penilaian: setiap anggota panel mengisi form (8 komponen)
    const panel = ["promotor", "kopromotor", "penguji1", "penguji2", "penguji3"];
    for (const [i, e] of panel.entries()) {
      const c = await as(`${e}@demo.local`);
      await c.page(P);
      const n: Record<string, string> = {};
      for (let k = 0; k < 8; k++) n[`n_${k}`] = String(80 + i);
      expect((await c.post(`${P}/nilai`, { ...n, n_7: "", kirim: "1" })).flash).toMatch(/err\|Lengkapi/);
      await c.post(`${P}/nilai`, { ...n, keputusan: "B", saran: `Saran dari ${e}`, kirim: "1" });
      expect((await c.post(`${P}/nilai`, { ...n, keputusan: "A", kirim: "1" })).flash).toMatch(/terkunci/);
    }
    const form = (await admin.page(`${P}/dokumen/form-penilaian?penguji=${uid("penguji3@demo.local")}`)).body;
    expect(form).toContain("FORMAT PENILAIAN UJIAN PROPOSAL DISERTASI");
    expect(form).toContain("84,00 (A-)");
    expect(form).toContain("Saran dari penguji3");
    const ba = (await admin.page(`${P}/dokumen/berita-acara`)).body;
    expect(ba).toContain("82.00"); // rata-rata 80..84
    expect((await mhs.page(P)).body).toContain("Saran dari promotor");

    // Notifikasi email & WhatsApp terkirim lewat antrean
    while ((await processOutbox(db, { fetch: fakeFetch, sendMail: async (_db, m) => void mails.push(m) })) > 0);
    expect(mails.some((m) => m.to === "mahasiswa@demo.local" && /Terdistribusi/.test(m.subject))).toBe(true);
    const waMhs = was.filter((w) => w.target === "6281200000001");
    expect(waMhs.some((w) => w.message.includes("https://zoom.us/j/123"))).toBe(true);
    expect(waMhs.some((w) => w.message.includes(`https://ujian.test/pendaftaran/${id}`))).toBe(true);
    expect(get<{ c: number }>(db, "SELECT COUNT(*) c FROM outbox WHERE status <> 'terkirim'")!.c).toBe(0);

    // Riwayat mencatat seluruh tahap
    const steps = new Set((db.prepare("SELECT DISTINCT step FROM events WHERE reg_id = ?").all(id) as { step: string | null }[]).map((r) => r.step));
    for (const s of ["1a", "1b", "1c", "1d", "2", "3", "4a", "4b", "4c", "5", "6a", "6b", "6c"]) expect(steps, s).toContain(s);
    // Notifikasi terkirim ke mahasiswa
    expect(get<{ c: number }>(db, "SELECT COUNT(*) c FROM notifications WHERE user_id = ?", uid("mahasiswa@demo.local"))!.c).toBeGreaterThan(5);
  });

  it("pengingat batas waktu dikirim sekali per tahap", async () => {
    const mhs = await as("mahasiswa2@demo.local");
    await mhs.page("/pendaftaran/baru");
    await mhs.post("/pendaftaran/baru", {
      judul: "Pengembangan Asesmen Autentik Berbasis Proyek di Sekolah Dasar",
      prodi: "S3 Ilmu Pendidikan",
      promotor_id: String(uid("penguji1@demo.local")),
      kopromotor_id: String(uid("penguji2@demo.local")),
    });
    const id = get<{ id: number }>(db, "SELECT id FROM registrations WHERE mahasiswa_id = ?", uid("mahasiswa2@demo.local"))!.id;
    await mhs.page(`/pendaftaran/${id}`);
    await mhs.upload(`/pendaftaran/${id}/unggah`, "proposal", "p.pdf");
    await mhs.post(`/pendaftaran/${id}/aksi`, { aksi: "ajukan_pengesahan" });
    const later = new Date(Date.now() + 14 * 86400_000);
    expect(sendReminders(db, later)).toBe(1);
    expect(sendReminders(db, later)).toBe(0);
    const n = get<{ pesan: string }>(db, "SELECT pesan FROM notifications WHERE user_id = ? ORDER BY id DESC", uid("penguji1@demo.local"))!;
    expect(n.pesan).toMatch(/melewati batas waktu 3 hari kerja/);
  });

  it("halaman utama setiap peran dapat dibuka", async () => {
    for (const e of ["mahasiswa", "promotor", "koorprodi.mp", "dekan", "admin", "keuangan"]) {
      const c = await as(`${e}@demo.local`);
      for (const p of ["/", "/pendaftaran", "/notifikasi", "/sop", "/profil"]) expect((await c.page(p)).res.status, `${e} ${p}`).toBe(200);
    }
    const admin = await as("admin@demo.local");
    expect((await admin.page("/pengaturan")).res.status).toBe(200);
    expect((await admin.page("/pengaturan/log")).res.status).toBe(200);
    await admin.page("/pengaturan");
    await admin.post("/pengaturan/sla", { sla_1b: "5", libur: "2027-01-01" });
    expect(get<{ value: string }>(db, "SELECT value FROM settings WHERE key = 'sla_hari.1b'")!.value).toBe("5");
    // Rahasia tidak pernah ditampilkan kembali
    expect((await admin.page("/pengaturan")).body).not.toContain("rahasia-api");
    const sha = get<{ sha256: string }>(db, "SELECT sha256 FROM signed_docs LIMIT 1")!.sha256;
    expect((await new Client().page(`/verifikasi/${sha}`)).body).toContain("TTE BSrE");
    const mhs = await as("mahasiswa@demo.local");
    expect((await mhs.page("/pengaturan")).res.status).toBe(403);
  });
});
