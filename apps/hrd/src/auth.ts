import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "./db.js";

export type Peran = "admin" | "pimpinan" | "pegawai";
export interface Saya { id: number; nama: string; nip: string; peran: Peran; wajibGanti: boolean; csrf: string; sesi: string }
export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

declare module "fastify" {
  interface FastifyRequest { saya: Saya }
  interface FastifyContextConfig { publik?: boolean; peran?: Peran[]; bolehWajibGanti?: boolean }
}

const TTL = 10 * 3600_000;
const DIAM = 60 * 60_000; // sesi berakhir setelah satu jam tanpa kegiatan
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const hashSandi = (s: string) => hash(s);
export const sandiAcak = () => randomBytes(9).toString("base64url");
export const Sandi = z.string().min(10, "Kata sandi minimal 10 karakter").max(200);

/** Menolak kata sandi yang mudah ditebak dari identitas pemiliknya. */
export function sandiLemah(sandi: string, nip: string, nama: string): string | null {
  const s = sandi.toLowerCase();
  if (new Set(s).size < 5 || /^(password|kata ?sandi|qwerty|admin|1234)/.test(s)) return "Kata sandi terlalu mudah ditebak";
  if ([nip, ...nama.split(/\s+/)].some((x) => x.length >= 4 && s.includes(x.toLowerCase()))) return "Kata sandi tidak boleh memuat nama atau NIP";
  return null;
}

interface Akun { id: number; nama: string; nip: string; peran: Peran; aktif: number; password_hash: string; wajib_ganti: number; gagal_masuk: number; terkunci_sampai: number }
const profil = (s: Saya) => ({ id: s.id, nama: s.nama, nip: s.nip, peran: s.peran, wajibGanti: s.wajibGanti, csrf: s.csrf });

export async function registerAuth(app: FastifyInstance, db: Db, cookieSecure: boolean) {
  // Awalan __Host- membuat peramban menolak cookie yang dipasang subdomain lain atau lewat HTTP.
  const COOKIE = cookieSecure ? "__Host-hrd_session" : "hrd_session";
  // Dipakai saat NIP tidak dikenal, agar waktu respons tidak membocorkan akun mana yang ada.
  const hashSemu = await hash(randomBytes(16).toString("hex"));

  app.addHook("preHandler", async (req: FastifyRequest) => {
    const cfg = req.routeOptions.config;
    if (cfg.publik || !req.routeOptions.url) return;
    const token = req.cookies[COOKIE];
    const row = token
      ? db.get<Akun & { csrf: string; kedaluwarsa: number; terakhir: number }>("SELECT p.*, s.csrf, s.kedaluwarsa, s.terakhir FROM sesi s JOIN pegawai p ON p.id = s.pegawai_id WHERE s.id = ?", sha(token))
      : undefined;
    const kini = Date.now();
    if (!row || row.kedaluwarsa < kini || row.terakhir + DIAM < kini || !row.aktif) throw new HttpError(401, "Silakan masuk terlebih dahulu");
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-csrf-token"] !== row.csrf) throw new HttpError(403, "Token CSRF tidak valid, muat ulang halaman");
    if (kini - row.terakhir > 60_000) db.run("UPDATE sesi SET terakhir = ? WHERE id = ?", kini, sha(token!));
    req.saya = { id: row.id, nama: row.nama, nip: row.nip, peran: row.peran, wajibGanti: row.wajib_ganti === 1, csrf: row.csrf, sesi: sha(token!) };
    if (req.saya.wajibGanti && !cfg.bolehWajibGanti) throw new HttpError(403, "Ganti kata sandi awal Anda terlebih dahulu");
    if (cfg.peran && !cfg.peran.includes(row.peran)) throw new HttpError(403, "Di luar kewenangan peran Anda");
  });

  app.post("/api/masuk", { config: { publik: true, rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = z.object({ nip: z.string().max(50), sandi: z.string().max(200) }).parse(req.body);
    const now = Date.now();
    const u = db.get<Akun>("SELECT * FROM pegawai WHERE nip = ? AND aktif = 1", b.nip.trim());
    if (u && u.terkunci_sampai > now) throw new HttpError(423, "Akun dikunci 15 menit karena terlalu banyak percobaan gagal");
    if (!(await verify(u?.password_hash ?? hashSemu, b.sandi)) || !u) {
      if (u) {
        db.run("UPDATE pegawai SET gagal_masuk = gagal_masuk + 1 WHERE id = ?", u.id);
        db.run("UPDATE pegawai SET gagal_masuk = 0, terkunci_sampai = ? WHERE id = ? AND gagal_masuk >= 5", now + 15 * 60_000, u.id);
        db.audit(null, "masuk.gagal", "", u.id);
      }
      throw new HttpError(401, "NIP atau kata sandi salah");
    }
    const token = randomBytes(32).toString("base64url");
    const csrf = randomBytes(18).toString("base64url");
    db.run("DELETE FROM sesi WHERE kedaluwarsa < ?", now);
    db.run("INSERT INTO sesi (id, pegawai_id, csrf, kedaluwarsa, terakhir) VALUES (?, ?, ?, ?, ?)", sha(token), u.id, csrf, now + TTL, now);
    db.audit(u.id, "masuk", "", u.id);
    db.run("UPDATE pegawai SET gagal_masuk = 0, terkunci_sampai = 0 WHERE id = ?", u.id);
    reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: cookieSecure, path: "/", maxAge: TTL / 1000 });
    return profil({ id: u.id, nama: u.nama, nip: u.nip, peran: u.peran, wajibGanti: u.wajib_ganti === 1, csrf, sesi: "" });
  });
  app.get("/api/saya", { config: { bolehWajibGanti: true } }, async (req) => profil(req.saya));
  app.post("/api/keluar", { config: { bolehWajibGanti: true } }, async (req, reply) => {
    db.run("DELETE FROM sesi WHERE id = ?", req.saya.sesi);
    reply.clearCookie(COOKIE, { path: "/", secure: cookieSecure, httpOnly: true, sameSite: "strict" });
    return { ok: true };
  });
  app.post("/api/sandi", { config: { bolehWajibGanti: true, rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const b = z.object({ lama: z.string().max(200), baru: Sandi }).parse(req.body);
    const u = db.get<Akun>("SELECT * FROM pegawai WHERE id = ?", req.saya.id)!;
    if (!(await verify(u.password_hash, b.lama))) throw new HttpError(400, "Kata sandi lama salah");
    if (b.lama === b.baru) throw new HttpError(400, "Kata sandi baru harus berbeda");
    const lemah = sandiLemah(b.baru, u.nip, u.nama);
    if (lemah) throw new HttpError(400, lemah);
    db.run("UPDATE pegawai SET password_hash = ?, wajib_ganti = 0 WHERE id = ?", await hashSandi(b.baru), u.id);
    db.run("DELETE FROM sesi WHERE pegawai_id = ? AND id <> ?", u.id, req.saya.sesi);
    db.audit(u.id, "sandi.ganti", "", u.id);
    return { ok: true };
  });
}
