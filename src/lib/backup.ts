import fs from "fs";
import path from "path";
import { dataDir } from "./license";
import { writePrivateFileSync } from "./secure-file";
import { prisma } from "./prisma";

// Backup do banco SQLite. A cópia manual usa VACUUM INTO (consistente mesmo
// com o programa aberto); a cópia diária e a restauração são feitas pelo
// processo principal (desktop/main.js) com o servidor parado.
// Configuração em <pasta de dados>/backup-config.json — o main.js lê o mesmo
// arquivo, por isso o formato é compartilhado entre os dois lados.

export type BackupConfig = {
  dir?: string;
  lastBackupAt?: string;
  lastError?: string;
};

export type BackupInfo = {
  name: string;
  path: string;
  size: number;
  modifiedAt: string;
};

const BACKUP_RE = /^assistec-backup-\d{8}-\d{6}\.db$/;
export const BACKUP_KEEP = 14;

function configPath() {
  return path.join(dataDir(), "backup-config.json");
}

export function readBackupConfig(): BackupConfig {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8")) as BackupConfig;
  } catch {
    return {};
  }
}

export function writeBackupConfig(patch: BackupConfig) {
  const next = { ...readBackupConfig(), ...patch };
  fs.mkdirSync(dataDir(), { recursive: true });
  writePrivateFileSync(configPath(), JSON.stringify(next, null, 2));
  return next;
}

export function backupDir() {
  const cfg = readBackupConfig();
  return cfg.dir?.trim() ? cfg.dir.trim() : path.join(dataDir(), "backups");
}

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function listBackups(): BackupInfo[] {
  const dir = backupDir();
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => BACKUP_RE.test(name))
      .map((name) => {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        return { name, path: full, size: st.size, modifiedAt: st.mtime.toISOString() };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  } catch {
    return [];
  }
}

export function pruneBackups() {
  const all = listBackups();
  for (const old of all.slice(BACKUP_KEEP)) {
    try {
      fs.unlinkSync(old.path);
    } catch {
      /* arquivo travado não pode quebrar o backup */
    }
  }
}

export async function createBackupNow(): Promise<BackupInfo> {
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  const name = `assistec-backup-${stamp()}.db`;
  const target = path.join(dir, name);
  // VACUUM INTO exige caminho literal; escapa aspas simples dobrando.
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  writeBackupConfig({ lastBackupAt: new Date().toISOString(), lastError: "" });
  pruneBackups();
  const st = fs.statSync(target);
  return { name, path: target, size: st.size, modifiedAt: st.mtime.toISOString() };
}

export const CURRENT_SCHEMA_VERSION = 3;

// PRAGMA user_version fica no cabeçalho SQLite (offset 60, big-endian).
export function backupSchemaVersion(filePath: string) {
  try {
    const fd = fs.openSync(filePath, "r");
    const head = Buffer.alloc(64);
    fs.readSync(fd, head, 0, 64, 0);
    fs.closeSync(fd);
    if (!head.toString("utf8", 0, 16).startsWith("SQLite format 3")) return null;
    return head.readUInt32BE(60);
  } catch {
    return null;
  }
}

export function isValidBackupFile(filePath: string) {
  try {
    const fd = fs.openSync(filePath, "r");
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    return head.toString("utf8").startsWith("SQLite format 3");
  } catch {
    return false;
  }
}

// Registra o pedido de restauração; quem troca o arquivo é o processo
// principal, com o servidor parado, antes de subir de novo (ver main.js).
export function requestRestore(backupPath: string) {
  const dir = backupDir();
  const resolved = path.resolve(backupPath);
  if (!resolved.startsWith(path.resolve(dir) + path.sep) || !BACKUP_RE.test(path.basename(resolved))) {
    throw new Error("Backup inválido.");
  }
  if (!isValidBackupFile(resolved)) {
    throw new Error("Este arquivo não é um backup válido do Assistec System.");
  }
  const version = backupSchemaVersion(resolved);
  if (version !== null && version > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      "Este backup é de uma versão mais nova do Assistec System. Atualize o programa antes de restaurar."
    );
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir(), "restore-pending.json"),
    JSON.stringify({ source: resolved, requestedAt: new Date().toISOString() }, null, 2)
  );
}
