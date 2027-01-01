// Seletor de ramo (aprovado 31/12/2026, desenho 28/12/2026): perfil
// sobre o mesmo núcleo. Muda termos/telas visíveis/catálogo inicial e
// preset fiscal sugerido; clientes/caixa/estoque/financeiro/backup/
// licença são um programa só. Contábil fora por enquanto; petshop sem
// clínica. Instalação existente entra como assistência.
export const BRANCHES = ["ASSISTENCIA", "SERRALHERIA", "FERRAGEM", "PETSHOP"] as const;
export type Branch = (typeof BRANCHES)[number];

export type BranchProfile = {
  id: Branch;
  label: string;
  icon: string;
  description: string;
  osLabel: string;
  deviceLabel: string;
  customerLabel: string;
  /** hrefs de grupo escondidos na lateral neste ramo */
  hiddenNav: string[];
  /** rótulos alternativos por href */
  navLabels: Record<string, string>;
  fiscalPreset: string;
  catalog: { name: string; category: string }[];
};

export const BRANCH_PROFILES: Record<Branch, BranchProfile> = {
  ASSISTENCIA: {
    id: "ASSISTENCIA",
    label: "Assistência técnica",
    icon: "🔧",
    description: "OS de bancada, aparelho/IMEI, defeito, acompanhar OS, peça interna.",
    osLabel: "Ordens de serviço",
    deviceLabel: "Equipamentos",
    customerLabel: "Clientes",
    hiddenNav: [],
    navLabels: {},
    fiscalPreset: "Serviço 14.01/14.02 + acessórios (confirmar com o contador)",
    catalog: [
      { name: "Troca de tela", category: "Reparo" },
      { name: "Troca de bateria", category: "Reparo" },
      { name: "Diagnóstico", category: "Reparo" },
    ],
  },
  SERRALHERIA: {
    id: "SERRALHERIA",
    label: "Serralheria",
    icon: "🏗️",
    description: "Visita/medição, orçamento manual (material + mão de obra), produção e instalação.",
    osLabel: "Serviços / obras",
    deviceLabel: "Medidas e locais",
    customerLabel: "Clientes",
    hiddenNav: ["/follow-up"],
    navLabels: { "/os": "Serviços / obras", "/equipamentos": "Medidas e locais", "/orcamentos": "Orçamentos de obra" },
    fiscalPreset: "Serviço de serralheria sob encomenda (confirmar código/ISS com o contador)",
    catalog: [
      { name: "Portão sob medida", category: "Serralheria" },
      { name: "Grade de proteção", category: "Serralheria" },
      { name: "Estrutura metálica", category: "Serralheria" },
      { name: "Manutenção e soldagem", category: "Serralheria" },
    ],
  },
  FERRAGEM: {
    id: "FERRAGEM",
    label: "Ferragem / material de construção",
    icon: "🔨",
    description: "PDV de balcão, orçamento de obra, crediário e estoque por unidade.",
    osLabel: "Pedidos / entregas",
    deviceLabel: "Itens e medidas",
    customerLabel: "Clientes",
    hiddenNav: ["/follow-up"],
    navLabels: { "/os": "Pedidos / entregas", "/equipamentos": "Itens e medidas", "/orcamentos": "Orçamentos de obra" },
    fiscalPreset: "Venda de mercadoria, atenção a ST (confirmar NCM/CFOP com o contador)",
    catalog: [
      { name: "Entrega programada", category: "Ferragem" },
      { name: "Corte sob medida", category: "Ferragem" },
    ],
  },
  PETSHOP: {
    id: "PETSHOP",
    label: "Petshop (loja + banho e tosa)",
    icon: "🐾",
    description: "Loja e banho/tosa, sem clínica: pet do tutor, agenda e validade.",
    osLabel: "Banho e tosa",
    deviceLabel: "Pets",
    customerLabel: "Tutores",
    hiddenNav: [],
    navLabels: { "/os": "Banho e tosa", "/equipamentos": "Pets", "/clientes": "Tutores" },
    fiscalPreset: "Venda de mercadoria + serviço de banho/tosa (confirmar com o contador)",
    catalog: [
      { name: "Banho", category: "Banho e tosa" },
      { name: "Banho e tosa", category: "Banho e tosa" },
      { name: "Tosa higiênica", category: "Banho e tosa" },
    ],
  },
};

export function branchProfile(raw: string | null | undefined): BranchProfile {
  return BRANCH_PROFILES[(BRANCHES as readonly string[]).includes(raw || "") ? (raw as Branch) : "ASSISTENCIA"];
}
