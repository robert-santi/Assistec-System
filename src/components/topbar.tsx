"use client";

import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { useState } from "react";

export function Topbar() {
  const [q, setQ] = useState("");
  const router = useRouter();
  return (
    <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-paper/90 px-6 backdrop-blur">
      <form
        className="relative w-full max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          router.push(`/os?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar OS, cliente, IMEI, telefone…"
          className="h-10 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-sm outline-none ring-brass/30 focus:ring-2"
        />
      </form>
      <div className="hidden items-center gap-2 text-xs text-muted sm:flex">
        <span className="rounded-full bg-ok/10 px-2.5 py-1 font-semibold text-ok">Oficina aberta</span>
      </div>
    </header>
  );
}
