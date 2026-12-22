import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS as S, KEYS, type Key, type Komponen } from "../src/scoring.js";
import { fokusFakultas, horizon, susunRencana } from "../src/target.js";

const komponen = (skor: Partial<Record<Key, number | null>>, minimum: Partial<Record<Key, number>> = {}): Komponen[] =>
  KEYS.map((key) => ({ key, skor: key in skor ? skor[key]! : 100, minimum: minimum[key] ?? 0, memenuhi: null }));
const dasar = { bulan: "2026-09", total: 80, lengkap: true, kategori: "Laboran", pendidikan: "D3" as const, pelatihan: [{ tanggal: "2026-01-10", jp: 60 }], kehadiran: null };

describe("target tahunan", () => {
  it("hasil Desember mengarah ke tahun berikutnya", () => {
    expect(horizon("2026-09")).toEqual({ tahun: 2026, sisaBulan: 3 });
    expect(horizon("2026-12")).toEqual({ tahun: 2027, sisaBulan: 12 });
  });
  it("semua tercapai: tanpa saran", () => {
    expect(susunRencana({ ...dasar, komponen: komponen({}) }, S)).toMatchObject({ butir: [], tercapai: 7, dinilai: 7, proyeksi: 80 });
  });
  it("menghitung JP yang kurang, termasuk pelatihan yang hangus sebelum akhir tahun", () => {
    // Target 70% × 60 = 42 JP. Jendela Des 2026 mulai 2024-01-01: 24 JP dari Nov 2023 hangus, 12 JP tersisa.
    const r = susunRencana({ ...dasar, komponen: komponen({ nonformal: 60 }), pelatihan: [{ tanggal: "2023-11-01", jp: 24 }, { tanggal: "2025-05-01", jp: 12 }] }, S);
    expect(r.butir[0]!.saran).toMatch(/30 JP lagi sampai Desember 2026, sekitar 10 JP per bulan\. 24 JP/);
    expect(r.butir[0]!.selisih).toBe(50); // proyeksi akhir tahun 20, target 70
  });
  it("batas keterlambatan memakai rata-rata menit pegawai itu", () => {
    // Potongan per kejadian 5 + 20/10 = 7; (100 − 90) / 7 → 1 kali.
    const r = susunRencana({ ...dasar, komponen: komponen({ ketepatan: 65 }), kehadiran: { kaliTerlambat: 5, totalMenit: 100 } }, S);
    expect(r.butir[0]!.saran).toMatch(/paling banyak 1 kali per bulan, dari 5 kali/);
    expect(r.butir[0]!.dampak).toBe(3.8); // 25 × 15%
    expect(r.proyeksi).toBe(83.8);
  });
  it("target tidak lebih rendah dari syarat sub unit; formal terakhir dan tidak masuk proyeksi", () => {
    const r = susunRencana({ ...dasar, komponen: komponen({ formal: 75, teknis: 82 }, { formal: 85, teknis: 90 }) }, S);
    expect(r.butir.map((b) => [b.key, b.target])).toEqual([["teknis", 90], ["formal", 85]]);
    expect(r.butir[0]!.saran).toContain("keselamatan laboratorium");
    expect(r.butir[1]!.saran).toContain("D4/S1 dari D3");
    expect(r.proyeksi).toBe(82);
  });
  it("kompetensi tanpa data tidak diberi saran", () => {
    expect(susunRencana({ ...dasar, lengkap: false, komponen: komponen({ it: null }) }, S)).toMatchObject({ dinilai: 6, butir: [], proyeksi: null });
  });
  it("fokus fakultas mendahulukan kekurangan berbobot terbesar", () => {
    const r = fokusFakultas("2026-11", [komponen({ teknis: 60, it: 50 }), komponen({ teknis: 70 }), komponen({})], S);
    expect(r).toMatchObject({ tahun: 2026, sisaBulan: 1, pegawai: 3, tercapai: 1 });
    expect(r.butir.map((b) => [b.key, b.jumlah, b.rataSelisih])).toEqual([["teknis", 2, 15], ["it", 1, 20]]);
  });
});
