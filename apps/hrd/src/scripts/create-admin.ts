import { readFileSync } from "node:fs";
import { hashSandi, Sandi, sandiLemah } from "../auth.js";
import { bukaDb } from "../env.js";

const [nip, nama, arg] = process.argv.slice(2).filter((a) => a !== "--");
// Tanpa argumen ketiga, kata sandi dibaca dari stdin agar tidak tersimpan di riwayat perintah.
const sandi = arg ?? (process.stdin.isTTY ? undefined : readFileSync(0, "utf8").replace(/\r?\n$/, ""));
const cek = Sandi.safeParse(sandi);
if (!nip || !nama || !cek.success) {
  console.error("Pemakaian: pnpm --filter @hk/hrd create-admin -- <NIP> \"<Nama>\" '<kata sandi, minimal 10 karakter>'");
  process.exit(1);
}
const lemah = sandiLemah(cek.data, nip, nama);
if (lemah) { console.error(lemah); process.exit(1); }
const db = bukaDb();
if (db.get("SELECT 1 FROM pegawai WHERE nip = ?", nip)) { console.error(`NIP ${nip} sudah terdaftar.`); process.exit(1); }
const { id } = db.run(
  "INSERT INTO pegawai (nip, nama, kategori_id, pendidikan, peran, dinilai, password_hash, wajib_ganti) VALUES (?, ?, (SELECT id FROM kategori WHERE nama = 'Lainnya'), 'D4/S1', 'admin', 0, ?, 0)",
  nip, nama, await hashSandi(cek.data));
db.audit(id, "admin.dibuat_cli");
console.log(`Admin ${nama} (${nip}) dibuat.`);
