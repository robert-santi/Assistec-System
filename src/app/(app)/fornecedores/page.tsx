import { Card, PageHeader, TableWrap, Td, Th, Badge } from "@/components/ui";
import { SupplierForm } from "@/components/forms/simple-forms";
import { RecordActions } from "@/components/record-actions";
import { prisma } from "@/lib/prisma";
import { documentBr, phone } from "@/lib/format";
import { deleteSupplier, setSupplierActive } from "@/lib/actions/misc";
import Link from "next/link";
import { guardArea } from "@/lib/actions/helpers";

export default async function FornecedoresPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await guardArea("/fornecedores");
  const { edit } = await searchParams;
  const suppliers = await prisma.supplier.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { products: true } } },
  });
  const editing = suppliers.find((s) => s.id === edit);
  return (
    <div>
      <PageHeader kicker="Compras" title="Fornecedores" subtitle="Peças, telas, baterias e atacadistas." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" pad={false}>
          <TableWrap>
            <thead>
              <tr>
                <Th>Fornecedor</Th>
                <Th>CNPJ</Th>
                <Th>Contato</Th>
                <Th>Itens</Th>
                <Th>Ações</Th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className={!s.active ? "opacity-60" : ""}>
                  <Td className="font-medium">
                    {s.name} {!s.active && <Badge color="zinc">Inativo</Badge>}
                  </Td>
                  <Td>{documentBr(s.document)}</Td>
                  <Td>
                    {s.contact || "—"}
                    <p className="text-xs text-muted">{phone(s.phone)}</p>
                  </Td>
                  <Td>{s._count.products}</Td>
                  <Td>
                    <div className="space-y-2">
                      <Link href={`/fornecedores?edit=${s.id}`} className="text-xs font-semibold text-brass hover:underline">
                        Editar
                      </Link>
                      <RecordActions
                        active={s.active}
                        inactivate={setSupplierActive.bind(null, s.id, false)}
                        activate={setSupplierActive.bind(null, s.id, true)}
                        destroy={deleteSupplier.bind(null, s.id)}
                      />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
        <Card>
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            {editing ? "Editar fornecedor" : "Novo fornecedor"}
          </p>
          <SupplierForm supplier={editing} />
          {editing && (
            <Link href="/fornecedores" className="mt-2 inline-block text-xs text-brass underline">
              Cancelar edição
            </Link>
          )}
        </Card>
      </div>
    </div>
  );
}
