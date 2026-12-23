import { dirname, join } from "node:path";
import { cadangkan } from "../cadangan.js";
import { bacaKunci, DB_PATH } from "../env.js";

const simpan = Number(process.env.HRD_BACKUP_KEEP ?? 14);
if (!Number.isInteger(simpan) || simpan < 1) { console.error("HRD_BACKUP_KEEP harus bilangan bulat minimal 1."); process.exit(1); }
console.log(`Cadangan terenkripsi: ${cadangkan(DB_PATH, bacaKunci(), process.env.HRD_BACKUP_DIR ?? join(dirname(DB_PATH), "cadangan"), simpan)}`);
