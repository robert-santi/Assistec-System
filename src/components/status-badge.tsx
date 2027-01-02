import { Badge } from "./ui";
import { OS_STATUS, PRIORITY, type OsStatus } from "@/lib/constants";
import { branchProfile, branchStatusLabel } from "@/lib/branch";

export function StatusBadge({ status, branch }: { status: string; branch?: string }) {
  const meta = OS_STATUS[status as OsStatus];
  return <Badge color={meta?.color || "slate"}>{branchStatusLabel(branchProfile(branch), status)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const meta = PRIORITY[priority as keyof typeof PRIORITY];
  return <Badge color={meta?.color || "slate"}>{meta?.label || priority}</Badge>;
}

export function PayBadge({ status }: { status: string }) {
  const map: Record<string, { color: string; label: string }> = {
    PAGO: { color: "emerald", label: "Pago" },
    PARCIAL: { color: "amber", label: "Parcial" },
    PENDENTE: { color: "rose", label: "Pendente" },
  };
  const m = map[status] || { color: "slate", label: status };
  return <Badge color={m.color}>{m.label}</Badge>;
}
