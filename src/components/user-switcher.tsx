"use client";

import { switchUserAction } from "@/lib/actions/auth";
import { Button, Input } from "@/components/ui";
import {
  UserAvatar,
  UserCard,
  roleLabel,
  type UserOption,
} from "@/components/user-picker";
import { ArrowLeftRight, ChevronDown, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// Seletor de usuário do cabeçalho: mostra quem está logado e troca de
// usuário sem fechar o programa (balcão compartilhado — quem atendeu/vendeu
// fica registrado). Troca exige a senha do usuário destino, sempre.
export function UserSwitcher({
  current,
  users,
}: {
  current: UserOption;
  users: UserOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<UserOption | null>(null);
  const [query, setQuery] = useState("");
  const [state, action, pending] = useActionState(switchUserAction, null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const others = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter(
      (u) => u.id !== current.id && (!q || u.name.toLowerCase().includes(q))
    );
  }, [users, current.id, query]);

  // Troca concluída: fecha e recarrega os dados do servidor — menus e
  // permissões passam a ser os do novo usuário (área proibida redireciona).
  useEffect(() => {
    if (state?.ok) {
      setOpen(false);
      setTarget(null);
      setQuery("");
      router.refresh();
    }
  }, [state, router]);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
        setTarget(null);
      }
    }
    function onEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        setTarget(null);
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open]);

  function pick(user: UserOption) {
    setTarget(user);
    requestAnimationFrame(() => passwordRef.current?.focus());
  }

  return (
    <div className="relative shrink-0" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Usuário atual: ${current.name} (${roleLabel(current.role)}). Toque para trocar de usuário.`}
        className="flex items-center gap-2 rounded-full border border-line bg-card/70 py-1 pl-1 pr-2 text-left transition hover:border-brass/40 hover:bg-paper-2 active:scale-95"
      >
        <UserAvatar name={current.name} size="sm" />
        <span className="hidden max-w-32 truncate text-[13px] font-semibold text-ink md:block">
          {current.name}
        </span>
        <ChevronDown size={14} className="shrink-0 text-muted" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Trocar de usuário"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(320px,calc(100vw-24px))] rounded-2xl border border-line bg-paper p-3 shadow-[0_24px_60px_rgba(0,0,0,0.5)]"
        >
          <p className="flex items-center gap-2 px-1 text-sm font-semibold text-ink">
            <ArrowLeftRight size={15} className="text-brass" />
            Trocar de usuário
          </p>
          <p className="px-1 pb-2 pt-1 text-xs text-muted">
            Você está como {current.name} ({roleLabel(current.role)}). Quem vai
            atender agora entra com o próprio nome e senha.
          </p>

          {!target ? (
            <>
              {users.length > 9 && (
                <div className="relative mb-2">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar pelo nome…"
                    className="h-9 pl-9 text-sm"
                    autoComplete="off"
                  />
                </div>
              )}
              <div className="grid max-h-[50dvh] gap-1.5 overflow-y-auto pr-0.5">
                {others.map((user) => (
                  <UserCard
                    key={user.id}
                    user={user}
                    selected={false}
                    compact
                    onSelect={() => pick(user)}
                  />
                ))}
                {others.length === 0 && (
                  <p className="px-1 py-2 text-sm text-muted">
                    {users.length <= 1
                      ? "Só há um usuário cadastrado. Cadastre a equipe em Equipe para trocar de usuário."
                      : "Nenhum usuário com esse nome."}
                  </p>
                )}
              </div>
            </>
          ) : (
            <form action={action} className="space-y-3">
              <UserCard user={target} selected compact onSelect={() => {}} />
              <input type="hidden" name="userId" value={target.id} />
              <Input
                ref={passwordRef}
                name="password"
                type="password"
                required
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder={`Senha de ${target.name.split(" ")[0]}`}
                className="text-base"
              />
              {state?.error && (
                <p className="text-sm text-danger">{state.error}</p>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="flex-1"
                  onClick={() => setTarget(null)}
                  disabled={pending}
                >
                  Voltar
                </Button>
                <Button className="flex-1" disabled={pending}>
                  {pending ? "Trocando…" : "Trocar"}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
