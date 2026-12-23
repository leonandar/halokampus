import { beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashSandi } from "../src/auth.js";
import { Db } from "../src/db.js";
import { imporPegawai, uraiTabel } from "../src/impor.js";

let db: Db;
beforeEach(() => { db = new Db(":memory:"); db.run("INSERT INTO sub_unit (nama) VALUES ('Lab')"); });
const peg = (nip: string) => db.get<any>("SELECT p.*, k.nama AS kategori, u.nama AS unit FROM pegawai p JOIN kategori k ON k.id = p.kategori_id LEFT JOIN sub_unit u ON u.id = p.sub_unit_id WHERE nip = ?", nip);
const jumlah = () => db.get<{ n: number }>("SELECT COUNT(*) AS n FROM pegawai")!.n;

describe("impor pegawai", () => {
  it("mengurai tempelan, CSV, dan sel berkutip", () => {
    expect(uraiTabel('NIP\tNama\n1\t"A\nB ""C"""')).toEqual([["NIP", "Nama"], ["1", 'A B "C"']]);
    expect(uraiTabel("\uFEFFNIP;Nama\r\n1;A, S.Pd.")).toEqual([["NIP", "Nama"], ["1", "A, S.Pd."]]);
  });

  it("menambah, melengkapi lewat impor ulang, dan tidak menyimpan kolom lain", async () => {
    const teks = "No.\tNIP\tUnit Kerja\tNama\tPendidikan\tPendidikan Asal\tAgama\n1\t198001012005011001 \tFIPP\tAni, S.Pd.\tS-1\tUNY\tRahasia\n2\t11112222333344\tFIPP\tBudi\tSLTA\t\tRahasia";
    expect(await imporPegawai(db, teks, true, 1)).toMatchObject({ baru: 2, galat: [], tanpaKategori: 2, tanpaSubUnit: 2, akun: [] });
    expect(jumlah()).toBe(0);
    const r = await imporPegawai(db, teks, false, 1);
    expect(r.akun).toHaveLength(2);
    expect(peg("198001012005011001")).toMatchObject({ nama: "Ani, S.Pd.", pendidikan: "D4/S1", kategori: "Lainnya", peran: "pegawai", wajib_ganti: 1, unit: null });
    expect(peg("11112222333344").pendidikan).toBe("SMA/SMK");
    expect(JSON.stringify([db.all("SELECT * FROM pegawai"), db.all("SELECT * FROM audit")])).not.toContain("Rahasia");

    db.run("UPDATE pegawai SET peran = 'pimpinan' WHERE nip = '11112222333344'");
    const lagi = await imporPegawai(db, "NIP,Nama,Kategori,Sub unit\n11112222333344,Budi,laboran,lab\n198001012005011001,\"Ani, S.Pd.\",,", false, 1);
    expect(lagi).toMatchObject({ baru: 0, diperbarui: 1, tetap: 1 });
    expect(peg("11112222333344")).toMatchObject({ kategori: "Laboran", unit: "Lab", pendidikan: "SMA/SMK", peran: "pimpinan" });
  });

  it("menolak seluruhnya bila ada baris bermasalah", async () => {
    const teks = "NIP\tNama\tPendidikan\tSub unit\n1\tA\tS1\t\n1\tB\tS1\t\n1,98E+17\tC\tS1\t\n3\tD\tS9\t\n4\tE\tS1\tEntah\n5\tF\t\t\n\t\tS1\t";
    const { galat } = await imporPegawai(db, teks, true, 1);
    expect(galat.map((g) => g.baris)).toEqual([3, 4, 5, 6, 7, 8]);
    await expect(imporPegawai(db, teks, false, 1)).rejects.toThrow(/tidak ada data yang disimpan/);
    expect(jumlah()).toBe(0);
    await expect(imporPegawai(db, "Nomor\tOrang\n1\tA", true, 1)).rejects.toThrow(/judul kolom/);
  });

  it("membuat sub unit baru hanya bila diminta, sekali per nama", async () => {
    const teks = "NIP\tNama\tPendidikan\tKategori\tSub unit\n1\tA\tS-3\tDosen\tKP\n2\tB\tS-2\tDosen\tkp\n3\tC\tS1\t\tLab";
    expect((await imporPegawai(db, teks, true, 1)).galat).toHaveLength(2);
    expect(await imporPegawai(db, teks, true, 1, true)).toMatchObject({ galat: [], subUnitBaru: ["KP"] });
    expect(db.all("SELECT 1 FROM sub_unit")).toHaveLength(1);
    await imporPegawai(db, teks, false, 1, true);
    expect(["1", "2", "3"].map((n) => peg(n).unit)).toEqual(["KP", "KP", "Lab"]);
    expect(JSON.parse(db.get<{ minimum: string }>("SELECT minimum FROM sub_unit WHERE nama = 'KP'")!.minimum)).toMatchObject({ formal: 60, ketepatan: 60 });
    // pegawai lama dapat dipindah ke sub unit yang baru dibuat
    expect(await imporPegawai(db, "NIP\tNama\tSub unit\n3\tC\tTP", false, 1, true)).toMatchObject({ diperbarui: 1 });
    expect(peg("3").unit).toBe("TP");
  });

  it("hanya untuk admin", async () => {
    const app = await buildApp(db), hash = await hashSandi("Uji#2026-dummy");
    for (const p of ["admin", "pimpinan"]) db.run("INSERT INTO pegawai (nip, nama, kategori_id, pendidikan, peran, password_hash, wajib_ganti) VALUES (?,?,1,'S2',?,?,0)", p, p, p, hash);
    const coba = async (nip: string) => {
      const r = await app.inject({ method: "POST", url: "/api/masuk", payload: { nip, sandi: "Uji#2026-dummy" } });
      return (await app.inject({ method: "POST", url: "/api/pegawai/impor", payload: { teks: "NIP\tNama\tPendidikan\n9\tZ\tS1", uji: true }, headers: { cookie: `hrd_session=${r.cookies[0]!.value}`, "x-csrf-token": r.json().csrf } })).statusCode;
    };
    expect([await coba("admin"), await coba("pimpinan")]).toEqual([200, 403]);
  });
});
