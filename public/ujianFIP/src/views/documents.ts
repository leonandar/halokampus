import { get, type DB, type Registration } from "../db.js";
import { examinersOf, fmtDate, fmtDay, fmtTime, panelOf, parseNilai, rekapNilai, scoresOf } from "../service.js";
import { ALOKASI_WAKTU, KEPUTUSAN, KOMPONEN_NILAI, KONVERSI, TOTAL_BOBOT, hitungNur, hurufDari } from "../workflow.js";
import { esc, html, raw, type Raw } from "./html.js";

export const DEFAULT_KOP: Record<string, string> = {
  instansi1: "KEMENTERIAN PENDIDIKAN TINGGI, SAINS, DAN TEKNOLOGI",
  instansi2: "UNIVERSITAS NEGERI YOGYAKARTA",
  fakultas: "FAKULTAS ILMU PENDIDIKAN",
  alamat: "Jalan Colombo Nomor 1 Yogyakarta 55281 · Laman: fip.uny.ac.id",
  kota: "Yogyakarta",
  nama_dekan: "",
  nip_dekan: "",
};

const DOC_CSS = `
@page{size:A4;margin:18mm 20mm}
body{font-family:"Times New Roman",Times,serif;font-size:12pt;color:#000;max-width:800px;margin:0 auto;padding:20px;line-height:1.45}
.kop{display:flex;align-items:center;gap:14px;border-bottom:3px double #000;padding-bottom:8px;margin-bottom:14px;text-align:center}
.kop .t{flex:1}.kop .l1{font-size:12pt}.kop .l2{font-size:14pt;font-weight:bold}.kop .l3{font-size:13pt;font-weight:bold}.kop .a{font-size:9.5pt}
.kop .lg{width:62px;height:62px;border:2px solid #000;border-radius:50%;display:grid;place-items:center;font-weight:bold;font-size:10pt}
h1{font-size:13pt;text-align:center;margin:10px 0 2px;text-decoration:underline}.c{text-align:center}
table{border-collapse:collapse;width:100%}td,th{vertical-align:top;padding:3px 6px}
table.b td,table.b th{border:1px solid #000;padding:6px}
.meta td:first-child{width:110px}
.sig{display:flex;justify-content:flex-end;margin-top:26px}.sig>div{width:300px;position:relative}
.sig2{display:flex;justify-content:space-between;margin-top:26px}.sig2>div{width:45%}
.space{height:64px}
.stamp{position:absolute;left:-40px;top:22px;width:92px;height:92px;border:3px double #1d4ed8;border-radius:50%;color:#1d4ed8;display:grid;place-items:center;text-align:center;font:bold 8pt Arial,sans-serif;transform:rotate(-14deg);opacity:.85}
.esign{font:9pt Arial,sans-serif;color:#1d4ed8;border:1px solid #1d4ed8;padding:4px 6px;margin:6px 0;border-radius:4px}
.draft{position:fixed;top:40%;left:0;right:0;text-align:center;font:bold 90pt Arial,sans-serif;color:rgba(200,0,0,.10);transform:rotate(-24deg);pointer-events:none}
.pb{page-break-before:always}
.toolbar{font-family:system-ui,sans-serif;background:#f2f4f7;padding:8px 12px;border-radius:8px;margin-bottom:16px;display:flex;gap:10px;align-items:center}
.toolbar button{font:inherit;padding:6px 12px;cursor:pointer}
@media print{.toolbar{display:none}body{padding:0}}
`;

function nama(db: DB, id: number | null) {
  return id ? get<{ nama: string; nomor_induk: string | null }>(db, "SELECT nama, nomor_induk FROM users WHERE id = ?", id) : undefined;
}

function kopHtml(k: Record<string, string>) {
  return html`<div class="kop"><div class="lg">UNY</div><div class="t"><div class="l1">${k.instansi1}</div><div class="l2">${k.instansi2}</div>
    <div class="l3">${k.fakultas}</div><div class="a">${k.alamat}</div></div><div style="width:62px"></div></div>`;
}

function shell(title: string, body: Raw, draft: boolean) {
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${DOC_CSS}</style></head><body>
<div class="toolbar"><strong>${esc(title)}</strong><button onclick="window.print()">Cetak / simpan PDF</button><span>${draft ? "Status: DRAFT (belum disahkan lengkap)" : ""}</span></div>
${draft ? '<div class="draft">DRAFT</div>' : ""}${body}</body></html>`;
}

function dekanSig(db: DB, reg: Registration, k: Record<string, string>, _withStamp: boolean, tanggal?: string) {
  const d = nama(db, reg.ttd_dekan_id);
  const signed = !!reg.ttd_dekan_at;
  return html`<div class="sig"><div>${k.kota}, ${fmtDate(tanggal ?? reg.ttd_dekan_at ?? new Date().toISOString())}<br>Dekan,
    ${signed ? html`<div class="esign">Ditandatangani secara elektronik (TTE) pada ${fmtDate(reg.ttd_dekan_at!)} ${fmtTime(reg.ttd_dekan_at!)}. Versi sah adalah berkas PDF ber-TTE yang dapat diunduh di aplikasi.</div>` : html`<div class="space"></div>`}
    <strong><u>${k.nama_dekan || d?.nama || "...................................."}</u></strong><br>NIP ${k.nip_dekan || d?.nomor_induk || "...................."}</div></div>`;
}

function panel(db: DB, reg: Registration) {
  return [
    { peran: "Promotor", ...nama(db, reg.promotor_id)! },
    { peran: "Ko-promotor", ...nama(db, reg.kopromotor_id)! },
    ...examinersOf(db, reg.id).map((e) => ({ peran: e.peran, nama: e.nama, nomor_induk: e.nomor_induk })),
  ];
}

function tempat(reg: Registration) {
  return reg.mode === "daring"
    ? html`Daring melalui Zoom Meeting${reg.zoom_link ? html`<br><small>${reg.zoom_link}${reg.zoom_meeting_id ? ` · ID ${reg.zoom_meeting_id}` : ""}${reg.zoom_passcode ? ` · passcode ${reg.zoom_passcode}` : ""}</small>` : ""}`
    : html`${reg.ruang ?? "...................."}, ${raw("FIP UNY")}`;
}

function jadwalRows(reg: Registration) {
  return html`<table class="meta" style="margin:8px 0 8px 30px;width:auto">
    <tr><td>Hari, tanggal</td><td>: ${reg.jadwal_mulai ? fmtDay(reg.jadwal_mulai) : "—"}</td></tr>
    <tr><td>Waktu</td><td>: ${reg.jadwal_mulai ? `${fmtTime(reg.jadwal_mulai)} – ${fmtTime(reg.jadwal_selesai!)}` : "—"}</td></tr>
    <tr><td>Tempat</td><td>: ${tempat(reg)}</td></tr></table>`;
}

function mhsRows(db: DB, reg: Registration) {
  const m = nama(db, reg.mahasiswa_id);
  return html`<table class="meta" style="margin:8px 0 8px 30px;width:auto">
    <tr><td>Nama</td><td>: ${m?.nama}</td></tr><tr><td>NIM</td><td>: ${m?.nomor_induk ?? "—"}</td></tr>
    <tr><td>Program studi</td><td>: ${reg.prodi}</td></tr><tr><td>Judul</td><td>: ${reg.judul}</td></tr></table>`;
}

export type DocId =
  | "lembar-persetujuan"
  | "permohonan-penguji"
  | "undangan"
  | "berita-acara"
  | "form-penilaian"
  | "daftar-hadir"
  | "zoom"
  | "sk";

export function renderDocument(db: DB, reg: Registration, id: DocId, k: Record<string, string>, opts: { penguji?: number } = {}): string | null {
  const m = nama(db, reg.mahasiswa_id);
  const p = panel(db, reg);
  const signed = !!reg.ttd_dekan_at;
  switch (id) {
    case "lembar-persetujuan": {
      const ap = (s: string) =>
        get<{ nama: string; nomor_induk: string | null; at: string }>(
          db,
          `SELECT u.nama, u.nomor_induk, a.at FROM approvals a JOIN users u ON u.id = a.user_id WHERE a.reg_id = ? AND a.tahap = 'lembar' AND a.sebagai = ? AND a.batal = 0`,
          reg.id,
          s,
        );
      const box = (s: string, label: string, fallbackId?: number) => {
        const a = ap(s);
        const n = a ?? (fallbackId ? nama(db, fallbackId) : undefined);
        return html`<div>${label},${a ? html`<div class="esign">Disetujui secara elektronik ${fmtDate(a.at)} ${fmtTime(a.at)}</div>` : html`<div class="space"></div>`}
          <strong><u>${n?.nama ?? "...................................."}</u></strong><br>NIP ${n?.nomor_induk ?? "...................."}</div>`;
      };
      const complete = ["Promotor", "Ko-promotor", "Koordinator Program Studi", "Dekan FIP UNY"].every((s) => ap(s));
      return shell(
        "Lembar Persetujuan Proposal Disertasi",
        html`${kopHtml(k)}<h1>LEMBAR PERSETUJUAN</h1><p class="c">PROPOSAL DISERTASI</p>
        <p>Proposal disertasi dengan identitas berikut:</p>${mhsRows(db, reg)}
        <p>telah disetujui untuk diujikan dalam Ujian Proposal Disertasi pada Fakultas Ilmu Pendidikan Universitas Negeri Yogyakarta.</p>
        <div class="sig2">${box("Promotor", "Promotor", reg.promotor_id)}${box("Ko-promotor", "Ko-promotor", reg.kopromotor_id)}</div>
        <div class="sig2">${box("Koordinator Program Studi", `Koordinator Program Studi ${reg.prodi}`)}${box("Dekan FIP UNY", "Dekan Fakultas Ilmu Pendidikan")}</div>`,
        !complete,
      );
    }
    case "permohonan-penguji":
      return shell(
        "Permohonan Penetapan Tim Penguji",
        html`${kopHtml(k)}<h1>PERMOHONAN PENETAPAN TIM PENGUJI</h1><p class="c">UJIAN PROPOSAL DISERTASI</p>
        <p>Yth. Koordinator Program Studi ${reg.prodi}<br>u.p. Dekan Fakultas Ilmu Pendidikan</p>
        <p>Berkas pendaftaran ujian proposal disertasi mahasiswa berikut telah dinyatakan lengkap:</p>${mhsRows(db, reg)}
        <p>Dengan ini kami mengajukan susunan tim penguji sebagai berikut untuk mendapatkan persetujuan:</p>
        <table class="b"><tr><th>No</th><th>Nama</th><th>Kedudukan</th></tr>${p.map((x, i) => html`<tr><td>${i + 1}</td><td>${x.nama}</td><td>${x.peran}</td></tr>`)}</table>
        <div class="sig"><div>${k.kota}, ${fmtDate(new Date().toISOString())}<br>Admin Ujian FIP UNY<div class="space"></div>....................................</div></div>`,
        false,
      );
    case "undangan":
      return shell(
        "Undangan Ujian Proposal Disertasi",
        html`${kopHtml(k)}<table class="meta" style="width:auto"><tr><td>Nomor</td><td>: ${reg.nomor_undangan ?? "...................."}</td></tr>
          <tr><td>Lampiran</td><td>: 1 berkas (naskah proposal, SK Ujian)</td></tr><tr><td>Hal</td><td>: <strong>Undangan Ujian Proposal Disertasi</strong></td></tr></table>
        <p>Yth.<br>${p.map((x, i) => html`${i + 1}. ${x.nama} (${x.peran})<br>`)}di tempat</p>
        <p>Dengan hormat, kami mengundang Bapak/Ibu untuk menguji Ujian Proposal Disertasi mahasiswa berikut:</p>${mhsRows(db, reg)}
        <p>yang akan dilaksanakan pada:</p>${jadwalRows(reg)}
        <p>Atas perhatian dan kehadiran Bapak/Ibu, kami sampaikan terima kasih.</p>${dekanSig(db, reg, k, true)}
        <p style="font-size:10pt">Tembusan: Bagian Keuangan Fakultas; Mahasiswa yang bersangkutan.</p>`,
        !signed,
      );
    case "sk":
      return shell(
        "SK Ujian Proposal Disertasi",
        html`${kopHtml(k)}<h1>KEPUTUSAN DEKAN FAKULTAS ILMU PENDIDIKAN</h1><p class="c">UNIVERSITAS NEGERI YOGYAKARTA<br>NOMOR ${reg.nomor_sk ?? "...................."}<br><br>
        TENTANG<br>TIM PENGUJI UJIAN PROPOSAL DISERTASI<br>a.n. ${m?.nama} (${m?.nomor_induk ?? ""})</p>
        <table><tr><td style="width:110px">Menimbang</td><td>:</td><td>bahwa untuk kelancaran pelaksanaan Ujian Proposal Disertasi mahasiswa Program Doktor pada Fakultas Ilmu Pendidikan,
          perlu menetapkan Keputusan Dekan tentang Tim Penguji Ujian Proposal Disertasi;</td></tr>
          <tr><td>Mengingat</td><td>:</td><td>peraturan akademik Universitas Negeri Yogyakarta yang berlaku dan Standar Operasional Prosedur Pendaftaran Ujian Proposal Disertasi FIP UNY;</td></tr></table>
        <p class="c"><strong>MEMUTUSKAN</strong></p>
        <table><tr><td style="width:110px">Menetapkan</td><td>:</td><td>KEPUTUSAN DEKAN TENTANG TIM PENGUJI UJIAN PROPOSAL DISERTASI.</td></tr>
          <tr><td>KESATU</td><td>:</td><td>Menetapkan tim penguji ujian proposal disertasi sebagaimana tercantum pada lampiran keputusan ini.</td></tr>
          <tr><td>KEDUA</td><td>:</td><td>Ujian dilaksanakan pada ${reg.jadwal_mulai ? `${fmtDay(reg.jadwal_mulai)} pukul ${fmtTime(reg.jadwal_mulai)}` : "—"}, ${raw(tempat(reg).toString())}.</td></tr>
          <tr><td>KETIGA</td><td>:</td><td>Segala biaya yang timbul akibat keputusan ini dibebankan pada anggaran yang berlaku dan dipertanggungjawabkan melalui Bagian Keuangan Fakultas.</td></tr>
          <tr><td>KEEMPAT</td><td>:</td><td>Keputusan ini berlaku sejak tanggal ditetapkan.</td></tr></table>
        ${dekanSig(db, reg, k, false)}
        <div class="pb"></div><p><strong>LAMPIRAN</strong> Keputusan Dekan FIP UNY Nomor ${reg.nomor_sk ?? "...................."}</p>${mhsRows(db, reg)}
        <table class="b"><tr><th>No</th><th>Nama</th><th>NIP</th><th>Kedudukan</th></tr>${p.map((x, i) => html`<tr><td>${i + 1}</td><td>${x.nama}</td><td>${x.nomor_induk ?? "—"}</td><td>${x.peran}</td></tr>`)}</table>`,
        !signed,
      );
    case "berita-acara": {
      const rekap = rekapNilai(db, reg);
      const ketua = p.find((x) => x.peran === "Ketua Penguji") ?? p[0]!;
      const sek = p.find((x) => x.peran === "Sekretaris");
      return shell(
        "Berita Acara Ujian Proposal Disertasi",
        html`${kopHtml(k)}<h1>BERITA ACARA</h1><p class="c">UJIAN PROPOSAL DISERTASI</p>
        <p>Pada hari ini ${reg.jadwal_mulai ? fmtDay(reg.jadwal_mulai) : "...................."} pukul ${reg.jadwal_mulai ? fmtTime(reg.jadwal_mulai) : "......"},
          bertempat di ${raw(tempat(reg).toString())}, telah dilaksanakan Ujian Proposal Disertasi berdasarkan SK Dekan Nomor ${reg.nomor_sk ?? "...................."} atas:</p>
        ${mhsRows(db, reg)}<p>dengan tim penguji:</p>
        <table class="b"><tr><th>No</th><th>Nama</th><th>Kedudukan</th><th>NUR</th><th>Huruf</th></tr>${rekap.rows.map((x, i) => html`<tr><td>${i + 1}</td><td>${p[i]?.nama}</td><td>${x.peran}</td><td style="width:70px">${x.nur?.toFixed(2) ?? ""}</td><td style="width:60px">${x.huruf ?? ""}</td></tr>`)}
          <tr><td colspan="3" style="text-align:right"><strong>Rata-rata</strong></td><td>${rekap.lengkap ? rekap.rata?.toFixed(2) : ""}</td><td>${rekap.lengkap ? rekap.huruf : ""}</td></tr></table>
        <p>Berdasarkan hasil ujian, proposal disertasi mahasiswa tersebut dinyatakan:<br>☐ A. LULUS &nbsp; ☐ B. LULUS DENGAN PERBAIKAN &nbsp; ☐ C. TIDAK LULUS</p>
        <p>Catatan perbaikan:<br>......................................................................................................................................<br>......................................................................................................................................</p>
        <div class="sig2"><div>Ketua Penguji,<div class="space"></div><strong><u>${ketua.nama}</u></strong></div><div>Sekretaris,<div class="space"></div><strong><u>${sek?.nama ?? "...................................."}</u></strong></div></div>`,
        false,
      );
    }
    case "form-penilaian": {
      // Mengikuti "Format Penilaian Ujian Disertasi" FIP UNY: hasil ujian, format penilaian, saran perbaikan.
      const scores = scoresOf(db, reg.id);
      const members = panelOf(db, reg)
        .map((x) => ({ ...x, ...nama(db, x.user_id)! }))
        .filter((x) => !opts.penguji || x.user_id === opts.penguji);
      const tgl = fmtDate(reg.jadwal_mulai ?? new Date().toISOString());
      const koma = (n: number) => n.toFixed(1).replace(".", ",");
      const ttd = (n: string) =>
        html`<div class="sig"><div>${k.kota}, ${tgl}<br><br>Penguji,<div class="space"></div><strong><u>${n}</u></strong></div></div>`;
      return shell(
        "Form Penilaian dan Masukan Ujian Proposal Disertasi",
        html`${members.map((x, idx) => {
          const sc = scores.find((s) => s.user_id === x.user_id);
          const n = parseNilai(sc);
          const filled = n.length === KOMPONEN_NILAI.length && n.every((v) => Number.isFinite(v));
          const sum = filled ? KOMPONEN_NILAI.reduce((a, kk, i) => a + kk.bobot * n[i]!, 0) : null;
          const nur = filled ? hitungNur(n) : null;
          const kep = sc?.keputusan;
          return html`<div class="${idx ? "pb" : ""}">${kopHtml(k)}
          <h1 style="text-decoration:none">HASIL UJIAN PROPOSAL DISERTASI</h1>
          <p>Pada hari ini, telah dilaksanakan Ujian Proposal Disertasi Program Doktor Fakultas Ilmu Pendidikan Universitas Negeri Yogyakarta:</p>
          <table class="meta" style="margin:8px 0 8px 30px;width:auto"><tr><td>Nama Mahasiswa</td><td>: ${m?.nama}</td></tr><tr><td>Nomor Registrasi</td><td>: ${m?.nomor_induk ?? "—"}</td></tr>
            <tr><td>Program Studi</td><td>: ${reg.prodi}</td></tr><tr><td>Judul</td><td>: ${reg.judul}</td></tr></table>
          <p>Hasil Penilaian Ujian Proposal Disertasi, mahasiswa tersebut di atas dinyatakan</p>
          <div style="margin-left:60px">${(Object.keys(KEPUTUSAN) as (keyof typeof KEPUTUSAN)[]).map((key) => html`<p style="margin:4px 0">${kep === key ? raw("<strong>☑") : "☐"} ${key}. ${KEPUTUSAN[key]}${kep === key ? raw("</strong>") : ""}</p>`)}</div>
          ${ttd(x.nama)}

          <div class="pb"></div>
          <h1 style="text-decoration:none;margin-bottom:0">FORMAT PENILAIAN UJIAN PROPOSAL DISERTASI</h1><p class="c" style="margin-top:0"><strong>UNTUK PROGRAM S-3</strong></p>
          <table class="meta" style="width:auto;margin-bottom:8px"><tr><td>Nama</td><td>: ${m?.nama}</td></tr><tr><td>No. Mahasiswa</td><td>: ${m?.nomor_induk ?? "—"}</td></tr><tr><td>Program Studi</td><td>: ${reg.prodi}</td></tr></table>
          <table class="b"><tr><th>No.</th><th>KOMPONEN</th><th>BOBOT<br>(B)</th><th>NILAI ANGKA<br>(0 – 100)<br>(N)</th><th>BOBOT X NILAI<br>(B X N)</th></tr>
            ${KOMPONEN_NILAI.map((kk, i) => html`<tr><td class="c">${kk.no}.</td><td>${kk.label}</td><td class="c">${koma(kk.bobot)}</td>
              <td class="c">${filled ? n[i] : ""}</td><td class="c">${filled ? koma(kk.bobot * n[i]!) : ""}</td></tr>`)}
            <tr><td></td><td><strong>Jumlah</strong></td><td class="c">${koma(TOTAL_BOBOT)}</td><td></td><td class="c"><strong>${sum === null ? "Σ (B X N)" : koma(sum)}</strong></td></tr></table>
          <p><strong>NILAI UJIAN RATA-RATA (NUR)</strong> = Σ (B X N) / ${koma(TOTAL_BOBOT)} = <strong>${nur === null ? "............" : `${nur.toFixed(2).replace(".", ",")} (${hurufDari(nur)})`}</strong></p>
          <div style="display:flex;gap:24px;align-items:flex-start">
            <table class="b" style="width:40%"><tr><th colspan="2">KONVERSI SKOR PENILAIAN<br>UJIAN DISERTASI</th></tr><tr><th>SKOR<br>100</th><th>NILAI<br>HURUF</th></tr>
              ${KONVERSI.map((kv) => html`<tr><td class="c">${kv.min} – ${kv.max}</td><td class="c">${kv.huruf}</td></tr>`)}</table>
            <table class="b" style="width:60%"><tr><th colspan="2">ALOKASI WAKTU<br>UJIAN PROPOSAL DISERTASI</th></tr><tr><th>KEGIATAN</th><th>WAKTU</th></tr>
              ${ALOKASI_WAKTU.map(([a, w]) => html`<tr><td>${a}</td><td class="c">${w}</td></tr>`)}</table>
          </div>
          ${ttd(x.nama)}

          <div class="pb"></div>
          <p>Setelah membaca dan mencerna isi Proposal Disertasi, dari:</p>
          <table class="meta" style="margin:8px 0 8px 0;width:auto"><tr><td>Nama Mahasiswa</td><td>: ${m?.nama}</td></tr><tr><td>No. Registrasi</td><td>: ${m?.nomor_induk ?? "—"}</td></tr>
            <tr><td>Program Studi</td><td>: ${reg.prodi}</td></tr><tr><td>Promotor 1</td><td>: ${p[0]?.nama}</td></tr><tr><td>Promotor 2</td><td>: ${p[1]?.nama}</td></tr></table>
          <p>Terdapat beberapa SARAN yang perlu disampaikan, yaitu:</p>
          <p><strong>SARAN PERBAIKAN</strong></p>
          ${sc?.saran
            ? html`<div style="white-space:pre-wrap;border-bottom:1px dotted #000;min-height:300px">${sc.saran}</div>`
            : html`${Array.from({ length: 18 }, () => html`<div style="border-bottom:1px dotted #000;height:26px"></div>`)}`}
          ${ttd(x.nama)}</div>`;
        })}`,
        false,
      );
    }
    case "daftar-hadir":
      return shell(
        "Daftar Hadir Ujian Proposal Disertasi",
        html`${kopHtml(k)}<h1>DAFTAR HADIR</h1><p class="c">UJIAN PROPOSAL DISERTASI</p>${mhsRows(db, reg)}${jadwalRows(reg)}
        <h3>A. Tim Penguji</h3><table class="b"><tr><th>No</th><th>Nama</th><th>Kedudukan</th><th style="width:160px">Tanda tangan</th></tr>
          ${p.map((x, i) => html`<tr><td>${i + 1}</td><td>${x.nama}</td><td>${x.peran}</td><td style="height:36px">${i + 1}.</td></tr>`)}</table>
        <h3>B. Mahasiswa</h3><table class="b"><tr><th>Nama</th><th>NIM</th><th style="width:160px">Tanda tangan</th></tr><tr><td>${m?.nama}</td><td>${m?.nomor_induk ?? ""}</td><td style="height:36px"></td></tr></table>
        <h3>C. Peserta/pengamat</h3><table class="b"><tr><th>No</th><th>Nama</th><th>NIM/Instansi</th><th style="width:160px">Tanda tangan</th></tr>
          ${Array.from({ length: 8 }, (_, i) => html`<tr><td>${i + 1}</td><td></td><td></td><td style="height:30px"></td></tr>`)}</table>`,
        false,
      );
    case "zoom":
      return shell(
        "Link Zoom Ujian Proposal Disertasi",
        html`${kopHtml(k)}<h1>INFORMASI RUANG DARING</h1><p class="c">UJIAN PROPOSAL DISERTASI</p>${mhsRows(db, reg)}${jadwalRows(reg)}
        ${reg.mode === "daring"
          ? html`<table class="b"><tr><td>Link Zoom</td><td>${reg.zoom_link ?? "—"}</td></tr><tr><td>Meeting ID</td><td>${reg.zoom_meeting_id ?? "—"}</td></tr><tr><td>Passcode</td><td>${reg.zoom_passcode ?? "—"}</td></tr></table>
            <p>Mohon bergabung 10 menit sebelum ujian dimulai dan menggunakan nama lengkap.</p>`
          : html`<p>Ujian dilaksanakan secara luring; link Zoom tidak diperlukan.</p>`}`,
        false,
      );
  }
  return null;
}
