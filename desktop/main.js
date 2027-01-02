// Processo principal do Assistec System Desktop (Windows).
// Sobe o servidor Next (output standalone) numa porta local, abre a janela
// do app e cuida da atualização automática (electron-updater / GitHub Releases).
const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const log = require("electron-log");
const path = require("path");
const fs = require("fs");
const http = require("http");
const net = require("net");
const crypto = require("crypto");
const os = require("os");
const { spawn, execFileSync } = require("child_process");
const { cleanUpdateItems } = require("./update-notes");

log.transports.file.level = "info";
autoUpdater.logger = log;
autoUpdater.autoDownload = false; // só baixa depois que o cliente aceitar
autoUpdater.autoInstallOnAppQuit = false;

const isPackaged = app.isPackaged;

// Em ambiente root (ex.: testes em container/VM), o Chromium exige --no-sandbox.
if (typeof process.getuid === "function" && process.getuid() === 0) {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu");
}
const appDir = isPackaged
  ? path.join(process.resourcesPath, "app.asar.unpacked")
  : path.join(__dirname, "..");
const standaloneDir = path.join(appDir, ".next", "standalone");
const updateConfigPath = isPackaged
  ? path.join(process.resourcesPath, "app.asar", "desktop", "update.json")
  : path.join(__dirname, "update.json");

let mainWindow = null;

// Overlay da barra de título (minimizar/maximizar/fechar nativos) nas cores
// de cada tema do programa — fundo = --paper, símbolo = --text do tema.
// O renderer avisa a troca pelo IPC "set-titlebar-theme" (preload).
const TITLEBAR_THEMES = {
  azul: { color: "#0a0f1c", symbolColor: "#f2f5fb" },
  verde: { color: "#0a120e", symbolColor: "#f2f5fb" },
  roxo: { color: "#100b1e", symbolColor: "#f2f5fb" },
  ambar: { color: "#14100a", symbolColor: "#f2f5fb" },
  claro: { color: "#f4f6fb", symbolColor: "#16213a" },
};
function applyTitlebarTheme(themeId) {
  const t = TITLEBAR_THEMES[themeId] || TITLEBAR_THEMES.azul;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setTitleBarOverlay({ ...t, height: 40 });
      mainWindow.setBackgroundColor(t.color);
    } catch {
      // Plataforma sem overlay (ex.: Linux): a barra é a do sistema.
    }
  }
}
let nextServer = null;
let manualCheck = false;
let updateReady = false;
let serverEnv = null;
let serverPort = null;
let userDataDir = null;
let dbFile = null;

function startNextServer() {
  const child = spawn(process.execPath, [path.join(standaloneDir, "server.js")], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...serverEnv },
    stdio: "ignore",
  });
  nextServer = child;
  child.on("error", (err) => {
    log.error("Servidor Next falhou:", err);
  });
  child.on("exit", (code, signal) => {
    // Se o servidor morreu sozinho, limpa a referência para o encerramento
    // do app não ficar esperando um processo que já acabou.
    if (nextServer === child) nextServer = null;
    log.info(`Servidor interno encerrado (code=${code} signal=${signal}).`);
  });
  return waitForServer(serverPort);
}

// Mata o processo e qualquer filho dele. No Windows o servidor interno é o
// próprio binário "Assistec System.exe" rodando como Node: se sobrar vivo
// depois de fechar a janela, o instalador NSIS acha que o app está aberto e
// bloqueia a atualização ("Não é possível fechar o Assistec System").
function killProcessTree(child) {
  if (process.platform === "win32" && child.pid) {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      return;
    } catch {
      /* cai para o kill normal abaixo */
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    /* ignore */
  }
}

// Para o servidor interno e só resolve quando o processo realmente morreu
// (kill normal, espera o exit; se não morrer em 3s, mata a árvore inteira).
function stopNextServer() {
  return new Promise((resolve) => {
    if (!nextServer) return resolve();
    const child = nextServer;
    nextServer = null;
    if (child.exitCode !== null || child.signalCode) return resolve();
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    child.once("exit", finish);
    try {
      child.kill();
    } catch {
      finish();
      return;
    }
    setTimeout(() => {
      if (done) return;
      log.warn("Servidor interno não encerrou no kill normal; forçando a árvore de processos.");
      killProcessTree(child);
      setTimeout(finish, 1500);
    }, 3000);
  });
}

function readUpdateConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(updateConfigPath, "utf8"));
    if (!cfg.owner || !cfg.repo || cfg.owner.includes("SEU-") || cfg.repo.includes("a-definir")) {
      return null; // placeholder: feed ainda não configurado
    }
    return cfg;
  } catch {
    return null;
  }
}

// Arquivo com segredo (authSecret, id do dispositivo) com permissão
// restrita ao dono onde o sistema suporta (0600). No Windows o chmod do
// Node é praticamente ignorado e a pasta do usuário já é privada —
// nunca quebra a abertura do programa.
function writePrivateFile(file, content) {
  fs.writeFileSync(file, content, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* permissão é reforço, não pode travar a gravação */
  }
}

function loadUserConfig() {
  const userData = app.getPath("userData");
  fs.mkdirSync(userData, { recursive: true });
  const configPath = path.join(userData, "desktop-config.json");
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch {
    cfg = {};
  }
  if (!cfg.authSecret) {
    cfg.authSecret = crypto.randomBytes(32).toString("hex");
    writePrivateFile(configPath, JSON.stringify(cfg, null, 2));
  }
  return { userData, dbPath: path.join(userData, "assistec.db"), authSecret: cfg.authSecret };
}

function toFileUrl(filePath) {
  return "file:" + filePath.replace(/\\/g, "/");
}

// ---- Identidade do dispositivo (validação online de licenças) -----------
// O servidor embutido recebe só o SHA-256 de
// "assistec-device-v1:<MachineGuid normalizado>" — o MachineGuid em si
// nunca sai do PC nem vai para log. Se o MachineGuid não puder ser lido
// (ou fora do Windows), usa um UUID aleatório persistido num arquivo
// próprio no userData, com o mesmo hash. Qualquer falha aqui NUNCA pode
// impedir o programa de abrir.
function normalizeDeviceId(raw) {
  return String(raw || "")
    .trim()
    .replace(/^\{/, "")
    .replace(/\}$/, "")
    .trim()
    .toLowerCase();
}

function deviceHash(normalizedId) {
  return crypto
    .createHash("sha256")
    .update(`assistec-device-v1:${normalizedId}`, "utf8")
    .digest("hex");
}

function readMachineGuid() {
  if (process.platform !== "win32") return null;
  const out = execFileSync(
    "reg",
    ["query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"],
    { encoding: "utf8", timeout: 5000, windowsHide: true }
  );
  const match = /MachineGuid\s+REG_SZ\s+(\S+)/i.exec(out || "");
  const guid = match ? normalizeDeviceId(match[1]) : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guid)
    ? guid
    : null;
}

function fallbackDeviceId(userData) {
  const file = path.join(userData, "device-id.json");
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    const id = normalizeDeviceId(saved && saved.deviceId);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      return id;
    }
  } catch {
    /* ainda não existe ou está ilegível: gera um novo abaixo */
  }
  const id = crypto.randomUUID().toLowerCase();
  try {
    fs.mkdirSync(userData, { recursive: true });
    writePrivateFile(file, JSON.stringify({ deviceId: id }, null, 2));
  } catch (err) {
    // Sem persistir, a identidade muda na próxima abertura — ruim para a
    // licença, mas abrir o programa vem primeiro.
    log.warn("Não foi possível persistir o identificador local do dispositivo:", err);
  }
  return id;
}

function deviceIdentity(userData) {
  let normalizedId = null;
  try {
    normalizedId = readMachineGuid();
  } catch (err) {
    log.warn("MachineGuid indisponível; usando identificador local do dispositivo.");
  }
  if (!normalizedId) {
    try {
      normalizedId = fallbackDeviceId(userData);
    } catch (err) {
      log.warn("Identificador local do dispositivo falhou; usando um temporário.");
      normalizedId = crypto.randomUUID().toLowerCase();
    }
  }
  const label = `${os.hostname()} (${process.platform})`
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, 80);
  return { hash: deviceHash(normalizedId), label };
}

// ---- Backup automático e restauração -------------------------------------
// Configuração compartilhada com o servidor Next (src/lib/backup.ts):
// <userData>/backup-config.json { dir, lastBackupAt, lastError }.
// A cópia diária e a troca de arquivo da restauração acontecem aqui, com o
// servidor parado, para o banco nunca ser copiado/trocado em uso.
const BACKUP_RE = /^assistec-backup-\d{8}-\d{6}\.db$/;
// Restauráveis: backup normal + cópias de segurança (pré-restore e
// pré-migração) — mesma regra de src/lib/backup.ts, manter em sincronia.
const RESTORABLE_RE =
  /^assistec-(backup|pre-restore|pre-migracao)-\d{8}-\d{6}\.db$/;
const BACKUP_KEEP = 14;

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function readBackupConfig(userData) {
  try {
    return JSON.parse(fs.readFileSync(path.join(userData, "backup-config.json"), "utf8"));
  } catch {
    return {};
  }
}

function writeBackupConfig(userData, patch) {
  try {
    const next = { ...readBackupConfig(userData), ...patch };
    writePrivateFile(path.join(userData, "backup-config.json"), JSON.stringify(next, null, 2));
  } catch (err) {
    log.error("backup-config:", err);
  }
}

function backupDir(userData) {
  const cfg = readBackupConfig(userData);
  return cfg.dir && cfg.dir.trim() ? cfg.dir.trim() : path.join(userData, "backups");
}

function listBackupFiles(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((name) => BACKUP_RE.test(name))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

function pruneBackups(dir) {
  for (const old of listBackupFiles(dir).slice(BACKUP_KEEP)) {
    try {
      fs.unlinkSync(path.join(dir, old));
    } catch {
      /* ignore */
    }
  }
}

function copyDbConsistent(dbPath, target) {
  // Servidor parado: copia o .db e, se existirem, -wal/-shm junto.
  fs.copyFileSync(dbPath, target);
  for (const suffix of ["-wal", "-shm"]) {
    if (fs.existsSync(dbPath + suffix)) {
      fs.copyFileSync(dbPath + suffix, target + suffix);
    }
  }
}

function isValidBackupFile(filePath) {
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
const ESSENTIAL_TABLES = ["User", "Customer", "WorkOrder", "Product"];

// Confere o candidato a restore de verdade antes da troca: abre uma
// CÓPIA temporária (nunca o original) e roda integrity_check + tabelas
// essenciais. Arquivo truncado ou SQLite de outro programa é recusado
// e o banco atual fica intacto. Mesma checagem de src/lib/backup.ts
// (validateBackupDatabase) — manter as duas em sincronia.
// Sem node:sqlite no runtime (não é o caso do Electron atual), devolve
// ok para não travar a recuperação: cabeçalho/versão já foram checados.
function validateBackupDatabase(filePath) {
  let DatabaseSync;
  try {
    DatabaseSync = require("node:sqlite").DatabaseSync;
  } catch {
    return { ok: true };
  }
  let tmpDir = "";
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "assistec-restore-check-"));
    const copy = path.join(tmpDir, "candidate.db");
    fs.copyFileSync(filePath, copy);
    if (fs.existsSync(filePath + "-wal")) {
      fs.copyFileSync(filePath + "-wal", copy + "-wal");
    }
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      const row = db.prepare("PRAGMA integrity_check").get();
      const result = row ? String(Object.values(row)[0]) : "";
      if (result !== "ok") {
        return {
          ok: false,
          reason:
            "Restauração cancelada: o arquivo de backup está danificado (falhou na conferência de integridade). Os dados atuais foram mantidos.",
        };
      }
      const tables = new Set(
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map((t) => t.name)
      );
      if (!ESSENTIAL_TABLES.every((t) => tables.has(t))) {
        return {
          ok: false,
          reason:
            "Restauração cancelada: o arquivo não é um backup do Assistec System. Os dados atuais foram mantidos.",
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
        "Restauração cancelada: não foi possível abrir o arquivo de backup para conferir (pode estar truncado ou danificado). Os dados atuais foram mantidos.",
    };
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        /* temporário esquecido não pode quebrar a abertura */
      }
    }
  }
}

// Cópia diária ao abrir. Falha aqui NUNCA trava a abertura: registra o erro
// na configuração (a tela de Configurações mostra o aviso) e segue.
function dailyBackup(userData, dbPath) {
  try {
    if (!fs.existsSync(dbPath)) return; // primeira execução: ainda não há banco
    const dir = backupDir(userData);
    const today = stamp().slice(0, 8);
    const already = listBackupFiles(dir).some((name) =>
      name.startsWith(`assistec-backup-${today}-`)
    );
    if (already) return;
    fs.mkdirSync(dir, { recursive: true });
    copyDbConsistent(dbPath, path.join(dir, `assistec-backup-${stamp()}.db`));
    writeBackupConfig(userData, { lastBackupAt: new Date().toISOString(), lastError: "" });
    pruneBackups(dir);
    log.info("Backup diário criado em", dir);
  } catch (err) {
    log.error("Backup diário falhou:", err);
    writeBackupConfig(userData, { lastError: String(err && err.message ? err.message : err) });
  }
}

// Restauração pendente (pedida na tela de Configurações): troca o arquivo
// antes de subir o servidor, guardando cópia de segurança do banco atual.
// O candidato é conferido (integridade + tabelas) ANTES da troca; a
// troca em si é cópia para temporário na mesma pasta + rename, e a flag
// só sai depois da cópia confirmada (queda no meio não perde o pedido;
// arquivo definitivamente inválido cancela e limpa a flag para não
// repetir o erro a cada abertura).
function processPendingRestore(userData, dbPath) {
  const flagPath = path.join(userData, "restore-pending.json");
  let flag;
  try {
    flag = JSON.parse(fs.readFileSync(flagPath, "utf8"));
  } catch {
    return;
  }
  const clearFlag = () => {
    try {
      fs.unlinkSync(flagPath);
    } catch {
      /* ignore */
    }
  };
  try {
    const source = flag.source ? path.resolve(flag.source) : "";
    const allowedDirs = [
      path.resolve(backupDir(userData)),
      path.resolve(path.join(userData, "backups")),
    ];
    const insideAllowed = allowedDirs.some((dir) =>
      source.startsWith(dir + path.sep)
    );
    if (
      !source ||
      !insideAllowed ||
      !RESTORABLE_RE.test(path.basename(source)) ||
      !isValidBackupFile(source)
    ) {
      log.error("Restauração cancelada: arquivo inválido", flag.source);
      writeBackupConfig(userData, {
        lastError:
          "Restauração cancelada: arquivo de backup inválido. Os dados atuais foram mantidos.",
      });
      clearFlag();
      return;
    }
    const check = validateBackupDatabase(source);
    if (!check.ok) {
      log.error("Restauração cancelada na conferência:", source, check.reason);
      writeBackupConfig(userData, { lastError: check.reason });
      clearFlag();
      return;
    }
    const dir = backupDir(userData);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(dbPath)) {
      copyDbConsistent(dbPath, path.join(dir, `assistec-pre-restore-${stamp()}.db`));
    }
    // Cópia para temporário ao lado do banco + rename atômico: queda de
    // energia no meio nunca deixa o banco da loja pela metade.
    const tmpPath = dbPath + ".restore-tmp";
    fs.copyFileSync(source, tmpPath);
    const hasWal = fs.existsSync(source + "-wal");
    if (hasWal) fs.copyFileSync(source + "-wal", tmpPath + "-wal");
    for (const suffix of ["-wal", "-shm"]) {
      // WAL antigo não pode ser reaplicado sobre o banco restaurado.
      try {
        fs.unlinkSync(dbPath + suffix);
      } catch {
        /* ignore */
      }
    }
    fs.renameSync(tmpPath, dbPath);
    if (hasWal) fs.renameSync(tmpPath + "-wal", dbPath + "-wal");
    clearFlag();
    writeBackupConfig(userData, { lastError: "" });
    log.info("Banco restaurado de", source);
  } catch (err) {
    // Erro de cópia/rename pode ser passageiro (arquivo travado, disco):
    // a flag fica para tentar de novo na próxima abertura, com o erro
    // visível em Configurações. O banco atual não foi trocado.
    log.error("Restauração falhou:", err);
    writeBackupConfig(userData, {
      lastError: `Restauração falhou: ${err && err.message ? err.message : err}`,
    });
  }
}

function runNodeScript(scriptPath, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...env },
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${scriptPath} saiu com código ${code}`))));
  });
}

function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      const server = net.createServer();
      server.once("error", () => tryPort(port + 1));
      server.once("listening", () => server.close(() => resolve(port)));
      server.listen(port, "127.0.0.1");
    };
    tryPort(start);
  });
}

function waitForServer(port, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const req = http.get({ host: "127.0.0.1", port, path: "/login", timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) return resolve();
        retry();
      });
      req.on("error", retry);
      req.on("timeout", () => {
        req.destroy();
        retry();
      });
      function retry() {
        if (Date.now() - started > timeoutMs) return reject(new Error("Servidor local não respondeu a tempo."));
        setTimeout(probe, 500);
      }
    };
    probe();
  });
}

// ---- Tela de atualização (modal no app, não dialog nativo) ---------------
// O main avisa o renderer pelo canal "update-event" e o modal bonito
// (src/components/update-modal.tsx) mostra versão + melhorias já limpas
// (desktop/update-notes.js tira a vitrine da release: download
// Windows/Linux, planos, preços, teste, links). O renderer confirma o
// recebimento ("update-event-ack"); se não confirmar em 4s (tela ainda
// carregando, erro no renderer), cai para o dialog nativo com os mesmos
// itens limpos — a atualização nunca fica travada esperando a tela.
let pendingUpdate = null; // { version, items } aguardando o clique
let downloadedVersion = ""; // versão já baixada, pronta para instalar
let downloadingUpdate = false;
let updateAckTimer = null;
let updateFallbackOpen = false;

function sendUpdateEvent(payload, expectAck = false) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    log.warn("update-event sem janela para mostrar:", payload.type);
    if (expectAck) fallbackUpdateDialog(payload);
    return;
  }
  mainWindow.webContents.send("update-event", payload);
  if (expectAck) {
    clearTimeout(updateAckTimer);
    updateAckTimer = setTimeout(() => {
      log.warn(
        "Renderer não confirmou a tela de atualização (" + payload.type + "); usando dialog nativo."
      );
      fallbackUpdateDialog(payload);
    }, 4000);
  }
}

async function fallbackUpdateDialog(payload) {
  if (updateFallbackOpen) return;
  updateFallbackOpen = true;
  try {
    if (payload.type === "available") {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Nova versão disponível",
        message: `Assistec System ${payload.version} está disponível.`,
        detail:
          "Melhorias desta versão:\n" +
          payload.items.map((i) => "• " + i).join("\n") +
          "\n\nDeseja baixar e instalar a atualização agora? A instalação acontece ao reiniciar o programa.",
        buttons: ["Atualizar agora", "Depois"],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) startUpdateDownload();
    } else if (payload.type === "downloaded") {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Atualização pronta",
        message: "A nova versão foi baixada.",
        detail: "O programa será reiniciado para concluir a instalação.",
        buttons: ["Reiniciar e instalar", "Depois"],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) installDownloadedUpdate();
    } else if (payload.type === "not-available") {
      await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Atualizações",
        message: `Você já está na versão mais recente (${payload.version}).`,
      });
    } else if (payload.type === "error") {
      await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Atualizações",
        message:
          payload.kind === "download"
            ? "Não foi possível baixar a atualização agora."
            : "Não foi possível verificar atualizações agora.",
        detail: "Confira sua conexão com a internet e tente novamente.",
      });
    }
  } catch (err) {
    log.error("Dialog de atualização (fallback) falhou:", err);
  } finally {
    updateFallbackOpen = false;
    // Se o modal do app apareceu atrasado, fecha para não duplicar a pergunta.
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("update-event", { type: "dismiss" });
    }
  }
}

function startUpdateDownload() {
  if (downloadingUpdate || downloadedVersion) return;
  downloadingUpdate = true;
  sendUpdateEvent({ type: "progress", version: pendingUpdate?.version || "", percent: 0 });
  autoUpdater.downloadUpdate().catch((err) => {
    downloadingUpdate = false;
    log.error("downloadUpdate:", err);
    sendUpdateEvent({ type: "error", kind: "download" }, true);
  });
}

async function installDownloadedUpdate() {
  if (!downloadedVersion) return;
  updateReady = true;
  // Para o servidor interno ANTES de chamar o instalador: ele roda com o
  // mesmo nome do executável do app e o NSIS bloquearia a atualização
  // achando que o programa continua aberto.
  await stopNextServer();
  autoUpdater.quitAndInstall();
}

function setupAutoUpdater() {
  // IPC da tela de atualização (preload expõe em window.assistec).
  ipcMain.on("update-event-ack", () => clearTimeout(updateAckTimer));
  ipcMain.handle("download-update", () => {
    startUpdateDownload();
    return { ok: true };
  });
  ipcMain.handle("install-update", () => {
    installDownloadedUpdate();
    return { ok: true };
  });

  const cfg = readUpdateConfig();
  if (!cfg) {
    log.info("Atualização automática desligada: configure desktop/update.json com owner/repo do GitHub.");
    return;
  }
  autoUpdater.setFeedURL({ provider: "github", owner: cfg.owner, repo: cfg.repo });

  autoUpdater.on("update-available", (info) => {
    manualCheck = false;
    pendingUpdate = { version: info.version, items: cleanUpdateItems(info.releaseNotes) };
    if (downloadedVersion === info.version) return; // já baixada: o aviso é o de instalar
    sendUpdateEvent({ type: "available", ...pendingUpdate }, true);
  });

  autoUpdater.on("download-progress", (progress) => {
    sendUpdateEvent({
      type: "progress",
      version: pendingUpdate?.version || "",
      percent: Math.max(0, Math.min(100, Math.round(progress.percent || 0))),
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    downloadingUpdate = false;
    downloadedVersion = info.version || pendingUpdate?.version || "";
    sendUpdateEvent({ type: "downloaded", version: downloadedVersion }, true);
  });

  autoUpdater.on("update-not-available", () => {
    if (manualCheck) {
      manualCheck = false;
      sendUpdateEvent({ type: "not-available", version: app.getVersion() }, true);
    }
  });

  autoUpdater.on("error", (err) => {
    log.error("Falha na verificação de atualização:", err);
    downloadingUpdate = false;
    if (manualCheck) {
      manualCheck = false;
      sendUpdateEvent({ type: "error", kind: "check" }, true);
    }
  });

  // Verificação silenciosa ao abrir: nada aparece se não houver novidade.
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err) => log.error("checkForUpdates:", err));
  }, 8000);
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: "Assistec System — Gestão Completa para sua Empresa",
    icon: path.join(appDir, "public", "icon-192.png"),
    // Sem a barra de título branca do Windows nem menu Arquivo/Ajuda:
    // os controles nativos (minimizar/maximizar/fechar) ficam sobrepostos
    // ao cabeçalho do programa, nas cores do tema escuro. Arrastar,
    // duplo clique para maximizar e o snap do Windows continuam nativos
    // (área de arrastar declarada no cabeçalho, em globals.css/app-shell).
    titleBarStyle: "hidden",
    titleBarOverlay: { ...TITLEBAR_THEMES.azul, height: 40 },
    backgroundColor: "#0a0f1c",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  // PDFs (OS, nota, orçamento, inventário) abrem em janela separada
  // fechável. Antes o link navegava a janela principal para o
  // visualizador de PDF do Chromium, sem voltar nem fechar — só saía
  // fechando o programa inteiro (relato do Robert, 2026-12-20).
  const isPdfUrl = (url) => {
    try {
      const u = new URL(url);
      return (
        u.hostname === "127.0.0.1" &&
        String(u.port) === String(port) &&
        u.pathname.startsWith("/api/pdf/")
      );
    } catch {
      return false;
    }
  };
  const openPdfWindow = (url) => {
    const pdfWindow = new BrowserWindow({
      width: 900,
      height: 1000,
      parent: mainWindow,
      title: "Assistec System — Imprimir",
      icon: path.join(appDir, "public", "icon-192.png"),
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    pdfWindow.loadURL(url);
  };
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isPdfUrl(url)) {
      event.preventDefault();
      openPdfWindow(url);
    }
  });
  // Links externos (WhatsApp etc.) abrem no navegador padrão, não dentro do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isPdfUrl(url)) {
      openPdfWindow(url);
      return { action: "deny" };
    }
    if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

async function start() {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } else if (serverPort) {
      // Processo vivo sem janela (não deveria acontecer): recria a janela em
      // vez de deixar um processo fantasma segurando a trava de instância.
      createWindow(serverPort);
    }
  });

  await app.whenReady();
  // Sem menu da aplicação: some a faixa "Arquivo/Ajuda" (a verificação de
  // atualizações vive em Configurações > Atualizações do programa).
  Menu.setApplicationMenu(null);

  const { userData, dbPath, authSecret } = loadUserConfig();
  const device = deviceIdentity(userData);
  const env = {
    NODE_ENV: "production",
    DATABASE_URL: toFileUrl(dbPath),
    AUTH_SECRET: authSecret,
    ASSISTEC_DATA_DIR: userData,
    // Validação online de licenças: só o hash do dispositivo vai ao
    // servidor embutido (e dele, ao servidor de licenças).
    ASSISTEC_DEVICE_HASH: device.hash,
    ASSISTEC_DEVICE_LABEL: device.label,
    ASSISTEC_APP_VERSION: app.getVersion(),
  };
  // Override local/teste do servidor de licenças (ex.: mock offline).
  // Sem a variável, o programa usa a URL oficial embutida em license.ts.
  if (process.env.ASSISTEC_LICENSE_API_URL) {
    env.ASSISTEC_LICENSE_API_URL = process.env.ASSISTEC_LICENSE_API_URL;
  }

  // 0) Restauração pendente, com o servidor ainda parado.
  processPendingRestore(userData, dbPath);

  // 1) Banco: cria as tabelas na primeira execução (idempotente).
  await runNodeScript(path.join(standaloneDir, "init-db.cjs"), env);
  // 2) Seed: garante as configurações iniciais (não cria usuário — o
  // primeiro acesso é configurado na tela inicial do programa).
  await runNodeScript(path.join(standaloneDir, "seed.cjs"), env);

  // 2.1) Backup diário (servidor ainda parado = cópia consistente). Depois
  // do seed para a primeira abertura também gerar o backup do dia.
  dailyBackup(userData, dbPath);

  // 3) Servidor Next embutido.
  const port = await freePort(3123);
  env.PORT = String(port);
  env.HOSTNAME = "127.0.0.1";
  serverEnv = env;
  serverPort = port;
  userDataDir = userData;
  dbFile = dbPath;

  try {
    await startNextServer();
  } catch (err) {
    log.error(err);
    dialog.showErrorBox("Assistec System", "O servidor interno não respondeu. Tente abrir o programa novamente.");
    app.quit();
    return;
  }

  createWindow(port);
  setupAutoUpdater();

  ipcMain.handle("check-for-updates", async () => {
    if (!readUpdateConfig()) {
      return { ok: false, reason: "feed-nao-configurado" };
    }
    // Já há atualização esperando decisão (clicou "Depois" antes): mostra
    // a tela de novo em vez de verificar outra vez no servidor.
    if (downloadedVersion) {
      sendUpdateEvent({ type: "downloaded", version: downloadedVersion }, true);
      return { ok: true };
    }
    if (pendingUpdate && !downloadingUpdate) {
      sendUpdateEvent({ type: "available", ...pendingUpdate }, true);
      return { ok: true };
    }
    manualCheck = true;
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true };
    } catch (err) {
      manualCheck = false;
      return { ok: false, reason: String(err) };
    }
  });
  ipcMain.handle("get-version", () => app.getVersion());
  ipcMain.on("set-titlebar-theme", (_e, themeId) => applyTitlebarTheme(themeId));
  ipcMain.handle("restart-for-restore", async () => {
    // A flag restore-pending.json já foi gravada pela tela de Configurações.
    // Para o servidor interno, troca o banco com ele parado e sobe de novo —
    // sem reiniciar o programa inteiro (mais confiável que relaunch).
    log.info("Restauração solicitada: parando o servidor interno.");
    await stopNextServer();
    processPendingRestore(userDataDir, dbFile);
    try {
      await runNodeScript(path.join(standaloneDir, "init-db.cjs"), serverEnv);
      await runNodeScript(path.join(standaloneDir, "seed.cjs"), serverEnv);
      await startNextServer();
    } catch (err) {
      log.error("Falha ao subir o servidor após restaurar:", err);
      dialog.showErrorBox(
        "Assistec System",
        "O banco foi restaurado, mas o servidor interno não voltou. Feche e abra o programa."
      );
      return { ok: false };
    }
    if (mainWindow) mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`);
    return { ok: true };
  });
}

let quitting = false;
app.on("before-quit", (event) => {
  // O app só termina depois que o servidor interno morreu de verdade.
  // Antes era kill() sem esperar: o processo principal saía e o filho
  // (mesmo nome de executável) podia sobrar vivo, fazendo o instalador
  // NSIS recusar a atualização mesmo com a janela fechada.
  if (quitting || !nextServer) return;
  event.preventDefault();
  quitting = true;
  stopNextServer().finally(() => app.quit());
});

app.on("will-quit", () => {
  // Última rede de segurança: nenhum filho sobrevive ao encerramento.
  if (nextServer) {
    killProcessTree(nextServer);
    nextServer = null;
  }
});

app.on("window-all-closed", () => {
  app.quit();
});

start().catch((err) => {
  log.error("Falha ao iniciar:", err);
  dialog.showErrorBox("Assistec System", `Falha ao iniciar o programa:\n${err.message}`);
  app.quit();
});
