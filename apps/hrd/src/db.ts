import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Kunci } from "./kripto.js";
import { DEFAULT_SETTINGS, type Settings } from "./scoring.js";

export const MIGRATIONS = [
  `
  CREATE TABLE kategori (id INTEGER PRIMARY KEY, nama TEXT NOT NULL UNIQUE COLLATE NOCASE);
  CREATE TABLE sub_unit (
    id INTEGER PRIMARY KEY, nama TEXT NOT NULL UNIQUE COLLATE NOCASE, lokasi TEXT NOT NULL DEFAULT '',
    kepala_id INTEGER REFERENCES pegawai(id) ON DELETE SET NULL,
    minimum TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE pegawai (
    id INTEGER PRIMARY KEY, nip TEXT NOT NULL UNIQUE COLLATE NOCASE, nama TEXT NOT NULL,
    kategori_id INTEGER NOT NULL REFERENCES kategori(id),
    sub_unit_id INTEGER REFERENCES sub_unit(id),
    pendidikan TEXT NOT NULL, jurusan TEXT NOT NULL DEFAULT '',
    peran TEXT NOT NULL CHECK (peran IN ('admin','pimpinan','pegawai')),
    dinilai INTEGER NOT NULL DEFAULT 1, aktif INTEGER NOT NULL DEFAULT 1,
    password_hash TEXT NOT NULL, wajib_ganti INTEGER NOT NULL DEFAULT 1,
    gagal_masuk INTEGER NOT NULL DEFAULT 0, terkunci_sampai INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE sesi (
    id TEXT PRIMARY KEY, pegawai_id INTEGER NOT NULL REFERENCES pegawai(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL, kedaluwarsa INTEGER NOT NULL
  );
  CREATE TABLE pelatihan (
    id INTEGER PRIMARY KEY, pegawai_id INTEGER NOT NULL REFERENCES pegawai(id) ON DELETE CASCADE,
    nama TEXT NOT NULL, penyelenggara TEXT NOT NULL DEFAULT '', tanggal TEXT NOT NULL, jp INTEGER NOT NULL CHECK (jp > 0)
  );
  CREATE TABLE periode (
    id INTEGER PRIMARY KEY, bulan TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'buka' CHECK (status IN ('buka','tutup'))
  );
  CREATE TABLE kehadiran (
    periode_id INTEGER NOT NULL REFERENCES periode(id), pegawai_id INTEGER NOT NULL REFERENCES pegawai(id) ON DELETE CASCADE,
    kali_terlambat INTEGER NOT NULL CHECK (kali_terlambat >= 0), total_menit INTEGER NOT NULL CHECK (total_menit >= 0),
    PRIMARY KEY (periode_id, pegawai_id)
  );
  -- Baris sejawat dibuat saat penugasan (nilai NULL = belum diisi); baris atasan dibuat saat dikirim.
  CREATE TABLE penilaian (
    id INTEGER PRIMARY KEY, periode_id INTEGER NOT NULL REFERENCES periode(id),
    target_id INTEGER NOT NULL REFERENCES pegawai(id), penilai_id INTEGER NOT NULL REFERENCES pegawai(id),
    jenis TEXT NOT NULL CHECK (jenis IN ('sejawat','atasan')),
    komunikasi INTEGER CHECK (komunikasi BETWEEN 1 AND 5), teknis INTEGER CHECK (teknis BETWEEN 1 AND 5),
    it INTEGER CHECK (it BETWEEN 1 AND 5), kerjasama INTEGER CHECK (kerjasama BETWEEN 1 AND 5),
    catatan TEXT NOT NULL DEFAULT '', selesai INTEGER NOT NULL DEFAULT 0,
    UNIQUE (periode_id, target_id, penilai_id, jenis), CHECK (target_id <> penilai_id)
  );
  CREATE INDEX penilaian_penilai ON penilaian(periode_id, penilai_id);
  -- Hasil beku saat periode ditutup: perubahan bobot/syarat kemudian tidak mengubah riwayat.
  CREATE TABLE hasil (
    periode_id INTEGER NOT NULL REFERENCES periode(id), pegawai_id INTEGER NOT NULL REFERENCES pegawai(id),
    data TEXT NOT NULL, PRIMARY KEY (periode_id, pegawai_id)
  );
  CREATE TABLE pengaturan (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
  CREATE TABLE audit (
    id INTEGER PRIMARY KEY, waktu INTEGER NOT NULL, pelaku_id INTEGER, aksi TEXT NOT NULL, rincian TEXT NOT NULL DEFAULT ''
  );
  `,
  `
  CREATE TABLE foto (pegawai_id INTEGER PRIMARY KEY REFERENCES pegawai(id) ON DELETE CASCADE, versi INTEGER NOT NULL, data BLOB NOT NULL);
  `,
  `
  -- Alamat rumah dipisah dari tabel pegawai agar tidak ikut terbawa ke daftar yang dilihat umum.
  CREATE TABLE alamat (
    pegawai_id INTEGER PRIMARY KEY REFERENCES pegawai(id) ON DELETE CASCADE, alamat TEXT NOT NULL,
    lat REAL CHECK (lat BETWEEN -90 AND 90), lng REAL CHECK (lng BETWEEN -180 AND 180), CHECK ((lat IS NULL) = (lng IS NULL))
  );
  `,
  `
  -- Data pribadi terenkripsi (lihat kripto.ts), catatan akses berantai, dan masa simpan.
  ALTER TABLE alamat RENAME TO alamat_lama;
  CREATE TABLE alamat (pegawai_id INTEGER PRIMARY KEY REFERENCES pegawai(id) ON DELETE CASCADE, data BLOB NOT NULL);
  CREATE TABLE kunci_cek (id INTEGER PRIMARY KEY CHECK (id = 1), data BLOB NOT NULL);
  DELETE FROM sesi;
  ALTER TABLE sesi ADD COLUMN terakhir INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE pegawai ADD COLUMN privasi_versi INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE pegawai ADD COLUMN privasi_waktu INTEGER;
  ALTER TABLE periode ADD COLUMN penilaian_dihapus INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE audit ADD COLUMN subjek_id INTEGER;
  ALTER TABLE audit ADD COLUMN rantai TEXT NOT NULL DEFAULT '';
  UPDATE audit SET subjek_id = CAST(substr(rincian, 2) AS INTEGER) WHERE rincian LIKE '#%';
  CREATE INDEX audit_subjek ON audit(subjek_id, id);
  CREATE INDEX sesi_pegawai ON sesi(pegawai_id);
  CREATE INDEX pelatihan_pegawai ON pelatihan(pegawai_id, tanggal);
  CREATE INDEX pegawai_sub_unit ON pegawai(sub_unit_id);
  CREATE INDEX penilaian_target ON penilaian(target_id, periode_id);
  `,
  `
  -- Dosen dan tendik diperingkat terpisah: jenjang pendidikan awalnya terlalu berbeda untuk dibandingkan.
  ALTER TABLE kategori ADD COLUMN kelompok TEXT NOT NULL DEFAULT 'tendik' CHECK (kelompok IN ('tendik','dosen'));
  INSERT INTO kategori (nama) SELECT 'Dosen' WHERE NOT EXISTS (SELECT 1 FROM kategori WHERE nama = 'Dosen');
  UPDATE kategori SET kelompok = 'dosen' WHERE nama = 'Dosen';
  `,
];

export interface Alamat { alamat: string; lat: number | null; lng: number | null }
interface BarisCatatan { periode_id: number; target_id: number; penilai_id: number; jenis: string }
interface BarisAudit { id: number; waktu: number; pelaku_id: number | null; subjek_id: number | null; aksi: string; rincian: string; rantai: string }
const konteksCatatan = (c: BarisCatatan) => `catatan:${c.periode_id}:${c.target_id}:${c.penilai_id}:${c.jenis}`;

export const KATEGORI_AWAL = ["Keamanan", "Parkir", "Staf Akademik", "Penjaga Gedung", "Keuangan", "Driver", "Laboran", "Lainnya"];

export class Db {
  readonly raw: DatabaseSync;
  private kunci: Kunci;
  private dalamTx = false;
  constructor(path: string, induk?: Buffer) {
    const berkas = path !== ":memory:";
    if (berkas && !induk) throw new Error("Kunci data wajib diberikan untuk basis data berbentuk berkas");
    this.kunci = new Kunci(induk ?? randomBytes(32));
    if (berkas) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.raw = new DatabaseSync(path);
    if (berkas) chmodSync(path, 0o600);
    // secure_delete: isi baris yang dihapus ditimpa nol, bukan hanya ditandai kosong.
    this.raw.exec("PRAGMA secure_delete = ON; PRAGMA trusted_schema = OFF; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const { user_version } = this.get<{ user_version: number }>("PRAGMA user_version")!;
    for (let v = user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]!);
        if (v === 0) {
          for (const k of KATEGORI_AWAL) this.run("INSERT INTO kategori (nama) VALUES (?)", k);
          this.run("INSERT INTO pengaturan (id, data) VALUES (1, ?)", JSON.stringify(DEFAULT_SETTINGS));
        }
        if (v === 3) this.enkripsiDataLama();
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
    // Sisa teks asli di halaman bebas dan WAL dibuang setelah migrasi enkripsi.
    if (user_version > 0 && user_version < 4) this.raw.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
    try { this.kunci.buka(this.get<{ data: Uint8Array }>("SELECT data FROM kunci_cek WHERE id = 1")!.data, "kunci_cek"); }
    catch { this.raw.close(); throw new Error("HRD_DATA_KEY tidak cocok dengan basis data ini"); }
  }
  private enkripsiDataLama() {
    this.run("INSERT INTO kunci_cek VALUES (1, ?)", this.kunci.tutup("ok", "kunci_cek"));
    for (const a of this.all<Alamat & { pegawai_id: number }>("SELECT * FROM alamat_lama")) this.simpanAlamat(a.pegawai_id, { alamat: a.alamat, lat: a.lat, lng: a.lng });
    this.raw.exec("DROP TABLE alamat_lama");
    for (const f of this.all<{ pegawai_id: number; data: Uint8Array }>("SELECT pegawai_id, data FROM foto")) this.run("UPDATE foto SET data = ? WHERE pegawai_id = ?", this.kunci.tutup(f.data, `foto:${f.pegawai_id}`), f.pegawai_id);
    for (const c of this.all<BarisCatatan & { id: number; catatan: string }>("SELECT * FROM penilaian WHERE catatan <> ''")) this.run("UPDATE penilaian SET catatan = ? WHERE id = ?", this.tutupCatatan(c.catatan, c), c.id);
    this.rantaiUlang("");
  }
  all<T>(sql: string, ...p: SQLInputValue[]) { return this.raw.prepare(sql).all(...p) as T[]; }
  get<T>(sql: string, ...p: SQLInputValue[]) { return this.raw.prepare(sql).get(...p) as T | undefined; }
  run(sql: string, ...p: SQLInputValue[]) {
    const r = this.raw.prepare(sql).run(...p);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  tx<T>(fn: () => T): T {
    this.raw.exec("BEGIN IMMEDIATE");
    this.dalamTx = true;
    try { const r = fn(); this.raw.exec("COMMIT"); return r; } catch (e) { this.raw.exec("ROLLBACK"); throw e; } finally { this.dalamTx = false; }
  }
  /** Pengaturan yang ditambahkan di versi baru memakai nilai awal sampai admin menyimpannya. */
  settings(): Settings { return { ...DEFAULT_SETTINGS, ...(JSON.parse(this.get<{ data: string }>("SELECT data FROM pengaturan WHERE id = 1")!.data) as Partial<Settings>) }; }

  // ------------------------------------------------------------ data pribadi terenkripsi
  simpanAlamat(id: number, a: Alamat) {
    this.run("INSERT INTO alamat (pegawai_id, data) VALUES (?, ?) ON CONFLICT DO UPDATE SET data = excluded.data", id, this.kunci.tutup(JSON.stringify(a), `alamat:${id}`));
  }
  bacaAlamat(id: number): Alamat | undefined {
    const r = this.get<{ data: Uint8Array }>("SELECT data FROM alamat WHERE pegawai_id = ?", id);
    return r && (JSON.parse(this.kunci.buka(r.data, `alamat:${id}`).toString()) as Alamat);
  }
  simpanFoto(id: number, isi: Uint8Array) {
    this.run("INSERT INTO foto (pegawai_id, versi, data) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET versi = excluded.versi, data = excluded.data", id, Date.now(), this.kunci.tutup(isi, `foto:${id}`));
  }
  bacaFoto(id: number): Buffer | undefined {
    const r = this.get<{ data: Uint8Array }>("SELECT data FROM foto WHERE pegawai_id = ?", id);
    return r && this.kunci.buka(r.data, `foto:${id}`);
  }
  /** Catatan kosong tetap '' agar dapat disaring dengan SQL. */
  tutupCatatan(isi: string, c: BarisCatatan): string | Buffer { return isi && this.kunci.tutup(isi, konteksCatatan(c)); }
  bukaCatatan(c: BarisCatatan & { catatan: string | Uint8Array }): string { return typeof c.catatan === "string" ? c.catatan : this.kunci.buka(c.catatan, konteksCatatan(c)).toString(); }

  /** Mengenkripsi ulang seluruh data pribadi dengan kunci baru; layanan harus berhenti. */
  putarKunci(induk: Buffer) {
    const cek = this.periksaAudit();
    if (!cek.utuh) throw new Error(`Catatan aktivitas #${cek.rusak} tidak utuh. Periksa dulu sebelum mengganti kunci.`);
    const lama = this.kunci, baru = new Kunci(induk);
    try {
      this.tx(() => {
        const alamat = this.all<{ id: number }>("SELECT pegawai_id AS id FROM alamat").map((r) => [r.id, this.bacaAlamat(r.id)!] as const);
        const foto = this.all<{ id: number }>("SELECT pegawai_id AS id FROM foto").map((r) => [r.id, this.bacaFoto(r.id)!] as const);
        const catatan = this.all<BarisCatatan & { id: number; catatan: Uint8Array }>("SELECT * FROM penilaian WHERE catatan <> ''").map((c) => [c, this.bukaCatatan(c)] as const);
        this.kunci = baru;
        for (const [id, a] of alamat) this.simpanAlamat(id, a);
        for (const [id, f] of foto) this.run("UPDATE foto SET data = ? WHERE pegawai_id = ?", baru.tutup(f, `foto:${id}`), id);
        for (const [c, isi] of catatan) this.run("UPDATE penilaian SET catatan = ? WHERE id = ?", this.tutupCatatan(isi, c), c.id);
        this.run("UPDATE kunci_cek SET data = ? WHERE id = 1", baru.tutup("ok", "kunci_cek"));
        this.rantaiUlang(this.jangkar());
      });
    } catch (e) { this.kunci = lama; throw e; }
    this.raw.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  // ------------------------------------------------------------ catatan aktivitas berantai
  private segel(sebelum: string, a: Omit<BarisAudit, "rantai">) { return this.kunci.segel(JSON.stringify([sebelum, a.id, a.waktu, a.pelaku_id, a.subjek_id, a.aksi, a.rincian])); }
  private rantaiUlang(sebelum: string) {
    for (const a of this.all<BarisAudit>("SELECT * FROM audit ORDER BY id")) this.run("UPDATE audit SET rantai = ? WHERE id = ?", (sebelum = this.segel(sebelum, a)), a.id);
  }
  /** Segel baris terakhir yang dipangkas; menyambung rantai bila catatan lama sudah dihapus. */
  private jangkar(): string { return this.get<{ rincian: string }>("SELECT rincian FROM audit WHERE aksi = 'audit.pangkas' ORDER BY id DESC LIMIT 1")?.rincian.split("jangkar ")[1] ?? ""; }
  audit(pelaku: number | null, aksi: string, rincian = "", subjek: number | null = null) {
    if (!this.dalamTx) return void this.tx(() => this.audit(pelaku, aksi, rincian, subjek));
    const akhir = this.get<{ id: number; rantai: string }>("SELECT id, rantai FROM audit ORDER BY id DESC LIMIT 1");
    const a = { id: (akhir?.id ?? 0) + 1, waktu: Date.now(), pelaku_id: pelaku, subjek_id: subjek, aksi, rincian };
    this.run("INSERT INTO audit (id, waktu, pelaku_id, subjek_id, aksi, rincian, rantai) VALUES (?,?,?,?,?,?,?)", a.id, a.waktu, pelaku, subjek, aksi, rincian, this.segel(akhir?.rantai ?? "", a));
  }
  pangkasAudit(sebelum: number, pelaku: number) {
    const akhir = this.get<{ id: number; rantai: string }>("SELECT id, rantai FROM audit WHERE id < (SELECT MIN(id) FROM audit WHERE waktu >= ?) ORDER BY id DESC LIMIT 1", sebelum);
    if (!akhir) return;
    this.run("DELETE FROM audit WHERE id <= ?", akhir.id);
    this.audit(pelaku, "audit.pangkas", `sampai #${akhir.id}, jangkar ${akhir.rantai}`);
  }
  /** Mendeteksi baris yang diubah, disisipkan, atau dihapus di tengah. Pemotongan di ujung akhir tidak terdeteksi. */
  periksaAudit(): { utuh: boolean; jumlah: number; rusak: number | null } {
    let sebelum = this.jangkar();
    const semua = this.all<BarisAudit>("SELECT * FROM audit ORDER BY id");
    for (const a of semua) if (a.rantai !== (sebelum = this.segel(sebelum, a))) return { utuh: false, jumlah: semua.length, rusak: a.id };
    return { utuh: true, jumlah: semua.length, rusak: null };
  }
}
