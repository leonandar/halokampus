import { buildApp } from "./app.js";
import { Db } from "./db.js";
import { DB_PATH } from "./env.js";

const produksi = process.env.NODE_ENV === "production";
const app = await buildApp(new Db(DB_PATH), {
  // Di produksi cookie hanya lewat HTTPS; HRD_COOKIE_SECURE=false khusus uji lokal tanpa TLS.
  cookieSecure: process.env.HRD_COOKIE_SECURE ? process.env.HRD_COOKIE_SECURE === "true" : produksi,
  trustProxy: process.env.HRD_TRUST_PROXY === "true",
  logger: true,
});
await app.listen({ port: Number(process.env.HRD_PORT ?? 4200), host: process.env.HRD_HOST ?? "127.0.0.1" });
