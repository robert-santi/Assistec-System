"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formStr, formOpt } from "./helpers";
import { parseOrThrow } from "@/lib/validation";
import { z } from "zod";

export async function upsertCustomer(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  const data = {
    type: parseOrThrow(
      z.enum(["PF", "PJ"], { error: "Tipo de cliente inválido." }),
      formStr(formData, "type") || "PF"
    ),
    name: formStr(formData, "name"),
    tradeName: formOpt(formData, "tradeName"),
    document: formStr(formData, "document"),
    ie: formOpt(formData, "ie"),
    email: formOpt(formData, "email"),
    phone: formOpt(formData, "phone"),
    whatsapp: formOpt(formData, "whatsapp"),
    zip: formOpt(formData, "zip"),
    street: formOpt(formData, "street"),
    number: formOpt(formData, "number"),
    complement: formOpt(formData, "complement"),
    neighborhood: formOpt(formData, "neighborhood"),
    city: formOpt(formData, "city"),
    state: formOpt(formData, "state"),
    notes: formOpt(formData, "notes"),
    tags: formOpt(formData, "tags"),
  };
  if (!data.name || !data.document) {
    throw new Error("Nome e CPF/CNPJ são obrigatórios.");
  }
  const row = id
    ? await prisma.customer.update({ where: { id }, data })
    : await prisma.customer.create({ data });
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${row.id}`);
  if (!id) redirect(`/clientes/${row.id}`);
}

export async function setCustomerActive(id: string, active: boolean, _form?: FormData) {
  await currentUser();
  await prisma.customer.update({ where: { id }, data: { active } });
  revalidatePath("/clientes");
  revalidatePath(`/clientes/${id}`);
}

export async function deleteCustomer(id: string, _form?: FormData) {
  await currentUser();
  const os = await prisma.workOrder.count({ where: { customerId: id } });
  if (os > 0) {
    await prisma.customer.update({ where: { id }, data: { active: false } });
    revalidatePath("/clientes");
    revalidatePath(`/clientes/${id}`);
    return;
  }
  await prisma.customer.delete({ where: { id } });
  revalidatePath("/clientes");
  redirect("/clientes");
}
