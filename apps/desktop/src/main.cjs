const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  screen,
  shell,
} = require("electron");
const { spawn } = require("node:child_process");
const { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { dirname, join, resolve } = require("node:path");

let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {}

let mainWindow = null;
let daemonChild = null;
let activeStudioUrl = null;

// Lifecycle guards (Plan 01: safe close/quit/update)
let allowWindowClose = false;
let allowAppQuit = false;
let isPreparingExit = false;
let downloadedUpdateVersion = null;
let unseenFailures = 0;

function getDataDir() {
  return resolve(process.env.VIRALIZ_DATA_DIR || join(homedir(), ".viraliz"));
}

function getMcpJsonPath() {
  return join(getDataDir(), "mcp.json");
}

function getWindowStatePath() {
  return join(app.getPath("userData"), "window-state.json");
}

function getUpdateDismissedPath() {
  return join(app.getPath("userData"), "update-dismissed.json");
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonSafe(filePath, data) {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
  } catch {}
}

function loadWindowState() {
  const saved = readJsonSafe(getWindowStatePath(), {});
  return {
    x: typeof saved.x === "number" ? saved.x : undefined,
    y: typeof saved.y === "number" ? saved.y : undefined,
    width: typeof saved.width === "number" && saved.width >= 1160 ? saved.width : 1480,
    height: typeof saved.height === "number" && saved.height >= 720 ? saved.height : 920,
    isMaximized: Boolean(saved.isMaximized),
    isFullScreen: Boolean(saved.isFullScreen),
    themeSource:
      saved.themeSource === "light" || saved.themeSource === "dark" || saved.themeSource === "system"
        ? saved.themeSource
        : "system",
  };
}

let cachedWindowState = null;
let saveBoundsTimer = null;

function persistWindowState(partial) {
  const base = cachedWindowState || loadWindowState();
  cachedWindowState = { ...base, ...partial };
  writeJsonSafe(getWindowStatePath(), cachedWindowState);
}

function clampBoundsToDisplays(state) {
  const displays = screen.getAllDisplays();
  if (!displays || displays.length === 0) {
    return { width: state.width, height: state.height };
  }
  const primary = screen.getPrimaryDisplay().workArea;
  const width = Math.min(Math.max(1160, state.width), primary.width);
  const height = Math.min(Math.max(720, state.height), primary.height);

  if (typeof state.x !== "number" || typeof state.y !== "number") {
    return { width, height };
  }

  const visibleOnAny = displays.some((d) => {
    const wa = d.workArea;
    const overlapX = Math.min(state.x + width, wa.x + wa.width) - Math.max(state.x, wa.x);
    const overlapY = Math.min(state.y + height, wa.y + wa.height) - Math.max(state.y, wa.y);
    return overlapX >= 120 && overlapY >= 80;
  });

  if (!visibleOnAny) {
    return {
      x: Math.round(primary.x + (primary.width - width) / 2),
      y: Math.round(primary.y + (primary.height - height) / 2),
      width,
      height,
    };
  }
  return { x: state.x, y: state.y, width, height };
}

function currentBackgroundColor() {
  return nativeTheme.shouldUseDarkColors ? "#09090c" : "#f4f4f7";
}

function getDismissedUpdateVersion() {
  const rec = readJsonSafe(getUpdateDismissedPath(), {});
  return typeof rec.version === "string" ? rec.version : null;
}

function saveDismissedUpdateVersion(version) {
  writeJsonSafe(getUpdateDismissedPath(), { version, at: Date.now() });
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

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("viraliz:window-state", {
    focused: mainWindow.isFocused(),
    fullScreen: mainWindow.isFullScreen(),
  });
}

async function flushRendererBeforeClose() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  await new Promise((resolveFlush) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener("viraliz:flush-complete", onDone);
      clearTimeout(timer);
      resolveFlush();
    };
    const onDone = () => done();
    const timer = setTimeout(done, 2000);
    ipcMain.once("viraliz:flush-complete", onDone);
    try {
      mainWindow.webContents.send("viraliz:flush-before-close");
    } catch {
      done();
    }
  });
}

async function fetchActiveJobs() {
  if (!activeStudioUrl) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 800);
  try {
    const res = await fetch(`${activeStudioUrl}/api/jobs`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return list.filter((j) => j && (j.status === "running" || j.status === "queued"));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function confirmAndPrepareCloseOrQuit({ reason }) {
  if (isPreparingExit) return false;
  isPreparingExit = true;
  try {
    await flushRendererBeforeClose();

    if (reason === "quit" || reason === "update") {
      const running = await fetchActiveJobs();
      if (running.length > 0) {
        const labels = running
          .slice(0, 4)
          .map((j) => `• ${j.label || j.kind || "Background job"}`)
          .join("\n");
        const confirmVerb = reason === "update" ? "Restart & Install" : "Quit Anyway";
        const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
        // macOS NSAlert places buttons[0] rightmost as the primary/default button
        const { response } = await dialog.showMessageBox(parent, {
          type: "warning",
          message: `${running.length} background job${running.length === 1 ? " is" : "s are"} still running.`,
          detail: `${labels}\n\n${
            reason === "update" ? "Restarting now" : "Quitting now"
          } will cancel active exports or AI generations and may leave partial files.`,
          buttons: ["Cancel", confirmVerb],
          defaultId: 0,
          cancelId: 0,
        });
        if (response === 0) return false;
      }
    }
    return true;
  } finally {
    isPreparingExit = false;
  }
}

function buildAppMenu() {
  const isMac = process.platform === "darwin";
  const updateMenuItem = downloadedUpdateVersion
    ? {
        label: `Restart to Update (v${downloadedUpdateVersion})…`,
        click: async () => {
          const ok = await confirmAndPrepareCloseOrQuit({ reason: "update" });
          if (!ok) return;
          allowWindowClose = true;
          allowAppQuit = true;
          if (daemonChild && !daemonChild.killed) {
            daemonChild.kill("SIGTERM");
            daemonChild = null;
          }
          autoUpdater?.quitAndInstall();
        },
      }
    : {
        label: "Check for Updates…",
        click: () => {
          if (!app.isPackaged || !autoUpdater) {
            void dialog.showMessageBox({
              type: "info",
              title: "Viraliz Updates",
              message: "Auto-updates are active in packaged .dmg releases.",
            });
            return;
          }
          void autoUpdater.checkForUpdates().catch(() => {});
        },
      };

  const template = [
    ...(isMac
      ? [
          {
            label: "Viraliz",
            submenu: [
              { role: "about" },
              updateMenuItem,
              { type: "separator" },
              {
                label: "Settings…",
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
          label: "Duplicate Slide",
          accelerator: "CmdOrCtrl+D",
          click: () => sendMenuAction("duplicate-slide"),
        },
        { type: "separator" },
        {
          label: "Export MP4 Video…",
          accelerator: "CmdOrCtrl+E",
          click: () => sendMenuAction("export-video"),
        },
        {
          label: "Send to Phone (Wi-Fi QR)…",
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
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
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
        ...(!app.isPackaged
          ? [
              { type: "separator" },
              { role: "reload" },
              { role: "forceReload" },
              { role: "toggleDevTools" },
            ]
          : []),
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

function attachContextMenu(win) {
  win.webContents.on("context-menu", (_event, params) => {
    const items = [];
    if (params.isEditable) {
      if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
        for (const suggestion of params.dictionarySuggestions.slice(0, 5)) {
          items.push({
            label: suggestion,
            click: () => win.webContents.replaceMisspelling(suggestion),
          });
        }
        items.push({ type: "separator" });
      }
      items.push(
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "selectAll" },
      );
    } else if (params.selectionText && params.selectionText.trim().length > 0) {
      items.push({ role: "copy" });
    }

    if (!app.isPackaged) {
      if (items.length > 0) items.push({ type: "separator" });
      items.push({
        label: "Inspect Element",
        click: () => win.webContents.inspectElement(params.x, params.y),
      });
    }

    if (items.length > 0) {
      Menu.buildFromTemplate(items).popup({ window: win });
    }
  });
}

async function createMainWindow(url) {
  const iconPath = resolve(__dirname, "../assets/icon.png");
  const appIcon = existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  if (process.platform === "darwin" && appIcon && app.dock) {
    app.dock.setIcon(appIcon);
  }

  const saved = loadWindowState();
  cachedWindowState = saved;
  nativeTheme.themeSource = saved.themeSource;
  const bounds = clampBoundsToDisplays(saved);

  // Header height is 48px (h-12): y = (48 - 12) / 2 = 18
  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 1160,
    minHeight: 720,
    backgroundColor: currentBackgroundColor(),
    title: "Viraliz Studio",
    icon: appIcon,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: process.platform === "darwin" ? { x: 16, y: 18 } : undefined,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      additionalArguments: [app.isPackaged ? "--viraliz-packaged=1" : "--viraliz-packaged=0"],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  allowWindowClose = false;

  const scheduleBoundsSave = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
    saveBoundsTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const isFullScreen = mainWindow.isFullScreen();
      const isMaximized = mainWindow.isMaximized();
      const normalBounds =
        !isFullScreen && !isMaximized ? mainWindow.getNormalBounds() : null;
      persistWindowState({
        ...(normalBounds
          ? {
              x: normalBounds.x,
              y: normalBounds.y,
              width: normalBounds.width,
              height: normalBounds.height,
            }
          : {}),
        isMaximized,
        isFullScreen,
      });
    }, 250);
  };

  mainWindow.on("resize", scheduleBoundsSave);
  mainWindow.on("move", scheduleBoundsSave);
  mainWindow.on("maximize", scheduleBoundsSave);
  mainWindow.on("unmaximize", scheduleBoundsSave);

  mainWindow.on("focus", () => {
    unseenFailures = 0;
    if (process.platform === "darwin" && app.dock) {
      app.dock.setBadge("");
    }
    emitWindowState();
  });
  mainWindow.on("blur", emitWindowState);
  mainWindow.on("enter-full-screen", () => {
    scheduleBoundsSave();
    emitWindowState();
  });
  mainWindow.on("leave-full-screen", () => {
    scheduleBoundsSave();
    emitWindowState();
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (saved.isFullScreen) mainWindow.setFullScreen(true);
    else if (saved.isMaximized) mainWindow.maximize();
    mainWindow.show();
    emitWindowState();
  });

  // Lock page/pinch zoom on the desktop UI shell (DN-07)
  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.setZoomFactor(1);
    void mainWindow.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
    emitWindowState();
    if (downloadedUpdateVersion && downloadedUpdateVersion !== getDismissedUpdateVersion()) {
      mainWindow.webContents.send("viraliz:update-ready", { version: downloadedUpdateVersion });
    }
  });

  // Navigation & external link guards (DN-14, DN-23)
  const appOrigin = new URL(url).origin;
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (/^(https?:\/\/|mailto:)/i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.origin === appOrigin) return;
    } catch {}
    event.preventDefault();
    if (/^(https?:\/\/|mailto:)/i.test(targetUrl)) {
      void shell.openExternal(targetUrl);
    }
  });

  attachContextMenu(mainWindow);

  // Safe async close flush (DI-03)
  mainWindow.on("close", (event) => {
    if (allowWindowClose) return;
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      const normalBounds =
        !mainWindow.isFullScreen() && !mainWindow.isMaximized()
          ? mainWindow.getNormalBounds()
          : null;
      persistWindowState({
        ...(normalBounds
          ? {
              x: normalBounds.x,
              y: normalBounds.y,
              width: normalBounds.width,
              height: normalBounds.height,
            }
          : {}),
        isMaximized: mainWindow.isMaximized(),
        isFullScreen: mainWindow.isFullScreen(),
      });
    }
    void confirmAndPrepareCloseOrQuit({ reason: "close" }).then((ok) => {
      if (!ok || !mainWindow || mainWindow.isDestroyed()) return;
      allowWindowClose = true;
      mainWindow.destroy();
    });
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
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    } else if (activeStudioUrl) {
      void createMainWindow(activeStudioUrl);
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
          downloadedUpdateVersion = info.version;
          buildAppMenu();
          if (
            mainWindow &&
            !mainWindow.isDestroyed() &&
            info.version !== getDismissedUpdateVersion()
          ) {
            mainWindow.webContents.send("viraliz:update-ready", { version: info.version });
          }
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
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        if (!mainWindow.isVisible()) mainWindow.show();
        mainWindow.focus();
      }
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("before-quit", (event) => {
    if (allowAppQuit) {
      if (daemonChild && !daemonChild.killed) {
        daemonChild.kill("SIGTERM");
        daemonChild = null;
      }
      return;
    }
    event.preventDefault();
    void confirmAndPrepareCloseOrQuit({ reason: "quit" }).then((ok) => {
      if (!ok) return;
      allowWindowClose = true;
      allowAppQuit = true;
      if (daemonChild && !daemonChild.killed) {
        daemonChild.kill("SIGTERM");
        daemonChild = null;
      }
      app.quit();
    });
  });
}

// ---- IPC HANDLERS ----

ipcMain.handle("viraliz:get-info", () => ({
  platform: process.platform,
  studioUrl: activeStudioUrl,
  version: app.getVersion(),
  isPackaged: app.isPackaged,
}));

ipcMain.handle("viraliz:get-window-state", () => ({
  focused: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isFocused() : true,
  fullScreen: mainWindow && !mainWindow.isDestroyed() ? mainWindow.isFullScreen() : false,
}));

ipcMain.handle("viraliz:set-theme", (_event, pref) => {
  const valid = pref === "light" || pref === "dark" || pref === "system" ? pref : "system";
  nativeTheme.themeSource = valid;
  persistWindowState({ themeSource: valid });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(currentBackgroundColor());
  }
  return { ok: true, themeSource: valid };
});

ipcMain.handle("viraliz:open-external", (_event, targetUrl) => {
  if (typeof targetUrl === "string" && /^(https?:\/\/|mailto:)/i.test(targetUrl)) {
    void shell.openExternal(targetUrl);
    return { ok: true };
  }
  return { ok: false, error: "Unsupported external URL scheme" };
});

ipcMain.handle("viraliz:reveal-in-finder", (_event, targetPath) => {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    return { ok: false, error: "Invalid path" };
  }
  const dataDir = getDataDir();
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

ipcMain.handle("viraliz:install-update", async () => {
  const ok = await confirmAndPrepareCloseOrQuit({ reason: "update" });
  if (!ok) return { ok: false, cancelled: true };
  allowWindowClose = true;
  allowAppQuit = true;
  if (daemonChild && !daemonChild.killed) {
    daemonChild.kill("SIGTERM");
    daemonChild = null;
  }
  autoUpdater?.quitAndInstall();
  return { ok: true };
});

ipcMain.handle("viraliz:dismiss-update", (_event, version) => {
  if (typeof version === "string" && version.trim()) {
    saveDismissedUpdateVersion(version.trim());
  }
  return { ok: true };
});

ipcMain.on("viraliz:set-document-state", (_event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (payload && typeof payload.title === "string" && payload.title.trim()) {
    mainWindow.setTitle(payload.title.trim());
  }
  if (process.platform === "darwin" && payload && typeof payload.edited === "boolean") {
    mainWindow.setDocumentEdited(payload.edited);
  }
});

ipcMain.on("viraliz:set-progress", (_event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const progress = typeof payload?.progress === "number" ? payload.progress : -1;
  const mode = typeof payload?.mode === "string" ? payload.mode : undefined;
  mainWindow.setProgressBar(progress, mode ? { mode } : undefined);
});

ipcMain.on("viraliz:notify-job", (_event, payload) => {
  const isFocused = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused());
  if (isFocused) return;
  const kind = payload?.kind ?? payload?.status;
  if (kind === "failed" && process.platform === "darwin" && app.dock) {
    unseenFailures += 1;
    app.dock.setBadge(String(unseenFailures));
  }
  if (Notification.isSupported()) {
    const label = typeof payload?.label === "string" ? payload.label : "Background task";
    const title =
      typeof payload?.title === "string"
        ? payload.title
        : kind === "failed"
          ? `${label} failed`
          : `${label} finished`;
    const body =
      typeof payload?.body === "string"
        ? payload.body
        : kind === "failed"
          ? String(payload?.error ?? "Open Viraliz to inspect details.")
          : "Click to open in Viraliz Studio.";
    const n = new Notification({ title, body });
    n.on("click", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        if (!mainWindow.isVisible()) mainWindow.show();
        mainWindow.focus();
        if (payload?.deckId) {
          mainWindow.webContents.send("viraliz:focus-deck", { deckId: payload.deckId });
        }
      } else if (activeStudioUrl) {
        void createMainWindow(activeStudioUrl);
      }
    });
    n.show();
  }
});

ipcMain.on("viraliz:start-drag", (event, filePaths) => {
  if (!Array.isArray(filePaths) || filePaths.length === 0) return;
  const dataDir = getDataDir();
  const valid = filePaths
    .filter((p) => typeof p === "string" && p.trim())
    .map((p) => resolve(p))
    .filter((resolved) => resolved.startsWith(`${dataDir}/`) && existsSync(resolved));
  if (valid.length === 0) return;

  const firstImage = valid.find((p) => /\.(jpe?g|png|webp)$/i.test(p));
  const fallbackIcon = resolve(__dirname, "../assets/icon.png");
  const iconSrc = firstImage || fallbackIcon;
  const icon = existsSync(iconSrc)
    ? nativeImage.createFromPath(iconSrc).resize({ width: 48, height: 48 })
    : nativeImage.createEmpty();

  try {
    if (valid.length === 1) {
      event.sender.startDrag({ file: valid[0], icon });
    } else {
      event.sender.startDrag({ files: valid, icon });
    }
  } catch {}
});
