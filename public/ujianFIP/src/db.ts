import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type DB = DatabaseSync;

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  nomor_induk TEXT,
  role TEXT NOT NULL,
  prodi TEXT,
  password_hash TEXT NOT NULL,
  telepon TEXT,
  nik TEXT,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  mahasiswa_id INTEGER NOT NULL REFERENCES users(id),
  prodi TEXT NOT NULL,
  judul TEXT NOT NULL,
  angkatan TEXT,
  telepon TEXT,
  abstrak TEXT,
  promotor_id INTEGER NOT NULL REFERENCES users(id),
  kopromotor_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  status_since TEXT NOT NULL,
  checklist TEXT NOT NULL DEFAULT '{}',
  mode TEXT,
  ruang TEXT,
  zoom_link TEXT,
  zoom_meeting_id TEXT,
  zoom_passcode TEXT,
  jadwal_mulai TEXT,
  jadwal_selesai TEXT,
  nomor_undangan TEXT,
  nomor_sk TEXT,
  ttd_dekan_at TEXT,
  ttd_dekan_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY,
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  tahap TEXT NOT NULL,
  sebagai TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  at TEXT NOT NULL,
  batal INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  jenis TEXT NOT NULL,
  nama_asli TEXT NOT NULL,
  mime TEXT NOT NULL,
  ukuran INTEGER NOT NULL,
  path TEXT NOT NULL,
  uploaded_by INTEGER NOT NULL REFERENCES users(id),
  uploaded_at TEXT NOT NULL,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS examiners (
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  peran TEXT NOT NULL,
  urutan INTEGER NOT NULL,
  PRIMARY KEY (reg_id, user_id)
);
CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY,
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  mulai TEXT NOT NULL,
  selesai TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS availability (
  slot_id INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  bisa INTEGER NOT NULL,
  PRIMARY KEY (slot_id, user_id)
);
CREATE TABLE IF NOT EXISTS distributions (
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  pihak TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  received_at TEXT,
  PRIMARY KEY (reg_id, user_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  user_id INTEGER REFERENCES users(id),
  step TEXT,
  aksi TEXT NOT NULL,
  dari TEXT,
  ke TEXT,
  catatan TEXT,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  reg_id INTEGER REFERENCES registrations(id),
  pesan TEXT NOT NULL,
  at TEXT NOT NULL,
  dibaca INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS signed_docs (
  id INTEGER PRIMARY KEY,
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  jenis TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  mode TEXT NOT NULL,
  id_dokumen TEXT,
  signer_id INTEGER NOT NULL REFERENCES users(id),
  signed_at TEXT NOT NULL,
  aktif INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  reg_id INTEGER REFERENCES registrations(id),
  channel TEXT NOT NULL,
  tujuan TEXT NOT NULL,
  subjek TEXT NOT NULL,
  pesan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'antri',
  percobaan INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  next_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE TABLE IF NOT EXISTS reminders (
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  status_since TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (reg_id, status_since)
);
CREATE TABLE IF NOT EXISTS scores (
  reg_id INTEGER NOT NULL REFERENCES registrations(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  nilai TEXT NOT NULL,
  keputusan TEXT,
  saran TEXT,
  submitted_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (reg_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_outbox_status ON outbox(status, next_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reg_status ON registrations(status);
CREATE INDEX IF NOT EXISTS idx_events_reg ON events(reg_id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, dibaca);
`;

export function openDb(path: string): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec(SCHEMA);
  // Migrasi ringan untuk basis data versi sebelumnya.
  const cols = new Set((db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map((c) => c.name));
  if (!cols.has("telepon")) db.exec("ALTER TABLE users ADD COLUMN telepon TEXT");
  if (!cols.has("nik")) db.exec("ALTER TABLE users ADD COLUMN nik TEXT");
  return db;
}

export const nowIso = () => new Date().toISOString();

/** Menjalankan fungsi dalam satu transaksi. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function all<T>(db: DB, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}
export function get<T>(db: DB, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...(params as never[])) as T | undefined;
}
export function run(db: DB, sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...(params as never[]));
}

export function getSetting(db: DB, key: string, fallback: string): string {
  return get<{ value: string }>(db, "SELECT value FROM settings WHERE key = ?", key)?.value ?? fallback;
}
export function setSetting(db: DB, key: string, value: string) {
  run(db, "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}

export interface User {
  id: number;
  email: string;
  nama: string;
  nomor_induk: string | null;
  role: import("./workflow.js").Role;
  prodi: string | null;
  telepon: string | null;
  nik: string | null;
  aktif: number;
}

export interface Registration {
  id: number;
  kode: string;
  mahasiswa_id: number;
  prodi: string;
  judul: string;
  angkatan: string | null;
  telepon: string | null;
  abstrak: string | null;
  promotor_id: number;
  kopromotor_id: number;
  status: import("./workflow.js").Status;
  status_since: string;
  checklist: string;
  mode: "daring" | "luring" | null;
  ruang: string | null;
  zoom_link: string | null;
  zoom_meeting_id: string | null;
  zoom_passcode: string | null;
  jadwal_mulai: string | null;
  jadwal_selesai: string | null;
  nomor_undangan: string | null;
  nomor_sk: string | null;
  ttd_dekan_at: string | null;
  ttd_dekan_id: number | null;
  created_at: string;
  updated_at: string;
}
