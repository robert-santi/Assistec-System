import { Card, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { ServiceForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { DEVICE_TYPES } from "@/lib/constants";
import { deleteService, setServiceActive } from "@/lib/actions/misc";
import Link from "next/link";
import { getBranchProfile } from "@/lib/branch-server";


export default async function CatalogoPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { edit } = await searchParams;
  const profile = await getBranchProfile();
  const services = await prisma.service.findMany({ orderBy: { name: "asc" } });
  const editing = services.find((s) => s.id === edit);
  return (
    <div>
      <PageHeader
        kicker="Tabela"
        title={profile.catalogLabel}
        subtitle={`Serviços padrão para preencher ${profile.osLabel.toLowerCase()} e orçamentos em segundos.`}
      />
      <Card className="mb-4">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          {editing ? "Editar serviço" : "Novo serviço"}
        </p>
        <ServiceForm service={editing} branch={profile.id} />
        {editing && (
          <Link href="/catalogo" className="mt-2 inline-block text-xs text-brass underline">
            Cancelar edição
          </Link>
        )}
      </Card>
      <Card pad={false}>
        <TableWrap>
          <thead>
            <tr>
              <Th>Serviço</Th>
              <Th>Categoria</Th>
              {profile.features.deviceCondition && <Th>Aparelho</Th>}
              <Th>Preço</Th>
              <Th>Tempo</Th>
              <Th>Ações</Th>
            </tr>
          </thead>
          <tbody>
            {services.map((s) => (
              <tr key={s.id} className={!s.active ? "opacity-60" : ""}>
                <Td className="font-medium">
                  {s.name} {!s.active && <Badge color="zinc">Inativo</Badge>}
                </Td>
                <Td>{s.category}</Td>
                {profile.features.deviceCondition && <Td>{DEVICE_TYPES[s.deviceType as keyof typeof DEVICE_TYPES] || s.deviceType}</Td>}
                <Td>{money(s.defaultPrice)}</Td>
                <Td>{s.estimatedMinutes} min</Td>
                <Td>
                  <div className="space-y-2">
                    <Link href={`/catalogo?edit=${s.id}`} className="text-xs font-semibold text-brass hover:underline">
                      Editar
                    </Link>
                    <RecordActions
                      active={s.active}
                      inactivate={setServiceActive.bind(null, s.id, false)}
                      activate={setServiceActive.bind(null, s.id, true)}
                      destroy={deleteService.bind(null, s.id)}
                    />
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}
