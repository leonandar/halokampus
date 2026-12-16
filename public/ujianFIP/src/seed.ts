import { hashPassword } from "./auth.js";
import { get, run, type DB } from "./db.js";
import type { Role } from "./workflow.js";

export const DEMO_PASSWORD = "demo-ujian-2026";

/** Akun demo: satu untuk setiap pelaksana SOP (data fiktif). */
export const DEMO_USERS: { email: string; nama: string; nomor_induk: string | null; role: Role; prodi: string | null; telepon?: string; nik?: string }[] = [
  { email: "mahasiswa@demo.local", nama: "Rina Kartika, M.Pd.", nomor_induk: "24701261001", role: "mahasiswa", prodi: "S3 Manajemen Pendidikan", telepon: "081200000001" },
  { email: "mahasiswa2@demo.local", nama: "Bagus Pratama, M.Pd.", nomor_induk: "24701251002", role: "mahasiswa", prodi: "S3 Ilmu Pendidikan", telepon: "081200000002" },
  { email: "promotor@demo.local", nama: "Prof. Dr. Hadi Santoso, M.Pd.", nomor_induk: "196501011990011001", role: "dosen", prodi: null, telepon: "081200000003" },
  { email: "kopromotor@demo.local", nama: "Dr. Siti Rahayu, M.Pd.", nomor_induk: "197203152000032001", role: "dosen", prodi: null, telepon: "081200000004" },
  { email: "penguji1@demo.local", nama: "Prof. Dr. Ahmad Fauzi, M.Si.", nomor_induk: "196808081993031002", role: "dosen", prodi: null, telepon: "081200000005" },
  { email: "penguji2@demo.local", nama: "Dr. Dewi Lestari, M.Pd.", nomor_induk: "197510102002122001", role: "dosen", prodi: null, telepon: "081200000006" },
  { email: "penguji3@demo.local", nama: "Dr. Yusuf Hidayat, M.Pd.", nomor_induk: "198001012005011003", role: "dosen", prodi: null, telepon: "081200000007" },
  { email: "koorprodi.mp@demo.local", nama: "Dr. Lina Marlina, M.Pd.", nomor_induk: "197406062001122002", role: "koorprodi", prodi: "S3 Manajemen Pendidikan", telepon: "081200000008" },
  { email: "koorprodi.ip@demo.local", nama: "Prof. Dr. Bambang Wijaya, M.Pd.", nomor_induk: "196707071992031003", role: "koorprodi", prodi: "S3 Ilmu Pendidikan", telepon: "081200000009" },
  { email: "dekan@demo.local", nama: "Prof. Dr. Suryono, M.Pd.", nomor_induk: "196606061991031004", role: "dekan", prodi: null, telepon: "081200000010", nik: "3404000000000001" },
  { email: "admin@demo.local", nama: "Admin Ujian FIP", nomor_induk: "199001012015041001", role: "admin", prodi: null, telepon: "081200000011" },
  { email: "keuangan@demo.local", nama: "Bagian Keuangan FIP", nomor_induk: "198805052012122001", role: "keuangan", prodi: null, telepon: "081200000012" },
];

export function seedDemo(db: DB) {
  const hash = hashPassword(DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    if (get(db, "SELECT 1 FROM users WHERE email = ?", u.email)) continue;
    run(db, "INSERT INTO users(email, nama, nomor_induk, role, prodi, password_hash, telepon, nik) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      u.email, u.nama, u.nomor_induk, u.role, u.prodi, hash, u.telepon ?? null, u.nik ?? null);
  }
}

export function createUser(db: DB, u: { email: string; nama: string; nomor_induk?: string | null; role: Role; prodi?: string | null; password: string; telepon?: string | null; nik?: string | null }) {
  run(
    db,
    "INSERT INTO users(email, nama, nomor_induk, role, prodi, password_hash, telepon, nik) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    u.email.trim().toLowerCase(),
    u.nama.trim(),
    u.nomor_induk?.trim() || null,
    u.role,
    u.prodi || null,
    hashPassword(u.password),
    u.telepon?.trim() || null,
    u.nik || null,
  );
}
