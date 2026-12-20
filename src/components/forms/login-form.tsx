"use client";

import { loginAction } from "@/lib/actions/auth";
import { Button, Field, Input } from "@/components/ui";
import { UserCard, type UserOption } from "@/components/user-picker";
import { Search } from "lucide-react";
import { useActionState, useMemo, useRef, useState } from "react";

// Login por nome: a equipe da loja aparece em cartões (nome + papel),
// a pessoa toca no próprio nome e digita a senha. E-mail fica como
// alternativa discreta para casos raros (ex.: dois nomes iguais).
export function LoginForm({ users }: { users: UserOption[] }) {
  const [state, action, pending] = useActionState(loginAction, null);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(
    users.length === 1 ? users[0].id : ""
  );
  const [byEmail, setByEmail] = useState(users.length === 0);
  const [query, setQuery] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.name.toLowerCase().includes(q));
  }, [users, query]);

  function select(user: UserOption) {
    setSelectedId(user.id);
    // Senha é o próximo passo: já deixa o cursor nela.
    requestAnimationFrame(() => passwordRef.current?.focus());
  }

  return (
    <form action={action} className="mt-8 space-y-4" autoComplete="on">
      {!byEmail ? (
        <>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Quem está entrando?</p>
            {users.length > 8 && (
              <div className="relative mb-3">
                <Search
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar pelo nome…"
                  className="pl-9 text-base"
                  autoComplete="off"
                />
              </div>
            )}
            <div className="grid max-h-[42dvh] grid-cols-1 gap-2 overflow-y-auto pr-1 min-[420px]:grid-cols-2">
              {visible.map((user) => (
                <UserCard
                  key={user.id}
                  user={user}
                  selected={selectedId === user.id}
                  onSelect={() => select(user)}
                />
              ))}
              {visible.length === 0 && (
                <p className="py-3 text-sm text-muted">
                  Nenhum usuário com esse nome.
                </p>
              )}
            </div>
          </div>
          <input type="hidden" name="userId" value={selectedId} />
        </>
      ) : (
        <Field label="E-mail">
          <Input
            name="email"
            type="email"
            inputMode="email"
            required
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="seu e-mail"
            className="text-base"
          />
        </Field>
      )}
      <Field label="Senha">
        <div className="relative">
          <Input
            ref={passwordRef}
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="sua senha"
            className="pr-16 text-base"
          />
          <button
            type="button"
            className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-xs font-medium text-muted"
            onClick={() => setShowPassword((value) => !value)}
          >
            {showPassword ? "Ocultar" : "Ver"}
          </button>
        </div>
      </Field>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      {!byEmail && !selectedId && (
        <p className="text-sm text-muted">Toque no seu nome para entrar.</p>
      )}
      <Button className="w-full" disabled={pending || (!byEmail && !selectedId)}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
      <div className="flex items-center justify-between text-xs text-muted">
        <a href="/recuperar-senha" className="text-brass underline">
          Esqueci minha senha
        </a>
        {users.length > 0 && (
          <button
            type="button"
            className="underline"
            onClick={() => setByEmail((v) => !v)}
          >
            {byEmail ? "Entrar pelo nome" : "Entrar com e-mail"}
          </button>
        )}
      </div>
    </form>
  );
}
