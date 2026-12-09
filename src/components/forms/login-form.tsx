"use client";

import { loginAction } from "@/lib/actions/auth";
import { Button, Field, Input } from "@/components/ui";
import { useActionState, useState } from "react";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, null);
  const [showPassword, setShowPassword] = useState(false);
  return (
    <form action={action} className="mt-8 space-y-4" autoComplete="on">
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
      <Field label="Senha">
        <div className="relative">
          <Input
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
      <Button className="w-full" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
