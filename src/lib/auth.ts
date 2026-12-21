import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import type { Role } from "./constants";

const COOKIE = "ast_session";

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET não configurado.");
  return new TextEncoder().encode(s);
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

// Mesma normalização do login: senha criada/trocada precisa casar com a
// digitada depois (espaço acidental, caracteres compostos).
export function normalizePassword(password: string) {
  return password.normalize("NFKC").trim();
}

export async function hashPassword(password: string) {
  return bcrypt.hash(normalizePassword(password), 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function createSession(user: SessionUser) {
  const token = await new SignJWT(user)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());

  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

// Sem cache() do React: em route handlers (ex.: /api/pdf/*) o cache
// roda fora do escopo da requisição e cookies() lança
// "cookies was called outside a request scope" — imprimir quebrava.
export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return {
      id: String(payload.id),
      name: String(payload.name),
      email: String(payload.email),
      role: payload.role as Role,
    };
  } catch {
    return null;
  }
}

export async function requireSession() {
  const session = await getSession();
  if (!session) throw new Error("UNAUTHENTICATED");
  return session;
}

// Limite de tentativas do login e da troca de usuário (mesma regra nos
// dois): 5 erros livres por usuário; depois espera dobrando (30s, 60s,
// 120s... até 10 min). Em memória — reiniciar o programa zera, mas a
// espera já quebra a força bruta no balcão.
const loginAttempts = new Map<
  string,
  { failures: number; blockedUntil: number }
>();

function loginWaitError(key: string): string | null {
  const entry = loginAttempts.get(key);
  if (!entry) return null;
  const waitMs = entry.blockedUntil - Date.now();
  if (waitMs <= 0) return null;
  const seconds = Math.ceil(waitMs / 1000);
  return `Muitas tentativas. Aguarde ${seconds} ${seconds === 1 ? "segundo" : "segundos"} e tente novamente.`;
}

function registerLoginFailure(key: string) {
  const entry = loginAttempts.get(key) ?? { failures: 0, blockedUntil: 0 };
  entry.failures += 1;
  if (entry.failures > 5) {
    entry.blockedUntil =
      Date.now() +
      Math.min(30_000 * 2 ** (entry.failures - 6), 10 * 60_000);
  }
  loginAttempts.set(key, entry);
}

// Confere a senha de um usuário específico (buscado no banco pelo id ou
// e-mail — nunca confia em nome/papel vindos do cliente). Não cria sessão:
// quem chama decide (login ou troca de usuário no cabeçalho).
export async function verifyUserCredentials(
  where: { id: string } | { email: string },
  password: string
) {
  const wait = new Promise((r) => setTimeout(r, 400));
  const normalizedPassword = normalizePassword(password);
  const attemptKey = "id" in where ? `id:${where.id}` : `email:${where.email}`;
  const waitError = loginWaitError(attemptKey);
  if (waitError) {
    await wait;
    return { error: waitError };
  }
  if (!normalizedPassword) {
    await wait;
    return { error: "Digite a senha." };
  }
  const user = await prisma.user.findUnique({ where });
  if (!user || !user.active) {
    registerLoginFailure(attemptKey);
    await wait;
    return { error: "Credenciais inválidas." };
  }
  const ok = await verifyPassword(normalizedPassword, user.passwordHash);
  if (!ok) {
    registerLoginFailure(attemptKey);
    // A falha também conta na outra chave do mesmo usuário, para não
    // dobrar as tentativas alternando nome/e-mail.
    registerLoginFailure(
      "id" in where ? `email:${user.email}` : `id:${user.id}`
    );
    await wait;
    return { error: "Credenciais inválidas." };
  }
  loginAttempts.delete(attemptKey);
  loginAttempts.delete(`id:${user.id}`);
  loginAttempts.delete(`email:${user.email}`);
  return { user };
}

async function startSessionFor(
  where: { id: string } | { email: string },
  password: string
) {
  const res = await verifyUserCredentials(where, password);
  if ("error" in res) return res;
  const { user } = res;
  await createSession({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role as Role,
  });
  return { ok: true, mustChangePassword: user.mustChangePassword };
}

export async function login(email: string, password: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) {
    await new Promise((r) => setTimeout(r, 400));
    return { error: "Digite o e-mail e a senha. Se o celular preencheu sozinho, apague e digite de novo." };
  }
  return startSessionFor({ email: normalizedEmail }, password);
}

// Login/troca pelo usuário selecionado na lista (nome na tela). O id vem
// do cliente, mas usuário, papel e senha são conferidos no banco.
export async function loginByUserId(userId: string, password: string) {
  if (!userId) {
    await new Promise((r) => setTimeout(r, 400));
    return { error: "Selecione o usuário e digite a senha." };
  }
  return startSessionFor({ id: userId }, password);
}

// Sessão a partir do header Cookie da requisição — para route handlers
// (/api/pdf/*), onde cookies() do next/headers quebra fora do escopo
// com o runtime do Turbopack ("cookies was called outside a request scope").
export async function getSessionFromRequest(req: Request): Promise<SessionUser | null> {
  const header = req.headers.get("cookie") || "";
  const match = header.match(/(?:^|;\s*)ast_session=([^;]+)/);
  if (!match) return null;
  try {
    const { payload } = await jwtVerify(decodeURIComponent(match[1]), secret());
    return {
      id: String(payload.id),
      name: String(payload.name),
      email: String(payload.email),
      role: payload.role as Role,
    };
  } catch {
    return null;
  }
}
