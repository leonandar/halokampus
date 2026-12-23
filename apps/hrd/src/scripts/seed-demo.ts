/** Data DEMO (nama, unit, dan nilai rekaan) untuk mencoba sistem. Menolak berjalan bila sudah ada pegawai. */
import { hashSandi } from "../auth.js";
import { bukaDb, DB_PATH } from "../env.js";
import { susunPenugasan, tutupPeriode, type Periode } from "../periode.js";
import { KEYS, type Pendidikan } from "../scoring.js";

const sandi = process.env.HRD_DEMO_PASSWORD;
if (!sandi || sandi.length < 10) { console.error("Isi HRD_DEMO_PASSWORD (minimal 10 karakter) untuk kata sandi semua akun demo."); process.exit(1); }
const db = bukaDb();
if (db.get("SELECT 1 FROM pegawai")) { console.error(`${DB_PATH} sudah berisi pegawai; data demo tidak ditambahkan.`); process.exit(1); }

let benih = 7;
const acak = () => ((benih = (benih * 16807) % 2147483647) / 2147483647);
const antara = (a: number, b: number) => a + Math.floor(acak() * (b - a + 1));
const hash = await hashSandi(sandi);
const kat = (nama: string) => db.get<{ id: number }>("SELECT id FROM kategori WHERE nama = ?", nama)!.id;
const unit = (nama: string, lokasi: string, min: number[]) =>
  db.run("INSERT INTO sub_unit (nama, lokasi, minimum) VALUES (?, ?, ?)", nama, lokasi, JSON.stringify(Object.fromEntries(KEYS.map((k, i) => [k, min[i]])))).id;
let no = 0;
const pegawai = (nama: string, kategori: string, su: number | null, pend: Pendidikan, peran = "pegawai") =>
  db.run("INSERT INTO pegawai (nip, nama, kategori_id, sub_unit_id, pendidikan, peran, dinilai, password_hash, wajib_ganti) VALUES (?,?,?,?,?,?,?,?,0)",
    peran === "pegawai" ? `demo${String(++no).padStart(2, "0")}` : peran, `${nama} (DEMO)`, kat(kategori), su, pend, peran, +(peran === "pegawai"), hash).id;

db.tx(() => {
  pegawai("Admin HRD", "Lainnya", null, "D4/S1", "admin");
  pegawai("Wakil Dekan", "Lainnya", null, "S3", "pimpinan");
  // Urutan syarat: formal, nonformal, komunikasi, teknis, IT, kerja sama, ketepatan.
  const susunan: Array<[string, string, number[], Array<[string, string, Pendidikan]>]> = [
    ["Pos Keamanan & Parkir", "Gerbang utama", [60, 30, 70, 65, 30, 70, 85], [["Agus", "Keamanan", "SMA/SMK"], ["Bayu", "Keamanan", "SMA/SMK"], ["Cahyo", "Keamanan", "D3"], ["Dedi", "Parkir", "SMA/SMK"], ["Eko", "Parkir", "SMP"]]],
    ["Layanan Akademik", "Gedung A lantai 1", [75, 40, 75, 70, 70, 70, 80], [["Fitri", "Staf Akademik", "S2"], ["Gita", "Staf Akademik", "D4/S1"], ["Hana", "Staf Akademik", "D3"], ["Indra", "Staf Akademik", "D4/S1"]]],
    ["Keuangan", "Gedung A lantai 2", [75, 50, 65, 75, 70, 70, 80], [["Joko", "Keuangan", "D4/S1"], ["Kartika", "Keuangan", "D4/S1"], ["Lestari", "Keuangan", "D3"]]],
    ["Laboratorium", "Gedung B", [75, 50, 60, 80, 65, 70, 80], [["Mira", "Laboran", "D4/S1"], ["Nanda", "Laboran", "D3"], ["Oki", "Laboran", "D3"]]],
    ["Umum & Rumah Tangga", "Gedung C", [60, 20, 60, 65, 20, 70, 80], [["Panji", "Penjaga Gedung", "SMA/SMK"], ["Rudi", "Penjaga Gedung", "SMA/SMK"], ["Slamet", "Driver", "SMA/SMK"], ["Tono", "Driver", "SMP"]]],
    ["Teknologi Pendidikan", "Gedung D", [95, 40, 75, 80, 75, 70, 80], [["Umar", "Dosen", "S3"], ["Vina", "Dosen", "S3"], ["Wulan", "Dosen", "S2"], ["Yusuf", "Dosen", "S2"]]],
  ];
  for (const [nama, lokasi, min, anggota] of susunan) {
    const su = unit(nama, lokasi, min);
    const ids = anggota.map(([n, k, p]) => pegawai(n, k, su, p));
    db.run("UPDATE sub_unit SET kepala_id = ? WHERE id = ?", ids[0]!, su);
  }
});
const orang = db.all<{ id: number; kepala: number | null }>("SELECT p.id, u.kepala_id AS kepala FROM pegawai p LEFT JOIN sub_unit u ON u.id = p.sub_unit_id WHERE p.dinilai = 1");
const wadek = db.get<{ id: number }>("SELECT id FROM pegawai WHERE peran = 'pimpinan'")!.id;
const dasar = new Map(orang.map((o) => [o.id, 2.8 + acak() * 1.7]));
const nilai = (id: number) => [0, 0, 0, 0].map(() => Math.min(5, Math.max(1, Math.round(dasar.get(id)! + (acak() - 0.5) * 1.6)))) as [number, number, number, number];
const kini = new Date();
const bulanMundur = (n: number) => new Date(Date.UTC(kini.getFullYear(), kini.getMonth() - n, 1)).toISOString().slice(0, 7);
for (const o of orang) for (let i = antara(0, 3); i > 0; i--)
  db.run("INSERT INTO pelatihan (pegawai_id, nama, penyelenggara, tanggal, jp) VALUES (?, ?, 'Penyelenggara DEMO', ?, ?)", o.id, ["Pelayanan prima", "K3 dasar", "Aplikasi perkantoran", "Komunikasi efektif"][antara(0, 3)]!, `${bulanMundur(antara(4, 24))}-15`, antara(1, 4) * 8);
// Titik acak di sekitar Yogyakarta, bukan alamat sungguhan; tiga pegawai sengaja dibiarkan kosong.
orang.slice(3).forEach((o, i) => db.simpanAlamat(o.id, { alamat: `Alamat contoh ${i + 1} (DEMO)`, lat: -7.86 + ((i * 37) % 17) / 100, lng: 110.29 + ((i * 53) % 19) / 100 }));
for (let mundur = 3; mundur >= 0; mundur--) {
  const bulan = bulanMundur(mundur);
  const { id } = db.run("INSERT INTO periode (bulan) VALUES (?)", bulan);
  const p: Periode = { id, bulan, status: "buka" };
  susunPenugasan(db, p);
  if (mundur === 0) break; // bulan berjalan dibiarkan kosong agar bisa dicoba
  for (const n of db.all<{ id: number; target_id: number }>("SELECT id, target_id FROM penilaian WHERE periode_id = ?", id))
    db.run("UPDATE penilaian SET komunikasi=?, teknis=?, it=?, kerjasama=?, selesai=1 WHERE id=?", ...nilai(n.target_id), n.id);
  for (const o of orang) {
    db.run("INSERT INTO penilaian (periode_id, target_id, penilai_id, jenis, komunikasi, teknis, it, kerjasama, selesai) VALUES (?,?,?,'atasan',?,?,?,?,1)", id, o.id, o.kepala === o.id || !o.kepala ? wadek : o.kepala, ...nilai(o.id));
    const kali = Math.max(0, antara(-2, 5));
    db.run("INSERT INTO kehadiran VALUES (?,?,?,?)", id, o.id, kali, kali * antara(5, 25));
  }
  tutupPeriode(db, p);
}
console.log("Data DEMO dibuat. Masuk sebagai: admin, pimpinan, demo01 (kepala unit), demo02 (pegawai).");
