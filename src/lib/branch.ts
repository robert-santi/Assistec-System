// Seletor de ramo (aprovado 31/12/2026, desenho 28/12/2026): perfil
// sobre o mesmo núcleo. Muda termos/telas visíveis/catálogo inicial e
// preset fiscal sugerido; clientes/caixa/estoque/financeiro/backup/
// licença são um programa só. Contábil fora por enquanto; petshop sem
// clínica. Instalação existente entra como assistência.
//
// Correção 01/01/2027 (teste no PC real): trocar o ramo precisa trocar
// TUDO que o cliente vê — lateral, botões, telas, campos, status,
// checklist e impressos. Por isso o perfil carrega os termos e os
// recursos de cada ramo, e as telas leem daqui em vez de fixar
// "OS/equipamento/defeito/IMEI" no código.
export const BRANCHES = ["ASSISTENCIA", "SERRALHERIA", "FERRAGEM", "PETSHOP"] as const;
export type Branch = (typeof BRANCHES)[number];

export type BranchProfile = {
  id: Branch;
  label: string;
  icon: string;
  description: string;
  /** Plural da tela principal do ramo (ex.: "Ordens de serviço") */
  osLabel: string;
  osSingular: string;
  newOsLabel: string;
  openOsLabel: string;
  allOsLabel: string;
  deviceLabel: string;
  deviceSingular: string;
  customerLabel: string;
  customerSingular: string;
  technicianLabel: string;
  /** Campo principal do formulário (defeito/pedido/observações) */
  defectLabel: string;
  defectPlaceholder: string;
  searchPlaceholder: string;
  catalogLabel: string;
  quoteLabel: string;
  followUpLabel: string;
  readyLabel: string;
  benchLabel: string;
  /** hrefs de grupo/subitem escondidos na lateral neste ramo */
  hiddenNav: string[];
  /** rótulos alternativos por href (grupo) */
  navLabels: Record<string, string>;
  /** rótulos alternativos de subitem, pela chave "href|rótulo original" */
  childLabels: Record<string, string>;
  /** status do fluxo com o nome do ramo (chave = status interno) */
  statusLabels: Record<string, string>;
  checklist: string[];
  features: {
    /** IMEI/aparelho como mercadoria e busca por IMEI */
    imei: boolean;
    /** senha do aparelho no formulário */
    devicePassword: boolean;
    /** estado do aparelho (liga/tela/touch...) e avarias */
    deviceCondition: boolean;
    /** link público de acompanhar para o cliente */
    tracking: boolean;
    /** tela de avisos/follow-up */
    followUp: boolean;
  };
  fiscalPreset: string;
  catalog: { name: string; category: string }[];
};

const ASSIST_STATUS: Record<string, string> = {
  ABERTA: "Aberta", TRIAGEM: "Triagem", DIAGNOSTICO: "Diagnóstico",
  AGUARDANDO_APROVACAO: "Aguardando aprovação", AGUARDANDO_PECA: "Aguardando peça",
  EM_REPARO: "Em reparo", CONTROLE_QUALIDADE: "Controle de qualidade",
  PRONTA: "Pronta", ENTREGUE: "Entregue", GARANTIA: "Garantia", CANCELADA: "Cancelada",
};

export const BRANCH_PROFILES: Record<Branch, BranchProfile> = {
  ASSISTENCIA: {
    id: "ASSISTENCIA",
    label: "Assistência técnica",
    icon: "🔧",
    description: "OS de bancada, aparelho/IMEI, defeito, acompanhar OS, peça interna.",
    osLabel: "Ordens de serviço",
    osSingular: "OS",
    newOsLabel: "Nova OS",
    openOsLabel: "Abrir OS",
    allOsLabel: "Todas as OS",
    deviceLabel: "Equipamentos",
    deviceSingular: "Equipamento",
    customerLabel: "Clientes",
    customerSingular: "Cliente",
    technicianLabel: "Técnico",
    defectLabel: "Defeito informado",
    defectPlaceholder: "Ex.: tela trincada, não carrega…",
    searchPlaceholder: "OS, cliente, IMEI…",
    catalogLabel: "Catálogo de serviços",
    quoteLabel: "Orçamentos",
    followUpLabel: "Follow-up",
    readyLabel: "Prontas para retirada",
    benchLabel: "Na bancada",
    hiddenNav: [],
    navLabels: {},
    childLabels: {},
    statusLabels: ASSIST_STATUS,
    checklist: [
      "Tela sem trinca", "Botões funcionando", "Câmeras ok", "Alto-falante/microfone ok",
      "Carregamento ok", "Wi-Fi/dados ok", "Sem umidade aparente", "Acessórios conferidos",
    ],
    features: { imei: true, devicePassword: true, deviceCondition: true, tracking: true, followUp: true },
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
    osSingular: "Serviço",
    newOsLabel: "Novo serviço",
    openOsLabel: "Novo serviço",
    allOsLabel: "Todos os serviços",
    deviceLabel: "Medidas e locais",
    deviceSingular: "Local / medida",
    customerLabel: "Clientes",
    customerSingular: "Cliente",
    technicianLabel: "Responsável",
    defectLabel: "O que foi pedido",
    defectPlaceholder: "Ex.: portão de correr 3,20 × 2,10 m, com motor…",
    searchPlaceholder: "Serviço, cliente, endereço…",
    catalogLabel: "Catálogo de serviços",
    quoteLabel: "Orçamentos de obra",
    followUpLabel: "Avisos",
    readyLabel: "Prontos para instalar",
    benchLabel: "Em produção",
    hiddenNav: ["/follow-up"],
    navLabels: { "/os": "Serviços / obras", "/equipamentos": "Medidas e locais", "/orcamentos": "Orçamentos de obra" },
    childLabels: {
      "/os|Todas as OS": "Todos os serviços",
      "/os/nova|Nova OS": "Novo serviço",
      "/equipamentos|Equipamentos": "Medidas e locais",
      "/orcamentos|Orçamentos": "Orçamentos de obra",
    },
    statusLabels: {
      ABERTA: "Recebido", TRIAGEM: "Visita / medição", DIAGNOSTICO: "Orçando",
      AGUARDANDO_APROVACAO: "Aguardando aprovação", AGUARDANDO_PECA: "Aguardando material",
      EM_REPARO: "Em produção", CONTROLE_QUALIDADE: "Conferência / instalação",
      PRONTA: "Pronto", ENTREGUE: "Entregue / instalado", GARANTIA: "Garantia", CANCELADA: "Cancelado",
    },
    checklist: [
      "Medidas conferidas no local", "Material separado", "Solda conferida",
      "Pintura/acabamento ok", "Ferragens e acessórios", "Foto do serviço pronto",
      "Local limpo após instalação", "Cliente conferiu",
    ],
    features: { imei: false, devicePassword: false, deviceCondition: false, tracking: false, followUp: false },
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
    osSingular: "Pedido",
    newOsLabel: "Novo pedido",
    openOsLabel: "Novo pedido",
    allOsLabel: "Todos os pedidos",
    deviceLabel: "Itens e medidas",
    deviceSingular: "Item / medida",
    customerLabel: "Clientes",
    customerSingular: "Cliente",
    technicianLabel: "Responsável",
    defectLabel: "Pedido do cliente",
    defectPlaceholder: "Ex.: 20 sacos de cimento, entrega na obra…",
    searchPlaceholder: "Pedido, cliente, produto…",
    catalogLabel: "Catálogo de serviços",
    quoteLabel: "Orçamentos de obra",
    followUpLabel: "Avisos",
    readyLabel: "Prontos para entrega",
    benchLabel: "Em separação",
    hiddenNav: ["/follow-up"],
    navLabels: { "/os": "Pedidos / entregas", "/equipamentos": "Itens e medidas", "/orcamentos": "Orçamentos de obra" },
    childLabels: {
      "/os|Todas as OS": "Todos os pedidos",
      "/os/nova|Nova OS": "Novo pedido",
      "/equipamentos|Equipamentos": "Itens e medidas",
      "/orcamentos|Orçamentos": "Orçamentos de obra",
    },
    statusLabels: {
      ABERTA: "Recebido", TRIAGEM: "Separação", DIAGNOSTICO: "Conferindo estoque",
      AGUARDANDO_APROVACAO: "Aguardando aprovação", AGUARDANDO_PECA: "Aguardando mercadoria",
      EM_REPARO: "Separando", CONTROLE_QUALIDADE: "Conferência",
      PRONTA: "Pronto para entrega", ENTREGUE: "Entregue", GARANTIA: "Troca / garantia", CANCELADA: "Cancelado",
    },
    checklist: [
      "Itens conferidos", "Quantidades ok", "Medidas/cortes conferidos",
      "Embalagem ok", "Endereço de entrega conferido", "Frete combinado",
      "Nota/recibo junto", "Cliente conferiu",
    ],
    features: { imei: false, devicePassword: false, deviceCondition: false, tracking: false, followUp: false },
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
    osSingular: "Atendimento",
    newOsLabel: "Novo atendimento",
    openOsLabel: "Novo atendimento",
    allOsLabel: "Todos os atendimentos",
    deviceLabel: "Pets",
    deviceSingular: "Pet",
    customerLabel: "Tutores",
    customerSingular: "Tutor",
    technicianLabel: "Profissional",
    defectLabel: "Observações do pet",
    defectPlaceholder: "Ex.: banho + tosa higiênica, pet agitado, alergia a perfume…",
    searchPlaceholder: "Atendimento, tutor, pet…",
    catalogLabel: "Catálogo de serviços",
    quoteLabel: "Orçamentos",
    followUpLabel: "Avisos",
    readyLabel: "Prontos para buscar",
    benchLabel: "No banho / tosa",
    hiddenNav: [],
    navLabels: { "/os": "Banho e tosa", "/equipamentos": "Pets", "/clientes": "Tutores", "/follow-up": "Avisos" },
    childLabels: {
      "/os|Todas as OS": "Todos os atendimentos",
      "/os/nova|Nova OS": "Novo atendimento",
      "/equipamentos|Equipamentos": "Pets",
      "/clientes|Clientes": "Tutores",
      "/follow-up|Follow-up": "Avisos",
    },
    statusLabels: {
      ABERTA: "Agendado", TRIAGEM: "Chegou", DIAGNOSTICO: "Avaliação",
      AGUARDANDO_APROVACAO: "Aguardando tutor", AGUARDANDO_PECA: "Aguardando produto",
      EM_REPARO: "No banho / tosa", CONTROLE_QUALIDADE: "Revisão",
      PRONTA: "Pronto para buscar", ENTREGUE: "Entregue ao tutor", GARANTIA: "Retorno", CANCELADA: "Cancelado",
    },
    checklist: [
      "Pet identificado (coleira/guia)", "Pele e pelo conferidos", "Banho feito",
      "Tosa conferida", "Unhas cortadas", "Ouvidos limpos",
      "Perfume/laço", "Tutor conferiu",
    ],
    features: { imei: false, devicePassword: false, deviceCondition: false, tracking: false, followUp: true },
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

/** Nome do status no ramo (fallback: o próprio código). */
export function branchStatusLabel(profile: BranchProfile, status: string): string {
  return profile.statusLabels[status] || status;
}
