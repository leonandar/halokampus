import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, extname } from "node:path";
import { createHash } from "node:crypto";
import { all, get, run, tx, nowIso, getSetting, type DB, type Registration, type User } from "./db.js";
import { enqueue } from "./notifier.js";
import { parseLibur, slaInfo, type SlaInfo } from "./calendar.js";
import {
  ACTIONS,
  DOC_TYPES,
  KEPUTUSAN,
  KOMPONEN_NILAI,
  currentStepIndex,
  hitungNur,
  hurufDari,
  MAX_PENGUJI,
  PERAN_UJI,
  STATUS_LABEL,
  STEPS,
  WorkflowError,
  availableActions,
  transition,
  type ActionId,
  type DocType,
  type Facts,
  type Keputusan,
  type Relation,
  type Status,
} from "./workflow.js";

export { WorkflowError };

export const PRODI = ["S3 Ilmu Pendidikan", "S3 Manajemen Pendidikan", "S3 Pendidikan Dasar"] as const;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_EXT = new Set([".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png", ".zip"]);

/* ---------------- relasi & hak akses ---------------- */

export function examinersOf(db: DB, regId: number) {
  return all<{ user_id: number; peran: string; urutan: number; nama: string; nomor_induk: string | null }>(
    db,
    `SELECT e.user_id, e.peran, e.urutan, u.nama, u.nomor_induk FROM examiners e JOIN users u ON u.id = e.user_id
     WHERE e.reg_id = ? ORDER BY e.urutan`,
    regId,
  );
}

export function relationsOf(db: DB, user: User, reg: Registration): Set<Relation> {
  const r = new Set<Relation>();
  if (reg.mahasiswa_id === user.id) r.add("pemilik");
  if (reg.promotor_id === user.id) r.add("promotor");
  if (reg.kopromotor_id === user.id) r.add("kopromotor");
  if (user.role === "koorprodi" && user.prodi === reg.prodi) r.add("koorprodi");
  if (user.role === "dekan") r.add("dekan");
  if (user.role === "admin") r.add("admin");
  if (user.role === "keuangan") r.add("keuangan");
  if (get(db, "SELECT 1 FROM examiners WHERE reg_id = ? AND user_id = ?", reg.id, user.id)) r.add("penguji");
  return r;
}

const KEUANGAN_VISIBLE: Status[] = ["TERDISTRIBUSI", "SELESAI"];

export function canView(db: DB, user: User, reg: Registration): boolean {
  const r = relationsOf(db, user, reg);
  if (r.has("keuangan")) return KEUANGAN_VISIBLE.includes(reg.status);
  return r.size > 0;
}

export function getReg(db: DB, id: number) {
  return get<Registration>(db, "SELECT * FROM registrations WHERE id = ?", id);
}

export function listVisible(db: DB, user: User): Registration[] {
  const regs = all<Registration>(db, "SELECT * FROM registrations ORDER BY updated_at DESC");
  return regs.filter((r) => canView(db, user, r));
}

/* ---------------- fakta & berkas ---------------- */

export interface FileRow {
  id: number;
  reg_id: number;
  jenis: DocType;
  nama_asli: string;
  mime: string;
  ukuran: number;
  path: string;
  uploaded_at: string;
}

export function activeFiles(db: DB, regId: number): FileRow[] {
  return all<FileRow>(db, "SELECT * FROM files WHERE reg_id = ? AND aktif = 1 ORDER BY uploaded_at", regId);
}

export type Checklist = Record<string, { ok: boolean; catatan: string }>;
export function parseChecklist(reg: Registration): Checklist {
  try {
    return JSON.parse(reg.checklist) as Checklist;
  } catch {
    return {};
  }
}

export function factsOf(db: DB, reg: Registration): Facts {
  const files = activeFiles(db, reg.id);
  const have = new Set(files.map((f) => f.jenis));
  const kurang = DOC_TYPES.filter((d) => d.wajib && !have.has(d.id)).map((d) => d.id);
  const cl = parseChecklist(reg);
  return {
    dokumenWajibKurang: kurang,
    jumlahPenguji: examinersOf(db, reg.id).length,
    jadwalMulai: reg.jadwal_mulai,
    mode: reg.mode,
    ruang: reg.ruang,
    zoomLink: reg.zoom_link,
    nomorUndangan: reg.nomor_undangan,
    nomorSk: reg.nomor_sk,
    checklistSemuaSesuai: DOC_TYPES.filter((d) => d.wajib).every((d) => cl[d.id]?.ok) && !!cl["lembar"]?.ok,
    tteLengkap: signedDocs(db, reg.id).length === 2,
  };
}

/* ---------------- notifikasi & riwayat ---------------- */

/** Notifikasi dalam aplikasi + antrean email/WhatsApp (sesuai kanal yang diaktifkan Admin). */
export function notify(db: DB, userIds: Iterable<number>, regId: number | null, pesan: string, subjek = "Layanan Ujian Proposal Disertasi FIP UNY") {
  const at = nowIso();
  const ids = [...new Set(userIds)];
  for (const uid of ids) {
    run(db, "INSERT INTO notifications(user_id, reg_id, pesan, at) VALUES (?, ?, ?, ?)", uid, regId, pesan, at);
  }
  enqueue(db, ids, regId, subjek, pesan);
}

export interface SignedDoc {
  id: number;
  jenis: "undangan" | "sk";
  path: string;
  sha256: string;
  mode: string;
  id_dokumen: string | null;
  signer_id: number;
  signed_at: string;
}
export function signedDocs(db: DB, regId: number): SignedDoc[] {
  return all<SignedDoc>(db, "SELECT * FROM signed_docs WHERE reg_id = ? AND aktif = 1 ORDER BY jenis", regId);
}

/** Menyimpan undangan & SK ber-TTE lalu menjalankan transisi 6b dalam satu transaksi. */
export function storeSignedAndApprove(
  db: DB,
  uploadDir: string,
  user: User,
  regId: number,
  docs: { jenis: "undangan" | "sk"; pdf: Buffer; idDokumen: string | null }[],
  mode: string,
) {
  const dir = join(uploadDir, String(regId), "tte");
  mkdirSync(dir, { recursive: true });
  const at = nowIso();
  const saved = docs.map((d) => {
    const name = `${d.jenis}-${randomUUID()}.pdf`;
    writeFileSync(join(dir, name), d.pdf);
    return { ...d, rel: join(String(regId), "tte", name), sha: createHash("sha256").update(d.pdf).digest("hex") };
  });
  return tx(db, () => {
    run(db, "UPDATE signed_docs SET aktif = 0 WHERE reg_id = ?", regId);
    for (const d of saved)
      run(db, "INSERT INTO signed_docs(reg_id, jenis, path, sha256, mode, id_dokumen, signer_id, signed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        regId, d.jenis, d.rel, d.sha, mode, d.idDokumen, user.id, at);
    return doActionInTx(db, user, regId, "ttd_undangan");
  });
}

function usersByRole(db: DB, role: string, prodi?: string): number[] {
  return all<{ id: number }>(
    db,
    prodi
      ? "SELECT id FROM users WHERE role = ? AND prodi = ? AND aktif = 1"
      : "SELECT id FROM users WHERE role = ? AND aktif = 1",
    ...(prodi ? [role, prodi] : [role]),
  ).map((u) => u.id);
}

/** Siapa yang harus bertindak pada status tertentu. */
export function actorsFor(db: DB, reg: Registration, status: Status): number[] {
  const panel = [reg.promotor_id, reg.kopromotor_id, ...examinersOf(db, reg.id).map((e) => e.user_id)];
  switch (status) {
    case "DRAF":
    case "LEMBAR_DISAHKAN":
    case "DIKEMBALIKAN":
      return [reg.mahasiswa_id];
    case "MENUNGGU_PROMOTOR":
      return [reg.promotor_id];
    case "MENUNGGU_KOPROMOTOR":
      return [reg.kopromotor_id];
    case "MENUNGGU_KOORPRODI":
    case "MENUNGGU_KOORPRODI_PENGUJI":
      return usersByRole(db, "koorprodi", reg.prodi);
    case "MENUNGGU_DEKAN":
    case "MENUNGGU_DEKAN_PENGUJI":
    case "MENUNGGU_TTD_DEKAN":
      return usersByRole(db, "dekan");
    case "MENUNGGU_VERIFIKASI":
    case "TERVERIFIKASI":
    case "JADWAL_DISEPAKATI":
    case "SIAP_DISTRIBUSI":
      return usersByRole(db, "admin");
    case "PENJADWALAN":
      return [...usersByRole(db, "admin"), ...panel];
    case "TERDISTRIBUSI":
      return all<{ user_id: number }>(db, "SELECT user_id FROM distributions WHERE reg_id = ?", reg.id).map((d) => d.user_id);
    case "SELESAI":
      return [reg.mahasiswa_id, ...usersByRole(db, "admin")];
  }
}

function logEvent(db: DB, reg: Registration, userId: number | null, aksi: string, step: string | null, dari?: Status, ke?: Status, catatan?: string) {
  run(
    db,
    "INSERT INTO events(reg_id, user_id, step, aksi, dari, ke, catatan, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    reg.id,
    userId,
    step,
    aksi,
    dari ?? null,
    ke ?? null,
    catatan?.trim() || null,
    nowIso(),
  );
  run(db, "UPDATE registrations SET updated_at = ? WHERE id = ?", nowIso(), reg.id);
}

function setStatus(db: DB, reg: Registration, to: Status) {
  run(db, "UPDATE registrations SET status = ?, status_since = ?, updated_at = ? WHERE id = ?", to, nowIso(), nowIso(), reg.id);
}

/* ---------------- operasi mahasiswa ---------------- */

export interface RegInput {
  judul: string;
  prodi: string;
  angkatan?: string;
  telepon?: string;
  abstrak?: string;
  promotor_id: number;
  kopromotor_id: number;
}

function validateRegInput(db: DB, user: User, d: RegInput) {
  if (!d.judul?.trim() || d.judul.trim().length < 10) throw new WorkflowError("Judul proposal minimal 10 karakter.");
  if (!PRODI.includes(d.prodi as (typeof PRODI)[number])) throw new WorkflowError("Program studi tidak dikenal.");
  if (!d.promotor_id || !d.kopromotor_id) throw new WorkflowError("Pilih Promotor dan Ko-promotor.");
  if (d.promotor_id === d.kopromotor_id) throw new WorkflowError("Promotor dan Ko-promotor harus orang yang berbeda.");
  for (const id of [d.promotor_id, d.kopromotor_id]) {
    const u = get<User>(db, "SELECT * FROM users WHERE id = ?", id);
    if (!u || !["dosen", "koorprodi", "dekan"].includes(u.role) || id === user.id)
      throw new WorkflowError("Promotor/Ko-promotor harus dosen terdaftar.");
  }
}

export function createRegistration(db: DB, user: User, d: RegInput): number {
  if (user.role !== "mahasiswa") throw new WorkflowError("Hanya mahasiswa yang dapat membuat pendaftaran.");
  validateRegInput(db, user, d);
  const open = get(db, "SELECT 1 FROM registrations WHERE mahasiswa_id = ? AND status <> 'SELESAI'", user.id);
  if (open) throw new WorkflowError("Anda masih memiliki pendaftaran ujian proposal yang sedang berjalan.");
  return tx(db, () => {
    const year = new Date().getFullYear();
    const n = (get<{ c: number }>(db, "SELECT COUNT(*) c FROM registrations WHERE kode LIKE ?", `UP-${year}-%`)?.c ?? 0) + 1;
    const kode = `UP-${year}-${String(n).padStart(4, "0")}`;
    const at = nowIso();
    const res = run(
      db,
      `INSERT INTO registrations(kode, mahasiswa_id, prodi, judul, angkatan, telepon, abstrak, promotor_id, kopromotor_id,
        status, status_since, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAF', ?, ?, ?)`,
      kode, user.id, d.prodi, d.judul.trim(), d.angkatan?.trim() || null, d.telepon?.trim() || null,
      d.abstrak?.trim() || null, d.promotor_id, d.kopromotor_id, at, at, at,
    );
    const reg = getReg(db, Number(res.lastInsertRowid))!;
    logEvent(db, reg, user.id, "Membuat draf pendaftaran", "1a", undefined, "DRAF");
    if (d.telepon?.trim()) run(db, "UPDATE users SET telepon = COALESCE(telepon, ?) WHERE id = ?", d.telepon.trim(), user.id);
    return reg.id;
  });
}

const EDITABLE: Status[] = ["DRAF", "LEMBAR_DISAHKAN", "DIKEMBALIKAN"];

export function updateRegistration(db: DB, user: User, reg: Registration, d: RegInput) {
  if (reg.mahasiswa_id !== user.id || !EDITABLE.includes(reg.status))
    throw new WorkflowError("Data pendaftaran tidak dapat diubah pada tahap ini.");
  // Judul, promotor dan prodi terkunci setelah lembar persetujuan disahkan.
  if (reg.status !== "DRAF") {
    d = { ...d, judul: reg.judul, prodi: reg.prodi, promotor_id: reg.promotor_id, kopromotor_id: reg.kopromotor_id };
  }
  validateRegInput(db, user, d);
  tx(db, () => {
    run(
      db,
      `UPDATE registrations SET judul=?, prodi=?, angkatan=?, telepon=?, abstrak=?, promotor_id=?, kopromotor_id=? WHERE id=?`,
      d.judul.trim(), d.prodi, d.angkatan?.trim() || null, d.telepon?.trim() || null, d.abstrak?.trim() || null,
      d.promotor_id, d.kopromotor_id, reg.id,
    );
    logEvent(db, reg, user.id, "Memperbarui data pendaftaran", reg.status === "DRAF" ? "1a" : "2");
  });
}

export function uploadFile(
  db: DB,
  uploadDir: string,
  user: User,
  reg: Registration,
  jenis: string,
  file: { name: string; type: string; bytes: Uint8Array },
) {
  const doc = DOC_TYPES.find((d) => d.id === jenis);
  if (!doc) throw new WorkflowError("Jenis dokumen tidak dikenal.");
  if (reg.mahasiswa_id !== user.id) throw new WorkflowError("Hanya mahasiswa pemilik yang dapat mengunggah.");
  // Naskah proposal yang disahkan tidak boleh diganti setelah lembar persetujuan berjalan.
  const allowed: Status[] = jenis === "proposal" ? ["DRAF"] : EDITABLE;
  if (!allowed.includes(reg.status))
    throw new WorkflowError(
      jenis === "proposal"
        ? "Naskah proposal terkunci setelah diajukan untuk pengesahan."
        : "Dokumen tidak dapat diunggah pada tahap ini.",
    );
  if (!file.bytes.byteLength) throw new WorkflowError("Berkas kosong.");
  if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new WorkflowError("Ukuran berkas maksimal 20 MB.");
  const ext = extname(file.name).toLowerCase();
  if (!ALLOWED_EXT.has(ext)) throw new WorkflowError("Format berkas harus PDF, DOC/DOCX, JPG/PNG, atau ZIP.");
  if (jenis === "proposal" && ext !== ".pdf" && ext !== ".docx" && ext !== ".doc")
    throw new WorkflowError("Naskah proposal harus PDF atau DOC/DOCX.");
  const dir = join(uploadDir, String(reg.id));
  mkdirSync(dir, { recursive: true });
  const stored = `${randomUUID()}${ext}`;
  writeFileSync(join(dir, stored), file.bytes);
  tx(db, () => {
    if (jenis !== "pendukung") run(db, "UPDATE files SET aktif = 0 WHERE reg_id = ? AND jenis = ?", reg.id, jenis);
    run(
      db,
      `INSERT INTO files(reg_id, jenis, nama_asli, mime, ukuran, path, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      reg.id, jenis, file.name.slice(0, 200), file.type || "application/octet-stream", file.bytes.byteLength,
      join(String(reg.id), stored), user.id, nowIso(),
    );
    logEvent(db, reg, user.id, `Mengunggah ${doc.label}: ${file.name}`, reg.status === "DRAF" ? "1a" : "2");
  });
}

export function removeFile(db: DB, user: User, reg: Registration, fileId: number) {
  const f = get<FileRow>(db, "SELECT * FROM files WHERE id = ? AND reg_id = ? AND aktif = 1", fileId, reg.id);
  if (!f) throw new WorkflowError("Berkas tidak ditemukan.");
  const allowed: Status[] = f.jenis === "proposal" ? ["DRAF"] : EDITABLE;
  if (reg.mahasiswa_id !== user.id || !allowed.includes(reg.status)) throw new WorkflowError("Berkas tidak dapat dihapus pada tahap ini.");
  tx(db, () => {
    run(db, "UPDATE files SET aktif = 0 WHERE id = ?", f.id);
    logEvent(db, reg, user.id, `Menghapus berkas ${f.nama_asli}`, null);
  });
}

/* ---------------- operasi Admin Ujian ---------------- */

function requireRel(db: DB, user: User, reg: Registration, rel: Relation, statuses: Status[], what: string) {
  if (!relationsOf(db, user, reg).has(rel)) throw new WorkflowError(`Hanya ${what} yang dapat melakukan ini.`);
  if (!statuses.includes(reg.status)) throw new WorkflowError("Tidak dapat dilakukan pada tahap ini.");
}

export function saveChecklist(db: DB, user: User, reg: Registration, cl: Checklist) {
  requireRel(db, user, reg, "admin", ["MENUNGGU_VERIFIKASI"], "Admin Ujian");
  tx(db, () => {
    run(db, "UPDATE registrations SET checklist = ? WHERE id = ?", JSON.stringify(cl), reg.id);
    const ok = Object.values(cl).filter((c) => c.ok).length;
    logEvent(db, reg, user.id, `Memperbarui daftar periksa kelengkapan (${ok}/${Object.keys(cl).length} sesuai)`, "3");
  });
}

export function setExaminers(db: DB, user: User, reg: Registration, list: { user_id: number; peran: string }[]) {
  requireRel(db, user, reg, "admin", ["TERVERIFIKASI"], "Admin Ujian");
  const ids = list.map((l) => l.user_id);
  if (new Set(ids).size !== ids.length) throw new WorkflowError("Penguji tidak boleh ganda.");
  if (list.length > MAX_PENGUJI) throw new WorkflowError(`Penguji paling banyak ${MAX_PENGUJI} orang.`);
  for (const l of list) {
    const u = get<User>(db, "SELECT * FROM users WHERE id = ?", l.user_id);
    if (!u || !["dosen", "koorprodi", "dekan"].includes(u.role)) throw new WorkflowError("Penguji harus dosen terdaftar.");
    if (l.user_id === reg.promotor_id || l.user_id === reg.kopromotor_id)
      throw new WorkflowError("Tim Promotor sudah otomatis menjadi anggota; pilih dosen lain sebagai penguji.");
    if (!PERAN_UJI.includes(l.peran as (typeof PERAN_UJI)[number])) throw new WorkflowError("Peran penguji tidak dikenal.");
  }
  tx(db, () => {
    run(db, "DELETE FROM examiners WHERE reg_id = ?", reg.id);
    list.forEach((l, i) => run(db, "INSERT INTO examiners(reg_id, user_id, peran, urutan) VALUES (?, ?, ?, ?)", reg.id, l.user_id, l.peran, i + 1));
    logEvent(db, reg, user.id, `Menyusun draf tim penguji (${list.length} orang)`, "4a");
  });
}

export function addSlot(db: DB, user: User, reg: Registration, mulai: string, selesai: string) {
  requireRel(db, user, reg, "admin", ["PENJADWALAN"], "Admin Ujian");
  const a = new Date(mulai), b = new Date(selesai);
  if (isNaN(a.getTime()) || isNaN(b.getTime()) || b <= a) throw new WorkflowError("Waktu slot tidak valid.");
  if (a.getTime() < Date.now()) throw new WorkflowError("Slot harus di masa mendatang.");
  tx(db, () => {
    run(db, "INSERT INTO slots(reg_id, mulai, selesai) VALUES (?, ?, ?)", reg.id, a.toISOString(), b.toISOString());
    logEvent(db, reg, user.id, `Mengusulkan slot jadwal ${fmtDateTime(a.toISOString())}`, "5");
    notify(db, actorsFor(db, reg, "PENJADWALAN").filter((id) => id !== user.id), reg.id,
      `${reg.kode}: slot jadwal ujian baru diusulkan — mohon isi ketersediaan.`);
  });
}

export function removeSlot(db: DB, user: User, reg: Registration, slotId: number) {
  requireRel(db, user, reg, "admin", ["PENJADWALAN"], "Admin Ujian");
  tx(db, () => {
    run(db, "DELETE FROM availability WHERE slot_id = ?", slotId);
    run(db, "DELETE FROM slots WHERE id = ? AND reg_id = ?", slotId, reg.id);
    logEvent(db, reg, user.id, "Menghapus slot jadwal", "5");
  });
}

export function setAvailability(db: DB, user: User, reg: Registration, slotId: number, bisa: boolean) {
  const r = relationsOf(db, user, reg);
  if (!(r.has("promotor") || r.has("kopromotor") || r.has("penguji")))
    throw new WorkflowError("Hanya Tim Promotor dan Tim Penguji yang mengisi ketersediaan.");
  if (reg.status !== "PENJADWALAN") throw new WorkflowError("Penjadwalan sudah ditutup.");
  if (!get(db, "SELECT 1 FROM slots WHERE id = ? AND reg_id = ?", slotId, reg.id)) throw new WorkflowError("Slot tidak ditemukan.");
  tx(db, () => {
    run(db, `INSERT INTO availability(slot_id, user_id, bisa) VALUES (?, ?, ?)
      ON CONFLICT(slot_id, user_id) DO UPDATE SET bisa = excluded.bisa`, slotId, user.id, bisa ? 1 : 0);
    logEvent(db, reg, user.id, `Menyatakan ${bisa ? "bersedia" : "tidak bersedia"} pada slot #${slotId}`, "5");
  });
}

export interface ScheduleInput {
  slot_id: number;
  mode: "daring" | "luring";
  ruang?: string;
  zoom_link?: string;
  zoom_meeting_id?: string;
  zoom_passcode?: string;
}

export function chooseSchedule(db: DB, user: User, reg: Registration, s: ScheduleInput) {
  requireRel(db, user, reg, "admin", ["PENJADWALAN"], "Admin Ujian");
  const slot = get<{ mulai: string; selesai: string }>(db, "SELECT * FROM slots WHERE id = ? AND reg_id = ?", s.slot_id, reg.id);
  if (!slot) throw new WorkflowError("Slot tidak ditemukan.");
  if (s.mode !== "daring" && s.mode !== "luring") throw new WorkflowError("Moda ujian tidak dikenal.");
  if (s.zoom_link && !/^https:\/\//.test(s.zoom_link)) throw new WorkflowError("Link Zoom harus diawali https://");
  tx(db, () => {
    run(
      db,
      `UPDATE registrations SET jadwal_mulai=?, jadwal_selesai=?, mode=?, ruang=?, zoom_link=?, zoom_meeting_id=?, zoom_passcode=? WHERE id=?`,
      slot.mulai, slot.selesai, s.mode, s.ruang?.trim() || null,
      s.mode === "daring" ? s.zoom_link?.trim() || null : null,
      s.mode === "daring" ? s.zoom_meeting_id?.trim() || null : null,
      s.mode === "daring" ? s.zoom_passcode?.trim() || null : null,
      reg.id,
    );
    logEvent(db, reg, user.id, `Memilih jadwal ${fmtDateTime(slot.mulai)} (${s.mode})`, "5");
  });
}

export function setNomorSurat(db: DB, user: User, reg: Registration, d: { nomor_undangan: string; nomor_sk: string; zoom_link?: string; zoom_meeting_id?: string; zoom_passcode?: string; ruang?: string }) {
  requireRel(db, user, reg, "admin", ["JADWAL_DISEPAKATI"], "Admin Ujian");
  if (d.zoom_link && !/^https:\/\//.test(d.zoom_link)) throw new WorkflowError("Link Zoom harus diawali https://");
  tx(db, () => {
    run(
      db,
      `UPDATE registrations SET nomor_undangan=?, nomor_sk=?, zoom_link=COALESCE(?, zoom_link), zoom_meeting_id=COALESCE(?, zoom_meeting_id),
        zoom_passcode=COALESCE(?, zoom_passcode), ruang=COALESCE(?, ruang) WHERE id=?`,
      d.nomor_undangan.trim() || null, d.nomor_sk.trim() || null,
      reg.mode === "daring" ? d.zoom_link?.trim() || null : null,
      reg.mode === "daring" ? d.zoom_meeting_id?.trim() || null : null,
      reg.mode === "daring" ? d.zoom_passcode?.trim() || null : null,
      reg.mode === "luring" ? d.ruang?.trim() || null : null,
      reg.id,
    );
    logEvent(db, reg, user.id, "Menyusun output ujian (nomor surat, perangkat ujian)", "6a");
  });
}

/* ---------------- aksi alur kerja ---------------- */

export function actionsFor(db: DB, user: User, reg: Registration) {
  return availableActions(reg.status, relationsOf(db, user, reg), factsOf(db, reg));
}

export function doAction(db: DB, user: User, regId: number, action: ActionId, note?: string) {
  if (!(action in ACTIONS)) throw new WorkflowError("Aksi tidak dikenal.");
  if (action === "ttd_undangan") throw new WorkflowError("Gunakan formulir TTE BSrE untuk menandatangani undangan & SK.");
  return tx(db, () => doActionInTx(db, user, regId, action, note));
}

function doActionInTx(db: DB, user: User, regId: number, action: ActionId, note?: string): Status {
  {
    const reg = getReg(db, regId);
    if (!reg) throw new WorkflowError("Pendaftaran tidak ditemukan.");
    const rel = relationsOf(db, user, reg);
    const from = reg.status;
    const to = transition(action, from, rel, factsOf(db, reg), note);
    const at = nowIso();
    const step = ACTIONS[action].step;
    let stepCode = step;

    switch (action) {
      case "setujui_lembar": {
        const sebagai = ({ MENUNGGU_PROMOTOR: "Promotor", MENUNGGU_KOPROMOTOR: "Ko-promotor", MENUNGGU_KOORPRODI: "Koordinator Program Studi", MENUNGGU_DEKAN: "Dekan FIP UNY" } as Record<string, string>)[from]!;
        stepCode = from === "MENUNGGU_KOORPRODI" ? "1c" : from === "MENUNGGU_DEKAN" ? "1d" : "1b";
        run(db, "INSERT INTO approvals(reg_id, tahap, sebagai, user_id, at) VALUES (?, 'lembar', ?, ?, ?)", reg.id, sebagai, user.id, at);
        break;
      }
      case "tolak_lembar":
        run(db, "UPDATE approvals SET batal = 1 WHERE reg_id = ? AND tahap = 'lembar'", reg.id);
        break;
      case "kirim_pendaftaran":
        run(db, "UPDATE registrations SET checklist = '{}' WHERE id = ?", reg.id);
        break;
      case "teruskan_penguji":
        run(db, "INSERT INTO approvals(reg_id, tahap, sebagai, user_id, at) VALUES (?, 'penguji', 'Koordinator Program Studi', ?, ?)", reg.id, user.id, at);
        break;
      case "setujui_penguji":
        run(db, "INSERT INTO approvals(reg_id, tahap, sebagai, user_id, at) VALUES (?, 'penguji', 'Dekan FIP UNY', ?, ?)", reg.id, user.id, at);
        break;
      case "kembalikan_penguji":
        run(db, "UPDATE approvals SET batal = 1 WHERE reg_id = ? AND tahap = 'penguji'", reg.id);
        break;
      case "ttd_undangan":
        run(db, "UPDATE registrations SET ttd_dekan_at = ?, ttd_dekan_id = ? WHERE id = ?", at, user.id, reg.id);
        break;
      case "kembalikan_undangan":
        run(db, "UPDATE signed_docs SET aktif = 0 WHERE reg_id = ?", reg.id);
        run(db, "UPDATE registrations SET ttd_dekan_at = NULL, ttd_dekan_id = NULL WHERE id = ?", reg.id);
        break;
      case "distribusikan": {
        const rows: [number, string][] = [
          [reg.mahasiswa_id, "Mahasiswa"],
          [reg.promotor_id, "Tim Penguji (Promotor)"],
          [reg.kopromotor_id, "Tim Penguji (Ko-promotor)"],
          ...examinersOf(db, reg.id).map((e) => [e.user_id, `Tim Penguji (${e.peran})`] as [number, string]),
          ...usersByRole(db, "keuangan").map((id) => [id, "Bagian Keuangan Fakultas"] as [number, string]),
        ];
        if (!rows.some(([, p]) => p === "Bagian Keuangan Fakultas"))
          throw new WorkflowError("Belum ada akun Bagian Keuangan Fakultas yang aktif.");
        run(db, "DELETE FROM distributions WHERE reg_id = ?", reg.id);
        for (const [uid, pihak] of rows)
          run(db, "INSERT OR IGNORE INTO distributions(reg_id, user_id, pihak, sent_at) VALUES (?, ?, ?, ?)", reg.id, uid, pihak, at);
        break;
      }
    }

    setStatus(db, reg, to);
    logEvent(db, reg, user.id, ACTIONS[action].label, stepCode, from, to, note);

    let pesan = `${reg.kode}: ${STATUS_LABEL[to]}${note?.trim() ? ` — catatan: ${note.trim()}` : ""}`;
    if (to === "TERDISTRIBUSI") {
      const r = getReg(db, reg.id)!;
      pesan += `\nUjian proposal disertasi "${r.judul}" dijadwalkan ${r.jadwal_mulai ? fmtDateTime(r.jadwal_mulai) : "-"}, ${r.mode === "daring" ? `daring melalui Zoom: ${r.zoom_link ?? "-"}${r.zoom_meeting_id ? ` (ID ${r.zoom_meeting_id}${r.zoom_passcode ? `, passcode ${r.zoom_passcode}` : ""})` : ""}` : `luring di ${r.ruang ?? "-"}`}. Undangan, SK Ujian ber-TTE, dan perangkat ujian dapat diunduh di aplikasi; mohon konfirmasi penerimaan.`;
    } else if (actorsFor(db, { ...reg, status: to }, to).length) {
      pesan += "\nMohon tindak lanjut melalui aplikasi.";
    }
    notify(db, [reg.mahasiswa_id, ...actorsFor(db, { ...reg, status: to }, to)].filter((id) => id !== user.id), reg.id, pesan, `${reg.kode} — ${STATUS_LABEL[to]}`);
    return to;
  }
}

export function confirmReceipt(db: DB, user: User, reg: Registration) {
  if (reg.status !== "TERDISTRIBUSI") throw new WorkflowError("Dokumen belum didistribusikan atau sudah selesai.");
  const d = get<{ received_at: string | null }>(db, "SELECT received_at FROM distributions WHERE reg_id = ? AND user_id = ?", reg.id, user.id);
  if (!d) throw new WorkflowError("Anda bukan penerima distribusi ini.");
  if (d.received_at) return reg.status;
  return tx(db, () => {
    run(db, "UPDATE distributions SET received_at = ? WHERE reg_id = ? AND user_id = ?", nowIso(), reg.id, user.id);
    logEvent(db, reg, user.id, "Mengonfirmasi penerimaan undangan, perangkat ujian & SK Ujian", "6c");
    const pending = get<{ c: number }>(db, "SELECT COUNT(*) c FROM distributions WHERE reg_id = ? AND received_at IS NULL", reg.id)!.c;
    if (pending === 0) {
      setStatus(db, reg, "SELESAI");
      logEvent(db, reg, null, "Seluruh penerima telah menerima — proses SOP selesai", "6c", "TERDISTRIBUSI", "SELESAI");
      notify(db, actorsFor(db, reg, "SELESAI"), reg.id, `${reg.kode}: seluruh output ujian telah diterima. Proses selesai.`);
      return "SELESAI" as Status;
    }
    return reg.status;
  });
}

/* ---------------- kotak tugas & SLA ---------------- */

/** Batas waktu tahap dalam hari kerja (Pengaturan → Batas waktu). */
export function slaHari(db: DB, stepCode: string): number {
  const def = STEPS.find((s) => s.code === stepCode)?.defaultSlaHari ?? 0;
  return Number(getSetting(db, `sla_hari.${stepCode}`, String(def))) || 0;
}

export function hariLibur(db: DB): Set<string> {
  return parseLibur(getSetting(db, "sla.libur", ""));
}

export function slaOf(db: DB, reg: Registration, now = new Date()): SlaInfo | null {
  const i = currentStepIndex(reg.status);
  const st = STEPS[i];
  if (!st) return null;
  return slaInfo(new Date(reg.status_since), slaHari(db, st.code), hariLibur(db), now);
}

/** Mengirim pengingat satu kali untuk setiap tahap yang melewati batas waktu. */
export function sendReminders(db: DB, now = new Date()): number {
  let n = 0;
  for (const reg of all<Registration>(db, "SELECT * FROM registrations WHERE status <> 'SELESAI'")) {
    const sla = slaOf(db, reg, now);
    if (!sla?.terlambat) continue;
    if (get(db, "SELECT 1 FROM reminders WHERE reg_id = ? AND status_since = ?", reg.id, reg.status_since)) continue;
    const st = STEPS[currentStepIndex(reg.status)]!;
    tx(db, () => {
      run(db, "INSERT INTO reminders(reg_id, status_since, at) VALUES (?, ?, ?)", reg.id, reg.status_since, nowIso());
      const actors = actorsFor(db, reg, reg.status);
      notify(db, [...actors, ...usersByRole(db, "admin")], reg.id,
        `${reg.kode}: tahap ${st.code} (${STATUS_LABEL[reg.status]}) melewati batas waktu ${sla.hari} hari kerja (batas ${fmtDateTime(sla.batas.toISOString())}). Mohon segera ditindaklanjuti.`,
        `Pengingat batas waktu — ${reg.kode}`);
    });
    n++;
  }
  return n;
}

/* ---------------- profil ---------------- */

export function updateProfile(db: DB, user: User, d: { telepon?: string; nik?: string }) {
  const tel = d.telepon?.trim() || null;
  const nik = d.nik?.replace(/\s/g, "") || null;
  if (nik && !/^\d{16}$/.test(nik)) throw new WorkflowError("NIK harus 16 digit angka.");
  if (tel && !/^[+\d][\d\s-]{7,18}$/.test(tel)) throw new WorkflowError("Nomor WhatsApp tidak valid.");
  run(db, "UPDATE users SET telepon = ?, nik = ? WHERE id = ?", tel, nik, user.id);
}

/* ---------------- penilaian ujian ---------------- */

export interface ScoreRow {
  reg_id: number;
  user_id: number;
  nilai: string;
  keputusan: Keputusan | null;
  saran: string | null;
  submitted_at: string | null;
  updated_at: string;
}

export function panelOf(db: DB, reg: Registration) {
  return [
    { user_id: reg.promotor_id, peran: "Promotor" },
    { user_id: reg.kopromotor_id, peran: "Ko-promotor" },
    ...examinersOf(db, reg.id).map((e) => ({ user_id: e.user_id, peran: e.peran })),
  ];
}

export function scoresOf(db: DB, regId: number): ScoreRow[] {
  return all<ScoreRow>(db, "SELECT * FROM scores WHERE reg_id = ?", regId);
}

export function parseNilai(s: ScoreRow | undefined): number[] {
  try {
    const v = JSON.parse(s?.nilai ?? "[]") as unknown;
    return Array.isArray(v) ? v.map((x) => (typeof x === "number" ? x : NaN)) : [];
  } catch {
    return [];
  }
}

export function canScore(db: DB, user: User, reg: Registration) {
  return (reg.status === "TERDISTRIBUSI" || reg.status === "SELESAI") && panelOf(db, reg).some((p) => p.user_id === user.id);
}

export function saveScore(db: DB, user: User, reg: Registration, d: { nilai: (number | null)[]; keputusan: string | null; saran: string; kirim: boolean }) {
  if (!canScore(db, user, reg)) throw new WorkflowError("Penilaian hanya diisi Tim Promotor dan Tim Penguji setelah undangan didistribusikan.");
  const prev = get<ScoreRow>(db, "SELECT * FROM scores WHERE reg_id = ? AND user_id = ?", reg.id, user.id);
  if (prev?.submitted_at) throw new WorkflowError("Penilaian sudah dikirim dan terkunci.");
  if (d.nilai.length !== KOMPONEN_NILAI.length) throw new WorkflowError("Jumlah komponen nilai tidak sesuai.");
  for (const n of d.nilai) if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) throw new WorkflowError("Nilai angka harus 0–100.");
  if (d.keputusan && !(d.keputusan in KEPUTUSAN)) throw new WorkflowError("Keputusan tidak dikenal.");
  if (d.kirim && (d.nilai.some((n) => n === null) || !d.keputusan)) throw new WorkflowError("Lengkapi semua nilai dan keputusan sebelum mengirim.");
  const at = nowIso();
  tx(db, () => {
    run(db, `INSERT INTO scores(reg_id, user_id, nilai, keputusan, saran, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(reg_id, user_id) DO UPDATE SET nilai = excluded.nilai, keputusan = excluded.keputusan, saran = excluded.saran,
      submitted_at = excluded.submitted_at, updated_at = excluded.updated_at`,
      reg.id, user.id, JSON.stringify(d.nilai), d.keputusan, d.saran.trim().slice(0, 5000) || null, d.kirim ? at : null, at);
    if (d.kirim) {
      const nur = hitungNur(d.nilai as number[]);
      logEvent(db, reg, user.id, `Mengirim penilaian ujian (NUR ${nur.toFixed(2)}, ${hurufDari(nur)})`, null);
      const panel = panelOf(db, reg);
      const done = all<{ user_id: number }>(db, "SELECT user_id FROM scores WHERE reg_id = ? AND submitted_at IS NOT NULL", reg.id).length;
      if (done === panel.length)
        notify(db, [reg.mahasiswa_id, ...usersByRole(db, "admin"), ...panel.map((p) => p.user_id)], reg.id,
          `${reg.kode}: seluruh penguji telah mengirim penilaian ujian proposal. Rekap nilai dan saran perbaikan tersedia di aplikasi.`,
          `${reg.kode} — Rekap penilaian ujian proposal`);
    }
  });
}

export function rekapNilai(db: DB, reg: Registration) {
  const scores = scoresOf(db, reg.id);
  const rows = panelOf(db, reg).map((p) => {
    const s = scores.find((x) => x.user_id === p.user_id && x.submitted_at);
    const nur = s ? hitungNur(parseNilai(s)) : null;
    return { ...p, score: s, nur, huruf: nur === null ? null : hurufDari(nur) };
  });
  const done = rows.filter((r) => r.nur !== null);
  const rata = done.length ? Math.round((done.reduce((a, r) => a + r.nur!, 0) / done.length) * 100) / 100 : null;
  return { rows, rata, huruf: rata === null ? null : hurufDari(rata), lengkap: done.length === rows.length };
}

export interface Task {
  reg: Registration;
  apa: string;
}

export function tasksFor(db: DB, user: User): Task[] {
  const out: Task[] = [];
  for (const reg of listVisible(db, user)) {
    const acts = actionsFor(db, user, reg).filter((a) => a.def.tone !== "danger");
    if (acts.length) {
      out.push({ reg, apa: acts.map((a) => a.def.label).join(" / ") });
      continue;
    }
    const rel = relationsOf(db, user, reg);
    if (reg.status === "PENJADWALAN" && (rel.has("promotor") || rel.has("kopromotor") || rel.has("penguji"))) {
      const kosong = get<{ c: number }>(
        db,
        `SELECT COUNT(*) c FROM slots s WHERE s.reg_id = ? AND NOT EXISTS (SELECT 1 FROM availability a WHERE a.slot_id = s.id AND a.user_id = ?)`,
        reg.id, user.id,
      )!.c;
      if (kosong) out.push({ reg, apa: `Isi ketersediaan untuk ${kosong} slot jadwal` });
    }
    if (reg.status === "TERDISTRIBUSI") {
      const d = get<{ received_at: string | null }>(db, "SELECT received_at FROM distributions WHERE reg_id = ? AND user_id = ?", reg.id, user.id);
      if (d && !d.received_at) out.push({ reg, apa: "Konfirmasi penerimaan undangan, perangkat ujian & SK Ujian" });
    }
  }
  return out;
}

/* ---------------- util ---------------- */

const BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
export const TZ = "Asia/Jakarta";

function partsWib(iso: string) {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000); // WIB = UTC+7 tanpa DST
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
}
export function fmtDate(iso: string) {
  const p = partsWib(iso);
  return `${p.d} ${BULAN[p.m]} ${p.y}`;
}
export function fmtDay(iso: string) {
  const p = partsWib(iso);
  return `${HARI[p.wd]}, ${p.d} ${BULAN[p.m]} ${p.y}`;
}
export function fmtTime(iso: string) {
  const p = partsWib(iso);
  return `${String(p.hh).padStart(2, "0")}.${String(p.mm).padStart(2, "0")} WIB`;
}
export function fmtDateTime(iso: string) {
  return `${fmtDay(iso)} pukul ${fmtTime(iso)}`;
}
/** Nilai input datetime-local (dianggap WIB) → ISO UTC. */
export function wibLocalToIso(v: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return "invalid";
  return new Date(`${v}:00+07:00`).toISOString();
}
