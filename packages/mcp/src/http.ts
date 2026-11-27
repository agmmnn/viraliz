#!/usr/bin/env bun
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Store } from "@viraliz/core";
import { closeBrowser } from "@viraliz/renderer";
import { createMcpServer } from "./server.ts";

export async function startHttpMcp(options?: {
  port?: number;
  dataDir?: string;
}): Promise<{ port: number; token: string; url: string; close: () => Promise<void> }> {
  const store = new Store(options?.dataDir);
  const token = process.env.VIRALIZ_MCP_TOKEN || randomBytes(24).toString("base64url");
  const port = options?.port ?? Number(process.env.VIRALIZ_MCP_PORT ?? 41742);

  const httpServer = createServer(async (req, res) => {
    if (req.url !== "/mcp") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
      return;
    }

    const auth = req.headers.authorization;
    if (auth !== `Bearer ${token}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Method not allowed" }));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON body" }));
      return;
    }

    const mcpServer = createMcpServer(store);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, body);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, "127.0.0.1", () => resolve());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}/mcp`;

  writeFileSync(
    join(store.paths.root, "mcp.json"),
    JSON.stringify({ port: actualPort, token, url }, null, 2),
    { mode: 0o600 },
  );

  const close = async () => {
    await new Promise<void>((res) => httpServer.close(() => res()));
    await closeBrowser();
    store.close();
  };

  return { port: actualPort, token, url, close };
}

if (import.meta.main) {
  startHttpMcp()
    .then(({ url, token }) => {
      console.error(`viraliz HTTP MCP listening at ${url}`);
      console.error(`Authorization: Bearer ${token}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
