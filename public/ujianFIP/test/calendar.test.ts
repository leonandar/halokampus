import { describe, expect, it } from "vitest";
import { deadline, parseLibur, slaInfo, workingDaysBetween } from "../src/calendar.js";

describe("hari kerja (WIB)", () => {
  const none = new Set<string>();
  it("melewati akhir pekan", () => {
    // Jumat 8 Jan 2027 10.00 WIB + 1 hari kerja = Senin 11 Jan 23.59 WIB
    const d = deadline(new Date("2027-01-08T03:00:00Z"), 1, none);
    expect(d.toISOString()).toBe("2027-01-11T16:59:59.999Z");
  });
  it("melewati hari libur yang ditetapkan", () => {
    const libur = parseLibur("2027-01-11\n2027-01-12");
    const d = deadline(new Date("2027-01-08T03:00:00Z"), 1, libur);
    expect(d.toISOString()).toBe("2027-01-13T16:59:59.999Z");
  });
  it("tanggal WIB dipakai, bukan UTC", () => {
    // Senin 4 Jan 2027 23.30 WIB (= 16.30 UTC) → batas 1 hari kerja: Selasa 5 Jan
    expect(deadline(new Date("2027-01-04T16:30:00Z"), 1, none).toISOString()).toBe("2027-01-05T16:59:59.999Z");
  });
  it("sisa dan keterlambatan", () => {
    const since = new Date("2027-01-04T03:00:00Z"); // Senin
    const a = slaInfo(since, 3, none, new Date("2027-01-05T03:00:00Z"))!;
    expect(a.terlambat).toBe(false);
    expect(a.sisa).toBe(2);
    const b = slaInfo(since, 3, none, new Date("2027-01-11T03:00:00Z"))!; // Senin berikutnya
    expect(b.terlambat).toBe(true);
    expect(b.sisa).toBe(-2);
    expect(slaInfo(since, 0, none)).toBeNull();
    expect(workingDaysBetween(new Date("2027-01-08T03:00:00Z"), new Date("2027-01-11T03:00:00Z"), none)).toBe(1);
  });
});
