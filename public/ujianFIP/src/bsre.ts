/**
 * Klien Tanda Tangan Elektronik (TTE) BSrE melalui server eSign kampus.
 *
 * - v1 (multipart): POST {url}/api/sign/pdf — field file, nik, passphrase, tampilan, linkQR,
 *   page, xAxis, yAxis, width, height, reason, location. Basic Auth. Berhasil = isi PDF bertanda tangan.
 * - v2 (JSON):      POST {url}/api/v2/sign/pdf — { nik, passphrase, signatureProperties: [...], file: [base64] }.
 *   Berhasil = { file: [base64] }.
 * - simulasi: tidak memanggil BSrE; dokumen hanya diberi tanda "SIMULASI" dan TIDAK sah.
 *
 * Nama field dapat berbeda antarversi server eSign; cocokkan dengan dokumentasi eSign UNY sebelum produksi.
 * Passphrase tidak pernah disimpan.
 */
import type { SigBox } from "./pdf.js";

export type TteMode = "simulasi" | "bsre";

export interface TteConfig {
  mode: TteMode;
  url: string;
  versi: "v1" | "v2";
  username: string;
  password: string;
  tampilan: "visible" | "invisible";
  /** Bagaimana kotak dikirim pada v1: "ujung" = width/height berisi koordinat kanan-atas; "ukuran" = lebar/tinggi. */
  koordinat: "ujung" | "ukuran";
  reason: string;
  location: string;
}

export interface SignInput {
  pdf: Buffer;
  nik: string;
  passphrase: string;
  sig: SigBox;
  linkQR: string;
}

export interface SignResult {
  pdf: Buffer;
  idDokumen: string | null;
}

export class TteError extends Error {}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

function errorMessage(body: string, status: number): string {
  try {
    const j = JSON.parse(body) as { error?: string; message?: string; status_code?: number };
    const msg = j.error ?? j.message;
    if (msg) return `BSrE menolak penandatanganan: ${msg}${j.status_code ? ` (kode ${j.status_code})` : ""}`;
  } catch {
    /* bukan JSON */
  }
  return `BSrE menolak penandatanganan (HTTP ${status}).`;
}

export async function signPdf(cfg: TteConfig, input: SignInput, fetchImpl: FetchLike = fetch): Promise<SignResult> {
  if (!/^\d{16}$/.test(input.nik)) throw new TteError("NIK penanda tangan harus 16 digit. Lengkapi di halaman Profil.");
  if (!input.passphrase) throw new TteError("Passphrase TTE wajib diisi.");
  if (cfg.mode === "simulasi") return { pdf: input.pdf, idDokumen: null };
  if (!/^https?:\/\//.test(cfg.url)) throw new TteError("Alamat server eSign BSrE belum diatur (Pengaturan → TTE BSrE).");

  const base = cfg.url.replace(/\/+$/, "");
  const auth: Record<string, string> = cfg.username ? { Authorization: `Basic ${Buffer.from(`${cfg.username}:${cfg.password}`).toString("base64")}` } : {};
  const { sig } = input;
  let res: Response;
  try {
    if (cfg.versi === "v1") {
      const fd = new FormData();
      fd.set("file", new Blob([new Uint8Array(input.pdf)], { type: "application/pdf" }), "dokumen.pdf");
      fd.set("nik", input.nik);
      fd.set("passphrase", input.passphrase);
      fd.set("tampilan", cfg.tampilan);
      if (cfg.tampilan === "visible") {
        fd.set("image", "false");
        fd.set("linkQR", input.linkQR);
        fd.set("page", String(sig.page));
        fd.set("xAxis", String(Math.round(sig.x)));
        fd.set("yAxis", String(Math.round(sig.y)));
        fd.set("width", String(Math.round(cfg.koordinat === "ujung" ? sig.x + sig.w : sig.w)));
        fd.set("height", String(Math.round(cfg.koordinat === "ujung" ? sig.y + sig.h : sig.h)));
      }
      fd.set("reason", cfg.reason);
      fd.set("location", cfg.location);
      res = await fetchImpl(`${base}/api/sign/pdf`, { method: "POST", headers: auth, body: fd });
    } else {
      const body = {
        nik: input.nik,
        passphrase: input.passphrase,
        signatureProperties: [
          cfg.tampilan === "visible"
            ? { tampilan: "VISIBLE", page: sig.page, originX: sig.x, originY: sig.y, width: sig.w, height: sig.h, location: cfg.location, reason: cfg.reason }
            : { tampilan: "INVISIBLE", location: cfg.location, reason: cfg.reason },
        ],
        file: [input.pdf.toString("base64")],
      };
      res = await fetchImpl(`${base}/api/v2/sign/pdf`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }
  } catch (e) {
    throw new TteError(`Server eSign BSrE tidak dapat dihubungi: ${(e as Error).message}`);
  }

  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) throw new TteError(errorMessage(await res.text(), res.status));
  if (cfg.versi === "v1") {
    if (!type.includes("pdf")) throw new TteError(errorMessage(await res.text(), res.status));
    const pdf = Buffer.from(await res.arrayBuffer());
    return { pdf, idDokumen: res.headers.get("id_dokumen") };
  }
  const j = (await res.json()) as { file?: string[]; id?: string[] | string; error?: string };
  if (!j.file?.[0]) throw new TteError(errorMessage(JSON.stringify(j), res.status));
  return { pdf: Buffer.from(j.file[0], "base64"), idDokumen: Array.isArray(j.id) ? (j.id[0] ?? null) : (j.id ?? null) };
}
