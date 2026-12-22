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

const COOKIE = "hrd_session";
const TTL = 10 * 3600_000;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const hashSandi = (s: string) => hash(s);
export const sandiAcak = () => randomBytes(9).toString("base64url");
export const Sandi = z.string().min(10, "Kata sandi minimal 10 karakter").max(200);

interface Akun { id: number; nama: string; nip: string; peran: Peran; aktif: number; password_hash: string; wajib_ganti: number; gagal_masuk: number; terkunci_sampai: number }
const profil = (s: Saya) => ({ id: s.id, nama: s.nama, nip: s.nip, peran: s.peran, wajibGanti: s.wajibGanti, csrf: s.csrf });

export async function registerAuth(app: FastifyInstance, db: Db, cookieSecure: boolean) {
  // Dipakai saat NIP tidak dikenal, agar waktu respons tidak membocorkan akun mana yang ada.
  const hashSemu = await hash(randomBytes(16).toString("hex"));

  app.addHook("preHandler", async (req: FastifyRequest) => {
    const cfg = req.routeOptions.config;
    if (cfg.publik || !req.routeOptions.url) return;
    const token = req.cookies[COOKIE];
    const row = token
      ? db.get<Akun & { csrf: string; kedaluwarsa: number }>("SELECT p.*, s.csrf, s.kedaluwarsa FROM sesi s JOIN pegawai p ON p.id = s.pegawai_id WHERE s.id = ?", sha(token))
      : undefined;
    if (!row || row.kedaluwarsa < Date.now() || !row.aktif) throw new HttpError(401, "Silakan masuk terlebih dahulu");
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-csrf-token"] !== row.csrf) throw new HttpError(403, "Token CSRF tidak valid, muat ulang halaman");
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
        db.audit(u.id, "masuk.gagal");
      }
      throw new HttpError(401, "NIP atau kata sandi salah");
    }
    const token = randomBytes(32).toString("base64url");
    const csrf = randomBytes(18).toString("base64url");
    db.run("DELETE FROM sesi WHERE kedaluwarsa < ?", now);
    db.run("INSERT INTO sesi (id, pegawai_id, csrf, kedaluwarsa) VALUES (?, ?, ?, ?)", sha(token), u.id, csrf, now + TTL);
    db.run("UPDATE pegawai SET gagal_masuk = 0, terkunci_sampai = 0 WHERE id = ?", u.id);
    reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: "strict", secure: cookieSecure, path: "/", maxAge: TTL / 1000 });
    return profil({ id: u.id, nama: u.nama, nip: u.nip, peran: u.peran, wajibGanti: u.wajib_ganti === 1, csrf, sesi: "" });
  });
  app.get("/api/saya", { config: { bolehWajibGanti: true } }, async (req) => profil(req.saya));
  app.post("/api/keluar", { config: { bolehWajibGanti: true } }, async (req, reply) => {
    db.run("DELETE FROM sesi WHERE id = ?", req.saya.sesi);
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });
  app.post("/api/sandi", { config: { bolehWajibGanti: true, rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const b = z.object({ lama: z.string().max(200), baru: Sandi }).parse(req.body);
    const u = db.get<Akun>("SELECT * FROM pegawai WHERE id = ?", req.saya.id)!;
    if (!(await verify(u.password_hash, b.lama))) throw new HttpError(400, "Kata sandi lama salah");
    if (b.lama === b.baru) throw new HttpError(400, "Kata sandi baru harus berbeda");
    db.run("UPDATE pegawai SET password_hash = ?, wajib_ganti = 0 WHERE id = ?", await hashSandi(b.baru), u.id);
    db.run("DELETE FROM sesi WHERE pegawai_id = ? AND id <> ?", u.id, req.saya.sesi);
    db.audit(u.id, "sandi.ganti");
    return { ok: true };
  });
}
