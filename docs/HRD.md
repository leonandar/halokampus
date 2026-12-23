# Sistem HRD Fakultas Ilmu Pendidikan

Skor kompetensi pegawai, syarat minimal per sub unit, penilaian sejawat, dan leaderboard bulanan. Aplikasi ini berada di
`apps/hrd` dan terpisah dari haloK@MPUS: basis data (satu berkas SQLite), akun, dan prosesnya sendiri.

## Mencoba dengan data demo

```bash
pnpm install
```

```bash
HRD_DEMO_PASSWORD='ganti-sandi-demo' pnpm --filter @hk/hrd seed:demo
```

```bash
pnpm dev:hrd
```

Buka <http://localhost:4200>. Untuk port lain, misalnya 8010: `HRD_PORT=8010 pnpm dev:hrd`. Akun demo: `admin`, `pimpinan`, `demo01` (kepala sub unit), `demo02` (pegawai). Data tersimpan di
`apps/hrd/data/`; hapus folder itu untuk memulai dari kosong.

## Memasang di server

Kebutuhan: Linux dengan Docker dan plugin compose, port 80/443 terbuka, dan domain yang mengarah ke server. Cukup 1 vCPU dan 2 GB RAM (perkiraan).

```bash
bash scripts/hrd.sh pasang hrd.domain-anda.ac.id
```

Perintah itu membuat kunci enkripsi di `.env.hrd`, membangun aplikasi, lalu menjalankannya dengan HTTPS otomatis. Simpan salinan
`HRD_DATA_KEY` di tempat terpisah; tanpa kunci itu data terenkripsi dan cadangan tidak dapat dibuka. Lalu buat admin pertama:

```bash
bash scripts/hrd.sh admin
```

- **Memperbarui:** ambil kode terbaru, lalu jalankan `bash scripts/hrd.sh pasang` lagi. Cadangan dibuat lebih dulu.
- **Cadangan:** terenkripsi, tiap 24 jam ke folder `cadangan-hrd`, 14 terbaru disimpan. Salin folder itu ke mesin lain secara berkala.
- **Memeriksa:** `bash scripts/hrd.sh status` dan `bash scripts/hrd.sh log`.
- **Satu server dengan haloK@MPUS:** port 80/443 sudah dipakai, jadi isi `HRD_DATA_KEY` di `.env`, jalankan
  `docker compose --profile hrd up -d --build hrd`, lalu tambahkan domain HRD dengan `reverse_proxy hrd:4200` di `docker/Caddyfile`.

Pemulihan, penggantian kunci, dan pelindungan data pribadi: lihat [HRD-KEAMANAN.md](HRD-KEAMANAN.md).

## Urutan kerja

1. **Sub unit**: buat sub unit dan lokasinya, isi syarat minimal tujuh kompetensi.
2. **Pegawai**: tambahkan satu per satu, atau pakai **Impor data** untuk menempel tabel dari Excel/Google Sheets. Kata sandi awal muncul sekali. Lalu tetapkan kepala tiap sub unit.
3. **Profil pegawai**: catat pelatihan beserta jam pelajarannya (JP).
4. **Periode**: buka bulan penilaian. Penilai sejawat dibagi otomatis.
5. Pegawai, kepala sub unit, dan pimpinan mengisi menu **Penilaian**.
6. **Keterlambatan**: isi tabel atau tempel rekap mesin presensi.
7. **Periode → Tutup dan terbitkan**: hasil dibekukan, pegawai melihat skor dan leaderboard.

## Dosen dan tendik

- Dosen memakai kategori **Dosen**, dengan program studi sebagai sub unit dan koordinator prodi sebagai kepala sub unit.
- Tiap kategori termasuk kelompok *tendik* atau *dosen*. Leaderboard dipisah per kelompok karena jenjang pendidikan awalnya jauh berbeda.
  Pegawai hanya melihat kelompoknya; admin dan pimpinan dapat memilih.
- Bobot dosen dan tendik terpisah. Target tahunan dan aturan potongan keterlambatan sama untuk keduanya. Tujuh kompetensi ini tidak mengukur pengajaran, penelitian, dan
  pengabdian, jadi tidak menggantikan BKD atau SKP.

## Impor data pegawai

Menu **Pegawai → Impor data** (admin) menerima tabel tempelan atau CSV dengan judul kolom di baris pertama.

- Wajib: `NIP`, `Nama`, dan `Pendidikan` untuk pegawai baru. Pilihan: `Jurusan`, `Kategori`, `Sub unit`. Kolom lain diabaikan dan tidak disimpan.
- Jenjang seperti `S-1`, `D-4`, dan `SLTA` disesuaikan otomatis. Kategori dan sub unit harus sudah ada di sistem.
- Centang **Buat sub unit yang belum ada** untuk membuatnya dari tabel; syarat minimal awalnya 60 untuk semua kompetensi.
- **Periksa** menunjukkan hasilnya tanpa menyimpan. Bila ada satu baris bermasalah, tidak ada yang disimpan.
- NIP yang sudah ada diperbarui, jadi kategori dan sub unit dapat dilengkapi dengan mengimpor ulang. Sel kosong tidak menghapus isi lama, dan
  hak akses tidak pernah diubah lewat impor.
- Kata sandi awal pegawai baru diunduh sekali. Jangan menyimpan berkas data pegawai di repositori ini.

## Cara menghitung skor (0–100)

Semua angka di bawah adalah **nilai awal usulan**, bukan ketentuan resmi fakultas. Ubah di menu Pengaturan.

| Kompetensi | Tendik | Dosen | Sumber |
|---|---|---|---|
| Pendidikan formal | 10 | 15 | SD 30, SMP 45, SMA/SMK 60, D1 65, D2 70, D3 75, D4/S1 85, S2 95, S3 100 |
| Pendidikan nonformal | 10 | 15 | total JP 36 bulan terakhir ÷ 60 × 100, maksimal 100 |
| Komunikasi / Teknis / IT / Kerja sama | 15 / 25 / 10 / 15 | 20 / 25 / 10 / 10 | 60% nilai atasan + 40% rata-rata sejawat; skala 1–5 dikali 20 |
| Ketepatan waktu | 15 | 5 | 100 − 5 per kejadian terlambat − 1 per 10 menit |

- Kompetensi berbobot 0 tidak dihitung dan datanya boleh kosong, misalnya keterlambatan dosen bila tidak dipantau.
- Total = rata-rata tertimbang. Data yang belum ada tidak dianggap nol, tetapi pegawainya belum masuk leaderboard.
- Nilai sejawat dihitung bila ada minimal 2 penilai. Bila hanya salah satu sumber (atasan atau sejawat) tersedia, sumber itu dipakai penuh.
- Skor sama mendapat peringkat sama. Periode tertutup tidak berubah meski bobot atau syarat diubah.

## Target tahunan dan saran

- Target awal (usulan, ubah di Pengaturan): nonformal 70, komunikasi 80, teknis 80, IT 70, kerja sama 80, ketepatan waktu 90. Formal mengikuti
  syarat sub unit. Target pegawai tidak pernah lebih rendah daripada syarat sub unitnya.
- Dasarnya hasil final terakhir. Hasil Desember dipakai untuk target tahun berikutnya.
- Saran disusun dengan aturan tetap di `apps/hrd/src/target.ts`, tanpa AI: kekurangan JP sampai akhir tahun (termasuk pelatihan yang akan
  keluar dari jendela 36 bulan), batas keterlambatan per bulan, kenaikan nilai yang dibutuhkan, dan jenis pelatihan per kategori staf.
- Urutannya menurut pengaruh ke skor total. Pendidikan formal selalu terakhir dan tidak masuk proyeksi.

## Peta alamat pegawai

- Menu **Peta** hanya untuk admin dan pimpinan. Pegawai mengisi alamatnya sendiri dari Beranda; admin dapat mengisikannya. Kepala sub unit dan
  rekan kerja tidak dapat melihat alamat.
- Titik rumah ditandai dengan mengetuk peta, menempel koordinat, atau memakai lokasi perangkat (memerlukan HTTPS). Alamat tidak dikirim ke layanan
  pencari koordinat.
- Gambar peta diambil peramban dari `tile.openstreetmap.org`. Layanan itu melihat alamat IP pengguna dan wilayah peta yang dibuka, bukan nama atau
  alamat pegawai. Server gratis ini hanya untuk pemakaian ringan.
- Beri tahu pegawai tujuan pengumpulan alamatnya. Mengosongkan alamat akan menghapusnya dari basis data.

## Foto pegawai

Diunggah oleh pegawai sendiri atau admin. Foto dipotong persegi 480 px di peramban, data lokasi terhapus, lalu disimpan di basis data.
Semua pegawai yang sudah masuk dapat melihatnya.

## Penilaian sejawat

- Tiap pegawai dinilai 3 rekan, diutamakan satu sub unit, lalu satu kategori, lalu pegawai lain. Beban penilai diratakan.
- Kepala sub unit menilai anggotanya sebagai atasan. Kepala, dan pegawai di unit tanpa kepala, dinilai oleh pimpinan.
- Aplikasi tidak menampilkan siapa memberi nilai berapa. Admin hanya melihat jumlah yang sudah diisi. Identitas penilai tetap
  tersimpan di basis data sampai masa simpannya habis, jadi batasi akses ke server dan cadangannya.

## Hak akses

| | Admin HRD | Pimpinan | Kepala sub unit | Pegawai |
|---|---|---|---|---|
| Mengelola data, periode, pengaturan | ✓ | – | – | – |
| Rekap dan profil | semua | semua | unitnya | dirinya |
| Leaderboard | penuh, dengan saringan | penuh, dengan saringan | 10 besar + posisinya | 10 besar + posisinya |
| Hasil sebelum periode ditutup | ✓ | ✓ | anggota unitnya | – |
