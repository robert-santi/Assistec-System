import { Button, Card } from "@/components/ui";
import {
  applyFiscalPreset,
  saveFiscalConfig,
  testFiscalConnection,
} from "@/lib/actions/fiscal";
import { dateTime } from "@/lib/format";

type FiscalSettings = {
  fiscalEnabled: boolean;
  fiscalEnv: string;
  fiscalCrt: number;
  fiscalCityCode: string;
  fiscalNfeSeries: number;
  fiscalNfceSeries: number;
  fiscalDpsSeries: number;
  fiscalCsosn: string;
  fiscalCfop: string;
  fiscalPisCst: string;
  fiscalCofinsCst: string;
  fiscalServiceCode: string;
  fiscalNbs: string;
  fiscalIssRate: number;
  fiscalOrigin: number;
  fiscalUnit: string;
  fiscalTaxUnit: string;
  fiscalIcmsCst: string;
  fiscalIcmsRate: number;
  fiscalPisRate: number;
  fiscalCofinsRate: number;
  fiscalIpiCst: string;
  fiscalIpiRate: number;
  fiscalCreditRate: number;
  fiscalBaseReduction: number;
  fiscalBranchPreset?: string;
};

const inputCls =
  "h-10 w-full rounded-xl border border-line bg-paper-2/80 px-3 text-sm outline-none focus:border-brass/60";
const labelCls = "mb-1 block text-xs font-semibold text-muted";

// Área Fiscal → Integração (ligar, ambiente, token, A1, séries, testes)
// e → Padrões da loja (CSOSN/CFOP/ISS e padrões de produto). Cada aba
// salva só os campos dela — o servidor grava apenas o que veio no form.
export function FiscalCard({
  s,
  secrets,
  message,
  error,
  section = "integracao",
}: {
  s: FiscalSettings;
  secrets: {
    hasContoraToken: boolean;
    a1Path: string;
    hasA1Password: boolean;
    a1ExpiresAt: string | null;
  };
  message?: string;
  error?: string;
  section?: "integracao" | "padroes";
}) {
  const integracao = section === "integracao";
  return (
    <Card className="mt-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        {integracao
          ? "Integração fiscal — NF-e, NFC-e e NFS-e"
          : "Ajustes do contador — padrões da loja"}
      </p>
      <p className="mt-2 text-sm text-muted">
        {integracao ? (
          <>
            Módulo opcional. NF-e/NFC-e de vendas pela Fiscal Contora (conta
            da própria loja); NFS-e de serviço direto no Emissor Nacional
            com o certificado A1 local. Comece em <strong>homologação</strong>{" "}
            e só vire produção com credenciamento, CSC e código de serviço
            confirmados com o contador. Sem internet, a nota espera na fila —
            a venda nunca trava.
          </>
        ) : (
          <>
            Estes padrões valem para produto com campo fiscal vazio (só o
            NCM é sempre do produto). O preset do ramo preenche o comum da
            assistência técnica; aqui ficam todos os campos para o contador
            ajustar.
          </>
        )}
      </p>
      {message && <p className="mt-3 rounded-xl bg-ok/10 px-3 py-2 text-sm">{message}</p>}
      {error && <p className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm">{error}</p>}
      <form action={saveFiscalConfig} className="mt-4 grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="section" value={section} />
        {integracao ? (
          <>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="fiscalEnabled" defaultChecked={s.fiscalEnabled} />
              Ligar módulo fiscal
            </label>
            <label>
              <span className={labelCls}>Ambiente</span>
              <select name="fiscalEnv" defaultValue={s.fiscalEnv} className={inputCls}>
                <option value="homologacao">Homologação (teste)</option>
                <option value="producao">Produção (notas reais)</option>
              </select>
            </label>
            <label>
              <span className={labelCls}>Confirmar produção (digite PRODUCAO)</span>
              <input name="confirmProduction" className={inputCls} autoComplete="off" />
            </label>
            <label>
              <span className={labelCls}>
                Token Contora {secrets.hasContoraToken ? "(já salvo)" : ""}
              </span>
              <input name="contoraToken" type="password" className={inputCls} autoComplete="off" placeholder="cole para trocar" />
            </label>
            <label>
              <span className={labelCls}>Arquivo do certificado A1 (.pfx)</span>
              <input name="a1Path" defaultValue={secrets.a1Path} className={inputCls} placeholder="C:\\certificados\\loja.pfx" />
            </label>
            <label>
              <span className={labelCls}>
                Senha do A1 {secrets.hasA1Password ? "(já salva)" : ""}
              </span>
              <input name="a1Password" type="password" className={inputCls} autoComplete="off" placeholder="cole para trocar" />
            </label>
            {secrets.a1ExpiresAt && (
              <p className="text-sm text-muted sm:col-span-3">
                Certificado A1 válido até {dateTime(new Date(secrets.a1ExpiresAt))}.
              </p>
            )}
            <label>
              <span className={labelCls}>Código IBGE do município</span>
              <input name="fiscalCityCode" defaultValue={s.fiscalCityCode} className={inputCls} inputMode="numeric" />
            </label>
            <label>
              <span className={labelCls}>Série NF-e (nova, sem colidir)</span>
              <input name="fiscalNfeSeries" type="number" defaultValue={s.fiscalNfeSeries} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Série NFC-e (nova, sem colidir)</span>
              <input name="fiscalNfceSeries" type="number" defaultValue={s.fiscalNfceSeries} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Série DPS (NFS-e)</span>
              <input name="fiscalDpsSeries" type="number" defaultValue={s.fiscalDpsSeries} className={inputCls} />
            </label>
          </>
        ) : (
          <>
            <label>
              <span className={labelCls}>CRT (1 = Simples)</span>
              <input name="fiscalCrt" type="number" defaultValue={s.fiscalCrt} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>Código de serviço NFS-e (cTribNac)</span>
              <input name="fiscalServiceCode" defaultValue={s.fiscalServiceCode} className={inputCls} placeholder="confirmar com o contador" />
            </label>
            <label>
              <span className={labelCls}>Alíquota ISS % (NFS-e)</span>
              <input name="fiscalIssRate" type="number" step="0.01" defaultValue={s.fiscalIssRate} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>CSOSN padrão</span>
              <input name="fiscalCsosn" defaultValue={s.fiscalCsosn} className={inputCls} />
            </label>
            <label>
              <span className={labelCls}>CFOP padrão</span>
              <input name="fiscalCfop" defaultValue={s.fiscalCfop} className={inputCls} />
            </label>
            <input type="hidden" name="fiscalNbs" value={s.fiscalNbs} />
            <p className="text-xs font-semibold text-muted sm:col-span-3">
              Padrões fiscais dos produtos (o cadastro do produto pode trocar item a item):
            </p>
            <label><span className={labelCls}>Origem padrão (0 = nacional)</span>
              <input name="fiscalOrigin" type="number" min="0" max="8" defaultValue={s.fiscalOrigin} className={inputCls} /></label>
            <label><span className={labelCls}>Unidade padrão</span>
              <input name="fiscalUnit" defaultValue={s.fiscalUnit} className={inputCls} /></label>
            <label><span className={labelCls}>Unidade tributável padrão</span>
              <input name="fiscalTaxUnit" defaultValue={s.fiscalTaxUnit} className={inputCls} placeholder="igual à unidade" /></label>
            <label><span className={labelCls}>CST ICMS padrão (regime normal)</span>
              <input name="fiscalIcmsCst" defaultValue={s.fiscalIcmsCst} className={inputCls} /></label>
            <label><span className={labelCls}>Alíquota ICMS % padrão</span>
              <input name="fiscalIcmsRate" type="number" step="0.01" defaultValue={s.fiscalIcmsRate} className={inputCls} /></label>
            <label><span className={labelCls}>CST PIS padrão</span>
              <input name="fiscalPisCst" defaultValue={s.fiscalPisCst} className={inputCls} /></label>
            <label><span className={labelCls}>Alíquota PIS % padrão</span>
              <input name="fiscalPisRate" type="number" step="0.01" defaultValue={s.fiscalPisRate} className={inputCls} /></label>
            <label><span className={labelCls}>CST COFINS padrão</span>
              <input name="fiscalCofinsCst" defaultValue={s.fiscalCofinsCst} className={inputCls} /></label>
            <label><span className={labelCls}>Alíquota COFINS % padrão</span>
              <input name="fiscalCofinsRate" type="number" step="0.01" defaultValue={s.fiscalCofinsRate} className={inputCls} /></label>
            <label><span className={labelCls}>CST IPI padrão (se houver)</span>
              <input name="fiscalIpiCst" defaultValue={s.fiscalIpiCst} className={inputCls} /></label>
            <label><span className={labelCls}>Alíquota IPI % padrão</span>
              <input name="fiscalIpiRate" type="number" step="0.01" defaultValue={s.fiscalIpiRate} className={inputCls} /></label>
            <label><span className={labelCls}>Crédito Simples % padrão (101/201)</span>
              <input name="fiscalCreditRate" type="number" step="0.01" defaultValue={s.fiscalCreditRate} className={inputCls} /></label>
            <label><span className={labelCls}>Redução de base ICMS % padrão</span>
              <input name="fiscalBaseReduction" type="number" step="0.01" defaultValue={s.fiscalBaseReduction} className={inputCls} /></label>
          </>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          <Button type="submit">
            {integracao ? "Salvar integração" : "Salvar padrões"}
          </Button>
        </div>
      </form>
      {integracao && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={testFiscalConnection}>
              <input type="hidden" name="provider" value="contora" />
              <Button type="submit" variant="outline" size="sm">Testar Contora</Button>
            </form>
            <form action={testFiscalConnection}>
              <input type="hidden" name="provider" value="nfse" />
              <Button type="submit" variant="outline" size="sm">Testar NFS-e Nacional</Button>
            </form>
          </div>
          <p className="mt-3 text-xs text-muted">
            Token e senha do A1 ficam em arquivo local protegido, fora do
            banco e dos backups. XML e PDF de cada nota são baixados e
            guardados no programa (guarda de 5 anos é da loja).
          </p>
        </>
      )}
    </Card>
  );
}

// Preset do ramo: assistente curto, linguagem simples, códigos do
// Simples pré-selecionados. Contador confirma; produção só depois da
// homologação real.
export function FiscalPresetCard({
  presetJson,
  message,
  error,
}: {
  presetJson?: string;
  message?: string;
  error?: string;
}) {
  let preset: Record<string, unknown> = {};
  try {
    preset = presetJson ? JSON.parse(presetJson) : {};
  } catch {
    preset = {};
  }
  const applied = Boolean(preset.appliedAt);
  const check = (key: string, fallback: boolean) =>
    applied ? Boolean(preset[key]) : fallback;
  return (
    <Card className="mt-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        Padrão do ramo
      </p>
      <h2 className="display mt-1 text-xl text-ink">
        Assistência técnica + acessórios
      </h2>
      <p className="mt-1 text-sm text-muted">
        Ramo pré-selecionado para loja que conserta e vende acessório de
        celular, tablet, notebook e informática. Responda em linguagem
        simples e aplique — os códigos comuns já vêm preenchidos para o
        contador conferir.
      </p>
      {message && <p className="mt-3 rounded-xl bg-ok/10 px-3 py-2 text-sm">{message}</p>}
      {error && <p className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm">{error}</p>}
      <form action={applyFiscalPreset} className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className={labelCls}>Regime da loja (sugestão editável)</span>
            <select
              name="regime"
              defaultValue={preset.regime === "normal" ? "normal" : "simples"}
              className={inputCls}
            >
              <option value="simples">Simples Nacional</option>
              <option value="normal">Regime normal (Lucro Presumido/Real)</option>
            </select>
          </label>
          <label>
            <span className={labelCls}>Serviço principal da OS</span>
            <select
              name="serviceChoice"
              defaultValue={preset.serviceChoice === "140201" ? "140201" : "140101"}
              className={inputCls}
            >
              <option value="140101">
                14.01.01 — Conserto/manutenção de aparelhos (conserto avulso)
              </option>
              <option value="140201">
                14.02.01 — Assistência técnica
              </option>
            </select>
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["vendePecas", "Vende peças e acessórios no balcão?", true],
              ["prestaServico", "Presta serviço de conserto (OS)?", true],
              ["outroEstado", "Vende para outro estado?", false],
              ["temST", "Tem produto com substituição tributária (ST)?", false],
            ] as const
          ).map(([name, label, fallback]) => (
            <label
              key={name}
              className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-line/70 bg-paper-2/60 px-4 py-2 text-sm font-medium"
            >
              <input type="checkbox" name={name} defaultChecked={check(name, fallback)} />
              {label}
            </label>
          ))}
        </div>
        <div className="rounded-2xl bg-paper-2/70 p-4 text-sm text-muted">
          <p className="font-semibold text-ink">O que o padrão preenche (Simples)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Venda no balcão: CFOP 5102, CSOSN 102, origem nacional, unidade UN, PIS/COFINS CST 49.</li>
            <li>Produto com ST: CFOP 5405, CSOSN 500 (no cadastro do produto, pelo modelo do ramo).</li>
            <li>
              OS fatura o serviço inteiro na NFS-e (ex.: “Troca de tela
              Samsung Xxx”) — peça interna é só baixa/custo, fora da nota.
            </li>
            <li>Fora do Simples, CST e alíquota não são chutados: o contador preenche.</li>
          </ul>
        </div>
        <Button type="submit">Aplicar padrão do ramo</Button>
        {applied && (
          <p className="text-xs text-muted">
            Padrão aplicado em {dateTime(new Date(String(preset.appliedAt)))}.
            Aplicar de novo atualiza os padrões.
          </p>
        )}
      </form>
    </Card>
  );
}
