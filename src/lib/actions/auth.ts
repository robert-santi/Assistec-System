"use server";

import fs from "fs";
import path from "path";
import { SignJWT, jwtVerify } from "jose";
import {
  login as doLogin,
  loginByUserId,
  clearSession,
  createSession,
  getSession,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  normalizePassword,
  verifyPassword,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { branchProfile } from "@/lib/branch";
import { dataDir, verifyLicenseForPasswordRecovery } from "@/lib/license";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

export type PasswordActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  // Recuperação: após validar a chave, a tela mostra os admins e o token
  // de curta duração que autoriza redefinir a senha de um deles.
  admins?: { id: string; name: string; email: string }[];
  recoveryToken?: string;
};

function validateNewPassword(
  password: string,
  confirmPassword: string
): string | null {
  if (normalizePassword(password).length < MIN_PASSWORD_LENGTH) {
    return `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres. Pode ser só números, como um PIN.`;
  }
  if (password !== confirmPassword) {
    return "As senhas não coincidem.";
  }
  return null;
}

export async function loginAction(prev: { error?: string } | null, formData: FormData) {
  const userId = String(formData.get("userId") || "");
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  // Caminho principal: usuário selecionado pelo nome na tela. E-mail fica
  // como alternativa discreta (ex.: dois funcionários com o mesmo nome).
  const res = userId
    ? await loginByUserId(userId, password)
    : await doLogin(email, password);
  if ("error" in res && res.error) return { error: res.error };
  // Senha temporária definida pelo admin: troca obrigatória antes de usar.
  if ("mustChangePassword" in res && res.mustChangePassword) {
    redirect("/trocar-senha");
  }
  redirect("/");
}

// ---- Trocar de usuário sem fechar o programa (cabeçalho) -------------------
// Quem está atendendo entra com o próprio login: escolher o nome e digitar
// a senha dele troca a sessão na hora (menus/permissões recalculam no
// próximo render). Troca NUNCA é livre: exige a senha do usuário destino,
// com o mesmo limite de tentativas do login.
export async function switchUserAction(
  _prev: { error?: string; ok?: boolean } | null,
  formData: FormData
): Promise<{ error?: string; ok?: boolean }> {
  const session = await getSession();
  if (!session) return { error: "Sua sessão expirou. Faça login novamente." };
  const userId = String(formData.get("userId") || "");
  const password = String(formData.get("password") || "");
  if (!userId) return { error: "Selecione o usuário." };
  if (userId === session.id) return { error: "Você já está usando este usuário." };
  const res = await loginByUserId(userId, password);
  if ("error" in res && res.error) return { error: res.error };
  if ("mustChangePassword" in res && res.mustChangePassword) {
    redirect("/trocar-senha");
  }
  revalidatePath("/", "layout");
  return { ok: true };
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
  const passwordError = validateNewPassword(password, confirmPassword);
  if (passwordError) return { error: passwordError };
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
  // Ramo escolhido na primeira configuração + catálogo inicial do ramo
  // (preço zerado: a loja preenche; nada de preço inventado).
  const profile = branchProfile(String(formData.get("branch") || "ASSISTENCIA"));
  await prisma.settings.upsert({
    where: { id: "main" },
    create: { id: "main", branch: profile.id },
    update: { branch: profile.id },
  });
  for (const item of profile.catalog) {
    const exists = await prisma.service.findFirst({ where: { name: item.name } });
    if (!exists) await prisma.service.create({ data: { name: item.name, category: item.category, defaultPrice: 0 } });
  }
  await createSession({
    id: user.id,
    name: user.name,
    email: user.email,
    role: "ADMIN",
    sessionVersion: user.sessionVersion,
  });
  redirect("/");
}

export async function logoutAction() {
  await clearSession();
  redirect("/login");
}

// ---- Trocar a própria senha (logado) ---------------------------------------
// Serve tanto em Configurações quanto na troca obrigatória após senha
// temporária (/trocar-senha): nos dois casos exige a senha atual.
export async function changeOwnPasswordAction(
  _prev: PasswordActionState,
  formData: FormData
): Promise<PasswordActionState> {
  const session = await getSession();
  if (!session) return { error: "Sua sessão expirou. Faça login novamente." };
  const currentPassword = String(formData.get("currentPassword") || "");
  const newPassword = String(formData.get("newPassword") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");
  const user = await prisma.user.findUnique({ where: { id: session.id } });
  if (!user || !user.active) {
    return { error: "Usuário não encontrado ou inativo." };
  }
  const ok = await verifyPassword(
    normalizePassword(currentPassword),
    user.passwordHash
  );
  if (!ok) return { error: "A senha atual está incorreta." };
  const passwordError = validateNewPassword(newPassword, confirmPassword);
  if (passwordError) return { error: passwordError };
  if (normalizePassword(newPassword) === normalizePassword(currentPassword)) {
    return { error: "A nova senha precisa ser diferente da atual." };
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      // Revoga sessões antigas (outro PC/navegador) e reemite a atual
      // logo abaixo para não derrubar quem acabou de trocar.
      sessionVersion: { increment: 1 },
    },
    select: { id: true, name: true, email: true, role: true, sessionVersion: true },
  });
  await createSession({
    id: updated.id,
    name: updated.name,
    email: updated.email,
    role: updated.role as typeof session.role,
    sessionVersion: updated.sessionVersion,
  });
  return { ok: true, message: "Senha alterada com sucesso." };
}

// ---- Admin redefine a senha de um usuário (Equipe) --------------------------
// Define uma senha temporária e marca troca obrigatória no próximo login:
// o funcionário entra com a temporária e o programa pede a senha definitiva
// antes de qualquer tela.
export async function resetUserPasswordAction(
  _prev: PasswordActionState,
  formData: FormData
): Promise<PasswordActionState> {
  const session = await getSession();
  if (!session) return { error: "Sua sessão expirou. Faça login novamente." };
  // Admin conferido no banco agora (não só no JWT): ex-admin rebaixado ou
  // inativado depois do login não redefine senha de ninguém.
  const me = await prisma.user.findUnique({
    where: { id: session.id },
    select: { role: true, active: true, sessionVersion: true },
  });
  if (!me || !me.active || me.role !== "ADMIN" || me.sessionVersion !== session.sessionVersion) {
    return { error: "Só o administrador pode redefinir senhas da equipe." };
  }
  const userId = String(formData.get("userId") || "");
  const tempPassword = String(formData.get("tempPassword") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) return { error: "Usuário não encontrado." };
  const passwordError = validateNewPassword(tempPassword, confirmPassword);
  if (passwordError) return { error: passwordError };
  const updated = await prisma.user.update({
    where: { id: target.id },
    data: {
      passwordHash: await hashPassword(tempPassword),
      mustChangePassword: true,
      // Sessões antigas do funcionário caem na hora; ele entra com a
      // temporária e troca.
      sessionVersion: { increment: 1 },
    },
    select: { id: true, name: true, email: true, role: true, sessionVersion: true },
  });
  if (updated.id === session.id) {
    // Admin redefiniu a própria senha: reemite a sessão para cair na
    // troca obrigatória em vez de ser derrubado sem aviso.
    await createSession({
      id: updated.id,
      name: updated.name,
      email: updated.email,
      role: updated.role as typeof session.role,
      sessionVersion: updated.sessionVersion,
    });
  }
  revalidatePath("/equipe");
  return {
    ok: true,
    message: `Senha temporária definida para ${target.name}. No próximo login, o programa vai pedir a troca.`,
  };
}

// ---- Esqueci minha senha (administrador trancado fora) ----------------------
// Prova de posse = chave de licença da loja (ver
// verifyLicenseForPasswordRecovery em src/lib/license.ts). Sem email e sem
// Supabase Auth: os usuários são locais. Tentativas com espera crescente
// para a tela não virar força bruta; nada revela quais e-mails existem —
// a lista de admins só aparece depois da chave validada.
const recoveryAttempts: { failures: number; blockedUntil: number } = {
  failures: 0,
  blockedUntil: 0,
};

function recoveryWaitError(): string | null {
  const waitMs = recoveryAttempts.blockedUntil - Date.now();
  if (waitMs <= 0) return null;
  const seconds = Math.ceil(waitMs / 1000);
  return `Muitas tentativas. Aguarde ${seconds} ${seconds === 1 ? "segundo" : "segundos"} e tente novamente.`;
}

function registerRecoveryFailure() {
  recoveryAttempts.failures += 1;
  // 3 primeiras livres; depois espera dobrando: 30s, 60s, 120s... até 10 min.
  if (recoveryAttempts.failures > 3) {
    const waitMs = Math.min(
      30_000 * 2 ** (recoveryAttempts.failures - 4),
      10 * 60_000
    );
    recoveryAttempts.blockedUntil = Date.now() + waitMs;
  }
}

function recoverySecret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET não configurado.");
  return new TextEncoder().encode(s);
}

export async function verifyRecoveryKeyAction(
  _prev: PasswordActionState,
  formData: FormData
): Promise<PasswordActionState> {
  const waitError = recoveryWaitError();
  if (waitError) return { error: waitError };
  const key = String(formData.get("key") || "").trim();
  if (!key) return { error: "Cole a chave de licença da loja." };
  const result = await verifyLicenseForPasswordRecovery(key);
  if (!result.ok) {
    registerRecoveryFailure();
    return { error: result.error };
  }
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true },
  });
  if (admins.length === 0) {
    return {
      error:
        "Não há administrador ativo neste computador. Fale com o suporte.",
    };
  }
  const recoveryToken = await new SignJWT({ purpose: "password-recovery" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(recoverySecret());
  return { ok: true, admins, recoveryToken };
}

export async function recoverPasswordAction(
  _prev: PasswordActionState,
  formData: FormData
): Promise<PasswordActionState> {
  const waitError = recoveryWaitError();
  if (waitError) return { error: waitError };
  const token = String(formData.get("recoveryToken") || "");
  const adminId = String(formData.get("adminId") || "");
  const newPassword = String(formData.get("newPassword") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");
  try {
    const { payload } = await jwtVerify(token, recoverySecret());
    if (payload.purpose !== "password-recovery") throw new Error("purpose");
  } catch {
    registerRecoveryFailure();
    return {
      error:
        "A validação da chave expirou. Cole a chave de licença novamente para continuar.",
    };
  }
  const passwordError = validateNewPassword(newPassword, confirmPassword);
  if (passwordError) return { error: passwordError };
  const admin = await prisma.user.findFirst({
    where: { id: adminId, role: "ADMIN", active: true },
  });
  if (!admin) return { error: "Administrador não encontrado." };
  await prisma.user.update({
    where: { id: admin.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      sessionVersion: { increment: 1 },
    },
  });
  recoveryAttempts.failures = 0;
  recoveryAttempts.blockedUntil = 0;
  // Registro local da recuperação (sem chave, sem senha) para auditoria.
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.appendFileSync(
      path.join(dataDir(), "password-recovery.log"),
      `${new Date().toISOString()} senha do administrador ${admin.email} redefinida com a chave de licença\n`
    );
  } catch {
    // Log é auditoria, nunca pode travar a recuperação.
  }
  return {
    ok: true,
    message: `Senha de ${admin.name} redefinida. Volte ao login e entre com a nova senha.`,
  };
}
