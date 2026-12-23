import { pulihkan } from "../cadangan.js";
import { bacaKunci } from "../env.js";

const [berkas, tujuan] = process.argv.slice(2).filter((a) => a !== "--");
if (!berkas || !tujuan) { console.error("Pemakaian: pnpm --filter @hk/hrd pulihkan -- <berkas.sqlite.enc> <tujuan.sqlite>"); process.exit(1); }
pulihkan(berkas, bacaKunci(), tujuan);
console.log(`Dipulihkan ke ${tujuan}. Hentikan layanan sebelum memakainya sebagai HRD_DB_PATH.`);
