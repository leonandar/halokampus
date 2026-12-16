import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { DEMO_PASSWORD, seedDemo } from "./seed.js";

// `pnpm --filter @hk/ujian-proposal seed` — membuat akun demo (data fiktif) untuk setiap pelaksana SOP.
const dataDir = process.env.UJIAN_DATA_DIR ?? fileURLToPath(new URL("../data", import.meta.url));
const db = openDb(process.env.UJIAN_DB ?? `${dataDir}/ujian.db`);
seedDemo(db);
console.log(`Akun demo siap. Kata sandi: ${DEMO_PASSWORD}`);
