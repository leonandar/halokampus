import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { getSetting, openDb, setSetting } from "./db.js";
import { seedDemo } from "./seed.js";

const dataDir = process.env.UJIAN_DATA_DIR ?? fileURLToPath(new URL("../data", import.meta.url));
const db = openDb(process.env.UJIAN_DB ?? `${dataDir}/ujian.db`);
const demo = process.env.UJIAN_DEMO !== "false";
if (demo) seedDemo(db);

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

const port = Number(process.env.UJIAN_PORT ?? 3100);
const host = process.env.UJIAN_HOST ?? "127.0.0.1";
createServer(handler).listen(port, host, () => {
  console.log(`Layanan Ujian Proposal Disertasi berjalan di http://${host}:${port}${demo ? " (mode demo aktif)" : ""}`);
});
