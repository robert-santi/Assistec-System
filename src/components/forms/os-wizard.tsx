"use client";

// Nova OS do modo Simples: janelas Cliente → Equipamento → Defeito/senha
// → Impressão. Voltar/avançar sem perder o preenchido; rascunho guardado
// neste computador se fechar no meio. A OS criada é a mesma do Geral.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Grid3x3,
  Printer,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { createWorkOrder } from "@/lib/actions/orders";
import { DEVICE_TYPES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { branchProfile } from "@/lib/branch";

type Customer = {
  id: string;
  name: string;
  document: string;
  phone: string | null;
  whatsapp: string | null;
};
type Device = {
  id: string;
  customerId: string;
  brand: string;
  model: string;
  type: string;
  color: string | null;
  imei: string | null;
};

type Draft = {
  step: number;
  customerId: string;
  quickName: string;
  quickPhone: string;
  deviceId: string;
  deviceType: string;
  brand: string;
  model: string;
  color: string;
  imei: string;
  accessories: string;
  issue: string;
  pin: string;
  pattern: number[];
  printFormat: "a4" | "80" | "58";
};

const EMPTY: Draft = {
  step: 0,
  customerId: "",
  quickName: "",
  quickPhone: "",
  deviceId: "",
  deviceType: "CELULAR",
  brand: "",
  model: "",
  color: "",
  imei: "",
  accessories: "",
  issue: "",
  pin: "",
  pattern: [],
  printFormat: "a4",
};


const glass =
  "rounded-3xl border border-white/10 bg-[linear-gradient(150deg,color-mix(in_srgb,var(--card-1)_80%,transparent),color-mix(in_srgb,var(--card-2)_90%,transparent))] shadow-[0_18px_44px_rgba(0,0,0,0.32),inset_0_1px_0_rgba(255,255,255,0.07)] backdrop-blur-md";
const inputCls =
  "h-14 w-full rounded-2xl border border-line bg-paper-2/80 px-4 text-base text-ink outline-none transition placeholder:text-muted/60 focus:border-brass/60 focus:ring-4 focus:ring-brass/15";
const labelCls = "mb-1.5 block text-sm font-semibold text-ink";

export function OsWizard({
  customers,
  devices,
  userId,
  branch,
}: {
  customers: Customer[];
  devices: Device[];
  userId: string;
  branch?: string;
}) {
  const profile = branchProfile(branch);
  const pet = profile.id === "PETSHOP";
  const STEPS = [
    profile.customerSingular,
    profile.deviceSingular,
    profile.features.devicePassword ? "Defeito e senha" : profile.defectLabel,
    "Impressão",
  ];
  const brandLabel = pet ? "Nome do pet" : profile.id === "SERRALHERIA" ? "Local" : profile.id === "FERRAGEM" ? "Item" : "Marca";
  const modelLabel = pet ? "Raça / porte" : profile.id === "ASSISTENCIA" ? "Modelo" : "Medidas / detalhes";
  const draftKey = `assistec-os-simples-rascunho-${userId}`;
  const [d, setD] = useState<Draft>(EMPTY);
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState(false);
  const [error, setError] = useState("");
  const [restored, setRestored] = useState(false);
  const [patternOpen, setPatternOpen] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    // Rascunho mora no localStorage (sistema externo): ler na montagem
    // e hidratar o estado é a sincronização certa aqui.
    try {
      const raw = localStorage.getItem(draftKey);
      const savedPrint = localStorage.getItem("assistec-print-format");
      if (raw) {
        const parsed = { ...EMPTY, ...(JSON.parse(raw) as Partial<Draft>) };
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setD(parsed);
        setQuick(!parsed.customerId && Boolean(parsed.quickName));
        if (parsed.quickName || parsed.customerId || parsed.issue) setRestored(true);
      } else if (savedPrint === "80" || savedPrint === "58" || savedPrint === "a4") {
        setD((v) => ({ ...v, printFormat: savedPrint }));
      }
    } catch {
      /* rascunho ilegível: começa do zero */
    }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(d));
      localStorage.setItem("assistec-print-format", d.printFormat);
    } catch {
      /* sem localStorage: vale só nesta tela */
    }
  }, [d, draftKey]);

  const set = (patch: Partial<Draft>) => {
    setError("");
    setD((v) => ({ ...v, ...patch }));
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    if (!q) return customers.slice(0, 6);
    return customers
      .filter((c) => {
        if (c.name.toLowerCase().includes(q)) return true;
        if (!digits) return false;
        return [c.phone, c.whatsapp, c.document].some((v) =>
          (v || "").replace(/\D/g, "").includes(digits)
        );
      })
      .slice(0, 8);
  }, [customers, query]);

  const customer = customers.find((c) => c.id === d.customerId);
  const customerDevices = devices.filter((x) => x.customerId === d.customerId);
  const device = devices.find((x) => x.id === d.deviceId);
  const newDevice = quick || !d.deviceId;
  const unlock = d.pattern.length
    ? `PADRAO:${d.pattern.join("-")}`
    : d.pin.trim();

  const validate = (step: number): string => {
    if (step === 0) {
      if (quick) {
        if (!d.quickName.trim()) return `Informe o nome do ${profile.customerSingular.toLowerCase()}.`;
        if (d.quickPhone.replace(/\D/g, "").length < 8)
          return `Informe o telefone/WhatsApp do ${profile.customerSingular.toLowerCase()}.`;
        return "";
      }
      return d.customerId ? "" : `Escolha um ${profile.customerSingular.toLowerCase()} ou cadastre rápido (nome + telefone).`;
    }
    if (step === 1) {
      if (!newDevice) return "";
      if (!d.brand.trim() || !d.model.trim())
        return `Informe ${brandLabel.toLowerCase()} e ${modelLabel.toLowerCase()}.`;
      return "";
    }
    if (step === 2) {
      return d.issue.trim() ? "" : `Preencha: ${profile.defectLabel.toLowerCase()}.`;
    }
    return "";
  };

  const next = () => {
    const problem = validate(d.step);
    if (problem) {
      setError(problem);
      return;
    }
    set({ step: Math.min(3, d.step + 1) });
  };

  const discard = () => {
    try {
      localStorage.removeItem(draftKey);
    } catch { /* ignore */ }
    setD({ ...EMPTY, printFormat: d.printFormat });
    setQuick(false);
    setRestored(false);
    setQuery("");
  };

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
            {profile.newOsLabel} · Simples
          </p>
          <h1 className="display mt-1 text-3xl text-ink">{STEPS[d.step]}</h1>
        </div>
        <Link
          href="/os"
          className="flex h-11 items-center gap-1.5 rounded-2xl border border-line bg-card/70 px-4 text-sm font-semibold text-muted transition hover:text-ink"
          title="Fechar (o rascunho fica guardado)"
        >
          <X size={16} /> Fechar
        </Link>
      </div>

      <ol className="mb-5 grid grid-cols-4 gap-2" aria-label={`Passos: ${profile.newOsLabel}`}>
        {STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              disabled={i > d.step}
              onClick={() => i < d.step && set({ step: i })}
              className={cn(
                "flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl border px-2 text-center text-xs font-bold transition sm:text-sm",
                i === d.step
                  ? "border-transparent bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow)]"
                  : i < d.step
                    ? "border-brass/40 bg-brass/10 text-ink"
                    : "border-line/70 bg-card/50 text-muted"
              )}
            >
              {i < d.step ? <Check size={15} /> : <span>{i + 1}.</span>}
              <span className="hidden sm:inline">{label}</span>
            </button>
          </li>
        ))}
      </ol>

      {restored && (
        <p className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          Rascunho restaurado de onde você parou.
          <button type="button" onClick={discard} className="font-bold underline">
            Descartar e começar do zero
          </button>
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <form
        action={createWorkOrder}
        onSubmit={() => {
          try {
            localStorage.removeItem(draftKey);
          } catch { /* ignore */ }
        }}
      >
        <input type="hidden" name="customerId" value={quick ? "__new__" : d.customerId} />
        <input type="hidden" name="quickCustomer" value={quick ? "1" : ""} />
        <input type="hidden" name="newCustomerName" value={d.quickName} />
        <input type="hidden" name="newCustomerPhone" value={d.quickPhone} />
        <input type="hidden" name="deviceId" value={newDevice ? "__new__" : d.deviceId} />
        <input type="hidden" name="newDeviceType" value={d.deviceType} />
        <input type="hidden" name="newDeviceBrand" value={d.brand} />
        <input type="hidden" name="newDeviceModel" value={d.model} />
        <input type="hidden" name="newDeviceColor" value={d.color} />
        <input type="hidden" name="newDeviceImei" value={d.imei} />
        <input type="hidden" name="accessoriesIn" value={d.accessories} />
        <input type="hidden" name="reportedIssue" value={d.issue} />
        <input type="hidden" name="deviceUnlock" value={unlock} />
        <input type="hidden" name="printFormat" value={d.printFormat} />

        <section className={`${glass} p-5 sm:p-7`}>
          {d.step === 0 && (
            <div className="space-y-4">
              {!quick ? (
                <>
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-busca">
                      {`Buscar ${profile.customerSingular.toLowerCase()} por nome, telefone ou CPF`}
                    </label>
                    <div className="relative">
                      <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" size={18} />
                      <input
                        id="os-wizard-busca"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Digite para buscar…"
                        className={`${inputCls} pl-11`}
                        autoComplete="off"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    {results.length === 0 && (
                      <p className="rounded-2xl bg-paper-2/70 px-4 py-3 text-sm text-muted">
                        Nenhum {profile.customerSingular.toLowerCase()} encontrado. Cadastre rápido abaixo — nome
                        e telefone bastam.
                      </p>
                    )}
                    {results.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => set({ customerId: c.id, deviceId: "" })}
                        aria-pressed={d.customerId === c.id}
                        className={cn(
                          "flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition",
                          d.customerId === c.id
                            ? "border-brass/60 bg-brass/15"
                            : "border-line/70 bg-paper-2/60 hover:border-brass/35"
                        )}
                      >
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brass/20 font-bold text-brass">
                          {c.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-base font-semibold text-ink">
                            {c.name}
                          </span>
                          <span className="block truncate text-sm text-muted">
                            {c.whatsapp || c.phone || "sem telefone"}
                          </span>
                        </span>
                        {d.customerId === c.id && <Check className="ml-auto text-brass" />}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuick(true);
                      set({ customerId: "", deviceId: "" });
                    }}
                    className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-brass/50 text-base font-bold text-brass transition hover:bg-brass/10"
                  >
                    <UserPlus size={19} /> {profile.customerSingular} novo — cadastro rápido
                  </button>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">
                    Cadastro rápido: só nome e telefone. O resto completa
                    depois, na ficha do {profile.customerSingular.toLowerCase()}.
                  </p>
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-nome">Nome do {profile.customerSingular.toLowerCase()}</label>
                    <input
                      id="os-wizard-nome"
                      value={d.quickName}
                      onChange={(e) => set({ quickName: e.target.value })}
                      placeholder="Nome completo"
                      className={inputCls}
                      autoComplete="off"
                    />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-fone">Telefone / WhatsApp</label>
                    <input
                      id="os-wizard-fone"
                      value={d.quickPhone}
                      onChange={(e) => set({ quickPhone: e.target.value })}
                      placeholder="(51) 9xxxx-xxxx"
                      inputMode="tel"
                      className={inputCls}
                      autoComplete="off"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuick(false)}
                    className="text-sm font-semibold text-brass underline"
                  >
                    Voltar para a busca de {profile.customerSingular.toLowerCase()}
                  </button>
                </>
              )}
            </div>
          )}

          {d.step === 1 && (
            <div className="space-y-4">
              {!quick && customerDevices.length > 0 && (
                <div className="space-y-2">
                  <p className={labelCls}>{profile.deviceLabel} de {customer?.name}</p>
                  {customerDevices.map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      onClick={() => set({ deviceId: x.id })}
                      aria-pressed={d.deviceId === x.id}
                      className={cn(
                        "flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition",
                        d.deviceId === x.id
                          ? "border-brass/60 bg-brass/15"
                          : "border-line/70 bg-paper-2/60 hover:border-brass/35"
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold text-ink">
                          {x.brand} {x.model}
                        </span>
                        <span className="block truncate text-sm text-muted">
                          {DEVICE_TYPES[x.type as keyof typeof DEVICE_TYPES] || x.type}
                          {x.color ? ` · ${x.color}` : ""}
                          {profile.features.imei && x.imei ? ` · IMEI ${x.imei}` : ""}
                        </span>
                      </span>
                      {d.deviceId === x.id && <Check className="ml-auto text-brass" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => set({ deviceId: "" })}
                    className={cn(
                      "min-h-12 w-full rounded-2xl border border-dashed text-sm font-bold transition",
                      newDevice
                        ? "border-brass/60 bg-brass/10 text-brass"
                        : "border-line text-muted hover:text-ink"
                    )}
                  >
                    + Outro {profile.deviceSingular.toLowerCase()} (preencher abaixo)
                  </button>
                </div>
              )}
              {newDevice && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {profile.features.deviceCondition && (
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-tipo">Tipo</label>
                    <select
                      id="os-wizard-tipo"
                      value={d.deviceType}
                      onChange={(e) => set({ deviceType: e.target.value })}
                      className={inputCls}
                    >
                      {Object.entries(DEVICE_TYPES).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  )}
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-cor">{pet ? "Cor do pelo" : "Cor"}</label>
                    <input id="os-wizard-cor" value={d.color}
                      onChange={(e) => set({ color: e.target.value })} className={inputCls} autoComplete="off" />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-marca">{brandLabel}</label>
                    <input id="os-wizard-marca" value={d.brand}
                      onChange={(e) => set({ brand: e.target.value })}
                      placeholder={profile.id === "ASSISTENCIA" ? "Apple, Samsung…" : ""} className={inputCls} autoComplete="off" />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="os-wizard-modelo">{modelLabel}</label>
                    <input id="os-wizard-modelo" value={d.model}
                      onChange={(e) => set({ model: e.target.value })}
                      placeholder={profile.id === "ASSISTENCIA" ? "iPhone 13, Galaxy S21…" : ""} className={inputCls} autoComplete="off" />
                  </div>
                  {profile.features.imei && (
                  <div className="sm:col-span-2">
                    <label className={labelCls} htmlFor="os-wizard-imei">IMEI / nº de série (opcional)</label>
                    <input id="os-wizard-imei" value={d.imei}
                      onChange={(e) => set({ imei: e.target.value })} className={inputCls} autoComplete="off" />
                  </div>
                  )}
                </div>
              )}
              <div>
                <label className={labelCls} htmlFor="os-wizard-acessorios">
                  {profile.id === "ASSISTENCIA" ? "Acessórios que vieram junto" : "Itens que vieram junto"}
                </label>
                <input id="os-wizard-acessorios" value={d.accessories}
                  onChange={(e) => set({ accessories: e.target.value })}
                  placeholder={profile.id === "ASSISTENCIA" ? "Capa, chip, carregador…" : ""} className={inputCls} autoComplete="off" />
              </div>
            </div>
          )}

          {d.step === 2 && (
            <div className="space-y-5">
              <div>
                <label className={labelCls} htmlFor="os-wizard-defeito">
                  {profile.defectLabel}
                </label>
                <textarea
                  id="os-wizard-defeito"
                  value={d.issue}
                  onChange={(e) => set({ issue: e.target.value })}
                  placeholder={profile.defectPlaceholder}
                  rows={4}
                  className="w-full rounded-2xl border border-line bg-paper-2/80 px-4 py-3 text-base text-ink outline-none transition placeholder:text-muted/60 focus:border-brass/60 focus:ring-4 focus:ring-brass/15"
                />
              </div>
              {profile.features.devicePassword && (
              <div>
                <label className={labelCls} htmlFor="os-wizard-senha">
                  Senha do aparelho (opcional, só interna)
                </label>
                <div className="flex gap-2">
                  <input
                    id="os-wizard-senha"
                    value={d.pattern.length ? "" : d.pin}
                    onChange={(e) => set({ pin: e.target.value.replace(/[^\d]/g, ""), pattern: [] })}
                    placeholder={d.pattern.length ? "Padrão de bolinhas gravado" : "Senha numérica"}
                    inputMode="numeric"
                    autoComplete="off"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => setPatternOpen(true)}
                    className={cn(
                      "flex h-14 shrink-0 items-center gap-2 rounded-2xl border px-4 text-sm font-bold transition",
                      d.pattern.length
                        ? "border-brass/60 bg-brass/15 text-ink"
                        : "border-line bg-paper-2/80 text-ink hover:border-brass/40"
                    )}
                  >
                    <Grid3x3 size={18} /> Padrão
                  </button>
                </div>
                <p className="mt-2 text-sm text-muted">
                  A senha fica só dentro do programa, para o técnico testar o
                  aparelho. Nunca sai na impressão nem no link do cliente.
                  {d.pattern.length > 0 && (
                    <>
                      {" "}Padrão: {d.pattern.join(" → ")}.{" "}
                      <button type="button" className="font-semibold text-brass underline"
                        onClick={() => set({ pattern: [] })}>
                        Apagar padrão
                      </button>
                    </>
                  )}
                </p>
              </div>
              )}
            </div>
          )}

          {d.step === 3 && (
            <div className="space-y-5">
              <dl className="space-y-2 rounded-2xl bg-paper-2/70 p-4 text-base">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">{profile.customerSingular}</dt>
                  <dd className="text-right font-semibold text-ink">
                    {quick ? d.quickName : customer?.name}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">{profile.deviceSingular}</dt>
                  <dd className="text-right font-semibold text-ink">
                    {newDevice ? `${d.brand} ${d.model}` : `${device?.brand} ${device?.model}`}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">{profile.defectLabel}</dt>
                  <dd className="max-w-[60%] text-right font-semibold text-ink">{d.issue}</dd>
                </div>
              </dl>
              <div>
                <p className={labelCls}>Imprimir o {profile.osSingular.toLowerCase()} em</p>
                <div className="grid grid-cols-3 gap-2" role="group" aria-label="Formato de impressão">
                  {([
                    ["a4", "A4", "Folha"],
                    ["80", "80mm", "Cupom"],
                    ["58", "58mm", "Cupom"],
                  ] as const).map(([value, label, hint]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={d.printFormat === value}
                      onClick={() => set({ printFormat: value })}
                      className={cn(
                        "min-h-20 rounded-2xl border px-3 py-3 transition",
                        d.printFormat === value
                          ? "border-transparent bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_10px_28px_var(--glow)]"
                          : "border-line bg-paper-2/70 text-ink hover:border-brass/40"
                      )}
                    >
                      <Printer className="mx-auto" size={20} />
                      <span className="mt-1 block text-lg font-bold">{label}</span>
                      <span className={cn("block text-xs", d.printFormat === value ? "text-white/80" : "text-muted")}>
                        {hint}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-sm text-muted">
                  A última escolha fica lembrada para o próximo {profile.osSingular.toLowerCase()}.
                </p>
              </div>
            </div>
          )}
        </section>

        <div className="mt-5 flex gap-3">
          {d.step > 0 && (
            <button
              type="button"
              onClick={() => set({ step: d.step - 1 })}
              className="flex h-14 items-center gap-2 rounded-2xl border border-line bg-card/80 px-6 text-base font-bold text-ink transition hover:border-brass/40"
            >
              <ArrowLeft size={18} /> Voltar
            </button>
          )}
          {d.step < 3 ? (
            <button
              type="button"
              onClick={next}
              className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-base font-bold text-white shadow-[0_12px_32px_var(--glow)] transition hover:brightness-110"
            >
              Avançar <ArrowRight size={18} />
            </button>
          ) : (
            <>
              <button
                type="submit"
                name="afterCreate"
                value="print"
                className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-base font-bold text-white shadow-[0_12px_32px_var(--glow)] transition hover:brightness-110"
              >
                <Printer size={18} /> Salvar e imprimir
              </button>
              <button
                type="submit"
                name="afterCreate"
                value="open"
                className="flex h-14 items-center justify-center rounded-2xl border border-line bg-card/80 px-6 text-base font-bold text-ink transition hover:border-brass/40"
              >
                Só salvar
              </button>
            </>
          )}
        </div>
      </form>

      {patternOpen && (
        <PatternPad
          initial={d.pattern}
          onClose={() => setPatternOpen(false)}
          onConfirm={(pattern) => {
            set({ pattern, pin: "" });
            setPatternOpen(false);
          }}
        />
      )}
    </div>
  );
}

// Grade 3x3 de bolinhas: clique na ordem ou arraste sobre elas.
function PatternPad({
  initial,
  onClose,
  onConfirm,
}: {
  initial: number[];
  onClose: () => void;
  onConfirm: (pattern: number[]) => void;
}) {
  const [pattern, setPattern] = useState<number[]>(initial);
  const drawing = useRef(false);

  const add = (n: number) =>
    setPattern((p) => (p.includes(n) ? p : [...p, n]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Senha padrão de bolinhas"
    >
      <div className={`${glass} w-full max-w-sm p-6 text-center`}>
        <h2 className="display text-xl text-ink">Padrão de desbloqueio</h2>
        <p className="mt-1 text-sm text-muted">
          Clique nas bolinhas na ordem, ou arraste sobre elas. Só interna —
          nunca imprime.
        </p>
        <div
          className="mx-auto mt-5 grid w-60 grid-cols-3 gap-4"
          onPointerUp={() => (drawing.current = false)}
          onPointerLeave={() => (drawing.current = false)}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
            const idx = pattern.indexOf(n);
            return (
              <button
                key={n}
                type="button"
                aria-label={`Bolinha ${n}`}
                aria-pressed={idx >= 0}
                onPointerDown={() => {
                  drawing.current = true;
                  add(n);
                }}
                onPointerEnter={() => {
                  if (drawing.current) add(n);
                }}
                onClick={() => add(n)}
                className={cn(
                  "flex size-16 items-center justify-center rounded-full border-2 text-base font-bold transition",
                  idx >= 0
                    ? "border-transparent bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow)]"
                    : "border-line bg-paper-2/80 text-muted hover:border-brass/50 hover:text-ink"
                )}
              >
                {idx >= 0 ? idx + 1 : "·"}
              </button>
            );
          })}
        </div>
        <p className="mt-4 min-h-5 text-sm text-muted">
          {pattern.length ? `Ordem: ${pattern.join(" → ")}` : "Nenhuma bolinha ainda."}
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setPattern([])}
            className="h-12 flex-1 rounded-2xl border border-line text-sm font-bold text-ink transition hover:border-brass/40"
          >
            Limpar
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-12 flex-1 rounded-2xl border border-line text-sm font-bold text-muted transition hover:text-ink"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={pattern.length < 2}
            onClick={() => onConfirm(pattern)}
            className="h-12 flex-1 rounded-2xl bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-sm font-bold text-white transition enabled:hover:brightness-110 disabled:opacity-40"
          >
            Usar padrão
          </button>
        </div>
      </div>
    </div>
  );
}
