import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { DEFAULT_SETTINGS, type Settings } from "./scoring.js";

const MIGRATIONS = [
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
];

export const KATEGORI_AWAL = ["Keamanan", "Parkir", "Staf Akademik", "Penjaga Gedung", "Keuangan", "Driver", "Laboran", "Lainnya"];

export class Db {
  readonly raw: DatabaseSync;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const { user_version } = this.get<{ user_version: number }>("PRAGMA user_version")!;
    for (let v = user_version; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.raw.exec(MIGRATIONS[v]!);
        if (v === 0) {
          for (const k of KATEGORI_AWAL) this.run("INSERT INTO kategori (nama) VALUES (?)", k);
          this.run("INSERT INTO pengaturan (id, data) VALUES (1, ?)", JSON.stringify(DEFAULT_SETTINGS));
        }
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }
  all<T>(sql: string, ...p: SQLInputValue[]) { return this.raw.prepare(sql).all(...p) as T[]; }
  get<T>(sql: string, ...p: SQLInputValue[]) { return this.raw.prepare(sql).get(...p) as T | undefined; }
  run(sql: string, ...p: SQLInputValue[]) {
    const r = this.raw.prepare(sql).run(...p);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  tx<T>(fn: () => T): T {
    this.raw.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.raw.exec("COMMIT"); return r; } catch (e) { this.raw.exec("ROLLBACK"); throw e; }
  }
  /** Pengaturan yang ditambahkan di versi baru memakai nilai awal sampai admin menyimpannya. */
  settings(): Settings { return { ...DEFAULT_SETTINGS, ...(JSON.parse(this.get<{ data: string }>("SELECT data FROM pengaturan WHERE id = 1")!.data) as Partial<Settings>) }; }
  audit(pelaku: number | null, aksi: string, rincian = "") {
    this.run("INSERT INTO audit (waktu, pelaku_id, aksi, rincian) VALUES (?, ?, ?, ?)", Date.now(), pelaku, aksi, rincian);
  }
}
