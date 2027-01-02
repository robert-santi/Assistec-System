import { cn } from "@/lib/utils";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export function PageHeader({
  kicker,
  title,
  subtitle,
  actions,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {kicker && (
          <p className="mb-1.5 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brass">
            <span className="h-1.5 w-1.5 rounded-full bg-brass shadow-[0_0_10px_var(--glow)]" />
            {kicker}
          </p>
        )}
        <h1 className="display text-[26px] leading-tight tracking-tight text-ink sm:text-[30px] sm:leading-9">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  className,
  children,
  pad = true,
}: {
  className?: string;
  children: React.ReactNode;
  pad?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative rounded-[20px] border border-line/80 bg-[linear-gradient(to_bottom,var(--card-1),var(--card-2))] shadow-[var(--card-shadow)]",
        pad && "p-5 sm:p-6",
        className
      )}
    >
      {children}
    </div>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md";
  href?: string;
};

export function Button({
  className,
  variant = "primary",
  size = "md",
  href,
  ...props
}: BtnProps) {
  const styles = cn(
    "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition duration-150 outline-none focus-visible:ring-4 focus-visible:ring-brass/25 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
    size === "sm" ? "h-9 px-3.5 text-sm" : "h-11 px-5 text-sm font-semibold",
    variant === "primary" &&
      "bg-gradient-to-br from-[var(--brass-soft)] to-brass-2 text-white shadow-[0_8px_24px_var(--glow),inset_0_1px_0_rgba(255,255,255,0.25)] hover:brightness-110",
    variant === "secondary" &&
      "bg-gradient-to-br from-brass to-brass-2 text-white shadow-[0_6px_18px_var(--glow),inset_0_1px_0_rgba(255,255,255,0.2)] hover:brightness-110",
    variant === "ghost" && "text-ink hover:bg-[var(--hover)]",
    variant === "danger" &&
      "bg-gradient-to-br from-[#ff9d9d] to-[#e85d5d] text-[#2a0d0d] shadow-[0_6px_18px_rgba(232,93,93,0.3)] hover:brightness-105",
    variant === "outline" &&
      "border border-line bg-card/70 text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:border-brass/40 hover:bg-paper-2",
    className
  );
  if (href) {
    return (
      <Link href={href} className={styles}>
        {props.children}
      </Link>
    );
  }
  return <button className={styles} {...props} />;
}

const fieldStyles =
  "w-full rounded-[14px] border border-line bg-paper-2/80 px-3.5 text-sm text-ink shadow-[inset_0_1px_2px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.03)] outline-none transition placeholder:text-muted/60 hover:border-brass/35 focus:border-brass/70 focus:bg-paper-2 focus:ring-4 focus:ring-brass/15 disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn("h-11", fieldStyles, className)} {...props} />;
  }
);

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn("min-h-24 py-3 leading-relaxed", fieldStyles, className)} {...props} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn("h-11 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2214%22 height=%2214%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%238b95a9%22 stroke-width=%222.4%22 stroke-linecap=%22round%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[position:right_0.8rem_center] bg-no-repeat pr-10", fieldStyles, className)} {...props} />;
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
      {children}
    </label>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function Badge({
  children,
  color = "slate",
}: {
  children: React.ReactNode;
  color?: string;
}) {
  const map: Record<string, string> = {
    slate: "bg-slate-400/10 text-slate-300 ring-slate-400/25",
    sky: "bg-sky-400/10 text-sky-300 ring-sky-400/25",
    indigo: "bg-indigo-400/10 text-indigo-300 ring-indigo-400/25",
    amber: "bg-amber-400/10 text-amber-300 ring-amber-400/25",
    orange: "bg-orange-400/10 text-orange-300 ring-orange-400/25",
    blue: "bg-blue-400/10 text-blue-300 ring-blue-400/25",
    violet: "bg-violet-400/10 text-violet-300 ring-violet-400/25",
    emerald: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
    teal: "bg-teal-400/10 text-teal-300 ring-teal-400/25",
    rose: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
    zinc: "bg-zinc-400/10 text-zinc-300 ring-zinc-400/25",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
        map[color] || map.slate
      )}
    >
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "ok" | "warn" | "danger" | "brass";
}) {
  const tones = {
    default: "text-ink",
    ok: "text-ok",
    warn: "text-warn",
    danger: "text-danger",
    brass: "text-brass",
  };
  const dots = {
    default: "bg-muted",
    ok: "bg-ok shadow-[0_0_10px_rgba(61,220,151,0.55)]",
    warn: "bg-warn shadow-[0_0_10px_rgba(245,197,24,0.5)]",
    danger: "bg-danger shadow-[0_0_10px_rgba(255,139,139,0.5)]",
    brass: "bg-brass shadow-[0_0_10px_var(--glow)]",
  };
  return (
    <Card className="relative overflow-hidden">
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brass/40 to-transparent" />
      <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dots[tone])} />
        {label}
      </p>
      <p className={cn("display tnum mt-2.5 text-3xl leading-none", tones[tone])}>{value}</p>
      {hint && <p className="mt-2 text-xs leading-relaxed text-muted">{hint}</p>}
    </Card>
  );
}

export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-paper-2 text-muted shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
        <Inbox size={24} strokeWidth={1.6} />
      </span>
      <p className="display text-xl text-ink">{title}</p>
      <p className="mt-1 max-w-md text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-[var(--hover)]">
        {children}
      </table>
    </div>
  );
}

export function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        "border-b border-line bg-[var(--hover)] px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted first:rounded-tl-2xl last:rounded-tr-2xl",
        className
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={cn("border-b border-line/50 px-4 py-3.5 align-middle", className)}>{children}</td>;
}

/** Linha de checklist que alterna sem rolar a tela: botão (não label +
 * checkbox sr-only — o foco no input absoluto fazia o navegador rolar
 * a página inteira pra cima e a tela ficava preta no PC real). */
export function CheckRow({
  label,
  checked,
  onToggle,
  tone = "ok",
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
  tone?: "ok" | "danger";
}) {
  const on =
    tone === "danger"
      ? "border-danger/50 bg-danger/10 font-semibold text-ink"
      : "border-ok/50 bg-ok/10 font-semibold text-ink";
  const dot = tone === "danger" ? "bg-danger text-white" : "bg-ok text-white";
  return (
    <button
      type="button"
      aria-pressed={checked}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onToggle}
      className={cn(
        "flex w-full min-w-0 items-center gap-2.5 break-words rounded-[13px] border px-3.5 py-2.5 text-left text-sm transition hover:border-brass/60",
        checked ? on : "border-line bg-white/5 text-muted"
      )}
    >
      <span
        className={cn(
          "grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs",
          checked ? dot : "border border-line"
        )}
      >
        {checked ? "✓" : ""}
      </span>
      {label}
    </button>
  );
}
