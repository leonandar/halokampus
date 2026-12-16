import { all, get, type DB, type Registration, type User } from "../db.js";
import {
  DOC_TYPES,
  LANES,
  OUTPUTS,
  PERAN_UJI,
  ROLE_LABEL,
  STATUS_LABEL,
  STEPS,
  currentStepIndex,
  isOverdue,
  stepStates,
  type Status,
} from "../workflow.js";
import {
  PRODI,
  actionsFor,
  activeFiles,
  examinersOf,
  fmtDate,
  fmtDateTime,
  fmtTime,
  parseChecklist,
  relationsOf,
  slaHours,
  tasksFor,
  listVisible,
} from "../service.js";
import { csrfField, html, layout, raw, type PageCtx, type Raw } from "./html.js";

const STATUS_TONE: Partial<Record<Status, string>> = {
  DIKEMBALIKAN: "err",
  SELESAI: "ok",
  LEMBAR_DISAHKAN: "ok",
  DRAF: "mute",
};

export function statusBadge(s: Status) {
  return html`<span class="badge ${STATUS_TONE[s] ?? ""}">${STATUS_LABEL[s]}</span>`;
}

function stepOf(s: Status) {
  const i = currentStepIndex(s);
  return i >= 0 && i < STEPS.length ? STEPS[i]! : null;
}

function slaBadge(db: DB, reg: Registration) {
  const st = stepOf(reg.status);
  if (!st) return "";
  const jam = slaHours(db, st.code);
  if (!jam) return "";
  return isOverdue(reg.status_since, jam)
    ? html`<span class="badge err" title="Batas waktu layanan ${jam} jam">Lewat SLA</span>`
    : html`<span class="badge mute" title="Batas waktu layanan">SLA ${jam} jam</span>`;
}

function nameOf(db: DB, id: number | null) {
  if (!id) return "—";
  return get<{ nama: string }>(db, "SELECT nama FROM users WHERE id = ?", id)?.nama ?? "—";
}

/* ---------------- masuk ---------------- */

export function loginPage(ctx: PageCtx, demo: { email: string; nama: string; role: string }[], showDemo: boolean, err?: string) {
  return layout(
    ctx,
    "Masuk",
    html`<div class="login">
      <section class="card">
        <h1>Masuk</h1>
        <p class="sub">Layanan Pendaftaran Ujian Proposal Disertasi — Web Layanan Akademik FIP UNY</p>
        ${err ? html`<div class="flash err">${err}</div>` : ""}
        <form method="post" action="/masuk">
          ${csrfField(ctx)}
          <label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="username">
          <label for="pw">Kata sandi</label><input id="pw" name="password" type="password" required autocomplete="current-password">
          <p><button class="btn">Masuk</button></p>
        </form>
      </section>
      ${showDemo
        ? html`<section class="card demo">
            <h2>Akun demo</h2>
            <p class="hint">Satu akun untuk setiap pelaksana SOP. Klik untuk masuk (kata sandi demo terisi otomatis).</p>
            ${demo.map(
              (d) => html`<form method="post" action="/masuk">${csrfField(ctx)}<input type="hidden" name="email" value="${d.email}"><input type="hidden" name="demo" value="1">
                <button class="btn"><span>${d.nama}</span><small>${d.role}</small></button></form>`,
            )}
          </section>`
        : ""}
    </div>`,
  );
}

/* ---------------- beranda ---------------- */

export function dashboardPage(ctx: PageCtx, db: DB) {
  const user = ctx.user!;
  const tasks = tasksFor(db, user);
  const regs = listVisible(db, user);
  const counts = {
    berjalan: regs.filter((r) => r.status !== "SELESAI").length,
    selesai: regs.filter((r) => r.status === "SELESAI").length,
    lewat: regs.filter((r) => {
      const st = stepOf(r.status);
      return st && isOverdue(r.status_since, slaHours(db, st.code));
    }).length,
  };
  const mine = user.role === "mahasiswa" ? regs : [];
  return layout(
    ctx,
    "Beranda",
    html`<h1>Selamat datang, ${user.nama}</h1>
      <p class="sub">${ROLE_LABEL[user.role]}${user.prodi ? ` · ${user.prodi}` : ""}</p>
      ${user.role === "mahasiswa" && !mine.some((r) => r.status !== "SELESAI")
        ? html`<div class="card"><h2>Mulai pendaftaran ujian proposal</h2>
            <p>Siapkan naskah proposal disertasi, KRS mata kuliah disertasi semester berjalan, dan DHS. Proposal akan disahkan
            berjenjang oleh Promotor, Ko-promotor, Koordinator Program Studi, dan Dekan sebelum Anda mengirim pendaftaran.</p>
            <a class="btn" href="/pendaftaran/baru">Buat pendaftaran</a></div>`
        : ""}
      ${user.role !== "mahasiswa"
        ? html`<div class="cols">
            <div class="card"><div class="stat">${tasks.length}</div><small>Menunggu tindakan Anda</small></div>
            <div class="card"><div class="stat">${counts.berjalan}</div><small>Pendaftaran berjalan</small></div>
            <div class="card"><div class="stat">${counts.lewat}</div><small>Lewat batas waktu layanan (SLA)</small></div>
            <div class="card"><div class="stat">${counts.selesai}</div><small>Selesai</small></div>
          </div>`
        : ""}
      <section class="card">
        <h2>Tugas saya</h2>
        ${tasks.length
          ? html`<table><thead><tr><th>Kode</th><th>Mahasiswa / judul</th><th>Yang perlu dilakukan</th><th>Sejak</th></tr></thead><tbody>
              ${tasks.map(
                (t) => html`<tr><td class="code"><a href="/pendaftaran/${t.reg.id}">${t.reg.kode}</a></td>
                  <td>${nameOf(db, t.reg.mahasiswa_id)}<br><small>${t.reg.judul}</small></td>
                  <td>${t.apa}<br>${slaBadge(db, t.reg)}</td><td><small>${fmtDateTime(t.reg.status_since)}</small></td></tr>`,
              )}
            </tbody></table>`
          : html`<p class="empty">Tidak ada tugas yang menunggu Anda.</p>`}
      </section>
      ${user.role === "mahasiswa" ? regTable(db, mine, "Pendaftaran saya") : ""}`,
  );
}

export function regTable(db: DB, regs: Registration[], title: string) {
  return html`<section class="card"><h2>${title}</h2>
    ${regs.length
      ? html`<table><thead><tr><th>Kode</th><th>Mahasiswa</th><th>Judul</th><th>Tahap SOP</th><th>Status</th><th>Jadwal</th></tr></thead><tbody>
          ${regs.map((r) => {
            const st = stepOf(r.status);
            return html`<tr><td class="code"><a href="/pendaftaran/${r.id}">${r.kode}</a></td><td>${nameOf(db, r.mahasiswa_id)}<br><small>${r.prodi}</small></td>
              <td>${r.judul}</td><td class="code">${st?.code ?? "✓"}</td><td>${statusBadge(r.status)} ${slaBadge(db, r)}</td>
              <td><small>${r.jadwal_mulai ? fmtDateTime(r.jadwal_mulai) : "—"}</small></td></tr>`;
          })}
        </tbody></table>`
      : html`<p class="empty">Belum ada pendaftaran.</p>`}
  </section>`;
}

export function listPage(ctx: PageCtx, db: DB, status: string | null) {
  let regs = listVisible(db, ctx.user!);
  if (status) regs = regs.filter((r) => r.status === status);
  const filter = html`<form class="row" method="get" action="/pendaftaran">
    <select name="status" aria-label="Saring status" style="max-width:420px"><option value="">Semua status</option>
    ${Object.entries(STATUS_LABEL).map(([k, v]) => html`<option value="${k}" ${k === status ? raw("selected") : ""}>${v}</option>`)}
    </select><button class="btn ghost">Saring</button></form>`;
  return layout(ctx, "Pendaftaran", html`<h1>Pendaftaran ujian proposal</h1><p class="sub">Pendaftaran yang dapat Anda akses.</p>
    <div class="card">${filter}</div>${regTable(db, regs, `${regs.length} pendaftaran`)}`);
}

/* ---------------- formulir pendaftaran ---------------- */

export function regForm(ctx: PageCtx, db: DB, reg: Registration | null, err?: string) {
  const dosen = all<{ id: number; nama: string; nomor_induk: string | null }>(
    db,
    "SELECT id, nama, nomor_induk FROM users WHERE role IN ('dosen','koorprodi','dekan') AND aktif = 1 ORDER BY nama",
  );
  const locked = !!reg && reg.status !== "DRAF";
  const v = reg ?? ({ judul: "", prodi: ctx.user!.prodi ?? "", angkatan: "", telepon: "", abstrak: "", promotor_id: 0, kopromotor_id: 0 } as unknown as Registration);
  const sel = (name: string, cur: number) =>
    html`<select id="${name}" name="${name}" required ${locked ? raw("disabled") : ""}><option value="">— pilih dosen —</option>
      ${dosen.map((d) => html`<option value="${d.id}" ${d.id === cur ? raw("selected") : ""}>${d.nama}${d.nomor_induk ? ` (NIP ${d.nomor_induk})` : ""}</option>`)}</select>`;
  return layout(
    ctx,
    reg ? "Ubah data" : "Pendaftaran baru",
    html`<h1>${reg ? `Ubah data ${reg.kode}` : "Pendaftaran Ujian Proposal Disertasi"}</h1>
      <p class="sub">Tahap 1a–2 SOP: isi data mahasiswa dan usulan proposal. Judul, program studi, dan Tim Promotor terkunci setelah diajukan untuk pengesahan.</p>
      ${err ? html`<div class="flash err">${err}</div>` : ""}
      <form class="card" method="post" action="${reg ? `/pendaftaran/${reg.id}/ubah` : "/pendaftaran/baru"}">
        ${csrfField(ctx)}
        <div class="cols">
          <div><label>Nama mahasiswa</label><input value="${ctx.user!.nama}" disabled></div>
          <div><label>NIM</label><input value="${ctx.user!.nomor_induk ?? ""}" disabled></div>
          <div><label for="prodi">Program studi</label><select id="prodi" name="prodi" required ${locked ? raw("disabled") : ""}>
            ${PRODI.map((p) => html`<option ${p === v.prodi ? raw("selected") : ""}>${p}</option>`)}</select></div>
          <div><label for="angkatan">Angkatan</label><input id="angkatan" name="angkatan" value="${v.angkatan ?? ""}" placeholder="2024"></div>
          <div><label for="telepon">Nomor telepon/WhatsApp</label><input id="telepon" name="telepon" value="${v.telepon ?? ""}"></div>
        </div>
        <label for="judul">Judul proposal disertasi</label>
        <textarea id="judul" name="judul" required minlength="10" ${locked ? raw("disabled") : ""}>${v.judul}</textarea>
        <label for="abstrak">Ringkasan/abstrak (opsional)</label><textarea id="abstrak" name="abstrak">${v.abstrak ?? ""}</textarea>
        <div class="cols">
          <div><label for="promotor_id">Promotor</label>${sel("promotor_id", v.promotor_id)}</div>
          <div><label for="kopromotor_id">Ko-promotor</label>${sel("kopromotor_id", v.kopromotor_id)}</div>
        </div>
        <p><button class="btn">${reg ? "Simpan perubahan" : "Buat draf pendaftaran"}</button> <a class="btn ghost" href="${reg ? `/pendaftaran/${reg.id}` : "/"}">Batal</a></p>
      </form>`,
  );
}

/* ---------------- detail pendaftaran ---------------- */

function stepper(status: Status) {
  const states = stepStates(status);
  return html`<div class="stepper" aria-label="Kemajuan tahap SOP">
    ${STEPS.map((s, i) => html`<div class="s ${states[i]}" title="${s.uraian}"><span class="dot">${states[i] === "selesai" ? "✓" : s.code}</span><br>${s.code}</div>`)}
    <div class="s ${status === "SELESAI" ? "selesai" : "menunggu"}"><span class="dot">◎</span><br>Selesai</div>
  </div>`;
}

export function swimlaneTable(status: Status | null, db?: DB) {
  const states = status ? stepStates(status) : STEPS.map(() => "menunggu");
  return html`<div style="overflow-x:auto"><table class="swim">
    <thead><tr><th>No</th><th style="text-align:left">Uraian aktivitas</th>${LANES.map((l) => html`<th>${l}</th>`)}
    <th style="text-align:left">Kelengkapan</th><th>Waktu (SLA)</th><th style="text-align:left">Output</th></tr></thead>
    <tbody>${STEPS.map(
      (s, i) => html`<tr class="${status ? states[i] : ""}"><td class="code">${s.code}</td><td class="u">${s.uraian}</td>
        ${LANES.map((l) => html`<td class="sym">${s.lanes[l] ?? "—"}</td>`)}
        <td class="u">${s.kelengkapan}</td><td>${db ? (slaHours(db, s.code) ? `${slaHours(db, s.code)} jam` : "—") : "[diisi unit]"}</td><td class="u">${s.output}</td></tr>`,
    )}</tbody></table></div>
    <p class="hint">● Mulai · ■ Proses/Pelaksana · ◆ Verifikasi kelengkapan · ↺ Revisi berkas · ✓ Persetujuan/Pengesahan · ⇄ Koordinasi jadwal · ◎ Penerimaan akhir (selesai)</p>`;
}

export interface DetailOpts {
  err?: string;
}

export function detailPage(ctx: PageCtx, db: DB, reg: Registration, opts: DetailOpts = {}) {
  const user = ctx.user!;
  const rel = relationsOf(db, user, reg);
  const isOwner = rel.has("pemilik");
  const isAdmin = rel.has("admin");
  const files = activeFiles(db, reg.id);
  const exams = examinersOf(db, reg.id);
  const st = stepOf(reg.status);
  const acts = actionsFor(db, user, reg);

  /* --- data --- */
  const dataCard = html`<section class="card"><div class="row"><h2>Data pendaftaran</h2>
      ${isOwner && ["DRAF", "LEMBAR_DISAHKAN", "DIKEMBALIKAN"].includes(reg.status) ? html`<a class="btn ghost sm right" href="/pendaftaran/${reg.id}/ubah">Ubah data</a>` : ""}</div>
    <dl class="kv">
      <dt>Mahasiswa</dt><dd>${nameOf(db, reg.mahasiswa_id)} (NIM ${get<{ n: string }>(db, "SELECT nomor_induk n FROM users WHERE id = ?", reg.mahasiswa_id)?.n ?? "—"})</dd>
      <dt>Program studi</dt><dd>${reg.prodi}${reg.angkatan ? ` · angkatan ${reg.angkatan}` : ""}</dd>
      <dt>Telepon</dt><dd>${reg.telepon ?? "—"}</dd>
      <dt>Judul</dt><dd><strong>${reg.judul}</strong></dd>
      ${reg.abstrak ? html`<dt>Abstrak</dt><dd>${reg.abstrak}</dd>` : ""}
      <dt>Promotor</dt><dd>${nameOf(db, reg.promotor_id)}</dd>
      <dt>Ko-promotor</dt><dd>${nameOf(db, reg.kopromotor_id)}</dd>
    </dl></section>`;

  /* --- lembar persetujuan --- */
  const approvals = all<{ sebagai: string; nama: string; at: string }>(
    db,
    `SELECT a.sebagai, u.nama, a.at FROM approvals a JOIN users u ON u.id = a.user_id WHERE a.reg_id = ? AND a.tahap = 'lembar' AND a.batal = 0 ORDER BY a.at`,
    reg.id,
  );
  const lembarCard = html`<section class="card"><div class="row"><h2>Lembar persetujuan (Tahap 1)</h2>
      <a class="btn ghost sm right" href="/pendaftaran/${reg.id}/dokumen/lembar-persetujuan" target="_blank">Cetak lembar</a></div>
    <table><thead><tr><th>Penanda tangan</th><th>Nama</th><th>Status</th></tr></thead><tbody>
    ${["Promotor", "Ko-promotor", "Koordinator Program Studi", "Dekan FIP UNY"].map((s) => {
      const a = approvals.find((x) => x.sebagai === s);
      return html`<tr><td>${s}</td><td>${a?.nama ?? "—"}</td><td>${a ? html`<span class="badge ok">✓ Disetujui ${fmtDate(a.at)}</span>` : html`<span class="badge mute">Belum</span>`}</td></tr>`;
    })}</tbody></table></section>`;

  /* --- berkas --- */
  const canUpload = isOwner && ["DRAF", "LEMBAR_DISAHKAN", "DIKEMBALIKAN"].includes(reg.status);
  const berkasCard = html`<section class="card"><h2>Berkas pendaftaran (Tahap 2)</h2>
    <table><thead><tr><th>Dokumen</th><th>Berkas</th>${canUpload ? html`<th>Unggah</th>` : ""}</tr></thead><tbody>
    ${DOC_TYPES.map((d) => {
      const fs = files.filter((f) => f.jenis === d.id);
      const lockedProposal = d.id === "proposal" && reg.status !== "DRAF";
      return html`<tr><td>${d.label} ${d.wajib ? html`<span class="badge warn">wajib</span>` : ""}</td>
        <td>${fs.length
          ? fs.map((f) => html`<div><a href="/berkas/${f.id}">${f.nama_asli}</a> <small>(${Math.ceil(f.ukuran / 1024)} KB, ${fmtDate(f.uploaded_at)})</small>
              ${canUpload && !lockedProposal ? html`<form class="inline" method="post" action="/pendaftaran/${reg.id}/berkas/${f.id}/hapus">${csrfField(ctx)}<button class="btn danger sm" title="Hapus">×</button></form>` : ""}</div>`)
          : html`<span class="empty">belum ada</span>`}</td>
        ${canUpload
          ? html`<td>${lockedProposal
              ? html`<small class="hint">Terkunci setelah diajukan pengesahan</small>`
              : html`<form method="post" action="/pendaftaran/${reg.id}/unggah" enctype="multipart/form-data" class="row">${csrfField(ctx)}
                  <input type="hidden" name="jenis" value="${d.id}"><input type="file" name="berkas" required style="max-width:220px" aria-label="Berkas ${d.label}">
                  <button class="btn ghost sm">Unggah</button></form>`}</td>`
          : ""}</tr>`;
    })}</tbody></table>
    ${canUpload ? html`<p class="hint">PDF, DOC/DOCX, JPG/PNG, atau ZIP; maksimal 20 MB per berkas.</p>` : ""}</section>`;

  /* --- verifikasi (Tahap 3) --- */
  const cl = parseChecklist(reg);
  const checkItems = [
    ...DOC_TYPES.filter((d) => d.wajib).map((d) => ({ id: d.id, label: d.label })),
    { id: "lembar", label: "Lembar persetujuan bertanda tangan lengkap (4 pihak)" },
    { id: "data", label: "Data mahasiswa lengkap dan benar (opsional)" },
  ];
  const showCheck = Object.keys(cl).length > 0 || (isAdmin && reg.status === "MENUNGGU_VERIFIKASI");
  const verifCard = showCheck
    ? html`<section class="card"><h2>Pemeriksaan kelengkapan dokumen (Tahap 3)</h2>
      ${isAdmin && reg.status === "MENUNGGU_VERIFIKASI"
        ? html`<form method="post" action="/pendaftaran/${reg.id}/periksa">${csrfField(ctx)}
            <table class="check"><thead><tr><th>Butir</th><th>Sesuai?</th><th>Catatan</th></tr></thead><tbody>
            ${checkItems.map(
              (c) => html`<tr><td>${c.label}</td><td><label class="inline"><input type="checkbox" name="ok_${c.id}" ${cl[c.id]?.ok ? raw("checked") : ""}> sesuai</label></td>
                <td><input name="catatan_${c.id}" value="${cl[c.id]?.catatan ?? ""}" aria-label="Catatan ${c.label}"></td></tr>`,
            )}</tbody></table><p><button class="btn ghost">Simpan daftar periksa</button></p></form>`
        : html`<table><tbody>${checkItems.filter((c) => cl[c.id]).map(
            (c) => html`<tr><td>${c.label}</td><td>${cl[c.id]!.ok ? html`<span class="badge ok">Sesuai</span>` : html`<span class="badge err">Belum sesuai</span>`}</td><td>${cl[c.id]!.catatan}</td></tr>`,
          )}</tbody></table>`}</section>`
    : "";

  /* --- tim penguji (Tahap 4) --- */
  const dosen = all<{ id: number; nama: string }>(
    db,
    "SELECT id, nama FROM users WHERE role IN ('dosen','koorprodi','dekan') AND aktif = 1 AND id NOT IN (?, ?) ORDER BY nama",
    reg.promotor_id,
    reg.kopromotor_id,
  );
  const editPenguji = isAdmin && reg.status === "TERVERIFIKASI";
  const pengujiApprovals = all<{ sebagai: string; nama: string; at: string }>(
    db,
    `SELECT a.sebagai, u.nama, a.at FROM approvals a JOIN users u ON u.id = a.user_id WHERE a.reg_id = ? AND a.tahap = 'penguji' AND a.batal = 0 ORDER BY a.at`,
    reg.id,
  );
  const rowsN = Math.max(exams.length + 1, 3);
  const pengujiCard =
    currentStepIndex(reg.status) >= STEPS.findIndex((s) => s.code === "4a")
      ? html`<section class="card"><h2>Tim penguji (Tahap 4)</h2>
        <table><thead><tr><th>Peran</th><th>Nama</th></tr></thead><tbody>
          <tr><td>Promotor</td><td>${nameOf(db, reg.promotor_id)}</td></tr>
          <tr><td>Ko-promotor</td><td>${nameOf(db, reg.kopromotor_id)}</td></tr>
          ${exams.map((e) => html`<tr><td>${e.peran}</td><td>${e.nama}</td></tr>`)}
        </tbody></table>
        ${editPenguji
          ? html`<h3>Susun usulan penguji</h3><form method="post" action="/pendaftaran/${reg.id}/penguji">${csrfField(ctx)}
              ${Array.from({ length: rowsN }, (_, i) => {
                const e = exams[i];
                return html`<div class="cols"><div><select name="penguji_${i}" aria-label="Penguji ${i + 1}"><option value="">— kosong —</option>
                  ${dosen.map((d) => html`<option value="${d.id}" ${e?.user_id === d.id ? raw("selected") : ""}>${d.nama}</option>`)}</select></div>
                  <div><select name="peran_${i}" aria-label="Peran penguji ${i + 1}">${PERAN_UJI.map((p) => html`<option ${(e?.peran ?? (i === 0 ? "Ketua Penguji" : "Penguji")) === p ? raw("selected") : ""}>${p}</option>`)}</select></div></div>`;
              })}
              <input type="hidden" name="n" value="${rowsN}"><p><button class="btn ghost">Simpan susunan</button></p></form>`
          : ""}
        ${pengujiApprovals.length
          ? html`<p class="hint">${pengujiApprovals.map((a) => `${a.sebagai}: ${a.nama} (${fmtDate(a.at)})`).join(" · ")}</p>`
          : ""}
        ${currentStepIndex(reg.status) >= 7 && (isAdmin || rel.has("koorprodi") || rel.has("dekan")) ? html`<p><a class="btn ghost sm" href="/pendaftaran/${reg.id}/dokumen/permohonan-penguji" target="_blank">Cetak permohonan tim penguji</a></p>` : ""}
        </section>`
      : "";

  /* --- jadwal (Tahap 5) --- */
  const showJadwal = currentStepIndex(reg.status) >= STEPS.findIndex((s) => s.code === "5");
  let jadwalCard: Raw | string = "";
  if (showJadwal) {
    const slots = all<{ id: number; mulai: string; selesai: string }>(db, "SELECT * FROM slots WHERE reg_id = ? ORDER BY mulai", reg.id);
    const panel = [
      { id: reg.promotor_id, peran: "Promotor" },
      { id: reg.kopromotor_id, peran: "Ko-promotor" },
      ...exams.map((e) => ({ id: e.user_id, peran: e.peran })),
    ];
    const av = all<{ slot_id: number; user_id: number; bisa: number }>(
      db,
      "SELECT a.* FROM availability a JOIN slots s ON s.id = a.slot_id WHERE s.reg_id = ?",
      reg.id,
    );
    const isPanel = rel.has("promotor") || rel.has("kopromotor") || rel.has("penguji");
    const open = reg.status === "PENJADWALAN";
    jadwalCard = html`<section class="card"><h2>Koordinasi jadwal (Tahap 5)</h2>
      ${reg.jadwal_mulai
        ? html`<p><span class="badge ok">Jadwal disepakati</span> <strong>${fmtDateTime(reg.jadwal_mulai)}</strong> s.d. ${fmtTime(reg.jadwal_selesai!)} ·
            ${reg.mode === "daring" ? html`Daring (Zoom)` : html`Luring — ${reg.ruang ?? "ruang belum diisi"}`}</p>`
        : ""}
      ${slots.length
        ? html`<div style="overflow-x:auto"><table class="avail"><thead><tr><th>Slot usulan</th>${panel.map((p) => html`<th>${p.peran}<br><small>${nameOf(db, p.id)}</small></th>`)}<th></th></tr></thead><tbody>
          ${slots.map((s) => {
            const mineV = av.find((a) => a.slot_id === s.id && a.user_id === user.id);
            const allYes = panel.every((p) => av.find((a) => a.slot_id === s.id && a.user_id === p.id)?.bisa === 1);
            return html`<tr><td><strong>${fmtDateTime(s.mulai)}</strong><br><small>s.d. ${fmtTime(s.selesai)}</small> ${allYes ? html`<span class="badge ok">semua bersedia</span>` : ""}</td>
              ${panel.map((p) => {
                const a = av.find((x) => x.slot_id === s.id && x.user_id === p.id);
                return html`<td>${a ? (a.bisa ? html`<span class="y">✓</span>` : html`<span class="n">✗</span>`) : html`<span class="q">?</span>`}</td>`;
              })}
              <td>${open && isPanel
                ? html`<form class="row" method="post" action="/pendaftaran/${reg.id}/ketersediaan">${csrfField(ctx)}<input type="hidden" name="slot_id" value="${s.id}">
                    <button class="btn sm ${mineV?.bisa === 1 ? "" : "ghost"}" name="bisa" value="1">Bisa</button>
                    <button class="btn sm ${mineV?.bisa === 0 ? "danger" : "ghost"}" name="bisa" value="0">Tidak</button></form>`
                : ""}
                ${open && isAdmin
                  ? html`<form class="inline" method="post" action="/pendaftaran/${reg.id}/slot/${s.id}/hapus">${csrfField(ctx)}<button class="btn danger sm">Hapus</button></form>`
                  : ""}</td></tr>`;
          })}</tbody></table></div>`
        : html`<p class="empty">Belum ada slot jadwal yang diusulkan.</p>`}
      ${open && isAdmin
        ? html`<h3>Usulkan slot</h3><form class="cols" method="post" action="/pendaftaran/${reg.id}/slot">${csrfField(ctx)}
            <div><label for="mulai">Mulai (WIB)</label><input id="mulai" type="datetime-local" name="mulai" required></div>
            <div><label for="selesai">Selesai (WIB)</label><input id="selesai" type="datetime-local" name="selesai" required></div>
            <div style="align-self:end"><button class="btn ghost">Tambah slot</button></div></form>
          ${slots.length
            ? html`<h3>Tetapkan jadwal yang disepakati</h3><form method="post" action="/pendaftaran/${reg.id}/jadwal">${csrfField(ctx)}
                <div class="cols"><div><label for="slot_id">Slot</label><select id="slot_id" name="slot_id">${slots.map((s) => html`<option value="${s.id}" ${reg.jadwal_mulai === s.mulai ? raw("selected") : ""}>${fmtDateTime(s.mulai)}</option>`)}</select></div>
                <div><label for="mode">Moda</label><select id="mode" name="mode"><option value="luring" ${reg.mode === "luring" ? raw("selected") : ""}>Luring</option><option value="daring" ${reg.mode === "daring" ? raw("selected") : ""}>Daring (Zoom)</option></select></div>
                <div><label for="ruang">Ruang (luring)</label><input id="ruang" name="ruang" value="${reg.ruang ?? ""}"></div></div>
                <div class="cols"><div><label for="zoom_link">Link Zoom (daring)</label><input id="zoom_link" name="zoom_link" value="${reg.zoom_link ?? ""}" placeholder="https://..."></div>
                <div><label for="zoom_meeting_id">Meeting ID</label><input id="zoom_meeting_id" name="zoom_meeting_id" value="${reg.zoom_meeting_id ?? ""}"></div>
                <div><label for="zoom_passcode">Passcode</label><input id="zoom_passcode" name="zoom_passcode" value="${reg.zoom_passcode ?? ""}"></div></div>
                <p><button class="btn ghost">Simpan pilihan jadwal</button></p></form>`
            : ""}`
        : ""}
      </section>`;
  }

  /* --- output (Tahap 6) --- */
  const showOutput = currentStepIndex(reg.status) >= STEPS.findIndex((s) => s.code === "6a");
  const canSeeOutputs = isAdmin || rel.has("dekan") || reg.status === "TERDISTRIBUSI" || reg.status === "SELESAI";
  const outputCard =
    showOutput && canSeeOutputs
      ? html`<section class="card"><h2>Output Admin Ujian (Tahap 6)</h2>
        ${isAdmin && reg.status === "JADWAL_DISEPAKATI"
          ? html`<form method="post" action="/pendaftaran/${reg.id}/surat">${csrfField(ctx)}<div class="cols">
              <div><label for="nomor_undangan">Nomor surat undangan</label><input id="nomor_undangan" name="nomor_undangan" required value="${reg.nomor_undangan ?? ""}" placeholder="B/…/UN34.11/PP.03/${new Date().getFullYear()}"></div>
              <div><label for="nomor_sk">Nomor SK Ujian</label><input id="nomor_sk" name="nomor_sk" required value="${reg.nomor_sk ?? ""}" placeholder="…/UN34.11/KPT/${new Date().getFullYear()}"></div>
              ${reg.mode === "daring"
                ? html`<div><label for="z2">Link Zoom</label><input id="z2" name="zoom_link" value="${reg.zoom_link ?? ""}"></div>`
                : html`<div><label for="r2">Ruang</label><input id="r2" name="ruang" value="${reg.ruang ?? ""}"></div>`}
              </div><p><button class="btn ghost">Simpan nomor surat</button></p></form>`
          : ""}
        <table><thead><tr><th>#</th><th>Output</th><th>Status</th></tr></thead><tbody>
        ${OUTPUTS.map((o, i) => {
          if (o.id === "zoom")
            return html`<tr><td>${i + 1}</td><td>${o.label}</td><td>${reg.mode === "daring" ? (reg.zoom_link ? html`<a href="${reg.zoom_link}" rel="noopener" target="_blank">${reg.zoom_link}</a>${reg.zoom_meeting_id ? html`<br><small>ID ${reg.zoom_meeting_id}${reg.zoom_passcode ? ` · passcode ${reg.zoom_passcode}` : ""}</small>` : ""}` : html`<span class="badge err">belum diisi</span>`) : html`<span class="badge mute">tidak diperlukan (luring)</span>`}</td></tr>`;
          const signed = o.id === "undangan" || o.id === "sk" ? (reg.ttd_dekan_at ? html`<span class="badge ok">TTD & cap Dekan ${fmtDate(reg.ttd_dekan_at)}</span>` : html`<span class="badge warn">draft — menunggu TTD Dekan</span>`) : html`<span class="badge ok">siap</span>`;
          return html`<tr><td>${i + 1}</td><td><a href="/pendaftaran/${reg.id}/dokumen/${o.id}" target="_blank">${o.label}</a></td><td>${signed}</td></tr>`;
        })}</tbody></table></section>`
      : "";

  /* --- distribusi --- */
  const dist = all<{ user_id: number; pihak: string; sent_at: string; received_at: string | null; nama: string }>(
    db,
    "SELECT d.*, u.nama FROM distributions d JOIN users u ON u.id = d.user_id WHERE d.reg_id = ? ORDER BY d.pihak",
    reg.id,
  );
  const myDist = dist.find((d) => d.user_id === user.id);
  const distCard = dist.length
    ? html`<section class="card"><h2>Distribusi & penerimaan (Tahap 6c)</h2>
      ${myDist && !myDist.received_at && reg.status === "TERDISTRIBUSI"
        ? html`<form method="post" action="/pendaftaran/${reg.id}/terima">${csrfField(ctx)}<p><button class="btn">◎ Konfirmasi saya telah menerima undangan, perangkat ujian & SK Ujian</button></p></form>`
        : ""}
      <table><thead><tr><th>Penerima</th><th>Pihak</th><th>Dikirim</th><th>Diterima</th></tr></thead><tbody>
      ${dist.map((d) => html`<tr><td>${d.nama}</td><td>${d.pihak}</td><td><small>${fmtDateTime(d.sent_at)}</small></td>
        <td>${d.received_at ? html`<span class="badge ok">◎ ${fmtDate(d.received_at)}</span>` : html`<span class="badge warn">belum</span>`}</td></tr>`)}
      </tbody></table></section>`
    : "";

  /* --- aksi --- */
  const aksiCard = html`<section class="card"><h2>Tindakan</h2>
    ${acts.length
      ? acts.map(
          (a) => html`<form class="action" method="post" action="/pendaftaran/${reg.id}/aksi">${csrfField(ctx)}
            <input type="hidden" name="aksi" value="${a.id}">
            ${a.def.needsNote ? html`<label for="c_${a.id}">Catatan/alasan</label><textarea id="c_${a.id}" name="catatan" required></textarea>` : html`<label for="c_${a.id}">Catatan (opsional)</label><input id="c_${a.id}" name="catatan">`}
            <p style="margin:8px 0 0"><button class="btn ${a.def.tone === "danger" ? "danger" : ""}" ${a.blocked ? raw("disabled") : ""}>${a.def.label}</button></p>
            ${a.blocked ? html`<p class="blocked">⚠ ${a.blocked}</p>` : ""}
          </form>`,
        )
      : html`<p class="empty">Tidak ada tindakan untuk Anda pada tahap ini.</p>`}
  </section>`;

  /* --- riwayat --- */
  const events = all<{ aksi: string; step: string | null; catatan: string | null; at: string; nama: string | null; ke: string | null }>(
    db,
    "SELECT e.*, u.nama FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE e.reg_id = ? ORDER BY e.id DESC",
    reg.id,
  );
  const riwayat = html`<section class="card"><h2>Riwayat</h2><ul class="timeline">
    ${events.map((e) => html`<li><strong>${e.step ? `[${e.step}] ` : ""}${e.aksi}</strong><small>${e.nama ?? "Sistem"} · ${fmtDateTime(e.at)}</small>
      ${e.catatan ? html`<div class="note">${e.catatan}</div>` : ""}</li>`)}
  </ul></section>`;

  return layout(
    ctx,
    reg.kode,
    html`<div class="row"><div><h1>${reg.kode}</h1><p class="sub" style="margin:0">${reg.judul}</p></div></div>
      <p>${statusBadge(reg.status)} ${st ? html`<span class="badge mute">Tahap ${st.code}</span>` : ""} ${slaBadge(db, reg)}
        <small class="hint"> sejak ${fmtDateTime(reg.status_since)}</small></p>
      ${opts.err ? html`<div class="flash err">${opts.err}</div>` : ""}
      ${stepper(reg.status)}
      <div class="grid">
        <div>${dataCard}${lembarCard}${berkasCard}${verifCard}${pengujiCard}${jadwalCard}${outputCard}${distCard}
          <details class="card"><summary><strong>Matriks swimlane SOP untuk pendaftaran ini</strong></summary>${swimlaneTable(reg.status, db)}</details>
        </div>
        <div>${aksiCard}${riwayat}</div>
      </div>`,
    { wide: true },
  );
}

/* ---------------- notifikasi ---------------- */

export function notifPage(ctx: PageCtx, db: DB) {
  const rows = all<{ id: number; reg_id: number | null; pesan: string; at: string; dibaca: number }>(
    db,
    "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 200",
    ctx.user!.id,
  );
  return layout(
    ctx,
    "Notifikasi",
    html`<h1>Notifikasi</h1><p class="sub">Pemberitahuan setiap perpindahan tahap yang melibatkan Anda.</p>
    <div class="card">${rows.length
      ? html`<form method="post" action="/notifikasi/baca">${csrfField(ctx)}<button class="btn ghost sm">Tandai semua dibaca</button></form>
        <table><tbody>${rows.map((n) => html`<tr><td>${n.dibaca ? "" : html`<span class="badge">baru</span>`}</td>
          <td>${n.reg_id ? html`<a href="/pendaftaran/${n.reg_id}">${n.pesan}</a>` : n.pesan}</td><td><small>${fmtDateTime(n.at)}</small></td></tr>`)}</tbody></table>`
      : html`<p class="empty">Belum ada notifikasi.</p>`}</div>`,
  );
}

/* ---------------- SOP ---------------- */

export function sopPage(ctx: PageCtx, db: DB) {
  return layout(
    ctx,
    "SOP",
    html`<h1>SOP Pendaftaran Ujian Proposal Disertasi</h1>
    <p class="sub">Fakultas Ilmu Pendidikan Universitas Negeri Yogyakarta · Unit pelaksana: Layanan Akademik / Admin Ujian FIP UNY</p>
    <section class="card"><h2>Alur ringkas</h2><ol>
      <li><strong>Tahap 1 — Persiapan & pengesahan proposal:</strong> mahasiswa menyiapkan proposal; lembar persetujuan ditandatangani berjenjang oleh Promotor, Ko-promotor, Koordinator Program Studi, dan Dekan.</li>
      <li><strong>Tahap 2 — Pendaftaran daring:</strong> mahasiswa mengisi data, mengunggah proposal yang disetujui dan dokumen pendukung (KRS disertasi semester berjalan, DHS).</li>
      <li><strong>Tahap 3 — Pemeriksaan kelengkapan:</strong> Admin Ujian memeriksa berkas; bila kurang, dikembalikan untuk dilengkapi.</li>
      <li><strong>Tahap 4 — Tim penguji:</strong> Admin Ujian mengajukan ke Koordinator Prodi, diteruskan ke Dekan untuk disetujui.</li>
      <li><strong>Tahap 5 — Jadwal:</strong> Admin Ujian berkoordinasi dengan Tim Promotor dan Tim Penguji untuk menyepakati jadwal.</li>
      <li><strong>Tahap 6 — Output & distribusi:</strong> Admin Ujian membuat 6 output wajib (undangan, berita acara, form penilaian, daftar hadir, link Zoom bila daring, SK Ujian); undangan ditandatangani & dicap Dekan; seluruhnya dikirim ke Tim Penguji, Bagian Keuangan Fakultas, dan Mahasiswa.</li>
    </ol>
    <p class="hint"><strong>Titik kendali mutu:</strong> (1) undangan wajib ber-TTD & cap Dekan sebelum dikirim; (2) link Zoom wajib bila daring; (3) distribusi akhir mencakup SK Ujian dan perangkat ujian ke tiga pihak penerima. Aplikasi ini menegakkan ketiganya.</p></section>
    <section class="card"><h2>Tabel swimlane & mutu baku</h2>${swimlaneTable(null, db)}</section>`,
    { wide: true },
  );
}

/* ---------------- pengaturan (admin) ---------------- */

export function settingsPage(ctx: PageCtx, db: DB, kop: Record<string, string>) {
  const users = all<User>(db, "SELECT * FROM users ORDER BY role, nama");
  return layout(
    ctx,
    "Pengaturan",
    html`<h1>Pengaturan</h1>
    <section class="card"><h2>Batas waktu layanan (kolom "Waktu" SOP)</h2>
      <p class="hint">Isi sesuai standar SLA layanan akademik FIP UNY. Nilai 0 = tidak dipantau. Dihitung sejak pendaftaran masuk ke tahap tersebut.</p>
      <form method="post" action="/pengaturan/sla">${csrfField(ctx)}<div class="cols">
        ${STEPS.map((s) => html`<div><label for="sla_${s.code}">${s.code} — ${s.output}</label><input id="sla_${s.code}" type="number" min="0" max="2000" name="sla_${s.code}" value="${slaHours(db, s.code)}"><p class="hint">jam</p></div>`)}
      </div><p><button class="btn">Simpan SLA</button></p></form></section>
    <section class="card"><h2>Kop & penandatangan dokumen</h2>
      <form method="post" action="/pengaturan/kop">${csrfField(ctx)}<div class="cols">
        ${Object.entries(kop).map(([k, v]) => html`<div><label for="kop_${k}">${k}</label><input id="kop_${k}" name="kop_${k}" value="${v}"></div>`)}
      </div><p><button class="btn">Simpan</button></p></form></section>
    <section class="card"><h2>Pengguna</h2>
      <table><thead><tr><th>Nama</th><th>Email</th><th>NIM/NIP</th><th>Peran</th><th>Prodi</th></tr></thead><tbody>
      ${users.map((u) => html`<tr><td>${u.nama}</td><td>${u.email}</td><td>${u.nomor_induk ?? "—"}</td><td>${ROLE_LABEL[u.role]}</td><td>${u.prodi ?? "—"}</td></tr>`)}
      </tbody></table>
      <h3>Tambah pengguna</h3>
      <form method="post" action="/pengaturan/pengguna">${csrfField(ctx)}<div class="cols">
        <div><label for="u_nama">Nama lengkap & gelar</label><input id="u_nama" name="nama" required></div>
        <div><label for="u_email">Email</label><input id="u_email" type="email" name="email" required></div>
        <div><label for="u_ni">NIM/NIP</label><input id="u_ni" name="nomor_induk"></div>
        <div><label for="u_role">Peran</label><select id="u_role" name="role">${Object.entries(ROLE_LABEL).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div>
        <div><label for="u_prodi">Prodi (mahasiswa/koorprodi)</label><select id="u_prodi" name="prodi"><option value="">—</option>${PRODI.map((p) => html`<option>${p}</option>`)}</select></div>
        <div><label for="u_pw">Kata sandi awal (min. 10 karakter)</label><input id="u_pw" type="password" name="password" minlength="10" required></div>
      </div><p><button class="btn">Tambah</button></p></form></section>`,
  );
}

export function errorPage(ctx: PageCtx, code: number, msg: string) {
  return layout(ctx, String(code), html`<div class="card"><h1>${code}</h1><p>${msg}</p><p><a class="btn ghost" href="/">Kembali ke beranda</a></p></div>`);
}
