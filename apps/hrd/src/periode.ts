import type { Db } from "./db.js";
import { bagiPenilai, hitungSkor, untukKelompok, type Kelompok, type Key, type Pendidikan, type Ratings, type ScoreResult } from "./scoring.js";

export interface Periode { id: number; bulan: string; status: "buka" | "tutup"; penilaian_dihapus?: number }
export interface Hasil extends ScoreResult {
  pegawaiId: number; nama: string; nip: string;
  kategoriId: number; kategori: string; subUnitId: number | null; subUnit: string | null; kepalaId: number | null;
}
interface Baris {
  id: number; nama: string; nip: string; pendidikan: Pendidikan; kategori_id: number; kategori: string; kelompok: Kelompok;
  sub_unit_id: number | null; sub_unit: string | null; kepala_id: number | null; minimum: string | null;
}

/** Jendela pelatihan: `bulan` terakhir dihitung penuh, mundur sebanyak `n` bulan. */
export function jendela(bulan: string, n: number): { dari: string; sampai: string } {
  const [y, m] = bulan.split("-").map(Number) as [number, number];
  const f = (d: Date) => d.toISOString().slice(0, 10);
  return { dari: f(new Date(Date.UTC(y, m - n, 1))), sampai: f(new Date(Date.UTC(y, m, 0))) };
}

function hitungLangsung(db: Db, p: Periode): Hasil[] {
  const s = db.settings();
  const { dari, sampai } = jendela(p.bulan, s.jendelaBulan);
  const pegawai = db.all<Baris>(
    `SELECT p.id, p.nama, p.nip, p.pendidikan, p.kategori_id, k.nama AS kategori, k.kelompok, p.sub_unit_id,
            u.nama AS sub_unit, u.kepala_id, u.minimum
     FROM pegawai p JOIN kategori k ON k.id = p.kategori_id LEFT JOIN sub_unit u ON u.id = p.sub_unit_id
     WHERE p.aktif = 1 AND p.dinilai = 1 ORDER BY p.nama`);
  const jp = new Map(db.all<{ id: number; jp: number }>(
    "SELECT pegawai_id AS id, SUM(jp) AS jp FROM pelatihan WHERE tanggal BETWEEN ? AND ? GROUP BY pegawai_id", dari, sampai).map((r) => [r.id, r.jp]));
  const hadir = new Map(db.all<{ id: number; k: number; m: number }>(
    "SELECT pegawai_id AS id, kali_terlambat AS k, total_menit AS m FROM kehadiran WHERE periode_id = ?", p.id).map((r) => [r.id, r]));
  const nilai = db.all<Ratings & { target_id: number; jenis: string }>(
    "SELECT target_id, jenis, komunikasi, teknis, it, kerjasama FROM penilaian WHERE periode_id = ? AND selesai = 1", p.id);
  return pegawai.map((r) => {
    const h = hadir.get(r.id);
    const punya = nilai.filter((n) => n.target_id === r.id);
    return {
      pegawaiId: r.id, nama: r.nama, nip: r.nip, kategoriId: r.kategori_id, kategori: r.kategori,
      subUnitId: r.sub_unit_id, subUnit: r.sub_unit, kepalaId: r.kepala_id,
      ...hitungSkor({
        pendidikan: r.pendidikan, totalJp: jp.get(r.id) ?? 0,
        atasan: punya.filter((n) => n.jenis === "atasan"), sejawat: punya.filter((n) => n.jenis === "sejawat"),
        kehadiran: h ? { kaliTerlambat: h.k, totalMenit: h.m } : null,
        minimum: JSON.parse(r.minimum ?? "{}") as Partial<Record<Key, number>>,
      }, untukKelompok(s, r.kelompok)),
    };
  });
}

export function hasilPeriode(db: Db, p: Periode): Hasil[] {
  if (p.status === "buka") return hitungLangsung(db, p);
  return db.all<{ data: string }>("SELECT data FROM hasil WHERE periode_id = ?", p.id).map((r) => JSON.parse(r.data) as Hasil);
}

export function tutupPeriode(db: Db, p: Periode) {
  db.tx(() => {
    for (const h of hitungLangsung(db, p)) db.run("INSERT INTO hasil (periode_id, pegawai_id, data) VALUES (?, ?, ?)", p.id, h.pegawaiId, JSON.stringify(h));
    db.run("UPDATE periode SET status = 'tutup' WHERE id = ?", p.id);
  });
}

export function bukaKembali(db: Db, p: Periode) {
  db.tx(() => {
    db.run("DELETE FROM hasil WHERE periode_id = ?", p.id);
    db.run("UPDATE periode SET status = 'buka' WHERE id = ?", p.id);
  });
}

/** Menyusun ulang penugasan sejawat; penilaian yang sudah dikirim tidak disentuh. */
export function susunPenugasan(db: Db, p: Periode): number {
  return db.tx(() => {
    db.run("DELETE FROM penilaian WHERE periode_id = ? AND jenis = 'sejawat' AND selesai = 0", p.id);
    const pool = db.all<{ id: number; su: number | null; ka: number; kepala: number }>(
      `SELECT p.id, p.sub_unit_id AS su, p.kategori_id AS ka,
              EXISTS (SELECT 1 FROM sub_unit u WHERE u.kepala_id = p.id) AS kepala
       FROM pegawai p WHERE p.aktif = 1 AND p.dinilai = 1`)
      .map((r) => ({ id: r.id, subUnitId: r.su, kategoriId: r.ka, kepala: r.kepala === 1 }));
    const ada = db.all<{ targetId: number; raterId: number }>(
      "SELECT target_id AS targetId, penilai_id AS raterId FROM penilaian WHERE periode_id = ? AND jenis = 'sejawat'", p.id);
    const baru = bagiPenilai(pool, db.settings().penilaiSejawat, ada);
    for (const a of baru) db.run("INSERT INTO penilaian (periode_id, target_id, penilai_id, jenis) VALUES (?, ?, ?, 'sejawat')", p.id, a.targetId, a.raterId);
    return baru.length;
  });
}
