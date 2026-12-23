# Basis data, keamanan, dan data pribadi sistem HRD

Rancangan ini sudah diterapkan di `apps/hrd`, kecuali bagian [Belum tercakup](#belum-tercakup). Masa simpan, isi pemberitahuan privasi,
dan dasar pemrosesan adalah usulan yang perlu disahkan fakultas.

## Struktur basis data

Satu berkas SQLite. Tabel bertanda 🔒 berisi kolom terenkripsi.

```mermaid
erDiagram
  kategori ||--o{ pegawai : mengelompokkan
  sub_unit ||--o{ pegawai : menempatkan
  pegawai |o--o{ sub_unit : mengepalai
  pegawai ||--o| alamat : "🔒 alamat dan koordinat"
  pegawai ||--o| foto : "🔒 gambar"
  pegawai ||--o{ pelatihan : mengikuti
  pegawai ||--o{ sesi : masuk
  periode ||--o{ penilaian : "🔒 catatan"
  pegawai ||--o{ penilaian : "menilai dan dinilai"
  periode ||--o{ kehadiran : merekap
  pegawai ||--o{ kehadiran : memiliki
  periode ||--o{ hasil : membekukan
  pegawai ||--o{ hasil : memperoleh
  pegawai |o--o{ audit : "pelaku dan subjek"
```

`pengaturan` (bobot, masa simpan) dan `kunci_cek` (penguji kecocokan kunci) masing-masing berisi satu baris.

- **Data peka dipisah dari `pegawai`.** Alamat dan foto ada di tabel sendiri, sehingga daftar pegawai tidak ikut membawanya.
- **Aturan dijaga basis data**: kunci asing, batas nilai 1–5, satu penilaian per penilai, dan larangan menilai diri sendiri.
- **Hasil dibekukan** di `hasil` saat periode ditutup. Jawaban mentah karena itu dapat dihapus tanpa mengubah skor.
- **Perubahan struktur** berjalan berurutan dan otomatis saat layanan dimulai. Cadangkan dulu sebelum memperbarui.

## Klasifikasi data

| Data | Tingkat | Yang dapat melihat | Perlindungan khusus | Masa simpan |
|---|---|---|---|---|
| Alamat dan koordinat | Sangat peka | pemilik, admin, pimpinan | terenkripsi, akses dicatat | selama aktif bekerja |
| Catatan dan nilai per penilai | Sangat peka | tidak ditampilkan per orang | catatan terenkripsi, penilai tidak pernah dikirim ke peramban lain | 12 bulan |
| Foto | Peka | semua pegawai yang masuk | terenkripsi | selama aktif bekerja |
| NIP | Peka: NIP ASN memuat tanggal lahir | pemilik, admin, pimpinan, kepala unit | cadangan terenkripsi | sampai dianonimkan |
| Skor dan profil | Peka | pemilik, admin, pimpinan, kepala unit; 10 besar di leaderboard | pembukaan profil dicatat | sampai dianonimkan |
| Keterlambatan mentah | Peka | admin; pemilik lewat unduhan | – | 12 bulan |
| Kata sandi | Rahasia | tidak seorang pun | hash Argon2id | sampai diganti |
| Catatan aktivitas | Internal | admin; pemilik untuk datanya sendiri | rantai segel HMAC | 24 bulan |

## Ancaman dan pengamanannya

| Ancaman | Pengamanan |
|---|---|
| Berkas basis data dicuri | AES-256-GCM untuk alamat, foto, dan catatan. Kunci berada di luar basis data. Isi satu baris tidak dapat dipindah ke baris lain. |
| Cadangan bocor | Seluruh cadangan terenkripsi, termasuk nama, NIP, dan skor. |
| Kata sandi ditebak | Argon2id, minimal 10 karakter, menolak nama/NIP, terkunci 15 menit setelah 5 kali gagal, batas 20 percobaan per menit per IP. |
| Sesi dibajak | Token acak yang disimpan sebagai hash, cookie `__Host-` HttpOnly + Secure + SameSite=Strict, CSRF. Berakhir setelah 1 jam diam atau 10 jam. |
| Skrip atau situs jahat | CSP ketat, HSTS, larangan ditampilkan di bingkai, seluruh teks dirender sebagai teks. |
| Orang dalam mengintip | Hak akses diperiksa di server. Pembukaan profil, alamat, dan peta orang lain dicatat dan terlihat oleh pemilik data. |
| Catatan aktivitas dimanipulasi | Setiap baris disegel bersama baris sebelumnya; perubahan dan penghapusan di tengah terlihat di menu Pengaturan. |
| Penilai sejawat ditebak | Butuh minimal 2 penilai, catatan tanpa nama dan diurutkan abjad, hasil terbit setelah periode ditutup. |
| Sisa data yang dihapus | `secure_delete` menimpa isi lama. Data di cadangan lama hilang setelah cadangannya dirotasi. |

## Pekerjaan rutin

**Cadangan harian.** Berjalan otomatis bila dipasang dengan `scripts/hrd.sh`, tanpa menghentikan layanan. Hasilnya di folder `cadangan-hrd`;
14 berkas terbaru disimpan (`HRD_BACKUP_KEEP` di `.env.hrd`). Salin folder itu ke mesin lain. Untuk membuatnya sekarang juga:

```bash
bash scripts/hrd.sh cadangkan
```

Perintah di bawah memakai singkatan ini:

```bash
dc() { docker compose --env-file .env.hrd -f docker/hrd.compose.yml "$@"; }
```

**Memulihkan.** Berkas yang sudah ada tidak pernah ditimpa. Uji pemulihan setidaknya tiap semester.

```bash
dc exec hrd node --import tsx src/scripts/pulihkan.ts /cadangan/NAMA.sqlite.enc /data/pulih.sqlite
```

Untuk memakainya, hentikan layanan, simpan `hrd.sqlite` beserta berkas `-wal` dan `-shm` dengan nama lain, lalu ganti nama `pulih.sqlite`
menjadi `hrd.sqlite`.

**Mengganti kunci**, misalnya setelah pemegang kunci berganti tugas. Buat cadangan, hentikan layanan dengan `dc stop hrd cadangan`, jalankan
perintah ini, pasang kunci baru sebagai `HRD_DATA_KEY` di `.env.hrd`, lalu jalankan `bash scripts/hrd.sh pasang`. Cadangan lama tetap
memerlukan kunci lama.

```bash
dc run --rm -e HRD_DATA_KEY_BARU='<kunci baru>' hrd node --import tsx src/scripts/putar-kunci.ts
```

**Tiap bulan**: buka Pengaturan → Keamanan data, pastikan catatan aktivitas utuh, lalu hapus data kedaluwarsa. Penghapusan sengaja tidak otomatis.

**Pegawai keluar**: nonaktifkan akunnya (sesinya langsung terputus). Setelah tidak diperlukan lagi, pilih **Hapus data pribadi** di form pegawai.
Nama, NIP, alamat, foto, pelatihan, keterlambatan, dan catatan tentangnya dihapus; skor lamanya tetap ada tanpa nama. Catatan bebas yang
menyebut namanya di penilaian orang lain tidak ikut terhapus.

## Hak pegawai

Menu akun → **Privasi data saya** berisi data yang disimpan, tujuan, siapa yang dapat melihat, siapa yang sudah membukanya, dan tombol unduh salinan
data (JSON). Alamat dan foto dapat dihapus sendiri. Perbaikan data lain dan penghapusan diajukan ke admin HRD.

## Bila data bocor

1. Hentikan akses: atur ulang kata sandi akun terkait, atau hentikan layanan bila sumbernya belum jelas.
2. Simpan salinan basis data dan catatan aktivitas sebelum mengubah apa pun.
3. Tentukan data dan pegawai yang terdampak, lalu ganti kunci bila `HRD_DATA_KEY` mungkin ikut bocor.
4. Beri tahu pegawai terdampak dan lembaga yang berwenang secara tertulis paling lambat 3 × 24 jam (UU 27/2022 Pasal 46).
5. Catat penyebab dan perbaikannya.

## Yang perlu diputuskan fakultas

Acuan hukumnya UU 27/2022 tentang Pelindungan Data Pribadi dan peraturan pelaksananya, PP 33/2026. Dokumen ini bukan pendapat hukum; minta
bagian hukum universitas memeriksa hal berikut:

- dasar pemrosesan tiap jenis data dan isi pemberitahuan privasi,
- apakah peta alamat semua pegawai memang diperlukan,
- masa simpan 12 dan 24 bulan, termasuk kaitannya dengan aturan arsip kepegawaian,
- perlu tidaknya penilaian dampak dan pejabat pelindungan data,
- siapa yang memegang `HRD_DATA_KEY` dan salinannya.

## Belum tercakup

- **Verifikasi dua langkah** untuk admin dan pimpinan. Kata sandi admin yang bocor masih membuka seluruh data.
- **Nama, NIP, nilai angka, dan identitas penilai tidak dienkripsi per kolom** karena dipakai untuk pencarian dan perhitungan. Aktifkan enkripsi disk di server.
- **Pengelola server** yang memegang basis data dan kuncinya tetap dapat membaca semuanya.
- **Pemotongan catatan aktivitas terbaru** (bukan di tengah) tidak terdeteksi. Bandingkan dengan cadangan bila dicurigai.
- **Pembukaan rekap, daftar pegawai, dan leaderboard** tidak dicatat per orang.
- **Unduhan peta** dari OpenStreetMap memperlihatkan IP pengguna dan wilayah yang dibuka kepada layanan itu.
