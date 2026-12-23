import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashSandi, sandiLemah } from "../src/auth.js";
import { cadangkan, pulihkan } from "../src/cadangan.js";
import { Db, MIGRATIONS } from "../src/db.js";
import { Kunci } from "../src/kripto.js";

const SANDI = "Uji#2026-dummy", RAHASIA = "Jl. Rahasia Sekali 99", CATATAN = "Catatan amat pribadi";
const dir = mkdtempSync(join(tmpdir(), "hrd-uji-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const kunci = randomBytes(32);
const isiBerkas = (awalan: string) => Buffer.concat(readdirSync(dir).filter((f) => f.startsWith(awalan)).map((f) => readFileSync(join(dir, f))));
const tambah = (db: Db, nip: string, peran = "pegawai", hash = "x") =>
  db.run("INSERT INTO pegawai (nip, nama, kategori_id, pendidikan, peran, dinilai, password_hash, wajib_ganti) VALUES (?,?,1,'D3',?,?,?,0)", nip, `Nama ${nip}`, peran, +(peran === "pegawai"), hash).id;

describe("enkripsi", () => {
  it("menolak konteks lain, isi yang diubah, dan kunci lain", () => {
    const k = new Kunci(kunci), x = k.tutup("halo", "alamat:1");
    expect(k.buka(x, "alamat:1").toString()).toBe("halo");
    expect(() => k.buka(x, "alamat:2")).toThrow();
    const rusak = Buffer.from(x); rusak[rusak.length - 1]! ^= 1;
    expect(() => k.buka(rusak, "alamat:1")).toThrow();
    expect(() => new Kunci(randomBytes(32)).buka(x, "alamat:1")).toThrow();
  });

  it("memigrasikan basis data lama tanpa meninggalkan teks asli, lalu mengganti kunci dan mencadangkan", () => {
    const path = join(dir, "lama.sqlite");
    const lama = new DatabaseSync(path);
    lama.exec("PRAGMA journal_mode = WAL");
    for (const m of MIGRATIONS.slice(0, 3)) lama.exec(m);
    lama.exec(`PRAGMA user_version = 3; INSERT INTO kategori VALUES (1,'K'); INSERT INTO pengaturan VALUES (1,'{}');
      INSERT INTO pegawai (id,nip,nama,kategori_id,pendidikan,peran,password_hash) VALUES (1,'x','X',1,'D3','pegawai','h'),(2,'y','Y',1,'D3','pegawai','h');
      INSERT INTO periode VALUES (1,'2026-01','buka'); INSERT INTO alamat VALUES (1,'${RAHASIA}',-7.5,110.5); INSERT INTO foto VALUES (1,5,x'ffd8ff0011');
      INSERT INTO penilaian (periode_id,target_id,penilai_id,jenis,catatan,selesai) VALUES (1,1,2,'sejawat','${CATATAN}',1);
      INSERT INTO audit (waktu,pelaku_id,aksi,rincian) VALUES (1,2,'foto.ubah','#1'),(2,2,'periode.buka','2026-01');`);
    lama.close();
    expect(isiBerkas("lama").includes(RAHASIA)).toBe(true);

    const baca = (db: Db) => [db.bacaAlamat(1), db.bacaFoto(1)!.toString("hex"), db.bukaCatatan(db.get("SELECT * FROM penilaian")!), db.periksaAudit().utuh];
    const harapan = [{ alamat: RAHASIA, lat: -7.5, lng: 110.5 }, "ffd8ff0011", CATATAN, true];
    const db = new Db(path, kunci);
    expect(baca(db)).toEqual(harapan);
    expect(db.get<{ s: number }>("SELECT subjek_id AS s FROM audit WHERE id = 1")!.s).toBe(1);
    for (const x of [RAHASIA, CATATAN]) expect(isiBerkas("lama").includes(x)).toBe(false);
    expect(statSync(path).mode & 0o077).toBe(0);
    expect(() => new Db(path, randomBytes(32))).toThrow(/tidak cocok/);
    expect(() => new Db(join(dir, "lain.sqlite"))).toThrow(/Kunci data wajib/);

    const baru = randomBytes(32);
    db.putarKunci(baru);
    db.raw.close();
    expect(() => new Db(path, kunci)).toThrow(/tidak cocok/);
    const lagi = new Db(path, baru);
    expect(baca(lagi)).toEqual(harapan);

    // cadangan saat basis data terbuka: terenkripsi utuh, dirotasi, dan dapat dipulihkan
    const folder = join(dir, "cadangan");
    cadangkan(path, baru, folder, 1);
    lagi.audit(null, "uji");
    const berkas = cadangkan(path, baru, folder, 1);
    expect(readdirSync(folder)).toHaveLength(1);
    expect(readFileSync(berkas).includes("SQLite format 3")).toBe(false);
    lagi.raw.close();
    expect(() => pulihkan(berkas, kunci, join(dir, "salah.sqlite"))).toThrow();
    pulihkan(berkas, baru, join(dir, "pulih.sqlite"));
    expect(() => pulihkan(berkas, baru, join(dir, "pulih.sqlite"))).toThrow(/sudah ada/);
    const pulih = new Db(join(dir, "pulih.sqlite"), baru);
    expect(baca(pulih)).toEqual(harapan);
    expect(pulih.periksaAudit().jumlah).toBe(3);
    pulih.raw.close();
  });
});

describe("privasi", () => {
  let db: Db, app: Awaited<ReturnType<typeof buildApp>>;
  const id: Record<string, number> = {};
  let ip = 0;
  const masuk = async (nip: string) => {
    const r = await app.inject({ method: "POST", url: "/api/masuk", payload: { nip, sandi: SANDI }, remoteAddress: `10.1.0.${++ip}` });
    expect(r.statusCode).toBe(200);
    const headers = { cookie: `hrd_session=${r.cookies[0]!.value}`, "x-csrf-token": r.json().csrf as string };
    return async (method: "GET" | "POST" | "PUT", url: string, payload?: object) => { const x = await app.inject({ method, url, payload, headers }); return { status: x.statusCode, body: x.json(), teks: x.body }; };
  };
  beforeAll(async () => {
    db = new Db(":memory:"); app = await buildApp(db);
    const h = await hashSandi(SANDI);
    for (const [n, p] of [["admin", "admin"], ["dekan", "pimpinan"], ["a", "pegawai"], ["b", "pegawai"], ["c", "pegawai"], ["pergi", "pegawai"]] as const) id[n] = tambah(db, n, p, h);
  });

  it("mencatat siapa membuka data dan memperlihatkannya kepada pemiliknya saja", async () => {
    const [a, b, dekan] = [await masuk("a"), await masuk("b"), await masuk("dekan")];
    await a("PUT", `/api/alamat/${id.a}`, { alamat: RAHASIA, lat: null, lng: null });
    await dekan("GET", `/api/alamat/${id.a}`); await dekan("GET", `/api/alamat/${id.a}`);
    await a("GET", `/api/alamat/${id.a}`);
    const akses = (await a("GET", "/api/privasi")).body.akses.filter((x: any) => x.aksi === "alamat.lihat");
    expect(akses).toHaveLength(1);
    expect(akses[0].pelaku).toBe("Nama dekan");
    expect((await b("GET", "/api/privasi")).body.akses.some((x: any) => x.aksi === "alamat.lihat")).toBe(false);
    expect((await a("GET", "/api/acuan")).body.privasiPerlu).toBe(true);
    await a("POST", "/api/privasi/baca");
    expect((await a("GET", "/api/acuan")).body.privasiPerlu).toBe(false);
    for (const u of ["/api/privasi/retensi"]) expect((await a("GET", u)).status).toBe(403);
    for (const u of ["/api/privasi/bersihkan", `/api/pegawai/${id.b}/anonim`]) expect((await dekan("POST", u, {})).status, u).toBe(403);
  });

  it("unduhan data sendiri tidak membuka identitas penilai atau hasil sementara", async () => {
    const lama = db.run("INSERT INTO periode (bulan) VALUES ('2020-01')").id;
    const kini = db.run("INSERT INTO periode (bulan) VALUES ('2026-06')").id;
    for (const per of [lama, kini]) for (const w of ["b", "c"])
      db.run("INSERT INTO penilaian (periode_id,target_id,penilai_id,jenis,komunikasi,teknis,it,kerjasama,catatan,selesai) VALUES (?,?,?,'sejawat',4,4,4,4,?,1)", per, id.a!, id[w]!, db.tutupCatatan(`${CATATAN} ${per}`, { periode_id: per, target_id: id.a!, penilai_id: id[w]!, jenis: "sejawat" }));
    db.run("INSERT INTO kehadiran VALUES (?,?,1,5)", lama, id.a!);
    const admin = await masuk("admin");
    expect((await admin("POST", `/api/periode/${lama}/tutup`)).status).toBe(200);
    const { body, teks } = await (await masuk("a"))("GET", "/api/privasi/unduh");
    expect(body.alamat.alamat).toBe(RAHASIA);
    expect(body.riwayat.map((r: any) => r.periode.bulan)).toEqual(["2020-01"]);
    expect(body.riwayat[0].catatan).toHaveLength(2);
    expect(body.riwayat[0].rinci).toBeNull();
    expect(teks).not.toMatch(/Nama [bc]"|penilai_id|password|sandi_hash/);
  });

  it("menghapus data lewat masa simpan, mempertahankan skor akhir dan rantai catatan", async () => {
    const admin = await masuk("admin");
    db.raw.exec("UPDATE audit SET waktu = 1 WHERE id = 1"); // baris 1 dibuat tua, lalu segelnya memang tidak cocok lagi
    expect(db.periksaAudit()).toMatchObject({ utuh: false, rusak: 1 });
    const r = (await admin("GET", "/api/privasi/retensi")).body;
    expect(r.rencana).toMatchObject({ penilaian: 2, kehadiran: 1, audit: 1 });
    expect((await admin("POST", "/api/privasi/bersihkan", {})).status).toBe(200);
    expect(db.periksaAudit().utuh).toBe(true); // rantai tersambung lewat jangkar
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM penilaian")!.n).toBe(2);
    expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM hasil")!.n).toBeGreaterThan(0);
    const lama = db.get<{ id: number }>("SELECT id FROM periode WHERE bulan = '2020-01'")!.id;
    expect((await admin("POST", `/api/periode/${lama}/buka-kembali`)).status).toBe(409);
    db.raw.exec("DELETE FROM audit WHERE id = (SELECT MIN(id) + 1 FROM audit)");
    expect(db.periksaAudit().utuh).toBe(false);
  });

  it("anonimisasi hanya untuk pegawai nonaktif dan menghapus identitasnya di semua tabel", async () => {
    const admin = await masuk("admin"), url = `/api/pegawai/${id.pergi}/anonim`;
    db.simpanAlamat(id.pergi!, { alamat: RAHASIA, lat: null, lng: null });
    expect((await admin("POST", url)).status).toBe(409);
    db.run("UPDATE pegawai SET aktif = 0 WHERE id = ?", id.pergi!);
    expect((await admin("POST", url)).status).toBe(200);
    expect(db.bacaAlamat(id.pergi!)).toBeUndefined();
    for (const t of ["pegawai", "hasil", "audit"]) expect(JSON.stringify(db.all(`SELECT * FROM ${t}`)), t).not.toContain("Nama pergi");
    expect(db.get<{ data: string }>("SELECT data FROM hasil WHERE pegawai_id = ?", id.pergi!)!.data).toContain(`Mantan pegawai ${id.pergi}`);
  });

  it("sesi berakhir setelah satu jam diam, dan sandi yang mudah ditebak ditolak", async () => {
    const a = await masuk("a");
    expect((await a("GET", "/api/saya")).status).toBe(200);
    db.run("UPDATE sesi SET terakhir = terakhir - 3600001");
    expect((await a("GET", "/api/saya")).status).toBe(401);
    expect(sandiLemah("sukarno-1945!", "1", "Ahmad Sukarno")).toMatch(/nama/);
    expect(sandiLemah("aaaaaaaaaaaa", "1", "B")).toMatch(/ditebak/);
    expect(sandiLemah(SANDI, "198001012005011001", "Ahmad")).toBeNull();
  });

  it("produksi memakai cookie __Host- dan HSTS", async () => {
    const p = await buildApp(db, { cookieSecure: true });
    const r = await p.inject({ method: "POST", url: "/api/masuk", payload: { nip: "b", sandi: SANDI } });
    expect(r.cookies[0]).toMatchObject({ name: "__Host-hrd_session", secure: true, httpOnly: true, sameSite: "Strict", path: "/" });
    expect(r.headers["strict-transport-security"]).toContain("max-age");
    expect((await p.inject({ url: "/api/saya", headers: { cookie: `__Host-hrd_session=${r.cookies[0]!.value}` } })).statusCode).toBe(200);
  });
});
