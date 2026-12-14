import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "@viraliz/core";
import { closeBrowser } from "@viraliz/renderer";
import { type Browser, type BrowserContext, type Cookie, chromium } from "playwright-core";
import { invalidatePinterestAuthCache, searchPinterest } from "./pinterest.ts";
import {
  importAuthCookiesFile,
  importAuthFromCdp,
  interactiveSignIn,
} from "./profiles.ts";

interface MockCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  expires?: number;
}

function makePinApiResponse(pinId: string, width = 800, height = 1200): Response {
  return new Response(
    JSON.stringify({
      resource_response: {
        data: {
          results: [
            {
              id: pinId,
              images: {
                orig: {
                  url: `https://i.pinimg.com/originals/${pinId}.jpg`,
                  width,
                  height,
                },
                "474x": {
                  url: `https://i.pinimg.com/474x/${pinId}.jpg`,
                  width: 474,
                  height: 711,
                },
              },
              grid_title: `Pin ${pinId}`,
            },
          ],
        },
      },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

describe("Pinterest auth cache & single-flight deduplication", () => {
  const tempRoots: string[] = [];
  const stores: Store[] = [];
  const origFetch = globalThis.fetch;

  let launchPersistentSpy: ReturnType<typeof spyOn>;
  let launchBrowserSpy: ReturnType<typeof spyOn>;
  let connectOverCdpSpy: ReturnType<typeof spyOn>;

  let persistentCalls = 0;
  let browserFallbackCalls = 0;
  let singletonLockErrors = 0;
  let launchDelayMs = 0;
  const activeLocks = new Set<string>();
  const cookiesByProfile = new Map<string, MockCookie[]>();

  function createIsolatedStore(withPinterestProfileDir = false): Store {
    const root = mkdtempSync(join(tmpdir(), "viraliz-pinterest-test-"));
    tempRoots.push(root);
    const store = new Store(root);
    stores.push(store);
    if (withPinterestProfileDir) {
      mkdirSync(store.paths.profileDir("pinterest"), { recursive: true });
    }
    return store;
  }

  beforeEach(() => {
    invalidatePinterestAuthCache();
    persistentCalls = 0;
    browserFallbackCalls = 0;
    singletonLockErrors = 0;
    launchDelayMs = 0;
    activeLocks.clear();
    cookiesByProfile.clear();

    launchPersistentSpy = spyOn(chromium, "launchPersistentContext").mockImplementation(
      async (userDataDir: string | URL) => {
        const dir = String(userDataDir);
        persistentCalls++;
        if (activeLocks.has(dir)) {
          singletonLockErrors++;
          throw new Error(`ProcessSingleton: Failed to create ${dir}/SingletonLock`);
        }
        activeLocks.add(dir);
        if (launchDelayMs > 0) {
          await Bun.sleep(launchDelayMs);
        }

        const mockPage = {
          isClosed: () => false,
          goto: async () => null,
          close: async () => {},
          on: () => {},
        };

        const ctx = {
          pages: () => [mockPage],
          newPage: async () => mockPage,
          cookies: async () => (cookiesByProfile.get(dir) ?? []) as Cookie[],
          addCookies: async (added: MockCookie[]) => {
            const existing = cookiesByProfile.get(dir) ?? [];
            const byName = new Map(existing.map((c) => [c.name, c]));
            for (const c of added) byName.set(c.name, c);
            cookiesByProfile.set(dir, Array.from(byName.values()));
          },
          close: async () => {
            activeLocks.delete(dir);
          },
        };
        return ctx as unknown as BrowserContext;
      },
    );

    launchBrowserSpy = spyOn(chromium, "launch").mockImplementation(async () => {
      const browser = {
        isConnected: () => true,
        on: () => {},
        close: async () => {},
        newContext: async () => {
          browserFallbackCalls++;
          const page = {
            on: () => {},
            goto: async () => null,
            waitForSelector: async () => null,
            waitForTimeout: async () => {},
            evaluate: async () => [
              {
                id: "browser-fallback-pin",
                source: "pinterest" as const,
                imageUrl: "https://i.pinimg.com/736x/fallback.jpg",
                thumbUrl: "https://i.pinimg.com/236x/fallback.jpg",
                pageUrl: "https://www.pinterest.com/pin/browser-fallback-pin/",
                width: 736,
                height: 1104,
                alt: "browser fallback pin",
              },
            ],
          };
          return {
            pages: () => [],
            newPage: async () => page,
            close: async () => {},
          };
        },
      };
      return browser as unknown as Browser;
    });

    connectOverCdpSpy = spyOn(chromium, "connectOverCDP").mockImplementation(async () => {
      throw new Error("Unexpected connectOverCDP call");
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    launchPersistentSpy.mockRestore();
    launchBrowserSpy.mockRestore();
    connectOverCdpSpy.mockRestore();
    invalidatePinterestAuthCache();
    await closeBrowser();
    while (stores.length > 0) {
      stores.pop()?.close();
    }
    while (tempRoots.length > 0) {
      const dir = tempRoots.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  test("6 sequential signed-in searches invoke openPersistentContext once", async () => {
    const store = createIsolatedStore(true);
    const profileDir = store.paths.profileDir("pinterest");
    cookiesByProfile.set(profileDir, [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
      { name: "csrftoken", value: "csrf-seq-1" },
    ]);

    const csrfHeaders: string[] = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      csrfHeaders.push(headers.get("X-CSRFToken") ?? "");
      return makePinApiResponse(`seq-${csrfHeaders.length}`);
    }) as unknown as typeof fetch;

    for (let i = 0; i < 6; i++) {
      const results = await searchPinterest(`morning routine ${i}`, {
        limit: 5,
        store,
        portraitOnly: true,
      });
      expect(results.length).toBe(1);
      expect(results[0].id).toBe(`seq-${i + 1}`);
    }

    expect(persistentCalls).toBe(1);
    expect(browserFallbackCalls).toBe(0);
    expect(csrfHeaders).toEqual(Array(6).fill("csrf-seq-1"));
  });

  test("4 concurrent searches deduplicate in-flight lookup with zero SingletonLock errors", async () => {
    const store = createIsolatedStore(true);
    const profileDir = store.paths.profileDir("pinterest");
    launchDelayMs = 30;
    cookiesByProfile.set(profileDir, [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
      { name: "csrftoken", value: "csrf-conc-1" },
    ]);

    let apiCalls = 0;
    globalThis.fetch = (async () => {
      apiCalls++;
      return makePinApiResponse(`conc-${apiCalls}`);
    }) as unknown as typeof fetch;

    const results = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        searchPinterest(`aesthetic desk ${i}`, { limit: 5, store }),
      ),
    );

    expect(results.length).toBe(4);
    for (const batch of results) {
      expect(batch.length).toBe(1);
      expect(batch[0].id).toStartWith("conc-");
    }
    expect(persistentCalls).toBe(1);
    expect(singletonLockErrors).toBe(0);
    expect(browserFallbackCalls).toBe(0);
    expect(apiCalls).toBe(4);
  });

  test("missing profile directory skips openPersistentContext and does not create directory", async () => {
    const store = createIsolatedStore(false);
    const profileDir = store.paths.profileDir("pinterest");
    expect(existsSync(profileDir)).toBe(false);

    const first = await searchPinterest("cozy coffee", { limit: 5, store });
    const second = await searchPinterest("cozy matcha", { limit: 5, store });

    expect(first[0]?.id).toBe("browser-fallback-pin");
    expect(second[0]?.id).toBe("browser-fallback-pin");
    expect(persistentCalls).toBe(0);
    expect(existsSync(profileDir)).toBe(false);
    expect(browserFallbackCalls).toBe(2);
  });

  test("expired _auth cookie is treated as unauthenticated and negative-cached", async () => {
    const store = createIsolatedStore(true);
    const profileDir = store.paths.profileDir("pinterest");
    cookiesByProfile.set(profileDir, [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) - 60 },
      { name: "csrftoken", value: "csrf-expired" },
    ]);

    const first = await searchPinterest("minimalist room", { limit: 5, store });
    const second = await searchPinterest("minimalist desk", { limit: 5, store });

    expect(first[0]?.id).toBe("browser-fallback-pin");
    expect(second[0]?.id).toBe("browser-fallback-pin");
    expect(persistentCalls).toBe(1);
    expect(browserFallbackCalls).toBe(2);
  });

  test("cache entries are isolated per Store profileDir", async () => {
    const storeA = createIsolatedStore(true);
    const storeB = createIsolatedStore(true);
    cookiesByProfile.set(storeA.paths.profileDir("pinterest"), [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
      { name: "csrftoken", value: "csrf-A" },
    ]);
    cookiesByProfile.set(storeB.paths.profileDir("pinterest"), [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
      { name: "csrftoken", value: "csrf-B" },
    ]);

    const seenCsrf: string[] = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenCsrf.push(headers.get("X-CSRFToken") ?? "");
      return makePinApiResponse(`iso-${seenCsrf.length}`);
    }) as unknown as typeof fetch;

    await searchPinterest("query a1", { store: storeA });
    await searchPinterest("query b1", { store: storeB });
    await searchPinterest("query a2", { store: storeA });
    await searchPinterest("query b2", { store: storeB });

    expect(persistentCalls).toBe(2);
    expect(seenCsrf).toEqual(["csrf-A", "csrf-B", "csrf-A", "csrf-B"]);
  });

  test("importAuthCookiesFile, importAuthFromCdp, and interactiveSignIn invalidate Pinterest cache", async () => {
    const store = createIsolatedStore(true);
    const profileDir = store.paths.profileDir("pinterest");
    cookiesByProfile.set(profileDir, [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
      { name: "csrftoken", value: "csrf-v1" },
    ]);

    const seenCsrf: string[] = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenCsrf.push(headers.get("X-CSRFToken") ?? "");
      return makePinApiResponse(`mut-${seenCsrf.length}`);
    }) as unknown as typeof fetch;

    // Warm cache with v1
    await searchPinterest("initial", { store });
    expect(seenCsrf).toEqual(["csrf-v1"]);

    // 1) importAuthCookiesFile updates cookies to v2 and invalidates cache
    const cookieFile = join(store.paths.root, "pinterest-cookies.json");
    writeFileSync(
      cookieFile,
      JSON.stringify([
        {
          name: "_auth",
          value: "1",
          domain: ".pinterest.com",
          path: "/",
          expires: Math.floor(Date.now() / 1000) + 7200,
        },
        {
          name: "csrftoken",
          value: "csrf-v2-file",
          domain: ".pinterest.com",
          path: "/",
        },
      ]),
    );
    const fileRes = await importAuthCookiesFile(store, "pinterest", cookieFile);
    expect(fileRes.signedIn).toBe(true);
    await searchPinterest("after file import", { store });
    expect(seenCsrf).toEqual(["csrf-v1", "csrf-v2-file"]);

    // 2) importAuthFromCdp updates cookies to v3 and invalidates cache
    connectOverCdpSpy.mockImplementationOnce(async () => {
      return {
        contexts: () => [
          {
            cookies: async () => [
              {
                name: "_auth",
                value: "1",
                domain: ".pinterest.com",
                path: "/",
                expires: Math.floor(Date.now() / 1000) + 7200,
              },
              {
                name: "csrftoken",
                value: "csrf-v3-cdp",
                domain: ".pinterest.com",
                path: "/",
              },
            ],
          },
        ],
        close: async () => {},
      } as unknown as Browser;
    });
    const cdpRes = await importAuthFromCdp(store, "pinterest", {
      cdpUrl: "http://127.0.0.1:9222",
    });
    expect(cdpRes.signedIn).toBe(true);
    await searchPinterest("after cdp import", { store });
    expect(seenCsrf).toEqual(["csrf-v1", "csrf-v2-file", "csrf-v3-cdp"]);

    // 3) interactiveSignIn updates cookies to v4 and invalidates cache
    cookiesByProfile.set(profileDir, [
      { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 7200 },
      { name: "csrftoken", value: "csrf-v4-interactive" },
    ]);
    const signInRes = await interactiveSignIn(store, "pinterest", 5000);
    expect(signInRes.signedIn).toBe(true);
    await searchPinterest("after interactive sign in", { store });
    expect(seenCsrf).toEqual([
      "csrf-v1",
      "csrf-v2-file",
      "csrf-v3-cdp",
      "csrf-v4-interactive",
    ]);
  });

  test("HTTP 401 and 403 evict stale cache entry and refresh auth once", async () => {
    for (const statusCode of [401, 403] as const) {
      invalidatePinterestAuthCache();
      persistentCalls = 0;
      browserFallbackCalls = 0;

      const store = createIsolatedStore(true);
      const profileDir = store.paths.profileDir("pinterest");
      cookiesByProfile.set(profileDir, [
        { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 3600 },
        { name: "csrftoken", value: `stale-${statusCode}` },
      ]);

      const seenCsrf: string[] = [];
      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        const csrf = headers.get("X-CSRFToken") ?? "";
        seenCsrf.push(csrf);
        if (csrf === `stale-${statusCode}`) {
          // Simulate updated cookies persisted in profile when refresh happens
          cookiesByProfile.set(profileDir, [
            { name: "_auth", value: "1", expires: Math.floor(Date.now() / 1000) + 7200 },
            { name: "csrftoken", value: `fresh-${statusCode}` },
          ]);
          return new Response("Unauthorized", { status: statusCode });
        }
        return makePinApiResponse(`recovered-${statusCode}`);
      }) as unknown as typeof fetch;

      const results = await searchPinterest(`retry test ${statusCode}`, { store });
      expect(results.length).toBe(1);
      expect(results[0].id).toBe(`recovered-${statusCode}`);
      expect(seenCsrf).toEqual([`stale-${statusCode}`, `fresh-${statusCode}`]);
      expect(persistentCalls).toBe(2);
      expect(browserFallbackCalls).toBe(0);

      // Next search reuses the refreshed cached token without another Chromium launch
      const next = await searchPinterest(`cached after ${statusCode}`, { store });
      expect(next[0].id).toBe(`recovered-${statusCode}`);
      expect(persistentCalls).toBe(2);
    }
  });
});
