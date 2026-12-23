"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser, formStr, formOpt } from "./helpers";
import { DEVICE_TYPES } from "@/lib/constants";
import { enumOf, parseOrThrow } from "@/lib/validation";

export async function upsertDevice(formData: FormData) {
  await currentUser();
  const id = formStr(formData, "id");
  const data = {
    customerId: formStr(formData, "customerId"),
    type: parseOrThrow(
      enumOf(DEVICE_TYPES, "Tipo de equipamento inválido."),
      formStr(formData, "type") || "CELULAR"
    ),
    brand: formStr(formData, "brand"),
    model: formStr(formData, "model"),
    color: formOpt(formData, "color"),
    imei: formOpt(formData, "imei"),
    imei2: formOpt(formData, "imei2"),
    serialNumber: formOpt(formData, "serialNumber"),
    storage: formOpt(formData, "storage"),
    ram: formOpt(formData, "ram"),
    osVersion: formOpt(formData, "osVersion"),
    unlockCode: formOpt(formData, "unlockCode"),
    accessories: formOpt(formData, "accessories"),
    notes: formOpt(formData, "notes"),
  };
  if (!data.customerId || !data.brand || !data.model) {
    throw new Error("Cliente, marca e modelo são obrigatórios.");
  }
  const row = id
    ? await prisma.device.update({ where: { id }, data })
    : await prisma.device.create({ data });
  revalidatePath("/equipamentos");
  revalidatePath(`/clientes/${data.customerId}`);
  if (!id) redirect(`/clientes/${row.customerId}`);
}

export async function setDeviceActive(id: string, active: boolean, _form?: FormData) {
  await currentUser();
  const d = await prisma.device.update({ where: { id }, data: { active } });
  revalidatePath("/equipamentos");
  revalidatePath(`/clientes/${d.customerId}`);
}

export async function deleteDevice(id: string, _form?: FormData) {
  await currentUser();
  const used = await prisma.workOrder.count({ where: { deviceId: id } });
  const d = await prisma.device.findUnique({ where: { id } });
  if (!d) return;
  if (used > 0) {
    await prisma.device.update({ where: { id }, data: { active: false } });
  } else {
    await prisma.device.delete({ where: { id } });
  }
  revalidatePath("/equipamentos");
  revalidatePath(`/clientes/${d.customerId}`);
}
