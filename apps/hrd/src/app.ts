import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { z, ZodError } from "zod";
import { HttpError, hashSandi, registerAuth, sandiAcak, type Saya } from "./auth.js";
import type { Db } from "./db.js";
import { bukaKembali, hasilPeriode, susunPenugasan, tutupPeriode, type Hasil, type Periode } from "./periode.js";
import { imporPegawai } from "./impor.js";
import { anonimkan, bersihkan, PRIVASI_VERSI, rencanaBersih } from "./privasi.js";
import { KEYS, KOMPETENSI, PENDIDIKAN, PERILAKU, peringkat, untukKelompok, type Pendidikan } from "./scoring.js";
import { fokusFakultas, susunRencana } from "./target.js";

const teks = (max = 150) => z.string().trim().min(1, "Wajib diisi").max(max);
const Id = z.coerce.number().int().positive();
const Kelompok = z.enum(["tendik", "dosen"]);
const persen = z.number().min(0).max(100);
const perKunci = <K extends string, V extends z.ZodTypeAny>(keys: readonly K[], v: V) => z.object(Object.fromEntries(keys.map((k) => [k, v])) as Record<K, V>).strict();
const Tanggal = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().startsWith(s); }, "Tanggal tidak valid");

const PegawaiBody = z.object({
  nip: teks(50), nama: teks(), kategoriId: Id, subUnitId: Id.nullable(), pendidikan: z.enum(PENDIDIKAN),
  jurusan: z.string().trim().max(150).default(""), peran: z.enum(["admin", "pimpinan", "pegawai"]), dinilai: z.boolean(), aktif: z.boolean(),
});
const AlamatBody = z.object({ alamat: z.string().trim().max(300), lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable() }).strict()
  .refine((a) => (a.lat === null) === (a.lng === null), "Titik lokasi tidak lengkap").refine((a) => a.alamat || a.lat === null, "Isi alamat untuk titik lokasi ini");
const SubUnitBody = z.object({ nama: teks(), lokasi: z.string().trim().max(150).default(""), kepalaId: Id.nullable(), minimum: perKunci(KEYS, persen) });
const Bobot = perKunci(KEYS, persen).refine((b) => Math.abs(KEYS.reduce((a, k) => a + b[k], 0) - 100) < 1e-6, "Jumlah bobot harus 100");
const SettingsBody = z.object({
  bobot: Bobot, bobotDosen: Bobot,
  bobotAtasan: persen, penilaiSejawat: z.number().int().min(1).max(10), minSejawat: z.number().int().min(1).max(10),
  skorPendidikan: perKunci(PENDIDIKAN, persen), targetJp: z.number().positive().max(10000), jendelaBulan: z.number().int().min(1).max(120),
  potonganPerKejadian: persen, potonganPer10Menit: persen, topLeaderboard: z.number().int().min(1).max(100),
  retensiPenilaianBulan: z.number().int().min(12).max(120), retensiAuditBulan: z.number().int().min(12).max(120), targetTahunan: perKunci(KEYS, persen),
}).strict().refine((s) => s.minSejawat <= s.penilaiSejawat, "Minimal penilai sejawat tidak boleh melebihi jumlah penilai yang ditugaskan");
const Nilai = z.number().int().min(1).max(5);
const PenilaianBody = z.object({ periodeId: Id, targetId: Id, jenis: z.enum(["sejawat", "atasan"]), nilai: perKunci(PERILAKU, Nilai), catatan: z.string().trim().max(1000).default("") });
const cacah = z.number().int().min(0).max(100000);
const KehadiranBody = z.object({ baris: z.array(z.object({ nip: teks(50), kaliTerlambat: cacah, totalMenit: cacah })).min(1).max(2000) });

const ADMIN = { config: { peran: ["admin" as const] } };
const publik = (f: string) => readFileSync(new URL(`../public/${f}`, import.meta.url));

export async function buildApp(db: Db, opts: { cookieSecure?: boolean; logger?: boolean; trustProxy?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: opts.trustProxy ?? false, bodyLimit: 512 * 1024 });
  await app.register(cookie);
  await app.register(rateLimit, { max: 3000, timeWindow: "1 minute" });
  app.addHook("onSend", async (req, reply) => {
    reply.headers({
      "content-security-policy": "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "permissions-policy": "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
      "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin", "x-frame-options": "DENY",
      ...(opts.cookieSecure ? { "strict-transport-security": "max-age=31536000" } : {}),
      "x-content-type-options": "nosniff", "referrer-policy": "same-origin",
      // Alamat foto memuat nomor versi, jadi aman disimpan di peramban pengguna.
      "cache-control": req.url.startsWith("/api/foto/") && reply.statusCode === 200 ? "private, max-age=86400" : req.url.startsWith("/api/") ? "no-store" : "no-cache",
    });
  });
  app.setErrorHandler((err: Error & { status?: number; statusCode?: number; errcode?: number }, req, reply) => {
    if (err instanceof ZodError) {
      const i = err.issues[0]!;
      return reply.code(400).send({ pesan: `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}` });
    }
    const status = err.status ?? err.statusCode;
    if (status && status < 500) return reply.code(status).send({ pesan: status === 429 ? "Terlalu banyak permintaan, coba lagi sebentar" : err.message });
    if (/UNIQUE constraint/.test(err.message)) return reply.code(409).send({ pesan: "Data dengan nama/nomor tersebut sudah ada" });
    if (/FOREIGN KEY constraint/.test(err.message)) return reply.code(409).send({ pesan: "Data masih dipakai atau rujukannya tidak ditemukan" });
    req.log.error(err);
    return reply.code(500).send({ pesan: "Terjadi kesalahan di server" });
  });
  app.addContentTypeParser("image/jpeg", { parseAs: "buffer", bodyLimit: 300 * 1024 }, (_req, body, done) => done(null, body));
  await registerAuth(app, db, opts.cookieSecure ?? false);

  for (const [url, file, type] of [["/", "index.html", "text/html"], ["/app.js", "app.js", "text/javascript"], ["/style.css", "style.css", "text/css"]] as const) {
    app.get(url, { config: { publik: true } }, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(publik(file)));
  }
  const huruf = readFileSync(createRequire(import.meta.url).resolve("@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2"));
  app.get("/huruf.woff2", { config: { publik: true } }, async (_req, reply) => reply.type("font/woff2").send(huruf));
  const paket = createRequire(import.meta.url);
  for (const [url, file, type] of [["/leaflet.js", "leaflet-src.esm.js", "text/javascript"], ["/leaflet.css", "leaflet.css", "text/css"]] as const) {
    const isi = readFileSync(paket.resolve(`leaflet/dist/${file}`));
    app.get(url, { config: { publik: true } }, async (_req, reply) => reply.type(`${type}; charset=utf-8`).send(isi));
  }
  app.get("/healthz", { config: { publik: true } }, async () => ({ ok: true }));

  // ------------------------------------------------------------ kewenangan
  const periode = (id: unknown): Periode => {
    const p = db.get<Periode>("SELECT * FROM periode WHERE id = ?", Id.parse(id));
    if (!p) throw new HttpError(404, "Periode tidak ditemukan");
    return p;
  };
  const periodeBuka = (id: unknown) => {
    const p = periode(id);
    if (p.status !== "buka") throw new HttpError(409, "Periode sudah ditutup");
    return p;
  };
  const melihatSemua = (s: Saya) => s.peran !== "pegawai";
  /** Mencatat siapa melihat data pribadi orang lain; pembukaan berulang dalam satu jam dicatat sekali. */
  const catatAkses = (s: Saya, aksi: string, subjek: number | null) => {
    if (subjek === s.id) return;
    if (!db.get("SELECT 1 FROM audit WHERE pelaku_id = ? AND aksi = ? AND subjek_id IS ? AND waktu > ?", s.id, aksi, subjek, Date.now() - 3600_000)) db.audit(s.id, aksi, "", subjek);
  };
  const kelompokKategori = () => new Map(db.all<{ id: number; kelompok: "tendik" | "dosen" }>("SELECT id, kelompok FROM kategori").map((k) => [k.id, k.kelompok]));
  const unitDipimpin = (s: Saya) => db.all<{ id: number }>("SELECT id FROM sub_unit WHERE kepala_id = ?", s.id).map((u) => u.id);
  /** Atasan = kepala sub unit; untuk kepala itu sendiri, atau unit tanpa kepala aktif, atasan = pimpinan fakultas. */
  const bawahan = (s: Saya) => db.all<{ id: number; nama: string; kategori: string; sub_unit: string | null }>(
    `SELECT p.id, p.nama, k.nama AS kategori, u.nama AS sub_unit FROM pegawai p
     JOIN kategori k ON k.id = p.kategori_id LEFT JOIN sub_unit u ON u.id = p.sub_unit_id
     LEFT JOIN pegawai kep ON kep.id = u.kepala_id AND kep.aktif = 1
     WHERE p.aktif = 1 AND p.dinilai = 1 AND p.id <> ?1 AND (kep.id = ?1 OR (?2 = 'pimpinan' AND (kep.id IS NULL OR kep.id = p.id)))
     ORDER BY u.nama, p.nama`, s.id, s.peran);

  // ------------------------------------------------------------ data acuan
  app.get("/api/acuan", async (req) => ({
    kompetensi: KOMPETENSI, pendidikan: PENDIDIKAN, perilaku: PERILAKU,
    kategori: db.all("SELECT id, nama, kelompok FROM kategori ORDER BY nama = 'Lainnya', nama"),
    subUnit: db.all<{ minimum: string }>(
      `SELECT u.id, u.nama, u.lokasi, u.kepala_id AS kepalaId, p.nama AS kepala, u.minimum,
              (SELECT COUNT(*) FROM pegawai x WHERE x.sub_unit_id = u.id AND x.aktif = 1) AS jumlah
       FROM sub_unit u LEFT JOIN pegawai p ON p.id = u.kepala_id ORDER BY u.nama`).map((u) => ({ ...u, minimum: JSON.parse(u.minimum) })),
    periode: db.all("SELECT id, bulan, status FROM periode ORDER BY bulan DESC"),
    foto: Object.fromEntries(db.all<{ id: number; versi: number }>("SELECT pegawai_id AS id, versi FROM foto").map((x) => [x.id, x.versi])),
    pengaturan: db.settings(), unitDipimpin: unitDipimpin(req.saya),
    privasiPerlu: db.get<{ v: number }>("SELECT privasi_versi AS v FROM pegawai WHERE id = ?", req.saya.id)!.v < PRIVASI_VERSI,
  }));
  app.post("/api/kategori", ADMIN, async (req) => {
    const { nama, kelompok } = z.object({ nama: teks(80), kelompok: Kelompok.default("tendik") }).parse(req.body);
    const { id } = db.run("INSERT INTO kategori (nama, kelompok) VALUES (?, ?)", nama, kelompok);
    db.audit(req.saya.id, "kategori.tambah", nama);
    return { id };
  });
  app.delete<{ Params: { id: string } }>("/api/kategori/:id", ADMIN, async (req) => {
    if (!db.run("DELETE FROM kategori WHERE id = ?", Id.parse(req.params.id)).changes) throw new HttpError(404, "Kategori tidak ditemukan");
    db.audit(req.saya.id, "kategori.hapus", req.params.id);
    return { ok: true };
  });
  const cekKepala = (id: number | null) => {
    if (id !== null && !db.get("SELECT 1 FROM pegawai WHERE id = ? AND aktif = 1", id)) throw new HttpError(400, "Kepala sub unit harus pegawai aktif");
  };
  app.post("/api/sub-unit", ADMIN, async (req) => {
    const b = SubUnitBody.parse(req.body);
    cekKepala(b.kepalaId);
    const { id } = db.run("INSERT INTO sub_unit (nama, lokasi, kepala_id, minimum) VALUES (?, ?, ?, ?)", b.nama, b.lokasi, b.kepalaId, JSON.stringify(b.minimum));
    db.audit(req.saya.id, "sub_unit.tambah", b.nama);
    return { id };
  });
  app.put<{ Params: { id: string } }>("/api/sub-unit/:id", ADMIN, async (req) => {
    const b = SubUnitBody.parse(req.body);
    cekKepala(b.kepalaId);
    if (!db.run("UPDATE sub_unit SET nama = ?, lokasi = ?, kepala_id = ?, minimum = ? WHERE id = ?", b.nama, b.lokasi, b.kepalaId, JSON.stringify(b.minimum), Id.parse(req.params.id)).changes) throw new HttpError(404, "Sub unit tidak ditemukan");
    db.audit(req.saya.id, "sub_unit.ubah", b.nama);
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/sub-unit/:id", ADMIN, async (req) => {
    if (!db.run("DELETE FROM sub_unit WHERE id = ?", Id.parse(req.params.id)).changes) throw new HttpError(404, "Sub unit tidak ditemukan");
    db.audit(req.saya.id, "sub_unit.hapus", req.params.id);
    return { ok: true };
  });
  app.put("/api/pengaturan", ADMIN, async (req) => {
    const b = SettingsBody.parse(req.body);
    db.run("UPDATE pengaturan SET data = ? WHERE id = 1", JSON.stringify(b));
    db.audit(req.saya.id, "pengaturan.ubah", JSON.stringify(b));
    return { ok: true };
  });

  // ------------------------------------------------------------ pegawai
  const catatanUntuk = (periodeId: number, targetId: number, jenis: "sejawat" | "atasan") => db.all<{ periode_id: number; target_id: number; penilai_id: number; jenis: string; catatan: string | Uint8Array }>(
    "SELECT periode_id, target_id, penilai_id, jenis, catatan FROM penilaian WHERE periode_id = ? AND target_id = ? AND jenis = ? AND selesai = 1 AND catatan <> '' ORDER BY id", periodeId, targetId, jenis).map((c) => db.bukaCatatan(c));
  const KOLOM = `SELECT p.id, p.nip, p.nama, p.kategori_id AS kategoriId, k.nama AS kategori, p.sub_unit_id AS subUnitId, u.nama AS subUnit, u.kepala_id AS kepalaId,
    p.pendidikan, p.jurusan, p.peran, p.dinilai, p.aktif FROM pegawai p JOIN kategori k ON k.id = p.kategori_id LEFT JOIN sub_unit u ON u.id = p.sub_unit_id`;
  type Peg = { id: number; dinilai: number | boolean; aktif: number | boolean; kepalaId: number | null; subUnitId: number | null };
  const rapikan = (p: Peg) => ({ ...p, dinilai: !!p.dinilai, aktif: !!p.aktif });
  app.get("/api/pegawai", { config: { peran: ["admin", "pimpinan"] } }, async () => db.all<Peg>(`${KOLOM} ORDER BY p.aktif DESC, p.nama`).map(rapikan));
  app.post("/api/pegawai", ADMIN, async (req) => {
    const b = PegawaiBody.parse(req.body);
    const sandi = sandiAcak();
    const { id } = db.run(
      "INSERT INTO pegawai (nip, nama, kategori_id, sub_unit_id, pendidikan, jurusan, peran, dinilai, aktif, password_hash) VALUES (?,?,?,?,?,?,?,?,?,?)",
      b.nip, b.nama, b.kategoriId, b.subUnitId, b.pendidikan, b.jurusan, b.peran, +b.dinilai, +b.aktif, await hashSandi(sandi));
    db.audit(req.saya.id, "pegawai.tambah", `#${id}`, id);
    return { id, sandiAwal: sandi };
  });
  app.post("/api/pegawai/impor", ADMIN, async (req) => {
    const b = z.object({ teks: z.string().min(1, "Tempel tabelnya dulu").max(500_000), uji: z.boolean(), buatSubUnit: z.boolean().default(false) }).strict().parse(req.body);
    return imporPegawai(db, b.teks, b.uji, req.saya.id, b.buatSubUnit);
  });
  app.put<{ Params: { id: string } }>("/api/pegawai/:id", ADMIN, async (req) => {
    const id = Id.parse(req.params.id);
    const b = PegawaiBody.parse(req.body);
    if (id === req.saya.id && (b.peran !== "admin" || !b.aktif)) throw new HttpError(400, "Anda tidak dapat mencabut akses admin Anda sendiri");
    if (!db.run("UPDATE pegawai SET nip=?, nama=?, kategori_id=?, sub_unit_id=?, pendidikan=?, jurusan=?, peran=?, dinilai=?, aktif=? WHERE id=?",
      b.nip, b.nama, b.kategoriId, b.subUnitId, b.pendidikan, b.jurusan, b.peran, +b.dinilai, +b.aktif, id).changes) throw new HttpError(404, "Pegawai tidak ditemukan");
    if (!b.aktif) db.run("DELETE FROM sesi WHERE pegawai_id = ?", id);
    db.audit(req.saya.id, "pegawai.ubah", `#${id} peran=${b.peran} aktif=${b.aktif}`, id);
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>("/api/pegawai/:id/reset-sandi", ADMIN, async (req) => {
    const id = Id.parse(req.params.id);
    const sandi = sandiAcak();
    if (!db.run("UPDATE pegawai SET password_hash = ?, wajib_ganti = 1, gagal_masuk = 0, terkunci_sampai = 0 WHERE id = ?", await hashSandi(sandi), id).changes) throw new HttpError(404, "Pegawai tidak ditemukan");
    db.run("DELETE FROM sesi WHERE pegawai_id = ?", id);
    db.audit(req.saya.id, "pegawai.reset_sandi", `#${id}`, id);
    return { sandiAwal: sandi };
  });
  const profilPegawai = (s: Saya, id: number, maksPeriode: number) => {
    const p = db.get<Peg>(`${KOLOM} WHERE p.id = ?`, id);
    const diriSendiri = id === s.id;
    if (!p || !(diriSendiri || melihatSemua(s) || p.kepalaId === s.id)) throw new HttpError(404, "Pegawai tidak ditemukan");
    const min = db.settings().minSejawat;
    // Pegawai hanya melihat periode yang sudah ditutup dan tanpa rincian asal nilai, agar penilai tidak dapat ditebak.
    const riwayat = db.all<Periode>("SELECT * FROM periode ORDER BY bulan DESC LIMIT ?", maksPeriode).flatMap((per) => {
      if (per.status === "buka" && (diriSendiri || !(melihatSemua(s) || p.kepalaId === s.id))) return [];
      const h = hasilPeriode(db, per).find((x) => x.pegawaiId === id);
      if (!h) return [];
      const { rinci, ...umum } = h;
      const boleh = per.status === "tutup" && h.jumlahSejawat >= min;
      const catatan = boleh
        ? catatanUntuk(per.id, id, "sejawat").sort((x, y) => x.localeCompare(y, "id")) // urutan pengisian tidak boleh terbaca
        : [];
      const catatanAtasan = per.status === "tutup"
        ? catatanUntuk(per.id, id, "atasan")
        : [];
      return [{ periode: per, ...umum, catatanAtasan, rinci: !diriSendiri && per.status === "tutup" ? rinci : null, catatan }];
    });
    const pelatihan = db.all<{ id: number; tanggal: string; jp: number }>("SELECT id, nama, penyelenggara, tanggal, jp FROM pelatihan WHERE pegawai_id = ? ORDER BY tanggal DESC", id);
    const final = riwayat.find((r) => r.periode.status === "tutup");
    const hadir = final && db.get<{ kaliTerlambat: number; totalMenit: number }>("SELECT kali_terlambat AS kaliTerlambat, total_menit AS totalMenit FROM kehadiran WHERE periode_id = ? AND pegawai_id = ?", final.periode.id, id);
    const { kategori, pendidikan } = p as unknown as { kategori: string; pendidikan: Pendidikan };
    const target = final ? susunRencana({ bulan: final.periode.bulan, komponen: final.komponen, total: final.total, lengkap: final.lengkap, kategori, pendidikan, pelatihan, kehadiran: hadir ?? null }, untukKelompok(db.settings(), kelompokKategori().get(final.kategoriId) ?? "tendik")) : null;
    return { pegawai: rapikan(p), riwayat, pelatihan, target };
  };
  app.get<{ Params: { id: string } }>("/api/pegawai/:id", async (req) => {
    const id = Id.parse(req.params.id);
    const hasil = profilPegawai(req.saya, id, 12);
    catatAkses(req.saya, "profil.lihat", id);
    return hasil;
  });
  app.post<{ Params: { id: string } }>("/api/pegawai/:id/anonim", ADMIN, async (req) => {
    await anonimkan(db, Id.parse(req.params.id), req.saya.id);
    return { ok: true };
  });

  // ------------------------------------------------------------ hak pegawai atas datanya
  const aksesData = (id: number) => db.all(
    `SELECT a.waktu, a.aksi, p.nama AS pelaku FROM audit a LEFT JOIN pegawai p ON p.id = a.pelaku_id
     WHERE (a.subjek_id = ?1 OR a.aksi = 'peta.lihat') ORDER BY a.id DESC LIMIT 100`, id);
  app.get("/api/privasi", async (req) => ({
    versi: PRIVASI_VERSI, ...db.get<object>("SELECT privasi_versi AS dibaca, privasi_waktu AS waktu FROM pegawai WHERE id = ?", req.saya.id), akses: aksesData(req.saya.id),
  }));
  app.post("/api/privasi/baca", async (req) => {
    db.run("UPDATE pegawai SET privasi_versi = ?, privasi_waktu = ? WHERE id = ?", PRIVASI_VERSI, Date.now(), req.saya.id);
    db.audit(req.saya.id, "privasi.baca", `versi ${PRIVASI_VERSI}`, req.saya.id);
    return { ok: true };
  });
  app.get("/api/privasi/unduh", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { id } = req.saya;
    // Memakai aturan yang sama dengan halaman pegawai: identitas penilai dan hasil sementara tidak ikut.
    const { target: _t, ...profil } = profilPegawai({ ...req.saya, peran: "pegawai" }, id, 1000);
    const foto = db.bacaFoto(id);
    db.audit(id, "privasi.unduh", "", id);
    return {
      dibuat: new Date().toISOString(), ...profil, alamat: db.bacaAlamat(id) ?? null, foto: foto ? `data:image/jpeg;base64,${foto.toString("base64")}` : null,
      keterlambatan: db.all("SELECT p.bulan, h.kali_terlambat AS kaliTerlambat, h.total_menit AS totalMenit FROM kehadiran h JOIN periode p ON p.id = h.periode_id WHERE h.pegawai_id = ? AND p.status = 'tutup' ORDER BY p.bulan", id),
      penilaianYangAndaBerikan: db.all<{ periode_id: number; target_id: number; penilai_id: number; jenis: string; catatan: string | Uint8Array; bulan: string; dinilai: string }>(
        "SELECT n.*, p.bulan, t.nama AS dinilai FROM penilaian n JOIN periode p ON p.id = n.periode_id JOIN pegawai t ON t.id = n.target_id WHERE n.penilai_id = ? AND n.selesai = 1 ORDER BY p.bulan, t.nama", id)
        .map((n) => ({ bulan: n.bulan, dinilai: n.dinilai, jenis: n.jenis, nilai: Object.fromEntries(PERILAKU.map((k) => [k, (n as unknown as Record<string, number>)[k]])), catatan: db.bukaCatatan(n) })),
      riwayatAkses: aksesData(id),
    };
  });
  app.get("/api/privasi/retensi", ADMIN, async () => ({ rencana: rencanaBersih(db), audit: db.periksaAudit() }));
  app.post("/api/privasi/bersihkan", ADMIN, async (req) => bersihkan(db, req.saya.id));

  // Alamat rumah: dilihat pemiliknya, admin, dan pimpinan; diubah pemiliknya dan admin. Kepala sub unit tidak termasuk.
  app.get("/api/peta", { config: { peran: ["admin", "pimpinan"] } }, async (req) => {
    catatAkses(req.saya, "peta.lihat", null);
    return db.all<{ id: number }>(`SELECT p.id, p.nama, k.nama AS kategori, u.nama AS subUnit FROM pegawai p JOIN kategori k ON k.id = p.kategori_id
     LEFT JOIN sub_unit u ON u.id = p.sub_unit_id WHERE p.aktif = 1 ORDER BY p.nama`).map((p) => ({ ...p, ...(db.bacaAlamat(p.id) ?? { alamat: null, lat: null, lng: null }) }));
  });
  app.get<{ Params: { id: string } }>("/api/alamat/:id", async (req) => {
    const id = Id.parse(req.params.id);
    if (id !== req.saya.id && !melihatSemua(req.saya)) throw new HttpError(403, "Alamat ini tidak dapat Anda lihat");
    catatAkses(req.saya, "alamat.lihat", id);
    return db.bacaAlamat(id) ?? { alamat: "", lat: null, lng: null };
  });
  app.put<{ Params: { id: string } }>("/api/alamat/:id", async (req) => {
    const id = Id.parse(req.params.id);
    if (id !== req.saya.id && req.saya.peran !== "admin") throw new HttpError(403, "Anda hanya dapat mengubah alamat Anda sendiri");
    if (!db.get("SELECT 1 FROM pegawai WHERE id = ?", id)) throw new HttpError(404, "Pegawai tidak ditemukan");
    const b = AlamatBody.parse(req.body);
    if (b.alamat) db.simpanAlamat(id, b);
    else db.run("DELETE FROM alamat WHERE pegawai_id = ?", id);
    db.audit(req.saya.id, b.alamat ? "alamat.ubah" : "alamat.hapus", `#${id}`, id); // isi alamat sengaja tidak dicatat
    return { ok: true };
  });
  const bolehFoto = (s: Saya, id: number) => {
    if (id !== s.id && s.peran !== "admin") throw new HttpError(403, "Anda hanya dapat mengubah foto Anda sendiri");
    if (!db.get("SELECT 1 FROM pegawai WHERE id = ?", id)) throw new HttpError(404, "Pegawai tidak ditemukan");
  };
  app.get<{ Params: { id: string } }>("/api/foto/:id", async (req, reply) => {
    const x = db.bacaFoto(Id.parse(req.params.id));
    if (!x) throw new HttpError(404, "Foto belum ada");
    return reply.type("image/jpeg").send(x);
  });
  app.put<{ Params: { id: string } }>("/api/foto/:id", async (req) => {
    const id = Id.parse(req.params.id);
    bolehFoto(req.saya, id);
    const b = req.body;
    if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new HttpError(400, "Berkas foto harus JPEG");
    db.simpanFoto(id, b);
    db.audit(req.saya.id, "foto.ubah", `#${id}`, id);
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/foto/:id", async (req) => {
    const id = Id.parse(req.params.id);
    bolehFoto(req.saya, id);
    db.run("DELETE FROM foto WHERE pegawai_id = ?", id);
    db.audit(req.saya.id, "foto.hapus", `#${id}`, id);
    return { ok: true };
  });
  app.post<{ Params: { id: string } }>("/api/pegawai/:id/pelatihan", ADMIN, async (req) => {
    const id = Id.parse(req.params.id);
    const b = z.object({ nama: teks(200), penyelenggara: z.string().trim().max(150).default(""), tanggal: Tanggal, jp: z.number().int().min(1).max(5000) }).parse(req.body);
    const r = db.run("INSERT INTO pelatihan (pegawai_id, nama, penyelenggara, tanggal, jp) VALUES (?,?,?,?,?)", id, b.nama, b.penyelenggara, b.tanggal, b.jp);
    db.audit(req.saya.id, "pelatihan.tambah", `#${id}`, id);
    return { id: r.id };
  });
  app.delete<{ Params: { id: string } }>("/api/pelatihan/:id", ADMIN, async (req) => {
    if (!db.run("DELETE FROM pelatihan WHERE id = ?", Id.parse(req.params.id)).changes) throw new HttpError(404, "Pelatihan tidak ditemukan");
    db.audit(req.saya.id, "pelatihan.hapus", req.params.id);
    return { ok: true };
  });

  // ------------------------------------------------------------ periode & keterlambatan
  app.post("/api/periode", ADMIN, async (req) => {
    const { bulan } = z.object({ bulan: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Format bulan: YYYY-MM") }).parse(req.body);
    const { id } = db.run("INSERT INTO periode (bulan) VALUES (?)", bulan);
    const penugasan = susunPenugasan(db, periode(id));
    db.audit(req.saya.id, "periode.buka", bulan);
    return { id, penugasan };
  });
  app.post<{ Params: { id: string; aksi: string } }>("/api/periode/:id/:aksi", ADMIN, async (req) => {
    const p = periode(req.params.id);
    let penugasan: number | undefined;
    if (req.params.aksi === "tutup") tutupPeriode(db, periodeBuka(p.id));
    else if (req.params.aksi === "susun-penugasan") penugasan = susunPenugasan(db, periodeBuka(p.id));
    else if (req.params.aksi === "buka-kembali") { if (p.status !== "tutup") throw new HttpError(409, "Periode masih buka"); if (p.penilaian_dihapus) throw new HttpError(409, "Jawaban penilaian bulan ini sudah dihapus sesuai masa simpan, jadi periodenya tidak dapat dibuka lagi"); bukaKembali(db, p); }
    else throw new HttpError(404, "Aksi tidak dikenal");
    db.audit(req.saya.id, `periode.${req.params.aksi}`, p.bulan);
    return { ok: true, penugasan };
  });
  /** Kemajuan pengisian: hanya jumlah, tidak pernah isi nilai per penilai. */
  app.get<{ Params: { id: string } }>("/api/periode/:id/kemajuan", ADMIN, async (req) => db.all(
    `SELECT p.id, p.nama, COUNT(*) AS tugas, SUM(n.selesai) AS selesai FROM penilaian n JOIN pegawai p ON p.id = n.penilai_id
     WHERE n.periode_id = ? AND n.jenis = 'sejawat' GROUP BY p.id ORDER BY SUM(n.selesai) * 1.0 / COUNT(*), p.nama`, periode(req.params.id).id));
  app.get<{ Params: { id: string } }>("/api/periode/:id/kehadiran", ADMIN, async (req) => db.all(
    `SELECT p.id, p.nip, p.nama, h.kali_terlambat AS kaliTerlambat, h.total_menit AS totalMenit FROM pegawai p
     LEFT JOIN kehadiran h ON h.pegawai_id = p.id AND h.periode_id = ? WHERE p.aktif = 1 AND p.dinilai = 1 ORDER BY p.nama`, periode(req.params.id).id));
  app.put<{ Params: { id: string } }>("/api/periode/:id/kehadiran", ADMIN, async (req) => {
    const p = periodeBuka(req.params.id);
    const { baris } = KehadiranBody.parse(req.body);
    db.tx(() => {
      for (const b of baris) {
        if ((b.kaliTerlambat === 0) !== (b.totalMenit === 0)) throw new HttpError(400, `NIP ${b.nip}: jumlah terlambat dan total menit harus sama-sama 0 atau sama-sama terisi`);
        const peg = db.get<{ id: number }>("SELECT id FROM pegawai WHERE nip = ?", b.nip);
        if (!peg) throw new HttpError(400, `NIP ${b.nip} tidak ditemukan; tidak ada data yang disimpan`);
        db.run("INSERT INTO kehadiran VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET kali_terlambat = excluded.kali_terlambat, total_menit = excluded.total_menit", p.id, peg.id, b.kaliTerlambat, b.totalMenit);
      }
    });
    db.audit(req.saya.id, "kehadiran.simpan", `${p.bulan}: ${baris.length} baris`);
    return { tersimpan: baris.length };
  });

  // ------------------------------------------------------------ penilaian sejawat & atasan
  app.get("/api/tugas", async (req) => db.all<Periode>("SELECT * FROM periode WHERE status = 'buka' ORDER BY bulan DESC").map((p) => {
    const isi = db.all<{ periode_id: number; penilai_id: number; target_id: number; jenis: string; selesai: number; catatan: string | Uint8Array }>("SELECT * FROM penilaian WHERE periode_id = ? AND penilai_id = ?", p.id, req.saya.id);
    const bentuk = (t: { id: number; nama: string; kategori: string; sub_unit: string | null }, jenis: string) => {
      const n = isi.find((x) => x.target_id === t.id && x.jenis === jenis) as ((typeof isi)[number] & Record<string, unknown>) | undefined;
      return { targetId: t.id, nama: t.nama, kategori: t.kategori, subUnit: t.sub_unit, jenis, selesai: !!n?.selesai, catatan: n ? db.bukaCatatan(n) : "", nilai: n?.selesai ? Object.fromEntries(PERILAKU.map((k) => [k, n[k]])) : null };
    };
    const rekan = db.all<{ id: number; nama: string; kategori: string; sub_unit: string | null }>(
      `SELECT t.id, t.nama, k.nama AS kategori, u.nama AS sub_unit FROM penilaian n JOIN pegawai t ON t.id = n.target_id JOIN kategori k ON k.id = t.kategori_id
       LEFT JOIN sub_unit u ON u.id = t.sub_unit_id WHERE n.periode_id = ? AND n.penilai_id = ? AND n.jenis = 'sejawat' AND t.aktif = 1 AND t.dinilai = 1 ORDER BY t.nama`, p.id, req.saya.id);
    return { periode: p, tugas: [...bawahan(req.saya).map((t) => bentuk(t, "atasan")), ...rekan.map((t) => bentuk(t, "sejawat"))] };
  }));
  app.post("/api/penilaian", async (req) => {
    const b = PenilaianBody.parse(req.body);
    const p = periodeBuka(b.periodeId);
    const n = PERILAKU.map((k) => b.nilai[k]);
    const catatan = db.tutupCatatan(b.catatan, { periode_id: p.id, target_id: b.targetId, penilai_id: req.saya.id, jenis: b.jenis });
    if (b.jenis === "sejawat") {
      const r = db.run("UPDATE penilaian SET komunikasi=?, teknis=?, it=?, kerjasama=?, catatan=?, selesai=1 WHERE periode_id=? AND target_id=? AND penilai_id=? AND jenis='sejawat'", ...n, catatan, p.id, b.targetId, req.saya.id);
      if (!r.changes) throw new HttpError(403, "Anda tidak ditugaskan menilai pegawai ini");
    } else {
      if (!bawahan(req.saya).some((t) => t.id === b.targetId)) throw new HttpError(403, "Pegawai ini bukan bawahan Anda");
      db.run(`INSERT INTO penilaian (komunikasi, teknis, it, kerjasama, catatan, selesai, periode_id, target_id, penilai_id, jenis) VALUES (?,?,?,?,?,1,?,?,?,'atasan')
              ON CONFLICT DO UPDATE SET komunikasi=excluded.komunikasi, teknis=excluded.teknis, it=excluded.it, kerjasama=excluded.kerjasama, catatan=excluded.catatan`, ...n, catatan, p.id, b.targetId, req.saya.id);
    }
    return { ok: true };
  });

  // ------------------------------------------------------------ rekap & leaderboard
  app.get<{ Querystring: { periode?: string } }>("/api/rekap", async (req) => {
    const p = periode(req.query.periode);
    const unit = unitDipimpin(req.saya);
    if (!melihatSemua(req.saya) && !unit.length) throw new HttpError(403, "Di luar kewenangan peran Anda");
    // Kepala unit tidak melihat skor dirinya sendiri sebelum periode ditutup.
    return hasilPeriode(db, p)
      .filter((h) => melihatSemua(req.saya) || (h.subUnitId !== null && unit.includes(h.subUnitId)))
      .filter((h) => p.status === "tutup" || h.pegawaiId !== req.saya.id)
      .map(({ rinci: _r, ...h }) => h).sort((a, b) => a.nama.localeCompare(b.nama, "id"));
  });
  app.get<{ Querystring: { periode?: string; subUnit?: string; kategori?: string; kelompok?: string } }>("/api/leaderboard", async (req) => {
    const p = periode(req.query.periode);
    const penuh = melihatSemua(req.saya);
    if (!penuh && p.status === "buka") throw new HttpError(403, "Leaderboard terbit setelah periode ditutup");
    const su = penuh && req.query.subUnit ? Id.parse(req.query.subUnit) : null;
    const ka = penuh && req.query.kategori ? Id.parse(req.query.kategori) : null;
    // Pegawai selalu melihat kelompoknya sendiri; admin dan pimpinan memilih.
    const milik = kelompokKategori();
    const jenis = (h: Hasil) => milik.get(h.kategoriId) ?? "tendik";
    const kelompok = !penuh ? milik.get(hasilPeriode(db, p).find((h) => h.pegawaiId === req.saya.id)?.kategoriId ?? db.get<{ k: number }>("SELECT kategori_id AS k FROM pegawai WHERE id = ?", req.saya.id)!.k) ?? "tendik"
      : ka !== null ? milik.get(ka) ?? "tendik"
      : req.query.kelompok ? Kelompok.parse(req.query.kelompok)
      : hasilPeriode(db, p).some((h) => jenis(h) === "tendik") ? "tendik" : "dosen";
    const saring = (h: Hasil) => jenis(h) === kelompok && (su === null || h.subUnitId === su) && (ka === null || h.kategoriId === ka);
    const susun = (per: Periode) => peringkat(hasilPeriode(db, per).filter(saring).filter((h) => h.lengkap).map((h) => ({ pegawaiId: h.pegawaiId, nama: h.nama, kategori: h.kategori, subUnit: h.subUnit, total: h.total! })));
    const sebelum = db.get<Periode>("SELECT * FROM periode WHERE bulan < ? AND status = 'tutup' ORDER BY bulan DESC LIMIT 1", p.bulan);
    const lalu = new Map(sebelum ? susun(sebelum).map((r) => [r.pegawaiId, r.rank]) : []);
    const semua = susun(p).map((r) => ({ ...r, rankLalu: lalu.get(r.pegawaiId) ?? null }));
    const seluruh = hasilPeriode(db, p).filter(saring).length;
    const top = db.settings().topLeaderboard;
    return {
      periode: p, kelompok, bulanPembanding: sebelum?.bulan ?? null, jumlah: semua.length, belumLengkap: penuh ? seluruh - semua.length : null,
      // Pegawai melihat papan atas dan posisinya sendiri; peringkat bawah tidak diumumkan.
      baris: penuh ? semua : semua.filter((r) => r.rank <= top), saya: semua.find((r) => r.pegawaiId === req.saya.id) ?? null,
    };
  });
  /** Ringkasan beranda pimpinan: hasil final terakhir, tren, dan kelengkapan bulan berjalan. */
  app.get("/api/dasbor", { config: { peran: ["admin", "pimpinan"] } }, async () => {
    const rata = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
    const tutup = db.all<Periode>("SELECT * FROM periode WHERE status = 'tutup' ORDER BY bulan DESC LIMIT 6").map((p) => ({ p, h: hasilPeriode(db, p) }));
    const tren = tutup.map(({ p, h }) => ({ bulan: p.bulan, rata: rata(h.filter((x) => x.lengkap).map((x) => x.total!)) })).filter((t) => t.rata !== null).reverse();
    const akhir = tutup[0];
    const lengkap = akhir?.h.filter((x) => x.lengkap) ?? [];
    const kurang = (h: Hasil) => h.komponen.filter((k) => k.memenuhi === false).map((k) => k.key);
    const unit = [...new Set(lengkap.map((h) => h.subUnit))].map((nama) => {
      const x = lengkap.filter((h) => h.subUnit === nama);
      return { nama: nama ?? "Tanpa sub unit", jumlah: x.length, rata: rata(x.map((h) => h.total!)), memenuhi: x.filter((h) => !kurang(h).length).length };
    }).sort((a, b) => b.rata! - a.rata!);
    const buka = db.get<Periode>("SELECT * FROM periode WHERE status = 'buka' ORDER BY bulan DESC LIMIT 1");
    const hitung = (sql: string) => db.get<{ n: number }>(sql, buka!.id)!.n;
    const dinilai = "SELECT id FROM pegawai WHERE aktif = 1 AND dinilai = 1";
    const pegawai = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM (${dinilai})`)!.n;
    const milik = kelompokKategori();
    const teratas = (kelompok: string) => peringkat(lengkap.filter((h) => (milik.get(h.kategoriId) ?? "tendik") === kelompok).map((h) => ({ pegawaiId: h.pegawaiId, nama: h.nama, subUnit: h.subUnit, total: h.total! }))).slice(0, 5);
    const jumlahKurang = lengkap.map((h) => kurang(h).length);
    return {
      tren, pegawai,
      final: akhir ? {
        periode: akhir.p, lengkap: lengkap.length, jumlah: akhir.h.length, memenuhi: lengkap.filter((h) => !kurang(h).length).length,
        kompetensi: KEYS.map((key) => ({ key, memenuhi: lengkap.filter((h) => h.komponen.find((k) => k.key === key)!.memenuhi).length })),
        sebaran: { memenuhi: jumlahKurang.filter((x) => x === 0).length, sedikit: jumlahKurang.filter((x) => x === 1 || x === 2).length, banyak: jumlahKurang.filter((x) => x > 2).length },
        fokus: fokusFakultas(akhir.p.bulan, lengkap.map((h) => h.komponen), db.settings(), (i) => untukKelompok(db.settings(), milik.get(lengkap[i]!.kategoriId) ?? "tendik").bobot),
        unit, teratas: teratas("tendik"), teratasDosen: teratas("dosen"),
        perhatian: lengkap.map((h) => ({ pegawaiId: h.pegawaiId, nama: h.nama, subUnit: h.subUnit, total: h.total!, kurang: kurang(h) })).filter((h) => h.kurang.length).sort((a, b) => b.kurang.length - a.kurang.length || a.total - b.total).slice(0, 5),
      } : null,
      berjalan: buka ? {
        periode: buka,
        atasan: { selesai: hitung(`SELECT COUNT(DISTINCT target_id) AS n FROM penilaian WHERE periode_id = ? AND jenis = 'atasan' AND target_id IN (${dinilai})`), jumlah: pegawai },
        sejawat: { selesai: hitung("SELECT COUNT(*) AS n FROM penilaian WHERE periode_id = ? AND jenis = 'sejawat' AND selesai = 1"), jumlah: hitung("SELECT COUNT(*) AS n FROM penilaian WHERE periode_id = ? AND jenis = 'sejawat'") },
        keterlambatan: { selesai: hitung(`SELECT COUNT(*) AS n FROM kehadiran WHERE periode_id = ? AND pegawai_id IN (${dinilai})`), jumlah: pegawai },
      } : null,
    };
  });
  app.get("/api/audit", ADMIN, async () => db.all("SELECT a.id, a.waktu, p.nama AS pelaku, a.aksi, CASE WHEN s.id IS NULL THEN a.rincian ELSE trim(s.nama || ' ' || a.rincian) END AS rincian FROM audit a LEFT JOIN pegawai p ON p.id = a.pelaku_id LEFT JOIN pegawai s ON s.id = a.subjek_id ORDER BY a.id DESC LIMIT 200"));
  return app;
}
