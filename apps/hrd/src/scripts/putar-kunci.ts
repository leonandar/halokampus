import { bukaDb, uraiKunci } from "../env.js";

if (!process.env.HRD_DATA_KEY_BARU) { console.error("Isi HRD_DATA_KEY_BARU dengan kunci pengganti (openssl rand -base64 32). Hentikan layanan dan buat cadangan lebih dulu."); process.exit(1); }
const db = bukaDb();
db.audit(null, "kunci.putar");
db.putarKunci(uraiKunci(process.env.HRD_DATA_KEY_BARU));
console.log("Kunci diganti. Pasang nilai HRD_DATA_KEY_BARU sebagai HRD_DATA_KEY sebelum menjalankan layanan. Cadangan lama tetap memerlukan kunci lama.");
