import { hashSandi, HttpError, sandiAcak } from "./auth.js";
import type { Db } from "./db.js";
import type { Pendidikan } from "./scoring.js";

/** Judul kolom yang dikenali. Kolom lain (agama, ukuran baju, dan sebagainya) diabaikan dan tidak disimpan. */
const KOLOM: Record<string, string[]> = {
  nip: ["nip", "nip / nomor pegawai", "nomor pegawai"], nama: ["nama", "nama lengkap"], pendidikan: ["pendidikan", "pendidikan terakhir"],
  jurusan: ["jurusan", "program studi"], kategori: ["kategori", "kategori staf"], subUnit: ["sub unit", "subunit"],
};
const JENJANG: Record<string, Pendidikan> = {
  SD: "SD", SMP: "SMP", SLTP: "SMP", MTS: "SMP", SMA: "SMA/SMK", SMK: "SMA/SMK", SMASMK: "SMA/SMK", SLTA: "SMA/SMK", MA: "SMA/SMK", STM: "SMA/SMK",
  D1: "D1", D2: "D2", D3: "D3", D4: "D4/S1", S1: "D4/S1", D4S1: "D4/S1", S2: "S2", S3: "S3",
};
const MAKS = 1000;

/** Tabel tempelan (tab) atau CSV (titik koma/koma), termasuk sel berkutip yang memuat baris baru. */
export function uraiTabel(teks: string): string[][] {
  const s = teks.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), kepala = s.split("\n", 1)[0]!;
  const pisah = ["\t", ";", ","].find((p) => kepala.includes(p)) ?? "\t";
  const baris: string[][] = [[]];
  let sel = "", kutip = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (kutip) { if (c !== '"') sel += c; else if (s[i + 1] === '"') { sel += c; i++; } else kutip = false; }
    else if (c === '"' && !sel) kutip = true;
    else if (c === pisah) { baris.at(-1)!.push(sel); sel = ""; }
    else if (c === "\n") { baris.at(-1)!.push(sel); sel = ""; baris.push([]); }
    else sel += c;
  }
  baris.at(-1)!.push(sel);
  return baris.map((b) => b.map((x) => x.replace(/\s+/g, " ").trim()));
}

interface Baris { nip: string; nama: string; pendidikan: Pendidikan | null; jurusan: string; kategoriId: number | null; subUnitId: number | null }
interface Lama { id: number; nama: string; pendidikan: string; jurusan: string; kategori_id: number; sub_unit_id: number | null }

/** Menambah pegawai baru dan melengkapi yang sudah ada menurut NIP. Sel kosong tidak menghapus isi lama; hak akses tidak pernah diubah. */
export async function imporPegawai(db: Db, teks: string, uji: boolean, pelaku: number) {
  const [kepala = [], ...isi] = uraiTabel(teks);
  const judul = kepala.map((k) => k.toLowerCase());
  const letak = Object.fromEntries(Object.entries(KOLOM).map(([k, nama]) => [k, judul.findIndex((j) => nama.includes(j))]));
  if (letak.nip! < 0 || letak.nama! < 0) throw new HttpError(400, "Baris pertama harus berisi judul kolom, minimal NIP dan Nama");
  const kategori = new Map(db.all<{ id: number; nama: string }>("SELECT id, nama FROM kategori").map((k) => [k.nama.toLowerCase(), k.id]));
  const unit = new Map(db.all<{ id: number; nama: string }>("SELECT id, nama FROM sub_unit").map((k) => [k.nama.toLowerCase(), k.id]));
  const galat: { baris: number; pesan: string }[] = [], hasil: Baris[] = [], dilihat = new Map<string, number>();
  isi.forEach((sel, i) => {
    if (!sel.some(Boolean)) return;
    const baris = i + 2, ambil = (k: string) => (letak[k]! < 0 ? "" : sel[letak[k]!] ?? "");
    const salah = (pesan: string) => galat.push({ baris, pesan });
    const nip = ambil("nip").replace(/^'/, "").replace(/\s/g, ""), nama = ambil("nama"), jenjang = ambil("pendidikan"), kat = ambil("kategori"), su = ambil("subUnit"), jurusan = ambil("jurusan");
    if (!nip || !nama) return salah("NIP atau nama kosong");
    if (/^\d(?:[.,]\d+)?E\+?\d+$/i.test(nip)) return salah("NIP terbaca sebagai angka ilmiah. Ubah format kolom NIP menjadi teks lalu salin lagi");
    if (nip.length > 50 || nama.length > 150 || jurusan.length > 150) return salah("Isi terlalu panjang");
    const sama = dilihat.get(nip.toLowerCase());
    if (sama) return salah(`NIP sama dengan baris ${sama}`);
    dilihat.set(nip.toLowerCase(), baris);
    const pendidikan = JENJANG[jenjang.toUpperCase().replace(/[^A-Z0-9]/g, "")] ?? null;
    if (jenjang && !pendidikan) return salah(`Pendidikan "${jenjang.slice(0, 30)}" tidak dikenal`);
    if (kat && !kategori.has(kat.toLowerCase())) return salah(`Kategori "${kat.slice(0, 40)}" belum ada`);
    if (su && !unit.has(su.toLowerCase())) return salah(`Sub unit "${su.slice(0, 40)}" belum ada`);
    hasil.push({ nip, nama, pendidikan, jurusan, kategoriId: kategori.get(kat.toLowerCase()) ?? null, subUnitId: unit.get(su.toLowerCase()) ?? null });
  });
  if (!hasil.length && !galat.length) throw new HttpError(400, "Tidak ada baris pegawai di bawah judul kolom");
  if (hasil.length > MAKS) throw new HttpError(400, `Maksimal ${MAKS} pegawai sekali impor`);

  const lama = (nip: string) => db.get<Lama>("SELECT id, nama, pendidikan, jurusan, kategori_id, sub_unit_id FROM pegawai WHERE nip = ?", nip);
  const baru = hasil.filter((b) => !lama(b.nip));
  for (const b of baru) if (!b.pendidikan) galat.push({ baris: dilihat.get(b.nip.toLowerCase())!, pesan: "Pendidikan wajib diisi untuk pegawai baru" });
  const lengkapi = (b: Baris, l: Lama) => ({ nama: b.nama, pendidikan: b.pendidikan ?? l.pendidikan, jurusan: b.jurusan || l.jurusan, kategori_id: b.kategoriId ?? l.kategori_id, sub_unit_id: b.subUnitId ?? l.sub_unit_id });
  const berubah = hasil.flatMap((b) => {
    const l = lama(b.nip); if (!l) return [];
    const x = lengkapi(b, l);
    return Object.entries(x).some(([k, v]) => v !== l[k as keyof Lama]) ? [{ id: l.id, ...x }] : [];
  });
  const ringkas = {
    baru: baru.length, diperbarui: berubah.length, tetap: hasil.length - baru.length - berubah.length, galat: galat.sort((a, b) => a.baris - b.baris),
    tanpaKategori: baru.filter((b) => b.kategoriId === null).length, tanpaSubUnit: baru.filter((b) => b.subUnitId === null).length,
  };
  if (uji) return { ...ringkas, akun: [] };
  if (galat.length) throw new HttpError(400, `Ada ${galat.length} baris bermasalah; tidak ada data yang disimpan`);
  if (baru.some((b) => b.kategoriId === null) && !kategori.has("lainnya")) throw new HttpError(400, 'Kategori "Lainnya" tidak ada. Isi kolom Kategori untuk semua pegawai baru');

  const akun = await Promise.all(baru.map(async (b) => { const sandi = sandiAcak(); return { b, sandi, hash: await hashSandi(sandi) }; }));
  db.tx(() => {
    for (const { b, hash } of akun) {
      const { id } = db.run("INSERT INTO pegawai (nip, nama, kategori_id, sub_unit_id, pendidikan, jurusan, peran, password_hash) VALUES (?,?,?,?,?,?,'pegawai',?)",
        b.nip, b.nama, b.kategoriId ?? kategori.get("lainnya")!, b.subUnitId, b.pendidikan, b.jurusan, hash);
      db.audit(pelaku, "pegawai.tambah", `#${id} impor`, id);
    }
    for (const x of berubah) {
      db.run("UPDATE pegawai SET nama = ?, pendidikan = ?, jurusan = ?, kategori_id = ?, sub_unit_id = ? WHERE id = ?", x.nama, x.pendidikan, x.jurusan, x.kategori_id, x.sub_unit_id, x.id);
      db.audit(pelaku, "pegawai.ubah", `#${x.id} impor`, x.id);
    }
  });
  return { ...ringkas, akun: akun.map(({ b, sandi }) => ({ nip: b.nip, nama: b.nama, sandi })) };
}
