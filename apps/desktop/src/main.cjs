const { app, BrowserWindow, Menu, shell, ipcMain, nativeImage, nativeTheme, dialog } = require("electron");
const { spawn } = require("node:child_process");
const { existsSync, readFileSync, statSync } = require("node:fs");
const { homedir } = require("node:os");
const { join, resolve } = require("node:path");

let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {}

let mainWindow = null;
let daemonChild = null;
let activeStudioUrl = null;

function getMcpJsonPath() {
  const dataDir = process.env.VIRALIZ_DATA_DIR || join(homedir(), ".viraliz");
  return join(dataDir, "mcp.json");
}

async function pingHealth(baseUrl, timeoutMs = 1200) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/health`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const json = await res.json();
    return json && json.ok && json.name === "viraliz" ? json : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function detectExistingDaemon() {
  const mcpPath = getMcpJsonPath();
  if (!existsSync(mcpPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(mcpPath, "utf8"));
    const studioUrl = raw.studioUrl || (raw.port ? `http://127.0.0.1:${raw.port}` : null);
    if (!studioUrl) return null;
    const health = await pingHealth(studioUrl);
    if (!health) return null;

    // In dev mode, if packages/server/src/index.ts was updated after the running daemon booted,
    // restart the stale daemon automatically so new API routes are always live.
    if (!app.isPackaged) {
      const serverEntry = resolve(__dirname, "../../../packages/server/src/index.ts");
      if (existsSync(serverEntry)) {
        const diskMtime = statSync(serverEntry).mtimeMs;
        const runningMtime = typeof health.serverFileMtime === "number" ? health.serverFileMtime : 0;
        if (Math.abs(diskMtime - runningMtime) > 1000) {
          if (typeof health.pid === "number" && health.pid > 1) {
            try {
              process.kill(health.pid, "SIGTERM");
              await new Promise((r) => setTimeout(r, 400));
            } catch {}
          }
          return null;
        }
      }
    }
    return studioUrl;
  } catch {}
  return null;
}

function findBunBinary() {
  const candidates = [
    process.env.BUN_BIN,
    join(homedir(), ".bun", "bin", "bun"),
    "/opt/homebrew/bin/bun",
    "/usr/local/bin/bun",
    "bun",
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === "bun" || existsSync(c)) return c;
  }
  return "bun";
}

async function startDaemonSidecar() {
  const existing = await detectExistingDaemon();
  if (existing) {
    return existing;
  }

  const port = Number(process.env.VIRALIZ_PORT || 41742);
  const studioUrl = `http://127.0.0.1:${port}`;
  const packagedSidecar = join(process.resourcesPath || "", "viraliz-daemon");

  if (app.isPackaged && existsSync(packagedSidecar)) {
    const bundledFfmpeg = join(process.resourcesPath || "", "bin", "ffmpeg");
    daemonChild = spawn(packagedSidecar, [], {
      env: {
        ...process.env,
        VIRALIZ_PORT: String(port),
        VIRALIZ_STATIC_DIR: join(process.resourcesPath || "", "studio-dist"),
        VIRALIZ_FONTS_DIR: join(process.resourcesPath || "", "fonts"),
        ...(existsSync(bundledFfmpeg) ? { VIRALIZ_FFMPEG_PATH: bundledFfmpeg } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } else {
    const repoRoot = resolve(__dirname, "../../..");
    const serverEntry = join(repoRoot, "packages/server/src/index.ts");
    const bunBin = findBunBinary();
    daemonChild = spawn(bunBin, ["run", serverEntry], {
      cwd: repoRoot,
      env: {
        ...process.env,
        VIRALIZ_PORT: String(port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
  }

  daemonChild.stderr?.on("data", (chunk) => {
    process.stderr.write(`[viraliz-daemon] ${chunk}`);
  });

  daemonChild.on("exit", (code) => {
    daemonChild = null;
    if (code && code !== 0) {
      process.stderr.write(`[viraliz-daemon] exited with code ${code}\n`);
    }
  });

  // Wait up to 15s for the Bun daemon to boot
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await pingHealth(studioUrl, 800)) {
      return studioUrl;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  throw new Error(`Viraliz daemon did not become ready at ${studioUrl} within 15s`);
}

function sendMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("viraliz:menu-action", action);
  }
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: "Viraliz",
            submenu: [
              { role: "about" },
              {
                label: "Check for Updates...",
                click: () => {
                  if (!app.isPackaged || !autoUpdater) {
                    void dialog.showMessageBox({
                      type: "info",
                      title: "Viraliz Updates",
                      message: "Auto-updates are active in packaged .dmg releases.",
                    });
                    return;
                  }
                  void autoUpdater.checkForUpdatesAndNotify().catch(() => {});
                },
              },
              { type: "separator" },
              {
                label: "Settings & Integrations...",
                accelerator: "CmdOrCtrl+,",
                click: () => sendMenuAction("open-settings"),
              },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Deck",
      submenu: [
        {
          label: "New Viral Deck",
          accelerator: "CmdOrCtrl+N",
          click: () => sendMenuAction("new-deck"),
        },
        {
          label: "Export MP4 Video...",
          accelerator: "CmdOrCtrl+E",
          click: () => sendMenuAction("export-video"),
        },
        {
          label: "Send to Phone (Wi-Fi QR)...",
          accelerator: "Shift+CmdOrCtrl+E",
          click: () => sendMenuAction("open-export-hub"),
        },
        { type: "separator" },
        {
          label: "Toggle TikTok Phone Preview",
          accelerator: "CmdOrCtrl+P",
          click: () => sendMenuAction("toggle-tiktok-phone"),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        // Routed to the renderer: text fields use native undo, the canvas uses deck history
        { label: "Undo", accelerator: "CmdOrCtrl+Z", click: () => sendMenuAction("undo") },
        { label: "Redo", accelerator: "Shift+CmdOrCtrl+Z", click: () => sendMenuAction("redo") },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Workspace",
      submenu: [
        {
          label: "Editor",
          accelerator: "CmdOrCtrl+1",
          click: () => sendMenuAction("workspace-editor"),
        },
        {
          label: "Explore & Blueprints",
          accelerator: "CmdOrCtrl+2",
          click: () => sendMenuAction("workspace-explore"),
        },
        {
          label: "Brand Library & Sounds",
          accelerator: "CmdOrCtrl+3",
          click: () => sendMenuAction("workspace-library"),
        },
        {
          label: "Calendar & Publishing",
          accelerator: "CmdOrCtrl+4",
          click: () => sendMenuAction("workspace-calendar"),
        },
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "front" }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow(url) {
  const iconPath = resolve(__dirname, "../assets/icon.png");
  const appIcon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  if (process.platform === "darwin" && appIcon && app.dock) {
    app.dock.setIcon(appIcon);
  }

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1160,
    minHeight: 720,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#09090c" : "#f4f4f7",
    title: "Viraliz Studio",
    icon: appIcon,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: process.platform === "darwin" ? { x: 16, y: 19 } : undefined,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (/^https?:\/\//i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(url);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildAppMenu();
    try {
      activeStudioUrl = await startDaemonSidecar();
      await createMainWindow(activeStudioUrl);
      if (app.isPackaged && autoUpdater) {
        autoUpdater.autoDownload = true;
        autoUpdater.on("update-downloaded", (info) => {
          void dialog
            .showMessageBox({
              type: "info",
              title: "Update Ready",
              message: `Viraliz ${info.version} has been downloaded.`,
              detail: "Restart Viraliz now to install the latest version.",
              buttons: ["Restart & Install", "Later"],
              defaultId: 0,
            })
            .then(({ response }) => {
              if (response === 0) autoUpdater.quitAndInstall();
            });
        });
        void autoUpdater.checkForUpdates().catch(() => {});
      }
    } catch (err) {
      process.stderr.write(`Failed to start Viraliz Desktop: ${err?.message || err}\n`);
      app.quit();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0 && activeStudioUrl) {
        void createMainWindow(activeStudioUrl);
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("before-quit", () => {
    if (daemonChild && !daemonChild.killed) {
      daemonChild.kill("SIGTERM");
      daemonChild = null;
    }
  });
}

ipcMain.handle("viraliz:get-info", () => ({
  platform: process.platform,
  studioUrl: activeStudioUrl,
  version: app.getVersion(),
}));

ipcMain.handle("viraliz:reveal-in-finder", (_event, targetPath) => {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    return { ok: false, error: "Invalid path" };
  }
  const dataDir = resolve(process.env.VIRALIZ_DATA_DIR || join(homedir(), ".viraliz"));
  const resolved = resolve(targetPath);
  if (!resolved.startsWith(`${dataDir}/`) && resolved !== dataDir) {
    return { ok: false, error: "Path outside Viraliz data directory" };
  }
  if (!existsSync(resolved)) {
    return { ok: false, error: "File or folder does not exist yet" };
  }
  shell.showItemInFolder(resolved);
  return { ok: true };
});
