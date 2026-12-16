/**
 * Hari kerja (WIB): Senin–Jumat, kecuali tanggal libur yang ditetapkan unit.
 * Batas waktu tahap = akhir hari kerja ke-N setelah tahap dimulai
 * (hari dimulainya tahap tidak dihitung).
 */

const WIB_MS = 7 * 3600_000;

/** Tanggal WIB (YYYY-MM-DD) untuk sebuah instan. */
export function wibDate(d: Date): string {
  return new Date(d.getTime() + WIB_MS).toISOString().slice(0, 10);
}

function dayOfWeek(ymd: string): number {
  return new Date(`${ymd}T00:00:00Z`).getUTCDay();
}

function nextYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function isWorkingDay(ymd: string, libur: ReadonlySet<string>): boolean {
  const w = dayOfWeek(ymd);
  return w !== 0 && w !== 6 && !libur.has(ymd);
}

/** Batas waktu: pukul 23.59.59 WIB pada hari kerja ke-n setelah `since`. */
export function deadline(since: Date, n: number, libur: ReadonlySet<string>): Date {
  let ymd = wibDate(since);
  let left = n;
  while (left > 0) {
    ymd = nextYmd(ymd);
    if (isWorkingDay(ymd, libur)) left--;
  }
  return new Date(new Date(`${ymd}T23:59:59.999+07:00`).getTime());
}

/** Jumlah hari kerja penuh dari tanggal a (eksklusif) sampai b (inklusif), menurut tanggal WIB. */
export function workingDaysBetween(a: Date, b: Date, libur: ReadonlySet<string>): number {
  let ymd = wibDate(a);
  const end = wibDate(b);
  let n = 0;
  while (ymd < end) {
    ymd = nextYmd(ymd);
    if (isWorkingDay(ymd, libur)) n++;
  }
  return n;
}

export function parseLibur(text: string): Set<string> {
  return new Set(
    text
      .split(/[\s,;]+/)
      .map((t) => t.trim())
      .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t)),
  );
}

export interface SlaInfo {
  hari: number;
  batas: Date;
  terlambat: boolean;
  /** Sisa hari kerja (≥0) atau keterlambatan dalam hari kerja (<0). */
  sisa: number;
}

export function slaInfo(since: Date, hari: number, libur: ReadonlySet<string>, now = new Date()): SlaInfo | null {
  if (!hari) return null;
  const batas = deadline(since, hari, libur);
  const terlambat = now.getTime() > batas.getTime();
  const sisa = terlambat ? -Math.max(1, workingDaysBetween(batas, now, libur)) : workingDaysBetween(now, batas, libur);
  return { hari, batas, terlambat, sisa };
}
