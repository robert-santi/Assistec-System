// Guarda da limpeza das notas de release para a tela de atualização:
// a vitrine (download Windows/Linux, planos, preços, teste, links) nunca
// pode vazar para o modal de quem já usa o programa.
// Rodar: node scripts/test-update-notes.mjs
import { createRequire } from "node:module";
import assert from "node:assert";

const require = createRequire(import.meta.url);
const { cleanUpdateItems, GENERIC_ITEM } = require("../desktop/update-notes.js");

// Nota realista no formato vitrine das releases do Assistec.
const release = `
# Assistec System 0.2.0 — Gestão Completa para sua Empresa

Ordens de serviço, estoque, caixa e financeiro num só lugar, para
assistência técnica, serralheria, ferragem e petshop.

## Novidades desta versão
- **Caixa e PDV novos**: venda rápida no balcão e fechamento de caixa com conferência por forma de pagamento.
- Seletor de ramo na primeira abertura: assistência, serralheria, ferragem ou petshop.
- Crediário com parcelas e limite por cliente, com aviso ao passar do limite.
- Troca e devolução com retorno automático ao estoque.
- Checklist da ordem de serviço e assinatura do cliente na tela.
- Inventário por código, SKU ou IMEI.
- Etiquetas de produto no tamanho exato da impressora térmica.
- Correção: o relatório do caixa agora imprime também na térmica de 80mm.
- Melhoria de desempenho ao abrir a lista de clientes.
- Item extra que não deve passar do limite de oito.

## Planos
- Essencial: R$ 49,90/mês, tudo local no computador da loja.
- Completo: R$ 79,90/mês, com backup na nuvem, acompanhar OS e fiscal.

## Download
- Windows: baixe o instalador Assistec-System-Setup-0.2.0.exe
- Linux: baixe o arquivo .AppImage
- Veja mais em https://github.com/exemplo/assistec/releases

Teste grátis por 15 dias, sem cartão.
`;

const items = cleanUpdateItems(release);
assert.equal(items.length, 8, `esperava 8 itens, veio ${items.length}: ${items}`);
assert.match(items[0], /Caixa e PDV novos/);
assert.ok(!items.some((i) => /\*\*/.test(i)), "markdown não pode sobrar");
const joined = items.join("\n");
for (const forbidden of ["Windows", "Linux", "R$", "Essencial", "15 dias", "github", "http", ".exe", "AppImage"]) {
  assert.ok(!joined.includes(forbidden), `vazou "${forbidden}" para a tela de atualização`);
}

// HTML (formato que o electron-updater entrega em alguns feeds).
const html = `<h2>Melhorias</h2><ul>
  <li>Busca de cliente mais rápida</li>
  <li>Download para Windows e Linux no site</li>
</ul><h2>Planos</h2><ul><li>Completo por R$ 79,90/mês</li></ul>`;
assert.deepEqual(cleanUpdateItems(html), ["Busca de cliente mais rápida"]);

// Sem seção de novidades: bullets limpos entram, vitrine sai.
const semSecao = "- Correção no fechamento do caixa\n- Download para Windows\n- Plano Completo com nuvem";
assert.deepEqual(cleanUpdateItems(semSecao), ["Correção no fechamento do caixa"]);

// Nada aproveitável -> texto genérico (nunca modal vazio nem vitrine).
assert.deepEqual(cleanUpdateItems(""), [GENERIC_ITEM]);
assert.deepEqual(cleanUpdateItems(null), [GENERIC_ITEM]);
assert.deepEqual(
  cleanUpdateItems("## Download\n- Windows e Linux\n## Planos\n- R$ 49,90/mês"),
  [GENERIC_ITEM]
);

console.log("test-update-notes: OK —", items.length, "itens limpos da nota vitrine.");
console.log(items.map((i) => "  • " + i).join("\n"));
