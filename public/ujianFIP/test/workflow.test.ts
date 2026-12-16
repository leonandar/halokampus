import { describe, expect, it } from "vitest";
import {
  ACTIONS,
  STATUSES,
  STEPS,
  WorkflowError,
  availableActions,
  currentStepIndex,
  hitungNur,
  hurufDari,
  stepStates,
  transition,
  type Facts,
  type Relation,
} from "../src/workflow.js";

const ok: Facts = {
  dokumenWajibKurang: [],
  jumlahPenguji: 3,
  jadwalMulai: "2027-01-10T02:00:00Z",
  mode: "daring",
  ruang: null,
  zoomLink: "https://zoom.us/j/1",
  nomorUndangan: "B/1",
  nomorSk: "1/KPT",
  checklistSemuaSesuai: true,
  tteLengkap: true,
};
const rel = (...r: Relation[]) => new Set(r);

describe("mesin alur SOP", () => {
  it("setiap status (kecuali SELESAI) dipetakan ke tepat satu tahap swimlane", () => {
    for (const s of STATUSES) {
      if (s === "SELESAI") continue;
      expect(STEPS.filter((st) => st.aktif.includes(s))).toHaveLength(1);
    }
    expect(currentStepIndex("SELESAI")).toBe(STEPS.length);
  });

  it("pengesahan lembar berjenjang: Promotor → Ko-promotor → Koord. Prodi → Dekan", () => {
    let s = transition("ajukan_pengesahan", "DRAF", rel("pemilik"), ok);
    expect(s).toBe("MENUNGGU_PROMOTOR");
    expect(() => transition("setujui_lembar", s, rel("kopromotor"), ok)).toThrow(WorkflowError);
    s = transition("setujui_lembar", s, rel("promotor"), ok);
    s = transition("setujui_lembar", s, rel("kopromotor"), ok);
    expect(() => transition("setujui_lembar", s, rel("dekan"), ok)).toThrow(WorkflowError);
    s = transition("setujui_lembar", s, rel("koorprodi"), ok);
    s = transition("setujui_lembar", s, rel("dekan"), ok);
    expect(s).toBe("LEMBAR_DISAHKAN");
  });

  it("verifikasi: berkas kurang dikembalikan (catatan wajib), mahasiswa mengirim ulang", () => {
    expect(() => transition("kembalikan_berkas", "MENUNGGU_VERIFIKASI", rel("admin"), ok, "")).toThrow(/Catatan/);
    const s = transition("kembalikan_berkas", "MENUNGGU_VERIFIKASI", rel("admin"), ok, "KRS belum semester berjalan");
    expect(s).toBe("DIKEMBALIKAN");
    expect(transition("kirim_pendaftaran", s, rel("pemilik"), ok)).toBe("MENUNGGU_VERIFIKASI");
  });

  it("prasyarat: dokumen wajib, daftar periksa, jumlah penguji, Zoom untuk daring, nomor surat", () => {
    expect(() => transition("kirim_pendaftaran", "LEMBAR_DISAHKAN", rel("pemilik"), { ...ok, dokumenWajibKurang: ["krs"] })).toThrow(/krs/);
    expect(() => transition("verifikasi_lengkap", "MENUNGGU_VERIFIKASI", rel("admin"), { ...ok, checklistSemuaSesuai: false })).toThrow();
    expect(() => transition("ajukan_penguji", "TERVERIFIKASI", rel("admin"), { ...ok, jumlahPenguji: 0 })).toThrow();
    expect(() => transition("tetapkan_jadwal", "PENJADWALAN", rel("admin"), { ...ok, zoomLink: null })).toThrow(/Zoom/);
    expect(() => transition("tetapkan_jadwal", "PENJADWALAN", rel("admin"), { ...ok, mode: "luring", ruang: null })).toThrow(/ruang/);
    expect(() => transition("ajukan_ttd", "JADWAL_DISEPAKATI", rel("admin"), { ...ok, nomorSk: null })).toThrow(/SK/);
  });

  it("titik kendali mutu: undangan harus ber-TTD Dekan sebelum didistribusikan", () => {
    expect(() => transition("distribusikan", "MENUNGGU_TTD_DEKAN", rel("admin"), ok)).toThrow(WorkflowError);
    const s = transition("ttd_undangan", "MENUNGGU_TTD_DEKAN", rel("dekan"), ok);
    expect(transition("distribusikan", s, rel("admin"), ok)).toBe("TERDISTRIBUSI");
  });

  it("tim penguji: Koord. Prodi meneruskan, Dekan menyetujui; keduanya dapat mengembalikan", () => {
    expect(availableActions("MENUNGGU_KOORPRODI_PENGUJI", rel("koorprodi"), ok).map((a) => a.id)).toEqual(["teruskan_penguji", "kembalikan_penguji"]);
    expect(transition("setujui_penguji", "MENUNGGU_DEKAN_PENGUJI", rel("dekan"), ok)).toBe("PENJADWALAN");
    expect(transition("kembalikan_penguji", "MENUNGGU_DEKAN_PENGUJI", rel("dekan"), ok, "ganti penguji")).toBe("TERVERIFIKASI");
  });

  it("aksi hanya untuk relasi yang ditentukan", () => {
    for (const [id, def] of Object.entries(ACTIONS))
      for (const r of def.rules) expect(availableActions(r.from, rel("keuangan"), ok).map((a) => a.id)).not.toContain(id);
  });

  it("TTE: Dekan hanya dapat mengesahkan bila undangan & SK sudah ber-TTE", () => {
    expect(() => transition("ttd_undangan", "MENUNGGU_TTD_DEKAN", rel("dekan"), { ...ok, tteLengkap: false })).toThrow(/TTE/);
  });

  it("status tahap", () => {
    const st = stepStates("PENJADWALAN");
    expect(st[STEPS.findIndex((s) => s.code === "5")]).toBe("aktif");
    expect(st[0]).toBe("selesai");
    expect(st.at(-1)).toBe("menunggu");
  });

  it("NUR dan konversi huruf mengikuti format penilaian FIP", () => {
    expect(hitungNur([80, 80, 80, 80, 80, 80, 80, 80])).toBe(80);
    // Σ(B×N) = 1*90+1.5*80+1.5*70+1*85+1.5*75+1*88+1.5*82+1*90 = 813.5 → /10 = 81.35
    expect(hitungNur([90, 80, 70, 85, 75, 88, 82, 90])).toBe(81.35);
    expect(hurufDari(81.35)).toBe("A-");
    expect(hurufDari(85.6)).toBe("A");
    expect(hurufDari(40)).toBe("E");
    expect(hurufDari(41)).toBe("D");
  });
});
