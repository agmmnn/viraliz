import { readFileSync } from "node:fs";
import type { PrivacyLevel, PublishMode, Store } from "@viraliz/core";

export interface RelayConfig {
  url: string;
  secret: string;
}

export function resolveRelayConfig(store: Store): RelayConfig {
  const settings = store.getSettings();
  const url = (process.env.VIRALIZ_RELAY_URL ?? settings.relayUrl ?? "")
    .trim()
    .replace(/\/$/, "");
  const secret = (
    process.env.VIRALIZ_RELAY_SECRET ??
    settings.relaySecret ??
    ""
  ).trim();

  if (!url || !secret) {
    throw new Error(
      "Cloudflare Relay is not configured. Deploy infra/cf-relay and run: viraliz settings set --relay-url https://your-relay.domain --relay-secret <secret>",
    );
  }
  return { url, secret };
}

export async function relayJson<T>(
  cfg: RelayConfig,
  path: string,
  init?: { method?: string; json?: unknown },
): Promise<T> {
  const res = await fetch(`${cfg.url}${path}`, {
    method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${cfg.secret}`,
      ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const msg =
      (data as { error?: string } | null)?.error ??
      `Relay request ${path} failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function uploadFileToRelay(
  cfg: RelayConfig,
  filePath: string,
  options: { prefix: "now" | "scheduled"; contentType: string; ext: string },
): Promise<{ key: string; publicUrl: string }> {
  const bytes = readFileSync(filePath);
  const res = await fetch(
    `${cfg.url}/api/uploads/put?${new URLSearchParams({
      prefix: options.prefix,
      ext: options.ext,
    })}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.secret}`,
        "Content-Type": options.contentType,
      },
      body: bytes,
      signal: AbortSignal.timeout(60_000),
    },
  );
  if (!res.ok) {
    throw new Error(`Relay media upload failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as { key: string; publicUrl: string };
}

export async function deleteRelayKeys(
  cfg: RelayConfig,
  keys: string[],
): Promise<void> {
  if (keys.length === 0) return;
  await relayJson(cfg, "/api/uploads/delete", { json: { keys } }).catch(() => {});
}

export interface RemoteSchedulePayload {
  id: string;
  title: string;
  caption: string;
  imageKeys?: string[];
  videoKey?: string;
  postMode: PublishMode;
  privacyLevel: PrivacyLevel;
  autoAddMusic?: boolean;
  scheduledAt: number;
  tokens: {
    accessToken: string;
    refreshToken: string | null;
    expiresAt: number | null;
  };
}

export async function createRemoteSchedule(
  cfg: RelayConfig,
  payload: RemoteSchedulePayload,
): Promise<{ job: { id: string; status: string; scheduledAt: number } }> {
  return relayJson(cfg, "/api/schedule", { json: payload });
}

export async function cancelRemoteSchedule(
  cfg: RelayConfig,
  remoteJobId: string,
): Promise<void> {
  await relayJson(cfg, `/api/schedule/${encodeURIComponent(remoteJobId)}`, {
    method: "DELETE",
  });
}

export async function fetchRemoteScheduleStatuses(
  cfg: RelayConfig,
  ids: string[],
): Promise<{
  jobs: Array<{
    id: string;
    status: "scheduled" | "running" | "posted" | "failed";
    publishId?: string | null;
    postMode?: PublishMode;
    error?: string | null;
    postedAt?: number | null;
  }>;
}> {
  return relayJson(cfg, "/api/schedule/status", { json: { ids } });
}
