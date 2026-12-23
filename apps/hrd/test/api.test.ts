import type { FastifyInstance } from "fastify";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashSandi } from "../src/auth.js";
import { Db } from "../src/db.js";
import { DEFAULT_SETTINGS, KEYS } from "../src/scoring.js";

const SANDI = "Uji#2026-dummy";
let db: Db;
let app: FastifyInstance;
const id: Record<string, number> = {};
type Klien = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) => Promise<{ status: number; body: any }>;

let urutKlien = 0;
async function masuk(nip: string, sandi = SANDI): Promise<Klien> {
  // Tiap klien memakai alamat IP sendiri agar pembatas percobaan masuk tidak ikut terhitung lintas uji.
  const r = await app.inject({ method: "POST", url: "/api/masuk", payload: { nip, sandi }, remoteAddress: `10.0.0.${(urutKlien = (urutKlien % 250) + 1)}` });
  expect(r.statusCode).toBe(200);
  const cookie = `hrd_session=${r.cookies[0]!.value}`;
  const csrf = r.json().csrf as string;
  return async (method, url, payload) => {
    const x = await app.inject({ method, url, payload, headers: { cookie, "x-csrf-token": csrf } });
    return { status: x.statusCode, body: x.json() };
  };
}
const nilai = (n: number) => ({ komunikasi: n, teknis: n, it: n, kerjasama: n });

beforeAll(async () => {
  db = new Db(":memory:");
  app = await buildApp(db);
  const h = await hashSandi(SANDI);
  const su = db.run("INSERT INTO sub_unit (nama, minimum) VALUES ('Lab', ?)", JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, 70])))).id;
  const su2 = db.run("INSERT INTO sub_unit (nama) VALUES ('Pos')").id;
  id.lab = su;
  for (const [nip, peran, unit] of [["admin", "admin", null], ["dekan", "pimpinan", null], ["kepala", "pegawai", su], ["a", "pegawai", su], ["b", "pegawai", su], ["c", "pegawai", su], ["d", "pegawai", su], ["luar", "pegawai", su2]] as const)
    id[nip] = db.run("INSERT INTO pegawai (nip, nama, kategori_id, sub_unit_id, pendidikan, peran, dinilai, password_hash, wajib_ganti) VALUES (?,?,1,?,'D3',?,?,?,0)", nip, `P-${nip}`, unit, peran, +(peran === "pegawai"), h).id;
  db.run("UPDATE sub_unit SET kepala_id = ? WHERE id = ?", id.kepala!, su);
});

describe("API HRD", () => {
  it("menolak tanpa sesi, tanpa CSRF, dan di luar peran", async () => {
    expect((await app.inject({ url: "/api/acuan" })).statusCode).toBe(401);
    const r = await app.inject({ method: "POST", url: "/api/masuk", payload: { nip: "admin", sandi: SANDI } });
    expect((await app.inject({ method: "POST", url: "/api/periode", payload: { bulan: "2026-01" }, cookies: { hrd_session: r.cookies[0]!.value } })).statusCode).toBe(403);
    const a = await masuk("a");
    for (const [m, u] of [["GET", "/api/pegawai"], ["POST", "/api/periode"], ["PUT", "/api/pengaturan"], ["GET", "/api/audit"], ["POST", `/api/pegawai/${id.b}/reset-sandi`]] as const) expect((await a(m, u, m === "GET" ? undefined : {})).status, u).toBe(403);
    expect((await a("GET", `/api/pegawai/${id.b}`)).status).toBe(404);
    const dekan = await masuk("dekan");
    expect((await dekan("POST", "/api/periode", { bulan: "2026-01" })).status).toBe(403);
  });

  it("pegawai baru wajib mengganti kata sandi awal", async () => {
    const admin = await masuk("admin");
    const body = { nip: "baru", nama: "Baru", kategoriId: 1, subUnitId: null, pendidikan: "S1", jurusan: "", peran: "pegawai", dinilai: false, aktif: true };
    expect((await admin("POST", "/api/pegawai", body)).status).toBe(400);
    const r = await admin("POST", "/api/pegawai", { ...body, pendidikan: "D4/S1" });
    expect((await admin("POST", "/api/pegawai", { ...body, pendidikan: "D4/S1" })).status).toBe(409);
    const baru = await masuk("baru", r.body.sandiAwal);
    expect((await baru("GET", "/api/tugas")).status).toBe(403);
    expect((await baru("POST", "/api/sandi", { lama: r.body.sandiAwal, baru: SANDI })).status).toBe(200);
    expect((await baru("GET", "/api/tugas")).status).toBe(200);
  });

  it("satu siklus bulan penuh", async () => {
    const admin = await masuk("admin");
    const { body: per } = await admin("POST", "/api/periode", { bulan: "2026-05" });
    const k = {} as Record<string, Klien>;
    for (const n of ["dekan", "kepala", "a", "b", "c", "d", "luar"]) k[n] = await masuk(n);

    // sejawat hanya sesuai penugasan; atasan hanya bawahan sendiri
    const tugasA = (await k.a!("GET", "/api/tugas")).body[0].tugas;
    expect(tugasA.length).toBeGreaterThan(0);
    expect(tugasA.every((t: any) => t.jenis === "sejawat" && t.targetId !== id.a)).toBe(true);
    const kirim = (w: string, targetId: number, jenis: string, n: number, catatan = "") => k[w]!("POST", "/api/penilaian", { periodeId: per.id, targetId, jenis, nilai: nilai(n), catatan });
    expect((await kirim("a", id.a!, "sejawat", 5)).status).toBe(403);
    expect((await kirim("a", id.b!, "atasan", 5)).status).toBe(403);
    expect((await kirim("kepala", id.kepala!, "atasan", 5)).status).toBe(403);
    expect((await kirim("kepala", id.luar!, "atasan", 5)).status).toBe(403);
    expect((await kirim("dekan", id.a!, "atasan", 5)).status).toBe(403);
    expect((await kirim("dekan", id.a!, "atasan", 6)).status).toBe(400);

    for (const t of ["a", "b", "c", "d"]) expect((await kirim("kepala", id[t]!, "atasan", t === "a" ? 5 : 3)).status).toBe(200);
    for (const t of ["kepala", "luar"]) expect((await kirim("dekan", id[t]!, "atasan", 4)).status).toBe(200);
    for (const w of ["kepala", "a", "b", "c", "d", "luar"])
      for (const t of (await k[w]!("GET", "/api/tugas")).body[0].tugas.filter((x: any) => x.jenis === "sejawat"))
        expect((await kirim(w, t.targetId, "sejawat", 4, "Rekan yang baik")).status).toBe(200);

    // impor kehadiran atomik
    const hadir = `/api/periode/${per.id}/kehadiran`;
    expect((await admin("PUT", hadir, { baris: [{ nip: "a", kaliTerlambat: 1, totalMenit: 10 }, { nip: "zzz", kaliTerlambat: 0, totalMenit: 0 }] })).status).toBe(400);
    expect((await admin("GET", hadir)).body.every((r: any) => r.kaliTerlambat === null)).toBe(true);
    expect((await admin("PUT", hadir, { baris: ["a", "b", "c", "d", "kepala"].map((nip) => ({ nip, kaliTerlambat: 0, totalMenit: 0 })) })).status).toBe(200);

    // sebelum ditutup: pegawai tidak melihat hasil sementara
    expect((await k.a!("GET", `/api/leaderboard?periode=${per.id}`)).status).toBe(403);
    expect((await k.a!("GET", `/api/pegawai/${id.a}`)).body.riwayat).toEqual([]);
    expect((await k.kepala!("GET", `/api/rekap?periode=${per.id}`)).body.map((h: any) => h.nip).sort()).toEqual(["a", "b", "c", "d"]);
    expect((await k.a!("GET", `/api/rekap?periode=${per.id}`)).status).toBe(403);

    expect((await admin("POST", `/api/periode/${per.id}/tutup`)).status).toBe(200);
    const lb = (await k.b!("GET", `/api/leaderboard?periode=${per.id}`)).body;
    expect(lb.baris[0].nama).toBe("P-a");
    expect(lb.jumlah).toBe(5); // "luar" belum punya data keterlambatan
    expect(lb.saya.nama).toBe("P-b");

    const dasbor = (await k.dekan!("GET", "/api/dasbor")).body;
    expect(dasbor.tren).toHaveLength(1);
    expect(dasbor.final).toMatchObject({ lengkap: 5, jumlah: 6, memenuhi: 0 }); // semua kurang di pendidikan nonformal
    expect(dasbor.final.kompetensi.find((x: any) => x.key === "nonformal").memenuhi).toBe(0);
    expect(dasbor.final.teratas[0].nama).toBe("P-a");
    const { memenuhi, sedikit, banyak } = dasbor.final.sebaran;
    expect([memenuhi, memenuhi + sedikit + banyak, dasbor.pegawai]).toEqual([0, 5, 6]);
    expect(dasbor.berjalan).toBeNull();
    expect((await k.kepala!("GET", "/api/dasbor")).status).toBe(403);

    // identitas penilai & rincian sumber tidak pernah sampai ke yang dinilai
    const profil = (await k.a!("GET", `/api/pegawai/${id.a}`)).body.riwayat[0];
    expect(profil.rinci).toBeNull();
    expect(profil.catatan).toContain("Rekan yang baik");
    expect(JSON.stringify(profil)).not.toMatch(/penilai_id|P-[bcd]/);
    expect((await k.kepala!("GET", `/api/pegawai/${id.a}`)).body.riwayat[0].rinci.teknis).toEqual({ atasan: 100, sejawat: 80 });
    expect(profil.komponen.find((x: any) => x.key === "nonformal")).toMatchObject({ skor: 0, minimum: 70, memenuhi: false });

    const rencana = (await k.a!("GET", `/api/pegawai/${id.a}`)).body.target;
    expect(rencana).toMatchObject({ tahun: 2026, sisaBulan: 7, dasarBulan: "2026-05" });
    expect(rencana.butir[0]).toMatchObject({ key: "nonformal", target: 70, saran: expect.stringContaining("42 JP lagi") });

    // periode tertutup beku
    expect((await kirim("kepala", id.a!, "atasan", 1)).status).toBe(409);
    const total = lb.baris[0].total;
    expect((await admin("PUT", "/api/pengaturan", { ...DEFAULT_SETTINGS, bobotAtasan: 0 })).status).toBe(200);
    expect((await admin("PUT", "/api/pengaturan", { ...DEFAULT_SETTINGS, bobot: { ...DEFAULT_SETTINGS.bobot, it: 50 } })).status).toBe(400);
    expect((await k.b!("GET", `/api/leaderboard?periode=${per.id}`)).body.baris[0].total).toBe(total);
    expect((await admin("POST", `/api/periode/${per.id}/buka-kembali`)).status).toBe(200);
    expect((await k.dekan!("GET", `/api/leaderboard?periode=${per.id}`)).body.baris[0].total).not.toBe(total);
    // susun ulang tidak menghapus penilaian yang sudah masuk
    const n = () => db.get<{ n: number }>("SELECT COUNT(*) AS n FROM penilaian WHERE selesai = 1")!.n;
    const sebelum = n();
    await admin("POST", `/api/periode/${per.id}/susun-penugasan`);
    expect(n()).toBe(sebelum);
  });

  it("peringkat dosen dan tendik terpisah, dan pegawai hanya melihat kelompoknya", async () => {
    const dosen = db.get<{ id: number }>("SELECT id FROM kategori WHERE nama = 'Dosen'")!.id;
    const { id: per } = db.get<{ id: number }>("SELECT id FROM periode WHERE bulan = '2026-05'")!;
    db.run("UPDATE pegawai SET kategori_id = ? WHERE id IN (?, ?)", dosen, id.c!, id.d!);
    expect((await (await masuk("admin"))("POST", `/api/periode/${per}/tutup`)).status).toBe(200);
    const dekan = await masuk("dekan"), c = await masuk("c"), a = await masuk("a");
    const nama = async (k: Klien, q = "") => { const { body } = await k("GET", `/api/leaderboard?periode=${per}${q}`); return [body.kelompok, body.baris.map((x: any) => x.nama).sort()]; };
    expect(await nama(dekan)).toEqual(["tendik", ["P-a", "P-b", "P-kepala"]]);
    expect(await nama(dekan, "&kelompok=dosen")).toEqual(["dosen", ["P-c", "P-d"]]);
    expect(await nama(dekan, `&kategori=${dosen}`)).toEqual(["dosen", ["P-c", "P-d"]]);
    expect(await nama(c)).toEqual(["dosen", ["P-c", "P-d"]]);
    expect(await nama(a, "&kelompok=dosen")).toEqual(["tendik", ["P-a", "P-b", "P-kepala"]]);
    expect((await dekan("GET", `/api/leaderboard?periode=${per}&kelompok=semua`)).status).toBe(400);
    // kategori yang diubah setelah penutupan tidak memindahkan hasil yang sudah beku
    db.run("UPDATE pegawai SET kategori_id = 1 WHERE id IN (?, ?)", id.c!, id.d!);
    expect(await nama(c)).toEqual(["dosen", ["P-c", "P-d"]]);
  });

  it("dosen memakai bobotnya sendiri, dan bobot 0 tidak menuntut data", async () => {
    const admin = await masuk("admin"), dosen = db.get<{ id: number }>("SELECT id FROM kategori WHERE nama = 'Dosen'")!.id;
    const { id: per } = db.get<{ id: number }>("SELECT id FROM periode WHERE bulan = '2026-05'")!;
    db.run("UPDATE pegawai SET kategori_id = ? WHERE id = ?", dosen, id.c!);
    const nol = Object.fromEntries(KEYS.map((k) => [k, 0]));
    const atur = (x: object) => admin("PUT", "/api/pengaturan", { ...DEFAULT_SETTINGS, ...x });
    expect((await atur({ bobotDosen: { ...DEFAULT_SETTINGS.bobotDosen, it: 50 } })).status).toBe(400);
    expect((await atur({ bobotDosen: { ...nol, formal: 100 } })).status).toBe(200);
    const sebelum = (await admin("GET", `/api/rekap?periode=${per}`)).body.find((h: any) => h.nip === "c").total;
    expect((await admin("POST", `/api/periode/${per}/buka-kembali`)).status).toBe(200);
    db.run("DELETE FROM kehadiran WHERE pegawai_id IN (?, ?)", id.b!, id.c!);
    const rekap = (await admin("GET", `/api/rekap?periode=${per}`)).body, cari = (n: string) => rekap.find((h: any) => h.nip === n);
    expect(cari("c")).toMatchObject({ total: DEFAULT_SETTINGS.skorPendidikan.D3, lengkap: true });
    expect(sebelum).not.toBe(cari("c").total); // periode tertutup tidak ikut berubah saat bobot diganti
    expect(cari("b").lengkap).toBe(false); // tendik tetap memakai bobotnya sendiri
    expect((await admin("POST", `/api/periode/${per}/tutup`)).status).toBe(200);
    expect((await admin("GET", "/api/dasbor")).status).toBe(200);
    expect((await admin("GET", `/api/pegawai/${id.c}`)).body.target.proyeksi).not.toBeNull();
    expect((await atur({})).status).toBe(200);
    db.run("UPDATE pegawai SET kategori_id = 1 WHERE id = ?", id.c!);
  });

  it("alamat: hanya pemilik, admin, dan pimpinan yang melihat; hanya pemilik dan admin yang mengubah", async () => {
    const [a, kep, dekan, admin] = await Promise.all(["a", "kepala", "dekan", "admin"].map((n) => masuk(n))) as [Klien, Klien, Klien, Klien];
    const rumah = { alamat: "Jl. Contoh 1", lat: -7.78, lng: 110.38 }, url = `/api/alamat/${id.a}`;
    expect((await a("PUT", url, rumah)).status).toBe(200);
    expect((await a("GET", url)).body).toEqual(rumah);
    expect((await kep("GET", url)).status).toBe(403);
    expect((await kep("GET", "/api/peta")).status).toBe(403);
    expect((await a("PUT", `/api/alamat/${id.b}`, rumah)).status).toBe(403);
    expect((await dekan("PUT", url, rumah)).status).toBe(403);
    expect((await a("PUT", url, { ...rumah, lng: null })).status).toBe(400);
    expect((await a("PUT", url, { ...rumah, lat: 91 })).status).toBe(400);
    const peta = (await dekan("GET", "/api/peta")).body;
    expect(peta.find((x: any) => x.id === id.a)).toMatchObject(rumah);
    expect(peta.find((x: any) => x.id === id.b).lat).toBeNull();
    // alamat tidak bocor lewat profil yang boleh dibuka kepala sub unit
    expect(JSON.stringify((await kep("GET", `/api/pegawai/${id.a}`)).body)).not.toContain("Jl. Contoh");
    expect((await admin("PUT", url, { alamat: "", lat: null, lng: null })).status).toBe(200);
    expect((await a("GET", url)).body.alamat).toBe("");
  });

  it("foto: hanya milik sendiri atau oleh admin, dan hanya JPEG", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
    const login = async (nip: string) => { const r = await app.inject({ method: "POST", url: "/api/masuk", payload: { nip, sandi: SANDI } }); return { cookie: `hrd_session=${r.cookies[0]!.value}`, "x-csrf-token": r.json().csrf as string }; };
    const a = await login("a");
    const kirim = (h: object, target: number, payload: Buffer, type = "image/jpeg") => app.inject({ method: "PUT", url: `/api/foto/${target}`, headers: { ...h, "content-type": type }, payload }).then((r) => r.statusCode);
    expect(await kirim(a, id.a!, jpeg)).toBe(200);
    expect(await kirim(a, id.b!, jpeg)).toBe(403);
    expect(await kirim(await login("admin"), id.b!, jpeg)).toBe(200);
    expect(await kirim(a, id.a!, Buffer.from("<svg onload=alert(1)>".padEnd(200)))).toBe(400);
    expect(await kirim(a, id.a!, Buffer.alloc(400 * 1024, 0xff))).toBe(413);
    const g = await app.inject({ url: `/api/foto/${id.a}`, headers: a });
    expect([g.statusCode, g.headers["content-type"], g.rawPayload.equals(jpeg)]).toEqual([200, "image/jpeg", true]);
    expect((await app.inject({ url: `/api/foto/${id.a}` })).statusCode).toBe(401);
  });

  it("menonaktifkan pegawai langsung memutus sesinya; admin tidak dapat mengunci diri", async () => {
    const admin = await masuk("admin");
    const d = await masuk("d");
    const body = { nip: "d", nama: "P-d", kategoriId: 1, subUnitId: id.lab, pendidikan: "D3", jurusan: "", peran: "pegawai", dinilai: true, aktif: false };
    expect((await admin("PUT", `/api/pegawai/${id.d}`, body)).status).toBe(200);
    expect((await d("GET", "/api/saya")).status).toBe(401);
    expect((await admin("PUT", `/api/pegawai/${id.admin}`, { ...body, nip: "admin", peran: "pegawai", aktif: true })).status).toBe(400);
  });

  it("mengunci akun setelah 5 kali gagal", async () => {
    const coba = (sandi: string) => app.inject({ method: "POST", url: "/api/masuk", payload: { nip: "luar", sandi }, remoteAddress: "10.0.0.9" });
    for (let i = 0; i < 5; i++) expect((await coba("salah")).statusCode).toBe(401);
    expect((await coba(SANDI)).statusCode).toBe(423);
  });
});
