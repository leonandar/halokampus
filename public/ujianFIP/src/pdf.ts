import PDFDocument from "pdfkit";
import type { DB, Registration } from "./db.js";
import { get } from "./db.js";
import { examinersOf, fmtDate, fmtDay, fmtTime } from "./service.js";

/** Kotak tanda tangan visual dalam koordinat PDF (titik, origin kiri-bawah). */
export interface SigBox {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfResult {
  pdf: Buffer;
  sig: SigBox;
}

export interface PdfOptions {
  kop: Record<string, string>;
  /** Teks di dalam kotak tanda tangan (mode simulasi); kosong bila BSrE yang menggambar QR/visual. */
  stampText?: string;
  /** Catatan kaki BSrE. */
  footer?: string;
  tanggal: Date;
}

const A4_H = 841.89;
const LEFT = 64;
const WIDTH = 595.28 - 2 * LEFT;

function person(db: DB, id: number) {
  return get<{ nama: string; nomor_induk: string | null }>(db, "SELECT nama, nomor_induk FROM users WHERE id = ?", id)!;
}

function panel(db: DB, reg: Registration) {
  return [
    { peran: "Promotor", ...person(db, reg.promotor_id) },
    { peran: "Ko-promotor", ...person(db, reg.kopromotor_id) },
    ...examinersOf(db, reg.id).map((e) => ({ peran: e.peran, nama: e.nama, nomor_induk: e.nomor_induk })),
  ];
}

function tempatText(reg: Registration) {
  if (reg.mode === "daring")
    return `Daring melalui Zoom Meeting${reg.zoom_link ? ` (${reg.zoom_link}${reg.zoom_meeting_id ? `, ID ${reg.zoom_meeting_id}` : ""}${reg.zoom_passcode ? `, passcode ${reg.zoom_passcode}` : ""})` : ""}`;
  return `${reg.ruang ?? "-"}, Fakultas Ilmu Pendidikan UNY`;
}

function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  return new Promise((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
}

function newDoc(title: string) {
  return new PDFDocument({ size: "A4", bufferPages: true, margins: { top: 48, bottom: 56, left: LEFT, right: LEFT }, info: { Title: title, Producer: "Layanan Ujian FIP UNY" } });
}

function kop(doc: PDFKit.PDFDocument, k: Record<string, string>) {
  const top = doc.y;
  doc.circle(LEFT + 30, top + 30, 28).lineWidth(1.5).stroke();
  doc.font("Times-Bold").fontSize(10).text("UNY", LEFT + 13, top + 25, { width: 34, align: "center" });
  const tx = LEFT + 66;
  const tw = WIDTH - 66;
  doc.font("Times-Roman").fontSize(11).text(k.instansi1 ?? "", tx, top, { width: tw, align: "center" });
  doc.font("Times-Bold").fontSize(13).text(k.instansi2 ?? "", tx, doc.y, { width: tw, align: "center" });
  doc.font("Times-Bold").fontSize(12).text(k.fakultas ?? "", tx, doc.y, { width: tw, align: "center" });
  doc.font("Times-Roman").fontSize(9).text(k.alamat ?? "", tx, doc.y, { width: tw, align: "center" });
  const y = Math.max(doc.y, top + 62) + 6;
  doc.moveTo(LEFT, y).lineTo(LEFT + WIDTH, y).lineWidth(2).stroke();
  doc.moveTo(LEFT, y + 3).lineTo(LEFT + WIDTH, y + 3).lineWidth(0.6).stroke();
  doc.x = LEFT;
  doc.y = y + 14;
  doc.font("Times-Roman").fontSize(12);
}

function rows(doc: PDFKit.PDFDocument, items: [string, string][], indent = 24, labelW = 100) {
  for (const [l, v] of items) {
    const y = doc.y;
    doc.text(l, LEFT + indent, y, { width: labelW });
    doc.text(":", LEFT + indent + labelW, y, { width: 10 });
    doc.text(v, LEFT + indent + labelW + 10, y, { width: WIDTH - indent - labelW - 10 });
    doc.y = Math.max(doc.y, y) + 2;
  }
  doc.x = LEFT;
  doc.moveDown(0.4);
}

function para(doc: PDFKit.PDFDocument, t: string) {
  doc.text(t, LEFT, doc.y, { width: WIDTH, align: "justify" });
  doc.moveDown(0.5);
}

/** Blok tanda tangan Dekan di kanan; mengembalikan kotak tanda tangan. */
function signature(doc: PDFKit.PDFDocument, db: DB, o: PdfOptions, dekanId: number | null): SigBox {
  const need = 190;
  if (doc.y + need > A4_H - 56) doc.addPage();
  const x = LEFT + WIDTH - 230;
  doc.text(`${o.kop.kota ?? "Yogyakarta"}, ${fmtDate(o.tanggal.toISOString())}`, x, doc.y, { width: 230 });
  doc.text("Dekan,", x, doc.y, { width: 230 });
  const boxTop = doc.y + 4;
  const box = { w: 170, h: 70 };
  if (o.stampText) {
    doc.save().rect(x, boxTop, box.w, box.h).lineWidth(0.8).dash(3, { space: 2 }).strokeColor("#1d4ed8").stroke().restore();
    doc.fillColor("#1d4ed8").fontSize(8).text(o.stampText, x + 6, boxTop + 8, { width: box.w - 12, align: "center" }).fillColor("black").fontSize(12);
  }
  doc.y = boxTop + box.h + 6;
  const d = dekanId ? person(db, dekanId) : undefined;
  const nama = o.kop.nama_dekan || d?.nama || "....................................";
  const nip = o.kop.nip_dekan || d?.nomor_induk || "....................";
  doc.font("Times-Bold").text(nama, x, doc.y, { width: 230, underline: true });
  doc.font("Times-Roman").text(`NIP ${nip}`, x, doc.y, { width: 230 });
  doc.x = LEFT;
  const page = doc.bufferedPageRange();
  return { page: page.start + page.count, x, y: A4_H - (boxTop + box.h), w: box.w, h: box.h };
}

function footer(doc: PDFKit.PDFDocument, text?: string) {
  if (!text) return;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font("Times-Italic").fontSize(8).fillColor("#444").text(text, LEFT, A4_H - 40, { width: WIDTH, align: "center" });
    doc.page.margins.bottom = bottom;
    doc.fillColor("black");
  }
}

export async function undanganPdf(db: DB, reg: Registration, dekanId: number, o: PdfOptions): Promise<PdfResult> {
  const doc = newDoc("Undangan Ujian Proposal Disertasi");
  const done = collect(doc);
  const m = person(db, reg.mahasiswa_id);
  const p = panel(db, reg);
  kop(doc, o.kop);
  rows(doc, [["Nomor", reg.nomor_undangan ?? "-"], ["Lampiran", "1 berkas"], ["Hal", "Undangan Ujian Proposal Disertasi"]], 0, 70);
  doc.text("Yth.");
  p.forEach((x, i) => doc.text(`${i + 1}. ${x.nama} (${x.peran})`, LEFT + 10));
  doc.text("di tempat", LEFT);
  doc.moveDown(0.6);
  para(doc, "Dengan hormat, kami mengundang Bapak/Ibu untuk menguji Ujian Proposal Disertasi mahasiswa berikut:");
  rows(doc, [["Nama", m.nama], ["NIM", m.nomor_induk ?? "-"], ["Program studi", reg.prodi], ["Judul", reg.judul]]);
  para(doc, "yang akan dilaksanakan pada:");
  rows(doc, [
    ["Hari, tanggal", reg.jadwal_mulai ? fmtDay(reg.jadwal_mulai) : "-"],
    ["Waktu", reg.jadwal_mulai ? `${fmtTime(reg.jadwal_mulai)} – ${fmtTime(reg.jadwal_selesai!)}` : "-"],
    ["Tempat", tempatText(reg)],
  ]);
  para(doc, "Atas perhatian dan kehadiran Bapak/Ibu, kami sampaikan terima kasih.");
  const sig = signature(doc, db, o, dekanId);
  doc.moveDown(1);
  doc.fontSize(10).text("Tembusan: 1. Bagian Keuangan Fakultas; 2. Mahasiswa yang bersangkutan.", LEFT, doc.y, { width: WIDTH });
  footer(doc, o.footer);
  doc.end();
  return { pdf: await done, sig };
}

export async function skPdf(db: DB, reg: Registration, dekanId: number, o: PdfOptions): Promise<PdfResult> {
  const doc = newDoc("SK Ujian Proposal Disertasi");
  const done = collect(doc);
  const m = person(db, reg.mahasiswa_id);
  const p = panel(db, reg);
  kop(doc, o.kop);
  const center = (t: string, bold = false) => doc.font(bold ? "Times-Bold" : "Times-Roman").text(t, LEFT, doc.y, { width: WIDTH, align: "center" });
  center("KEPUTUSAN DEKAN FAKULTAS ILMU PENDIDIKAN", true);
  center("UNIVERSITAS NEGERI YOGYAKARTA", true);
  center(`NOMOR ${reg.nomor_sk ?? "-"}`);
  doc.moveDown(0.5);
  center("TENTANG", true);
  center("TIM PENGUJI UJIAN PROPOSAL DISERTASI", true);
  center(`a.n. ${m.nama} (${m.nomor_induk ?? "-"})`);
  doc.moveDown(0.8);
  doc.font("Times-Roman");
  const clause = (l: string, t: string) => {
    const y = doc.y;
    doc.text(l, LEFT, y, { width: 80 });
    doc.text(":", LEFT + 80, y, { width: 10 });
    doc.text(t, LEFT + 92, y, { width: WIDTH - 92, align: "justify" });
    doc.y = Math.max(doc.y, y) + 4;
  };
  clause("Menimbang", "bahwa untuk kelancaran pelaksanaan Ujian Proposal Disertasi mahasiswa Program Doktor pada Fakultas Ilmu Pendidikan, perlu menetapkan Keputusan Dekan tentang Tim Penguji Ujian Proposal Disertasi;");
  clause("Mengingat", "peraturan akademik Universitas Negeri Yogyakarta yang berlaku dan Standar Operasional Prosedur Pendaftaran Ujian Proposal Disertasi FIP UNY;");
  doc.moveDown(0.4);
  center("MEMUTUSKAN", true);
  doc.font("Times-Roman").moveDown(0.4);
  clause("Menetapkan", "KEPUTUSAN DEKAN TENTANG TIM PENGUJI UJIAN PROPOSAL DISERTASI.");
  clause("KESATU", "Menetapkan tim penguji ujian proposal disertasi sebagaimana tercantum pada lampiran keputusan ini.");
  clause("KEDUA", `Ujian dilaksanakan pada ${reg.jadwal_mulai ? `${fmtDay(reg.jadwal_mulai)} pukul ${fmtTime(reg.jadwal_mulai)}` : "-"}, ${tempatText(reg)}.`);
  clause("KETIGA", "Segala biaya yang timbul akibat keputusan ini dibebankan pada anggaran yang berlaku dan dipertanggungjawabkan melalui Bagian Keuangan Fakultas.");
  clause("KEEMPAT", "Keputusan ini berlaku sejak tanggal ditetapkan.");
  doc.moveDown(0.6);
  const sig = signature(doc, db, o, dekanId);

  doc.addPage();
  doc.font("Times-Bold").text(`LAMPIRAN KEPUTUSAN DEKAN FIP UNY NOMOR ${reg.nomor_sk ?? "-"}`, LEFT, doc.y, { width: WIDTH });
  doc.font("Times-Roman").moveDown(0.5);
  rows(doc, [["Nama", m.nama], ["NIM", m.nomor_induk ?? "-"], ["Program studi", reg.prodi], ["Judul", reg.judul]], 0);
  const cols = [30, 200, 130, 107];
  const head = ["No", "Nama", "NIP", "Kedudukan"];
  const drawRow = (vals: string[], bold: boolean) => {
    const y = doc.y;
    doc.font(bold ? "Times-Bold" : "Times-Roman").fontSize(11);
    const hs = vals.map((v, i) => doc.heightOfString(v, { width: cols[i]! - 8 }));
    const h = Math.max(...hs) + 8;
    let x = LEFT;
    vals.forEach((v, i) => {
      doc.rect(x, y, cols[i]!, h).lineWidth(0.6).stroke();
      doc.text(v, x + 4, y + 4, { width: cols[i]! - 8 });
      x += cols[i]!;
    });
    doc.x = LEFT;
    doc.y = y + h;
  };
  drawRow(head, true);
  p.forEach((x, i) => drawRow([String(i + 1), x.nama, x.nomor_induk ?? "-", x.peran], false));
  footer(doc, o.footer);
  doc.end();
  return { pdf: await done, sig };
}
