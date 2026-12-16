import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { readFileSync, existsSync } from "node:fs";
import { join, normalize } from "node:path";
import { checkCsrf, csrfToken, login, logout, userFromSession } from "./auth.js";
import { get, getSetting, run, setSetting, type DB, type User } from "./db.js";
import {
  WorkflowError,
  addSlot,
  canView,
  chooseSchedule,
  confirmReceipt,
  createRegistration,
  doAction,
  getReg,
  relationsOf,
  removeFile,
  removeSlot,
  saveChecklist,
  setAvailability,
  setExaminers,
  setNomorSurat,
  updateRegistration,
  uploadFile,
  wibLocalToIso,
  type Checklist,
  type FileRow,
  type RegInput,
  canScore,
  updateProfile,
  saveScore,
  signedDocs,
  storeSignedAndApprove,
} from "./service.js";
import { conf, defaultDeps, enqueue, type NotifierDeps } from "./notifier.js";
import { signPdf, TteError, type TteConfig } from "./bsre.js";
import { skPdf, undanganPdf } from "./pdf.js";
import { CSS, type PageCtx } from "./views/html.js";
import {
  detailPage,
  dashboardPage,
  errorPage,
  listPage,
  loginPage,
  notifPage,
  profilPage,
  logPage,
  verifikasiPage,
  regForm,
  settingsPage,
  sopPage,
} from "./views/pages.js";
import { DEFAULT_KOP, renderDocument, type DocId } from "./views/documents.js";
import { DEMO_PASSWORD, DEMO_USERS, createUser } from "./seed.js";
import { DOC_TYPES, KOMPONEN_NILAI, ROLE_LABEL, STEPS, type ActionId, type Role } from "./workflow.js";

export interface AppOptions {
  db: DB;
  uploadDir: string;
  secret: string;
  demo: boolean;
  secureCookie: boolean;
  appName?: string;
  /** Dependensi jaringan (dapat diganti saat uji). */
  deps?: NotifierDeps;
}

type Form = Map<string, string>;
interface Req {
  method: string;
  path: string;
  query: URLSearchParams;
  cookies: Record<string, string>;
  user: User | null;
  session: string;
  raw: IncomingMessage;
}

const COOKIE = "up_sesi";
const ANON = "up_anon";
const FLASH = "up_flash";

function parseCookies(h: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (h ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function createApp(o: AppOptions) {
  const appName = o.appName ?? "Layanan Ujian Proposal Disertasi";
  const deps = o.deps ?? defaultDeps;
  const cookieAttr = `; Path=/; HttpOnly; SameSite=Lax${o.secureCookie ? "; Secure" : ""}`;

  function tteConfig(): TteConfig {
    const g = (k: string, d = "") => getSetting(o.db, `tte.${k}`, d);
    return {
      mode: g("mode", "bsre") === "simulasi" ? "simulasi" : "bsre",
      url: conf(o.db, "tte.url", "", "BSRE_URL"),
      versi: g("versi", "v1") === "v2" ? "v2" : "v1",
      username: conf(o.db, "tte.username", "", "BSRE_USERNAME"),
      password: conf(o.db, "tte.password", "", "BSRE_PASSWORD"),
      tampilan: g("tampilan", "visible") === "invisible" ? "invisible" : "visible",
      koordinat: g("koordinat", "ujung") === "ukuran" ? "ukuran" : "ujung",
      reason: g("reason", "Pengesahan dokumen ujian proposal disertasi"),
      location: g("location", "Yogyakarta"),
    };
  }

  function kop(): Record<string, string> {
    return Object.fromEntries(Object.entries(DEFAULT_KOP).map(([k, v]) => [k, getSetting(o.db, `kop.${k}`, v)]));
  }

  function ctxOf(req: Req, res: ServerResponse): PageCtx {
    let flash: PageCtx["flash"] = null;
    if (req.cookies[FLASH]) {
      const [kind, ...rest] = req.cookies[FLASH].split("|");
      flash = { kind: kind === "err" ? "err" : "ok", msg: rest.join("|") };
      res.appendHeader("Set-Cookie", `${FLASH}=; Max-Age=0${cookieAttr}`);
    }
    const unread = req.user
      ? get<{ c: number }>(o.db, "SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND dibaca = 0", req.user.id)!.c
      : 0;
    return { user: req.user, csrf: csrfToken(o.secret, req.session), unread, flash, appName, tteMode: getSetting(o.db, "tte.mode", "bsre") };
  }

  function send(res: ServerResponse, status: number, body: string | Buffer, type = "text/html; charset=utf-8") {
    res.statusCode = status;
    res.setHeader("Content-Type", type);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'");
    res.end(body);
  }
  function redirect(res: ServerResponse, to: string, flash?: { kind: "ok" | "err"; msg: string }) {
    if (flash) res.appendHeader("Set-Cookie", `${FLASH}=${encodeURIComponent(`${flash.kind}|${flash.msg}`)}${cookieAttr}`);
    res.statusCode = 303;
    res.setHeader("Location", to);
    res.end();
  }

  async function readForm(req: IncomingMessage): Promise<{ form: Form; files: Map<string, File> }> {
    const type = req.headers["content-type"] ?? "";
    const form: Form = new Map();
    const files = new Map<string, File>();
    if (!type.startsWith("application/x-www-form-urlencoded") && !type.startsWith("multipart/form-data")) return { form, files };
    const limit = 25 * 1024 * 1024;
    if (Number(req.headers["content-length"] ?? 0) > limit) throw new WorkflowError("Ukuran unggahan terlalu besar.");
    const web = new Request("http://x/", {
      method: "POST",
      headers: { "content-type": type },
      body: Readable.toWeb(req) as ReadableStream,
      duplex: "half",
    } as RequestInit);
    const fd = await web.formData();
    for (const [k, v] of fd.entries()) {
      if (typeof v === "string") form.set(k, v);
      else files.set(k, v);
    }
    return { form, files };
  }

  async function buildPdf(reg: import("./db.js").Registration, jenis: "undangan" | "sk", dekanId: number, stampText?: string) {
    const fresh = getReg(o.db, reg.id)!;
    const footer = tteConfig().mode === "bsre"
      ? "Dokumen ini telah ditandatangani secara elektronik menggunakan sertifikat elektronik yang diterbitkan oleh Balai Besar Sertifikasi Elektronik (BSrE), BSSN."
      : undefined;
    const opt = { kop: kop(), stampText, footer, tanggal: new Date() };
    return jenis === "sk" ? skPdf(o.db, fresh, dekanId, opt) : undanganPdf(o.db, fresh, dekanId, opt);
  }

  const num = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : 0);

  function regInput(f: Form): RegInput {
    return {
      judul: f.get("judul") ?? "",
      prodi: f.get("prodi") ?? "",
      angkatan: f.get("angkatan"),
      telepon: f.get("telepon"),
      abstrak: f.get("abstrak"),
      promotor_id: num(f.get("promotor_id")),
      kopromotor_id: num(f.get("kopromotor_id")),
    };
  }

  async function handle(raw: IncomingMessage, res: ServerResponse) {
    const url = new URL(raw.url ?? "/", "http://localhost");
    const cookies = parseCookies(raw.headers.cookie);
    const user = userFromSession(o.db, cookies[COOKIE]);
    let session = cookies[COOKIE] && user ? cookies[COOKIE] : cookies[ANON];
    if (!session) {
      session = crypto.randomUUID();
      res.appendHeader("Set-Cookie", `${ANON}=${session}${cookieAttr}`);
    }
    const req: Req = { method: raw.method ?? "GET", path: url.pathname.replace(/\/+$/, "") || "/", query: url.searchParams, cookies, user, session, raw };
    const p = req.path;
    let m: RegExpMatchArray | null;

    if (p === "/static/app.css") return send(res, 200, CSS, "text/css; charset=utf-8");
    if (p === "/healthz") return send(res, 200, "ok", "text/plain");

    // POST: CSRF + form
    let form: Form = new Map();
    let files = new Map<string, File>();
    if (req.method === "POST") {
      ({ form, files } = await readForm(raw));
      if (!checkCsrf(o.secret, session, form.get("_csrf"))) return send(res, 403, errorPage(ctxOf(req, res), 403, "Sesi formulir kedaluwarsa. Muat ulang halaman lalu coba lagi."));
    }

    /* ----- publik ----- */
    if (p === "/masuk") {
      if (req.method === "GET") {
        if (user) return redirect(res, "/");
        return send(res, 200, loginPage(ctxOf(req, res), DEMO_USERS.map((d) => ({ email: d.email, nama: d.nama, role: ROLE_LABEL[d.role] })), o.demo));
      }
      const email = form.get("email") ?? "";
      const pw = form.get("demo") && o.demo ? DEMO_PASSWORD : (form.get("password") ?? "");
      const token = login(o.db, email, pw);
      if (!token) return send(res, 401, loginPage(ctxOf(req, res), [], o.demo, "Email atau kata sandi salah."));
      res.appendHeader("Set-Cookie", `${COOKIE}=${token}${cookieAttr}; Max-Age=${12 * 3600}`);
      return redirect(res, "/");
    }
    if (p === "/sop" && req.method === "GET") return send(res, 200, sopPage(ctxOf(req, res), o.db));
    if ((m = p.match(/^\/verifikasi\/([a-f0-9]{64})$/)) && req.method === "GET") return send(res, 200, verifikasiPage(ctxOf(req, res), o.db, m[1]!));

    if (!user) return redirect(res, "/masuk");
    const ctx = () => ctxOf(req, res);

    if (p === "/keluar" && req.method === "POST") {
      logout(o.db, session);
      res.appendHeader("Set-Cookie", `${COOKIE}=; Max-Age=0${cookieAttr}`);
      return redirect(res, "/masuk");
    }
    if (p === "/" && req.method === "GET") return send(res, 200, dashboardPage(ctx(), o.db));
    if (p === "/pendaftaran" && req.method === "GET") return send(res, 200, listPage(ctx(), o.db, req.query.get("status") || null));
    if (p === "/notifikasi" && req.method === "GET") return send(res, 200, notifPage(ctx(), o.db));
    if (p === "/notifikasi/baca" && req.method === "POST") {
      run(o.db, "UPDATE notifications SET dibaca = 1 WHERE user_id = ?", user.id);
      return redirect(res, "/notifikasi");
    }

    if (p === "/profil") {
      if (req.method === "GET") return send(res, 200, profilPage(ctx()));
      try {
        updateProfile(o.db, user, { telepon: form.get("telepon"), nik: form.get("nik") });
        return redirect(res, "/profil", { kind: "ok", msg: "Profil disimpan." });
      } catch (e) {
        if (e instanceof WorkflowError) return redirect(res, "/profil", { kind: "err", msg: e.message });
        throw e;
      }
    }

    if (p === "/pendaftaran/baru") {
      if (user.role !== "mahasiswa") return send(res, 403, errorPage(ctx(), 403, "Hanya mahasiswa yang dapat mendaftar."));
      if (req.method === "GET") return send(res, 200, regForm(ctx(), o.db, null));
      try {
        const id = createRegistration(o.db, user, regInput(form));
        return redirect(res, `/pendaftaran/${id}`, { kind: "ok", msg: "Draf pendaftaran dibuat. Unggah naskah proposal, lalu ajukan pengesahan." });
      } catch (e) {
        if (e instanceof WorkflowError) return send(res, 422, regForm(ctx(), o.db, null, e.message));
        throw e;
      }
    }

    /* ----- berkas ----- */
    if ((m = p.match(/^\/berkas\/(\d+)$/)) && req.method === "GET") {
      const f = get<FileRow>(o.db, "SELECT * FROM files WHERE id = ?", Number(m[1]));
      const reg = f && getReg(o.db, f.reg_id);
      if (!f || !reg || !canView(o.db, user, reg) || relationsOf(o.db, user, reg).has("keuangan"))
        return send(res, 404, errorPage(ctx(), 404, "Berkas tidak ditemukan."));
      const full = normalize(join(o.uploadDir, f.path));
      if (!full.startsWith(normalize(o.uploadDir)) || !existsSync(full)) return send(res, 404, errorPage(ctx(), 404, "Berkas tidak ditemukan."));
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(f.nama_asli)}`);
      return send(res, 200, readFileSync(full), "application/octet-stream");
    }

    /* ----- pendaftaran ----- */
    if ((m = p.match(/^\/pendaftaran\/(\d+)(?:\/(.*))?$/))) {
      const reg = getReg(o.db, Number(m[1]));
      if (!reg || !canView(o.db, user, reg)) return send(res, 404, errorPage(ctx(), 404, "Pendaftaran tidak ditemukan atau Anda tidak berhak mengaksesnya."));
      const sub = m[2] ?? "";
      const back = `/pendaftaran/${reg.id}`;
      const ok = (msg: string) => redirect(res, back, { kind: "ok", msg });

      if (sub === "" && req.method === "GET") return send(res, 200, detailPage(ctx(), o.db, reg));

      let dm: RegExpMatchArray | null;
      if ((dm = sub.match(/^dokumen\/([a-z-]+)$/)) && req.method === "GET") {
        const id = dm[1] as DocId;
        const rel = relationsOf(o.db, user, reg);
        const stage = STEPS.findIndex((s) => s.aktif.includes(reg.status));
        const atOutput = reg.status === "SELESAI" || stage >= STEPS.findIndex((s) => s.code === "6a");
        const distributed = reg.status === "TERDISTRIBUSI" || reg.status === "SELESAI";
        const allowed =
          id === "lembar-persetujuan" ||
          (id === "permohonan-penguji" && (rel.has("admin") || rel.has("koorprodi") || rel.has("dekan"))) ||
          (atOutput && (rel.has("admin") || rel.has("dekan") || distributed));
        if (!allowed) return send(res, 403, errorPage(ctx(), 403, "Dokumen belum tersedia untuk Anda pada tahap ini."));
        const pg = Number(req.query.get("penguji") ?? 0) || undefined;
        const out = renderDocument(o.db, reg, id, kop(), { penguji: pg });
        return out ? send(res, 200, out) : send(res, 404, errorPage(ctx(), 404, "Dokumen tidak dikenal."));
      }

      if ((dm = sub.match(/^tte\/(undangan|sk)$/)) && req.method === "GET") {
        const rel = relationsOf(o.db, user, reg);
        const distributed = reg.status === "TERDISTRIBUSI" || reg.status === "SELESAI";
        if (!(rel.has("admin") || rel.has("dekan") || distributed)) return send(res, 403, errorPage(ctx(), 403, "Dokumen belum tersedia untuk Anda."));
        const d = signedDocs(o.db, reg.id).find((x) => x.jenis === dm![1]);
        const full = d && normalize(join(o.uploadDir, d.path));
        if (!d || !full || !full.startsWith(normalize(o.uploadDir)) || !existsSync(full)) return send(res, 404, errorPage(ctx(), 404, "Dokumen ber-TTE belum ada."));
        res.setHeader("Content-Disposition", `attachment; filename="${dm[1] === "sk" ? "SK-Ujian" : "Undangan"}-${reg.kode}${d.mode === "bsre" ? "" : "-SIMULASI"}.pdf"`);
        return send(res, 200, readFileSync(full), "application/pdf");
      }
      if ((dm = sub.match(/^pdf\/(undangan|sk)$/)) && req.method === "GET") {
        const rel = relationsOf(o.db, user, reg);
        if (!(rel.has("admin") || rel.has("dekan")) || !["JADWAL_DISEPAKATI", "MENUNGGU_TTD_DEKAN"].includes(reg.status))
          return send(res, 403, errorPage(ctx(), 403, "Draft PDF hanya untuk Admin Ujian dan Dekan sebelum penandatanganan."));
        const r = await buildPdf(reg, dm[1] as "undangan" | "sk", user.id, "DRAFT — belum ditandatangani");
        res.setHeader("Content-Disposition", `inline; filename="draft-${dm[1]}-${reg.kode}.pdf"`);
        return send(res, 200, r.pdf, "application/pdf");
      }

      if (req.method !== "POST" && sub !== "ubah") return send(res, 404, errorPage(ctx(), 404, "Halaman tidak ditemukan."));

      try {
        if (sub === "ubah") {
          if (req.method === "GET") return send(res, 200, regForm(ctx(), o.db, reg));
          updateRegistration(o.db, user, reg, regInput(form));
          return ok("Data pendaftaran disimpan.");
        }
        if (sub === "aksi") {
          const to = doAction(o.db, user, reg.id, (form.get("aksi") ?? "") as ActionId, form.get("catatan"));
          return ok(`Berhasil. Status sekarang: ${to.replace(/_/g, " ").toLowerCase()}.`);
        }
        if (sub === "unggah") {
          const f = files.get("berkas");
          if (!f || !f.size) throw new WorkflowError("Pilih berkas yang akan diunggah.");
          uploadFile(o.db, o.uploadDir, user, reg, form.get("jenis") ?? "", { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) });
          return ok("Berkas diunggah.");
        }
        if ((dm = sub.match(/^berkas\/(\d+)\/hapus$/))) {
          removeFile(o.db, user, reg, Number(dm[1]));
          return ok("Berkas dihapus.");
        }
        if (sub === "periksa") {
          const cl: Checklist = {};
          for (const id of [...DOC_TYPES.filter((d) => d.wajib).map((d) => d.id), "lembar", "data"])
            cl[id] = { ok: form.get(`ok_${id}`) === "on", catatan: (form.get(`catatan_${id}`) ?? "").slice(0, 500) };
          saveChecklist(o.db, user, reg, cl);
          return ok("Daftar periksa disimpan.");
        }
        if (sub === "penguji") {
          const n = Math.min(num(form.get("n")), 10);
          const list: { user_id: number; peran: string }[] = [];
          for (let i = 0; i < n; i++) {
            const id = num(form.get(`penguji_${i}`));
            if (id) list.push({ user_id: id, peran: form.get(`peran_${i}`) ?? "Penguji" });
          }
          setExaminers(o.db, user, reg, list);
          return ok("Susunan tim penguji disimpan.");
        }
        if (sub === "slot") {
          addSlot(o.db, user, reg, wibLocalToIso(form.get("mulai") ?? ""), wibLocalToIso(form.get("selesai") ?? ""));
          return ok("Slot jadwal ditambahkan; Tim Promotor dan Tim Penguji diberi tahu.");
        }
        if ((dm = sub.match(/^slot\/(\d+)\/hapus$/))) {
          removeSlot(o.db, user, reg, Number(dm[1]));
          return ok("Slot dihapus.");
        }
        if (sub === "ketersediaan") {
          setAvailability(o.db, user, reg, num(form.get("slot_id")), form.get("bisa") === "1");
          return ok("Ketersediaan dicatat.");
        }
        if (sub === "jadwal") {
          chooseSchedule(o.db, user, reg, {
            slot_id: num(form.get("slot_id")),
            mode: form.get("mode") as "daring" | "luring",
            ruang: form.get("ruang"),
            zoom_link: form.get("zoom_link"),
            zoom_meeting_id: form.get("zoom_meeting_id"),
            zoom_passcode: form.get("zoom_passcode"),
          });
          return ok("Pilihan jadwal disimpan. Tetapkan jadwal melalui panel Tindakan.");
        }
        if (sub === "surat") {
          setNomorSurat(o.db, user, reg, {
            nomor_undangan: form.get("nomor_undangan") ?? "",
            nomor_sk: form.get("nomor_sk") ?? "",
            zoom_link: form.get("zoom_link"),
            ruang: form.get("ruang"),
          });
          return ok("Nomor surat disimpan; output ujian diperbarui.");
        }
        if (sub === "tte") {
          const rel = relationsOf(o.db, user, reg);
          if (!rel.has("dekan") || reg.status !== "MENUNGGU_TTD_DEKAN") throw new WorkflowError("Penandatanganan hanya oleh Dekan pada tahap 6b.");
          const cfg = tteConfig();
          const passphrase = form.get("passphrase") ?? "";
          const stamp = cfg.mode === "simulasi" ? `Ditandatangani secara elektronik oleh ${user.nama}\nSIMULASI — bukan TTE BSrE, tidak sah` : cfg.tampilan === "invisible" ? `Ditandatangani secara elektronik oleh ${user.nama} menggunakan sertifikat elektronik BSrE` : undefined;
          const out: { jenis: "undangan" | "sk"; pdf: Buffer; idDokumen: string | null }[] = [];
          try {
            for (const jenis of ["undangan", "sk"] as const) {
              const draft = await buildPdf(reg, jenis, user.id, stamp);
              const qr = `${getSetting(o.db, "app.url", "").replace(/\/+$/, "")}/verifikasi/`;
              const r = await signPdf(cfg, { pdf: draft.pdf, nik: user.nik ?? "", passphrase, sig: draft.sig, linkQR: qr }, deps.fetch);
              if (r.pdf.subarray(0, 5).toString() !== "%PDF-") throw new TteError("Respons server eSign bukan berkas PDF.");
              out.push({ jenis, pdf: r.pdf, idDokumen: r.idDokumen });
            }
          } catch (e) {
            if (e instanceof TteError) throw new WorkflowError(e.message);
            throw e;
          }
          storeSignedAndApprove(o.db, o.uploadDir, user, reg.id, out, cfg.mode);
          return ok(cfg.mode === "bsre" ? "Undangan dan SK Ujian berhasil ditandatangani dengan TTE BSrE." : "Undangan dan SK Ujian ditandatangani dalam mode SIMULASI (tidak sah).");
        }
        if (sub === "nilai") {
          const nilai = KOMPONEN_NILAI.map((_, i) => {
            const v = (form.get(`n_${i}`) ?? "").trim();
            return v === "" ? null : Number(v);
          });
          const kirim = form.get("kirim") === "1";
          saveScore(o.db, user, reg, { nilai, keputusan: form.get("keputusan") || null, saran: form.get("saran") ?? "", kirim });
          return ok(kirim ? "Penilaian dikirim." : "Draf penilaian disimpan.");
        }
        if (sub === "terima") {
          const s = confirmReceipt(o.db, user, reg);
          return ok(s === "SELESAI" ? "Penerimaan dikonfirmasi. Seluruh penerima sudah menerima — proses selesai." : "Penerimaan dikonfirmasi.");
        }
      } catch (e) {
        if (e instanceof WorkflowError) {
          if (sub === "ubah") return send(res, 422, regForm(ctx(), o.db, reg, e.message));
          return redirect(res, back, { kind: "err", msg: e.message });
        }
        throw e;
      }
      return send(res, 404, errorPage(ctx(), 404, "Halaman tidak ditemukan."));
    }

    /* ----- pengaturan (Admin Ujian) ----- */
    if (p.startsWith("/pengaturan")) {
      if (user.role !== "admin") return send(res, 403, errorPage(ctx(), 403, "Hanya Admin Ujian."));
      if (p === "/pengaturan" && req.method === "GET")
        return send(res, 200, settingsPage(ctx(), o.db, {
          kop: kop(),
          get: (k, d = "") => getSetting(o.db, k, d),
          secretSet: (k, env) => (process.env[env] ? "env" : getSetting(o.db, k, "") ? "db" : ""),
        }));
      if (p === "/pengaturan/log" && req.method === "GET") return send(res, 200, logPage(ctx(), o.db));
      const back = (msg: string) => redirect(res, "/pengaturan", { kind: "ok", msg });
      const setSecret = (key: string, field: string) => {
        const v = form.get(field);
        if (v) setSetting(o.db, key, v);
      };
      if (p === "/pengaturan/umum" && req.method === "POST") {
        const url = (form.get("app_url") ?? "").trim();
        if (url && !/^https?:\/\/[^\s]+$/.test(url)) return redirect(res, "/pengaturan", { kind: "err", msg: "URL aplikasi tidak valid." });
        setSetting(o.db, "app.url", url.replace(/\/+$/, ""));
        return back("Alamat aplikasi disimpan.");
      }
      if (p === "/pengaturan/sla" && req.method === "POST") {
        for (const s of STEPS) {
          const v = Math.max(0, Math.min(60, num(form.get(`sla_${s.code}`))));
          setSetting(o.db, `sla_hari.${s.code}`, String(v));
        }
        setSetting(o.db, "sla.libur", (form.get("libur") ?? "").slice(0, 5000));
        return back("Batas waktu tiap tahap disimpan.");
      }
      if (p === "/pengaturan/tte" && req.method === "POST") {
        const mode = form.get("tte_mode") === "simulasi" ? "simulasi" : "bsre";
        const url = (form.get("tte_url") ?? "").trim();
        if (url && !/^https:\/\//.test(url)) return redirect(res, "/pengaturan", { kind: "err", msg: "URL server eSign harus diawali https://" });
        setSetting(o.db, "tte.mode", mode);
        setSetting(o.db, "tte.url", url);
        for (const k of ["versi", "tampilan", "koordinat", "reason", "location"]) setSetting(o.db, `tte.${k}`, (form.get(`tte_${k}`) ?? "").slice(0, 200));
        if (form.has("tte_username")) setSetting(o.db, "tte.username", (form.get("tte_username") ?? "").trim());
        setSecret("tte.password", "tte_password");
        return back("Pengaturan TTE disimpan.");
      }
      if (p === "/pengaturan/notif" && req.method === "POST") {
        const mode = (v: string | undefined) => (v === "aktif" || v === "simulasi" ? v : "nonaktif");
        setSetting(o.db, "notif.email", mode(form.get("notif_email")));
        setSetting(o.db, "notif.wa", mode(form.get("notif_wa")));
        for (const k of ["smtp_host", "smtp_port", "smtp_secure", "smtp_user", "smtp_from", "wa_provider", "wa_url"])
          setSetting(o.db, k.replace("_", "."), (form.get(k) ?? "").trim().slice(0, 300));
        setSecret("smtp.pass", "smtp_pass");
        setSecret("wa.token", "wa_token");
        return back("Pengaturan notifikasi disimpan.");
      }
      if (p === "/pengaturan/uji-notif" && req.method === "POST") {
        enqueue(o.db, [user.id], null, "Uji notifikasi Layanan Ujian FIP", "Ini pesan uji dari Layanan Ujian Proposal Disertasi FIP UNY. Bila Anda menerimanya, kanal sudah berfungsi.");
        return redirect(res, "/pengaturan/log", { kind: "ok", msg: "Pesan uji dimasukkan ke antrean; periksa status di bawah dalam beberapa detik." });
      }
      if (p === "/pengaturan/kop" && req.method === "POST") {
        for (const k of Object.keys(DEFAULT_KOP)) setSetting(o.db, `kop.${k}`, (form.get(`kop_${k}`) ?? "").slice(0, 200));
        return redirect(res, "/pengaturan", { kind: "ok", msg: "Kop dokumen disimpan." });
      }
      if (p === "/pengaturan/pengguna" && req.method === "POST") {
        const role = form.get("role") as Role;
        const email = (form.get("email") ?? "").trim().toLowerCase();
        const pw = form.get("password") ?? "";
        if (!(role in ROLE_LABEL) || !/^[^@\s]+@[^@\s]+$/.test(email) || !form.get("nama")?.trim() || pw.length < 10)
          return redirect(res, "/pengaturan", { kind: "err", msg: "Data pengguna tidak lengkap (kata sandi minimal 10 karakter)." });
        if (get(o.db, "SELECT 1 FROM users WHERE email = ?", email)) return redirect(res, "/pengaturan", { kind: "err", msg: "Email sudah terdaftar." });
        const nik = (form.get("nik") ?? "").replace(/\s/g, "");
        if (nik && !/^\d{16}$/.test(nik)) return redirect(res, "/pengaturan", { kind: "err", msg: "NIK harus 16 digit." });
        createUser(o.db, { email, nama: form.get("nama")!, nomor_induk: form.get("nomor_induk"), role, prodi: form.get("prodi"), password: pw, telepon: form.get("telepon"), nik: nik || null });
        return redirect(res, "/pengaturan", { kind: "ok", msg: "Pengguna ditambahkan." });
      }
    }

    return send(res, 404, errorPage(ctx(), 404, "Halaman tidak ditemukan."));
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      await handle(req, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) {
        res.statusCode = e instanceof WorkflowError ? 400 : 500;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(e instanceof WorkflowError ? e.message : "Terjadi kesalahan pada server.");
      }
    }
  };
}
