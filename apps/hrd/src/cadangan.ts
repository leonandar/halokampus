import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Kunci } from "./kripto.js";

const POLA = /^hrd-\d{8}T\d{9}Z\.sqlite\.enc$/;

/** Salinan konsisten tanpa menghentikan layanan, dienkripsi utuh (termasuk nama, NIP, dan skor). */
export function cadangkan(dbPath: string, induk: Buffer, folder: string, simpan: number): string {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const nama = `hrd-${new Date().toISOString().replace(/[-:.]/g, "")}.sqlite.enc`;
  const sementara = join(folder, `.${nama}.tmp`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.prepare("VACUUM INTO ?").run(sementara);
    chmodSync(sementara, 0o600);
    writeFileSync(join(folder, nama), new Kunci(induk).tutup(readFileSync(sementara), "cadangan"), { mode: 0o600, flag: "wx" });
  } finally {
    db.close();
    rmSync(sementara, { force: true });
  }
  // Hanya berkas buatan perintah ini yang dirotasi.
  for (const lama of readdirSync(folder).filter((f) => POLA.test(f)).sort().reverse().slice(simpan)) rmSync(join(folder, lama));
  return join(folder, nama);
}
export function pulihkan(berkas: string, induk: Buffer, tujuan: string) {
  if (existsSync(tujuan)) throw new Error(`${tujuan} sudah ada. Pilih nama lain; berkas lama tidak ditimpa.`);
  writeFileSync(tujuan, new Kunci(induk).buka(readFileSync(berkas), "cadangan"), { mode: 0o600, flag: "wx" });
  const db = new DatabaseSync(tujuan, { readOnly: true });
  try {
    if ((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check !== "ok") throw new Error("Isi cadangan rusak");
  } finally { db.close(); }
}
