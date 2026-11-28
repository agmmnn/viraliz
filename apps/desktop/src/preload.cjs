const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("__viralizDesktop", {
  isElectron: true,
  platform: process.platform,
  onMenuAction(callback) {
    const handler = (_event, action) => callback(action);
    ipcRenderer.on("viraliz:menu-action", handler);
    return () => ipcRenderer.removeListener("viraliz:menu-action", handler);
  },
  getInfo() {
    return ipcRenderer.invoke("viraliz:get-info");
  },
  revealInFinder(absPath) {
    return ipcRenderer.invoke("viraliz:reveal-in-finder", absPath);
  },
});
