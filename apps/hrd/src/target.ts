/** Target tahunan dan saran pencapaiannya. Aturan tetap dan dapat dihitung ulang, tanpa AI. */
import { jendela } from "./periode.js";
import { KEYS, PENDIDIKAN, type Key, type Komponen, type Pendidikan, type Settings } from "./scoring.js";

const LATIHAN_TEKNIS: Record<string, string> = {
  keamanan: "latihan prosedur pengamanan, penanganan tamu, dan tanggap darurat",
  parkir: "latihan pengaturan lalu lintas kampus dan pencatatan kendaraan",
  "staf akademik": "pelatihan administrasi akademik dan pengelolaan arsip",
  "penjaga gedung": "pelatihan perawatan gedung, kelistrikan dasar, dan K3",
  keuangan: "pelatihan pengelolaan anggaran, perpajakan, dan pelaporan",
  driver: "pelatihan mengemudi aman dan perawatan kendaraan",
  dosen: "pelatihan pedagogi, pengembangan bahan ajar, atau penulisan publikasi ilmiah",
  laboran: "pelatihan pengelolaan alat, bahan, dan keselamatan laboratorium",
};
const TINDAKAN = {
  komunikasi: "Ikuti pelatihan pelayanan prima atau komunikasi, lalu minta umpan balik atasan tiap bulan",
  it: "Ikuti pelatihan aplikasi perkantoran dan sistem yang dipakai unit, lalu terapkan pada satu tugas rutin",
  kerjasama: "Ambil peran dalam satu kegiatan lintas rekan tiap bulan dan sepakati pembagian tugas di awal",
};
const TINDAKAN_DOSEN = {
  komunikasi: "Minta umpan balik mahasiswa dan rekan atas cara menyampaikan materi, lalu ikuti lokakarya komunikasi akademik",
  it: "Ikuti pelatihan pembelajaran daring atau perangkat riset, lalu terapkan pada satu mata kuliah",
  kerjasama: "Ambil peran dalam satu tim pengajaran, penelitian, atau pengabdian dan sepakati pembagian tugas di awal",
};
const f = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 1 });
const bulat = (n: number) => Math.round(n * 10) / 10;

/** Target seorang pegawai tidak pernah lebih rendah daripada syarat sub unitnya. */
export const targetKompetensi = (k: Pick<Komponen, "key" | "minimum">, s: Settings) => Math.max(k.minimum, s.targetTahunan[k.key]);

/** Hasil Desember menjadi dasar target tahun berikutnya. */
export function horizon(bulan: string): { tahun: number; sisaBulan: number } {
  const [y, m] = bulan.split("-").map(Number) as [number, number];
  return m === 12 ? { tahun: y + 1, sisaBulan: 12 } : { tahun: y, sisaBulan: 12 - m };
}

export interface ButirTarget { key: Key; skor: number; target: number; selisih: number; dampak: number; saran: string }
export interface RencanaTarget { tahun: number; dasarBulan: string; sisaBulan: number; tercapai: number; dinilai: number; total: number | null; proyeksi: number | null; butir: ButirTarget[] }

export function susunRencana(d: {
  bulan: string; komponen: Komponen[]; total: number | null; lengkap: boolean; kategori: string; pendidikan: Pendidikan;
  pelatihan: Array<{ tanggal: string; jp: number }>; kehadiran: { kaliTerlambat: number; totalMenit: number } | null;
}, s: Settings): RencanaTarget {
  const { tahun, sisaBulan } = horizon(d.bulan);
  const butir: ButirTarget[] = [];
  let dinilai = 0;
  for (const k of d.komponen) {
    if (k.skor === null) continue;
    dinilai++;
    const target = targetKompetensi(k, s);
    let akhir = k.skor;
    let saran = "";
    if (k.key === "nonformal") {
      // Yang dihitung adalah JP yang masih berlaku pada akhir tahun: pelatihan lama bisa keluar dari jendela waktu.
      const w = jendela(`${tahun}-12`, s.jendelaBulan);
      const jp = d.pelatihan.filter((p) => p.tanggal >= w.dari && p.tanggal <= w.sampai).reduce((a, p) => a + p.jp, 0);
      const hangus = d.pelatihan.filter((p) => p.tanggal < w.dari && p.tanggal >= jendela(d.bulan, s.jendelaBulan).dari).reduce((a, p) => a + p.jp, 0);
      akhir = Math.min(100, (jp / s.targetJp) * 100);
      const perlu = Math.ceil((target / 100) * s.targetJp - jp - 1e-9);
      saran = `Ikuti pelatihan ${perlu} JP lagi sampai Desember ${tahun}, sekitar ${Math.ceil(perlu / sisaBulan)} JP per bulan.${hangus ? ` ${hangus} JP dari pelatihan lama tidak lagi dihitung pada akhir tahun.` : ""}`;
    } else if (k.key === "ketepatan") {
      const rata = d.kehadiran && d.kehadiran.kaliTerlambat > 0 ? d.kehadiran.totalMenit / d.kehadiran.kaliTerlambat : 10;
      const potongan = s.potonganPerKejadian + (rata / 10) * s.potonganPer10Menit;
      const batas = potongan > 0 ? Math.floor((100 - target) / potongan + 1e-9) : 0;
      saran = batas > 0
        ? `Batasi keterlambatan paling banyak ${batas} kali per bulan${d.kehadiran ? `, dari ${d.kehadiran.kaliTerlambat} kali pada bulan penilaian` : ""}.`
        : "Datang tepat waktu setiap hari kerja.";
      saran += " Bila penyebabnya jadwal atau jarak, bicarakan penyesuaian giliran dengan atasan.";
    } else if (k.key === "formal") {
      const jenjang = PENDIDIKAN.find((p) => s.skorPendidikan[p] >= target);
      saran = jenjang ? `Rencanakan studi lanjut ke ${jenjang} dari ${d.pendidikan}. Biasanya perlu lebih dari satu tahun, jadi targetkan pendaftaran tahun ini dan tanyakan ${jenjang === "S2" || jenjang === "S3" ? "izin atau tugas belajar" : "jalur RPL"}.` : "";
    } else {
      const tindakan = k.key === "teknis" ? `Ikuti ${LATIHAN_TEKNIS[d.kategori.toLowerCase()] ?? "pelatihan sesuai tugas pokok"}, lalu praktikkan dengan pendampingan atasan` : (d.kategori.toLowerCase() === "dosen" ? TINDAKAN_DOSEN : TINDAKAN)[k.key];
      saran = `${tindakan}. Sasarannya rata-rata penilaian naik dari ${f(k.skor / 20)} ke ${f(target / 20)} pada skala 5.`;
    }
    if (akhir >= target && k.skor >= target) continue;
    if (k.key === "nonformal" && akhir >= target) continue; // pelatihan yang sudah diikuti cukup untuk akhir tahun
    butir.push({ key: k.key, skor: k.skor, target, selisih: bulat(target - Math.min(k.skor, akhir)), dampak: bulat((Math.max(0, target - k.skor) * s.bobot[k.key]) / 100), saran });
  }
  // Yang paling menaikkan skor total didahulukan; pendidikan formal terakhir karena butuh waktu lebih dari setahun.
  butir.sort((a, b) => Number(a.key === "formal") - Number(b.key === "formal") || b.dampak - a.dampak || b.selisih - a.selisih);
  return {
    tahun, dasarBulan: d.bulan, sisaBulan, tercapai: dinilai - butir.length, dinilai, total: d.total,
    proyeksi: d.lengkap && d.total !== null ? bulat(Math.min(100, d.total + butir.filter((b) => b.key !== "formal").reduce((a, b) => a + (Math.max(0, b.target - b.skor) * s.bobot[b.key]) / 100, 0))) : null,
    butir,
  };
}

const PROGRAM: Record<Key, string> = {
  formal: "Petakan pegawai yang siap studi lanjut dan siapkan informasi beasiswa atau jalur RPL.",
  nonformal: "Susun kalender pelatihan internal per triwulan agar JP tidak menumpuk di akhir tahun.",
  komunikasi: "Adakan pelatihan pelayanan prima bersama untuk unit yang melayani mahasiswa dan tamu.",
  teknis: "Jadwalkan pelatihan teknis per kategori staf, dengan pegawai berskor tinggi sebagai mentor.",
  it: "Adakan kelas singkat aplikasi perkantoran dan sistem kampus, dikelompokkan menurut kemampuan.",
  kerjasama: "Tetapkan satu kegiatan lintas unit tiap triwulan dan bahas hasilnya bersama kepala unit.",
  ketepatan: "Tinjau jadwal giliran dan kendala perjalanan bersama kepala unit sebelum memberi sanksi.",
};
export function fokusFakultas(bulan: string, hasil: Komponen[][], s: Settings, bobot: (i: number) => Settings["bobot"] = () => s.bobot) {
  const butir = KEYS.map((key) => {
    const kurang = hasil.flatMap((h, i) => h.filter((k) => k.key === key && k.skor !== null).map((k) => ({ selisih: targetKompetensi(k, s) - k.skor!, bobot: bobot(i)[key] }))).filter((x) => x.selisih > 0);
    return { key, jumlah: kurang.length, rataSelisih: kurang.length ? bulat(kurang.reduce((a, b) => a + b.selisih, 0) / kurang.length) : 0, saran: PROGRAM[key], bobot: kurang.reduce((a, b) => a + b.selisih * b.bobot, 0) };
  }).filter((b) => b.jumlah).sort((a, b) => b.bobot - a.bobot).slice(0, 3).map(({ bobot: _b, ...x }) => x);
  return { ...horizon(bulan), pegawai: hasil.length, tercapai: hasil.filter((h) => h.every((k) => k.skor === null || k.skor >= targetKompetensi(k, s))).length, butir };
}
