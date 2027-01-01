export const ROLES = {
  ADMIN: "Administrador",
  ATENDENTE: "Atendente",
  TECNICO: "Técnico",
  FINANCEIRO: "Financeiro",
} as const;

export type Role = keyof typeof ROLES;

export const OS_STATUS = {
  ABERTA: { label: "Aberta", color: "slate", step: 0 },
  TRIAGEM: { label: "Triagem", color: "sky", step: 1 },
  DIAGNOSTICO: { label: "Diagnóstico", color: "indigo", step: 2 },
  AGUARDANDO_APROVACAO: { label: "Aguardando aprovação", color: "amber", step: 3 },
  AGUARDANDO_PECA: { label: "Aguardando peça", color: "orange", step: 4 },
  EM_REPARO: { label: "Em reparo", color: "blue", step: 5 },
  CONTROLE_QUALIDADE: { label: "Controle de qualidade", color: "violet", step: 6 },
  PRONTA: { label: "Pronta", color: "emerald", step: 7 },
  ENTREGUE: { label: "Entregue", color: "teal", step: 8 },
  GARANTIA: { label: "Garantia", color: "rose", step: 9 },
  CANCELADA: { label: "Cancelada", color: "zinc", step: 10 },
} as const;

export type OsStatus = keyof typeof OS_STATUS;

export const PHOTO_KINDS = {
  ENTRADA: "Entrada",
  IMEI: "IMEI / etiqueta",
  AVARIA: "Avaria",
  SAIDA: "Saída / pronto",
  OUTRO: "Outro",
} as const;

export const OS_FLOW: OsStatus[] = [
  "ABERTA",
  "TRIAGEM",
  "DIAGNOSTICO",
  "AGUARDANDO_APROVACAO",
  "AGUARDANDO_PECA",
  "EM_REPARO",
  "CONTROLE_QUALIDADE",
  "PRONTA",
  "ENTREGUE",
];

export const PRIORITY = {
  BAIXA: { label: "Baixa", color: "zinc" },
  NORMAL: { label: "Normal", color: "sky" },
  ALTA: { label: "Alta", color: "amber" },
  URGENTE: { label: "Urgente", color: "rose" },
} as const;

export const ORIGIN = {
  BALCAO: "Balcão",
  WHATSAPP: "WhatsApp",
  TELEFONE: "Telefone",
  TERCEIRO: "Terceiro / assistência",
  SITE: "Site",
  APP: "App (celular)",
} as const;

export const DEVICE_TYPES = {
  CELULAR: "Celular",
  TABLET: "Tablet",
  NOTEBOOK: "Notebook",
  DESKTOP: "Desktop",
  ALL_IN_ONE: "All-in-one",
  CONSOLE: "Console",
  SMARTWATCH: "Smartwatch",
  OUTRO: "Outro",
} as const;

export const PRODUCT_CATEGORIES = {
  PECA: "Peça",
  ACESSORIO: "Acessório",
  INSUMO: "Insumo",
  APARELHO: "Aparelho (mercadoria)",
} as const;

// Aparelho como mercadoria no estoque (seminovo de vitrine etc.).
export const DEVICE_CONDITIONS = {
  NOVO: "Novo",
  SEMINOVO: "Seminovo",
  VITRINE: "Vitrine",
} as const;

export const DEVICE_ORIGINS = {
  COMPRA: "Compra",
  TROCA: "Troca",
} as const;

// Categorias sugeridas do financeiro (texto livre aceito também).
export const FINANCE_CATEGORIES = [
  "Aluguel", "Energia", "Internet/telefone", "Fornecedor de peças",
  "Salários/comissões", "Impostos/taxas", "Marketing", "Equipamento",
  "Serviço (OS)", "Venda de produto", "Venda de aparelho", "Outros",
] as const;

// Tipos de movimentação manual de estoque (lançamento pelo botão
// "Lançar manualmente"). ENTRADA/AJUSTE somam; SAIDA/AJUSTE_MENOS subtraem.
export const STOCK_MOVE_TYPES = {
  ENTRADA: { label: "Entrada", color: "emerald", sign: 1 },
  SAIDA: { label: "Saída", color: "rose", sign: -1 },
  AJUSTE: { label: "Ajuste para mais", color: "sky", sign: 1 },
  AJUSTE_MENOS: { label: "Ajuste para menos", color: "amber", sign: -1 },
} as const;

export type StockMoveType = keyof typeof STOCK_MOVE_TYPES;

export const PAYMENT_METHODS = {
  PIX: "PIX",
  DINHEIRO: "Dinheiro",
  CREDITO: "Cartão de crédito",
  DEBITO: "Cartão de débito",
  BOLETO: "Boleto",
  TRANSFERENCIA: "Transferência",
} as const;

// Rótulo de forma de pagamento incluindo os estados do PDV.
export function paymentMethodLabel(method: string): string {
  if (method === "EM_ABERTO") return "Em aberto";
  if (method === "MULTIPLO") return "Múltiplo";
  return PAYMENT_METHODS[method as keyof typeof PAYMENT_METHODS] || method;
}

export const QUOTE_STATUS = {
  RASCUNHO: "Rascunho",
  ENVIADO: "Enviado",
  APROVADO: "Aprovado",
  RECUSADO: "Recusado",
  EXPIRADO: "Expirado",
} as const;

export const INVOICE_TYPES = {
  NFS: "NFS-e (serviço)",
  VENDA: "Nota de venda",
  RECIBO: "Recibo",
} as const;

export const INVOICE_STATUS = {
  RASCUNHO: "Rascunho",
  EMITIDA: "Emitida",
  CANCELADA: "Cancelada",
} as const;

export const CONDITION_FIELDS = [
  { key: "liga", label: "Liga" },
  { key: "tela", label: "Tela ok" },
  { key: "touch", label: "Touch" },
  { key: "imagem", label: "Imagem" },
  { key: "camera", label: "Câmera" },
  { key: "biometria", label: "Biometria / Face ID" },
  { key: "audio", label: "Áudio / alto-falante" },
  { key: "microfone", label: "Microfone" },
  { key: "carga", label: "Carrega" },
  { key: "wifi", label: "Wi-Fi / Bluetooth" },
  { key: "botoes", label: "Botões" },
  { key: "gabinete", label: "Gabinete íntegro" },
] as const;

export const DAMAGE_FIELDS = [
  { key: "telaQuebrada", label: "Tela quebrada / trincada" },
  { key: "riscos", label: "Riscos visíveis" },
  { key: "amassados", label: "Amassados" },
  { key: "umidade", label: "Sinais de umidade" },
  { key: "oxidacao", label: "Oxidação" },
  { key: "bateriaInchada", label: "Bateria inchada" },
] as const;

export const NAV = [
  { href: "/", label: "Início", icon: "LayoutDashboard" },
  { href: "/caixa", label: "Caixa", icon: "ShoppingCart" },
  { href: "/os", label: "Ordens de serviço", icon: "ClipboardList" },
  { href: "/follow-up", label: "Follow-up", icon: "MessageCircle" },
  { href: "/clientes", label: "Clientes", icon: "Users" },
  { href: "/equipamentos", label: "Equipamentos", icon: "Smartphone" },
  { href: "/estoque", label: "Estoque", icon: "Package" },
  { href: "/orcamentos", label: "Orçamentos", icon: "FileSpreadsheet" },
  { href: "/notas", label: "Notas e recibos", icon: "FileText" },
  { href: "/area-fiscal", label: "Área Fiscal", icon: "FileText" },
  { href: "/financeiro", label: "Financeiro", icon: "Wallet" },
  { href: "/equipe", label: "Equipe", icon: "Wrench" },
  { href: "/fornecedores", label: "Fornecedores", icon: "Truck" },
  { href: "/catalogo", label: "Catálogo de serviços", icon: "ListChecks" },
  { href: "/painel", label: "Indicadores", icon: "BarChart3" },
  { href: "/relatorios", label: "Relatórios", icon: "BarChart3" },
  { href: "/configuracoes", label: "Configurações", icon: "Settings" },
] as const;

// Lateral em acordeão (desenho 25/12/2026): um grupo aberto por vez,
// setinha expande sem navegar, subitens filtrados por permissão.
// financeOnly: subitem só para ADMIN/FINANCEIRO (Configurações enxuta
// do atendente/técnico fica com Minha senha, Tema e Atualizações).
// badge: chave da contagem exibida como selo (modo Simples).
export type NavChild = {
  label: string;
  href: string;
  financeOnly?: boolean;
  badge?: "prontas" | "aguardandoPeca" | "estoqueBaixo";
};
export type NavGroup = {
  id: string;
  label: string;
  href: string;
  icon: string;
  badge?: "prontas" | "aguardandoPeca" | "estoqueBaixo";
  simples?: boolean;
  children?: NavChild[];
};

export const NAV_GROUPS: NavGroup[] = [
  { id: "inicio", label: "Início", href: "/", icon: "LayoutDashboard", simples: true },
  {
    id: "caixa", label: "Caixa", href: "/caixa", icon: "ShoppingCart", simples: true,
    children: [
      { label: "PDV (vender)", href: "/pdv" },
      { label: "Caixa", href: "/caixa" },
      { label: "Financeiro", href: "/financeiro" },
      { label: "Relatórios", href: "/relatorios" },
    ],
  },
  {
    id: "os", label: "Ordens de serviço", href: "/os", icon: "ClipboardList",
    badge: "prontas", simples: true,
    children: [
      { label: "Todas as OS", href: "/os" },
      { label: "Nova OS", href: "/os/nova" },
      { label: "Kanban", href: "/os?view=kanban", badge: "aguardandoPeca" },
      { label: "Follow-up", href: "/follow-up" },
      { label: "Relatórios", href: "/relatorios" },
    ],
  },
  {
    id: "clientes", label: "Clientes", href: "/clientes", icon: "Users", simples: true,
    children: [
      { label: "Clientes", href: "/clientes" },
      { label: "Equipamentos", href: "/equipamentos" },
    ],
  },
  {
    id: "estoque", label: "Estoque", href: "/estoque", icon: "Package",
    badge: "estoqueBaixo", simples: true,
    children: [
      { label: "Produtos", href: "/estoque" },
      { label: "Estoque baixo", href: "/estoque?filtro=baixo", badge: "estoqueBaixo" },
      { label: "Etiquetas", href: "/estoque/etiquetas" },
      { label: "Inventário", href: "/estoque/inventario" },
      { label: "Fornecedores", href: "/fornecedores" },
    ],
  },
  {
    id: "orcamentos", label: "Orçamentos", href: "/orcamentos", icon: "FileSpreadsheet",
    children: [
      { label: "Orçamentos", href: "/orcamentos" },
      { label: "Novo orçamento", href: "/orcamentos/novo" },
      { label: "Catálogo de serviços", href: "/catalogo" },
    ],
  },
  { id: "notas", label: "Notas e recibos", href: "/notas", icon: "FileText" },
  {
    id: "area-fiscal", label: "Área Fiscal", href: "/area-fiscal", icon: "ReceiptText",
    children: [
      { label: "Notas emitidas", href: "/area-fiscal?aba=notas" },
      { label: "Integração", href: "/area-fiscal?aba=integracao" },
      { label: "Padrões da loja", href: "/area-fiscal?aba=padroes" },
      { label: "Pendências", href: "/area-fiscal?aba=pendencias" },
    ],
  },
  {
    id: "gestao", label: "Gestão", href: "/painel", icon: "BarChart3",
    children: [
      { label: "Indicadores", href: "/painel" },
      { label: "Relatórios", href: "/relatorios" },
      { label: "Equipe", href: "/equipe" },
    ],
  },
  {
    id: "configuracoes", label: "Configurações", href: "/configuracoes", icon: "Settings",
    simples: true,
    children: [
      { label: "Loja e impressos", href: "/configuracoes?secao=loja", financeOnly: true },
      { label: "Horários", href: "/configuracoes?secao=horarios", financeOnly: true },
      { label: "Email", href: "/configuracoes?secao=email", financeOnly: true },
      { label: "Backup local", href: "/configuracoes?secao=backup-local", financeOnly: true },
      { label: "Backup na nuvem", href: "/configuracoes?secao=backup-nuvem", financeOnly: true },
      { label: "Licença", href: "/configuracoes?secao=licenca", financeOnly: true },
      { label: "Painel do administrador", href: "/configuracoes?secao=painel", financeOnly: true },
      { label: "Minha senha", href: "/configuracoes?secao=minha-senha" },
      { label: "Tema", href: "/configuracoes?secao=tema" },
      { label: "Atualizações", href: "/configuracoes?secao=atualizacoes" },
    ],
  },
];
