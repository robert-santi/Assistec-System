import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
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

export type BackupKind = "backup" | "pre-restore" | "pre-migracao";

export type BackupInfo = {
  name: string;
  path: string;
  size: number;
  modifiedAt: string;
  kind: BackupKind;
};

// Restauráveis: backup normal + cópias de segurança que o programa faz
// sozinho (antes de restaurar e antes de migrar). Elas existem no disco
// e precisam aparecer na tela — são a rede de segurança do restore.
const RESTORABLE_RE =
  /^assistec-(backup|pre-restore|pre-migracao)-\d{8}-\d{6}\.db$/;

function backupKind(name: string): BackupKind {
  if (name.startsWith("assistec-pre-restore-")) return "pre-restore";
  if (name.startsWith("assistec-pre-migracao-")) return "pre-migracao";
  return "backup";
}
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
  // A cópia pré-migração nasce em <pasta de dados>/backups (init-db.cjs),
  // mesmo com pasta de backup personalizada — olhar as duas, sem
  // duplicar quando são a mesma.
  const dirs = [...new Set([backupDir(), path.join(dataDir(), "backups")])];
  const seen = new Set<string>();
  const all: BackupInfo[] = [];
  for (const dir of dirs) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!RESTORABLE_RE.test(name)) continue;
      const full = path.join(dir, name);
      const resolved = path.resolve(full);
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      try {
        const st = fs.statSync(full);
        if (!st.isFile()) continue;
        all.push({
          name,
          path: full,
          size: st.size,
          modifiedAt: st.mtime.toISOString(),
          kind: backupKind(name),
        });
      } catch {
        /* arquivo sumiu no meio da listagem */
      }
    }
  }
  return all.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export function pruneBackups() {
  // Só backup normal entra na poda dos últimos 14: cópia pré-restore/
  // pré-migração é rede de segurança e nunca some sozinha por aqui.
  const all = listBackups().filter((b) => b.kind === "backup");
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
  return {
    name,
    path: target,
    size: st.size,
    modifiedAt: st.mtime.toISOString(),
    kind: "backup" as const,
  };
}

export const CURRENT_SCHEMA_VERSION = 8;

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

// Tabelas que todo banco do Assistec tem desde as primeiras versões.
// SQLite de outro programa (renomeado) não passa daqui.
const ESSENTIAL_TABLES = ["User", "Customer", "WorkOrder", "Product"];

/**
 * Confere o arquivo candidato a restore de verdade: abre uma CÓPIA
 * temporária (nunca o original, para não checkpointar/alterar o backup)
 * e roda PRAGMA integrity_check + tabelas essenciais. Arquivo truncado
 * ou SQLite estranho é recusado aqui, antes de qualquer troca — o
 * banco atual fica intacto. O processo principal (desktop/main.js)
 * repete a mesma checagem na hora da troca; manter as duas em sincronia.
 *
 * Se o runtime não tiver node:sqlite (não é o caso do Electron atual),
 * devolve ok para não travar a recuperação: a checagem de cabeçalho/
 * versão continua valendo e o main.js confere de novo.
 */
export function validateBackupDatabase(filePath: string): {
  ok: boolean;
  reason?: string;
} {
  let DatabaseSync: typeof import("node:sqlite").DatabaseSync;
  try {
    DatabaseSync = createRequire(import.meta.url)("node:sqlite").DatabaseSync;
  } catch {
    return { ok: true };
  }
  let tmpDir = "";
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "assistec-restore-check-"));
    const copy = path.join(tmpDir, "candidate.db");
    fs.copyFileSync(filePath, copy);
    // WAL ao lado faz parte do banco (cópia diária/pré-restore): vai
    // junto para a conferência enxergar os dados mais recentes.
    if (fs.existsSync(filePath + "-wal")) {
      fs.copyFileSync(filePath + "-wal", copy + "-wal");
    }
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      const row = db.prepare("PRAGMA integrity_check").get() as
        | Record<string, unknown>
        | undefined;
      const result = row ? String(Object.values(row)[0]) : "";
      if (result !== "ok") {
        return {
          ok: false,
          reason:
            "Este arquivo de backup está danificado (falhou na conferência de integridade). Escolha outro backup — os dados atuais não foram alterados.",
        };
      }
      const tables = new Set(
        (
          db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
            .all() as Array<{ name: string }>
        ).map((t) => t.name)
      );
      if (!ESSENTIAL_TABLES.every((t) => tables.has(t))) {
        return {
          ok: false,
          reason:
            "Este arquivo não é um backup do Assistec System (faltam as tabelas do programa). Escolha outro backup — os dados atuais não foram alterados.",
        };
      }
      return { ok: true };
    } finally {
      db.close();
    }
  } catch {
    return {
      ok: false,
      reason:
        "Não foi possível abrir este arquivo de backup para conferir (ele pode estar truncado ou danificado). Escolha outro backup — os dados atuais não foram alterados.",
    };
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        /* temporário esquecido não pode quebrar o restore */
      }
    }
  }
}

// Registra o pedido de restauração; quem troca o arquivo é o processo
// principal, com o servidor parado, antes de subir de novo (ver main.js).
export function requestRestore(backupPath: string) {
  // Aceita backup normal e cópias de segurança (pré-restore/
  // pré-migração), na pasta configurada ou na pasta padrão.
  const allowedDirs = [
    path.resolve(backupDir()),
    path.resolve(path.join(dataDir(), "backups")),
  ];
  const resolved = path.resolve(backupPath);
  const insideAllowed = allowedDirs.some((dir) =>
    resolved.startsWith(dir + path.sep)
  );
  if (!insideAllowed || !RESTORABLE_RE.test(path.basename(resolved))) {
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
  const check = validateBackupDatabase(resolved);
  if (!check.ok) {
    throw new Error(check.reason || "Este arquivo de backup não passou na conferência.");
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir(), "restore-pending.json"),
    JSON.stringify({ source: resolved, requestedAt: new Date().toISOString() }, null, 2)
  );
}
