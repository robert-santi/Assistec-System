// Tradução de erro cru do provedor fiscal para linguagem de lojista.
// Rodar: npx tsx scripts/test-fiscal-errors.ts
import assert from "node:assert";
import { translateFiscalProviderError } from "../src/lib/fiscal-product";

let n = 0;
function ok(name: string, fn: () => void) {
  fn();
  n++;
  console.log(`ok  ${name}`);
}

ok("city_code vira código IBGE, sem confundir com inscrição estadual", () => {
  const out = translateFiscalProviderError(
    "A empresa emissora está sem city_code configurado"
  );
  assert.match(out, /código IBGE do município/);
  assert.match(out, /não é inscrição estadual/);
  assert.match(out, /detalhe técnico: A empresa emissora/);
});

ok("CSOSN/regime aponta os dois cadastros", () => {
  const out = translateFiscalProviderError("CSOSN incompatível com o CRT");
  assert.match(out, /regime tributário/);
  assert.match(out, /Padrões da loja/);
});

ok("certificado A1 explica homologação também assina", () => {
  const out = translateFiscalProviderError("Certificado A1 não encontrado");
  assert.match(out, /certificado digital A1/);
  assert.match(out, /nem em homologação/);
});

ok("token recusado manda gerar novo", () => {
  const out = translateFiscalProviderError("Unauthorized");
  assert.match(out, /token de integração/);
});

ok("erro desconhecido volta como veio, sem inventar causa", () => {
  assert.equal(
    translateFiscalProviderError("Erro interno XYZ-123"),
    "Erro interno XYZ-123"
  );
  assert.equal(translateFiscalProviderError(""), "");
});

console.log(`\n${n} testes passaram.`);
