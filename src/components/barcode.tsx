// Prévia do código de barras na tela; os módulos (EAN-13/Code128)
// vivem em src/lib/barcode.ts e são os mesmos desenhados no PDF.
import { barcodeModules } from "@/lib/barcode";

export { barcodeModules, isValidEan13 } from "@/lib/barcode";

/** Barras em SVG que ocupam a largura dada; o número vai embaixo (quem chama). */
export function Barcode({
  code,
  heightMm = 10,
  className,
}: {
  code: string;
  heightMm?: number;
  className?: string;
}) {
  const { modules, format } = barcodeModules(code);
  const quiet = 8; // zona de silêncio nas laterais
  const width = modules.length + quiet * 2;
  const bars: React.ReactNode[] = [];
  let run = 0;
  for (let i = 0; i <= modules.length; i++) {
    if (modules[i] === "1") {
      run++;
    } else if (run > 0) {
      bars.push(
        <rect key={i} x={quiet + i - run} y={0} width={run} height={100} fill="#000" />
      );
      run = 0;
    }
  }
  return (
    <svg
      viewBox={`0 0 ${width} 100`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Código de barras ${format} ${code}`}
      className={className}
      style={{ width: "100%", height: `${heightMm}mm`, display: "block" }}
    >
      <rect x={0} y={0} width={width} height={100} fill="#fff" />
      {bars}
    </svg>
  );
}
