"use client";

// Checklist de entrada/saída + assinatura do cliente na tela (Fase 2).
// Assinatura fica só no banco local, nunca sobe pra nuvem.
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { saveOsChecklist, saveOsSignature } from "@/lib/actions/fase2";
import { CHECKLIST_ITEMS } from "@/lib/checklist";

export function OsChecklistSignature({
  osId,
  initial,
  signatureData,
  signedAt,
}: {
  osId: string;
  initial: Record<string, boolean>;
  signatureData?: string | null;
  signedAt?: string | null;
}) {
  const [checks, setChecks] = useState<Record<string, boolean>>(initial);
  const [msg, setMsg] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  async function saveChecks() {
    const fd = new FormData();
    fd.set("checklistJson", JSON.stringify(checks));
    await saveOsChecklist(osId, fd);
    setMsg("Checklist salvo.");
  }
  function pos(e: React.PointerEvent) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * 600, y: ((e.clientY - rect.top) / rect.height) * 200 };
  }
  async function saveSignature() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fd = new FormData();
    fd.set("signatureData", canvas.toDataURL("image/png"));
    await saveOsSignature(osId, fd);
    setMsg("Assinatura salva.");
  }

  const done = CHECKLIST_ITEMS.filter((i) => checks[i]).length;
  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brass/15 text-lg">✅</span>
          <div>
            <p className="font-bold">Checklist de entrada/saída</p>
            <p className="text-xs text-muted">{done} de {CHECKLIST_ITEMS.length} conferidos</p>
          </div>
          <span className="ml-auto h-2 w-28 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full rounded-full bg-gradient-to-r from-[#3d9bff] to-[#2fbf71] transition-all" style={{ width: `${(done / CHECKLIST_ITEMS.length) * 100}%` }} />
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CHECKLIST_ITEMS.map((item) => (
            <label key={item} className={`flex min-w-0 cursor-pointer items-center gap-2.5 break-words rounded-[13px] border px-3.5 py-2.5 text-sm transition hover:border-brass/60 ${checks[item] ? "border-ok/50 bg-ok/10 font-semibold" : "border-line bg-white/5 text-muted"}`}>
              <input type="checkbox" className="sr-only" checked={Boolean(checks[item])}
                onChange={(e) => setChecks((c) => ({ ...c, [item]: e.target.checked }))} />
              <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs ${checks[item] ? "bg-ok text-white" : "border border-line"}`}>{checks[item] ? "✓" : ""}</span>
              {item}
            </label>
          ))}
        </div>
        <Button size="sm" className="mt-3" onClick={() => void saveChecks()}>Salvar checklist</Button>
      </div>
      <div>
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/20 text-lg">✍️</span>
          <div>
            <p className="font-bold">Assinatura do cliente</p>
            <p className="text-xs text-muted">{signedAt ? `Assinado em ${signedAt} · fica só neste PC` : "Assine com mouse ou dedo · fica só neste PC, nunca sobe pra nuvem"}</p>
          </div>
        </div>
        {signatureData && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signatureData} alt="Assinatura do cliente" className="mt-3 h-20 rounded-2xl border border-line bg-white object-contain" />
        )}
        <canvas
          ref={canvasRef} width={600} height={200}
          className="mt-3 h-36 w-full touch-none rounded-2xl border-2 border-dashed border-brass/40 bg-white shadow-[inset_0_2px_10px_rgba(0,0,0,0.08)]"
          onPointerDown={(e) => { drawing.current = true; const ctx = canvasRef.current!.getContext("2d")!; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); }}
          onPointerMove={(e) => { if (!drawing.current) return; const ctx = canvasRef.current!.getContext("2d")!; const p = pos(e); ctx.lineWidth = 2.5; ctx.lineCap = "round"; ctx.strokeStyle = "#111"; ctx.lineTo(p.x, p.y); ctx.stroke(); }}
          onPointerUp={() => { drawing.current = false; }}
        />
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => void saveSignature()}>✍️ Salvar assinatura</Button>
          <Button size="sm" variant="outline" onClick={() => { const c = canvasRef.current; c?.getContext("2d")?.clearRect(0, 0, c.width, c.height); }}>Limpar</Button>
        </div>
      </div>
      {msg && <p className="rounded-2xl border border-ok/40 bg-ok/10 px-4 py-3 text-sm font-semibold text-ok">✅ {msg}</p>}
    </div>
  );
}
