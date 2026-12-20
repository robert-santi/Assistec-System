import { Card, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { UserForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { prisma } from "@/lib/prisma";
import { ROLES, type Role } from "@/lib/constants";
import { deleteUser, setUserActive } from "@/lib/actions/misc";
import { ResetUserPasswordForm } from "@/components/password-forms";
import { getSession } from "@/lib/auth";
import Link from "next/link";
import { guardArea } from "@/lib/actions/helpers";

export default async function EquipePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await guardArea("/equipe");
  const { edit } = await searchParams;
  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      phone: true,
      commissionPercent: true,
      active: true,
      _count: { select: { workOrdersAsTech: { where: { status: { notIn: ["ENTREGUE", "CANCELADA"] } } } } },
    },
  });
  const editing = users.find((u) => u.id === edit);
  const session = await getSession();
  const isAdmin = session?.role === "ADMIN";
  return (
    <div>
      <PageHeader
        kicker="Pessoas"
        title="Equipe"
        subtitle="Atendentes, técnicos e financeiro — comissão e OS em carga."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" pad={false}>
          <TableWrap>
            <thead>
              <tr>
                <Th>Nome</Th>
                <Th>Perfil</Th>
                <Th>E-mail</Th>
                <Th>Comissão</Th>
                <Th>OS</Th>
                <Th>Ações</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={!u.active ? "opacity-60" : ""}>
                  <Td className="font-medium">
                    {u.name} {!u.active && <Badge color="zinc">Inativo</Badge>}
                  </Td>
                  <Td>{ROLES[u.role as Role] || u.role}</Td>
                  <Td>{u.email}</Td>
                  <Td>{u.commissionPercent}%</Td>
                  <Td>{u._count.workOrdersAsTech}</Td>
                  <Td>
                    {isAdmin ? (
                    <div className="space-y-2">
                      <Link href={`/equipe?edit=${u.id}`} className="text-xs font-semibold text-brass hover:underline">
                        Editar
                      </Link>
                      {isAdmin && (
                        <ResetUserPasswordForm userId={u.id} userName={u.name} />
                      )}
                      <RecordActions
                        active={u.active}
                        inactivate={setUserActive.bind(null, u.id, false)}
                        activate={setUserActive.bind(null, u.id, true)}
                        destroy={deleteUser.bind(null, u.id)}
                      />
                    </div>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            {editing ? "Editar colaborador" : "Novo colaborador"}
          </p>
          {isAdmin ? (
            <UserForm user={editing} />
          ) : (
            <p className="text-sm text-muted">
              Você pode ver a equipe e as comissões. Criar ou editar
              colaboradores e redefinir senhas é só com o administrador.
            </p>
          )}
          {editing && (
            <p className="mt-3 text-xs">
              <Link href="/equipe" className="text-brass underline">
                Cancelar edição
              </Link>
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
