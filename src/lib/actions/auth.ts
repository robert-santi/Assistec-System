"use server";

import { login as doLogin, clearSession, createSession, hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";

export async function loginAction(prev: { error?: string } | null, formData: FormData) {
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const res = await doLogin(email, password);
  if ("error" in res && res.error) return { error: res.error };
  redirect("/");
}

export async function setupAction(prev: { error?: string } | null, formData: FormData) {
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");
  if (!name || !email || !password) {
    return { error: "Preencha nome, e-mail e senha." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Digite um e-mail válido." };
  }
  if (password.length < 6) {
    return { error: "A senha precisa ter pelo menos 6 caracteres." };
  }
  if (password !== confirmPassword) {
    return { error: "As senhas não coincidem." };
  }
  const count = await prisma.user.count();
  if (count > 0) {
    return { error: "O acesso inicial já foi configurado. Faça login." };
  }
  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await hashPassword(password),
      role: "ADMIN",
    },
  });
  await createSession({
    id: user.id,
    name: user.name,
    email: user.email,
    role: "ADMIN",
  });
  redirect("/");
}

export async function logoutAction() {
  await clearSession();
  redirect("/login");
}
