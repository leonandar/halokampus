import { describe, expect, it } from "vitest";
import { jendela } from "../src/periode.js";
import { bagiPenilai, DEFAULT_SETTINGS as S, hitungSkor, peringkat, type Anggota, type ScoreInput } from "../src/scoring.js";

const r = (n: number) => ({ komunikasi: n, teknis: n, it: n, kerjasama: n });
const dasar: ScoreInput = { pendidikan: "D4/S1", totalJp: 30, atasan: [r(4)], sejawat: [r(3), r(5), r(5)], kehadiran: { kaliTerlambat: 2, totalMenit: 30 }, minimum: { teknis: 85, ketepatan: 80 } };

describe("skor HRD", () => {
  it("cocok dengan hitungan tangan", () => {
    const h = hitungSkor(dasar, S);
    // perilaku: atasan 80×60% + sejawat 86,667×40% = 82,667 → 82,7; ketepatan: 100 − 2×5 − 3×1 = 87
    expect(h.komponen.map((k) => k.skor)).toEqual([85, 50, 82.7, 82.7, 82.7, 82.7, 87]);
    // (85×10 + 50×10 + 82,7×65 + 87×15) / 100 = 80,305
    expect(h.total).toBeCloseTo(80.305, 1);
    expect(h.lengkap).toBe(true);
    expect(h.komponen.find((k) => k.key === "teknis")!.memenuhi).toBe(false);
    expect(h.komponen.find((k) => k.key === "ketepatan")!.memenuhi).toBe(true);
  });
  it("data yang belum ada tidak dianggap nol dan membuat skor tidak lengkap", () => {
    const h = hitungSkor({ ...dasar, atasan: [], sejawat: [], kehadiran: null }, S);
    expect(h.total).toBe(67.5);
    expect(h.lengkap).toBe(false);
    expect(h.komponen[6]).toMatchObject({ skor: null, memenuhi: null });
  });
  it("sejawat di bawah batas minimal tidak dihitung", () => {
    expect(hitungSkor({ ...dasar, sejawat: [r(1)] }, S).komponen[2]!.skor).toBe(80);
    expect(hitungSkor({ ...dasar, atasan: [], sejawat: [r(1)] }, S).komponen[2]!.skor).toBeNull();
  });
  it("skor dibatasi 0–100", () => {
    const h = hitungSkor({ ...dasar, totalJp: 999, kehadiran: { kaliTerlambat: 22, totalMenit: 900 } }, S);
    expect(h.komponen[1]!.skor).toBe(100);
    expect(h.komponen[6]!.skor).toBe(0);
  });
  it("skor sama mendapat peringkat sama", () => {
    expect(peringkat([{ total: 70 }, { total: 90 }, { total: 90 }]).map((x) => x.rank)).toEqual([1, 1, 3]);
  });
  it("jendela pelatihan melintasi tahun", () => {
    expect(jendela("2026-02", 36)).toEqual({ dari: "2023-03-01", sampai: "2026-02-28" });
  });
});

describe("pembagian penilai sejawat", () => {
  const pool: Anggota[] = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, subUnitId: Math.floor(i / 5) + 1, kategoriId: (i % 3) + 1, kepala: i % 5 === 0 }));
  it("tiap pegawai mendapat 3 penilai unik, bukan dirinya, bukan kepala/anggota unit yang sama, beban rata", () => {
    for (let n = 0; n < 50; n++) {
      const a = bagiPenilai(pool, 3);
      const beban = new Map<number, number>();
      for (const p of pool) {
        const raters = a.filter((x) => x.targetId === p.id).map((x) => x.raterId);
        expect(new Set(raters).size).toBe(3);
        for (const id of raters) {
          const q = pool.find((x) => x.id === id)!;
          expect(id).not.toBe(p.id);
          expect(q.subUnitId === p.subUnitId && q.kepala !== p.kepala).toBe(false);
          beban.set(id, (beban.get(id) ?? 0) + 1);
        }
      }
      expect(Math.max(...beban.values())).toBeLessThanOrEqual(4);
    }
  });
  it("mempertahankan penugasan yang sudah ada", () => {
    const a = bagiPenilai(pool, 3, [{ targetId: 2, raterId: 3 }]);
    expect(a.filter((x) => x.targetId === 2)).toHaveLength(2);
    expect(a).not.toContainEqual({ targetId: 2, raterId: 3 });
  });
});
