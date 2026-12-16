import type { User } from "../db.js";
import { ROLE_LABEL } from "../workflow.js";

/** Teks mentah HTML yang sudah aman. */
export class Raw {
  constructor(readonly v: string) {}
  toString() {
    return this.v;
  }
}
export const raw = (v: string) => new Raw(v);

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type Val = unknown;
/** Template tag: nilai di-escape kecuali Raw atau array Raw. */
export function html(strings: TemplateStringsArray, ...vals: Val[]): Raw {
  let out = strings[0]!;
  vals.forEach((v, i) => {
    out += render(v) + strings[i + 1]!;
  });
  return new Raw(out);
}
function render(v: Val): string {
  if (v instanceof Raw) return v.v;
  if (Array.isArray(v)) return v.map(render).join("");
  if (v === null || v === undefined || v === false) return "";
  return esc(v);
}

export interface PageCtx {
  user: User | null;
  csrf: string;
  unread?: number;
  flash?: { kind: "ok" | "err"; msg: string } | null;
  appName: string;
  /** Mode TTE aktif (untuk teks di formulir Dekan). */
  tteMode?: string;
}

export function csrfField(ctx: PageCtx) {
  return html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`;
}

export function layout(ctx: PageCtx, title: string, body: Raw, opts: { wide?: boolean } = {}): string {
  const u = ctx.user;
  const nav = u
    ? html`<nav class="nav">
        <a href="/">Beranda</a>
        ${u.role === "mahasiswa" ? html`<a href="/pendaftaran/baru">Daftar ujian</a>` : ""}
        <a href="/pendaftaran">Semua pendaftaran</a>
        <a href="/notifikasi">Notifikasi${ctx.unread ? html` <span class="pill">${ctx.unread}</span>` : ""}</a>
        <a href="/sop">SOP</a>
        <a href="/profil">Profil</a>
        ${u.role === "admin" ? html`<a href="/pengaturan">Pengaturan</a>` : ""}
      </nav>
      <div class="me">
        <span><strong>${u.nama}</strong><br><small>${ROLE_LABEL[u.role]}${u.prodi ? ` · ${u.prodi}` : ""}</small></span>
        <form method="post" action="/keluar">${csrfField(ctx)}<button class="btn ghost sm">Keluar</button></form>
      </div>`
    : html`<nav class="nav"><a href="/sop">SOP</a></nav>`;
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(ctx.appName)}</title><link rel="stylesheet" href="/static/app.css"></head>
<body><header class="top"><a class="brand" href="/"><span class="logo">UP</span><span>${esc(ctx.appName)}<small>Fakultas Ilmu Pendidikan · Universitas Negeri Yogyakarta</small></span></a>${nav}</header>
<main class="${opts.wide ? "wide" : ""}">
${ctx.flash ? `<div class="flash ${ctx.flash.kind}" role="status">${esc(ctx.flash.msg)}</div>` : ""}
${body}
</main>
<footer class="foot">Implementasi SOP Pendaftaran Ujian Proposal Disertasi FIP UNY · tahap 1a–6c · 7 pelaksana</footer>
</body></html>`;
}

export const CSS = `
:root{--ink:#1c2430;--muted:#5b6575;--line:#dde3ea;--bg:#f5f7fa;--card:#fff;--pri:#1f4e8c;--pri-2:#163a69;--ok:#1d7a46;--ok-bg:#e6f4ec;--warn:#9a6200;--warn-bg:#fff4dc;--err:#b42318;--err-bg:#fdecea;--act:#1f4e8c;--act-bg:#e8f0fb}
*{box-sizing:border-box}html{font-size:15px}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif;color:var(--ink);background:var(--bg);line-height:1.5}
a{color:var(--pri)}
.top{display:flex;align-items:center;gap:24px;padding:10px 24px;background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5;flex-wrap:wrap}
.brand{display:flex;gap:10px;align-items:center;text-decoration:none;color:var(--ink);font-weight:650}
.brand small{display:block;font-weight:400;color:var(--muted);font-size:.78rem}
.logo{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:8px;background:var(--pri);color:#fff;font-size:.85rem;letter-spacing:.5px}
.nav{display:flex;gap:4px;flex:1;flex-wrap:wrap}.nav a{padding:6px 10px;border-radius:6px;text-decoration:none;color:var(--ink)}.nav a:hover{background:var(--bg)}
.me{display:flex;gap:12px;align-items:center;font-size:.9rem}.me small{color:var(--muted)}
main{max-width:1180px;margin:24px auto;padding:0 20px}main.wide{max-width:1400px}
.foot{text-align:center;color:var(--muted);font-size:.8rem;padding:24px}
h1{font-size:1.5rem;margin:0 0 4px}h2{font-size:1.1rem;margin:0 0 12px}h3{font-size:.98rem;margin:16px 0 8px}
.sub{color:var(--muted);margin:0 0 18px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px 20px;margin-bottom:18px}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px;align-items:start}
@media (max-width:960px){.grid{grid-template-columns:1fr}}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--pri);background:var(--pri);color:#fff;padding:8px 14px;border-radius:7px;font:inherit;font-weight:550;cursor:pointer;text-decoration:none}
.btn:hover{background:var(--pri-2)}.btn.ghost{background:#fff;color:var(--pri)}.btn.ghost:hover{background:var(--act-bg)}
.btn.danger{background:#fff;color:var(--err);border-color:var(--err)}.btn.danger:hover{background:var(--err-bg)}
.btn.sm{padding:4px 10px;font-size:.85rem}.btn[disabled]{opacity:.45;cursor:not-allowed}
label{display:block;font-weight:550;font-size:.9rem;margin:10px 0 4px}
input,select,textarea{width:100%;font:inherit;padding:8px 10px;border:1px solid #c5ced9;border-radius:7px;background:#fff;color:var(--ink)}
input[type=checkbox],input[type=radio]{width:auto}
textarea{min-height:80px}
.hint{color:var(--muted);font-size:.83rem;margin:2px 0 0}
table{width:100%;border-collapse:collapse;font-size:.9rem}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:.8rem;color:var(--muted);font-weight:600;background:#fafbfc}
.badge{display:inline-block;padding:2px 9px;border-radius:99px;font-size:.78rem;font-weight:600;background:var(--act-bg);color:var(--act);white-space:nowrap}
.badge.ok{background:var(--ok-bg);color:var(--ok)}.badge.err{background:var(--err-bg);color:var(--err)}.badge.warn{background:var(--warn-bg);color:var(--warn)}.badge.mute{background:#eef1f4;color:var(--muted)}
.pill{display:inline-block;min-width:18px;padding:0 6px;border-radius:99px;background:var(--err);color:#fff;font-size:.75rem;text-align:center}
.flash{padding:10px 14px;border-radius:8px;margin-bottom:16px;font-weight:500}.flash.ok{background:var(--ok-bg);color:var(--ok)}.flash.err{background:var(--err-bg);color:var(--err)}
.kv{display:grid;grid-template-columns:170px 1fr;gap:4px 12px;font-size:.92rem}.kv dt{color:var(--muted)}.kv dd{margin:0}
.stepper{display:flex;gap:0;overflow-x:auto;padding:4px 0 10px;margin-bottom:6px}
.stepper .s{flex:1;min-width:64px;text-align:center;position:relative;font-size:.75rem;color:var(--muted)}
.stepper .s:before{content:"";position:absolute;top:13px;left:-50%;width:100%;height:3px;background:var(--line);z-index:0}
.stepper .s:first-child:before{display:none}
.stepper .dot{position:relative;z-index:1;display:inline-grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#fff;border:2px solid var(--line);font-weight:700;font-size:.72rem;color:var(--muted)}
.stepper .s.selesai .dot{background:var(--ok);border-color:var(--ok);color:#fff}.stepper .s.selesai:before{background:var(--ok)}
.stepper .s.aktif .dot{background:var(--act);border-color:var(--act);color:#fff;box-shadow:0 0 0 4px var(--act-bg)}.stepper .s.aktif{color:var(--ink);font-weight:600}
.swim{font-size:.8rem}.swim th{text-align:center}.swim td{text-align:center}.swim td.u{text-align:left;min-width:220px}
.swim tr.selesai td{background:#f3faf6}.swim tr.aktif td{background:var(--act-bg)}.swim tr.aktif td.code{box-shadow:inset 4px 0 0 var(--act)}
.swim .sym{font-weight:650;white-space:nowrap}.swim tr.menunggu .sym{color:var(--muted)}
.code{font-weight:700;white-space:nowrap}
.timeline{list-style:none;margin:0;padding:0;font-size:.86rem}.timeline li{padding:8px 0 8px 14px;border-left:2px solid var(--line);position:relative}
.timeline li:before{content:"";position:absolute;left:-6px;top:13px;width:10px;height:10px;border-radius:50%;background:var(--pri)}
.timeline small{color:var(--muted);display:block}.timeline .note{background:var(--warn-bg);padding:4px 8px;border-radius:6px;margin-top:4px}
.action{border-top:1px solid var(--line);padding-top:12px;margin-top:12px}.action:first-of-type{border-top:0;margin-top:0;padding-top:0}
.blocked{color:var(--warn);font-size:.83rem;margin:6px 0 0}
.empty{color:var(--muted);font-style:italic}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.row > *{flex:0 0 auto}
.right{margin-left:auto}
.inline{display:inline}
.check td:first-child{width:36%}
.avail .y{color:var(--ok);font-weight:700}.avail .n{color:var(--err);font-weight:700}.avail .q{color:var(--muted)}
.login{max-width:900px;margin:40px auto;display:grid;grid-template-columns:1fr 1fr;gap:18px}@media (max-width:760px){.login{grid-template-columns:1fr}}
.demo button{width:100%;justify-content:space-between;text-align:left;gap:12px;margin:4px 0;background:#fff;color:var(--ink);border-color:var(--line);font-weight:500}.demo button:hover{background:var(--act-bg)}
.stat{font-size:1.8rem;font-weight:700}.stat + small{color:var(--muted)}
`;
