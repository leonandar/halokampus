// Antarmuka HRD tanpa proses build. Semua teks masuk lewat textContent, sehingga data tidak pernah ditafsirkan sebagai HTML.
const $app = document.getElementById("app");
let saya = null, acuan = null, urutan = 0;
let kotor = false, alamat = location.hash; // isian tabel yang belum disimpan, dan halaman tempatnya berada

function h(tag, props, ...anak) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "gaya") for (const [p, n] of Object.entries(v)) el.style.setProperty(p, n);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...anak.flat(Infinity).filter((a) => a !== null && a !== undefined && a !== false));
  if (tag === "select" && props?.value !== undefined && props.value !== null) el.value = props.value;
  return el;
}
const JALUR = {
  beranda: "M3 9l7-6 7 6v8h-5v-5H8v5H3z", penilaian: "M6 4H4v13h12V4h-2M7 2.5h6v3H7zM7 11l2 2 4-4", leaderboard: "M3 17v-6h4.5v6M7.5 17V4h5v13M12.5 17V8H17v9M2 17h16", rekap: "M3 4h14v12H3zM3 8.5h14M8 8.5V16",
  pegawai: "M8 9.5a3 3 0 100-6 3 3 0 000 6zM2.5 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13 3.800a3 3 0 010 5.400M15 12.5c1.600.8 2.5 2.400 2.5 4.5", subunit: "M4 17V3h8v14M12 8h4v9M2 17h16M7 6.5h2M7 10h2M7 13.5h2",
  keterlambatan: "M10 17.5a7.5 7.5 0 100-15 7.5 7.5 0 000 15zM10 6v4.5l3 1.800", periode: "M3 5h14v12H3zM3 9h14M7 2.5V6M13 2.5V6", pengaturan: "M3 6h7M14 6h3M12 4v4M3 14h3M10 14h7M8 12v4", menu: "M3 5h14M3 10h14M3 15h14", perisai: "M10 2.5l6 2.2v4.6c0 3.8-2.500 6.700-6 8.200-3.500-1.500-6-4.400-6-8.200V4.700zM7.300 9.800l2 2 3.500-3.800", kunci: "M5 9h10v8H5zM7 9V6.5a3 3 0 016 0V9", keluar: "M8 3H4v14h4M8 10h9M13.5 6.5L17 10l-3.5 3.5",
  peta: "M10 18s6-5.5 6-10A6 6 0 004 8c0 4.5 6 10 6 10zM10 10a2 2 0 100-4 2 2 0 000 4z",
  cek: "M4 10.5l4 4 8-9", silang: "M5 5l10 10M15 5L5 15", naik: "M10 16V4M5 9l5-5 5 5", turun: "M10 4v12M5 11l5 5 5-5" };
function ikon(nama) {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", "0 0 20 20"); svg.setAttribute("class", "ikon"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", JALUR[nama]);
  svg.append(p); return svg;
}
let waktuToast;
function toast(pesan, buruk) {
  const t = document.getElementById("toast");
  t.textContent = pesan; t.className = buruk ? "bad" : "";
  t.hidePopover(); t.showPopover(); // popover: tampil di atas dialog modal
  clearTimeout(waktuToast); waktuToast = setTimeout(() => t.hidePopover(), 5000);
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(saya ? { "x-csrf-token": saya.csrf } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && saya) { saya = null; acuan = null; tampil(); }
    throw new Error(d.pesan ?? "Gagal menghubungi server");
  }
  return d;
}
/** Menjalankan aksi dengan tombol terkunci; galat tampil sebagai pemberitahuan. */
const aksi = (fn) => async (e) => {
  e.preventDefault();
  const b = e.submitter ?? (e.currentTarget.tagName === "BUTTON" ? e.currentTarget : null);
  if (b) b.disabled = true;
  try { await fn(e); } catch (x) { toast(x.message, true); } finally { if (b) b.disabled = false; }
};
const angka = (n, d = 1) => (n === null || n === undefined ? "–" : n.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d }));
const namaBulan = (b) => new Date(`${b}-01T00:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
const labelK = (k) => acuan.kompetensi.find((x) => x.key === k).label;
const lencana = (t, j = "", i) => h("span", { class: `lencana ${j}` }, i && ikon(i), t);
const isian = (label, name, p = {}, bantuan) => h("label", {}, label, bantuan && h("small", {}, bantuan), h("input", { name, ...p }));
const pilih = (label, name, opsi, value, p = {}) => h("label", {}, label, h("select", { name, ...p, value: String(value ?? "") }, opsi.map(([v, t]) => h("option", { value: v }, t))));
const cek = (label, name, checked) => h("label", { class: "cek" }, h("input", { type: "checkbox", name, checked }), label);
const tabel = (kepala, isi, kosong = "Belum ada data.") => isi.length
  ? h("div", { class: "gulir", tabindex: "0", role: "region", "aria-label": "Tabel, dapat digeser" }, h("table", {}, h("thead", {}, h("tr", {}, kepala.map((k) => h("th", { scope: "col", class: { "#": "n", "~": "lebar" }[k[0]] }, k.replace(/^[#~]/, ""))))), h("tbody", {}, isi)))
  : h("p", { class: "redup" }, kosong);
const n = (v) => h("td", { class: "n" }, v);
const medan = (form) => Object.fromEntries(new FormData(form));
function dialog(judul, ...isi) {
  const d = h("dialog", { "aria-label": judul, onclose: () => d.remove() }, h("h2", {}, judul), isi);
  document.body.append(d); d.showModal(); return d;
}
/** Pengganti confirm(): tombol menyebut tindakannya. Mengembalikan true bila disetujui. */
const yakin = (judul, isi, tombol, bahaya) => new Promise((ok) => {
  let setuju = false;
  const d = dialog(judul, h("p", {}, isi), h("div", { class: "baris" }, h("button", { class: bahaya ? "bahaya" : "utama", onclick: () => { setuju = true; d.close(); } }, tombol), h("button", { onclick: () => d.close() }, "Batal")));
  d.addEventListener("close", () => ok(setuju));
});
const tutupTombol = () => h("button", { type: "button", onclick: (e) => e.target.closest("dialog").close() }, "Batal");
const segarkan = async () => { acuan = await api("GET", "/api/acuan"); };
const admin = () => saya.peran === "admin", lihatSemua = () => saya.peran !== "pegawai", kepala = () => acuan.unitDipimpin.length > 0;
const statusPeriode = (p) => (p.status === "buka" ? lencana("Sementara (periode masih buka)", "warn") : lencana("Final", "ok"));
const kosongPeriode = () => h("div", { class: "kartu" }, h("p", {}, admin() ? "Belum ada periode. Buka bulan penilaian pertama di menu Periode." : "Belum ada periode yang dapat ditampilkan."));
const parameter = () => new URLSearchParams(location.hash.split("?")[1] ?? "");
function pemilihPeriode(daftar, terpilih) {
  return pilih("Bulan", "periode", daftar.map((p) => [String(p.id), `${namaBulan(p.bulan)}${p.status === "buka" ? " (berjalan)" : ""}`]), terpilih.id, { onchange: (e) => { const v = e.target.value; if (kotor) e.target.value = String(terpilih.id); ubahParameter("periode", v); } });
}
function ubahParameter(k, v) { const q = parameter(); v ? q.set(k, v) : q.delete(k); location.hash = `${location.hash.split("?")[0]}?${q}`; }

// ---------------------------------------------------------------- komponen skor
const NS = "http://www.w3.org/2000/svg";
const svgEl = (t, a, isi) => { const x = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) x.setAttribute(k, v); if (isi !== undefined) x.textContent = isi; return x; };
/** Skor enam bulan terakhir sebagai tiang tipis dari nol; nilai tertulis di atas tiap tiang. */
function kartuTren(judul, semua) {
  const t = semua.slice(-6), kini = t.at(-1), lalu = t.at(-2), beda = lalu ? Math.round((kini.nilai - lalu.nilai) * 10) / 10 : null;
  const singkat = (b) => new Date(`${b}-01T00:00:00`).toLocaleDateString("id-ID", { month: "short" });
  return h("section", { class: "kartu p-tren" }, h("h2", {}, judul), !kini ? h("p", { class: "redup" }, "Tampil setelah ada bulan yang ditutup dengan data lengkap.") : [
    h("p", { class: "utama-angka" }, h("span", { class: "besar" }, angka(kini.nilai)), h("span", { class: "redup" }, namaBulan(kini.bulan), beda !== null && h("span", { class: "blok" }, beda === 0 ? "Sama dengan bulan sebelumnya" : [ikon(beda > 0 ? "naik" : "turun"), `${beda > 0 ? "Naik" : "Turun"} ${angka(Math.abs(beda))} dari ${singkat(lalu.bulan)}`]))),
    h("ol", { class: "tiang", "aria-label": "Skor per bulan" }, t.map((x) => h("li", {}, h("span", { class: "n" }, angka(x.nilai)), h("div", {}, h("i", { gaya: { height: `${x.nilai}%` } })), h("small", {}, singkat(x.bulan)))))]);
}
function cincin(persen, besar, kecil) {
  const svg = svgEl("svg", { viewBox: "0 0 120 120", "aria-hidden": "true" });
  svg.append(svgEl("circle", { cx: 60, cy: 60, r: 51, class: "c-dasar" }));
  if (persen > 0) svg.append(svgEl("circle", { cx: 60, cy: 60, r: 51, class: "c-isi", pathLength: 100, "stroke-dasharray": `${persen} 100`, transform: "rotate(-90 60 60)" }));
  return h("div", { class: "cincin" }, svg, h("div", {}, h("b", {}, besar), h("small", {}, kecil)));
}
const pil = (l, { selesai, jumlah }, kelas) => { const persen = jumlah ? Math.round((selesai / jumlah) * 100) : 0; return h("div", { class: "pil" }, h("div", {}, h("span", {}, l), h("b", { class: "n" }, `${selesai}/${jumlah}`)), h("div", { class: `pil-bar ${kelas}` }, h("i", { gaya: { width: `${persen}%` } }))); };
const jumlah = (nama, l, v) => h("div", { class: "jumlah" }, h("span", { class: "bulat" }, ikon(nama)), h("dt", {}, l), h("dd", { class: "n" }, String(v)));
/** Bilah bersegmen; setiap ruas punya keterangan tertulis di bawahnya. */
const ruas = (bagian) => [h("div", { class: "ruas", "aria-hidden": "true" }, bagian.filter((b) => b.nilai).map((b) => h("i", { class: b.kelas, gaya: { "flex-grow": String(b.nilai) } }))),
  h("ul", { class: "ket" }, bagian.map((b) => h("li", {}, h("i", { class: b.kelas }), h("span", {}, b.label), h("b", { class: "n" }, String(b.nilai)))))];
const akordeon = (butir) => h("section", { class: "kartu p-rinci" }, butir.filter(Boolean).map(([judul, ...isi], i) => h("details", { open: i === 0 }, h("summary", {}, judul), h("div", { class: "isi-rinci" }, isi))));
const daftarGelap = (judul, angkaKanan, butir, kaki) => h("section", { class: "gelap" }, h("div", { class: "gelap-atas" }, h("h2", {}, judul), h("span", { class: "n" }, angkaKanan)), h("ul", {}, butir), kaki);
/** Kartu foto besar dengan nama di atasnya. */
const kartuFoto = (id, nama, keterangan, skor, tombol) => h("section", { class: "kartu-foto p-foto" }, foto(id, nama, "besar-foto"), h("div", { class: "nama-besar" }, h("div", {}, h("b", {}, nama), h("span", {}, keterangan)), skor && h("span", { class: "skor-pil n" }, skor), tombol));
/** Foto pegawai, atau inisial bila belum ada. */
function foto(id, nama, kelas = "") {
  const v = acuan?.foto[id];
  return v ? h("img", { class: `foto ${kelas}`, src: `/api/foto/${id}?v=${v}`, alt: kelas ? `Foto ${nama}` : "", loading: "lazy" })
    : h("span", { class: `foto ${kelas}`, "aria-hidden": "true" }, nama.split(/\s+/).filter((x) => /^\p{L}/u.test(x)).slice(0, 2).map((x) => x[0].toUpperCase()).join(""));
}
/** Memotong foto menjadi persegi 480 px di peramban; data lokasi (EXIF) ikut terhapus. */
async function siapkanFoto(berkas) {
  const gambar = await createImageBitmap(berkas).catch(() => { throw new Error("Berkas ini tidak dapat dibaca sebagai foto. Pakai JPG atau PNG."); });
  const sisi = Math.min(gambar.width, gambar.height), kanvas = h("canvas", { width: 480, height: 480 }), c = kanvas.getContext("2d");
  c.fillStyle = "#fff"; c.fillRect(0, 0, 480, 480);
  c.drawImage(gambar, (gambar.width - sisi) / 2, (gambar.height - sisi) / 3, sisi, sisi, 0, 0, 480, 480);
  return new Promise((ok) => kanvas.toBlob(ok, "image/jpeg", 0.85));
}
function blokFoto(g) {
  const boleh = admin() || g.id === saya.id;
  const input = h("input", { type: "file", accept: "image/*", class: "sr", tabindex: "-1", "aria-label": `Pilih foto ${g.nama}`, onchange: async () => {
    if (!input.files[0]) return;
    try {
      const r = await fetch(`/api/foto/${g.id}`, { method: "PUT", headers: { "content-type": "image/jpeg", "x-csrf-token": saya.csrf }, body: await siapkanFoto(input.files[0]) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).pesan ?? "Foto gagal diunggah");
      await segarkan(); toast("Foto tersimpan"); tampil();
    } catch (e) { toast(e.message, true); input.value = ""; }
  } });
  return boleh && h("div", { class: "blok-foto" }, [input, h("button", { type: "button", onclick: () => input.click() }, acuan.foto[g.id] ? "Ganti foto" : "Unggah foto"),
    acuan.foto[g.id] && h("button", { type: "button", class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus foto?", "Foto diganti dengan inisial nama.", "Hapus foto", true))) return; await api("DELETE", `/api/foto/${g.id}`); await segarkan(); tampil(); }) }, "Hapus")]);
}
/** Diagram laba-laba: skor terhadap syarat minimal. Angka tercantum pada label, jadi tidak bergantung pada arahan kursor. */
function radar(komponen) {
  const R = 100, CX = 190, CY = 150, N = komponen.length, el = svgEl;
  const pos = (i, v) => { const s = (i / N) * 2 * Math.PI - Math.PI / 2; return [CX + Math.cos(s) * R * v / 100, CY + Math.sin(s) * R * v / 100]; };
  const poli = (f) => komponen.map((k, i) => pos(i, f(k)).map((x) => x.toFixed(1)).join(",")).join(" ");
  const svg = el("svg", { viewBox: "2 20 376 252", class: "radar", role: "img", "aria-label": `Diagram kompetensi. ${komponen.map((k) => `${labelK(k.key)} ${angka(k.skor)}, syarat ${k.minimum}`).join("; ")}` });
  for (const v of [25, 50, 75, 100]) svg.append(el("polygon", { points: poli(() => v), class: "jaring" }));
  komponen.forEach((_, i) => { const [x, y] = pos(i, 100); svg.append(el("line", { x1: CX, y1: CY, x2: x, y2: y, class: "jaring" })); });
  const lengkap = komponen.every((k) => k.skor !== null);
  if (lengkap) svg.append(el("polygon", { points: poli((k) => k.skor), class: "r-skor" }));
  svg.append(el("polygon", { points: poli((k) => k.minimum), class: "r-syarat" }));
  komponen.forEach((k, i) => {
    if (k.skor !== null) { const [x, y] = pos(i, k.skor); svg.append(el("circle", { cx: x, cy: y, r: 4, class: "r-titik" })); }
    const [x, y] = pos(i, 116), dx = x - CX, t = el("text", { x, y: y - 2, "text-anchor": Math.abs(dx) < 12 ? "middle" : dx > 0 ? "start" : "end" });
    t.append(el("tspan", { x }, PENDEK[k.key]), el("tspan", { x, dy: 14, class: "r-angka" }, angka(k.skor)));
    svg.append(t);
  });
  return [svg, h("div", { class: "legenda" }, h("span", {}, h("i", { class: "l-skor" }), "Skor"), h("span", {}, h("i", { class: "l-syarat" }), "Syarat minimal sub unit")), !lengkap && h("p", { class: "redup" }, "Bidang skor tergambar setelah ketujuh kompetensi terisi.")];
}
const sisa = (t) => (t.sisaBulan > 2 ? ` Tersisa ${t.sisaBulan} bulan.` : ` Tersisa ${t.sisaBulan} bulan, jadi yang belum terkejar sebaiknya masuk rencana awal ${t.tahun + 1}.`);
function kartuTarget(t) {
  const isi = !t ? h("p", { class: "redup" }, "Target dan saran muncul setelah periode pertama ditutup.") : [
    h("p", {}, h("b", {}, `${t.tercapai} dari ${t.dinilai} target tercapai`), ` berdasarkan hasil ${namaBulan(t.dasarBulan)}.`, sisa(t),
      t.proyeksi !== null && t.butir.length > 0 && t.proyeksi > t.total && ` Bila saran di bawah tercapai${t.butir.some((b) => b.key === "formal") ? " (tanpa pendidikan formal)" : ""}, skor total naik dari ${angka(t.total)} menjadi sekitar ${angka(t.proyeksi)}.`),
    t.butir.length ? h("ol", { class: "saran" }, t.butir.map((b) => h("li", {}, h("div", { class: "saran-judul" }, h("b", {}, labelK(b.key)), h("span", { class: "n redup" }, `Skor ${angka(b.skor)}, target ${angka(b.target, 0)}`), b.dampak > 0 && lencana(`+${angka(b.dampak)} skor total`)), h("p", {}, b.saran))))
      : h("p", { class: "redup" }, "Semua target yang sudah dinilai tercapai. Pertahankan, dan pertimbangkan menjadi mentor bagi rekan.")];
  return h("section", { class: "kartu" }, h("h2", {}, t ? `Target ${t.tahun} dan saran pencapaian` : "Target tahunan"), isi);
}
const PENDEK = { formal: "Formal", nonformal: "Nonformal", komunikasi: "Komunikasi", teknis: "Teknis", it: "IT", kerjasama: "Kerja sama", ketepatan: "Ketepatan" };
const batang = (persen) => h("div", { class: "meter" }, h("i", { gaya: { width: `${persen}%` } }));
const kekurangan = (r) => r.komponen.filter((k) => k.memenuhi === false);

/** Isi utama di kiri, ringkasan di kanan (di ponsel ringkasan berada di bawah). */
const duaKolom = (utama, sisi) => h("div", { class: "tata" }, h("div", { class: "tata-utama" }, utama), h("div", { class: "tata-sisi" }, sisi));
const periodeAwal = (daftar) => daftar.find((p) => String(p.id) === parameter().get("periode")) ?? daftar.find((p) => p.status === "tutup") ?? daftar[0];
const KELOLA = ["pegawai", "peta", "subunit", "keterlambatan", "periode", "pengaturan"];
const PUSAT = [-7.7956, 110.3695]; // Yogyakarta: tampilan awal sebelum ada titik
/** Menyiapkan peta setelah wadahnya tampil, dan membersihkannya saat halaman ditinggalkan. */
function buatPeta(wadah, siap) {
  let peta;
  const amati = new ResizeObserver(async () => {
    if (!wadah.isConnected) { amati.disconnect(); peta?.remove(); peta = null; return; }
    if (peta) return peta.invalidateSize();
    if (peta === null || !wadah.clientWidth) return;
    peta = null;
    try {
      const L = await import("/leaflet.js");
      if (!wadah.isConnected) return;
      peta = L.map(wadah, { attributionControl: true }).setView(PUSAT, 11);
      peta.attributionControl.setPrefix(false);
      let gagal = false;
      // Hanya alamat situs ini (tanpa halaman) yang dikirim sebagai perujuk, sesuai syarat pemakaian OpenStreetMap.
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, referrerPolicy: "origin", attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Kontributor OpenStreetMap</a>' })
        .on("tileerror", () => { if (!gagal) { gagal = true; toast("Gambar peta tidak dapat dimuat. Periksa sambungan internet.", true); } }).addTo(peta);
      siap(L, peta);
    } catch { toast("Peta tidak dapat dibuka. Muat ulang halaman ini.", true); }
  });
  amati.observe(wadah);
}
const penanda = (L, p) => L.marker([p.lat, p.lng], { title: p.nama, alt: p.nama, icon: L.divIcon({ className: "pin", html: foto(p.id, p.nama), iconSize: [44, 44], iconAnchor: [22, 50], popupAnchor: [0, -48] }) });
async function formAlamat(p) {
  const awal = await api("GET", `/api/alamat/${p.id}`), wadah = h("div", { class: "peta kecil", role: "region", "aria-label": "Peta untuk menandai rumah" });
  let taruh = () => {};
  const baca = (t) => { const m = t.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/); return m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180 ? [Number(m[1]), Number(m[2])] : null; };
  const tulis = (lat, lng) => { titik.value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`; taruh(lat, lng); };
  const lTitik = isian("Koordinat", "titik", { value: awal.lat === null ? "" : `${awal.lat}, ${awal.lng}`, placeholder: "-7.795600, 110.369500", autocomplete: "off", oninput: () => { const t = baca(titik.value); if (t) taruh(...t, true); } }, "Terisi saat Anda mengetuk peta. Bisa juga ditempel dari Google Maps.");
  const titik = lTitik.querySelector("input");
  const d = h("dialog", { "aria-labelledby": "judul-alamat" }, h("h2", { id: "judul-alamat" }, `Alamat ${p.nama}`), h("p", { class: "redup" }, "Boleh dikosongkan. Dipakai untuk peta alamat pegawai dan hanya terlihat oleh pemiliknya, admin HRD, dan pimpinan."),
    h("form", { onsubmit: aksi(async (e) => {
      const m = medan(e.target), t = m.titik.trim() ? baca(m.titik) : [null, null];
      if (!t) throw new Error("Koordinat belum benar. Contoh: -7.795600, 110.369500");
      await api("PUT", `/api/alamat/${p.id}`, { alamat: m.alamat, lat: t[0], lng: t[1] });
      d.close(); toast(m.alamat.trim() ? "Alamat tersimpan" : "Alamat dihapus"); tampil();
    }) }, h("label", {}, "Alamat rumah", h("textarea", { name: "alamat", rows: 2, maxlength: 300, value: awal.alamat })), h("p", { class: "redup" }, "Ketuk letak rumah pada peta. Penandanya bisa digeser."), wadah, lTitik,
      p.id === saya.id && navigator.geolocation && h("button", { type: "button", onclick: () => navigator.geolocation.getCurrentPosition((x) => tulis(x.coords.latitude, x.coords.longitude), () => toast("Lokasi tidak dapat dibaca. Izinkan akses lokasi atau ketuk peta.", true), { enableHighAccuracy: true, timeout: 15000 }) }, "Pakai lokasi saya sekarang"),
      h("div", { class: "baris" }, h("button", { class: "utama" }, "Simpan alamat"), h("button", { type: "button", onclick: () => d.close() }, "Batal"))));
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
  buatPeta(wadah, (L, peta) => {
    let m;
    taruh = (lat, lng, pusatkan) => {
      if (m) m.setLatLng([lat, lng]); else m = penanda(L, { ...p, lat, lng }).addTo(peta).on("dragend", () => { const x = m.getLatLng(); tulis(x.lat, x.lng); });
      m.dragging.enable();
      if (pusatkan || !peta.getBounds().contains([lat, lng])) peta.setView([lat, lng], Math.max(peta.getZoom(), 16));
    };
    peta.on("click", (e) => { const x = e.latlng.wrap(); tulis(x.lat, x.lng); });
    const t = baca(titik.value); if (t) taruh(...t, true);
  });
}
/** Panduan admin pada pemakaian pertama, sampai periode pertama dibuka. */
async function langkahAwal() {
  const pegawai = (await api("GET", "/api/pegawai")).filter((p) => p.dinilai && p.aktif).length;
  const langkah = [[acuan.subUnit.length > 0, "Buat sub unit", "Isi lokasi dan syarat minimal kompetensinya.", "#/subunit"], [pegawai > 0, "Tambahkan pegawai", "Tetapkan kategori, sub unit, dan pendidikannya.", "#/pegawai"],
    [acuan.subUnit.some((u) => u.kepalaId), "Tetapkan kepala sub unit", "Kepala menilai anggota unitnya sebagai atasan.", "#/subunit"], [false, "Buka periode penilaian", "Penilai sejawat dibagi otomatis.", "#/periode"]];
  const berikut = langkah.findIndex((l) => !l[0]);
  return h("div", { class: "kartu" }, h("h2", {}, "Menyiapkan penilaian pertama"), h("ol", { class: "langkah" }, langkah.map(([beres, judul, ket, tautan], i) => h("li", { "aria-current": i === berikut && "step" }, h("div", {}, h("a", { href: tautan }, judul), h("div", { class: "redup" }, ket)), beres && lencana("Selesai", "ok", "cek")))));
}

// ---------------------------------------------------------------- halaman
const halaman = {
  async beranda() {
    const isi = [h("h1", {}, `Selamat datang, ${saya.nama}`)];
    const tugas = (await api("GET", "/api/tugas")).map((p) => ({ ...p, sisa: p.tugas.filter((t) => !t.selesai).length }));
    for (const p of tugas.filter((x) => x.sisa)) isi.push(h("div", { class: "pesan" }, `Ada ${p.sisa} penilaian ${namaBulan(p.periode.bulan)} yang belum Anda isi. `, h("a", { href: "#/penilaian" }, "Isi sekarang")));
    if (!lihatSemua()) return [...isi, ...(await halaman.profil(saya.id, true))];
    if (!acuan.periode.length) return [...isi, admin() ? await langkahAwal() : kosongPeriode()];
    const { tren, pegawai, final: f, berjalan: j } = await api("GET", "/api/dasbor");
    const orang = (o, kanan) => h("li", {}, foto(o.pegawaiId, o.nama), h("div", {}, h("a", { href: `#/profil/${o.pegawaiId}` }, o.nama), h("div", { class: "redup" }, o.subUnit ?? "Tanpa sub unit")), kanan);
    const beres = j && [j.atasan, j.sejawat, j.keterlambatan].every((x) => x.selesai >= x.jumlah), ada = f && f.lengkap > 0;
    isi.push(h("div", { class: "pembuka" },
      h("section", { class: "pengisian" }, h("h2", {}, j ? `Pengisian ${namaBulan(j.periode.bulan)}` : "Tidak ada periode berjalan"),
        admin() && h("a", { class: `tombol ${beres || !j ? "utama" : ""}`, href: "#/periode" }, j ? "Kelola periode" : "Buka periode"),
        j ? h("div", { class: "deret-pil" }, pil("Atasan", j.atasan, "tua"), pil("Sejawat", j.sejawat, "aksen"), pil("Keterlambatan", j.keterlambatan, "arsir")) : h("p", { class: "redup" }, "Buka bulan berikutnya untuk mulai mengumpulkan penilaian."),
        beres && h("p", {}, "Semua data masuk. Periode siap ditutup dan diterbitkan.")),
      h("dl", { class: "deret-jumlah" }, jumlah("pegawai", "Pegawai dinilai", pegawai), jumlah("subunit", "Sub unit", acuan.subUnit.length), ada && jumlah("penilaian", "Memenuhi syarat", f.memenuhi))));
    const kartuRata = kartuTren("Rata-rata skor", tren.map((t) => ({ bulan: t.bulan, nilai: t.rata })));
    if (!ada) return [...isi, kartuRata];
    const juara = f.teratas[0], tepat = f.kompetensi.find((k) => k.key === "ketepatan").memenuhi, bulan = namaBulan(f.periode.bulan);
    isi.push(h("div", { class: "papan" },
      h("a", { class: "tautan-foto p-foto", href: `#/profil/${juara.pegawaiId}` }, kartuFoto(juara.pegawaiId, juara.nama, `Skor tertinggi ${bulan}`, angka(juara.total, 2))),
      kartuRata,
      h("section", { class: "kartu p-cincin" }, h("h2", {}, "Ketepatan waktu"), cincin((tepat / f.lengkap) * 100, `${Math.round((tepat / f.lengkap) * 100)}%`, `${tepat} dari ${f.lengkap}`), h("p", { class: "redup tengah" }, "pegawai memenuhi syarat ketepatan waktu")),
      h("div", { class: "p-kanan" }, h("section", { class: "kartu" }, h("h2", {}, "Syarat kompetensi"), ruas([{ label: "Memenuhi semua", nilai: f.sebaran.memenuhi, kelas: "r-aksen" }, { label: "Kurang 1–2 kompetensi", nilai: f.sebaran.sedikit, kelas: "r-tua" }, { label: "Kurang 3 atau lebih", nilai: f.sebaran.banyak, kelas: "r-abu" }])),
        daftarGelap(`Target ${f.fokus.tahun}`, `${f.fokus.tercapai}/${f.fokus.pegawai}`, f.fokus.butir.map((b) => h("li", {}, h("div", {}, h("b", {}, labelK(b.key)), h("small", {}, `${b.jumlah} pegawai di bawah target, rata-rata kurang ${angka(b.rataSelisih)} poin`), h("p", {}, b.saran)))),
          h("p", { class: "gelap-kaki" }, `${f.fokus.tercapai} dari ${f.fokus.pegawai} pegawai mencapai semua target.${sisa(f.fokus)}`))),
      akordeon([...[["tendik", f.teratas], ["dosen", f.teratasDosen]].filter((x) => x[1].length).map(([k, x]) => [f.teratasDosen.length ? `Peringkat teratas ${k}` : "Peringkat teratas", h("ol", { class: "orang" }, x.map((o) => orang(o, h("b", { class: "n" }, angka(o.total, 2))))), h("a", { href: `#/leaderboard?periode=${f.periode.id}&kelompok=${k}` }, "Buka leaderboard")]),
        ["Perlu pengembangan", f.perhatian.length ? h("ul", { class: "orang" }, f.perhatian.map((o) => orang(o, h("span", { class: "redup kanan", title: o.kurang.map(labelK).join(", ") }, `${o.kurang.length} kurang`)))) : h("p", { class: "redup" }, "Semua pegawai memenuhi syarat sub unitnya."), h("a", { href: `#/rekap?periode=${f.periode.id}` }, "Buka rekap kompetensi")]]),
      h("div", { class: "p-tengah" }, h("section", { class: "kartu" }, h("h2", {}, "Pegawai yang memenuhi syarat per kompetensi"), [...f.kompetensi].sort((a, b) => a.memenuhi - b.memenuhi).map((k) => h("div", { class: "syarat" }, h("span", {}, labelK(k.key).replace(" (keterlambatan)", "")), batang((k.memenuhi / f.lengkap) * 100), h("span", { class: "n" }, `${k.memenuhi}/${f.lengkap}`)))),
        h("section", { class: "kartu" }, h("h2", {}, "Perbandingan sub unit"), tabel(["Sub unit", "#Rata-rata", "#Memenuhi syarat"], f.unit.map((u) => h("tr", {}, h("td", {}, u.nama), n(angka(u.rata)), n(`${u.memenuhi} dari ${u.jumlah}`))))))));
    return isi;
  },

  async penilaian() {
    const data = await api("GET", "/api/tugas");
    const petunjuk = { komunikasi: "Menyampaikan dan menerima informasi dengan jelas dan santun", teknis: "Menguasai pekerjaan pokok sesuai bidangnya", it: "Menggunakan perangkat dan aplikasi yang dibutuhkan pekerjaannya", kerjasama: "Membantu rekan dan menyelesaikan pekerjaan bersama" };
    const skala = ["Sangat kurang", "Kurang", "Cukup", "Baik", "Sangat baik"];
    const kartu = (p, t) => {
      const status = h("span", {}, t.selesai ? lencana("Terkirim", "ok", "cek") : lencana("Belum diisi", "warn"));
      const d = h("details", { class: "kartu", "data-tugas": true }, h("summary", {}, foto(t.targetId, t.nama), h("span", {}, t.nama), h("span", { class: "redup" }, `${t.kategori}${t.subUnit ? ` · ${t.subUnit}` : ""}`), status),
        h("form", { onsubmit: aksi(async (e) => {
          const m = medan(e.target);
          await api("POST", "/api/penilaian", { periodeId: p.id, targetId: t.targetId, jenis: t.jenis, nilai: Object.fromEntries(acuan.perilaku.map((k) => [k, Number(m[k])])), catatan: m.catatan });
          status.replaceChildren(lencana("Terkirim", "ok", "cek")); t.selesai = true; d.open = false; perbarui();
          const lanjut = [...document.querySelectorAll("details[data-tugas]")].find((x) => !x.tugas.selesai);
          (lanjut ?? d).open = !!lanjut; (lanjut ?? d).querySelector("summary").focus();
          toast(`Penilaian untuk ${t.nama} tersimpan`);
        }) }, acuan.perilaku.map((k) => h("fieldset", {}, h("legend", {}, labelK(k), h("small", {}, petunjuk[k])), h("div", { class: "skala" }, skala.map((s, i) => h("label", {}, h("input", { type: "radio", name: k, value: String(i + 1), required: true, checked: t.nilai?.[k] === i + 1 }), h("b", {}, i + 1), h("span", {}, s)))))),
          h("label", {}, "Catatan (opsional)", h("small", {}, t.jenis === "sejawat" ? "Ditampilkan tanpa nama kepada rekan Anda setelah periode ditutup. Hindari menulis hal yang menunjukkan identitas Anda." : "Ditampilkan kepada pegawai sebagai catatan atasan setelah periode ditutup."), h("textarea", { name: "catatan", maxlength: "1000", rows: "2" }, t.catatan)),
          h("button", { class: "utama" }, t.selesai ? "Perbarui penilaian" : "Kirim penilaian")));
      d.tugas = t; return d;
    };
    const semua = data.flatMap((x) => x.tugas), kemajuan = h("p", { class: "redup", role: "status" }), ring = h("div");
    const perbarui = () => { kemajuan.textContent = semua.length ? `${semua.filter((t) => t.selesai).length} dari ${semua.length} penilaian terkirim. Jawaban dapat diperbarui sampai periode ditutup.` : ""; const ok = semua.filter((t) => t.selesai).length; ring.replaceChildren(cincin(semua.length ? (ok / semua.length) * 100 : 0, `${ok}/${semua.length}`, "terkirim")); };
    perbarui();
    const isi = [];
    for (const { periode: p, tugas } of data) for (const [j, judul] of [["atasan", "Penilaian bawahan"], ["sejawat", "Penilaian sejawat"]]) {
      const x = tugas.filter((t) => t.jenis === j);
      if (x.length) isi.push(h("section", {}, h("h2", {}, `${judul}, ${namaBulan(p.bulan)}`), x.map((t) => kartu(p, t))));
    }
    if (!semua.length) return [h("h1", {}, "Penilaian"), h("section", { class: "kartu kosong" }, h("span", { class: "bulat" }, ikon("penilaian")), h("h2", {}, "Tidak ada tugas penilaian"), h("p", { class: "redup" }, "Tugas muncul di sini setelah Admin HRD membuka periode dan membagi penilai."), admin() && h("a", { class: "tombol", href: "#/periode" }, "Kelola periode"))];
    return [h("h1", {}, "Penilaian"), duaKolom(isi, [h("section", { class: "kartu" }, h("h2", {}, "Kemajuan Anda"), ring, kemajuan),
      h("section", { class: "gelap" }, h("div", { class: "gelap-atas" }, h("h2", {}, "Panduan menilai")), h("ul", {}, acuan.perilaku.map((k) => h("li", {}, h("div", {}, h("b", {}, labelK(k)), h("small", {}, petunjuk[k]))))), h("p", { class: "gelap-kaki" }, "Nilai pekerjaan bulan ini, bukan kedekatan pribadi. Nama penilai sejawat tidak ditampilkan."))])];
  },

  async leaderboard() {
    const daftar = acuan.periode.filter((p) => lihatSemua() || p.status === "tutup");
    if (!daftar.length) return [h("h1", {}, "Leaderboard bulanan"), kosongPeriode()];
    const q = parameter(), p = periodeAwal(daftar);
    const d = await api("GET", `/api/leaderboard?periode=${p.id}&subUnit=${q.get("subUnit") ?? ""}&kategori=${q.get("kategori") ?? ""}&kelompok=${q.get("kelompok") ?? ""}`), adaDosen = acuan.kategori.some((k) => k.kelompok === "dosen");
    const gerak = (r) => { if (!d.bulanPembanding) return "–"; if (r.rankLalu === null) return "Baru"; const x = r.rankLalu - r.rank; return x === 0 ? "Tetap" : [ikon(x > 0 ? "naik" : "turun"), h("span", { class: "sr" }, x > 0 ? "naik " : "turun "), Math.abs(x)]; };
    const semua = [["", "Semua"]], gerakTeks = (x) => { const g = x.rankLalu === null ? 0 : x.rankLalu - x.rank; return !d.bulanPembanding ? "" : x.rankLalu === null ? ", baru" : g === 0 ? ", tetap" : `, ${g > 0 ? "naik" : "turun"} ${Math.abs(g)}`; }, juara = d.baris.length >= 3 ? d.baris.slice(0, 3) : [], sisanya = d.baris.slice(juara.length);
    return [h("h1", {}, "Leaderboard bulanan"), h("div", { class: "baris" }, pemilihPeriode(daftar, p),
      lihatSemua() && adaDosen && pilih("Kelompok", "kl", [["tendik", "Tendik"], ["dosen", "Dosen"]], d.kelompok, { onchange: (e) => { const x = parameter(); x.delete("kategori"); x.delete("subUnit"); x.set("kelompok", e.target.value); location.hash = `#/leaderboard?${x}`; } }),
      lihatSemua() && pilih("Sub unit", "su", [...semua, ...acuan.subUnit.map((u) => [String(u.id), u.nama])], q.get("subUnit"), { onchange: (e) => ubahParameter("subUnit", e.target.value) }),
      lihatSemua() && pilih("Kategori staf", "ka", [...semua, ...acuan.kategori.filter((k) => k.kelompok === d.kelompok).map((k) => [String(k.id), k.nama])], q.get("kategori"), { onchange: (e) => ubahParameter("kategori", e.target.value) })),
      !lihatSemua() && d.saya && h("section", { class: "gelap posisi" }, h("h2", {}, "Posisi Anda"), h("b", { class: "n" }, `Peringkat ${d.saya.rank} dari ${d.jumlah}`), h("span", { class: "n" }, `Skor ${angka(d.saya.total, 2)}`)),
      juara.length > 0 && h("div", { class: "podium" }, juara.map((x) => { const k = kartuFoto(x.pegawaiId, x.nama, `Peringkat ${x.rank}${gerakTeks(x)}. ${x.subUnit ?? "Tanpa sub unit"}`, angka(x.total, 2)); return lihatSemua() ? h("a", { class: "tautan-foto", href: `#/profil/${x.pegawaiId}` }, k) : k; })),
      h("div", { class: "kartu papan-skor" }, h("p", {}, statusPeriode(p), " ", h("span", { class: "redup" }, d.belumLengkap ? `${d.belumLengkap} pegawai belum masuk peringkat karena datanya belum lengkap. ` : "", d.bulanPembanding ? `Naik/turun dibandingkan ${namaBulan(d.bulanPembanding)}. ` : "", adaDosen && `Peringkat khusus ${d.kelompok}.`)),
        (sisanya.length > 0 || !juara.length) && tabel(["#No.", "Nama", "~Kategori", "~Sub unit", "#Skor", "#Naik/turun"],
          sisanya.map((r) => h("tr", { class: r.pegawaiId === saya.id && "saya" }, n(h("span", { class: `peringkat ${r.rank <= 3 ? "atas3" : ""}` }, r.rank)), h("td", {}, h("div", { class: "nama-foto" }, foto(r.pegawaiId, r.nama), h("div", {}, lihatSemua() ? h("a", { href: `#/profil/${r.pegawaiId}` }, r.nama) : r.nama, h("div", { class: "redup hp" }, r.subUnit ?? "–")))), h("td", { class: "lebar" }, r.kategori), h("td", { class: "lebar" }, r.subUnit ?? "–"), n(angka(r.total, 2)), n(gerak(r)))), "Belum ada pegawai dengan skor lengkap."))];
  },

  async rekap() {
    if (!acuan.periode.length) return [h("h1", {}, "Rekap kompetensi"), kosongPeriode()];
    const q = parameter();
    const p = periodeAwal(acuan.periode);
    const su = q.get("subUnit") ?? "";
    const r = (await api("GET", `/api/rekap?periode=${p.id}`)).filter((x) => !su || String(x.subUnitId) === su);
    const hit = (f) => r.filter((x) => f(x, kekurangan(x).length)).length;
    const unit = acuan.subUnit.filter((u) => lihatSemua() || acuan.unitDipimpin.includes(u.id));
    return [h("h1", {}, "Rekap kompetensi"), h("div", { class: "baris" }, pemilihPeriode(acuan.periode, p), pilih("Sub unit", "su", [["", "Semua"], ...unit.map((u) => [String(u.id), u.nama])], su, { onchange: (e) => ubahParameter("subUnit", e.target.value) })),
      r.length > 0 && h("div", { class: "bagi" },
        h("section", { class: "kartu" }, h("h2", {}, "Pemenuhan syarat"), ruas([{ label: "Memenuhi semua", nilai: hit((x, k) => x.lengkap && !k), kelas: "r-aksen" }, { label: "Kurang 1–2 kompetensi", nilai: hit((x, k) => x.lengkap && k > 0 && k < 3), kelas: "r-tua" }, { label: "Kurang 3 atau lebih", nilai: hit((x, k) => x.lengkap && k > 2), kelas: "r-abu" }, { label: "Data belum lengkap", nilai: hit((x) => !x.lengkap), kelas: "r-garis" }])),
        h("section", { class: "kartu" }, h("h2", {}, "Rata-rata skor per kompetensi"), acuan.kompetensi.map((k) => { const v = r.map((x) => x.komponen.find((y) => y.key === k.key).skor).filter((x) => x !== null), a = v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; return h("div", { class: "syarat" }, h("span", {}, k.label.replace(" (keterlambatan)", "")), batang(a ?? 0), h("span", { class: "n" }, angka(a))); }))),
      h("div", { class: "kartu" }, h("p", {}, statusPeriode(p), " ", h("span", { class: "redup" }, h("span", { class: "kurang" }, ikon("silang"), "Merah"), " berarti di bawah syarat minimal sub unit. Tanda – berarti data belum ada.")),
        h("div", { class: "lekat" }, tabel(["Nama", "~Sub unit", ...acuan.kompetensi.map((k) => `#${PENDEK[k.key]}`), "#Total", "Syarat"], r.map((x) => {
          const kr = kekurangan(x);
          return h("tr", {}, h("td", {}, h("a", { href: `#/profil/${x.pegawaiId}` }, x.nama)), h("td", { class: "lebar" }, x.subUnit ?? "–"),
            x.komponen.map((k) => h("td", { class: `n ${k.memenuhi === false ? "kurang" : ""}`, title: `Syarat minimal ${k.minimum}` }, k.memenuhi === false && ikon("silang"), angka(k.skor))),
            h("td", { class: `n ${x.lengkap ? "" : "redup"}`, title: x.lengkap ? null : "Sementara: baru dari kompetensi yang sudah terisi" }, angka(x.total, 2)), h("td", {}, !x.subUnitId ? lencana("Tanpa sub unit") : kr.length ? lencana(`${kr.length} kurang`, "bad") : x.lengkap ? lencana("Memenuhi", "ok") : lencana("Belum lengkap", "warn")));
        }))))];
  },

  async profil(id, ringkas) {
    const d = await api("GET", `/api/pegawai/${Number(id)}`);
    const { pegawai: g, riwayat } = d;
    const dipilih = riwayat.find((x) => String(x.periode.id) === parameter().get("periode")) ?? riwayat[0];
    const isi = [!ringkas && h("h1", {}, g.nama)];
    const data = ["Data pegawai", h("dl", { class: "data" }, [["NIP", g.nip], ["Kategori", g.kategori], ["Sub unit", g.subUnit ?? "Belum ditempatkan"], ["Pendidikan", `${g.pendidikan}${g.jurusan ? ` ${g.jurusan}` : ""}`]].map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v))))];
    const potret = kartuFoto(g.id, g.nama, g.kategori, null, blokFoto(g));
    if (dipilih) {
      const k = dipilih.komponen, lolos = k.filter((x) => x.memenuhi).length, t = d.target;
      const catatan = (judul, c) => c.length > 0 && [judul, h("ul", { class: "catatan" }, c.map((x) => h("li", {}, x)))];
      isi.push(h("div", { class: "baris" }, pemilihPeriode(riwayat.map((r) => r.periode), dipilih.periode)), h("div", { class: "papan" }, potret,
        kartuTren("Skor per bulan", riwayat.filter((r) => r.lengkap).reverse().map((r) => ({ bulan: r.periode.bulan, nilai: r.total }))),
        h("section", { class: "kartu p-cincin" }, h("h2", {}, "Skor total"), cincin(dipilih.total ?? 0, angka(dipilih.total, 2), "dari 100"), h("p", { class: "tengah" }, statusPeriode(dipilih.periode), " ", !dipilih.lengkap && lencana("Data belum lengkap", "warn"))),
        h("div", { class: "p-kanan" }, t && h("section", { class: "kartu" }, h("h2", {}, `Target ${t.tahun}`), ruas([{ label: "Tercapai", nilai: t.tercapai, kelas: "r-aksen" }, { label: "Belum tercapai", nilai: t.butir.length, kelas: "r-tua" }])),
          daftarGelap("Syarat sub unit", `${lolos}/${k.length}`, k.map((x) => h("li", {}, h("div", {}, h("b", {}, labelK(x.key).replace(" (keterlambatan)", "")), h("small", { class: "n" }, x.skor === null ? `Belum ada data, minimal ${angka(x.minimum, 0)}` : `Skor ${angka(x.skor)}, minimal ${angka(x.minimum, 0)}`)),
            h("span", { class: `tanda ${x.memenuhi ? "ya" : ""}` }, x.skor === null ? "Belum ada" : x.memenuhi ? [ikon("cek"), "Memenuhi"] : [ikon("silang"), "Kurang"]))))),
        akordeon([data, dipilih.rinci && ["Asal nilai", h("p", { class: "redup" }, `${dipilih.jumlahSejawat} penilai sejawat; dihitung bila minimal ${acuan.pengaturan.minSejawat}.`), tabel(["Aspek", "#Atasan", "#Sejawat"], acuan.perilaku.map((x) => h("tr", {}, h("td", {}, PENDEK[x]), n(angka(dipilih.rinci[x].atasan)), n(angka(dipilih.rinci[x].sejawat)))))],
          catatan("Catatan atasan", dipilih.catatanAtasan), catatan("Catatan rekan sejawat (tanpa nama)", dipilih.catatan)]),
        h("div", { class: "p-tengah" }, h("section", { class: "kartu" }, h("h2", {}, "Peta kompetensi"), radar(k)))), kartuTarget(t));
    } else isi.push(h("div", { class: "papan" }, potret, akordeon([data]), h("div", { class: "kartu p-tengah" }, "Skor akan tampil setelah periode penilaian ditutup.")));
    if (g.id === saya.id || lihatSemua()) {
      const a = await api("GET", `/api/alamat/${g.id}`);
      isi.push(h("section", { class: "kartu" }, h("h2", {}, "Alamat rumah"), h("p", {}, a.alamat || "Belum diisi.", a.alamat && a.lat === null && " Letaknya belum ditandai di peta."), h("p", { class: "redup" }, "Hanya terlihat oleh pemiliknya, admin HRD, dan pimpinan."),
        (g.id === saya.id || admin()) && h("button", { type: "button", onclick: aksi(() => formAlamat(g)) }, a.alamat ? "Ubah alamat" : "Isi alamat")));
    }
    isi.push(h("div", { class: "kartu" }, h("h2", {}, "Pendidikan nonformal (pelatihan, kursus, sertifikasi)"),
      admin() && h("form", { class: "baris", onsubmit: aksi(async (e) => { const m = medan(e.target); await api("POST", `/api/pegawai/${g.id}/pelatihan`, { ...m, jp: Number(m.jp) }); toast("Pelatihan ditambahkan"); tampil(); }) },
        isian("Nama pelatihan", "nama", { required: true, maxlength: 200 }), isian("Penyelenggara", "penyelenggara", { maxlength: 150 }), isian("Tanggal selesai", "tanggal", { type: "date", required: true }), isian("Jam pelajaran (JP)", "jp", { type: "number", min: 1, max: 5000, required: true }), h("button", { class: "utama" }, "Tambah")),
      tabel(["Nama", "Penyelenggara", "Tanggal", "#JP", ...(admin() ? [""] : [])], d.pelatihan.map((t) => h("tr", {}, h("td", {}, t.nama), h("td", {}, t.penyelenggara || "–"), h("td", {}, new Date(`${t.tanggal}T00:00:00`).toLocaleDateString("id-ID")), n(t.jp),
        admin() && h("td", {}, h("button", { class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus pelatihan?", `"${t.nama}" dihapus dari riwayat dan skor nonformal dihitung ulang.`, "Hapus pelatihan", true))) return; await api("DELETE", `/api/pelatihan/${t.id}`); tampil(); }) }, "Hapus")))))));
    return isi;
  },

  async pegawai() {
    const daftar = await api("GET", "/api/pegawai"), wadah = h("ul", { class: "kisi-orang" }), status = h("p", { class: "redup", role: "status" });
    const semua = [["", "Semua"]], isi = (x) => x.querySelector("input, select").value;
    const cari = isian("Cari", "cari", { type: "search", placeholder: "Nama atau NIP", oninput: () => gambar() }), kat = pilih("Kategori", "kat", [...semua, ...acuan.kategori.map((k) => [k.nama, k.nama])], "", { onchange: () => gambar() }), unit = pilih("Sub unit", "unit", [...semua, ...acuan.subUnit.map((u) => [u.nama, u.nama])], "", { onchange: () => gambar() });
    const lencanaStatus = (p) => !p.aktif ? lencana("Nonaktif") : p.peran !== "pegawai" ? lencana(p.peran === "admin" ? "Admin HRD" : "Pimpinan", "ok") : !p.dinilai && lencana("Tidak dinilai");
    function gambar() {
      const q = isi(cari).toLowerCase(), x = daftar.filter((p) => `${p.nip} ${p.nama}`.toLowerCase().includes(q) && (!isi(kat) || p.kategori === isi(kat)) && (!isi(unit) || p.subUnit === isi(unit)));
      status.textContent = x.length ? `Menampilkan ${x.length} dari ${daftar.length} pegawai.` : "Tidak ada pegawai yang cocok. Ubah kata pencarian atau saringannya.";
      wadah.replaceChildren(...x.map((p) => h("li", { class: "kartu" }, h("div", { class: "nama-foto" }, foto(p.id, p.nama, "sedang"), h("div", {}, h("a", { href: `#/profil/${p.id}` }, p.nama), h("div", { class: "redup" }, `NIP ${p.nip}`), lencanaStatus(p))),
        h("dl", { class: "data rapat" }, [["Kategori", p.kategori], ["Sub unit", p.subUnit ?? "Belum ditempatkan"], ["Pendidikan", `${p.pendidikan}${p.jurusan ? ` ${p.jurusan}` : ""}`]].map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v)))), admin() && h("button", { "aria-label": `Ubah ${p.nama}`, onclick: () => formPegawai(p) }, "Ubah"))));
    }
    gambar();
    const aktif = daftar.filter((p) => p.aktif);
    return [h("div", { class: "pembuka" }, h("h1", {}, "Pegawai"), h("dl", { class: "deret-jumlah" }, jumlah("pegawai", "Pegawai aktif", aktif.length), jumlah("penilaian", "Dinilai", aktif.filter((p) => p.dinilai).length), jumlah("subunit", "Belum ada sub unit", aktif.filter((p) => p.dinilai && !p.subUnit).length))),
      h("div", { class: "baris" }, cari, kat, unit, admin() && h("button", { onclick: () => formImpor() }, "Impor data"), admin() && h("button", { class: "utama", onclick: () => formPegawai() }, "Tambah pegawai")), status, wadah];
  },

  async peta() {
    const semua = await api("GET", "/api/peta"), bertitik = semua.filter((p) => p.lat !== null).length;
    const wadah = h("div", { class: "peta", role: "region", "aria-label": "Peta alamat pegawai" }), daftar = h("ul", { class: "orang daftar-peta" }), jumlah = h("p", { class: "redup", role: "status" });
    const pin = new Map(); let L, peta;
    const cari = isian("Cari", "cari", { type: "search", oninput: () => saring() }), unit = pilih("Sub unit", "unit", [["", "Semua"], ...acuan.subUnit.map((u) => [u.nama, u.nama])], "", { onchange: () => saring() }), status = pilih("Titik lokasi", "status", [["", "Semua"], ["ada", "Sudah ditandai"], ["belum", "Belum ditandai"]], "", { onchange: () => saring() });
    const isi = (x) => x.querySelector("input, select").value;
    const tunjuk = (p) => { peta.setView([p.lat, p.lng], Math.max(peta.getZoom(), 15)); pin.get(p.id).openPopup(); wadah.scrollIntoView({ block: "nearest" }); };
    function saring() {
      const q = isi(cari).toLowerCase(), hasil = semua.filter((p) => `${p.nama} ${p.kategori} ${p.alamat ?? ""}`.toLowerCase().includes(q) && (!isi(unit) || p.subUnit === isi(unit)) && (!isi(status) || (p.lat !== null) === (isi(status) === "ada")));
      jumlah.textContent = `${hasil.length} pegawai, ${hasil.filter((p) => p.lat !== null).length} tampil di peta.`;
      daftar.replaceChildren(...hasil.map((p) => h("li", {}, foto(p.id, p.nama), h("div", {}, p.lat !== null ? h("button", { class: "tautan", type: "button", onclick: () => peta && tunjuk(p) }, p.nama) : h("b", {}, p.nama), h("div", { class: "redup" }, p.alamat || "Alamat belum diisi", p.alamat && p.lat === null && " (belum ditandai)")), admin() && h("button", { type: "button", "aria-label": `Ubah alamat ${p.nama}`, onclick: aksi(() => formAlamat(p)) }, p.alamat ? "Ubah" : "Isi"))));
      if (!hasil.length) daftar.append(h("li", { class: "redup" }, "Tidak ada pegawai yang cocok."));
      if (!peta) return;
      const tampak = new Set(hasil.map((p) => p.id));
      for (const [id, m] of pin) if (tampak.has(id)) m.addTo(peta); else m.remove();
      const t = hasil.filter((p) => p.lat !== null).map((p) => [p.lat, p.lng]);
      if (t.length) peta.fitBounds(t, { padding: [50, 50], paddingTopLeft: [50, 70], maxZoom: 15 });
    }
    buatPeta(wadah, (l, x) => {
      L = l; peta = x;
      for (const p of semua) if (p.lat !== null) pin.set(p.id, penanda(L, p).bindPopup(h("div", {}, h("b", {}, p.nama), h("div", {}, `${p.kategori}, ${p.subUnit ?? "tanpa sub unit"}`), h("p", {}, p.alamat), h("a", { href: `#/profil/${p.id}` }, "Buka profil"))));
      saring();
    });
    saring();
    return [h("h1", {}, "Peta alamat pegawai"), h("p", {}, `${bertitik} dari ${semua.length} pegawai sudah ditandai di peta. Pegawai dapat mengisi alamatnya sendiri dari Beranda.`), h("div", { class: "baris" }, cari, unit, status),
      h("div", { class: "tata-peta" }, wadah, h("section", { class: "kartu" }, h("h2", {}, "Daftar pegawai"), jumlah, daftar))];
  },

  async subunit() {
    return [h("div", { class: "pembuka" }, h("div", {}, h("h1", {}, "Sub unit"), h("p", { class: "redup" }, "Batang menunjukkan skor minimal yang harus dicapai setiap pegawai di sub unit itu.")), admin() && h("button", { class: "utama", onclick: aksi(() => formSubUnit()) }, "Tambah sub unit")),
      !acuan.subUnit.length && h("div", { class: "kartu" }, "Belum ada sub unit."),
      h("div", { class: "kisi-unit" }, acuan.subUnit.map((u) => h("section", { class: "kartu" }, h("div", { class: "kepala-unit" }, h("div", {}, h("h2", {}, u.nama), h("p", { class: "redup" }, u.lokasi || "Lokasi belum diisi")), h("div", { class: "angka-unit" }, h("b", { class: "n" }, u.jumlah), h("small", {}, "pegawai"))),
        h("div", { class: "nama-foto kepala" }, u.kepalaId ? foto(u.kepalaId, u.kepala ?? "") : h("span", { class: "foto" }, ikon("pegawai")), h("div", {}, h("small", { class: "redup" }, "Kepala sub unit"), h("div", {}, u.kepala ?? "Belum ditetapkan"))),
        acuan.kompetensi.map((k) => { const v = u.minimum[k.key] ?? 0; return h("div", { class: "syarat" }, h("span", {}, k.label.replace(" (keterlambatan)", "")), batang(v), h("span", { class: "n" }, v)); }),
        admin() && h("button", { "aria-label": `Ubah ${u.nama}`, onclick: aksi(() => formSubUnit(u)) }, "Ubah sub unit"))))];
  },

  async periode() {
    const kini = new Date(), bulan = `${kini.getFullYear()}-${String(kini.getMonth() + 1).padStart(2, "0")}`;
    const jalankan = (p, a, [judul, isi, tombol], pesan) => aksi(async () => { if (!(await yakin(judul, typeof isi === "function" ? await isi() : isi, tombol))) return; const r = await api("POST", `/api/periode/${p.id}/${a}`); toast(pesan(r)); await segarkan(); tampil(); });
    const kemajuan = await Promise.all(acuan.periode.filter((p) => p.status === "buka").map(async (p) => [p, await api("GET", `/api/periode/${p.id}/kemajuan`)]));
    const j = kemajuan.length ? (await api("GET", "/api/dasbor")).berjalan : null, tutup = acuan.periode.filter((p) => p.status === "tutup");
    return [h("h1", {}, "Periode penilaian"), duaKolom(
      kemajuan.length ? kemajuan.map(([p, k]) => h("section", { class: "kartu" }, h("div", { class: "kepala-unit" }, h("h2", {}, namaBulan(p.bulan)), lencana("Sedang berjalan", "warn")),
        j?.periode.id === p.id && h("div", { class: "deret-pil" }, pil("Atasan", j.atasan, "tua"), pil("Sejawat", j.sejawat, "aksen"), pil("Keterlambatan", j.keterlambatan, "arsir")),
        h("div", { class: "baris tindakan" }, h("button", { onclick: jalankan(p, "susun-penugasan", ["Susun ulang penilai sejawat?", "Hanya penugasan yang belum diisi yang dibagi ulang. Penilaian yang sudah terkirim tetap tersimpan.", "Susun ulang"], (r) => `${r.penugasan} penugasan disusun`) }, "Susun ulang penilai"),
          h("button", { class: "utama", onclick: jalankan(p, "tutup", [`Tutup ${namaBulan(p.bulan)}?`, async () => { const r = await api("GET", `/api/rekap?periode=${p.id}`); const b = r.filter((x) => !x.lengkap).length; return `Skor dibekukan dan leaderboard terbit untuk semua pegawai.${b ? ` ${b} dari ${r.length} pegawai datanya belum lengkap dan tidak masuk leaderboard.` : ""}`; }, "Tutup dan terbitkan"], () => "Periode ditutup, leaderboard terbit") }, "Tutup dan terbitkan")),
        h("h2", {}, "Pengisian penilaian sejawat"), h("p", { class: "redup" }, "Hanya jumlah yang ditampilkan; isi penilaian per orang tidak dapat dilihat."),
        h("ul", { class: "kisi-isi" }, k.map((x) => h("li", { class: "nama-foto" }, foto(x.id, x.nama), h("div", {}, h("div", { class: "kepala-unit" }, h("span", {}, x.nama), h("span", { class: "n" }, `${x.selesai}/${x.tugas}`)), batang(x.tugas ? (x.selesai / x.tugas) * 100 : 0))))))) : h("section", { class: "kartu kosong" }, h("span", { class: "bulat" }, ikon("periode")), h("h2", {}, "Tidak ada periode berjalan"), h("p", { class: "redup" }, "Pilih bulan lalu buka periode untuk mulai mengumpulkan penilaian.")),
      [h("form", { class: "kartu", onsubmit: aksi(async (e) => { const r = await api("POST", "/api/periode", medan(e.target)); toast(`Periode dibuka, ${r.penugasan} penugasan sejawat dibuat`); await segarkan(); tampil(); }) }, h("h2", {}, "Buka periode baru"), isian("Bulan", "bulan", { type: "month", value: bulan, required: true, placeholder: "YYYY-MM", pattern: "20\\d\\d-\\d\\d" }), h("button", { class: kemajuan.length ? "" : "utama" }, "Buka periode")),
        h("section", { class: "kartu" }, h("h2", {}, "Riwayat"), tutup.length ? h("ul", { class: "orang" }, tutup.map((p) => h("li", {}, h("div", {}, h("a", { href: `#/leaderboard?periode=${p.id}` }, namaBulan(p.bulan)), h("div", { class: "redup" }, "Sudah diterbitkan")), h("button", { onclick: jalankan(p, "buka-kembali", ["Buka kembali periode?", "Pegawai tidak lagi melihat hasil bulan ini. Skor dihitung ulang dengan pengaturan terbaru saat periode ditutup lagi.", "Buka kembali"], () => "Periode dibuka kembali") }, "Buka kembali")))) : h("p", { class: "redup" }, "Belum ada periode yang ditutup."))])];
  },

  async keterlambatan() {
    const daftar = acuan.periode;
    if (!daftar.length) return [h("h1", {}, "Keterlambatan"), kosongPeriode()];
    const p = daftar.find((x) => String(x.id) === parameter().get("periode")) ?? daftar[0];
    const baris = await api("GET", `/api/periode/${p.id}/kehadiran`);
    const kunci = p.status !== "buka", masukan = new Map();
    const simpan = async (b) => { const r = await api("PUT", `/api/periode/${p.id}/kehadiran`, { baris: b }); kotor = false; toast(`${r.tersimpan} baris tersimpan`); tampil(); };
    const kotak = (b, k) => h("input", { type: "number", min: 0, value: b[k] ?? "", disabled: kunci, "aria-label": `${k === "kaliTerlambat" ? "Jumlah terlambat" : "Total menit"} ${b.nama}` });
    const terisi = baris.filter((b) => b.kaliTerlambat !== null), telat = terisi.filter((b) => b.kaliTerlambat > 0).length;
    return [h("h1", {}, "Keterlambatan"), h("div", { class: "baris" }, pemilihPeriode(daftar, p)), kunci && h("div", { class: "pesan" }, "Periode ini sudah ditutup, data tidak dapat diubah."),
      duaKolom(h("section", { class: "kartu", oninput: () => (kotor = true) }, h("h2", {}, `Data ${namaBulan(p.bulan)}`), h("p", { class: "redup" }, "Isi 0 dan 0 bila tidak pernah terlambat. Kosong berarti data belum ada."),
        tabel(["Nama", "#Kali terlambat", "#Total menit"], baris.map((b) => { const a = kotak(b, "kaliTerlambat"), m = kotak(b, "totalMenit"); masukan.set(b, [a, m]); return h("tr", {}, h("td", {}, h("div", { class: "nama-foto" }, foto(b.id, b.nama), h("div", {}, b.nama, h("div", { class: "redup" }, b.nip)))), n(a), n(m)); })),
        !kunci && baris.length > 0 && h("button", { class: "utama", onclick: aksi(async () => {
          const terisi = [...masukan].filter(([, [a, m]]) => a.value !== "" || m.value !== "");
          const separuh = terisi.find(([, [a, m]]) => a.value === "" || m.value === "");
          if (separuh) throw new Error(`Lengkapi kedua kolom untuk ${separuh[0].nama}`);
          if (!terisi.length) throw new Error("Belum ada data yang diisi");
          await simpan(terisi.map(([b, [a, m]]) => ({ nip: b.nip, kaliTerlambat: Number(a.value), totalMenit: Number(m.value) })));
        }) }, "Simpan tabel")),
      [h("section", { class: "kartu" }, h("h2", {}, "Kelengkapan data"), cincin(baris.length ? (terisi.length / baris.length) * 100 : 0, `${terisi.length}/${baris.length}`, "terisi"),
        terisi.length > 0 && ruas([{ label: "Selalu tepat waktu", nilai: terisi.length - telat, kelas: "r-aksen" }, { label: "Pernah terlambat", nilai: telat, kelas: "r-tua" }])), !kunci && h("form", { class: "kartu", onsubmit: aksi(async (e) => {
        const b = medan(e.target).csv.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((x) => x.split(/[;,\t]/).map((y) => y.trim().replace(/^"|"$/g, ""))).filter((x, i) => !(i === 0 && /nip/i.test(x[0])));
        const salah = b.findIndex((x) => x.length !== 3 || !/^\d+$/.test(x[1]) || !/^\d+$/.test(x[2]));
        if (!b.length || salah >= 0) throw new Error(b.length ? `Baris data ke-${salah + 1} tidak sesuai format` : "Belum ada data yang ditempel");
        await simpan(b.map(([nip, a, m]) => ({ nip, kaliTerlambat: Number(a), totalMenit: Number(m) })));
      }) }, h("h2", {}, "Impor sekaligus"), h("label", {}, "Tempel rekap mesin presensi", h("small", {}, "Satu pegawai per baris: NIP; jumlah terlambat; total menit. Bisa disalin langsung dari Excel."), h("textarea", { name: "csv", rows: 4, placeholder: "198001012005011001;2;35" })), h("button", { class: "utama" }, "Impor"))])];
  },

  async pengaturan() {
    const s = acuan.pengaturan, num = (l, name, v, b, p = {}) => isian(l, name, { type: "number", step: "any", min: 0, max: 100, required: true, value: v, ...p }, b);
    const jumlah = { bobot: h("b"), bobotDosen: h("b") }, hitung = (f) => { for (const [g, el] of Object.entries(jumlah)) { const t = acuan.kompetensi.reduce((a, k) => a + Number(f.elements[`${g}.${k.key}`].value), 0); el.textContent = `Jumlah bobot: ${angka(t, 0)} (harus 100)`; el.className = Math.abs(t - 100) < 1e-6 ? "" : "kurang"; } };
    const kartuBobot = (g, judul) => h("div", { class: "kartu" }, h("h2", {}, judul), h("p", { class: "redup" }, "Kompetensi berbobot 0 tidak dihitung dan datanya boleh kosong."), acuan.kompetensi.map((k) => num(k.label, `${g}.${k.key}`, s[g][k.key])), jumlah[g]);
    const f = h("form", { oninput: (e) => hitung(e.currentTarget), onsubmit: aksi(async (e) => {
      const m = Object.fromEntries(Object.entries(medan(e.target)).map(([k, v]) => [k, Number(v)])), out = { bobot: {}, bobotDosen: {}, skorPendidikan: {}, targetTahunan: {} };
      for (const [k, v] of Object.entries(m)) { const i = k.indexOf("."); i > 0 ? (out[k.slice(0, i)][k.slice(i + 1)] = v) : (out[k] = v); }
      await api("PUT", "/api/pengaturan", out); await segarkan(); toast("Pengaturan tersimpan");
    }) }, h("div", { class: "kisi" },
      kartuBobot("bobot", "Bobot tendik (%)"), kartuBobot("bobotDosen", "Bobot dosen (%)"),
      h("div", { class: "kartu" }, h("h2", {}, "Target akhir tahun"), h("p", { class: "redup" }, "Isi 0 bila cukup mengikuti syarat sub unit. Target pegawai tidak pernah di bawah syarat sub unitnya."), acuan.kompetensi.map((k) => num(k.label, `targetTahunan.${k.key}`, s.targetTahunan[k.key]))),
      h("div", { class: "kartu" }, h("h2", {}, "Skor pendidikan formal"), acuan.pendidikan.map((k) => num(k, `skorPendidikan.${k}`, s.skorPendidikan[k]))),
      h("div", { class: "kartu" }, h("h2", {}, "Penilaian dan aturan lain"), num("Porsi nilai atasan (%)", "bobotAtasan", s.bobotAtasan, "Sisanya porsi sejawat"), num("Penilai sejawat per pegawai", "penilaiSejawat", s.penilaiSejawat, null, { step: 1, min: 1, max: 10 }), num("Minimal penilai agar nilai sejawat dihitung", "minSejawat", s.minSejawat, "Menjaga kerahasiaan penilai", { step: 1, min: 1, max: 10 }),
        num("Target JP pelatihan untuk skor 100", "targetJp", s.targetJp, null, { min: 1, max: 10000 }), num("Pelatihan dihitung dalam … bulan terakhir", "jendelaBulan", s.jendelaBulan, null, { step: 1, min: 1, max: 120 }), num("Potongan per kejadian terlambat", "potonganPerKejadian", s.potonganPerKejadian), num("Potongan per 10 menit terlambat", "potonganPer10Menit", s.potonganPer10Menit), num("Peringkat yang terlihat oleh pegawai", "topLeaderboard", s.topLeaderboard, null, { step: 1, min: 1 }),
        num("Simpan jawaban penilaian (bulan)", "retensiPenilaianBulan", s.retensiPenilaianBulan, null, { step: 1, min: 12, max: 120 }), num("Simpan catatan aktivitas (bulan)", "retensiAuditBulan", s.retensiAuditBulan, null, { step: 1, min: 12, max: 120 }))), h("button", { class: "utama" }, "Simpan pengaturan"));
    hitung(f);
    const [log, jaga] = await Promise.all([api("GET", "/api/audit"), api("GET", "/api/privasi/retensi")]), r = jaga.rencana;
    const lama = [["Jawaban penilaian", r.penilaian], ["Data keterlambatan mentah", r.kehadiran], ["Alamat pegawai nonaktif", r.alamat], ["Foto pegawai nonaktif", r.foto], ["Catatan aktivitas", r.audit]], total = lama.reduce((a, x) => a + x[1], 0);
    return [h("h1", {}, "Pengaturan"), h("p", { class: "redup" }, "Perubahan berlaku untuk periode yang masih buka. Periode yang sudah ditutup tidak berubah."), f, h("br"),
      h("div", { class: "kartu" }, h("h2", {}, "Kategori staf"), h("form", { class: "baris", onsubmit: aksi(async (e) => { await api("POST", "/api/kategori", medan(e.target)); await segarkan(); tampil(); }) }, isian("Kategori baru", "nama", { required: true, maxlength: 80 }), pilih("Kelompok peringkat", "kelompok", [["tendik", "Tendik"], ["dosen", "Dosen"]], "tendik"), h("button", {}, "Tambah")),
        tabel(["Nama", "Kelompok peringkat", ""], acuan.kategori.map((k) => h("tr", {}, h("td", {}, k.nama), h("td", {}, k.kelompok === "dosen" ? "Dosen" : "Tendik"), h("td", {}, h("button", { class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus kategori?", `Kategori ${k.nama} dihapus. Kategori yang masih dipakai pegawai tidak dapat dihapus.`, "Hapus kategori", true))) return; await api("DELETE", `/api/kategori/${k.id}`); await segarkan(); tampil(); }) }, "Hapus")))))),
      h("section", { class: "kartu" }, h("h2", {}, "Keamanan data"), h("p", {}, jaga.audit.utuh ? lencana("Catatan aktivitas utuh", "ok") : lencana(`Catatan aktivitas #${jaga.audit.rusak} pernah diubah`, "bad"), " ", h("span", { class: "redup" }, `${jaga.audit.jumlah} catatan diperiksa.`)),
        h("p", {}, total ? "Data berikut sudah melewati masa simpan:" : "Tidak ada data yang melewati masa simpan."), total > 0 && h("dl", { class: "data" }, lama.filter((x) => x[1]).map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v)))),
        total > 0 && h("button", { class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus data kedaluwarsa?", `${total} data dihapus permanen. Skor akhir tetap ada, tetapi periode sebelum ${namaBulan(r.sebelumBulan)} tidak dapat dibuka kembali.`, "Hapus permanen", true))) return; await api("POST", "/api/privasi/bersihkan"); toast("Data kedaluwarsa dihapus"); tampil(); }) }, "Hapus data kedaluwarsa")),
      h("details", { class: "kartu" }, h("summary", {}, "Catatan aktivitas (200 terakhir)"), tabel(["Waktu", "Pelaku", "Aksi", "Rincian"], log.map((a) => h("tr", {}, h("td", {}, new Date(a.waktu).toLocaleString("id-ID")), h("td", {}, a.pelaku ?? "–"), h("td", {}, a.aksi), h("td", {}, a.rincian)))))];
  },

  async privasi() {
    const d = await api("GET", "/api/privasi"), s = acuan.pengaturan;
    const NAMA = { "profil.lihat": "Membuka profil dan skor", "alamat.lihat": "Membuka alamat rumah", "peta.lihat": "Membuka peta alamat semua pegawai", "alamat.ubah": "Mengubah alamat", "alamat.hapus": "Menghapus alamat", "foto.ubah": "Mengubah foto", "foto.hapus": "Menghapus foto", "pegawai.tambah": "Membuat akun", "pegawai.ubah": "Mengubah data pegawai", "pegawai.reset_sandi": "Mengatur ulang kata sandi", "pelatihan.tambah": "Menambah pelatihan", "privasi.unduh": "Mengunduh salinan data", "privasi.baca": "Membaca pemberitahuan ini", "sandi.ganti": "Mengganti kata sandi", masuk: "Masuk ke sistem", "masuk.gagal": "Percobaan masuk gagal" };
    const data = [
      ["Identitas dan kepegawaian", "Nama, NIP, kategori, sub unit, pendidikan, pelatihan", "Mengelola pegawai dan menghitung kompetensi", "Admin, pimpinan, kepala sub unit"],
      ["Foto", "Foto yang Anda unggah", "Mengenali rekan yang dinilai", "Semua pegawai yang masuk"],
      ["Alamat rumah", "Alamat dan titik di peta, bila diisi", "Peta alamat pegawai fakultas", "Anda, admin, dan pimpinan"],
      ["Penilaian", "Nilai dan catatan dari atasan dan rekan", "Skor bulanan dan saran pengembangan", "Hasil akhir: Anda, admin, pimpinan, kepala sub unit. Nama penilai tidak ditampilkan"],
      ["Peringkat bulanan", "Nama, foto, dan skor sepuluh besar", "Leaderboard, dosen dan tendik terpisah", "Pegawai dalam kelompok yang sama, admin, dan pimpinan"],
      ["Keterlambatan", "Jumlah dan menit per bulan", "Skor ketepatan waktu", "Admin; hasilnya masuk ke skor"],
      ["Catatan aktivitas", "Waktu masuk dan siapa membuka data Anda", "Menelusuri penyalahgunaan", "Anda dan admin"],
    ];
    const unduh = aksi(async () => { const url = URL.createObjectURL(new Blob([JSON.stringify(await api("GET", "/api/privasi/unduh"), null, 2)], { type: "application/json" })); h("a", { href: url, download: "data-saya.json" }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000); });
    const perlu = d.dibaca < d.versi;
    return [h("h1", {}, "Privasi data saya"), duaKolom([
      h("section", { class: "kartu" }, h("h2", {}, "Data yang disimpan tentang Anda"), h("ul", { class: "orang daftar-data" }, data.map(([l, isi, guna, siapa]) => h("li", {}, h("div", {}, h("b", {}, l), h("div", {}, isi), h("div", { class: "redup" }, `Tujuan: ${guna}. Dapat dilihat: ${siapa}.`)))))),
      h("section", { class: "kartu" }, h("h2", {}, "Siapa membuka data Anda"), h("p", { class: "redup" }, "Seratus catatan terakhir. Pembukaan berulang oleh orang yang sama dalam satu jam dicatat sekali."), tabel(["Waktu", "Pelaku", "Kegiatan"], d.akses.map((a) => h("tr", {}, h("td", {}, new Date(a.waktu).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })), h("td", {}, a.pelaku ?? "Tidak dikenal"), h("td", {}, NAMA[a.aksi] ?? a.aksi))), "Belum ada catatan."))],
    [h("section", { class: "gelap" }, h("h2", {}, "Pemberitahuan privasi"), h("p", {}, `Jawaban penilaian dan keterlambatan mentah disimpan ${s.retensiPenilaianBulan} bulan setelah bulan penilaian, catatan aktivitas ${s.retensiAuditBulan} bulan. Skor akhir disimpan selama Anda bekerja. Setelah itu admin dapat menghapusnya.`), h("p", {}, "Alamat, foto, dan catatan penilaian dienkripsi. Mengisi alamat dan foto bersifat pilihan dan dapat dihapus kapan saja."),
        perlu ? h("button", { onclick: aksi(async () => { await api("POST", "/api/privasi/baca"); await segarkan(); toast("Tercatat, terima kasih"); tampil(); }) }, "Saya sudah membaca") : h("p", {}, ikon("cek"), ` Anda membacanya pada ${new Date(d.waktu).toLocaleDateString("id-ID", { dateStyle: "long" })}.`)),
      h("section", { class: "kartu" }, h("h2", {}, "Hak Anda"), h("p", {}, "Anda dapat meminta salinan, perbaikan, atau penghapusan data. Untuk memperbaiki nama, NIP, atau pendidikan, hubungi admin HRD."), h("div", { class: "baris" }, h("button", { class: "utama", onclick: unduh }, "Unduh data saya"), h("a", { class: "tombol", href: `#/profil/${saya.id}` }, "Ubah alamat atau foto")))])];
  },
  async sandi() {
    return [h("div", { class: "kartu masuk" }, h("h1", {}, "Ganti kata sandi"), saya.wajibGanti && h("div", { class: "pesan" }, "Anda masih memakai kata sandi awal. Ganti dulu sebelum melanjutkan."),
      h("form", { onsubmit: aksi(async (e) => { const m = medan(e.target); if (m.baru !== m.ulang) throw new Error("Pengulangan kata sandi tidak sama"); await api("POST", "/api/sandi", { lama: m.lama, baru: m.baru }); saya.wajibGanti = false; toast("Kata sandi diganti"); location.hash = "#/beranda"; tampil(); }) },
        isian("Kata sandi lama", "lama", { type: "password", required: true, autocomplete: "current-password" }), isian("Kata sandi baru", "baru", { type: "password", required: true, minlength: 10, autocomplete: "new-password" }, "Minimal 10 karakter"), isian("Ulangi kata sandi baru", "ulang", { type: "password", required: true, autocomplete: "new-password" }), h("button", { class: "utama" }, "Simpan")))];
  },
};

function tampilSandi(nama, sandi) {
  dialog("Kata sandi awal", h("p", {}, `Berikan kepada ${nama}. Kata sandi ini hanya ditampilkan sekali dan wajib diganti saat masuk pertama.`), h("code", { class: "sandi" }, sandi), h("br"), h("button", { class: "utama", onclick: (e) => e.target.closest("dialog").close() }, "Sudah dicatat"));
}
/** Berkas akun awal; rumus ="…" menjaga angka nol dan digit panjang NIP di Excel. */
function unduhAkun(akun) {
  const isi = ["NIP,Nama,Kata sandi awal", ...akun.map((a) => `"=""${a.nip.replace(/"/g, "")}""","${a.nama.replace(/"/g, '""').replace(/^[=+@-]/, "'$&")}","=""${a.sandi}"""`)].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", isi], { type: "text/csv" }));
  h("a", { href: url, download: "akun-awal-hrd.csv" }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function formImpor() {
  const hasil = h("div", { role: "status" }), teks = h("textarea", { name: "teks", rows: 7, required: true, placeholder: "NIP\tNama\tPendidikan\tKategori\tSub unit", oninput: () => { hasil.replaceChildren(); simpan.disabled = true; } });
  const lBuat = cek("Buat sub unit yang belum ada", "buat", false), buat = lBuat.querySelector("input"); buat.addEventListener("change", () => { hasil.replaceChildren(); simpan.disabled = true; });
  const simpan = h("button", { type: "button", class: "utama", disabled: true, onclick: aksi(async () => {
    const r = await api("POST", "/api/pegawai/impor", { teks: teks.value, uji: false, buatSubUnit: buat.checked });
    d.close(); await segarkan(); tampil();
    if (!r.akun.length) return toast(`${r.diperbarui} pegawai diperbarui`);
    let diunduh = false;
    const a = dialog(`${r.akun.length} akun dibuat`, h("p", {}, "Unduh kata sandi awalnya sekarang. Daftar ini hanya tersedia sekali dan setiap orang wajib menggantinya saat pertama masuk."), h("p", { class: "redup" }, "Bagikan kepada masing-masing pegawai, bukan di grup, lalu hapus berkasnya."),
      h("div", { class: "baris" }, h("button", { class: "utama", onclick: () => { unduhAkun(r.akun); diunduh = true; } }, "Unduh kata sandi awal"), h("button", { onclick: aksi(async () => { if (diunduh || (await yakin("Tutup tanpa mengunduh?", "Kata sandi awal tidak dapat ditampilkan lagi. Anda harus mengatur ulang kata sandi satu per satu.", "Tutup", true))) a.close(); }) }, "Selesai")));
    a.addEventListener("cancel", (e) => { if (!diunduh) e.preventDefault(); });
  }) }, "Simpan");
  const d = dialog("Impor data pegawai", h("form", { class: "impor", onsubmit: aksi(async () => {
    const r = await api("POST", "/api/pegawai/impor", { teks: teks.value, uji: true, buatSubUnit: buat.checked });
    simpan.disabled = r.galat.length > 0 || r.baru + r.diperbarui === 0;
    hasil.replaceChildren(h("dl", { class: "data rapat" }, [["Pegawai baru", r.baru], ["Diperbarui", r.diperbarui], ["Tidak berubah", r.tetap], ["Bermasalah", r.galat.length]].map(([l, v]) => h("div", {}, h("dt", {}, l), h("dd", {}, v)))),
      ...[r.subUnitBaru.length > 0 && h("p", {}, `Sub unit baru: ${r.subUnitBaru.join(", ")}. Syarat minimalnya 60 untuk semua kompetensi; sesuaikan di menu Sub unit.`), r.tanpaKategori > 0 && h("p", { class: "redup" }, `${r.tanpaKategori} pegawai baru tanpa kategori akan masuk ke "Lainnya".`), r.tanpaSubUnit > 0 && h("p", { class: "redup" }, `${r.tanpaSubUnit} pegawai baru belum punya sub unit, jadi belum ada syarat minimal dan atasan penilainya pimpinan.`),
        r.galat.length > 0 && h("div", { class: "pesan bad" }, h("b", {}, "Perbaiki dulu baris ini:"), h("ul", {}, r.galat.slice(0, 20).map((g) => h("li", {}, `Baris ${g.baris}: ${g.pesan}`))), r.galat.length > 20 && `dan ${r.galat.length - 20} baris lain`)].filter(Boolean));
  }) }, h("p", {}, "Salin tabel dari Excel atau Google Sheets beserta judul kolomnya, lalu tempel di sini."), h("p", { class: "redup" }, "Dibaca: NIP, Nama, Pendidikan, Jurusan, Kategori, Sub unit. Kolom lain tidak disimpan. NIP yang sudah terdaftar akan diperbarui; sel kosong tidak menghapus isi lama."),
    h("label", {}, "Tabel pegawai", teks), h("label", {}, "Atau pilih berkas CSV", h("input", { type: "file", accept: ".csv,.tsv,.txt", onchange: async (e) => { const f = e.target.files[0]; if (f) { teks.value = await f.text(); teks.dispatchEvent(new Event("input")); } } })),
    lBuat, hasil, h("div", { class: "baris" }, h("button", {}, "Periksa"), simpan, tutupTombol())));
}
function formPegawai(p) {
  const d = dialog(p ? "Ubah pegawai" : "Tambah pegawai", h("form", { onsubmit: aksi(async (e) => {
    const m = medan(e.target);
    const b = { nip: m.nip, nama: m.nama, kategoriId: Number(m.kategoriId), subUnitId: m.subUnitId ? Number(m.subUnitId) : null, pendidikan: m.pendidikan, jurusan: m.jurusan, peran: m.peran, dinilai: "dinilai" in m, aktif: "aktif" in m };
    const r = await api(p ? "PUT" : "POST", p ? `/api/pegawai/${p.id}` : "/api/pegawai", b);
    d.close(); await segarkan(); tampil(); r.sandiAwal ? tampilSandi(b.nama, r.sandiAwal) : toast("Data pegawai tersimpan");
  }) }, h("div", { class: "kisi" }, isian("NIP / nomor pegawai", "nip", { required: true, maxlength: 50, value: p?.nip }), isian("Nama lengkap", "nama", { required: true, maxlength: 150, value: p?.nama }),
    pilih("Kategori staf", "kategoriId", acuan.kategori.map((k) => [String(k.id), k.nama]), p?.kategoriId ?? acuan.kategori[0]?.id), pilih("Sub unit", "subUnitId", [["", "– Belum ditempatkan –"], ...acuan.subUnit.map((u) => [String(u.id), u.nama])], p?.subUnitId),
    pilih("Pendidikan formal terakhir", "pendidikan", acuan.pendidikan.map((x) => [x, x]), p?.pendidikan ?? "SMA/SMK"), isian("Jurusan", "jurusan", { maxlength: 150, value: p?.jurusan }),
    pilih("Hak akses", "peran", [["pegawai", "Pegawai"], ["pimpinan", "Pimpinan fakultas"], ["admin", "Admin HRD"]], p?.peran ?? "pegawai"), h("div", {}, cek("Ikut dinilai", "dinilai", p?.dinilai ?? true), cek("Aktif bekerja", "aktif", p?.aktif ?? true))),
    h("div", { class: "baris" }, h("button", { class: "utama" }, "Simpan"), tutupTombol(), p && h("button", { type: "button", onclick: aksi(async () => { if (!(await yakin("Atur ulang kata sandi?", `Kata sandi lama ${p.nama} tidak berlaku lagi dan sesi yang sedang berjalan diakhiri.`, "Atur ulang"))) return; const r = await api("POST", `/api/pegawai/${p.id}/reset-sandi`); d.close(); tampilSandi(p.nama, r.sandiAwal); }) }, "Atur ulang kata sandi"),
      p && !p.aktif && !p.nip.startsWith("anonim-") && h("button", { type: "button", class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus data pribadi?", `Nama, NIP, alamat, foto, pelatihan, keterlambatan, dan catatan tentang ${p.nama} dihapus permanen. Skor lamanya tetap ada tanpa nama.`, "Hapus permanen", true))) return; await api("POST", `/api/pegawai/${p.id}/anonim`); d.close(); await segarkan(); tampil(); toast("Data pribadi dihapus"); }) }, "Hapus data pribadi"))));
}
async function formSubUnit(u) {
  const pegawai = (await api("GET", "/api/pegawai")).filter((p) => p.aktif && p.peran === "pegawai" || p.id === u?.kepalaId);
  const d = dialog(u ? "Ubah sub unit" : "Tambah sub unit", h("form", { onsubmit: aksi(async (e) => {
    const m = medan(e.target);
    await api(u ? "PUT" : "POST", u ? `/api/sub-unit/${u.id}` : "/api/sub-unit", { nama: m.nama, lokasi: m.lokasi, kepalaId: m.kepalaId ? Number(m.kepalaId) : null, minimum: Object.fromEntries(acuan.kompetensi.map((k) => [k.key, Number(m[k.key])])) });
    d.close(); await segarkan(); tampil(); toast("Sub unit tersimpan");
  }) }, isian("Nama sub unit", "nama", { required: true, maxlength: 150, value: u?.nama }), isian("Lokasi", "lokasi", { maxlength: 150, value: u?.lokasi }), pilih("Kepala sub unit (penilai atasan)", "kepalaId", [["", "– Belum ditetapkan –"], ...pegawai.map((p) => [String(p.id), p.nama])], u?.kepalaId),
    h("h2", {}, "Syarat minimal (0–100)"), h("div", { class: "kisi" }, acuan.kompetensi.map((k) => isian(k.label, k.key, { type: "number", min: 0, max: 100, step: "any", required: true, value: u?.minimum[k.key] ?? 60 }))),
    h("div", { class: "baris" }, h("button", { class: "utama" }, "Simpan"), tutupTombol(), u && h("button", { type: "button", class: "bahaya", onclick: aksi(async () => { if (!(await yakin("Hapus sub unit?", `${u.nama} beserta syarat minimalnya dihapus. Sub unit yang masih berisi pegawai tidak dapat dihapus.`, "Hapus sub unit", true))) return; await api("DELETE", `/api/sub-unit/${u.id}`); d.close(); await segarkan(); tampil(); }) }, "Hapus"))));
}

function halamanMasuk() {
  $app.replaceChildren(h("main", {}, h("div", { class: "kartu masuk" }, h("h1", {}, "HRD Fakultas Ilmu Pendidikan"), h("p", { class: "redup" }, "Masuk untuk mengisi penilaian dan melihat skor kompetensi Anda."), h("form", { onsubmit: aksi(async (e) => {
    const galat = e.target.querySelector("[role=alert]"); galat.hidden = true;
    try { saya = await api("POST", "/api/masuk", medan(e.target)); } catch (x) { galat.textContent = x.message; galat.hidden = false; e.target.sandi.select(); return; }
    alamat = "#/beranda"; history.replaceState(null, "", alamat); tampil();
  }) }, h("p", { class: "pesan bad", role: "alert", hidden: true }),
    isian("NIP / nomor pegawai", "nip", { required: true, autocomplete: "username" }), isian("Kata sandi", "sandi", { type: "password", required: true, autocomplete: "current-password" }), h("button", { class: "utama" }, "Masuk")))));
}
async function tampil() {
  const giliran = ++urutan;
  if (!saya) return halamanMasuk();
  try {
    if (!saya.wajibGanti && !acuan) await segarkan();
    const [rute, arg] = saya.wajibGanti ? ["sandi"] : location.hash.replace(/^#\/?/, "").split("?")[0].split("/");
    const menu = saya.wajibGanti ? [] : [["beranda", "Beranda", true], ["penilaian", "Penilaian", true], ["leaderboard", "Leaderboard", true], ["rekap", "Rekap kompetensi", lihatSemua() || kepala()], ["pegawai", "Pegawai", lihatSemua()], ["peta", "Peta", lihatSemua()], ["subunit", "Sub unit", true], ["keterlambatan", "Keterlambatan", admin()], ["periode", "Periode", admin()], ["pengaturan", "Pengaturan", admin()]].filter((m) => m[2]);
    const nama = Object.hasOwn(halaman, rute) ? rute : "beranda";
    const lama = $app.querySelector("main");
    if (lama) lama.setAttribute("aria-busy", "true"); else $app.replaceChildren(h("main", { "aria-busy": "true" }, h("p", { class: "redup" }, "Memuat data…")));
    let isi;
    try { isi = await halaman[nama](arg); } finally { if (giliran === urutan) lama?.removeAttribute("aria-busy"); }
    if (giliran !== urutan) return; // pengguna sudah berpindah halaman
    const peran = { admin: "Admin HRD", pimpinan: "Pimpinan", pegawai: "Pegawai" }[saya.peran];
    const main = h("main", { id: "isi" }, nama === "beranda" && acuan?.privasiPerlu && h("p", { class: "pesan" }, "Pemberitahuan privasi perlu Anda baca. ", h("a", { href: "#/privasi" }, "Lihat data yang disimpan tentang Anda")), isi);
    const judul = main.querySelector("h1");
    judul?.setAttribute("tabindex", "-1");
    document.title = `${nama === "beranda" ? "Beranda" : judul?.textContent ?? "HRD"} | HRD Fakultas Ilmu Pendidikan`;
    const keluar = aksi(async () => { if (kotor && !(await yakin("Keluar tanpa menyimpan?", "Data keterlambatan yang baru diisi akan hilang.", "Keluar", true))) return; await api("POST", "/api/keluar"); kotor = false; saya = null; acuan = null; tampil(); });
    const tautan = ([k, l]) => h("a", { href: `#/${k}`, "aria-current": nama === k && "page" }, ikon(k), h("span", {}, l));
    const akun = () => h("div", { class: "akun" }, h("div", { class: "siapa" }, foto(saya.id, saya.nama), h("div", {}, h("b", {}, saya.nama), h("small", {}, peran))), !saya.wajibGanti && h("a", { href: "#/privasi", "aria-current": nama === "privasi" && "page" }, ikon("perisai"), h("span", {}, "Privasi data saya")), !saya.wajibGanti && h("a", { href: "#/sandi", "aria-current": nama === "sandi" && "page" }, ikon("kunci"), h("span", {}, "Ganti kata sandi")), h("button", { onclick: keluar }, ikon("keluar"), h("span", {}, "Keluar")));
    const pendek = (k, l) => (k === "rekap" ? "Rekap" : l);
    const kelola = lihatSemua() ? menu.filter((m) => KELOLA.includes(m[0])) : [], kerja = menu.filter((m) => !kelola.includes(m));
    const daftarMenu = () => [h("div", { class: "grup" }, kerja.map(tautan)), kelola.length > 0 && h("div", { class: "grup" }, h("small", {}, "Kelola"), kelola.map(tautan))];
    const laci = h("div", { id: "laci", popover: "auto", "aria-label": "Menu lengkap" }, daftarMenu(), akun());
    const utama = menu.slice(0, 4), diLaci = menu.length > 0 && !utama.some((m) => m[0] === nama);
    $app.replaceChildren(h("div", { class: "kerangka" },
      h("header", { class: "atas" }, h("a", { class: "merek", href: "#/beranda" }, h("b", {}, "HRD"), h("span", {}, "FIP")), menu.length > 0 && h("nav", { class: "pil-menu", "aria-label": "Menu utama" }, menu.filter((m) => m[0] !== "pengaturan").map(([k, l]) => h("a", { href: `#/${k}`, "aria-current": nama === k && "page" }, pendek(k, l)))),
        h("div", { class: "kanan-atas" }, admin() && menu.length > 0 && h("a", { class: "bulat-besar", href: "#/pengaturan", "aria-label": "Pengaturan", title: "Pengaturan", "aria-current": nama === "pengaturan" && "page" }, ikon("pengaturan")), h("button", { class: "bulat-besar", popovertarget: "akun", "aria-label": `Akun ${saya.nama}` }, foto(saya.id, saya.nama)))), main,
      h("nav", { class: "bawah", "aria-label": "Menu ponsel" }, utama.map(([k, l]) => tautan([k, pendek(k, l)])), h("button", { popovertarget: "laci", "aria-current": diLaci && "page" }, ikon("menu"), h("span", {}, "Menu")))), laci, h("div", { id: "akun", popover: "auto", "aria-label": "Akun" }, akun()));
  } catch (e) {
    if (giliran !== urutan || !saya) return;
    toast(e.message, true);
    if (!$app.querySelector("header.atas")) $app.replaceChildren(h("main", {}, h("div", { class: "kartu" }, h("p", {}, e.message), h("button", { onclick: tampil }, "Coba lagi"))));
  }
}
window.addEventListener("beforeunload", (e) => { if (kotor) e.preventDefault(); });
window.addEventListener("hashchange", async () => {
  if (location.hash === alamat) return;
  document.querySelectorAll("dialog").forEach((d) => d.close());
  if (kotor) {
    const tujuan = location.hash;
    history.replaceState(null, "", alamat || "#/");
    if (!(await yakin("Tinggalkan tanpa menyimpan?", "Data keterlambatan yang baru diisi akan hilang.", "Tinggalkan", true))) return;
    kotor = false; location.hash = tujuan; return;
  }
  const pindah = location.hash.split("?")[0] !== alamat.split("?")[0];
  alamat = location.hash;
  document.querySelector(":is(#laci, #akun):popover-open")?.hidePopover();
  if (pindah) window.scrollTo(0, 0);
  await tampil();
  if (pindah) document.querySelector("main h1")?.focus({ preventScroll: true });
});
try { saya = await api("GET", "/api/saya"); } catch { /* belum masuk */ }
tampil();
