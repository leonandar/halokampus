import { fileURLToPath } from "node:url";
import { get, openDb } from "./db.js";
import { createUser } from "./seed.js";

// Pemakaian: pnpm --filter @hk/ujian-proposal create-admin -- email@uny.ac.id "Nama Admin" 'KataSandiKuat'
const [email, nama, password] = process.argv.slice(2).filter((a) => a !== "--");
if (!email || !nama || !password || password.length < 10) {
  console.error('Pemakaian: create-admin <email> "<nama>" <kata-sandi minimal 10 karakter>');
  process.exit(1);
}
const dataDir = process.env.UJIAN_DATA_DIR ?? fileURLToPath(new URL("../data", import.meta.url));
const db = openDb(process.env.UJIAN_DB ?? `${dataDir}/ujian.db`);
if (get(db, "SELECT 1 FROM users WHERE email = ?", email.toLowerCase())) {
  console.error("Email sudah terdaftar.");
  process.exit(1);
}
createUser(db, { email, nama, role: "admin", password });
console.log(`Akun Admin Ujian ${email} dibuat.`);
