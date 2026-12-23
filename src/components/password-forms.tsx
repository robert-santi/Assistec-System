"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Button, Field, Input, Select } from "@/components/ui";
import {
  changeOwnPasswordAction,
  recoverPasswordAction,
  resetUserPasswordAction,
  verifyRecoveryKeyAction,
  type PasswordActionState,
} from "@/lib/actions/auth";

function Feedback({ state }: { state: PasswordActionState }) {
  if (state.error) return <p className="text-sm text-danger">{state.error}</p>;
  if (state.message) return <p className="text-sm text-ok">{state.message}</p>;
  return null;
}

function PasswordInput({
  name,
  autoComplete,
  placeholder,
}: {
  name: string;
  autoComplete: string;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        name={name}
        type={show ? "text" : "password"}
        required
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={placeholder}
        className="pr-16 text-base"
      />
      <button
        type="button"
        className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-xs font-medium text-muted"
        onClick={() => setShow((value) => !value)}
      >
        {show ? "Ocultar" : "Ver"}
      </button>
    </div>
  );
}

// Trocar a própria senha: Configurações e troca obrigatória (/trocar-senha).
export function ChangeOwnPasswordForm({
  redirectAfter = false,
}: {
  redirectAfter?: boolean;
}) {
  const [state, action, pending] = useActionState<PasswordActionState, FormData>(
    changeOwnPasswordAction,
    {}
  );
  if (state.ok) {
    return (
      <div className="space-y-3">
        <Feedback state={state} />
        {redirectAfter && (
          <Link href="/" className="text-sm font-semibold text-brass underline">
            Continuar para o painel
          </Link>
        )}
      </div>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <Field label="Senha atual">
        <PasswordInput name="currentPassword" autoComplete="current-password" />
      </Field>
      <Field label="Nova senha (mínimo 4 caracteres — pode ser só números)">
        <PasswordInput name="newPassword" autoComplete="new-password" />
      </Field>
      <Field label="Repita a nova senha">
        <PasswordInput name="confirmPassword" autoComplete="new-password" />
      </Field>
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Alterando…" : "Alterar senha"}</Button>
    </form>
  );
}

// Admin redefine a senha de um usuário na Equipe: senha temporária com
// troca obrigatória no próximo login dele.
export function ResetUserPasswordForm({
  userId,
  userName,
}: {
  userId: string;
  userName: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<PasswordActionState, FormData>(
    resetUserPasswordAction,
    {}
  );
  if (!open) {
    return (
      <button
        type="button"
        className="text-xs font-semibold text-brass hover:underline"
        onClick={() => setOpen(true)}
      >
        Redefinir senha
      </button>
    );
  }
  if (state.ok) {
    return (
      <div className="space-y-1">
        <Feedback state={state} />
        <button
          type="button"
          className="text-xs font-semibold text-brass hover:underline"
          onClick={() => setOpen(false)}
        >
          Fechar
        </button>
      </div>
    );
  }
  return (
    <form action={action} className="w-56 space-y-2">
      <input type="hidden" name="userId" value={userId} />
      <p className="text-xs text-muted">
        Senha temporária para {userName} — ele troca no próximo login.
      </p>
      <Field label="Senha temporária">
        <PasswordInput name="tempPassword" autoComplete="new-password" />
      </Field>
      <Field label="Repita a senha temporária">
        <PasswordInput name="confirmPassword" autoComplete="new-password" />
      </Field>
      <Feedback state={state} />
      <div className="flex items-center gap-3">
        <Button disabled={pending}>{pending ? "Salvando…" : "Redefinir"}</Button>
        <button
          type="button"
          className="text-xs font-semibold text-muted hover:underline"
          onClick={() => setOpen(false)}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

// Esqueci minha senha: valida a chave de licença e, só então, mostra os
// administradores para escolher de quem é a nova senha.
export function RecoveryForm() {
  const [verifyState, verifyAction, verifyPending] = useActionState<
    PasswordActionState,
    FormData
  >(verifyRecoveryKeyAction, {});
  const [recoverState, recoverAction, recoverPending] = useActionState<
    PasswordActionState,
    FormData
  >(recoverPasswordAction, {});

  if (recoverState.ok) {
    return (
      <div className="mt-8 space-y-3">
        <Feedback state={recoverState} />
        <Link href="/login" className="text-sm font-semibold text-brass underline">
          Voltar ao login
        </Link>
      </div>
    );
  }

  if (verifyState.ok && verifyState.admins && verifyState.recoveryToken) {
    return (
      <form action={recoverAction} className="mt-8 space-y-4">
        <input type="hidden" name="recoveryToken" value={verifyState.recoveryToken} />
        <p className="text-sm text-ok">
          Chave de licença confirmada. Agora defina a nova senha do
          administrador.
        </p>
        <Field label="Administrador">
          <Select name="adminId" required className="text-base">
            {verifyState.admins.map((admin) => (
              <option key={admin.id} value={admin.id}>
                {admin.name} ({admin.email})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Nova senha (mínimo 4 caracteres — pode ser só números)">
          <PasswordInput name="newPassword" autoComplete="new-password" />
        </Field>
        <Field label="Repita a nova senha">
          <PasswordInput name="confirmPassword" autoComplete="new-password" />
        </Field>
        <Feedback state={recoverState} />
        <Button className="w-full" disabled={recoverPending}>
          {recoverPending ? "Redefinindo…" : "Redefinir senha"}
        </Button>
      </form>
    );
  }

  return (
    <form action={verifyAction} className="mt-8 space-y-4">
      <Field label="Chave de licença da loja">
        <Input
          name="key"
          required
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          placeholder="AST1-XXXXX-XXXXX-..."
          className="text-base"
        />
      </Field>
      <p className="text-xs leading-relaxed text-muted">
        É a mesma chave usada para ativar o programa neste computador. Ela
        prova que a loja é sua e libera definir uma nova senha de
        administrador — sem precisar de e-mail.
      </p>
      <Feedback state={verifyState} />
      <Button className="w-full" disabled={verifyPending}>
        {verifyPending ? "Conferindo…" : "Conferir chave"}
      </Button>
    </form>
  );
}
