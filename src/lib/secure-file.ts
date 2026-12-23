import fs from "fs";

// Grava arquivo local com segredo (chave de licença, id do dispositivo,
// config com senha) com permissão restrita ao dono (0600) onde o sistema
// suporta. No Windows o chmod é praticamente ignorado pelo Node (só o
// bit de somente-leitura), então não quebra nada lá — a pasta de dados
// do usuário já é privada por padrão. Nunca lança por causa da permissão.
export function writePrivateFileSync(file: string, content: string) {
  fs.writeFileSync(file, content, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* permissão é reforço, não pode travar a gravação */
  }
}
