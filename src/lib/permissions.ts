import type { Role } from "./constants";

// Matriz de permissões por papel (desenho do Robert, 20/12/2026):
// - ADMIN: tudo.
// - FINANCEIRO: acesso total às telas, igual ao ADMIN (inclusive Equipe e
//   Configurações completas). A diferença prática fica nas travas
//   específicas já existentes: criar/editar usuário e redefinir senha
//   continuam ADMIN-only.
// - ATENDENTE/TECNICO: operacional (Início, Caixa, OS, Follow-up, Clientes,
//   Equipamentos, Estoque, Orçamentos, Catálogo) + Configurações enxutas
//   (Atualizações, Tema, Minha senha).
// Configuração de email/backup/licença/horário/dados da loja é da loja,
// definida pelo admin e vale para todos.
export const OPERATIONAL_ROLES: Role[] = ["ADMIN", "FINANCEIRO", "ATENDENTE", "TECNICO"];
export const FINANCE_ROLES: Role[] = ["ADMIN", "FINANCEIRO"];
export const ADMIN_ROLES: Role[] = ["ADMIN"];

const AREA_ROLES: Record<string, Role[]> = {
  "/notas": FINANCE_ROLES,
  "/notas-fiscais": FINANCE_ROLES,
  "/area-fiscal": FINANCE_ROLES,
  "/financeiro": FINANCE_ROLES,
  "/fornecedores": FINANCE_ROLES,
  "/painel": FINANCE_ROLES,
  "/relatorios": FINANCE_ROLES,
  "/equipe": FINANCE_ROLES,
};

export function rolesForArea(href: string): Role[] {
  for (const [prefix, roles] of Object.entries(AREA_ROLES)) {
    if (href === prefix || href.startsWith(`${prefix}/`)) return roles;
  }
  return OPERATIONAL_ROLES;
}

export function canAccessArea(role: string, href: string): boolean {
  return rolesForArea(href).includes(role as Role);
}

export function isAdmin(role: string): boolean {
  return role === "ADMIN";
}

export function canSeeFinance(role: string): boolean {
  return FINANCE_ROLES.includes(role as Role);
}
