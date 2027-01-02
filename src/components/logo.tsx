export function Logo({ compact = false }: { compact?: boolean; light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-transparente.png"
        alt="Assistec System"
        width={48}
        height={48}
        className="h-12 w-12 shrink-0 bg-transparent object-contain"
      />
      {!compact && (
        <div className="leading-tight">
          <p className={`text-[13px] font-extrabold tracking-[0.04em] text-ink`}>
            ASSISTEC SYSTEM
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            Gestão Completa para sua Empresa
          </p>
        </div>
      )}
    </div>
  );
}
