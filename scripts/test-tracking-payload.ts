// Teste do Acompanhar OS v2 com dados FICTÍCIOS (Parte 2, 27/12/2026).
// Roda com: npx tsx scripts/test-tracking-payload.ts
// Cobre: whitelist do payload (sem senha/preço/foto/CPF), IMEI
// mascarado, primeiro nome, mapeamento das 8 etapas, expiração de
// 90 dias e a Edge Function `tracking` com fetch simulado (get pelo
// token, recusa de consulta por código sequencial, expirado apaga e
// responde 410, re-sanitização na saída). Não chama rede de verdade
// nem grava nada.
import {
  buildTrackingPayload,
  maskImei,
  firstName,
  trackingExpiresAt,
  isTrackingExpired,
  TRACKING_STATUS_STAGE,
  TRACKING_STATUS_TITLE,
  TRACKING_STAGES,
} from "../src/lib/tracking-payload";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FALHA"} ${name}${detail && !ok ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

const shop = {
  name: "TechCell",
  phone: "(51) 99999-0000",
  logo: "data:image/png;base64,iVBORw0KGgo=",
  address: "Av. Exemplo, 903 — Cachoeirinha/RS",
  hours: JSON.stringify([
    [1, "09:00", "18:00", "", ""],
    [0, "09:00", "18:30", "", ""],
    [0, "09:00", "18:30", "", ""],
    [0, "09:00", "18:30", "", ""],
    [0, "09:00", "18:30", "", ""],
    [0, "09:00", "18:30", "", ""],
    [0, "09:00", "14:30", "", ""],
  ]),
};

// Entrada com campos proibidos de propósito: nada disso pode vazar.
const osFicticia = {
  number: "OS-042",
  status: "EM_REPARO",
  reportedIssue: "Tela trincada e toque falhando depois de uma queda.",
  accessoriesIn: "capinha",
  estimatedReadyAt: new Date("2026-12-28T21:00:00Z"),
  deliveredAt: null,
  updatedAt: new Date("2026-12-27T18:00:00Z"),
  customer: { name: "Marina Souza Silva", document: "123.456.789-00", phone: "51988887777" },
  device: {
    type: "CELULAR",
    brand: "Samsung",
    model: "Galaxy A54",
    color: "Grafite",
    imei: "3567891045674821",
    accessories: null,
    unlockCode: "1357",
  },
  total: 899.9,
  photos: ["data:image/jpeg;base64,SEGREDO"],
  internalNotes: "custo da peça 210",
} as never;

const payload = buildTrackingPayload("tokenficticio123456", osFicticia, shop);
const json = JSON.stringify(payload);
check("payload tem primeiro nome", payload.customerFirstName === "Marina");
check("payload tem defeito informado", payload.reportedIssue.includes("Tela trincada"));
check("payload tem tipo/cor", payload.deviceType === "Celular" && payload.deviceColor === "Grafite");
check("IMEI mascarado só 4 dígitos", payload.imeiMasked === "••• ••• 4821");
check("IMEI inteiro fora", !json.includes("3567891045674821"));
check("senha do aparelho fora", !json.includes("1357") && !json.includes("unlockCode"));
check("preço fora", !json.includes("899") && !("total" in payload));
check("foto fora", !json.includes("SEGREDO") && !json.includes("photos"));
check("CPF fora", !json.includes("123.456") && !json.includes("document"));
check("telefone do cliente fora", !json.includes("51988887777"));
check("sobrenome fora", !json.includes("Souza"));
check("nota interna fora", !json.includes("custo da peça"));
check("loja completa", payload.shopName === "TechCell" && payload.shopLogo.startsWith("data:image/") && payload.shopHours.length > 0);
check(
  "logo gigante não sobe",
  buildTrackingPayload("t", osFicticia, { ...shop, logo: "data:image/png;base64," + "A".repeat(60_000) }).shopLogo === ""
);
check("firstName corta sobrenome", firstName("João Pedro Santos") === "João");
check("maskImei sem IMEI", maskImei(null) === "" && maskImei("123") === "");

// 8 etapas a partir de cada status real.
check("8 etapas", TRACKING_STAGES.length === 8);
const esperado: Record<string, number> = {
  ABERTA: 0, TRIAGEM: 1, DIAGNOSTICO: 2, AGUARDANDO_APROVACAO: 3,
  AGUARDANDO_PECA: 4, EM_REPARO: 5, CONTROLE_QUALIDADE: 6, PRONTA: 7,
  ENTREGUE: 7, GARANTIA: -1, CANCELADA: -1,
};
for (const [status, etapa] of Object.entries(esperado)) {
  check(`etapa ${status} = ${etapa}`, TRACKING_STATUS_STAGE[status] === etapa);
  check(`título ${status}`, Boolean(TRACKING_STATUS_TITLE[status]));
}

// Expiração: 90 dias após entrega/cancelamento; aberta não expira.
const entrega = new Date("2026-12-27T12:00:00Z");
const exp = trackingExpiresAt({ status: "ENTREGUE", deliveredAt: entrega, updatedAt: entrega });
check("expira 90 dias após entrega", exp === "2027-03-27T12:00:00.000Z", String(exp));
check("não expirado antes", !isTrackingExpired(exp, new Date("2027-03-26T12:00:00Z")));
check("expirado depois", isTrackingExpired(exp, new Date("2027-03-28T12:00:00Z")));
check("OS aberta não expira", trackingExpiresAt({ status: "EM_REPARO", deliveredAt: null, updatedAt: entrega }) === null);
check("garantia não expira", trackingExpiresAt({ status: "GARANTIA", deliveredAt: entrega, updatedAt: entrega }) === null);
check(
  "cancelada expira da última alteração",
  trackingExpiresAt({ status: "CANCELADA", deliveredAt: null, updatedAt: entrega }) === exp
);

// ---- Edge Function com fetch simulado -----------------------------------
type Handler = (req: Request) => Promise<Response>;
let handler: Handler | null = null;
const env: Record<string, string> = {
  SUPABASE_URL: "https://exemplo.supabase.co",
  SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "pub-teste" }),
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: "sb_secret_teste" }),
};
(globalThis as Record<string, unknown>).Deno = {
  env: { get: (k: string) => env[k] },
  serve: (h: Handler) => { handler = h; },
};

const chamadas: string[] = [];
let linhas: Array<Record<string, unknown>> = [];
(globalThis as Record<string, unknown>).fetch = async (url: string, init?: RequestInit) => {
  const u = String(url);
  chamadas.push(`${init?.method || "GET"} ${u}`);
  if (u.includes("/rpc/edge_rate_check")) return Response.json(true);
  if ((init?.method || "GET") === "DELETE") return new Response(null, { status: 204 });
  if (u.includes("token=eq.")) {
    const token = decodeURIComponent(u.split("token=eq.")[1].split("&")[0]);
    return Response.json(linhas.filter((l) => l.token === token));
  }
  if (u.includes("license_id=eq.")) {
    const lic = decodeURIComponent(u.split("license_id=eq.")[1].split("&")[0]);
    const code = decodeURIComponent(u.split("payload->>code=eq.")[1].split("&")[0]);
    return Response.json(
      linhas.filter(
        (l) => l.license_id === lic && (l.payload as Record<string, unknown>).code === code
      )
    );
  }
  return Response.json([]);
};

async function chamar(body: Record<string, unknown>) {
  const res = await handler!(
    new Request("https://exemplo/functions/v1/tracking", {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: "pub-teste" },
      body: JSON.stringify(body),
    })
  );
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}

async function testarEdge() {
  // Specifier montado: a Edge Function é Deno (fora do tsconfig do app);
  // importar literal puxaria o arquivo para o tsc do programa.
  const spec = ["..", "supabase", "functions", "tracking", "index.ts"].join("/");
  await import(spec);
  check("edge registrou handler", handler !== null);

  // Linha gravada com lixo proibido: a saída tem que sair limpa.
  linhas = [
    {
      token: "tokenficticio123456",
      license_id: "loja-a",
      payload: {
        ...payload,
        total: 899.9,
        unlockCode: "1357",
        document: "123.456.789-00",
        customerFirstName: "Marina Souza Silva",
        imeiMasked: "3567891045674821",
      },
    },
    {
      token: "outratokenficticio99",
      license_id: "loja-a",
      payload: { ...payload, code: "OS-043", status: "PRONTA" },
    },
    {
      token: "tokendeoutraloja0000",
      license_id: "loja-b",
      payload: { ...payload, code: "OS-044", status: "PRONTA" },
    },
  ];
  const get = await chamar({ action: "get", token: "tokenficticio123456" });
  const order = get.data.order as Record<string, unknown>;
  const out = JSON.stringify(order);
  check("edge get ok", get.status === 200 && order.code === "OS-042");
  check("edge saída sem preço/senha/CPF", !out.includes("899") && !out.includes("1357") && !out.includes("123.456"));
  check("edge corta sobrenome", order.customerFirstName === "Marina");
  check("edge mascara IMEI inteiro", order.imeiMasked === "••• ••• 4821");
  check("edge etapa EM_REPARO", order.stage === 5);

  // Consulta por código sequencial NÃO existe mais: com o token válido
  // da OS-042, pedir a OS-043 (mesma loja) ou a OS-044 (outra) não pode
  // devolver OS nenhuma — o link é a credencial daquela OS específica.
  chamadas.length = 0;
  const byCode = await chamar({ action: "getByCode", token: "tokenficticio123456", code: "os-043" });
  check("código de outra OS da mesma loja recusado", byCode.status !== 200 && !byCode.data.order);
  const outraLoja = await chamar({ action: "getByCode", token: "tokenficticio123456", code: "OS-044" });
  check("código de OS de outra loja recusado", outraLoja.status !== 200 && !outraLoja.data.order);
  const semToken = await chamar({ action: "getByCode", token: "naoexiste1234567890", code: "OS-043" });
  check("código sem token válido recusado", semToken.status !== 200 && !semToken.data.order);
  check(
    "edge nunca consulta por código/loja",
    !chamadas.some((c) => c.includes("license_id=eq.") || c.includes("payload->>code"))
  );
  // E o get pelo token da própria OS continua funcionando.
  const getDeNovo = await chamar({ action: "get", token: "tokenficticio123456" });
  check("get da própria OS continua ok", getDeNovo.status === 200);

  // Expirado: 410 + DELETE da linha.
  linhas = [
    {
      token: "tokenexpirado1234567",
      license_id: "loja-a",
      payload: { ...payload, status: "ENTREGUE", expiresAt: "2026-01-01T00:00:00.000Z" },
    },
  ];
  chamadas.length = 0;
  const expirado = await chamar({ action: "get", token: "tokenexpirado1234567" });
  check("expirado responde 410", expirado.status === 410 && expirado.data.reason === "expired");
  check("expirado apaga a linha", chamadas.some((c) => c.startsWith("DELETE")));

  // Payload antigo (v1) continua legível e ganha etapa/expiração.
  linhas = [
    {
      token: "tokenantigo123456789",
      license_id: "loja-a",
      payload: {
        code: "OS-010", status: "ENTREGUE", deviceLabel: "Moto G84",
        shopName: "TechCell", shopPhone: "51999990000",
        forecastAt: null, updatedAt: "2026-12-20T12:00:00.000Z",
      },
    },
  ];
  const antigo = await chamar({ action: "get", token: "tokenantigo123456789" });
  const ordemAntiga = antigo.data.order as Record<string, unknown>;
  check("payload v1 legível", antigo.status === 200 && ordemAntiga.code === "OS-010");
  check("payload v1 ganha expiração", ordemAntiga.expiresAt === "2027-03-20T12:00:00.000Z", String(ordemAntiga.expiresAt));
}

testarEdge()
  .then(() => {
    if (failures) {
      console.error(`\n${failures} teste(s) do Acompanhar OS v2 falharam.`);
      process.exit(1);
    }
    console.log("\nTodos os testes do Acompanhar OS v2 passaram.");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
