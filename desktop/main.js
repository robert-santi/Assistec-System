// Processo principal do Assistec System Desktop (Windows).
// Sobe o servidor Next (output standalone) numa porta local, abre a janela
// do app e cuida da atualização automática (electron-updater / GitHub Releases).
const { app, BrowserWindow, dialog, ipcMain, Menu } = require("electron");
const { autoUpdater } = require("electron-updater");
const log = require("electron-log");
const path = require("path");
const fs = require("fs");
const http = require("http");
const net = require("net");
const crypto = require("crypto");
const { spawn } = require("child_process");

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
let nextServer = null;
let manualCheck = false;
let updateReady = false;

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
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2));
  }
  return { userData, dbPath: path.join(userData, "assistec.db"), authSecret: cfg.authSecret };
}

function toFileUrl(filePath) {
  return "file:" + filePath.replace(/\\/g, "/");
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

function plainTextNotes(notes) {
  if (!notes) return "";
  if (typeof notes === "string") return notes.replace(/<[^>]*>/g, "").trim();
  if (Array.isArray(notes)) return notes.map((n) => n.note || n).join("\n").replace(/<[^>]*>/g, "").trim();
  return "";
}

function setupAutoUpdater() {
  const cfg = readUpdateConfig();
  if (!cfg) {
    log.info("Atualização automática desligada: configure desktop/update.json com owner/repo do GitHub.");
    return;
  }
  autoUpdater.setFeedURL({ provider: "github", owner: cfg.owner, repo: cfg.repo });

  autoUpdater.on("update-available", async (info) => {
    const notes = plainTextNotes(info.releaseNotes);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Nova versão disponível",
      message: `Assistec System ${info.version} está disponível.`,
      detail:
        (notes ? `Novidades e mudanças:\n${notes}\n\n` : "") +
        "Deseja baixar e instalar a atualização agora? A instalação acontece ao reiniciar o programa.",
      buttons: ["Atualizar agora", "Depois"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) {
      await autoUpdater.downloadUpdate();
    }
  });

  autoUpdater.on("update-downloaded", async () => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Atualização pronta",
      message: "A nova versão foi baixada.",
      detail: "O programa será reiniciado para concluir a instalação.",
      buttons: ["Reiniciar e instalar", "Depois"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) {
      updateReady = true;
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater.on("update-not-available", () => {
    if (manualCheck) {
      manualCheck = false;
      dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Atualizações",
        message: `Você já está na versão mais recente (${app.getVersion()}).`,
      });
    }
  });

  autoUpdater.on("error", (err) => {
    log.error("Falha na verificação de atualização:", err);
    if (manualCheck) {
      manualCheck = false;
      dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Atualizações",
        message: "Não foi possível verificar atualizações agora.",
        detail: "Confira sua conexão com a internet e tente novamente.",
      });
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
    title: "Assistec System",
    icon: path.join(appDir, "public", "icon-192.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    {
      label: "Arquivo",
      submenu: [{ label: "Sair", accelerator: "Alt+F4", click: () => app.quit() }],
    },
    {
      label: "Ajuda",
      submenu: [
        {
          label: "Verificar atualizações",
          click: () => {
            manualCheck = true;
            autoUpdater.checkForUpdates().catch((err) => log.error("checkForUpdates:", err));
          },
        },
        { label: "Sobre o Assistec System", click: () => dialog.showMessageBox(mainWindow, { type: "info", title: "Assistec System", message: `Assistec System — versão ${app.getVersion()}`, detail: "CRM de assistência técnica (versão desktop offline)." }) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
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
    }
  });

  await app.whenReady();
  buildMenu();

  const { dbPath, authSecret } = loadUserConfig();
  const env = {
    NODE_ENV: "production",
    DATABASE_URL: toFileUrl(dbPath),
    AUTH_SECRET: authSecret,
  };

  // 1) Banco: cria as tabelas na primeira execução (idempotente).
  await runNodeScript(path.join(standaloneDir, "init-db.cjs"), env);
  // 2) Seed: garante as configurações iniciais (não cria usuário — o
  // primeiro acesso é configurado na tela inicial do programa).
  await runNodeScript(path.join(standaloneDir, "seed.cjs"), env);

  // 3) Servidor Next embutido.
  const port = await freePort(3123);
  env.PORT = String(port);
  env.HOSTNAME = "127.0.0.1";
  nextServer = spawn(process.execPath, [path.join(standaloneDir, "server.js")], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...env },
    stdio: "ignore",
  });
  nextServer.on("error", (err) => {
    log.error("Servidor Next falhou:", err);
    dialog.showErrorBox("Assistec System", "Não foi possível iniciar o servidor interno do programa.");
    app.quit();
  });

  try {
    await waitForServer(port);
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
}

app.on("before-quit", () => {
  if (nextServer) {
    try {
      nextServer.kill();
    } catch {
      /* ignore */
    }
    nextServer = null;
  }
  if (updateReady) return; // quitAndInstall já cuida do reinício
});

app.on("window-all-closed", () => {
  app.quit();
});

start().catch((err) => {
  log.error("Falha ao iniciar:", err);
  dialog.showErrorBox("Assistec System", `Falha ao iniciar o programa:\n${err.message}`);
  app.quit();
});
