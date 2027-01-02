"use client";

import { setupAction } from "@/lib/actions/auth";
import { Button, Field, Input } from "@/components/ui";
import { useActionState, useState } from "react";
import { BRANCH_PROFILES, BRANCHES } from "@/lib/branch";

export function SetupForm() {
  const [state, action, pending] = useActionState(setupAction, null);
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form action={action} className="mt-8 space-y-4" autoComplete="off">
      <Field label="Seu nome">
        <Input
          name="name"
          type="text"
          required
          autoComplete="name"
          placeholder="ex.: Carlos Silva"
          className="text-base"
        />
      </Field>
      <Field label="E-mail de acesso">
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
      <Field label="Senha">
        <div className="relative">
          <Input
            name="password"
            type={showPassword ? "text" : "password"}
            required
            minLength={4}
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="mínimo 4 caracteres — pode ser só números"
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
      <Field label="Confirmar senha">
        <Input
          name="confirmPassword"
          type={showPassword ? "text" : "password"}
          required
          minLength={4}
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="digite a senha de novo"
          className="text-base"
        />
      </Field>
      <fieldset className="space-y-2.5">
        <legend className="mb-1 text-base font-bold">Qual é o ramo da sua loja?</legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
        {BRANCHES.map((b) => (
          <label key={b} className="relative flex cursor-pointer items-start gap-3 rounded-[17px] border border-line bg-[linear-gradient(160deg,var(--card-1),var(--card-2))] p-4 text-sm transition hover:-translate-y-0.5 hover:border-brass/60 has-checked:border-brass has-checked:bg-brass/15 has-checked:shadow-[0_12px_28px_rgba(43,143,255,0.25)]">
            <input type="radio" name="branch" value={b} defaultChecked={b === "ASSISTENCIA"} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brass/15 text-[22px]">{BRANCH_PROFILES[b].icon}</span>
            <span><strong className="block leading-snug">{BRANCH_PROFILES[b].label}</strong>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">{BRANCH_PROFILES[b].description}</span>
            </span>
          </label>
        ))}
        </div>
        <p className="text-xs text-muted">Dá pra trocar depois em Configurações (só administrador), sem apagar dados.</p>
      </fieldset>
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <Button className="w-full" disabled={pending}>
        {pending ? "Criando acesso…" : "Criar acesso e entrar"}
      </Button>
    </form>
  );
}
