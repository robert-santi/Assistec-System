const { contextBridge, ipcRenderer } = require("electron");

// API exposta ao app web (renderer) para a verificação de atualizações.
// No navegador (versão web) window.assistec não existe — o botão de
// "Verificar atualizações" simplesmente não aparece, nem o modal.
contextBridge.exposeInMainWorld("assistec", {
  isDesktop: true,
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  getVersion: () => ipcRenderer.invoke("get-version"),
  restartForRestore: () => ipcRenderer.invoke("restart-for-restore"),
  setTitleBarTheme: (themeId) => ipcRenderer.send("set-titlebar-theme", themeId),
  // Tela de atualização: o main manda { type, version, items, percent }
  // pelo canal "update-event"; o modal confirma o recebimento (ack) para
  // o main saber que a tela apareceu — sem ack, ele usa o dialog nativo.
  onUpdateEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("update-event", listener);
    return () => ipcRenderer.removeListener("update-event", listener);
  },
  ackUpdateEvent: () => ipcRenderer.send("update-event-ack"),
  downloadUpdate: () => ipcRenderer.invoke("download-update"),
  installUpdate: () => ipcRenderer.invoke("install-update"),
});
