import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Store } from "@viraliz/core";
import { getBrowser, resolveChromeExecutable } from "@viraliz/renderer";
import {
  type BrowserContext,
  type Cookie,
  type Page,
  chromium,
} from "playwright-core";
import { invalidatePinterestAuthCache } from "./pinterest.ts";

export type AuthService = "tiktok" | "pinterest";

export const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const DEFAULT_CHROME_CDP_URL = "http://127.0.0.1:9222";

const SERVICE_CONFIG: Record<
  AuthService,
  {
    origin: string;
    domainSuffix: string;
    loginUrl: string;
    isSignedIn: (cookies: Array<{ name: string; value: string; expires?: number }>) => boolean;
  }
> = {
  tiktok: {
    origin: "https://www.tiktok.com",
    domainSuffix: "tiktok.com",
    loginUrl: "https://www.tiktok.com/login/qrcode",
    isSignedIn: (cookies) => {
      const nowSec = Date.now() / 1000;
      return cookies.some(
        (c) =>
          (c.name === "sessionid" ||
            c.name === "sid_tt" ||
            c.name === "sessionid_ss") &&
          Boolean(c.value) &&
          (!c.expires || c.expires < 0 || c.expires > nowSec),
      );
    },
  },
  pinterest: {
    origin: "https://www.pinterest.com",
    domainSuffix: "pinterest.com",
    loginUrl: "https://www.pinterest.com/login/",
    isSignedIn: (cookies) => {
      const nowSec = Date.now() / 1000;
      return cookies.some(
        (c) =>
          c.name === "_auth" &&
          c.value === "1" &&
          (!c.expires || c.expires < 0 || c.expires > nowSec),
      );
    },
  },
};

export function isServiceSignedIn(
  service: AuthService,
  cookies: Array<{ name: string; value: string; expires?: number }>,
): boolean {
  return SERVICE_CONFIG[service].isSignedIn(cookies);
}

export interface DiscoveredDevToolsEndpoint {
  channel: string;
  activePortFile: string;
  port: number;
  wsPath: string;
  wsUrl: string;
  modifiedAt: number;
}

/**
 * Pure parser for Chromium's `DevToolsActivePort` file created by
 * `chrome://inspect/#remote-debugging` (Chrome 136+/144+ auto-connect) or
 * `--remote-debugging-port`. Line 1 = port, Line 2 = `/devtools/browser/<guid>`.
 */
export function parseDevToolsActivePort(
  content: string,
): { port: number; wsPath: string; wsUrl: string } | null {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const port = Number.parseInt(lines[0], 10);
  const wsPath = lines[1];
  if (!Number.isFinite(port) || port <= 0 || port > 65535 || !wsPath.startsWith("/")) {
    return null;
  }
  return {
    port,
    wsPath,
    wsUrl: `ws://127.0.0.1:${port}${wsPath}`,
  };
}

/**
 * Automatically discovers active Chrome / Chrome Beta / Canary / Chromium / Brave
 * `DevToolsActivePort` files (matching `chrome-devtools-mcp --autoConnect` behavior),
 * ordered by most recently updated so the actively running browser wins.
 */
export function discoverChromeDevToolsEndpoints(): DiscoveredDevToolsEndpoint[] {
  const home = homedir();
  const candidates: Array<{ channel: string; dir: string }> =
    process.platform === "darwin"
      ? [
          { channel: "Chrome Beta", dir: join(home, "Library", "Application Support", "Google", "Chrome Beta") },
          { channel: "Chrome", dir: join(home, "Library", "Application Support", "Google", "Chrome") },
          { channel: "Chrome Canary", dir: join(home, "Library", "Application Support", "Google", "Chrome Canary") },
          { channel: "Chromium", dir: join(home, "Library", "Application Support", "Chromium") },
          { channel: "Brave", dir: join(home, "Library", "Application Support", "BraveSoftware", "Brave-Browser") },
          { channel: "Edge", dir: join(home, "Library", "Application Support", "Microsoft Edge") },
        ]
      : process.platform === "win32"
        ? (() => {
            const localAppData = process.env.LOCALAPPDATA ?? join(home, "AppData", "Local");
            return [
              { channel: "Chrome Beta", dir: join(localAppData, "Google", "Chrome Beta", "User Data") },
              { channel: "Chrome", dir: join(localAppData, "Google", "Chrome", "User Data") },
              { channel: "Chrome Canary", dir: join(localAppData, "Google", "Chrome SxS", "User Data") },
              { channel: "Edge", dir: join(localAppData, "Microsoft", "Edge", "User Data") },
            ];
          })()
        : [
            { channel: "Chrome Beta", dir: join(home, ".config", "google-chrome-beta") },
            { channel: "Chrome", dir: join(home, ".config", "google-chrome") },
            { channel: "Chromium", dir: join(home, ".config", "chromium") },
            { channel: "Brave", dir: join(home, ".config", "BraveSoftware", "Brave-Browser") },
          ];

  const found: DiscoveredDevToolsEndpoint[] = [];
  for (const cand of candidates) {
    const file = join(cand.dir, "DevToolsActivePort");
    if (!existsSync(file)) continue;
    try {
      const content = readFileSync(file, "utf8");
      const parsed = parseDevToolsActivePort(content);
      if (!parsed) continue;
      const stat = statSync(file);
      found.push({
        channel: cand.channel,
        activePortFile: file,
        port: parsed.port,
        wsPath: parsed.wsPath,
        wsUrl: parsed.wsUrl,
        modifiedAt: stat.mtimeMs,
      });
    } catch {
      // Skip unreadable file
    }
  }
  return found.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export function resolveChromeCdpUrl(
  store?: Store,
  explicitCdpUrl?: string | null,
): string | null {
  const raw =
    explicitCdpUrl ??
    process.env.VIRALIZ_CHROME_CDP ??
    store?.getSettings().chromeCdpUrl ??
    null;
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "auto") {
    const discovered = discoverChromeDevToolsEndpoints();
    return discovered[0]?.wsUrl ?? DEFAULT_CHROME_CDP_URL;
  }
  return trimmed;
}

export async function openPersistentContext(
  store: Store,
  service: AuthService,
  headless = true,
): Promise<BrowserContext> {
  const userDataDir = store.paths.profileDir(service);
  mkdirSync(userDataDir, { recursive: true });
  const executablePath = resolveChromeExecutable();
  return chromium.launchPersistentContext(userDataDir, {
    headless,
    ...(executablePath ? { executablePath } : {}),
    userAgent: DESKTOP_UA,
    viewport: { width: 1280, height: 860 },
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-setuid-sandbox",
    ],
  });
}

export interface BrowserSession {
  context: BrowserContext;
  page: Page;
  via: "cdp" | "persistent";
  cdpUrl: string | null;
  /** Safely closes ONLY the temporary tab when connected over CDP, or closes the persistent context. */
  close: () => Promise<void>;
}

/**
 * Opens a browser session for TikTok/Pinterest research.
 * - When `chromeCdpUrl` is configured (or passed explicitly), connects to the user's running
 *   Chrome / Chrome Beta via CDP (`connectOverCDP`) and opens a temporary tab using their
 *   existing signed-in session (closing ONLY that tab on `.close()`).
 * - Falls back cleanly to the isolated local persistent profile (`~/.viraliz/profiles/<service>`).
 */
export async function openBrowserSession(
  store: Store,
  service: AuthService,
  options?: { headless?: boolean; cdpUrl?: string | null; requireCdp?: boolean },
): Promise<BrowserSession> {
  const cdpUrl = resolveChromeCdpUrl(store, options?.cdpUrl);
  if (cdpUrl) {
    try {
      const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 6000 });
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const page = await context.newPage();
      return {
        context,
        page,
        via: "cdp",
        cdpUrl,
        close: async () => {
          await page.close().catch(() => {});
          // Note: do NOT call browser.close() on CDP — in Playwright, browser.close()
          // disconnects cleanly for connectOverCDP without shutting down the user's Chrome,
          // while closing the temporary tab leaves the user's open tabs untouched.
          await browser.close().catch(() => {});
        },
      };
    } catch (err) {
      if (options?.requireCdp) {
        throw new Error(
          `Could not connect to Chrome remote debugging at ${cdpUrl}. Enable it in Chrome / Chrome Beta via chrome://inspect/#remote-debugging (or launch with --remote-debugging-port=9222). Details: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      // Gracefully fall back to the local persistent profile if Chrome Beta is closed
    }
  }

  try {
    const context = await openPersistentContext(store, service, options?.headless ?? true);
    const page = context.pages()[0] ?? (await context.newPage());
    return {
      context,
      page,
      via: "persistent",
      cdpUrl: null,
      close: async () => {
        await context.close().catch(() => {});
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // When another concurrent CLI/MCP call holds the profile SingletonLock, fall back cleanly
    // to an ephemeral Chromium context instead of crashing headless research.
    if (/SingletonLock|ProcessSingleton|already in use/i.test(msg)) {
      const browser = await getBrowser();
      const context = await browser.newContext({
        userAgent: DESKTOP_UA,
        viewport: { width: 1280, height: 860 },
      });
      const page = await context.newPage();
      return {
        context,
        page,
        via: "persistent",
        cdpUrl: null,
        close: async () => {
          await context.close().catch(() => {});
        },
      };
    }
    throw err;
  }
}

/**
 * Pure helper to normalize cookies from CDP (`context.cookies()`) or browser-extension JSON exports
 * (EditThisCookie / Cookie-Editor / Playwright) into Playwright `addCookies()` format,
 * filtered strictly to the requested service domain.
 */
export function normalizeImportedCookies(
  rawCookies: unknown[],
  service: AuthService,
): Array<{
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
}> {
  const suffix = SERVICE_CONFIG[service].domainSuffix;
  const out: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires?: number;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "Strict" | "Lax" | "None";
  }> = [];

  for (const entry of rawCookies) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const value = typeof rec.value === "string" ? rec.value : "";
    const domain = typeof rec.domain === "string" ? rec.domain.trim() : "";
    if (!name || !domain) continue;
    const normalizedDomain = domain.toLowerCase().replace(/^\./, "");
    if (normalizedDomain !== suffix && !normalizedDomain.endsWith(`.${suffix}`)) {
      continue;
    }

    const rawExp =
      typeof rec.expires === "number"
        ? rec.expires
        : typeof rec.expirationDate === "number"
          ? rec.expirationDate
          : undefined;

    const rawSameSite = typeof rec.sameSite === "string" ? rec.sameSite.toLowerCase() : "";
    let sameSite: "Strict" | "Lax" | "None" | undefined;
    if (rawSameSite === "strict") sameSite = "Strict";
    else if (rawSameSite === "lax") sameSite = "Lax";
    else if (rawSameSite === "none" || rawSameSite === "no_restriction") sameSite = "None";

    const secure = Boolean(rec.secure) || sameSite === "None";

    out.push({
      name,
      value,
      domain,
      path: typeof rec.path === "string" && rec.path.startsWith("/") ? rec.path : "/",
      ...(rawExp !== undefined && Number.isFinite(rawExp) && rawExp > 0
        ? { expires: Math.floor(rawExp) }
        : {}),
      ...(typeof rec.httpOnly === "boolean" ? { httpOnly: rec.httpOnly } : {}),
      secure,
      ...(sameSite ? { sameSite } : {}),
    });
  }
  return out;
}

/**
 * Probe a Chrome remote-debugging CDP endpoint quickly without touching tabs.
 */
export async function probeChromeCdp(
  cdpUrl: string,
): Promise<{
  reachable: boolean;
  cdpUrl: string;
  browser: string | null;
  protocolVersion: string | null;
  error: string | null;
}> {
  const cleanUrl = cdpUrl.trim().replace(/\/+$/, "");
  if (cleanUrl.startsWith("ws://") || cleanUrl.startsWith("wss://")) {
    return {
      reachable: true,
      cdpUrl: cleanUrl,
      browser: "WebSocket CDP endpoint",
      protocolVersion: null,
      error: null,
    };
  }
  try {
    const res = await fetch(`${cleanUrl}/json/version`, {
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) {
      return {
        reachable: false,
        cdpUrl: cleanUrl,
        browser: null,
        protocolVersion: null,
        error: `HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as {
      Browser?: string;
      "Protocol-Version"?: string;
    };
    return {
      reachable: true,
      cdpUrl: cleanUrl,
      browser: json.Browser ?? null,
      protocolVersion: json["Protocol-Version"] ?? null,
      error: null,
    };
  } catch (err) {
    return {
      reachable: false,
      cdpUrl: cleanUrl,
      browser: null,
      protocolVersion: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * One-time session import from an open Chrome / Chrome Beta remote-debugging endpoint.
 * Copies ONLY cookies for `tiktok.com` or `pinterest.com` into viraliz's isolated
 * local profile (`~/.viraliz/profiles/<service>`) so headless research works even
 * after Chrome Beta is closed — with zero QR scanning.
 */
export async function importAuthFromCdp(
  store: Store,
  service: AuthService,
  options?: { cdpUrl?: string },
): Promise<{
  service: AuthService;
  cdpUrl: string;
  importedCookies: number;
  signedIn: boolean;
  profileDir: string;
  detail: string;
}> {
  const cdpUrl =
    resolveChromeCdpUrl(store, options?.cdpUrl) ??
    discoverChromeDevToolsEndpoints()[0]?.wsUrl ??
    DEFAULT_CHROME_CDP_URL;
  const cfg = SERVICE_CONFIG[service];

  process.stderr.write(
    `[viraliz] Connecting to Chrome CDP (${cdpUrl}) — if Chrome shows an "Allow remote debugging" prompt, click Allow...\n`,
  );
  const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 45_000 }).catch((err) => {
    throw new Error(
      `Could not connect to Chrome remote debugging at ${cdpUrl}. Open chrome://inspect/#remote-debugging in Chrome / Chrome Beta and enable Remote Debugging (or launch Chrome with --remote-debugging-port=9222). Details: ${err instanceof Error ? err.message : String(err)}`,
    );
  });

  let rawCookies: Cookie[] = [];
  try {
    for (const ctx of browser.contexts()) {
      const ctxCookies = await ctx.cookies([cfg.origin]).catch(() => [] as Cookie[]);
      if (ctxCookies.length > 0) {
        rawCookies.push(...ctxCookies);
      } else {
        const all = await ctx.cookies().catch(() => [] as Cookie[]);
        rawCookies.push(...all);
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }

  const filtered = normalizeImportedCookies(rawCookies, service);
  const signedIn = cfg.isSignedIn(filtered);
  const profileDir = store.paths.profileDir(service);

  if (filtered.length > 0) {
    const persistentCtx = await openPersistentContext(store, service, true);
    try {
      await persistentCtx.addCookies(filtered);
    } finally {
      await persistentCtx.close().catch(() => {});
    }
  }

  if (service === "pinterest") {
    invalidatePinterestAuthCache(profileDir);
  }

  return {
    service,
    cdpUrl,
    importedCookies: filtered.length,
    signedIn,
    profileDir,
    detail: signedIn
      ? `Imported ${filtered.length} ${service} cookies from ${cdpUrl} into ${profileDir}. Headless ${service} research is now signed in (no QR needed).`
      : filtered.length > 0
        ? `Imported ${filtered.length} ${service} cookies from ${cdpUrl}, but no active login session cookie was found. Make sure you are signed into ${cfg.origin} in that Chrome window.`
        : `Connected to ${cdpUrl}, but found 0 cookies for ${cfg.domainSuffix}. Open ${cfg.origin} in that Chrome window first.`,
  };
}

/**
 * Import cookies from a local JSON file (Playwright, EditThisCookie, or Cookie-Editor export)
 * into viraliz's isolated local profile.
 */
export async function importAuthCookiesFile(
  store: Store,
  service: AuthService,
  filePath: string,
): Promise<{
  service: AuthService;
  importedCookies: number;
  signedIn: boolean;
  profileDir: string;
  detail: string;
}> {
  if (!existsSync(filePath)) {
    throw new Error(`Cookie file not found: ${filePath}`);
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { cookies?: unknown[] }).cookies)
      ? (parsed as { cookies: unknown[] }).cookies
      : [];

  const filtered = normalizeImportedCookies(list, service);
  const cfg = SERVICE_CONFIG[service];
  const signedIn = cfg.isSignedIn(filtered);
  const profileDir = store.paths.profileDir(service);

  if (filtered.length > 0) {
    const persistentCtx = await openPersistentContext(store, service, true);
    try {
      await persistentCtx.addCookies(filtered);
    } finally {
      await persistentCtx.close().catch(() => {});
    }
  }

  if (service === "pinterest") {
    invalidatePinterestAuthCache(profileDir);
  }

  return {
    service,
    importedCookies: filtered.length,
    signedIn,
    profileDir,
    detail: signedIn
      ? `Imported ${filtered.length} ${service} cookies into ${profileDir}.`
      : `Imported ${filtered.length} cookies, but no active ${service} login session cookie was detected.`,
  };
}

export interface ServiceAuthStatus {
  service: AuthService;
  profileDir: string;
  profileExists: boolean;
  persistentSignedIn: boolean;
  cookieCount: number;
  cdpSignedIn: boolean | null;
  effectiveMode: "cdp" | "persistent" | "anonymous";
}

/**
 * Inspect whether TikTok and Pinterest research sessions are signed in via either
 * the local persistent profile (QR login / imported cookies) or a live Chrome CDP endpoint.
 */
export async function checkAuthStatus(
  store: Store,
  options?: { services?: AuthService[]; cdpUrl?: string | null },
): Promise<{
  configuredCdpUrl: string | null;
  discoveredDevTools: DiscoveredDevToolsEndpoint[];
  cdp: {
    reachable: boolean;
    cdpUrl: string;
    browser: string | null;
    protocolVersion: string | null;
    error: string | null;
  } | null;
  services: ServiceAuthStatus[];
  hints: string[];
}> {
  const services: AuthService[] = options?.services ?? ["tiktok", "pinterest"];
  const discoveredDevTools = discoverChromeDevToolsEndpoints();
  const configuredCdpUrl = resolveChromeCdpUrl(store, options?.cdpUrl);
  const probeTarget = configuredCdpUrl ?? options?.cdpUrl ?? null;
  const cdp = probeTarget ? await probeChromeCdp(probeTarget) : null;

  // If an explicit HTTP CDP endpoint is reachable, inspect cookies in one quick read-only pass.
  // Skip auto-connecting to ws:// DevToolsActivePort during passive status checks so Chrome 144+
  // does not pop an unexpected "Allow remote debugging?" dialog until the user runs import-cdp.
  const cdpCookiesByService = new Map<AuthService, Cookie[]>();
  if (cdp?.reachable && !cdp.cdpUrl.startsWith("ws://") && !cdp.cdpUrl.startsWith("wss://")) {
    try {
      const browser = await chromium.connectOverCDP(cdp.cdpUrl, { timeout: 4000 });
      try {
        for (const svc of services) {
          const origin = SERVICE_CONFIG[svc].origin;
          const gathered: Cookie[] = [];
          for (const ctx of browser.contexts()) {
            const c = await ctx.cookies([origin]).catch(() => [] as Cookie[]);
            gathered.push(...c);
          }
          cdpCookiesByService.set(svc, gathered);
        }
      } finally {
        await browser.close().catch(() => {});
      }
    } catch {
      // Leave map empty if CDP read fails
    }
  }

  const results: ServiceAuthStatus[] = [];
  for (const svc of services) {
    const profileDir = store.paths.profileDir(svc);
    const profileExists = existsSync(profileDir);
    let persistentSignedIn = false;
    let cookieCount = 0;

    if (profileExists) {
      try {
        const ctx = await openPersistentContext(store, svc, true);
        try {
          const cookies = await ctx.cookies(SERVICE_CONFIG[svc].origin);
          cookieCount = cookies.length;
          persistentSignedIn = SERVICE_CONFIG[svc].isSignedIn(cookies);
        } finally {
          await ctx.close().catch(() => {});
        }
      } catch {
        // Profile unreadable or locked
      }
    }

    const cdpCookies = cdpCookiesByService.get(svc);
    const cdpSignedIn = cdpCookies ? SERVICE_CONFIG[svc].isSignedIn(cdpCookies) : null;
    const effectiveMode: "cdp" | "persistent" | "anonymous" =
      configuredCdpUrl && cdp?.reachable && cdpSignedIn
        ? "cdp"
        : persistentSignedIn
          ? "persistent"
          : "anonymous";

    results.push({
      service: svc,
      profileDir,
      profileExists,
      persistentSignedIn,
      cookieCount,
      cdpSignedIn,
      effectiveMode,
    });
  }

  const hints: string[] = [];
  const tiktokStatus = results.find((r) => r.service === "tiktok");
  if (tiktokStatus && tiktokStatus.effectiveMode === "anonymous") {
    if (discoveredDevTools.length > 0) {
      hints.push(
        `Detected active ${discoveredDevTools[0].channel} remote debugging (${discoveredDevTools[0].wsUrl}). Run \`viraliz auth import-cdp tiktok\` to import your existing TikTok session without scanning a QR code, or \`viraliz settings set --chrome-cdp auto\` for live CDP mode.`,
      );
    } else {
      hints.push(
        "TikTok research is currently anonymous (falls back to /tag/ feeds). To unlock full TikTok search, either scan a QR code (`viraliz auth tiktok`) OR enable chrome://inspect/#remote-debugging in Chrome / Chrome Beta and run `viraliz auth import-cdp tiktok`.",
      );
    }
  }
  if (configuredCdpUrl && cdp && !cdp.reachable) {
    hints.push(
      `Configured chromeCdpUrl (${configuredCdpUrl}) is not reachable right now (${cdp.error ?? "offline"}). Research will automatically fall back to your local persistent profile.`,
    );
  }

  return {
    configuredCdpUrl,
    discoveredDevTools,
    cdp,
    services: results,
    hints,
  };
}

/**
 * Open a visible browser window so the user can sign in once (TikTok QR code
 * or Pinterest login). Cookies stay persisted in `<dataDir>/profiles/<service>`.
 */
export async function interactiveSignIn(
  store: Store,
  service: AuthService,
  timeoutMs = 180_000,
): Promise<{ signedIn: boolean; service: AuthService; cookieCount: number; profileDir: string; detail: string }> {
  const cfg = SERVICE_CONFIG[service];
  const context = await openPersistentContext(store, service, false);
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(cfg.loginUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });

  const deadline = Date.now() + timeoutMs;
  let signedIn = false;
  let cookieCount = 0;

  const profileDir = store.paths.profileDir(service);
  try {
    while (Date.now() < deadline && !page.isClosed()) {
      const cookies = await context.cookies(cfg.origin);
      cookieCount = cookies.length;
      if (cfg.isSignedIn(cookies)) {
        signedIn = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  } finally {
    await context.close().catch(() => {});
    if (service === "pinterest") {
      invalidatePinterestAuthCache(profileDir);
    }
  }

  return {
    signedIn,
    service,
    cookieCount,
    profileDir,
    detail: signedIn
      ? `Signed in to ${service}; session saved under ${profileDir}`
      : `Sign-in window closed or timed out before ${service} session cookie appeared.`,
  };
}
