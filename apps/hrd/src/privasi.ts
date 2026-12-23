import { randomBytes } from "node:crypto";
import { HttpError, hashSandi } from "./auth.js";
import type { Db } from "./db.js";

/** Naikkan bila isi pemberitahuan privasi berubah, agar pegawai diminta membacanya lagi. */
export const PRIVASI_VERSI = 1;

function batas(bulan: number, kini = new Date()) {
  const d = new Date(Date.UTC(kini.getUTCFullYear(), kini.getUTCMonth() - bulan, 1));
  return { bulan: d.toISOString().slice(0, 7), waktu: +d };
}
const PERIODE_LAMA = "SELECT id FROM periode WHERE status = 'tutup' AND penilaian_dihapus = 0 AND bulan < ?";
const NONAKTIF = "SELECT id FROM pegawai WHERE aktif = 0";

/** Yang akan dihapus bila pembersihan dijalankan sekarang. */
export function rencanaBersih(db: Db) {
  const s = db.settings();
  const p = batas(s.retensiPenilaianBulan).bulan, a = batas(s.retensiAuditBulan).waktu;
  const n = (sql: string, ...x: (string | number)[]) => db.get<{ n: number }>(sql, ...x)!.n;
  return {
    sebelumBulan: p,
    penilaian: n(`SELECT COUNT(*) AS n FROM penilaian WHERE periode_id IN (${PERIODE_LAMA})`, p),
    kehadiran: n(`SELECT COUNT(*) AS n FROM kehadiran WHERE periode_id IN (${PERIODE_LAMA})`, p),
    alamat: n(`SELECT COUNT(*) AS n FROM alamat WHERE pegawai_id IN (${NONAKTIF})`),
    foto: n(`SELECT COUNT(*) AS n FROM foto WHERE pegawai_id IN (${NONAKTIF})`),
    audit: n("SELECT COUNT(*) AS n FROM audit WHERE waktu < ?", a),
  };
}
export function bersihkan(db: Db, pelaku: number) {
  const r = rencanaBersih(db);
  const audit = batas(db.settings().retensiAuditBulan).waktu;
  db.tx(() => {
    db.run(`DELETE FROM penilaian WHERE periode_id IN (${PERIODE_LAMA})`, r.sebelumBulan);
    db.run(`DELETE FROM kehadiran WHERE periode_id IN (${PERIODE_LAMA})`, r.sebelumBulan);
    db.run("UPDATE periode SET penilaian_dihapus = 1 WHERE status = 'tutup' AND bulan < ?", r.sebelumBulan);
    db.run(`DELETE FROM alamat WHERE pegawai_id IN (${NONAKTIF})`);
    db.run(`DELETE FROM foto WHERE pegawai_id IN (${NONAKTIF})`);
    db.run("DELETE FROM sesi WHERE kedaluwarsa < ?", Date.now());
    db.audit(pelaku, "privasi.bersihkan", `penilaian=${r.penilaian} kehadiran=${r.kehadiran} alamat=${r.alamat} foto=${r.foto} catatan=${r.audit}`);
    db.pangkasAudit(audit, pelaku);
  });
  db.raw.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  return r;
}

/** Menghapus identitas pegawai yang sudah nonaktif. Skor lama tetap ada tanpa nama agar rekap unit tidak berubah. */
export async function anonimkan(db: Db, id: number, pelaku: number) {
  const p = db.get<{ aktif: number }>("SELECT aktif FROM pegawai WHERE id = ?", id);
  if (!p) throw new HttpError(404, "Pegawai tidak ditemukan");
  if (p.aktif) throw new HttpError(409, "Nonaktifkan pegawai ini lebih dulu");
  const nama = `Mantan pegawai ${id}`, nip = `anonim-${id}`;
  const sandi = await hashSandi(randomBytes(32).toString("hex"));
  db.tx(() => {
    db.run("UPDATE pegawai SET nama = ?, nip = ?, jurusan = '', peran = 'pegawai', dinilai = 0, password_hash = ? WHERE id = ?", nama, nip, sandi, id);
    for (const t of ["alamat", "foto", "pelatihan", "kehadiran", "sesi"]) db.run(`DELETE FROM ${t} WHERE pegawai_id = ?`, id);
    db.run("UPDATE penilaian SET catatan = '' WHERE target_id = ?", id);
    db.run("DELETE FROM penilaian WHERE penilai_id = ? AND selesai = 0", id);
    db.run("UPDATE sub_unit SET kepala_id = NULL WHERE kepala_id = ?", id);
    db.run("UPDATE hasil SET data = json_set(data, '$.nama', ?, '$.nip', ?) WHERE pegawai_id = ?", nama, nip, id);
    db.audit(pelaku, "privasi.anonim", `#${id}`, id);
  });
  db.raw.exec("PRAGMA wal_checkpoint(TRUNCATE)");
}
