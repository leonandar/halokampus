import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { get, run, type DB, type User } from "./db.js";

const SESSION_HOURS = 12;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, s, k] = stored.split("$");
  if (alg !== "scrypt" || !s || !k) return false;
  const expected = Buffer.from(k, "base64");
  const got = scryptSync(pw, Buffer.from(s, "base64"), expected.length);
  return timingSafeEqual(expected, got);
}

export function login(db: DB, email: string, pw: string): string | null {
  const u = get<User & { password_hash: string }>(db, "SELECT * FROM users WHERE email = ? AND aktif = 1", email.trim().toLowerCase());
  if (!u || !verifyPassword(pw, u.password_hash)) return null;
  const token = randomBytes(32).toString("base64url");
  run(db, "DELETE FROM sessions WHERE expires_at < ?", new Date().toISOString());
  run(db, "INSERT INTO sessions(token, user_id, expires_at) VALUES (?, ?, ?)", token, u.id, new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString());
  return token;
}

export function logout(db: DB, token: string) {
  run(db, "DELETE FROM sessions WHERE token = ?", token);
}

export function userFromSession(db: DB, token: string | undefined): User | null {
  if (!token) return null;
  const u = get<User>(
    db,
    `SELECT u.id, u.email, u.nama, u.nomor_induk, u.role, u.prodi, u.telepon, u.nik, u.aktif FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ? AND u.aktif = 1`,
    token,
    new Date().toISOString(),
  );
  return u ?? null;
}

export function csrfToken(secret: string, session: string): string {
  return createHmac("sha256", secret).update(session).digest("base64url");
}

export function checkCsrf(secret: string, session: string, given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(csrfToken(secret, session));
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
