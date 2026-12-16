import { all, get, type DB, type Registration, type User } from "../db.js";
import {
  DOC_TYPES,
  LANES,
  OUTPUTS,
  PERAN_UJI,
  ROLE_LABEL,
  STATUS_LABEL,
  STEPS,
  ALOKASI_WAKTU,
  KEPUTUSAN,
  KOMPONEN_NILAI,
  KONVERSI,
  TOTAL_BOBOT,
  currentStepIndex,
  hitungNur,
  hurufDari,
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
  slaHari,
  slaOf,
  hariLibur,
  signedDocs,
  canScore,
  panelOf,
  parseNilai,
  rekapNilai,
  scoresOf,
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
  const sla = slaOf(db, reg);
  if (!sla) return "";
  const t = `Batas ${sla.hari} hari kerja: ${fmtDateTime(sla.batas.toISOString())}`;
  return sla.terlambat
    ? html`<span class="badge err" title="${t}">Terlambat ${-sla.sisa} hari kerja</span>`
    : html`<span class="badge ${sla.sisa <= 1 ? "warn" : "mute"}" title="${t}">${sla.sisa === 0 ? "Batas hari ini" : `Sisa ${sla.sisa} hari kerja`}</span>`;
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
      return !!slaOf(db, r)?.terlambat;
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
            <div class="card"><div class="stat">${counts.lewat}</div><small>Melewati batas waktu tahap</small></div>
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
        <td class="u">${s.kelengkapan}</td><td>${db ? (slaHari(db, s.code) ? `${slaHari(db, s.code)} hari kerja` : "—") : "[diisi unit]"}</td><td class="u">${s.output}</td></tr>`,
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
  const tte = signedDocs(db, reg.id);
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
          if (o.id === "undangan" || o.id === "sk") {
            const sd = tte.find((d) => d.jenis === o.id);
            return html`<tr><td>${i + 1}</td><td>${o.label}<br><small><a href="/pendaftaran/${reg.id}/dokumen/${o.id}" target="_blank">pratinjau HTML</a>${isAdmin || rel.has("dekan") ? html` · <a href="/pendaftaran/${reg.id}/pdf/${o.id}" target="_blank">draft PDF yang akan ditandatangani</a>` : ""}</small></td>
              <td>${sd
                ? html`<a class="btn sm" href="/pendaftaran/${reg.id}/tte/${o.id}">⬇ PDF ber-TTE</a> <span class="badge ${sd.mode === "bsre" ? "ok" : "warn"}">${sd.mode === "bsre" ? "TTE BSrE" : "SIMULASI — tidak sah"} ${fmtDate(sd.signed_at)}</span><br><small>SHA-256 ${sd.sha256.slice(0, 16)}…</small>`
                : html`<span class="badge warn">draft — menunggu TTE Dekan</span>`}</td></tr>`;
          }
          return html`<tr><td>${i + 1}</td><td><a href="/pendaftaran/${reg.id}/dokumen/${o.id}" target="_blank">${o.label}</a></td><td><span class="badge ok">siap</span></td></tr>`;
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
      ? acts.map((a) =>
          a.id === "ttd_undangan"
            ? html`<form class="action" method="post" action="/pendaftaran/${reg.id}/tte" autocomplete="off">${csrfField(ctx)}
                <p style="margin:0"><strong>${a.def.label}</strong></p>
                <p class="hint">Undangan dan SK Ujian dibuat sebagai PDF lalu ditandatangani sekaligus melalui server eSign ${ctx.tteMode === "bsre" ? "BSrE" : html`<strong>(mode SIMULASI — tidak sah secara hukum)</strong>`}.
                  Periksa dulu <a href="/pendaftaran/${reg.id}/pdf/undangan" target="_blank">draft undangan</a> dan <a href="/pendaftaran/${reg.id}/pdf/sk" target="_blank">draft SK</a>.</p>
                <p class="hint">NIK penanda tangan: ${user.nik ? `••••••••••••${user.nik.slice(-4)}` : html`<span class="badge err">belum diisi — lengkapi di <a href="/profil">Profil</a></span>`}</p>
                <label for="pp">Passphrase TTE</label><input id="pp" name="passphrase" type="password" required autocomplete="off">
                <p class="hint">Passphrase tidak disimpan oleh aplikasi.</p>
                <p style="margin:8px 0 0"><button class="btn" ${user.nik ? "" : raw("disabled")}>✍ Tandatangani dengan TTE</button></p>
              </form>`
            : html`<form class="action" method="post" action="/pendaftaran/${reg.id}/aksi">${csrfField(ctx)}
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
        <div>${dataCard}${lembarCard}${berkasCard}${verifCard}${pengujiCard}${jadwalCard}${outputCard}${distCard}${nilaiCard(ctx, db, reg)}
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
      <li><strong>Tahap 6 — Output & distribusi:</strong> Admin Ujian membuat 6 output wajib (undangan, berita acara, form penilaian, daftar hadir, link Zoom bila daring, SK Ujian); undangan dan SK ditandatangani Dekan dengan TTE BSrE; seluruhnya dikirim ke Tim Penguji, Bagian Keuangan Fakultas, dan Mahasiswa.</li>
    </ol>
    <p class="hint"><strong>Titik kendali mutu:</strong> (1) undangan dan SK Ujian wajib ber-TTE BSrE Dekan sebelum dikirim; (2) link Zoom wajib bila daring; (3) distribusi akhir mencakup SK Ujian dan perangkat ujian ke tiga pihak penerima. Aplikasi ini menegakkan ketiganya.</p></section>
    <section class="card"><h2>Tabel swimlane & mutu baku</h2>${swimlaneTable(null, db)}</section>`,
    { wide: true },
  );
}

/* ---------------- pengaturan (admin) ---------------- */

export interface SettingsView {
  kop: Record<string, string>;
  get: (key: string, fallback?: string) => string;
  secretSet: (key: string, env: string) => "env" | "db" | "";
}

function sel(name: string, cur: string, opts: [string, string][]) {
  return html`<select id="${name}" name="${name}">${opts.map(([v, l]) => html`<option value="${v}" ${v === cur ? raw("selected") : ""}>${l}</option>`)}</select>`;
}
function secretField(id: string, label: string, state: "env" | "db" | "") {
  return html`<div><label for="${id}">${label}</label><input id="${id}" name="${id}" type="password" autocomplete="new-password"
    placeholder="${state === "env" ? "diatur lewat variabel lingkungan" : state === "db" ? "•••••• tersimpan (kosongkan = tetap)" : "belum diisi"}" ${state === "env" ? raw("disabled") : ""}></div>`;
}

export function settingsPage(ctx: PageCtx, db: DB, v: SettingsView) {
  const users = all<User>(db, "SELECT * FROM users ORDER BY role, nama");
  const g = v.get;
  return layout(
    ctx,
    "Pengaturan",
    html`<h1>Pengaturan</h1>
    <p class="sub">Hanya Admin Ujian. <a href="/pengaturan/log">Lihat log pengiriman email/WhatsApp →</a></p>
    <section class="card"><h2>Alamat aplikasi</h2>
      <form method="post" action="/pengaturan/umum">${csrfField(ctx)}
        <label for="app_url">URL publik aplikasi (untuk tautan di email/WhatsApp dan QR verifikasi TTE)</label>
        <input id="app_url" name="app_url" value="${g("app.url")}" placeholder="https://layanan.fip.uny.ac.id/ujianFIP">
        <p><button class="btn">Simpan</button></p></form></section>

    <section class="card"><h2>Batas waktu tiap tahap (kolom "Waktu" SOP)</h2>
      <p class="hint">Dalam <strong>hari kerja</strong> (Senin–Jumat, di luar hari libur di bawah), dihitung sejak pendaftaran masuk ke tahap tersebut; batas jatuh pada akhir hari kerja ke-N (WIB).
        Nilai 0 = tidak dipantau. Saat terlewati, pelaksana tahap dan Admin Ujian menerima satu kali pengingat (aplikasi, email, WhatsApp).</p>
      <form method="post" action="/pengaturan/sla">${csrfField(ctx)}
        <table><thead><tr><th>Tahap</th><th>Uraian</th><th>Pelaksana</th><th style="width:130px">Hari kerja</th></tr></thead><tbody>
        ${STEPS.map((s) => html`<tr><td class="code">${s.code}</td><td>${s.output}</td><td><small>${Object.keys(s.lanes).join(", ")}</small></td>
          <td><input aria-label="Batas tahap ${s.code}" type="number" min="0" max="60" name="sla_${s.code}" value="${slaHari(db, s.code)}"></td></tr>`)}
        </tbody></table>
        <label for="libur">Hari libur nasional / cuti bersama (format YYYY-MM-DD, satu per baris)</label>
        <textarea id="libur" name="libur" rows="5">${[...hariLibur(db)].sort().join("\n")}</textarea>
        <p><button class="btn">Simpan batas waktu</button></p></form></section>

    <section class="card"><h2>Tanda Tangan Elektronik (TTE) BSrE</h2>
      <p class="hint">Undangan dan SK Ujian ditandatangani Dekan lewat server eSign BSrE kampus (NIK + passphrase Dekan; passphrase tidak disimpan).
        Mode <strong>simulasi</strong> hanya untuk uji coba: dokumen diberi tanda "SIMULASI" dan tidak sah. Cocokkan versi API dan aturan koordinat dengan dokumentasi eSign UNY.</p>
      <form method="post" action="/pengaturan/tte">${csrfField(ctx)}<div class="cols">
        <div><label for="tte_mode">Mode</label>${sel("tte_mode", g("tte.mode", "bsre"), [["bsre", "BSrE (sah)"], ["simulasi", "Simulasi (uji coba)"]])}</div>
        <div><label for="tte_url">URL server eSign</label><input id="tte_url" name="tte_url" value="${g("tte.url")}" placeholder="https://esign.uny.ac.id"></div>
        <div><label for="tte_versi">Versi API</label>${sel("tte_versi", g("tte.versi", "v1"), [["v1", "v1 — /api/sign/pdf (multipart)"], ["v2", "v2 — /api/v2/sign/pdf (JSON)"]])}</div>
        <div><label for="tte_tampilan">Tampilan tanda tangan</label>${sel("tte_tampilan", g("tte.tampilan", "visible"), [["visible", "Visible (QR di kotak TTD)"], ["invisible", "Invisible"]])}</div>
        <div><label for="tte_koordinat">Koordinat kotak (v1)</label>${sel("tte_koordinat", g("tte.koordinat", "ujung"), [["ujung", "width/height = koordinat kanan-atas"], ["ukuran", "width/height = ukuran kotak"]])}</div>
        <div><label for="tte_username">Username API (Basic Auth)</label><input id="tte_username" name="tte_username" value="${g("tte.username")}" ${v.secretSet("tte.username", "BSRE_USERNAME") === "env" ? raw("disabled") : ""}></div>
        ${secretField("tte_password", "Password API", v.secretSet("tte.password", "BSRE_PASSWORD"))}
        <div><label for="tte_reason">Alasan (reason)</label><input id="tte_reason" name="tte_reason" value="${g("tte.reason", "Pengesahan dokumen ujian proposal disertasi")}"></div>
        <div><label for="tte_location">Lokasi</label><input id="tte_location" name="tte_location" value="${g("tte.location", "Yogyakarta")}"></div>
      </div><p><button class="btn">Simpan TTE</button></p></form></section>

    <section class="card"><h2>Notifikasi email & WhatsApp</h2>
      <p class="hint">Setiap perpindahan tahap dan pengingat batas waktu dikirim ke pihak terkait melalui aplikasi, serta email dan/atau WhatsApp bila diaktifkan.
        Nomor WhatsApp diambil dari profil pengguna. Link Zoom tetap diisi manual oleh Admin Ujian dan ikut dalam pesan distribusi.</p>
      <form method="post" action="/pengaturan/notif">${csrfField(ctx)}
        <h3>Email (SMTP)</h3><div class="cols">
          <div><label for="notif_email">Mode</label>${sel("notif_email", g("notif.email", "nonaktif"), [["nonaktif", "Nonaktif"], ["simulasi", "Simulasi (catat saja)"], ["aktif", "Aktif"]])}</div>
          <div><label for="smtp_host">Host SMTP</label><input id="smtp_host" name="smtp_host" value="${g("smtp.host")}" placeholder="smtp.gmail.com"></div>
          <div><label for="smtp_port">Port</label><input id="smtp_port" name="smtp_port" value="${g("smtp.port", "587")}"></div>
          <div><label for="smtp_secure">TLS langsung (port 465)</label>${sel("smtp_secure", g("smtp.secure", "false"), [["false", "Tidak (STARTTLS)"], ["true", "Ya"]])}</div>
          <div><label for="smtp_user">Username</label><input id="smtp_user" name="smtp_user" value="${g("smtp.user")}"></div>
          ${secretField("smtp_pass", "Password / app password", v.secretSet("smtp.pass", "SMTP_PASS"))}
          <div><label for="smtp_from">Pengirim (From)</label><input id="smtp_from" name="smtp_from" value="${g("smtp.from")}" placeholder="Layanan Ujian FIP UNY &lt;ujian.fip@uny.ac.id&gt;"></div>
        </div>
        <h3>WhatsApp</h3><div class="cols">
          <div><label for="notif_wa">Mode</label>${sel("notif_wa", g("notif.wa", "nonaktif"), [["nonaktif", "Nonaktif"], ["simulasi", "Simulasi (catat saja)"], ["aktif", "Aktif"]])}</div>
          <div><label for="wa_provider">Penyedia</label>${sel("wa_provider", g("wa.provider", "fonnte"), [["fonnte", "Fonnte (api.fonnte.com)"], ["webhook", "Gateway kampus (webhook JSON)"]])}</div>
          <div><label for="wa_url">URL gateway (webhook)</label><input id="wa_url" name="wa_url" value="${g("wa.url")}" placeholder="https://wa-gateway.kampus/send"></div>
          ${secretField("wa_token", "Token", v.secretSet("wa.token", "WA_TOKEN"))}
        </div>
        <p class="hint">Gateway webhook menerima POST JSON <code>{"to":"62812…","message":"…"}</code> dengan header <code>Authorization: Bearer &lt;token&gt;</code>.</p>
        <p><button class="btn">Simpan notifikasi</button></p></form>
      <form method="post" action="/pengaturan/uji-notif">${csrfField(ctx)}<button class="btn ghost">Kirim pesan uji ke akun saya</button></form></section>

    <section class="card"><h2>Kop & penandatangan dokumen</h2>
      <form method="post" action="/pengaturan/kop">${csrfField(ctx)}<div class="cols">
        ${Object.entries(v.kop).map(([k, val]) => html`<div><label for="kop_${k}">${k}</label><input id="kop_${k}" name="kop_${k}" value="${val}"></div>`)}
      </div><p><button class="btn">Simpan</button></p></form></section>

    <section class="card"><h2>Pengguna</h2>
      <table><thead><tr><th>Nama</th><th>Email</th><th>NIM/NIP</th><th>WhatsApp</th><th>NIK</th><th>Peran</th><th>Prodi</th></tr></thead><tbody>
      ${users.map((u) => html`<tr><td>${u.nama}</td><td>${u.email}</td><td>${u.nomor_induk ?? "—"}</td><td>${u.telepon ?? "—"}</td><td>${u.nik ? `••••${u.nik.slice(-4)}` : "—"}</td><td>${ROLE_LABEL[u.role]}</td><td>${u.prodi ?? "—"}</td></tr>`)}
      </tbody></table>
      <h3>Tambah pengguna</h3>
      <form method="post" action="/pengaturan/pengguna">${csrfField(ctx)}<div class="cols">
        <div><label for="u_nama">Nama lengkap & gelar</label><input id="u_nama" name="nama" required></div>
        <div><label for="u_email">Email</label><input id="u_email" type="email" name="email" required></div>
        <div><label for="u_ni">NIM/NIP</label><input id="u_ni" name="nomor_induk"></div>
        <div><label for="u_tel">WhatsApp</label><input id="u_tel" name="telepon" placeholder="0812…"></div>
        <div><label for="u_nik">NIK (wajib untuk Dekan/penanda tangan TTE)</label><input id="u_nik" name="nik" inputmode="numeric" maxlength="16"></div>
        <div><label for="u_role">Peran</label><select id="u_role" name="role">${Object.entries(ROLE_LABEL).map(([k, val]) => html`<option value="${k}">${val}</option>`)}</select></div>
        <div><label for="u_prodi">Prodi (mahasiswa/koorprodi)</label><select id="u_prodi" name="prodi"><option value="">—</option>${PRODI.map((p) => html`<option>${p}</option>`)}</select></div>
        <div><label for="u_pw">Kata sandi awal (min. 10 karakter)</label><input id="u_pw" type="password" name="password" minlength="10" required></div>
      </div><p><button class="btn">Tambah</button></p></form></section>`,
    { wide: true },
  );
}

export function errorPage(ctx: PageCtx, code: number, msg: string) {
  return layout(ctx, String(code), html`<div class="card"><h1>${code}</h1><p>${msg}</p><p><a class="btn ghost" href="/">Kembali ke beranda</a></p></div>`);
}

/* ---------------- penilaian ujian (Format Penilaian Ujian Disertasi FIP UNY) ---------------- */

function nilaiCard(ctx: PageCtx, db: DB, reg: Registration): Raw | string {
  if (reg.status !== "TERDISTRIBUSI" && reg.status !== "SELESAI") return "";
  const user = ctx.user!;
  const rel = relationsOf(db, user, reg);
  const mine = canScore(db, user, reg);
  const rekap = rekapNilai(db, reg);
  const seeAll = rel.has("admin") || rel.has("dekan") || rel.has("koorprodi") || mine || (rel.has("pemilik") && rekap.lengkap);
  if (!seeAll && !rel.has("pemilik")) return "";
  const my = scoresOf(db, reg.id).find((s) => s.user_id === user.id);
  const myN = parseNilai(my);
  const locked = !!my?.submitted_at;

  const form = mine
    ? html`<h3>Penilaian saya</h3>${locked
        ? html`<p><span class="badge ok">Terkirim ${fmtDateTime(my!.submitted_at!)}</span> NUR <strong>${hitungNur(myN).toFixed(2)}</strong> (${hurufDari(hitungNur(myN))}) · ${KEPUTUSAN[my!.keputusan!]}</p>`
        : html`<form method="post" action="/pendaftaran/${reg.id}/nilai">${csrfField(ctx)}
          <table><thead><tr><th>No</th><th>Komponen</th><th>Bobot (B)</th><th style="width:120px">Nilai angka 0–100 (N)</th></tr></thead><tbody>
          ${KOMPONEN_NILAI.map((k, i) => html`<tr><td>${k.no}</td><td>${k.label}</td><td>${k.bobot.toFixed(1).replace(".", ",")}</td>
            <td><input type="number" min="0" max="100" step="1" name="n_${i}" aria-label="Nilai ${k.label}" value="${Number.isFinite(myN[i]) && myN[i] !== null ? myN[i] : ""}"></td></tr>`)}
          </tbody></table>
          <p class="hint">NUR = Σ(B × N) / ${TOTAL_BOBOT.toFixed(1).replace(".", ",")}; dihitung otomatis setelah disimpan.</p>
          <label>Keputusan</label>
          ${Object.entries(KEPUTUSAN).map(([k, l]) => html`<label class="inline" style="font-weight:400;margin-right:16px"><input type="radio" name="keputusan" value="${k}" ${my?.keputusan === k ? raw("checked") : ""}> ${k}. ${l}</label>`)}
          <label for="saran">Saran perbaikan</label><textarea id="saran" name="saran" rows="6">${my?.saran ?? ""}</textarea>
          <p class="row"><button class="btn ghost" name="kirim" value="0">Simpan draf</button><button class="btn" name="kirim" value="1">Kirim penilaian (terkunci)</button>
            <a class="btn ghost" href="/pendaftaran/${reg.id}/dokumen/form-penilaian?penguji=${user.id}" target="_blank">Cetak form saya</a></p>
        </form>`}`
    : "";

  const table =
    rel.has("pemilik") && !rekap.lengkap
      ? html`<p class="empty">Rekap nilai dan saran ditampilkan setelah seluruh penguji mengirim penilaian.</p>`
      : html`<table><thead><tr><th>Penguji</th><th>Peran</th><th>NUR</th><th>Huruf</th><th>Keputusan</th><th>Saran</th></tr></thead><tbody>
        ${rekap.rows.map((r) => html`<tr><td>${nameOfUser(db, r.user_id)}</td><td>${r.peran}</td>
          <td>${r.nur === null ? html`<span class="badge mute">belum</span>` : r.nur.toFixed(2)}</td><td>${r.huruf ?? "—"}</td>
          <td>${r.score?.keputusan ? KEPUTUSAN[r.score.keputusan] : "—"}</td><td><small>${r.score?.saran ?? ""}</small></td></tr>`)}
        <tr><td colspan="2"><strong>Rata-rata</strong></td><td><strong>${rekap.rata?.toFixed(2) ?? "—"}</strong></td><td><strong>${rekap.huruf ?? "—"}</strong></td><td colspan="2"></td></tr>
        </tbody></table>`;

  return html`<section class="card"><h2>Penilaian ujian proposal</h2>
    <p class="hint">Mengikuti Format Penilaian Ujian Disertasi FIP UNY (8 komponen berbobot, total bobot ${TOTAL_BOBOT.toFixed(1).replace(".", ",")}; konversi huruf A–E).</p>
    ${form}${table}
    <p><a class="btn ghost sm" href="/pendaftaran/${reg.id}/dokumen/form-penilaian" target="_blank">Cetak form penilaian (semua penguji)</a></p></section>`;
}

function nameOfUser(db: DB, id: number) {
  return get<{ nama: string }>(db, "SELECT nama FROM users WHERE id = ?", id)?.nama ?? "—";
}

/* ---------------- profil ---------------- */

export function profilPage(ctx: PageCtx) {
  const u = ctx.user!;
  return layout(
    ctx,
    "Profil",
    html`<h1>Profil</h1><p class="sub">${u.nama} · ${u.email} · ${ROLE_LABEL[u.role]}</p>
    <form class="card" method="post" action="/profil">${csrfField(ctx)}
      <label for="telepon">Nomor WhatsApp untuk notifikasi</label><input id="telepon" name="telepon" value="${u.telepon ?? ""}" placeholder="0812…">
      <label for="nik">NIK (16 digit) — wajib bagi penanda tangan TTE BSrE (Dekan)</label><input id="nik" name="nik" inputmode="numeric" maxlength="16" value="${u.nik ?? ""}">
      <p class="hint">NIK harus sama dengan yang terdaftar pada sertifikat elektronik BSrE.</p>
      <p><button class="btn">Simpan</button></p></form>`,
  );
}

/* ---------------- log pengiriman ---------------- */

export function logPage(ctx: PageCtx, db: DB) {
  const rows = all<{ id: number; channel: string; tujuan: string; subjek: string; status: string; percobaan: number; error: string | null; created_at: string; sent_at: string | null }>(
    db,
    "SELECT id, channel, tujuan, subjek, status, percobaan, error, created_at, sent_at FROM outbox ORDER BY id DESC LIMIT 300",
  );
  const tone: Record<string, string> = { terkirim: "ok", simulasi: "mute", gagal: "err", antri: "warn", dibatalkan: "mute" };
  return layout(
    ctx,
    "Log pengiriman",
    html`<h1>Log pengiriman email & WhatsApp</h1><p class="sub">300 pesan terakhir. Pesan gagal dicoba ulang otomatis hingga 5 kali.</p>
    <div class="card">${rows.length
      ? html`<table><thead><tr><th>#</th><th>Kanal</th><th>Tujuan</th><th>Subjek</th><th>Status</th><th>Waktu</th></tr></thead><tbody>
        ${rows.map((r) => html`<tr><td>${r.id}</td><td>${r.channel === "wa" ? "WhatsApp" : "Email"}</td><td>${r.tujuan}</td><td>${r.subjek}</td>
          <td><span class="badge ${tone[r.status] ?? ""}">${r.status}</span>${r.error ? html`<br><small>${r.error} (percobaan ${r.percobaan})</small>` : ""}</td>
          <td><small>${fmtDateTime(r.sent_at ?? r.created_at)}</small></td></tr>`)}</tbody></table>`
      : html`<p class="empty">Belum ada pesan. Aktifkan kanal di Pengaturan.</p>`}</div>`,
    { wide: true },
  );
}

/* ---------------- verifikasi dokumen ber-TTE (publik, dari QR) ---------------- */

export function verifikasiPage(ctx: PageCtx, db: DB, sha: string) {
  const d = get<{ jenis: string; mode: string; signed_at: string; kode: string; judul: string; nama: string; aktif: number; sha256: string }>(
    db,
    `SELECT s.jenis, s.mode, s.signed_at, s.aktif, s.sha256, r.kode, r.judul, u.nama FROM signed_docs s JOIN registrations r ON r.id = s.reg_id
     JOIN users u ON u.id = s.signer_id WHERE s.sha256 = ?`,
    sha,
  );
  return layout(
    ctx,
    "Verifikasi dokumen",
    html`<h1>Verifikasi dokumen</h1>
    <div class="card">${d
      ? html`<p>${d.aktif ? html`<span class="badge ok">Terdaftar</span>` : html`<span class="badge err">Sudah dibatalkan</span>`} ${d.mode === "bsre" ? html`<span class="badge ok">TTE BSrE</span>` : html`<span class="badge warn">SIMULASI — tidak sah</span>`}</p>
        <dl class="kv"><dt>Dokumen</dt><dd>${d.jenis === "sk" ? "SK Ujian Proposal Disertasi" : "Undangan Ujian Proposal Disertasi"}</dd>
        <dt>Pendaftaran</dt><dd>${d.kode} — ${d.judul}</dd><dt>Penanda tangan</dt><dd>${d.nama}</dd><dt>Waktu</dt><dd>${fmtDateTime(d.signed_at)}</dd>
        <dt>SHA-256</dt><dd><code style="word-break:break-all">${d.sha256}</code></dd></dl>
        <p class="hint">Keabsahan tanda tangan elektronik juga dapat diperiksa dengan mengunggah PDF ke layanan verifikasi resmi BSrE/Komdigi.</p>`
      : html`<p><span class="badge err">Tidak ditemukan</span> Dokumen dengan sidik jari tersebut tidak tercatat.</p>`}</div>`,
  );
}
