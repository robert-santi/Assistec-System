"use client";

// Kanban de OS com arrastar e soltar (pedido do Robert, 2026-12-20):
// arrastar o cartão para outra coluna muda o status pela MESMA ação da
// tela da OS (moveWorkOrderStatusAction → applyWorkOrderStatus), então
// email de "pronta", limpeza de avisos e histórico se comportam igual.
// HTML5 drag-and-drop nativo — nenhuma biblioteca nova. Clique simples
// continua abrindo a OS (o arrasto só começa ao mover de verdade).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { OS_FLOW, OS_STATUS, type OsStatus } from "@/lib/constants";
import { moveWorkOrderStatusAction } from "@/lib/actions/orders";
import { PriorityBadge } from "./status-badge";
import { branchProfile, branchStatusLabel } from "@/lib/branch";

type CardOs = {
  id: string;
  number: string;
  status: string;
  priority: string;
  customer: string;
  device: string;
  totalLabel: string;
};

export function OsBoard({ items: initialItems, branch }: { items: CardOs[]; branch?: string }) {
  const profile = branchProfile(branch);
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const draggedRef = useRef(false);

  async function dropOn(status: OsStatus) {
    const id = dragId;
    setOverStatus(null);
    setDragId(null);
    if (!id) return;
    const card = items.find((i) => i.id === id);
    if (!card || card.status === status) return;
    const previous = items;
    // Otimista: o cartão muda na hora; se o servidor recusar, volta.
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status } : i)));
    setError("");
    setNotice("");
    const result = await moveWorkOrderStatusAction(id, status);
    if (!result.ok) {
      setItems(previous);
      setError(result.error || "Não foi possível mudar o status.");
      return;
    }
    setNotice(
      status === "PRONTA"
        ? `${card.number} ${profile.statusLabels.PRONTA.toLowerCase()} — o ${profile.customerSingular.toLowerCase()} é avisado por email (se configurado) e entra na fila do WhatsApp.`
        : `${card.number} movido para ${branchStatusLabel(profile, status)}.`
    );
    router.refresh();
  }

  return (
    <div>
      <p className="mb-3 text-xs text-muted">
        Arraste o cartão para outra coluna para mudar o status. Clique no cartão para abrir.
      </p>
      {error && (
        <p className="mb-3 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-3 rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-sm text-ok">
          {notice}
        </p>
      )}
      <div className="flex gap-3 overflow-x-auto pb-4">
        {OS_FLOW.map((status) => {
          const col = items.filter((i) => i.status === status);
          const isOver = overStatus === status && dragId !== null;
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOverStatus(status);
              }}
              onDragLeave={() => setOverStatus((s) => (s === status ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                void dropOn(status);
              }}
              className={`w-64 shrink-0 rounded-2xl p-3 transition ${
                isOver
                  ? "bg-brass/10 ring-2 ring-inset ring-brass/60"
                  : "bg-paper-2/70 ring-1 ring-inset ring-transparent"
              }`}
            >
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  {branchStatusLabel(profile, status)}
                </p>
                <span className="text-xs font-semibold text-ink">{col.length}</span>
              </div>
              <div className="min-h-16 space-y-2">
                {col.map((os) => (
                  <Link
                    key={os.id}
                    href={`/os/${os.id}`}
                    draggable
                    onDragStart={(e) => {
                      draggedRef.current = true;
                      setDragId(os.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", os.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverStatus(null);
                      // Evita que o clique pós-arrasto abra a OS.
                      setTimeout(() => {
                        draggedRef.current = false;
                      }, 50);
                    }}
                    onClick={(e) => {
                      if (draggedRef.current) e.preventDefault();
                    }}
                    className={`block cursor-grab rounded-xl border bg-card p-3 transition hover:border-brass active:cursor-grabbing ${
                      dragId === os.id
                        ? "rotate-2 border-brass opacity-50 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
                        : "border-line"
                    }`}
                  >
                    <p className="text-xs font-semibold text-brass">{os.number}</p>
                    <p className="mt-1 text-sm font-medium text-ink">{os.customer}</p>
                    <p className="text-xs text-muted">{os.device}</p>
                    <div className="mt-2 flex items-center justify-between">
                      <PriorityBadge priority={os.priority} />
                      <span className="text-xs font-medium">{os.totalLabel}</span>
                    </div>
                  </Link>
                ))}
                {col.length === 0 && (
                  <p
                    className={`rounded-xl border border-dashed px-3 py-4 text-center text-xs ${
                      isOver ? "border-brass/60 text-brass" : "border-line/60 text-muted"
                    }`}
                  >
                    {isOver ? "Solte aqui" : "Nenhuma OS"}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
