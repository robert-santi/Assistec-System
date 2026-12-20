"use client";

import { ROLES, type Role } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

export type UserOption = { id: string; name: string; role: string };

export function userInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function roleLabel(role: string) {
  return ROLES[role as Role] || role;
}

export function UserAvatar({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-brass/15 font-bold text-brass",
        size === "sm" ? "h-7 w-7 text-[11px]" : "h-10 w-10 text-sm"
      )}
    >
      {userInitials(name)}
    </span>
  );
}

// Cartão clicável de usuário (nome + papel) usado no login e na troca de
// usuário do cabeçalho. Empresa pequena: grade de cartões; a busca aparece
// só quando há muita gente (quem chama decide).
export function UserCard({
  user,
  selected,
  onSelect,
  compact = false,
}: {
  user: UserOption;
  selected: boolean;
  onSelect: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl border text-left transition active:scale-[0.98]",
        compact ? "px-3 py-2" : "px-3.5 py-3",
        selected
          ? "border-brass/70 bg-brass/10 ring-2 ring-brass/25"
          : "border-line bg-card/70 hover:border-brass/40 hover:bg-paper-2"
      )}
    >
      <UserAvatar name={user.name} size={compact ? "sm" : "md"} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-ink">
          {user.name}
        </span>
        <span className="block text-xs text-muted">{roleLabel(user.role)}</span>
      </span>
      {selected && <Check size={16} className="shrink-0 text-brass" />}
    </button>
  );
}
