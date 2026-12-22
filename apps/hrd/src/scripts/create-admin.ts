import { hashSandi, Sandi } from "../auth.js";
import { Db } from "../db.js";
import { DB_PATH } from "../env.js";

const [nip, nama, sandi] = process.argv.slice(2).filter((a) => a !== "--");
const cek = Sandi.safeParse(sandi);
if (!nip || !nama || !cek.success) {
  console.error("Pemakaian: pnpm --filter @hk/hrd create-admin -- <NIP> \"<Nama>\" '<kata sandi, minimal 10 karakter>'");
  process.exit(1);
}
const db = new Db(DB_PATH);
if (db.get("SELECT 1 FROM pegawai WHERE nip = ?", nip)) { console.error(`NIP ${nip} sudah terdaftar.`); process.exit(1); }
const { id } = db.run(
  "INSERT INTO pegawai (nip, nama, kategori_id, pendidikan, peran, dinilai, password_hash, wajib_ganti) VALUES (?, ?, (SELECT id FROM kategori WHERE nama = 'Lainnya'), 'D4/S1', 'admin', 0, ?, 0)",
  nip, nama, await hashSandi(cek.data));
db.audit(id, "admin.dibuat_cli");
console.log(`Admin ${nama} (${nip}) dibuat.`);
