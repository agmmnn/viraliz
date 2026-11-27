#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { resolveDataPaths, Store } from "@viraliz/core";
import { closeBrowser } from "@viraliz/renderer";
import { createMcpServer } from "./server.ts";

interface DaemonMcpInfo {
  port: number;
  token: string;
  url: string;
}

async function detectRunningDaemon(dataDir?: string): Promise<DaemonMcpInfo | null> {
  const paths = resolveDataPaths(dataDir);
  const mcpFile = join(paths.root, "mcp.json");
  if (!existsSync(mcpFile)) return null;
  try {
    const info = JSON.parse(readFileSync(mcpFile, "utf8")) as Partial<DaemonMcpInfo>;
    if (!info.port || !info.token || !info.url) return null;
    const health = await fetch(`http://127.0.0.1:${info.port}/api/health`, {
      signal: AbortSignal.timeout(400),
    });
    if (!health.ok) return null;
    return { port: info.port, token: info.token, url: info.url };
  } catch {
    return null;
  }
}

/**
 * When the Viraliz Studio daemon is already running (`viraliz studio`), proxy JSON-RPC
 * stdin/stdout messages directly through its single-owner `/mcp` endpoint so every agent
 * tool call fires instant SSE live-sync updates into the Studio UI with zero SQLite lock contention.
 */
async function runStdioProxy(daemon: DaemonMcpInfo): Promise<void> {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: { id?: string | number | null } | null = null;
    try {
      parsed = JSON.parse(trimmed) as { id?: string | number | null };
    } catch {
      continue;
    }

    try {
      const res = await fetch(daemon.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: `Bearer ${daemon.token}`,
        },
        body: trimmed,
      });

      // Notifications (no id) may return 202 Accepted with empty body
      const text = (await res.text()).trim();
      if (!text) continue;

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream")) {
        for (const chunk of text.split(/\r?\n/)) {
          if (chunk.startsWith("data:")) {
            const payload = chunk.slice(5).trim();
            if (payload) process.stdout.write(`${payload}\n`);
          }
        }
      } else {
        process.stdout.write(`${text}\n`);
      }
    } catch (err) {
      if (parsed?.id !== undefined) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: "2.0",
            id: parsed.id,
            error: {
              code: -32603,
              message: `Viraliz daemon proxy error: ${err instanceof Error ? err.message : String(err)}`,
            },
          })}\n`,
        );
      }
    }
  }
}

export async function startStdioMcp(dataDir?: string): Promise<void> {
  const daemon = await detectRunningDaemon(dataDir);
  if (daemon) {
    await runStdioProxy(daemon);
    return;
  }

  const store = new Store(dataDir);
  const server = createMcpServer(store);
  const transport = new StdioServerTransport();

  const cleanup = async () => {
    await closeBrowser();
    store.close();
  };
  process.on("SIGINT", () => {
    void cleanup().finally(() => process.exit(0));
  });
  process.on("SIGTERM", () => {
    void cleanup().finally(() => process.exit(0));
  });

  await server.connect(transport);
}

if (import.meta.main) {
  void startStdioMcp();
}
