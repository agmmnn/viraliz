const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__viralizDesktop", {
  isElectron: true,
  platform: process.platform,
  isPackaged: process.argv.includes("--viraliz-packaged=1"),
  onMenuAction(callback) {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on("viraliz:menu-action", handler);
    return () => ipcRenderer.removeListener("viraliz:menu-action", handler);
  },
  onBeforeClose(callback) {
    const handler = async () => {
      try {
        await callback();
        ipcRenderer.send("viraliz:flush-complete", { ok: true });
      } catch {
        ipcRenderer.send("viraliz:flush-complete", { ok: false });
      }
    };
    ipcRenderer.on("viraliz:flush-before-close", handler);
    return () => ipcRenderer.removeListener("viraliz:flush-before-close", handler);
  },
  onUpdateReady(callback) {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("viraliz:update-ready", handler);
    return () => ipcRenderer.removeListener("viraliz:update-ready", handler);
  },
  onWindowState(callback) {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on("viraliz:window-state", handler);
    return () => ipcRenderer.removeListener("viraliz:window-state", handler);
  },
  onFocusDeck(callback) {
    const handler = (_event, payload) => {
      const deckId = typeof payload === "string" ? payload : payload?.deckId;
      if (deckId) callback(deckId);
    };
    ipcRenderer.on("viraliz:focus-deck", handler);
    return () => ipcRenderer.removeListener("viraliz:focus-deck", handler);
  },
  getInfo() {
    return ipcRenderer.invoke("viraliz:get-info");
  },
  getWindowState() {
    return ipcRenderer.invoke("viraliz:get-window-state");
  },
  setTheme(pref) {
    return ipcRenderer.invoke("viraliz:set-theme", pref);
  },
  openExternal(url) {
    return ipcRenderer.invoke("viraliz:open-external", url);
  },
  revealInFinder(absPath) {
    return ipcRenderer.invoke("viraliz:reveal-in-finder", absPath);
  },
  installUpdate() {
    return ipcRenderer.invoke("viraliz:install-update");
  },
  dismissUpdate(version) {
    return ipcRenderer.invoke("viraliz:dismiss-update", version);
  },
  setDocumentState(state) {
    ipcRenderer.send("viraliz:set-document-state", state);
  },
  setProgress(progress, mode) {
    ipcRenderer.send("viraliz:set-progress", { progress, mode });
  },
  notifyJob(payload) {
    ipcRenderer.send("viraliz:notify-job", payload);
  },
  startFileDrag(paths) {
    ipcRenderer.send("viraliz:start-drag", paths);
  },
});
