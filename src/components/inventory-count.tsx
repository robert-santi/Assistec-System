"use client";

// Inventário por código de barras/IMEI: bipar soma na contagem,
// conferir diferença e aplicar ajuste com movimentação registrada.
import { useMemo, useState } from "react";
import { Input } from "@/components/ui";
import { applyInventoryCount } from "@/lib/actions/fase2";

type Prod = { id: string; sku: string; barcode: string | null; name: string; stock: number; category?: string; imei1: string | null; imei2: string | null };
import { productIcon } from "@/components/caixa-pos";
import { branchProfile } from "@/lib/branch";

export function InventoryCount({ products, branch }: { products: Prod[]; branch?: string }) {
  const profile = branchProfile(branch);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const rows = useMemo(
    () => products.filter((p) => counts[p.id] != null).map((p) => ({ ...p, counted: counts[p.id], diff: counts[p.id] - p.stock })),
    [products, counts]
  );

  function scan(raw: string) {
    const q = raw.trim();
    if (!q) return;
    const digits = q.replace(/\D/g, "");
    const p = products.find((x) => x.barcode === q || x.sku.toLowerCase() === q.toLowerCase() || (digits.length >= 14 && (x.imei1 === digits || x.imei2 === digits)));
    if (!p) { setMsg(profile.features.imei ? "Não encontrado por código/SKU/IMEI." : "Não encontrado por código/SKU."); return; }
    setCounts((c) => ({ ...c, [p.id]: (c[p.id] || 0) + 1 }));
    setCode("");
    setMsg(`${p.name}: contado ${(counts[p.id] || 0) + 1} de ${p.stock} no sistema.`);
  }

  async function apply() {
    const fd = new FormData();
    fd.set("countJson", JSON.stringify(rows.map((r) => ({ productId: r.id, counted: r.counted }))));
    const res = await applyInventoryCount(fd);
    setMsg(`Inventário aplicado: ${res.adjusted} produto(s) ajustado(s).`);
    setCounts({});
  }

  const conferem = rows.filter((r) => r.diff === 0).length;
  const divergem = rows.length - conferem;
  return (
    <div className="space-y-4">
      <form className="relative" onSubmit={(e) => { e.preventDefault(); scan(code); }}>
        <span className="pointer-events-none absolute left-[18px] top-1/2 -translate-y-1/2 text-xl">🔎</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} autoFocus
          placeholder={profile.features.imei ? "Bipar código de barras, SKU ou IMEI e Enter" : "Bipar código de barras ou SKU e Enter"}
          className="w-full rounded-2xl border border-line bg-black/30 py-[17px] pl-[52px] pr-4 text-[17px] outline-none transition focus:border-brass focus:ring-4 focus:ring-brass/20" />
      </form>
      <div className="grid gap-3.5 sm:grid-cols-3">
        {[
          { icon: "📦", bg: "bg-brass/15", value: String(rows.length), label: "Produtos contados" },
          { icon: "✅", bg: "bg-ok/15", value: String(conferem), label: "Conferem com o sistema" },
          { icon: "⚠️", bg: "bg-warn/15", value: String(divergem), label: "Com diferença" },
        ].map((c) => (
          <div key={c.label} className="rounded-[18px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4">
            <span className={`mb-2.5 grid h-10 w-10 place-items-center rounded-xl text-lg ${c.bg}`}>{c.icon}</span>
            <b className="tnum block text-2xl">{c.value}</b><span className="text-xs text-muted">{c.label}</span>
          </div>
        ))}
      </div>
      {msg && <p className="rounded-2xl border border-dashed border-brass/50 bg-brass/10 px-4 py-3 text-[13px]">💡 {msg}</p>}
      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm leading-relaxed text-muted">
          <span className="mb-2 block text-4xl">📋</span>
          Nenhum produto contado ainda.<br />Bipe o primeiro código pra começar a conferência.
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {rows.map((r) => (
              <div key={r.id} className="rounded-[17px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brass/15 text-[22px]">{productIcon(r.name, r.category)}</span>
                  <div className="min-w-0">
                    <b className="block truncate text-sm">{r.name}</b>
                    <span className="tnum text-[11px] text-muted">{profile.features.imei && r.imei1 ? `IMEI …${r.imei1.slice(-4)}` : r.sku} · sistema {r.stock}</span>
                  </div>
                  <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${r.diff === 0 ? "bg-ok/15 text-ok" : "bg-warn/15 text-warn"}`}>
                    {r.diff === 0 ? "Confere ✓" : `Diferença ${r.diff > 0 ? "+" : ""}${r.diff}`}
                  </span>
                </div>
                <label className="mt-3 flex items-center gap-2 text-[13px] text-muted">Contado
                  <Input type="number" className="w-24" value={r.counted}
                    onChange={(e) => setCounts((c) => ({ ...c, [r.id]: Number(e.target.value) || 0 }))} />
                </label>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => void apply()}
            className="w-full rounded-2xl bg-gradient-to-br from-[#3ecf7f] to-[#128a4c] py-4 text-[17px] font-bold text-white shadow-[0_12px_28px_rgba(47,191,113,0.35)] transition hover:brightness-110 active:scale-[0.99] sm:w-auto sm:px-8">
            ✅ Aplicar ajustes do inventário
          </button>
        </>
      )}
    </div>
  );
}
