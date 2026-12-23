import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Db } from "./db.js";

// Berkas yang dibuat proses ini (basis data, WAL, cadangan) hanya dapat dibaca pemiliknya.
process.umask(0o077);
export const DB_PATH = process.env.HRD_DB_PATH ?? fileURLToPath(new URL("../data/hrd.sqlite", import.meta.url));

export function uraiKunci(teks: string): Buffer {
  const b = Buffer.from(teks.trim(), "base64");
  if (b.length !== 32) throw new Error("Kunci data harus 32 byte (base64). Buat dengan: openssl rand -base64 32");
  return b;
}
/** Di produksi kunci wajib diberikan dari luar. Saat pengembangan, kunci dibuat otomatis di sebelah basis data. */
export function bacaKunci(): Buffer {
  if (process.env.HRD_DATA_KEY) return uraiKunci(process.env.HRD_DATA_KEY);
  if (process.env.HRD_DATA_KEY_FILE) return uraiKunci(readFileSync(process.env.HRD_DATA_KEY_FILE, "utf8"));
  if (process.env.NODE_ENV === "production") throw new Error("HRD_DATA_KEY belum diisi. Buat dengan: openssl rand -base64 32, lalu simpan salinannya di tempat terpisah dari cadangan.");
  const berkas = `${DB_PATH}.key`;
  if (!existsSync(berkas)) {
    mkdirSync(dirname(berkas), { recursive: true, mode: 0o700 });
    writeFileSync(berkas, randomBytes(32).toString("base64"), { mode: 0o600, flag: "wx" });
  }
  return uraiKunci(readFileSync(berkas, "utf8"));
}
export const bukaDb = () => new Db(DB_PATH, bacaKunci());
