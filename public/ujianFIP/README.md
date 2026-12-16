# ujianFIP — Layanan Pendaftaran Ujian Proposal Disertasi FIP UNY

Aplikasi web yang menjalankan **SOP Pendaftaran Ujian Proposal Disertasi FIP UNY** (v2): tahap 1a–6c,
tujuh pelaksana (Mahasiswa, Tim Promotor, Koordinator Program Studi, Dekan FIP UNY, Admin Ujian, Tim Penguji,
Bagian Keuangan Fakultas), dan enam output wajib Admin Ujian.

**Aplikasi mandiri.** Folder ini tidak bergantung pada haloK@MPUS atau aplikasi lain di repositori: punya
`package.json`, dependensi, basis data (SQLite bawaan Node.js), dan uji sendiri. Folder ini bisa disalin ke server lain apa adanya.

## Menjalankan

Prasyarat: Node.js ≥ 22.13.

```bash
cd public/ujianFIP
```

```bash
npm install
```

```bash
npm run dev
```

Buka <http://127.0.0.1:3100/masuk>. Mode demo membuat akun fiktif untuk setiap pelaksana (kata sandi
`demo-ujian-2026`; klik nama akun di halaman masuk) dan menyetel TTE serta notifikasi ke **simulasi**.

| Variabel | Bawaan | Kegunaan |
|---|---|---|
| `UJIAN_PORT` / `UJIAN_HOST` | `3100` / `127.0.0.1` | Alamat server |
| `UJIAN_DATA_DIR` | `./data` | Basis data `ujian.db`, unggahan, dan PDF ber-TTE |
| `UJIAN_DEMO` | `true` | `false` untuk produksi |
| `UJIAN_SECRET` | dibuat otomatis | Rahasia token CSRF |
| `UJIAN_SECURE_COOKIE` | `false` | `true` bila di balik HTTPS |
| `BSRE_URL`, `BSRE_USERNAME`, `BSRE_PASSWORD` | — | Akses API eSign BSrE (menimpa isian Pengaturan) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | — | Server email (menimpa isian Pengaturan) |
| `WA_TOKEN` | — | Token Fonnte/gateway WhatsApp |

### Produksi

1. Pasang dependensi: `npm ci --omit=dev`.
2. Buat Admin Ujian pertama:

```bash
npm run create-admin -- admin@uny.ac.id "Admin Ujian FIP" 'KataSandiSangatKuat'
```

3. Jalankan dengan `UJIAN_DEMO=false UJIAN_SECURE_COOKIE=true npm start` di balik reverse proxy HTTPS.
4. Di **Pengaturan**: isi URL aplikasi, batas waktu & hari libur, TTE BSrE, email/WhatsApp, kop surat; tambahkan
   akun pelaksana. Dekan mengisi **NIK** di halaman **Profil** (harus sama dengan sertifikat BSrE).
5. Cadangkan folder `data/` secara berkala.

## Pemetaan SOP → aplikasi

| Tahap | Pelaksana | Di aplikasi |
|---|---|---|
| 1a–1d | Promotor → Ko-promotor → Koord. Prodi → Dekan | Persetujuan berjenjang lembar persetujuan (bisa dikembalikan dengan catatan) |
| 2 | Mahasiswa | Unggah KRS disertasi & DHS; naskah proposal terkunci setelah diajukan pengesahan |
| 3 | Admin Ujian | Daftar periksa per dokumen; lengkap → lanjut, kurang → dikembalikan |
| 4a–4c | Admin → Koord. Prodi → Dekan | Susunan tim penguji |
| 5 | Admin, Tim Promotor, Tim Penguji | Usulan slot, isian bisa/tidak, penetapan jadwal; link Zoom diisi manual |
| 6a | Admin Ujian | Nomor surat; undangan, berita acara, form penilaian, daftar hadir, link Zoom, SK |
| 6b | Dekan | **TTE BSrE** undangan dan SK Ujian sekaligus (NIK + passphrase) |
| 6c | Admin → Tim Penguji, Keuangan, Mahasiswa | Distribusi PDF ber-TTE dan perangkat ujian; tiap penerima mengonfirmasi |

## TTE BSrE

- Pada tahap 6b, aplikasi membuat PDF **undangan** dan **SK Ujian**, lalu mengirim keduanya ke server eSign BSrE
  dengan NIK Dekan dan passphrase yang diketik saat itu. Passphrase tidak disimpan.
- Status baru berubah ke "siap didistribusikan" setelah **kedua** dokumen berhasil ditandatangani. Bila BSrE menolak
  (misalnya passphrase salah), pesan BSrE ditampilkan dan tidak ada yang berubah.
- API **v1** (`/api/sign/pdf`, multipart) dan **v2** (`/api/v2/sign/pdf`, JSON) didukung. Tampilan *visible*
  menempatkan QR BSrE di kotak tanda tangan; QR mengarah ke `/verifikasi/<sha256>` di aplikasi ini.
- **Sebelum produksi, cocokkan dengan dokumentasi server eSign UNY**: versi API, nama field, dan arti `width/height`
  pada v1 (koordinat kanan-atas atau ukuran kotak; bisa dipilih di Pengaturan). Uji dulu dengan akun TTE uji coba.
- Mode **simulasi** hanya untuk uji coba: PDF diberi tanda "SIMULASI" dan tidak sah.
- PDF ber-TTE disimpan bersama sidik jari SHA-256; bila Dekan mengembalikan draft, TTE lama dibatalkan.

## Notifikasi

Setiap perpindahan tahap dikirim ke pihak terkait di aplikasi, dan juga lewat **email (SMTP)** dan/atau
**WhatsApp** (Fonnte, atau gateway kampus via webhook JSON) bila diaktifkan. Pengingat batas waktu juga dikirim lewat saluran yang sama.
Pesan masuk antrean dan dicoba ulang hingga 5 kali; statusnya terlihat di **Pengaturan → Log pengiriman**.
Pesan distribusi memuat jadwal dan link Zoom (diisi manual oleh Admin Ujian).

## Batas waktu tiap tahap

Dihitung dalam **hari kerja** (Senin–Jumat, di luar hari libur yang diisi Admin), sejak pendaftaran masuk ke
tahap tersebut, sampai akhir hari kerja ke-N (WIB). Nilai bawaan (dapat diubah di Pengaturan):

| Tahap | 1b | 1c | 1d | 3 | 4a | 4b | 4c | 5 | 6a | 6b | 6c |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Hari kerja | 3 | 2 | 2 | 2 | 1 | 2 | 2 | 5 | 2 | 2 | 1 |

Tahap 1a dan 2 dikerjakan mahasiswa sendiri dan tidak dipantau (0). Saat batas terlewati, pelaksana tahap
dan Admin Ujian menerima **satu** pengingat; status di dasbor menampilkan sisa hari atau keterlambatan.

## Form penilaian

Mengikuti *Format Penilaian dan Masukan Ujian Disertasi* FIP UNY. Untuk setiap penguji tersedia tiga halaman:
hasil ujian (A. Lulus / B. Lulus dengan perbaikan / C. Tidak lulus), format penilaian 8 komponen berbobot
(total 10,0; NUR = Σ(B×N)/10,0; konversi A–E; alokasi waktu), dan saran perbaikan.
Setelah distribusi, Tim Promotor dan Tim Penguji dapat mengisi nilai langsung di aplikasi. NUR dan huruf dihitung otomatis,
form cetak terisi sendiri, dan berita acara memuat rekap NUR serta rata-rata. Mahasiswa melihat rekap dan saran setelah semua penguji mengirim nilai.
Komponen dan bobot ada di `src/workflow.ts` (`KOMPONEN_NILAI`).

## Uji

```bash
npm test
```

18 uji mencakup:
- mesin alur;
- perhitungan hari kerja;
- NUR dan konversi huruf;
- satu skenario HTTP penuh 1a → Selesai melalui ketujuh pelaksana, termasuk TTE ke server eSign tiruan (passphrase salah ditolak, Basic Auth, NIK, dan koordinat), pengiriman email/WhatsApp lewat antrean, pengisian nilai, serta pengingat batas waktu.
