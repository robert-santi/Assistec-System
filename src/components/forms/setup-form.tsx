"use client";

import { setupAction } from "@/lib/actions/auth";
import { Button, Field, Input } from "@/components/ui";
import { useActionState, useState } from "react";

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
      {state?.error && <p className="text-sm text-danger">{state.error}</p>}
      <Button className="w-full" disabled={pending}>
        {pending ? "Criando acesso…" : "Criar acesso e entrar"}
      </Button>
    </form>
  );
}
