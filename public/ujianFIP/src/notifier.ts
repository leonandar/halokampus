/**
 * Notifikasi keluar: email (SMTP) dan WhatsApp (Fonnte atau gateway webhook kampus).
 * Pesan masuk antrean `outbox`, lalu dikirim oleh pekerja latar dengan percobaan ulang.
 * Mode per kanal: nonaktif | simulasi (dicatat saja, tidak dikirim) | aktif.
 */
import nodemailer from "nodemailer";
import { all, get, getSetting, nowIso, run, type DB, type User } from "./db.js";
import type { FetchLike } from "./bsre.js";

export type ChannelMode = "nonaktif" | "simulasi" | "aktif";

/** Nilai pengaturan; variabel lingkungan (bila ada) didahulukan untuk rahasia. */
export function conf(db: DB, key: string, fallback = "", env?: string): string {
  if (env && process.env[env]) return process.env[env]!;
  return getSetting(db, key, fallback);
}

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export interface NotifierDeps {
  fetch: FetchLike;
  sendMail: (db: DB, m: Mail) => Promise<void>;
}

export async function smtpSendMail(db: DB, m: Mail) {
  const t = nodemailer.createTransport({
    host: conf(db, "smtp.host", "", "SMTP_HOST"),
    port: Number(conf(db, "smtp.port", "587", "SMTP_PORT")),
    secure: conf(db, "smtp.secure", "false", "SMTP_SECURE") === "true",
    auth: conf(db, "smtp.user", "", "SMTP_USER") ? { user: conf(db, "smtp.user", "", "SMTP_USER"), pass: conf(db, "smtp.pass", "", "SMTP_PASS") } : undefined,
  });
  await t.sendMail({ from: conf(db, "smtp.from", "", "SMTP_FROM") || conf(db, "smtp.user", "", "SMTP_USER"), to: m.to, subject: m.subject, text: m.text });
}

export const defaultDeps: NotifierDeps = { fetch: (u, i) => fetch(u, i), sendMail: smtpSendMail };

/** Nomor Indonesia ke format 62xxxxxxxxxx; null bila tidak valid. */
export function normalizePhone(v: string | null | undefined): string | null {
  if (!v) return null;
  let d = v.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return /^62\d{8,13}$/.test(d) ? d : null;
}

export function channelMode(db: DB, ch: "email" | "wa"): ChannelMode {
  const v = getSetting(db, `notif.${ch}`, "nonaktif");
  return v === "aktif" || v === "simulasi" ? v : "nonaktif";
}

/** Memasukkan pesan ke antrean untuk setiap pengguna sesuai kanal yang aktif. */
export function enqueue(db: DB, userIds: Iterable<number>, regId: number | null, subjek: string, pesan: string) {
  const emailOn = channelMode(db, "email") !== "nonaktif";
  const waOn = channelMode(db, "wa") !== "nonaktif";
  if (!emailOn && !waOn) return;
  const appUrl = getSetting(db, "app.url", "").replace(/\/+$/, "");
  const link = appUrl && regId ? `\n\nBuka: ${appUrl}/pendaftaran/${regId}` : "";
  const at = nowIso();
  for (const uid of new Set(userIds)) {
    const u = get<User>(db, "SELECT * FROM users WHERE id = ? AND aktif = 1", uid);
    if (!u) continue;
    if (emailOn && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.email)) {
      run(db, `INSERT INTO outbox(user_id, reg_id, channel, tujuan, subjek, pesan, next_at, created_at) VALUES (?, ?, 'email', ?, ?, ?, ?, ?)`,
        uid, regId, u.email, subjek, `Yth. ${u.nama},\n\n${pesan}${link}\n\n— Layanan Ujian Proposal Disertasi FIP UNY (pesan otomatis)`, at, at);
    }
    const hp = normalizePhone(u.telepon);
    if (waOn && hp) {
      run(db, `INSERT INTO outbox(user_id, reg_id, channel, tujuan, subjek, pesan, next_at, created_at) VALUES (?, ?, 'wa', ?, ?, ?, ?, ?)`,
        uid, regId, hp, subjek, `*${subjek}*\n${pesan}${link}\n\n_Layanan Ujian FIP UNY — pesan otomatis_`, at, at);
    }
  }
}

async function sendWa(db: DB, to: string, text: string, deps: NotifierDeps) {
  const provider = getSetting(db, "wa.provider", "fonnte");
  const token = conf(db, "wa.token", "", "WA_TOKEN");
  let res: Response;
  if (provider === "fonnte") {
    const body = new URLSearchParams({ target: to, message: text, countryCode: "62" });
    res = await deps.fetch("https://api.fonnte.com/send", { method: "POST", headers: { Authorization: token }, body });
    const j = (await res.json().catch(() => ({}))) as { status?: boolean; reason?: string; detail?: string };
    if (!res.ok || j.status === false) throw new Error(j.reason ?? j.detail ?? `HTTP ${res.status}`);
    return;
  }
  const url = getSetting(db, "wa.url", "");
  if (!/^https?:\/\//.test(url)) throw new Error("URL gateway WhatsApp belum diatur.");
  res = await deps.fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ to, message: text }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const BACKOFF_MIN = [1, 5, 15, 60];
const MAX_TRY = 5;

interface OutRow {
  id: number;
  channel: "email" | "wa";
  tujuan: string;
  subjek: string;
  pesan: string;
  percobaan: number;
}

/** Mengirim pesan yang jatuh tempo. Mengembalikan jumlah pesan yang diproses. */
export async function processOutbox(db: DB, deps: NotifierDeps = defaultDeps, limit = 25): Promise<number> {
  const rows = all<OutRow>(db, "SELECT * FROM outbox WHERE status = 'antri' AND next_at <= ? ORDER BY id LIMIT ?", nowIso(), limit);
  for (const r of rows) {
    const mode = channelMode(db, r.channel);
    if (mode !== "aktif") {
      run(db, "UPDATE outbox SET status = ?, sent_at = ? WHERE id = ?", mode === "simulasi" ? "simulasi" : "dibatalkan", nowIso(), r.id);
      continue;
    }
    try {
      if (r.channel === "email") await deps.sendMail(db, { to: r.tujuan, subject: r.subjek, text: r.pesan });
      else await sendWa(db, r.tujuan, r.pesan, deps);
      run(db, "UPDATE outbox SET status = 'terkirim', sent_at = ?, percobaan = percobaan + 1, error = NULL WHERE id = ?", nowIso(), r.id);
    } catch (e) {
      const n = r.percobaan + 1;
      const next = new Date(Date.now() + (BACKOFF_MIN[n - 1] ?? 60) * 60_000).toISOString();
      run(db, "UPDATE outbox SET status = ?, percobaan = ?, error = ?, next_at = ? WHERE id = ?",
        n >= MAX_TRY ? "gagal" : "antri", n, String((e as Error).message).slice(0, 500), next, r.id);
    }
  }
  return rows.length;
}
