/**
 * Mesin alur kerja SOP Pendaftaran Ujian Proposal Disertasi FIP UNY.
 * Murni (tanpa I/O) agar dapat diuji: status, aksi, siapa boleh melakukannya,
 * prasyarat, dan pemetaan ke tahap swimlane SOP (1a–6c) beserta 7 pelaksana.
 */

export type Role = "mahasiswa" | "dosen" | "koorprodi" | "dekan" | "admin" | "keuangan";

export const ROLE_LABEL: Record<Role, string> = {
  mahasiswa: "Mahasiswa",
  dosen: "Dosen (Promotor / Penguji)",
  koorprodi: "Koordinator Program Studi",
  dekan: "Dekan FIP UNY",
  admin: "Admin Ujian",
  keuangan: "Bagian Keuangan Fakultas",
};

/** Hubungan seorang pengguna dengan satu pendaftaran. */
export type Relation =
  | "pemilik"
  | "promotor"
  | "kopromotor"
  | "koorprodi"
  | "dekan"
  | "admin"
  | "penguji"
  | "keuangan";

export const STATUSES = [
  "DRAF",
  "MENUNGGU_PROMOTOR",
  "MENUNGGU_KOPROMOTOR",
  "MENUNGGU_KOORPRODI",
  "MENUNGGU_DEKAN",
  "LEMBAR_DISAHKAN",
  "MENUNGGU_VERIFIKASI",
  "DIKEMBALIKAN",
  "TERVERIFIKASI",
  "MENUNGGU_KOORPRODI_PENGUJI",
  "MENUNGGU_DEKAN_PENGUJI",
  "PENJADWALAN",
  "JADWAL_DISEPAKATI",
  "MENUNGGU_TTD_DEKAN",
  "SIAP_DISTRIBUSI",
  "TERDISTRIBUSI",
  "SELESAI",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  DRAF: "Draf — proposal disiapkan mahasiswa",
  MENUNGGU_PROMOTOR: "Menunggu persetujuan Promotor",
  MENUNGGU_KOPROMOTOR: "Menunggu persetujuan Ko-promotor",
  MENUNGGU_KOORPRODI: "Menunggu persetujuan Koordinator Prodi",
  MENUNGGU_DEKAN: "Menunggu persetujuan Dekan",
  LEMBAR_DISAHKAN: "Lembar persetujuan sah — siap mendaftar",
  MENUNGGU_VERIFIKASI: "Menunggu verifikasi kelengkapan oleh Admin Ujian",
  DIKEMBALIKAN: "Berkas dikembalikan — perlu dilengkapi",
  TERVERIFIKASI: "Berkas lengkap — penyusunan tim penguji",
  MENUNGGU_KOORPRODI_PENGUJI: "Usulan tim penguji di Koordinator Prodi",
  MENUNGGU_DEKAN_PENGUJI: "Usulan tim penguji menunggu persetujuan Dekan",
  PENJADWALAN: "Koordinasi jadwal ujian",
  JADWAL_DISEPAKATI: "Jadwal disepakati — penyusunan output ujian",
  MENUNGGU_TTD_DEKAN: "Undangan & SK menunggu TTE Dekan",
  SIAP_DISTRIBUSI: "Undangan & SK ber-TTE — siap didistribusikan",
  TERDISTRIBUSI: "Terdistribusi — menunggu konfirmasi penerimaan",
  SELESAI: "Selesai — seluruh penerima telah menerima",
};

export type ActionId =
  | "ajukan_pengesahan"
  | "setujui_lembar"
  | "tolak_lembar"
  | "kirim_pendaftaran"
  | "kembalikan_berkas"
  | "verifikasi_lengkap"
  | "ajukan_penguji"
  | "teruskan_penguji"
  | "setujui_penguji"
  | "kembalikan_penguji"
  | "tetapkan_jadwal"
  | "ajukan_ttd"
  | "ttd_undangan"
  | "kembalikan_undangan"
  | "distribusikan";

export interface ActionDef {
  label: string;
  step: string;
  /** Status asal dan relasi yang berhak, berpasangan: setiap status asal punya pelakunya sendiri. */
  rules: { from: Status; by: Relation; to: Status }[];
  needsNote?: boolean;
  tone?: "primary" | "danger";
}

export const ACTIONS: Record<ActionId, ActionDef> = {
  ajukan_pengesahan: {
    label: "Ajukan pengesahan lembar persetujuan",
    step: "1a",
    rules: [{ from: "DRAF", by: "pemilik", to: "MENUNGGU_PROMOTOR" }],
    tone: "primary",
  },
  setujui_lembar: {
    label: "Setujui & tandatangani lembar persetujuan",
    step: "1b",
    rules: [
      { from: "MENUNGGU_PROMOTOR", by: "promotor", to: "MENUNGGU_KOPROMOTOR" },
      { from: "MENUNGGU_KOPROMOTOR", by: "kopromotor", to: "MENUNGGU_KOORPRODI" },
      { from: "MENUNGGU_KOORPRODI", by: "koorprodi", to: "MENUNGGU_DEKAN" },
      { from: "MENUNGGU_DEKAN", by: "dekan", to: "LEMBAR_DISAHKAN" },
    ],
    tone: "primary",
  },
  tolak_lembar: {
    label: "Kembalikan proposal ke mahasiswa",
    step: "1b",
    rules: [
      { from: "MENUNGGU_PROMOTOR", by: "promotor", to: "DRAF" },
      { from: "MENUNGGU_KOPROMOTOR", by: "kopromotor", to: "DRAF" },
      { from: "MENUNGGU_KOORPRODI", by: "koorprodi", to: "DRAF" },
      { from: "MENUNGGU_DEKAN", by: "dekan", to: "DRAF" },
    ],
    needsNote: true,
    tone: "danger",
  },
  kirim_pendaftaran: {
    label: "Kirim pendaftaran ujian proposal",
    step: "2",
    rules: [
      { from: "LEMBAR_DISAHKAN", by: "pemilik", to: "MENUNGGU_VERIFIKASI" },
      { from: "DIKEMBALIKAN", by: "pemilik", to: "MENUNGGU_VERIFIKASI" },
    ],
    tone: "primary",
  },
  kembalikan_berkas: {
    label: "Dokumen belum lengkap — kembalikan ke mahasiswa",
    step: "3",
    rules: [{ from: "MENUNGGU_VERIFIKASI", by: "admin", to: "DIKEMBALIKAN" }],
    needsNote: true,
    tone: "danger",
  },
  verifikasi_lengkap: {
    label: "Dokumen lengkap — lanjutkan",
    step: "3",
    rules: [{ from: "MENUNGGU_VERIFIKASI", by: "admin", to: "TERVERIFIKASI" }],
    tone: "primary",
  },
  ajukan_penguji: {
    label: "Ajukan susunan tim penguji ke Koordinator Prodi",
    step: "4a",
    rules: [{ from: "TERVERIFIKASI", by: "admin", to: "MENUNGGU_KOORPRODI_PENGUJI" }],
    tone: "primary",
  },
  teruskan_penguji: {
    label: "Teruskan usulan tim penguji ke Dekan",
    step: "4b",
    rules: [{ from: "MENUNGGU_KOORPRODI_PENGUJI", by: "koorprodi", to: "MENUNGGU_DEKAN_PENGUJI" }],
    tone: "primary",
  },
  setujui_penguji: {
    label: "Setujui penetapan tim penguji",
    step: "4c",
    rules: [{ from: "MENUNGGU_DEKAN_PENGUJI", by: "dekan", to: "PENJADWALAN" }],
    tone: "primary",
  },
  kembalikan_penguji: {
    label: "Kembalikan usulan tim penguji ke Admin Ujian",
    step: "4b",
    rules: [
      { from: "MENUNGGU_KOORPRODI_PENGUJI", by: "koorprodi", to: "TERVERIFIKASI" },
      { from: "MENUNGGU_DEKAN_PENGUJI", by: "dekan", to: "TERVERIFIKASI" },
    ],
    needsNote: true,
    tone: "danger",
  },
  tetapkan_jadwal: {
    label: "Tetapkan jadwal yang disepakati",
    step: "5",
    rules: [{ from: "PENJADWALAN", by: "admin", to: "JADWAL_DISEPAKATI" }],
    tone: "primary",
  },
  ajukan_ttd: {
    label: "Buat output ujian & mintakan TTE Dekan",
    step: "6a",
    rules: [{ from: "JADWAL_DISEPAKATI", by: "admin", to: "MENUNGGU_TTD_DEKAN" }],
    tone: "primary",
  },
  ttd_undangan: {
    label: "Tandatangani undangan & SK Ujian dengan TTE BSrE",
    step: "6b",
    rules: [{ from: "MENUNGGU_TTD_DEKAN", by: "dekan", to: "SIAP_DISTRIBUSI" }],
    tone: "primary",
  },
  kembalikan_undangan: {
    label: "Kembalikan draft undangan untuk diperbaiki",
    step: "6b",
    rules: [{ from: "MENUNGGU_TTD_DEKAN", by: "dekan", to: "JADWAL_DISEPAKATI" }],
    needsNote: true,
    tone: "danger",
  },
  distribusikan: {
    label: "Kirim undangan & SK ber-TTE serta perangkat ujian ke Tim Penguji, Keuangan, Mahasiswa",
    step: "6c",
    rules: [{ from: "SIAP_DISTRIBUSI", by: "admin", to: "TERDISTRIBUSI" }],
    tone: "primary",
  },
};

/** Fakta pendaftaran yang dipakai untuk memeriksa prasyarat sebuah aksi. */
export interface Facts {
  dokumenWajibKurang: string[];
  jumlahPenguji: number;
  jadwalMulai: string | null;
  mode: "daring" | "luring" | null;
  ruang: string | null;
  zoomLink: string | null;
  nomorUndangan: string | null;
  nomorSk: string | null;
  checklistSemuaSesuai: boolean;
  /** Undangan & SK versi terkini sudah ber-TTE. */
  tteLengkap: boolean;
}

export const MIN_PENGUJI = 1;
export const MAX_PENGUJI = 6;

/** Mengembalikan pesan bila prasyarat belum terpenuhi, atau null bila boleh. */
export function precondition(action: ActionId, f: Facts): string | null {
  switch (action) {
    case "ajukan_pengesahan":
      return f.dokumenWajibKurang.includes("proposal") ? "Unggah naskah proposal disertasi terlebih dahulu." : null;
    case "kirim_pendaftaran":
      return f.dokumenWajibKurang.length
        ? `Dokumen wajib belum diunggah: ${f.dokumenWajibKurang.join(", ")}.`
        : null;
    case "verifikasi_lengkap":
      return f.checklistSemuaSesuai ? null : "Tandai seluruh dokumen wajib 'sesuai' pada daftar periksa sebelum melanjutkan.";
    case "ajukan_penguji":
      if (f.jumlahPenguji < MIN_PENGUJI) return `Tetapkan minimal ${MIN_PENGUJI} penguji.`;
      if (f.jumlahPenguji > MAX_PENGUJI) return `Penguji paling banyak ${MAX_PENGUJI} orang.`;
      return null;
    case "tetapkan_jadwal":
      if (!f.jadwalMulai) return "Pilih slot jadwal yang disepakati.";
      if (!f.mode) return "Tentukan moda ujian (daring/luring).";
      if (f.mode === "luring" && !f.ruang) return "Isi ruang ujian untuk ujian luring.";
      if (f.mode === "daring" && !f.zoomLink) return "Isi link Zoom untuk ujian daring.";
      return null;
    case "ajukan_ttd":
      if (!f.nomorUndangan) return "Isi nomor surat undangan.";
      if (!f.nomorSk) return "Isi nomor SK Ujian.";
      if (f.mode === "daring" && !f.zoomLink) return "Link Zoom wajib untuk ujian daring.";
      return null;
    case "ttd_undangan":
      return f.tteLengkap ? null : "Undangan dan SK Ujian belum ditandatangani secara elektronik (TTE BSrE).";
    default:
      return null;
  }
}

export function ruleFor(action: ActionId, status: Status, relations: ReadonlySet<Relation>) {
  return ACTIONS[action].rules.find((r) => r.from === status && relations.has(r.by)) ?? null;
}

export interface Available {
  id: ActionId;
  def: ActionDef;
  to: Status;
  blocked: string | null;
}

/** Aksi yang tersedia bagi pengguna dengan relasi tertentu pada status saat ini. */
export function availableActions(status: Status, relations: ReadonlySet<Relation>, facts: Facts): Available[] {
  const out: Available[] = [];
  for (const id of Object.keys(ACTIONS) as ActionId[]) {
    const rule = ruleFor(id, status, relations);
    if (rule) out.push({ id, def: ACTIONS[id], to: rule.to, blocked: precondition(id, facts) });
  }
  return out;
}

export class WorkflowError extends Error {}

/** Menjalankan transisi; melempar WorkflowError bila tidak berhak/prasyarat gagal. */
export function transition(
  action: ActionId,
  status: Status,
  relations: ReadonlySet<Relation>,
  facts: Facts,
  note?: string,
): Status {
  const rule = ruleFor(action, status, relations);
  if (!rule) throw new WorkflowError("Aksi tidak tersedia untuk Anda pada tahap ini.");
  if (ACTIONS[action].needsNote && !note?.trim()) throw new WorkflowError("Catatan/alasan wajib diisi.");
  const why = precondition(action, facts);
  if (why) throw new WorkflowError(why);
  return rule.to;
}

/* ------------------------------------------------------------------ */
/* Swimlane SOP: 7 pelaksana dan tahap 1a–6c                           */
/* ------------------------------------------------------------------ */

export const LANES = [
  "Mahasiswa",
  "Tim Promotor",
  "Koord. Prodi",
  "Dekan FIP UNY",
  "Admin Ujian",
  "Tim Penguji",
  "Bag. Keuangan Fakultas",
] as const;
export type Lane = (typeof LANES)[number];

export interface Step {
  code: string;
  uraian: string;
  /** Simbol per lajur, sesuai Tabel Swimlane SOP. */
  lanes: Partial<Record<Lane, string>>;
  kelengkapan: string;
  output: string;
  /** Status yang menandakan tahap ini sedang berlangsung. */
  aktif: Status[];
  /** Batas waktu layanan bawaan dalam hari kerja (0 = tidak dipantau). */
  defaultSlaHari: number;
}

export const STEPS: Step[] = [
  {
    code: "1a",
    uraian: "Menyiapkan proposal disertasi dan mengajukan pengesahan lembar persetujuan.",
    lanes: { Mahasiswa: "● Mulai" },
    kelengkapan: "Draf proposal disertasi & format lembar persetujuan",
    output: "Proposal disertasi siap disahkan",
    aktif: ["DRAF"],
    defaultSlaHari: 0,
  },
  {
    code: "1b",
    uraian: "Promotor dan Ko-promotor menandatangani lembar persetujuan.",
    lanes: { "Tim Promotor": "✓ TTD" },
    kelengkapan: "Proposal disertasi & lembar persetujuan",
    output: "Persetujuan Tim Promotor",
    aktif: ["MENUNGGU_PROMOTOR", "MENUNGGU_KOPROMOTOR"],
    defaultSlaHari: 3,
  },
  {
    code: "1c",
    uraian: "Koordinator Program Studi menandatangani lembar persetujuan.",
    lanes: { "Koord. Prodi": "✓ TTD" },
    kelengkapan: "Lembar persetujuan ber-TTD Tim Promotor",
    output: "Persetujuan Koordinator Prodi",
    aktif: ["MENUNGGU_KOORPRODI"],
    defaultSlaHari: 2,
  },
  {
    code: "1d",
    uraian: "Dekan FIP UNY menandatangani lembar persetujuan.",
    lanes: { "Dekan FIP UNY": "✓ TTD" },
    kelengkapan: "Lembar persetujuan ber-TTD Koord. Prodi",
    output: "Lembar persetujuan bertanda tangan lengkap",
    aktif: ["MENUNGGU_DEKAN"],
    defaultSlaHari: 2,
  },
  {
    code: "2",
    uraian:
      "Mendaftar ujian proposal melalui Web Layanan Akademik FIP: mengisi data dan mengunggah proposal disetujui serta dokumen pendukung.",
    lanes: { Mahasiswa: "■ Proses" },
    kelengkapan: "Data mahasiswa, proposal disetujui, dokumen pendukung",
    output: "Data & berkas pendaftaran terkirim di sistem",
    aktif: ["LEMBAR_DISAHKAN", "DIKEMBALIKAN"],
    defaultSlaHari: 0,
  },
  {
    code: "3",
    uraian: "Menerima pendaftaran dan memeriksa kelengkapan dokumen (jika kurang, dikembalikan untuk dilengkapi).",
    lanes: { Mahasiswa: "↺ Revisi (jika kurang)", "Admin Ujian": "◆ Verifikasi" },
    kelengkapan: "Berkas pendaftaran unggahan mahasiswa",
    output: "Status kelengkapan dokumen terverifikasi",
    aktif: ["MENUNGGU_VERIFIKASI"],
    defaultSlaHari: 2,
  },
  {
    code: "4a",
    uraian: "Mengajukan permohonan susunan tim penguji kepada Koordinator Program Studi.",
    lanes: { "Admin Ujian": "■ Proses" },
    kelengkapan: "Berkas lengkap & draf permohonan tim penguji",
    output: "Permohonan tim penguji ke Koord. Prodi",
    aktif: ["TERVERIFIKASI"],
    defaultSlaHari: 1,
  },
  {
    code: "4b",
    uraian: "Menerima dan meneruskan permohonan tim penguji kepada Dekan FIP UNY.",
    lanes: { "Koord. Prodi": "■ Proses" },
    kelengkapan: "Permohonan tim penguji dari Admin Ujian",
    output: "Usulan tim penguji diteruskan ke Dekan",
    aktif: ["MENUNGGU_KOORPRODI_PENGUJI"],
    defaultSlaHari: 2,
  },
  {
    code: "4c",
    uraian: "Menelaah dan memberikan persetujuan penetapan tim penguji ujian proposal.",
    lanes: { "Dekan FIP UNY": "✓ Setuju" },
    kelengkapan: "Usulan tim penguji dari Koord. Prodi",
    output: "Persetujuan resmi tim penguji oleh Dekan",
    aktif: ["MENUNGGU_DEKAN_PENGUJI"],
    defaultSlaHari: 2,
  },
  {
    code: "5",
    uraian: "Menghubungi Tim Promotor dan Tim Penguji untuk menyepakati jadwal pelaksanaan ujian.",
    lanes: { "Tim Promotor": "⇄ Jadwal", "Admin Ujian": "■ Koordinasi", "Tim Penguji": "⇄ Jadwal" },
    kelengkapan: "Persetujuan tim penguji & sarana komunikasi",
    output: "Kesepakatan jadwal pelaksanaan ujian",
    aktif: ["PENJADWALAN"],
    defaultSlaHari: 5,
  },
  {
    code: "6a",
    uraian:
      "Membuat draft undangan, berita acara, form penilaian, daftar hadir, link Zoom (jika daring), dan SK Ujian; memintakan TTE undangan & SK ke Dekan.",
    lanes: { "Admin Ujian": "■ Proses" },
    kelengkapan: "Kesepakatan jadwal, format perangkat ujian, akun Zoom (jika daring)",
    output: "Draft undangan, berita acara, form penilaian, daftar hadir, link Zoom & SK Ujian",
    aktif: ["JADWAL_DISEPAKATI"],
    defaultSlaHari: 2,
  },
  {
    code: "6b",
    uraian: "Menandatangani undangan ujian dan SK Ujian proposal disertasi secara elektronik (TTE BSrE).",
    lanes: { "Dekan FIP UNY": "✓ TTE BSrE" },
    kelengkapan: "Draft undangan ujian dari Admin Ujian",
    output: "Undangan & SK Ujian sah ber-TTE Dekan",
    aktif: ["MENUNGGU_TTD_DEKAN"],
    defaultSlaHari: 2,
  },
  {
    code: "6c",
    uraian:
      "Mengirimkan undangan & SK Ujian ber-TTE Dekan, berita acara, form penilaian, daftar hadir, link Zoom (jika daring), kepada Tim Penguji, Bagian Keuangan Fakultas, dan Mahasiswa.",
    lanes: {
      Mahasiswa: "◎ Terima",
      "Admin Ujian": "■ Distribusi",
      "Tim Penguji": "◎ Terima",
      "Bag. Keuangan Fakultas": "◎ Terima",
    },
    kelengkapan: "Undangan & SK Ujian ber-TTE Dekan, perangkat ujian, link Zoom (jika daring)",
    output: "Seluruh output & SK Ujian diterima Tim Penguji, Bag. Keuangan Fakultas & Mahasiswa",
    aktif: ["SIAP_DISTRIBUSI", "TERDISTRIBUSI"],
    defaultSlaHari: 1,
  },
];

export function currentStepIndex(status: Status): number {
  if (status === "SELESAI") return STEPS.length;
  return STEPS.findIndex((s) => s.aktif.includes(status));
}

export type StepState = "selesai" | "aktif" | "menunggu";
export function stepStates(status: Status): StepState[] {
  const cur = currentStepIndex(status);
  return STEPS.map((_, i) => (i < cur ? "selesai" : i === cur ? "aktif" : "menunggu"));
}

/** Dokumen yang diunggah mahasiswa (Tahap 2), mengacu SOP & laman Layanan Ujian Disertasi FIP. */
export const DOC_TYPES = [
  { id: "proposal", label: "Naskah proposal disertasi (yang telah disetujui)", wajib: true },
  { id: "krs", label: "KRS mata kuliah disertasi (semester berjalan)", wajib: true },
  { id: "dhs", label: "Daftar Hasil Studi (DHS)", wajib: true },
  { id: "pendukung", label: "Dokumen pendukung lainnya", wajib: false },
] as const;
export type DocType = (typeof DOC_TYPES)[number]["id"];

/** Enam output wajib Admin Ujian (SOP butir 2.2). */
export const OUTPUTS = [
  { id: "undangan", label: "Undangan ujian (TTE BSrE Dekan)" },
  { id: "berita-acara", label: "Berita acara ujian proposal" },
  { id: "form-penilaian", label: "Form penilaian ujian proposal" },
  { id: "daftar-hadir", label: "Daftar hadir ujian proposal" },
  { id: "zoom", label: "Link Zoom (jika daring)" },
  { id: "sk", label: "SK Ujian proposal disertasi (TTE BSrE Dekan)" },
] as const;

export const PERAN_UJI = ["Ketua Penguji", "Sekretaris", "Penguji Utama", "Penguji"] as const;

/* ------------------------------------------------------------------ */
/* Form penilaian (mengikuti Format Penilaian Ujian Disertasi FIP UNY)  */
/* ------------------------------------------------------------------ */

export const KOMPONEN_NILAI = [
  { no: 1, label: "Struktur/logika pemikiran dalam penulisan disertasi", bobot: 1.0 },
  { no: 2, label: "Kedalaman dan keluasan teori keilmuan yang relevan dengan disertasi", bobot: 1.5 },
  { no: 3, label: "Argumentasi teoretis dalam menyusun kerangka berpikir", bobot: 1.5 },
  { no: 4, label: "Orisinalitas", bobot: 1.0 },
  { no: 5, label: "Metode: Teknik pengumpulan/keabsahan/analisis data", bobot: 1.5 },
  { no: 6, label: "Kemanfaatan temuan penelitian untuk pengembangan ilmu pengetahuan dan teknologi", bobot: 1.0 },
  { no: 7, label: "Kejelasan presentasi dan argumentasi secara lisan", bobot: 1.5 },
  { no: 8, label: "Penggunaan bahasa baku", bobot: 1.0 },
] as const;
export const TOTAL_BOBOT = KOMPONEN_NILAI.reduce((a, k) => a + k.bobot, 0);

export const KONVERSI = [
  { min: 86, max: 100, huruf: "A" },
  { min: 81, max: 85, huruf: "A-" },
  { min: 76, max: 80, huruf: "B+" },
  { min: 71, max: 75, huruf: "B" },
  { min: 66, max: 70, huruf: "B-" },
  { min: 61, max: 65, huruf: "C+" },
  { min: 56, max: 60, huruf: "C" },
  { min: 41, max: 55, huruf: "D" },
  { min: 0, max: 40, huruf: "E" },
] as const;

export const ALOKASI_WAKTU = [
  ["Pembukaan", "15 menit"],
  ["Pemaparan Ringkasan Proposal Disertasi", "20 menit"],
  ["Penguji Utama I", "20 menit"],
  ["Penguji Utama II", "20 menit"],
  ["Promotor", "10 menit"],
  ["Kopromotor", "10 menit"],
  ["Sekretaris", "10 menit"],
  ["Ketua Penguji", "10 menit"],
  ["Hasil dan Penutup", "5 menit"],
] as const;

export const KEPUTUSAN = { A: "LULUS", B: "LULUS DENGAN PERBAIKAN", C: "TIDAK LULUS" } as const;
export type Keputusan = keyof typeof KEPUTUSAN;

/** Nilai Ujian Rata-rata (NUR) = Σ(B × N) / ΣB (10,0), dibulatkan 2 desimal. */
export function hitungNur(nilai: readonly number[]): number {
  const sum = KOMPONEN_NILAI.reduce((a, k, i) => a + k.bobot * (nilai[i] ?? 0), 0);
  return Math.round((sum / TOTAL_BOBOT) * 100) / 100;
}

/** Konversi skor ke huruf; skor dibulatkan ke bilangan bulat terdekat lebih dulu. */
export function hurufDari(skor: number): string {
  const s = Math.round(skor);
  return KONVERSI.find((k) => s >= k.min && s <= k.max)?.huruf ?? "E";
}
