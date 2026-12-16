# Layanan Pendaftaran Ujian Proposal Disertasi — FIP UNY

Aplikasi web yang menjalankan **SOP Pendaftaran Ujian Proposal Disertasi FIP UNY** (v2): tahap 1a–6c,
tujuh pelaksana (Mahasiswa, Tim Promotor, Koordinator Program Studi, Dekan FIP UNY, Admin Ujian, Tim Penguji,
Bagian Keuangan Fakultas), dan enam output wajib Admin Ujian.

Aplikasi ini berdiri sendiri: tidak memakai PostgreSQL/Redis haloK@MPUS. Data disimpan di SQLite bawaan Node.js
(`node:sqlite`), tanpa dependensi runtime tambahan.

## Menjalankan

Prasyarat: Node.js ≥ 22.13 dan pnpm (dari akar repositori: `pnpm install`).

```bash
pnpm dev:ujian
```

Buka <http://127.0.0.1:3100/masuk>. Mode demo membuat akun fiktif untuk setiap pelaksana
(kata sandi `demo-ujian-2026`); di halaman masuk cukup klik nama akunnya.

| Variabel | Bawaan | Kegunaan |
|---|---|---|
| `UJIAN_PORT` / `UJIAN_HOST` | `3100` / `127.0.0.1` | Alamat server |
| `UJIAN_DATA_DIR` | `apps/ujian-proposal/data` | Basis data `ujian.db` dan folder `uploads/` |
| `UJIAN_DEMO` | `true` | `false` untuk produksi: akun demo tidak dibuat dan tidak ditampilkan |
| `UJIAN_SECRET` | dibuat otomatis | Rahasia token CSRF |
| `UJIAN_SECURE_COOKIE` | `false` | `true` bila di balik HTTPS |

Produksi: buat akun Admin Ujian pertama, lalu jalankan dengan `UJIAN_DEMO=false` di balik reverse proxy HTTPS
(`UJIAN_SECURE_COOKIE=true`). Admin menambahkan akun pelaksana lain di **Pengaturan**. Cadangkan folder data secara berkala.

```bash
pnpm --filter @hk/ujian-proposal create-admin -- admin@uny.ac.id "Admin Ujian FIP" 'KataSandiSangatKuat'
```

## Pemetaan SOP → aplikasi

| Tahap SOP | Pelaksana | Di aplikasi |
|---|---|---|
| 1a | Mahasiswa | Membuat draf, mengunggah naskah proposal, **Ajukan pengesahan** |
| 1b–1d | Promotor → Ko-promotor → Koord. Prodi → Dekan | Persetujuan berjenjang (atau dikembalikan dengan catatan); lembar persetujuan tercetak dengan tanda persetujuan elektronik |
| 2 | Mahasiswa | Mengunggah KRS disertasi semester berjalan, DHS, dokumen pendukung; **Kirim pendaftaran**. Naskah proposal terkunci setelah diajukan pengesahan |
| 3 | Admin Ujian | Daftar periksa per dokumen; ◆ lengkap → lanjut, ↺ kurang → dikembalikan (catatan wajib) |
| 4a–4c | Admin → Koord. Prodi → Dekan | Susunan tim penguji (peran Ketua/Sekretaris/Penguji Utama/Penguji); diteruskan, disetujui, atau dikembalikan |
| 5 | Admin, Tim Promotor, Tim Penguji | Admin mengusulkan slot; tiap anggota mengisi bisa/tidak; admin menetapkan jadwal, moda, ruang atau link Zoom |
| 6a | Admin Ujian | Nomor undangan & SK; enam output dibuat otomatis (undangan, berita acara, form penilaian, daftar hadir, link Zoom, SK Ujian) |
| 6b | Dekan | TTD & cap undangan (dan SK) secara elektronik, atau dikembalikan |
| 6c | Admin → Tim Penguji, Bag. Keuangan, Mahasiswa | Distribusi; setiap penerima mengonfirmasi ◎ terima; proses **Selesai** setelah semuanya menerima |

Titik kendali mutu SOP ditegakkan sistem: undangan tidak bisa didistribusikan sebelum ber-TTD & cap Dekan;
jadwal daring tidak bisa ditetapkan tanpa link Zoom; distribusi selalu mencakup ketiga pihak penerima.

Fitur pendukung: kotak **Tugas saya** per peran, notifikasi setiap perpindahan tahap, riwayat (jejak audit) per tahap,
pemantauan **SLA** per tahap (kolom "Waktu" SOP; diisi unit di **Pengaturan**), kop dokumen dan nama/NIP Dekan yang
dapat diatur, serta halaman **SOP** dengan tabel swimlane.

## Catatan

- Tanda tangan dan cap pada dokumen adalah **catatan persetujuan elektronik** di aplikasi ini, bukan tanda tangan
  elektronik tersertifikasi (BSrE). Bila diperlukan TTE resmi, dokumen dicetak/PDF lalu ditandatangani lewat layanan TTE kampus.
- Notifikasi hanya di dalam aplikasi (belum email/WhatsApp). Link Zoom diisi manual (belum terhubung API Zoom).
- Aspek dan bobot form penilaian adalah contoh umum; sesuaikan dengan pedoman prodi di `src/views/documents.ts`.
- Nilai SLA bawaan hanya titik awal; SOP menyatakan kolom Waktu "diisi unit".

## Uji

```bash
pnpm vitest run apps/ujian-proposal
```

Uji mencakup mesin alur (hak tiap pelaksana, prasyarat, titik kendali) dan satu skenario HTTP penuh dari tahap 1a
sampai Selesai melalui ketujuh pelaksana, termasuk pengembalian berkas, CSRF, dan pembatasan akses dokumen.
