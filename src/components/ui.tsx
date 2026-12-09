import { cn } from "@/lib/utils";
import Link from "next/link";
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
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {kicker && (
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-brass">
            {kicker}
          </p>
        )}
        <h1 className="display text-2xl tracking-tight text-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p>}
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
        "rounded-2xl border border-line bg-card shadow-[0_1px_0_rgba(28,25,20,0.04)]",
        pad && "p-5",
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
    "inline-flex items-center justify-center gap-2 rounded-xl font-medium transition disabled:opacity-50",
    size === "sm" ? "h-9 px-3 text-sm" : "h-10 px-4 text-sm",
    variant === "primary" &&
      "bg-gradient-to-br from-brass to-brass-2 text-white shadow-[0_8px_24px_var(--glow)] hover:opacity-90",
    variant === "secondary" && "bg-brass text-white hover:bg-brass-2",
    variant === "ghost" && "text-ink hover:bg-paper-2",
    variant === "danger" && "bg-danger text-sidebar hover:opacity-90",
    variant === "outline" && "border border-line bg-card text-ink hover:bg-paper-2",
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

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          "h-10 w-full rounded-xl border border-line bg-sidebar px-3 text-sm text-ink outline-none ring-brass/30 placeholder:text-muted/70 focus:ring-2",
          className
        )}
        {...props}
      />
    );
  }
);

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "min-h-24 w-full rounded-xl border border-line bg-sidebar px-3 py-2 text-sm text-ink outline-none ring-brass/30 placeholder:text-muted/70 focus:ring-2",
        className
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-10 w-full rounded-xl border border-line bg-sidebar px-3 text-sm text-ink outline-none ring-brass/30 focus:ring-2",
        className
      )}
      {...props}
    />
  );
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">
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
    slate: "bg-zinc-100 text-zinc-700",
    sky: "bg-sky-50 text-sky-800",
    indigo: "bg-indigo-50 text-indigo-800",
    amber: "bg-amber-50 text-amber-900",
    orange: "bg-orange-50 text-orange-800",
    blue: "bg-blue-50 text-blue-800",
    violet: "bg-violet-50 text-violet-800",
    emerald: "bg-emerald-50 text-emerald-800",
    teal: "bg-teal-50 text-teal-800",
    rose: "bg-rose-50 text-rose-800",
    zinc: "bg-zinc-100 text-zinc-600",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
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
  return (
    <Card>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{label}</p>
      <p className={cn("display mt-2 text-3xl", tones[tone])}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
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
      <p className="display text-xl text-ink">{title}</p>
      <p className="mt-1 max-w-md text-sm text-muted">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">{children}</table>
    </div>
  );
}

export function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        "border-b border-line px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted",
        className
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={cn("border-b border-line/80 px-4 py-3 align-middle", className)}>{children}</td>;
}
