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
} as const;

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
  { href: "/notas-fiscais", label: "Notas fiscais", icon: "FileText" },
  { href: "/financeiro", label: "Financeiro", icon: "Wallet" },
  { href: "/equipe", label: "Equipe", icon: "Wrench" },
  { href: "/fornecedores", label: "Fornecedores", icon: "Truck" },
  { href: "/catalogo", label: "Catálogo de serviços", icon: "ListChecks" },
  { href: "/painel", label: "Indicadores", icon: "BarChart3" },
  { href: "/relatorios", label: "Relatórios", icon: "BarChart3" },
  { href: "/configuracoes", label: "Configurações", icon: "Settings" },
] as const;
