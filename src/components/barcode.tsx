// Código de barras de verdade para a etiqueta (pedido do Robert,
// 2026-12-20: antes saía só o número digitado, sem as barras).
// EAN-13 quando o código é um EAN-13 válido (13 dígitos + dígito
// verificador); senão Code 128 (conjunto B), que aceita SKU alfanumérico.
// Sem biblioteca nova: as tabelas de codificação são as oficiais.

const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const EAN_R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

function ean13Modules(code: string): string {
  const parity = EAN_PARITY[Number(code[0])];
  let out = "101";
  for (let i = 1; i <= 6; i++) {
    const d = Number(code[i]);
    out += parity[i - 1] === "L" ? EAN_L[d] : EAN_G[d];
  }
  out += "01010";
  for (let i = 7; i <= 12; i++) out += EAN_R[Number(code[i])];
  return out + "101";
}

// Code 128: larguras barra/espaço por valor (0–106), tabela oficial.
const CODE128_WIDTHS =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 " +
  "221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 " +
  "221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 " +
  "231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 " +
  "231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 " +
  "112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 " +
  "114131 311141 411131 211412 211214 211232 2331112";

function code128Modules(text: string): string {
  const widths = CODE128_WIDTHS.split(" ");
  const values: number[] = [104]; // Start B
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    values.push(code >= 32 && code <= 126 ? code - 32 : 0);
  }
  let checksum = values[0];
  for (let i = 1; i < values.length; i++) checksum += values[i] * i;
  values.push(checksum % 103, 106); // dígito verificador + Stop
  let out = "";
  for (const v of values) {
    const pattern = widths[v];
    for (let i = 0; i < pattern.length; i++) {
      out += (i % 2 === 0 ? "1" : "0").repeat(Number(pattern[i]));
    }
  }
  return out;
}

export function barcodeModules(code: string): { modules: string; format: "EAN-13" | "Code 128" } {
  const clean = code.trim();
  if (isValidEan13(clean)) return { modules: ean13Modules(clean), format: "EAN-13" };
  return { modules: code128Modules(clean || "0"), format: "Code 128" };
}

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
