"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { hashPassword, MIN_PASSWORD_LENGTH, normalizePassword } from "@/lib/auth";
import { ROLES, DEVICE_TYPES } from "@/lib/constants";
import { enumOf, moneyNonNegative, parseOrThrow } from "@/lib/validation";
import { z } from "zod";
import { currentUser, formNum, formOpt, formStr, requireAdmin, requireFinance } from "./helpers";
import { maybeSyncTrackingOnOpen } from "@/lib/tracking-sync";

export async function upsertUser(formData: FormData) {
  const session = await currentUser();
  // Papel conferido no banco, não só na sessão: se o usuário foi rebaixado
  // depois do login, a sessão antiga não pode continuar valendo como ADMIN.
  const me = await prisma.user.findUnique({ where: { id: session.id } });
  if (!me || !me.active) throw new Error("Usuário sem acesso.");
  const isAdmin = me.role === "ADMIN";
  const id = formStr(formData, "id");
  const passwordInput = formStr(formData, "password");
  // Criar colaborador e editar outro usuário (inclusive trocar a senha dele)
  // é só para ADMIN. Usuário comum só edita o próprio cadastro, sem mudar
  // papel, comissão, ativo nem senha — a própria senha troca no cartão
  // "Minha senha", com a senha atual.
  if (!isAdmin && id !== me.id) {
    throw new Error("Só o administrador pode criar ou editar outros colaboradores.");
  }
  if (!isAdmin && passwordInput) {
    throw new Error("Para trocar sua senha, use o cartão \"Minha senha\" nas Configurações.");
  }
  const password = passwordInput;
  const data: {
    name: string;
    email: string;
    role: string;
    phone: string | null;
    commissionPercent: number;
    active: boolean;
    passwordHash?: string;
    sessionVersion?: { increment: number };
  } = {
    name: formStr(formData, "name"),
    email: formStr(formData, "email").toLowerCase(),
    role: parseOrThrow(
      enumOf(ROLES, "Perfil inválido."),
      formStr(formData, "role") || "ATENDENTE"
    ),
    phone: formOpt(formData, "phone"),
    commissionPercent: parseOrThrow(
      z
        .number({ error: "Comissão inválida." })
        .finite("Comissão inválida.")
        .nonnegative("Comissão não pode ser negativa.")
        .max(100, "Comissão não pode passar de 100%."),
      formNum(formData, "commissionPercent")
    ),
    active: formStr(formData, "active") !== "false",
  };
  // Senha nova (criação ou troca pela Equipe): mínimo 4, pode ser PIN.
  // Senha existente mais curta não é afetada — só vale ao definir outra.
  if (password && normalizePassword(password).length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres. Pode ser só números, como um PIN.`
    );
  }
  if (!data.name || !data.email) throw new Error("Nome e e-mail obrigatórios.");
  if (!isAdmin) {
    // Edição do próprio cadastro: papel, comissão e ativo ficam como estão,
    // mesmo que o formulário adulterado mande outros valores.
    data.role = me.role;
    data.commissionPercent = me.commissionPercent;
    data.active = me.active;
  }
  if (id && isAdmin) {
    // Não deixar a loja sem administrador ativo por edição de papel/ativo.
    const target = await prisma.user.findUnique({
      where: { id },
      select: { role: true, active: true },
    });
    if (target?.role === "ADMIN" && (data.role !== "ADMIN" || !data.active)) {
      const admins = await prisma.user.count({
        where: { role: "ADMIN", active: true, NOT: { id } },
      });
      if (admins < 1) throw new Error("Não dá para rebaixar ou inativar o último administrador.");
    }
    // Mudou papel, ativo ou senha: sessões antigas desse usuário caem.
    if (
      target &&
      (target.role !== data.role || target.active !== data.active || password)
    ) {
      data.sessionVersion = { increment: 1 };
    }
  }
  if (password) data.passwordHash = await hashPassword(password);
  if (id) {
    if (!password) delete data.passwordHash;
    await prisma.user.update({ where: { id }, data });
  } else {
    if (!password) throw new Error("Senha obrigatória para novo usuário.");
    const { sessionVersion: _ignored, ...createData } = data;
    await prisma.user.create({ data: { ...createData, passwordHash: data.passwordHash! } });
  }
  revalidatePath("/equipe");
  if (!id) redirect("/equipe");
}


export async function setUserActive(id: string, active: boolean, _form?: FormData) {
  const me = await requireAdmin();
  if (id === me.id && !active) throw new Error("Você não pode inativar a si mesmo.");
  if (!active) {
    const admins = await prisma.user.count({ where: { role: "ADMIN", active: true, NOT: { id } } });
    const target = await prisma.user.findUnique({ where: { id } });
    if (target?.role === "ADMIN" && admins < 1) throw new Error("Não dá para inativar o último administrador.");
  }
  await prisma.user.update({
    where: { id },
    data: { active, sessionVersion: { increment: 1 } },
  });
  revalidatePath("/equipe");
}

export async function deleteUser(id: string, _form?: FormData) {
  const me = await requireAdmin();
  if (id === me.id) throw new Error("Você não pode excluir a si mesmo.");
  const target = await prisma.user.findUnique({ where: { id } });
  if (target?.role === "ADMIN") {
    const admins = await prisma.user.count({ where: { role: "ADMIN", active: true, NOT: { id } } });
    if (admins < 1) throw new Error("Não dá para excluir o último administrador.");
  }
  await prisma.user.update({
    where: { id },
    data: { active: false, sessionVersion: { increment: 1 } },
  });
  revalidatePath("/equipe");
}

export async function upsertSupplier(formData: FormData) {
  await requireFinance();
  const id = formStr(formData, "id");
  const data = {
    name: formStr(formData, "name"),
    document: formOpt(formData, "document"),
    contact: formOpt(formData, "contact"),
    phone: formOpt(formData, "phone"),
    email: formOpt(formData, "email"),
    notes: formOpt(formData, "notes"),
  };
  if (!data.name) throw new Error("Nome obrigatório.");
  if (id) await prisma.supplier.update({ where: { id }, data });
  else await prisma.supplier.create({ data });
  revalidatePath("/fornecedores");
  if (!id) redirect("/fornecedores");
}

export async function setSupplierActive(id: string, active: boolean, _form?: FormData) {
  await requireFinance();
  await prisma.supplier.update({ where: { id }, data: { active } });
  revalidatePath("/fornecedores");
}

export async function deleteSupplier(id: string, _form?: FormData) {
  await requireFinance();
  const n = await prisma.product.count({ where: { supplierId: id } });
  if (n > 0) {
    await prisma.supplier.update({ where: { id }, data: { active: false } });
  } else {
    await prisma.supplier.delete({ where: { id } });
  }
  revalidatePath("/fornecedores");
}

export async function upsertService(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  const deviceTypeRaw = formStr(formData, "deviceType") || "TODOS";
  const data = {
    name: formStr(formData, "name"),
    category: formStr(formData, "category") || "GERAL",
    deviceType:
      deviceTypeRaw === "TODOS"
        ? "TODOS"
        : parseOrThrow(enumOf(DEVICE_TYPES, "Tipo de aparelho inválido."), deviceTypeRaw),
    defaultPrice: parseOrThrow(
      moneyNonNegative("Preço do serviço"),
      formNum(formData, "defaultPrice")
    ),
    estimatedMinutes: parseOrThrow(
      z
        .number({ error: "Tempo estimado inválido." })
        .finite("Tempo estimado inválido.")
        .nonnegative("Tempo estimado não pode ser negativo.")
        .max(100_000, "Tempo estimado muito alto."),
      formNum(formData, "estimatedMinutes") || 60
    ),
    active: formStr(formData, "active") !== "false",
  };
  if (!data.name) throw new Error("Nome obrigatório.");
  if (id) await prisma.service.update({ where: { id }, data });
  else await prisma.service.create({ data });
  revalidatePath("/catalogo");
}

export async function setServiceActive(id: string, active: boolean, _form?: FormData) {
  await currentUser();
  await prisma.service.update({ where: { id }, data: { active } });
  revalidatePath("/catalogo");
}

export async function deleteService(id: string, _form?: FormData) {
  await currentUser();
  await prisma.service.delete({ where: { id } });
  revalidatePath("/catalogo");
}

export async function saveSettings(formData: FormData) {
  await requireFinance();
  await prisma.settings.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: {
      companyName: formStr(formData, "companyName"),
      tradeName: formStr(formData, "tradeName"),
      document: formStr(formData, "document"),
      ie: formStr(formData, "ie"),
      im: formStr(formData, "im"),
      phone: formStr(formData, "phone"),
      email: formStr(formData, "email"),
      website: formStr(formData, "website"),
      zip: formStr(formData, "zip"),
      street: formStr(formData, "street"),
      number: formStr(formData, "number"),
      complement: formStr(formData, "complement"),
      neighborhood: formStr(formData, "neighborhood"),
      city: formStr(formData, "city"),
      state: formStr(formData, "state"),
      pixKey: formStr(formData, "pixKey"),
      googleReviewUrl: formStr(formData, "googleReviewUrl"),
      warrantyDefaultDays: parseOrThrow(
        z
          .number({ error: "Garantia padrão inválida." })
          .finite("Garantia padrão inválida.")
          .nonnegative("Garantia padrão não pode ser negativa.")
          .max(3650, "Garantia padrão muito alta."),
        formNum(formData, "warrantyDefaultDays") || 90
      ),
      osTerms: formStr(formData, "osTerms"),
    },
  });
  // Nome/telefone da loja aparecem no Acompanhar OS: re-espelha o lote.
  maybeSyncTrackingOnOpen(true);
  revalidatePath("/configuracoes");
}

/** Troca de ramo: só administrador, sem apagar dado nenhum. */
export async function changeBranch(formData: FormData) {
  await requireAdmin();
  const { branchProfile } = await import("@/lib/branch");
  const profile = branchProfile(formStr(formData, "branch"));
  await prisma.settings.upsert({
    where: { id: "main" },
    create: { id: "main", branch: profile.id },
    update: { branch: profile.id },
  });
  for (const item of profile.catalog) {
    const exists = await prisma.service.findFirst({ where: { name: item.name } });
    if (!exists) await prisma.service.create({ data: { name: item.name, category: item.category, defaultPrice: 0 } });
  }
  revalidatePath("/", "layout");
  redirect("/configuracoes?secao=loja");
}
