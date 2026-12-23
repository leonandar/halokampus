/** Logika skor murni (tanpa basis data). Semua skor berskala 0–100, makin tinggi makin baik. */
export const KOMPETENSI = [
  { key: "formal", label: "Pendidikan formal" },
  { key: "nonformal", label: "Pendidikan nonformal" },
  { key: "komunikasi", label: "Kemampuan komunikasi" },
  { key: "teknis", label: "Kemampuan teknis" },
  { key: "it", label: "Kemampuan IT" },
  { key: "kerjasama", label: "Kerja sama" },
  { key: "ketepatan", label: "Ketepatan waktu (keterlambatan)" },
] as const;
export type Key = (typeof KOMPETENSI)[number]["key"];
export const KEYS = KOMPETENSI.map((k) => k.key) as Key[];

/** Aspek yang dinilai oleh atasan dan sejawat dengan skala 1–5. */
export const PERILAKU = ["komunikasi", "teknis", "it", "kerjasama"] as const;
export type Perilaku = (typeof PERILAKU)[number];
export type Ratings = Record<Perilaku, number>;

export const PENDIDIKAN = ["SD", "SMP", "SMA/SMK", "D1", "D2", "D3", "D4/S1", "S2", "S3"] as const;
export type Pendidikan = (typeof PENDIDIKAN)[number];

export interface Settings {
  /** Bobot tendik; dosen memakai bobotDosen. */
  bobot: Record<Key, number>;
  bobotDosen: Record<Key, number>;
  bobotAtasan: number; // persen; sisanya sejawat
  penilaiSejawat: number;
  minSejawat: number;
  skorPendidikan: Record<Pendidikan, number>;
  targetJp: number;
  jendelaBulan: number;
  potonganPerKejadian: number;
  potonganPer10Menit: number;
  topLeaderboard: number;
  /** Masa simpan jawaban penilaian dan keterlambatan mentah setelah periode ditutup. */
  retensiPenilaianBulan: number;
  retensiAuditBulan: number;
  /** Target skor akhir tahun; 0 = cukup mengikuti syarat minimal sub unit. */
  targetTahunan: Record<Key, number>;
}

export const DEFAULT_SETTINGS: Settings = {
  bobot: { formal: 10, nonformal: 10, komunikasi: 15, teknis: 25, it: 10, kerjasama: 15, ketepatan: 15 },
  bobotDosen: { formal: 15, nonformal: 15, komunikasi: 20, teknis: 25, it: 10, kerjasama: 10, ketepatan: 5 },
  bobotAtasan: 60,
  penilaiSejawat: 3,
  minSejawat: 2,
  skorPendidikan: { SD: 30, SMP: 45, "SMA/SMK": 60, D1: 65, D2: 70, D3: 75, "D4/S1": 85, S2: 95, S3: 100 },
  targetJp: 60,
  jendelaBulan: 36,
  potonganPerKejadian: 5,
  potonganPer10Menit: 1,
  topLeaderboard: 10,
  retensiPenilaianBulan: 12,
  retensiAuditBulan: 24,
  targetTahunan: { formal: 0, nonformal: 70, komunikasi: 80, teknis: 80, it: 70, kerjasama: 80, ketepatan: 90 },
};

export type Kelompok = "tendik" | "dosen";
export const untukKelompok = (s: Settings, kelompok: Kelompok): Settings => (kelompok === "dosen" ? { ...s, bobot: s.bobotDosen } : s);

export interface ScoreInput {
  pendidikan: Pendidikan;
  /** Total jam pelajaran pelatihan di dalam jendela waktu. */
  totalJp: number;
  atasan: Ratings[];
  sejawat: Ratings[];
  /** null = rekap presensi bulan itu belum diisi. */
  kehadiran: { kaliTerlambat: number; totalMenit: number } | null;
  minimum: Partial<Record<Key, number>>;
}
export interface Komponen {
  key: Key;
  skor: number | null;
  minimum: number;
  /** null bila skor belum ada. */
  memenuhi: boolean | null;
}
export interface ScoreResult {
  komponen: Komponen[];
  /** Rata-rata tertimbang atas komponen yang sudah ada; null bila belum ada satu pun. */
  total: number | null;
  /** Hanya skor lengkap (7 komponen) yang ikut leaderboard. */
  lengkap: boolean;
  jumlahSejawat: number;
  rinci: Record<Perilaku, { atasan: number | null; sejawat: number | null }>;
}

const clamp = (n: number) => Math.min(100, Math.max(0, n));
const round = (n: number, d: number) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function hitungSkor(input: ScoreInput, s: Settings): ScoreResult {
  // Nilai sejawat baru dipakai setelah cukup penilai, agar satu penilai tidak menentukan dan tidak dapat dikenali.
  const sejawat = input.sejawat.length >= s.minSejawat ? input.sejawat : [];
  const rinci = {} as ScoreResult["rinci"];
  const skor: Record<Key, number | null> = {
    formal: s.skorPendidikan[input.pendidikan],
    nonformal: clamp((input.totalJp / s.targetJp) * 100),
    komunikasi: null, teknis: null, it: null, kerjasama: null,
    ketepatan: input.kehadiran
      ? clamp(100 - input.kehadiran.kaliTerlambat * s.potonganPerKejadian - (input.kehadiran.totalMenit / 10) * s.potonganPer10Menit)
      : null,
  };
  for (const p of PERILAKU) {
    const a = mean(input.atasan.map((r) => r[p] * 20));
    const b = mean(sejawat.map((r) => r[p] * 20));
    rinci[p] = { atasan: a === null ? null : round(a, 1), sejawat: b === null ? null : round(b, 1) };
    skor[p] = a !== null && b !== null ? (a * s.bobotAtasan + b * (100 - s.bobotAtasan)) / 100 : (a ?? b);
  }
  let jumlah = 0;
  let bobot = 0;
  const komponen = KEYS.map((key): Komponen => {
    const v = skor[key] === null ? null : round(skor[key], 1);
    const minimum = input.minimum[key] ?? 0;
    if (v !== null) { jumlah += v * s.bobot[key]; bobot += s.bobot[key]; }
    return { key, skor: v, minimum, memenuhi: v === null ? null : v >= minimum };
  });
  return {
    komponen,
    total: bobot > 0 ? round(jumlah / bobot, 2) : null,
    lengkap: komponen.every((k) => k.skor !== null || s.bobot[k.key] === 0), // kompetensi berbobot 0 tidak wajib ada datanya
    jumlahSejawat: input.sejawat.length,
    rinci,
  };
}

/** Peringkat kompetisi standar: skor sama → peringkat sama (1, 1, 3). */
export function peringkat<T extends { total: number }>(rows: T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.total !== sorted[i - 1]!.total) rank = i + 1;
    return { ...r, rank };
  });
}

export interface Anggota { id: number; subUnitId: number | null; kategoriId: number; kepala: boolean }

/**
 * Membagi penilai sejawat: tiap pegawai mendapat hingga `k` penilai. Prioritas: rekan satu sub unit,
 * lalu satu kategori, lalu pegawai lain; beban penilai diratakan dan hasil imbang diacak.
 * Kepala sub unit tidak menjadi sejawat bagi anggotanya sendiri (dan sebaliknya); ia sudah menilai sebagai atasan.
 */
export function bagiPenilai(
  pool: Anggota[], k: number, sudahAda: Array<{ targetId: number; raterId: number }> = [], rand: () => number = Math.random,
): Array<{ targetId: number; raterId: number }> {
  const beban = new Map(pool.map((p) => [p.id, 0]));
  const punya = new Map(pool.map((p) => [p.id, new Set<number>()]));
  for (const a of sudahAda) {
    beban.set(a.raterId, (beban.get(a.raterId) ?? 0) + 1);
    punya.get(a.targetId)?.add(a.raterId);
  }
  const hasil: Array<{ targetId: number; raterId: number }> = [];
  const tingkat = (t: Anggota, r: Anggota) => {
    if (t.kepala && r.kepala) return 0;
    if (t.subUnitId !== null && t.subUnitId === r.subUnitId) return 0;
    return t.kategoriId === r.kategoriId ? 1 : 2;
  };
  const acak = pool.map((p) => ({ p, r: rand() })).sort((a, b) => a.r - b.r).map((x) => x.p);
  // Satu penilai per putaran supaya semua pegawai kebagian secara merata.
  for (let putaran = 0; putaran < k; putaran++) {
    for (const t of acak) {
      const ada = punya.get(t.id)!;
      if (ada.size > putaran) continue;
      const calon = pool
        .filter((r) => r.id !== t.id && !ada.has(r.id) && !(t.kepala !== r.kepala && t.subUnitId !== null && t.subUnitId === r.subUnitId))
        .map((r) => ({ id: r.id, t: tingkat(t, r), b: beban.get(r.id)!, x: rand() }))
        // Beban dibatasi k; di atas itu prioritas turun meski satu sub unit.
        .sort((a, b) => Number(a.b >= k) - Number(b.b >= k) || a.t - b.t || a.b - b.b || a.x - b.x)[0];
      if (!calon) continue;
      ada.add(calon.id);
      beban.set(calon.id, calon.b + 1);
      hasil.push({ targetId: t.id, raterId: calon.id });
    }
  }
  return hasil;
}
