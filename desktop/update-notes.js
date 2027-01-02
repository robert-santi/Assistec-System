// Limpeza das notas da release (GitHub) para a tela de atualização do app.
//
// A nota da release é uma vitrine para quem ainda não conhece o programa:
// traz download para Windows/Linux, planos, preços, teste grátis e links.
// Quem já usa o Assistec e só vai atualizar não precisa de nada disso —
// a tela de atualização mostra só as melhorias, em linguagem de lojista.
//
// cleanUpdateItems(releaseNotes) -> string[] (no máximo 8 itens curtos).
// Aceita markdown, HTML ou o array que o electron-updater às vezes entrega.
// Se nada aproveitável sobrar, devolve o texto genérico.

const GENERIC_ITEM = "Melhorias e correções nesta versão.";
const MAX_ITEMS = 8;
const MAX_ITEM_LENGTH = 140;

// Linhas que nunca entram na tela: vitrine/comercial/instalação.
const BLOCKED_LINE =
  // "assinatura" e "instalação" sozinhas NÃO entram: assinatura do cliente
  // na OS e instalação de equipamento são melhorias legítimas.
  /windows|linux|macos|mac os|download|baixar|github|R\$|plano|essencial|teste gr[áa]tis|dias gr[áa]tis|gr[áa]tis por|https?:|www\.|\.exe\b|\.appimage\b|instalador|pre[çc]o|mensalidade|\/m[êe]s\b|por m[êe]s/i;

// Títulos de seção da vitrine: tudo abaixo deles é descartado até o
// próximo título.
const BLOCKED_SECTION =
  /download|baixar|planos?|pre[çc]os?|teste|instala|como (come[çc]ar|usar|instalar)|requisitos|assinatura/i;

// Títulos de seção de melhorias: bullets abaixo deles são os preferidos.
const GOOD_SECTION =
  /novidades?|melhorias?|corre[çc][õo]es|o que (mudou|h[áa] de novo)|nesta vers[ãa]o|mudanças|atualiza[çc][ãa]o/i;

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

// HTML -> linhas de texto, preservando <li> como bullet e títulos como
// linhas próprias (para a lógica de seções enxergar a estrutura).
function htmlToLines(html) {
  return decodeEntities(
    html
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<\/(li|p|div|ul|ol|h[1-6]|tr)>/gi, "\n")
      .replace(/<h[1-6][^>]*>/gi, "\n## ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  );
}

function notesToText(notes) {
  if (!notes) return "";
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (n && typeof n === "object" ? n.note || "" : String(n || "")))
      .join("\n");
  }
  return String(notes);
}

function cleanLine(raw) {
  let line = raw.trim();
  // Markdown: links viram só o texto, ênfase some, código inline some.
  line = line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  line = line.replace(/(\*\*|__)(.+?)\1/g, "$2");
  line = line.replace(/(\*|_)(.+?)\1/g, "$2");
  line = line.replace(/`([^`]+)`/g, "$1");
  // Emoji/símbolos decorativos no começo da linha.
  line = line.replace(/^[\s\p{Extended_Pictographic}️•·\-–—:]+/u, "");
  line = line.replace(/\s+/g, " ").trim();
  if (line.length > MAX_ITEM_LENGTH) {
    const cut = line.slice(0, MAX_ITEM_LENGTH);
    line = cut.slice(0, cut.lastIndexOf(" ")).trim() + "…";
  }
  return line;
}

function isHeading(line) {
  return (
    /^#{1,6}\s+/.test(line) ||
    /^\*\*[^*]+\*\*:?$/.test(line) ||
    // Linha curta terminada em ":" sem bullet é título de seção.
    (/^[^\-\*•].{2,60}:$/.test(line) && !/[.!?]$/.test(line.slice(0, -1)))
  );
}

function headingText(line) {
  return line.replace(/^#{1,6}\s+/, "").replace(/\*\*/g, "").replace(/:$/, "").trim();
}

function cleanUpdateItems(notes) {
  const text = htmlToLines(notesToText(notes));
  if (!text.trim()) return [GENERIC_ITEM];

  const good = []; // bullets sob seção de melhorias
  const neutral = []; // bullets fora de qualquer seção conhecida
  let section = "neutral"; // neutral | good | blocked

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (isHeading(line)) {
      const title = headingText(line);
      if (BLOCKED_SECTION.test(title)) section = "blocked";
      else if (GOOD_SECTION.test(title)) section = "good";
      else section = "neutral";
      continue;
    }
    if (section === "blocked") continue;

    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (!bullet) continue; // prosa da vitrine não entra; só itens de lista
    if (BLOCKED_LINE.test(bullet[1])) continue;

    const item = cleanLine(bullet[1]);
    if (item.length < 4) continue;
    (section === "good" ? good : neutral).push(item);
  }

  const items = [];
  for (const item of [...good, ...neutral]) {
    if (!items.some((i) => i.toLowerCase() === item.toLowerCase())) {
      items.push(item);
    }
    if (items.length >= MAX_ITEMS) break;
  }
  return items.length ? items : [GENERIC_ITEM];
}

module.exports = { cleanUpdateItems, GENERIC_ITEM };
