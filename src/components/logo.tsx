export function Logo({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/icon.png"
        alt="Assistec System"
        width={48}
        height={48}
        className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-[#2b8fff]/50"
      />
      {!compact && (
        <div className="leading-tight">
          <p className={`text-[13px] font-extrabold tracking-[0.04em] ${light ? "text-ink" : "text-white"}`}>
            ASSISTEC SYSTEM
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
            Gestão para assistências
          </p>
        </div>
      )}
    </div>
  );
}
