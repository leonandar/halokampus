import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { get, getSetting, openDb, setSetting } from "./db.js";
import { seedDemo } from "./seed.js";
import { processOutbox } from "./notifier.js";
import { sendReminders } from "./service.js";

const dataDir = process.env.UJIAN_DATA_DIR ?? fileURLToPath(new URL("../data", import.meta.url));
const db = openDb(process.env.UJIAN_DB ?? `${dataDir}/ujian.db`);
const demo = process.env.UJIAN_DEMO !== "false";
if (demo) {
  seedDemo(db);
  // Mode demo: TTE dan notifikasi disimulasikan kecuali Admin mengubahnya di Pengaturan.
  for (const [k, v] of [["tte.mode", "simulasi"], ["notif.email", "simulasi"], ["notif.wa", "simulasi"]] as const)
    if (!get(db, "SELECT 1 FROM settings WHERE key = ?", k)) setSetting(db, k, v);
}

// Rahasia CSRF disimpan di basis data agar stabil antar-restart bila tidak diberikan lewat env.
let secret = process.env.UJIAN_SECRET ?? getSetting(db, "app.secret", "");
if (!secret) {
  secret = randomBytes(32).toString("base64");
  setSetting(db, "app.secret", secret);
}

const handler = createApp({
  db,
  uploadDir: process.env.UJIAN_UPLOAD_DIR ?? `${dataDir}/uploads`,
  secret,
  demo,
  secureCookie: process.env.UJIAN_SECURE_COOKIE === "true",
});

// Pekerja latar: kirim antrean email/WhatsApp tiap 15 detik, periksa batas waktu tiap 15 menit.
let sending = false;
setInterval(async () => {
  if (sending) return;
  sending = true;
  try {
    await processOutbox(db);
  } catch (e) {
    console.error("Gagal memproses antrean notifikasi:", e);
  } finally {
    sending = false;
  }
}, 15_000).unref();
const remind = () => {
  try {
    const n = sendReminders(db);
    if (n) console.log(`Pengingat batas waktu dikirim untuk ${n} pendaftaran.`);
  } catch (e) {
    console.error("Gagal memeriksa batas waktu:", e);
  }
};
remind();
setInterval(remind, 15 * 60_000).unref();

const port = Number(process.env.UJIAN_PORT ?? 3100);
const host = process.env.UJIAN_HOST ?? "127.0.0.1";
createServer(handler).listen(port, host, () => {
  console.log(`Layanan Ujian Proposal Disertasi berjalan di http://${host}:${port}${demo ? " (mode demo aktif)" : ""}`);
});
