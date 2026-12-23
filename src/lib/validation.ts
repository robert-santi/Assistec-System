import { z } from "zod";

// Validação no servidor (zod) das actions de dinheiro/estoque/OS/
// orçamento. O formulário já limita na tela, mas server action é
// endpoint: funcionário (ou processo local) pode mandar valor adulterado
// direto. Regras aqui são só as que nunca fazem sentido no negócio
// (negativo onde não cabe, enum fora da lista, item sem formato) —
// fluxo legítimo não muda.

/** Valida e devolve o valor, ou lança Error com mensagem em pt-BR. */
export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message || "Dados inválidos.");
  }
  return result.data;
}

/** Enum fechado a partir das chaves de um registro de constantes. */
export function enumOf<T extends Record<string, unknown>>(
  record: T,
  message: string
) {
  const keys = Object.keys(record) as [keyof T & string, ...(keyof T & string)[]];
  return z.enum(keys, { error: message });
}

/** Valor em dinheiro: finito e nunca negativo. */
export function moneyNonNegative(label: string) {
  return z
    .number({ error: `${label} inválido.` })
    .finite(`${label} inválido.`)
    .nonnegative(`${label} não pode ser negativo.`)
    .max(100_000_000, `${label} muito alto. Confira o valor.`);
}

/** Quantidade de item/movimento: maior que zero. */
export function qtyPositive(label = "Quantidade") {
  return z
    .number({ error: `${label} inválida.` })
    .finite(`${label} inválida.`)
    .positive(`${label} precisa ser maior que zero.`)
    .max(1_000_000, `${label} muito alta. Confira o valor.`);
}

/** Quantidade que pode ser zero (estoque inicial, importação). */
export function qtyNonNegative(label = "Quantidade") {
  return z
    .number({ error: `${label} inválida.` })
    .finite(`${label} inválida.`)
    .nonnegative(`${label} não pode ser negativa.`)
    .max(1_000_000, `${label} muito alta. Confira o valor.`);
}

const itemDescription = z
  .string({ error: "Descrição do item inválida." })
  .trim()
  .min(1, "Descrição do item obrigatória.")
  .max(500, "Descrição do item muito longa.");

// Item de orçamento: campos montados um a um (sem mass assignment —
// chave extra no JSON é descartada pelo zod, não vai para o banco).
export const quoteItemSchema = z.object({
  type: z.enum(["SERVICO", "PECA"], { error: "Tipo de item inválido." }),
  description: itemDescription,
  qty: qtyPositive("Quantidade do item"),
  unitPrice: moneyNonNegative("Preço do item"),
  productId: z.string().max(100).nullish(),
});

export const quoteItemsSchema = z
  .array(quoteItemSchema, { error: "Itens do orçamento inválidos." })
  .max(200, "Orçamento com itens demais (máx. 200).");

export const invoiceItemSchema = z.object({
  description: itemDescription,
  qty: qtyPositive("Quantidade do item"),
  unitPrice: moneyNonNegative("Preço do item"),
});

export const invoiceItemsSchema = z
  .array(invoiceItemSchema, { error: "Itens da nota inválidos." })
  .max(200, "Nota com itens demais (máx. 200).");

export const saleItemSchema = z.object({
  productId: z.string({ error: "Item da venda inválido." }).min(1).max(100),
  qty: qtyPositive("Quantidade do item"),
});

export const saleItemsSchema = z
  .array(saleItemSchema, { error: "Itens da venda inválidos." })
  .min(1, "Carrinho vazio.")
  .max(200, "Venda com itens demais (máx. 200).");

/** JSON de itens vindo de campo oculto do formulário. */
export function parseItemsJson(raw: string, label: string): unknown {
  if (!raw) return [];
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`${label} inválidos. Recarregue a página e tente de novo.`);
  }
}
