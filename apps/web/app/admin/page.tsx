"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StaffShell } from "@/components/StaffShell";
import { useStaff } from "@/components/useStaff";
import { api } from "@/lib/api";

/** Admin TI: channel integrations (FR-42). User accounts live in /admin/pengguna. */
export default function Admin() {
  const { user } = useStaff(["admin"]);
  const [channels, setChannels] = useState<any[]>([]);
  const load = useCallback(async () => {
    setChannels((await api("/api/admin/channels")).items);
  }, []);
  useEffect(() => void (user && load()), [user, load]);
  return (
    <StaffShell user={user} title="Admin TI · integrasi kanal">
      <p className="mb-3 text-sm">Pengelolaan akun petugas ada di menu <Link href="/admin/pengguna" className="font-semibold underline">Manajemen pengguna</Link>.</p>
      <section className="card overflow-x-auto p-4" aria-labelledby="ch-h">
        <h2 id="ch-h" className="mb-1 text-base font-bold">Integrasi kanal</h2>
        <p className="mb-2 text-sm text-[var(--color-muted)]">Kredensial penyedia disimpan di lingkungan server (.env), tidak di basis data. Menonaktifkan kanal membuat pesan masuk dari kanal itu diabaikan.</p>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-[var(--color-muted)]"><tr><th className="p-2">Kanal</th><th className="p-2">Mode</th><th className="p-2">Kredensial</th><th className="p-2">Webhook diamankan</th><th className="p-2">Status</th></tr></thead>
          <tbody>{channels.map((c) => (
            <tr key={c.code} className="border-t border-[var(--color-line)]">
              <td className="p-2 font-semibold">{c.name}</td>
              <td className="p-2">{c.mode === "simulator" ? <span className="badge bg-[var(--color-warn-soft)] text-[var(--color-warn)]">simulator</span> : c.mode}</td>
              <td className="p-2">{c.configured ? "Lengkap" : <span className="text-[var(--color-danger)]">Belum diisi</span>}</td>
              <td className="p-2">{c.webhookSecured === null ? "–" : c.webhookSecured ? "Ya" : <span className="text-[var(--color-danger)]">Belum</span>}</td>
              <td className="p-2"><button type="button" className={`btn ${c.enabled ? "btn-ghost" : "btn-primary"}`} onClick={() => void api(`/api/admin/channels/${c.code}`, { body: { enabled: !c.enabled } }).then(load)}>{c.enabled ? "Nonaktifkan" : "Aktifkan"}</button></td>
            </tr>))}
          </tbody>
        </table>
      </section>
    </StaffShell>
  );
}
