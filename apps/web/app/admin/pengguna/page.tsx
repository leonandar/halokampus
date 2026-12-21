"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StaffShell } from "@/components/StaffShell";
import { useStaff } from "@/components/useStaff";
import { api } from "@/lib/api";
import { ROLE_LABEL, time } from "@/lib/format";

interface UserRow {
  id: string; email: string; name: string; roleCode: string; active: boolean; totpEnabled: boolean; presence: string; isDummy: boolean;
  locked: boolean; lockedUntil: string | null; failedLogins: number; createdAt: string; activeSessions: number; openTickets: number;
}
type StatusFilter = "all" | "active" | "inactive" | "locked";
const PRESENCE: Record<string, string> = { online: "Online", break: "Istirahat", offline: "Offline" };

/** Random initial/reset password the admin hands over in person (letters + digits, no look-alikes). */
function generatePassword(len = 14): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

function StatusBadge({ u }: { u: UserRow }) {
  if (!u.active) return <span className="badge bg-[var(--color-canvas)] text-[var(--color-muted)]">Nonaktif</span>;
  if (u.locked) return <span className="badge bg-[var(--color-danger-soft)] text-[var(--color-danger)]">Terkunci</span>;
  return <span className="badge bg-[var(--color-ok-soft)] text-[var(--color-ok)]">Aktif</span>;
}

/** Admin TI: user management (FR-42). Accounts only — never conversations or applicant data. */
export default function UserManagement() {
  const { user } = useStaff(["admin"]);
  const [items, setItems] = useState<UserRow[]>([]);
  const [minPw, setMinPw] = useState(10);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ items: UserRow[]; minPassword: number }>("/api/admin/users");
    setItems(r.items);
    setMinPw(r.minPassword);
  }, []);
  useEffect(() => void (user && load()), [user, load]);

  const counts = useMemo(() => ({
    all: items.length,
    active: items.filter((u) => u.active).length,
    inactive: items.filter((u) => !u.active).length,
    locked: items.filter((u) => u.active && u.locked).length,
  }), [items]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return items.filter((u) =>
      (!term || u.name.toLowerCase().includes(term) || u.email.includes(term)) &&
      (role === "all" || u.roleCode === role) &&
      (status === "all" || (status === "active" && u.active) || (status === "inactive" && !u.active) || (status === "locked" && u.active && u.locked)));
  }, [items, q, role, status]);
  const selected = items.find((u) => u.id === selectedId) ?? null;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      await load();
    } catch (err) {
      setMsg({ kind: "err", text: (err as Error).message });
    }
  }

  return (
    <StaffShell user={user} title="Admin TI · manajemen pengguna">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-bold">Manajemen pengguna</h1>
        <button type="button" className="btn btn-primary" onClick={() => { setAdding(true); setSelectedId(null); setMsg(null); }}>Tambah pengguna</button>
      </div>
      <div role="group" aria-label="Ringkasan status" className="mb-3 flex flex-wrap gap-2">
        {([["all", "Semua"], ["active", "Aktif"], ["locked", "Terkunci"], ["inactive", "Nonaktif"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}
            className={`btn !min-h-[40px] ${status === k ? "btn-primary" : "btn-ghost"}`}>{label} <span className="font-normal">({counts[k]})</span></button>
        ))}
      </div>
      {msg ? <p role="status" className={`mb-3 rounded-lg p-2 text-sm ${msg.kind === "ok" ? "bg-[var(--color-ok-soft)] text-[var(--color-ok)]" : "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"}`}>{msg.text}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section className="card p-4" aria-labelledby="ul-h">
          <h2 id="ul-h" className="sr-only">Daftar pengguna</h2>
          <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
            <div>
              <label htmlFor="uq" className="text-sm font-semibold">Cari nama atau email</label>
              <input id="uq" className="field w-full" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div>
              <label htmlFor="uf" className="text-sm font-semibold">Peran</label>
              <select id="uf" className="field w-full" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="all">Semua peran</option>
                {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="text-xs uppercase text-[var(--color-muted)]">
                <tr><th className="p-2">Nama</th><th className="p-2">Peran</th><th className="p-2">Status</th><th className="p-2">2FA</th><th className="p-2">Sesi</th><th className="p-2">Tiket berjalan</th><th className="p-2"><span className="sr-only">Aksi</span></th></tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <tr key={u.id} className={`border-t border-[var(--color-line)] ${u.id === selectedId ? "bg-[var(--color-brand-soft)]" : ""}`}>
                    <td className="p-2">
                      <span className="font-semibold">{u.name}</span>{u.id === user?.id ? <span className="ml-1 text-xs text-[var(--color-muted)]">(Anda)</span> : null}
                      {u.isDummy ? <span className="badge ml-1 bg-[var(--color-warn-soft)] text-[var(--color-warn)]">DUMMY</span> : null}
                      <div className="text-xs text-[var(--color-muted)]">{u.email}</div>
                    </td>
                    <td className="p-2">{ROLE_LABEL[u.roleCode] ?? u.roleCode}</td>
                    <td className="p-2"><StatusBadge u={u} /></td>
                    <td className="p-2">{u.totpEnabled ? "Aktif" : "–"}</td>
                    <td className="p-2">{u.activeSessions}</td>
                    <td className="p-2">{u.openTickets}</td>
                    <td className="p-2 text-right">
                      <button type="button" className="btn btn-ghost !min-h-[40px]" aria-label={`Kelola ${u.name}`} onClick={() => { setSelectedId(u.id); setAdding(false); setMsg(null); }}>Kelola</button>
                    </td>
                  </tr>
                ))}
                {shown.length === 0 ? <tr><td colSpan={7} className="p-4 text-center text-[var(--color-muted)]">Tidak ada pengguna yang cocok.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>

        <aside>
          {adding ? <AddUser minPw={minPw} onCancel={() => setAdding(false)} onDone={(text) => { setAdding(false); setMsg({ kind: "ok", text }); void load(); }} /> : null}
          {selected && !adding ? <ManageUser key={selected.id} u={selected} self={selected.id === user?.id} minPw={minPw} run={run} onClose={() => setSelectedId(null)} /> : null}
          {!adding && !selected ? (
            <div className="card p-4 text-sm text-[var(--color-muted)]">
              <p>Pilih <strong>Kelola</strong> pada salah satu pengguna untuk mengubah data, peran, kata sandi, atau status akun.</p>
              <p className="mt-2">Pengguna tidak dihapus agar jejak audit tetap utuh; nonaktifkan akun yang tidak dipakai lagi.</p>
              <p className="mt-2">Admin TI tidak dapat membaca isi percakapan maupun data pribadi calon mahasiswa.</p>
            </div>
          ) : null}
        </aside>
      </div>
    </StaffShell>
  );
}

function AddUser({ minPw, onCancel, onDone }: { minPw: number; onCancel: () => void; onDone: (text: string) => void }) {
  const [form, setForm] = useState({ email: "", name: "", role: "cp", password: "" });
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await api("/api/admin/users", { body: form });
      onDone(`Pengguna ${form.email} dibuat. Serahkan kata sandi awal secara langsung, bukan lewat chat.`);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }
  return (
    <form onSubmit={submit} className="card flex flex-col gap-2 p-4" aria-labelledby="add-h">
      <h2 id="add-h" className="text-base font-bold">Tambah pengguna</h2>
      {err ? <p role="alert" className="text-sm text-[var(--color-danger)]">{err}</p> : null}
      <label htmlFor="ae" className="text-sm font-semibold">Email</label>
      <input id="ae" className="field" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
      <label htmlFor="an" className="text-sm font-semibold">Nama</label>
      <input id="an" className="field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
      <label htmlFor="ar" className="text-sm font-semibold">Peran</label>
      <select id="ar" className="field" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
        {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <label htmlFor="ap" className="text-sm font-semibold">Kata sandi awal (min. {minPw} karakter)</label>
      <div className="flex gap-2">
        <input id="ap" className="field min-w-0 flex-1 font-mono" type="text" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={minPw} />
        <button type="button" className="btn btn-ghost" onClick={() => setForm({ ...form, password: generatePassword() })}>Buat acak</button>
      </div>
      <div className="mt-2 flex gap-2">
        <button type="submit" className="btn btn-primary">Simpan</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Batal</button>
      </div>
    </form>
  );
}

function ManageUser({ u, self, minPw, run, onClose }: {
  u: UserRow; self: boolean; minPw: number; onClose: () => void;
  run: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const [name, setName] = useState(u.name);
  const [role, setRole] = useState(u.roleCode);
  const [pw, setPw] = useState("");
  const base = `/api/admin/users/${u.id}`;
  const roleChanged = role !== u.roleCode;
  const consequence = (what: string) =>
    `${what}${u.activeSessions ? ` Sesi aktif (${u.activeSessions}) akan diakhiri.` : ""}${u.openTickets ? ` Tiket yang sedang ditangani (${u.openTickets}) dikembalikan ke antrean.` : ""}`;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (roleChanged && !window.confirm(consequence(`Ubah peran ${u.name} menjadi ${ROLE_LABEL[role]}?`))) return;
    await run(() => api(base, { body: { name, role } }), roleChanged ? `Peran ${u.name} diubah menjadi ${ROLE_LABEL[role]}.` : "Data pengguna disimpan.");
  }
  async function resetPw(e: React.FormEvent) {
    e.preventDefault();
    if (!window.confirm(`Ganti kata sandi ${u.name}?${self ? "" : " Semua sesinya akan diakhiri."}`)) return;
    await run(() => api(`${base}/password`, { body: { password: pw } }), `Kata sandi ${u.name} diganti. Serahkan secara langsung, bukan lewat chat.`);
  }

  return (
    <div className="card flex flex-col gap-4 p-4" aria-labelledby="mu-h">
      <div className="flex items-start gap-2">
        <div className="mr-auto">
          <h2 id="mu-h" className="text-base font-bold">{u.name}</h2>
          <p className="text-sm text-[var(--color-muted)]">{u.email}</p>
        </div>
        <button type="button" className="btn btn-ghost !min-h-[40px]" onClick={onClose}>Tutup</button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-[var(--color-muted)]">Status</dt><dd><StatusBadge u={u} />{u.locked && u.lockedUntil ? <span className="ml-1 text-xs">s.d. {time(u.lockedUntil)}</span> : null}</dd>
        <dt className="text-[var(--color-muted)]">Kehadiran</dt><dd>{PRESENCE[u.presence] ?? u.presence}</dd>
        <dt className="text-[var(--color-muted)]">Sesi aktif</dt><dd>{u.activeSessions}</dd>
        <dt className="text-[var(--color-muted)]">Tiket berjalan</dt><dd>{u.openTickets}</dd>
        <dt className="text-[var(--color-muted)]">Dibuat</dt><dd>{time(u.createdAt)}</dd>
      </dl>

      <form onSubmit={save} className="flex flex-col gap-2 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">Data & peran</h3>
        <label htmlFor="mn" className="text-sm font-semibold">Nama</label>
        <input id="mn" className="field" value={name} onChange={(e) => setName(e.target.value)} required />
        <label htmlFor="mr" className="text-sm font-semibold">Peran</label>
        <select id="mr" className="field" value={role} disabled={self} onChange={(e) => setRole(e.target.value)}>
          {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {self ? <p className="text-xs text-[var(--color-muted)]">Peran akun sendiri tidak dapat diubah.</p> : null}
        {roleChanged ? <p className="text-xs text-[var(--color-warn)]">Mengubah peran mengakhiri sesi pengguna dan mengembalikan tiket yang sedang ditanganinya ke antrean.</p> : null}
        <button type="submit" className="btn btn-primary self-start" disabled={name.trim() === u.name && !roleChanged}>Simpan perubahan</button>
      </form>

      <form onSubmit={resetPw} className="flex flex-col gap-2 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">Reset kata sandi</h3>
        <label htmlFor="mp" className="text-sm font-semibold">Kata sandi baru (min. {minPw} karakter)</label>
        <div className="flex gap-2">
          <input id="mp" className="field min-w-0 flex-1 font-mono" type="text" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={minPw} />
          <button type="button" className="btn btn-ghost" onClick={() => setPw(generatePassword())}>Buat acak</button>
        </div>
        <button type="submit" className="btn btn-warn self-start">Ganti kata sandi</button>
      </form>

      <div className="flex flex-col gap-2 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">Keamanan akun</h3>
        <div className="flex flex-wrap gap-2">
          {u.locked ? <button type="button" className="btn btn-ghost" onClick={() => void run(() => api(`${base}/unlock`, { body: {} }), `Kunci akun ${u.name} dibuka.`)}>Buka kunci</button> : null}
          {u.totpEnabled ? <button type="button" className="btn btn-ghost" onClick={() => { if (window.confirm(`Matikan 2FA ${u.name}? Pengguna harus mengaktifkannya kembali.`)) void run(() => api(`${base}/reset-2fa`, { body: {} }), `2FA ${u.name} direset.`); }}>Reset 2FA</button> : null}
          {u.activeSessions && !self ? <button type="button" className="btn btn-ghost" onClick={() => { if (window.confirm(`Akhiri semua sesi ${u.name}?`)) void run(() => api(`${base}/sessions/revoke`, { body: {} }), `Semua sesi ${u.name} diakhiri.`); }}>Akhiri semua sesi</button> : null}
          {!u.locked && !u.totpEnabled && (!u.activeSessions || self) ? <p className="text-sm text-[var(--color-muted)]">Tidak ada tindakan keamanan yang diperlukan.</p> : null}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--color-line)] pt-3">
        <h3 className="text-sm font-bold">Status akun</h3>
        {u.active ? (
          self ? <p className="text-sm text-[var(--color-muted)]">Akun sendiri tidak dapat dinonaktifkan.</p> : (
            <button type="button" className="btn btn-danger self-start" onClick={() => { if (window.confirm(consequence(`Nonaktifkan ${u.name}?`))) void run(() => api(`${base}/active`, { body: { active: false } }), `${u.name} dinonaktifkan.`); }}>Nonaktifkan akun</button>
          )
        ) : (
          <button type="button" className="btn btn-primary self-start" onClick={() => void run(() => api(`${base}/active`, { body: { active: true } }), `${u.name} diaktifkan kembali.`)}>Aktifkan kembali</button>
        )}
      </div>
    </div>
  );
}
