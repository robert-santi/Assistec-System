const { contextBridge, ipcRenderer } = require("electron");

// API exposta ao app web (renderer) para a verificação de atualizações.
// No navegador (versão web) window.assistec não existe — o botão de
// "Verificar atualizações" simplesmente não aparece.
contextBridge.exposeInMainWorld("assistec", {
  isDesktop: true,
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  getVersion: () => ipcRenderer.invoke("get-version"),
  restartForRestore: () => ipcRenderer.invoke("restart-for-restore"),
  setTitleBarTheme: (themeId) => ipcRenderer.send("set-titlebar-theme", themeId),
});
