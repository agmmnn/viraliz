import {
  CheckmarkCircle02Icon,
  ComputerIcon,
  Copy01Icon,
  Link01Icon,
  Loading03Icon,
  RefreshIcon,
  Settings02Icon,
  Shield01Icon,
  SmartPhone01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Separator } from "@/components/ui/separator";
import { studioApi } from "@/lib/api";
import type { ConnectedAccount, SystemStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const PROVIDER_META: Record<
  "codex-cli" | "claude-cli" | "gemini-cli" | "local-openai",
  { label: string; sub: string }
> = {
  "codex-cli": { label: "Codex CLI", sub: "ChatGPT / OpenAI local CLI" },
  "claude-cli": { label: "Claude CLI", sub: "Anthropic Claude Code CLI" },
  "gemini-cli": { label: "Gemini CLI", sub: "Google Gemini local CLI" },
  "local-openai": { label: "Local OpenAI / Ollama", sub: "Self-hosted OpenAI-compatible endpoint" },
};

export function SettingsModal({
  open,
  onOpenChange,
  aiProvider,
  accounts,
  onChangeAiProvider,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  accounts: ConnectedAccount[];
  onChangeAiProvider: (p: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai") => void;
}) {
  const [status, setStatus] = React.useState<SystemStatus | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [importingCdp, setImportingCdp] = React.useState<string | null>(null);
  const [launchingQr, setLaunchingQr] = React.useState<string | null>(null);
  const [copiedMcp, setCopiedMcp] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      const s = await studioApi.status();
      setStatus(s);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load system status");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const handleImportCdp = async (service: "tiktok" | "pinterest") => {
    setImportingCdp(service);
    try {
      const res = await studioApi.importAuthFromCdp(service);
      if (res.signedIn) toast.success(res.detail);
      else toast.message(res.detail);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Chrome CDP import failed");
    } finally {
      setImportingCdp(null);
    }
  };

  const handleQrLogin = async (service: "tiktok" | "pinterest") => {
    setLaunchingQr(service);
    try {
      await studioApi.startAuthQrLogin(service);
      toast.message(`Opened ${service} login window — scan QR to save session`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not launch login window");
    } finally {
      setLaunchingQr(null);
    }
  };

  const mcpSnippet = React.useMemo(() => {
    const entry = status?.stdioEntryPath ?? "/path/to/viraliz/packages/mcp/src/stdio.ts";
    return JSON.stringify(
      {
        mcpServers: {
          viraliz: {
            command: "bun",
            args: ["run", entry],
          },
        },
      },
      null,
      2,
    );
  }, [status?.stdioEntryPath]);

  const copyMcpConfig = async () => {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopiedMcp(true);
      toast.success("Copied MCP config JSON");
      setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      toast.error("Clipboard copy failed");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] max-w-2xl overflow-y-auto overscroll-contain">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2">
              <Icon icon={Settings02Icon} className="size-5" />
              Settings & Integrations
            </DialogTitle>
            <Button size="sm" variant="ghost" disabled={loading} onClick={() => void refresh()}>
              <Icon icon={loading ? Loading03Icon : RefreshIcon} className={cn(loading && "animate-spin-snappy")} />
              Refresh
            </Button>
          </div>
          <DialogDescription>
            Local AI CLI providers, TikTok research auth, connected channels, and 1-click MCP setup.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-5">
          {/* ---- 1. AI CLI PROVIDERS ---- */}
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Icon icon={SparklesIcon} className="size-3.5" />
                Local AI Provider (Zero-API-Key)
              </span>
              <span className="text-xs text-muted-foreground">Click to set default</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(["codex-cli", "claude-cli", "gemini-cli", "local-openai"] as const).map((id) => {
                const probe = status?.providers.find((p) => p.id === id);
                const selected = aiProvider === id;
                const available = probe?.available ?? false;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onChangeAiProvider(id);
                      toast.success(`Default AI provider set to ${PROVIDER_META[id].label}`);
                    }}
                    className={cn(
                      "tactile-press flex flex-col gap-1.5 rounded-xl p-3 text-left transition-colors duration-150",
                      selected
                        ? "bg-[var(--tint-active)] ring-2 ring-sky-400/80"
                        : "surface-well hover:bg-[var(--tint-hover)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{PROVIDER_META[id].label}</span>
                      {probe ? (
                        <Badge variant={available ? "success" : "secondary"}>
                          {available ? "Ready" : "Missing"}
                        </Badge>
                      ) : (
                        <Badge variant="secondary">Checking…</Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">{PROVIDER_META[id].sub}</span>
                    {probe?.detail && (
                      <span className="selectable truncate font-mono text-[11px] text-muted-foreground/80">
                        {probe.detail}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <Separator />

          {/* ---- 2. TIKTOK & PINTEREST RESEARCH AUTH ---- */}
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Icon icon={Shield01Icon} className="size-3.5" />
                Research Session Auth (TikTok & Pinterest)
              </span>
              {status?.auth?.discoveredDevTools?.[0] && (
                <Badge variant="success">
                  {status.auth.discoveredDevTools[0].channel} CDP detected
                </Badge>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {(["tiktok", "pinterest"] as const).map((svc) => {
                const info = status?.auth?.services.find((s) => s.service === svc);
                const signedIn = info && info.effectiveMode !== "anonymous";
                return (
                  <div
                    key={svc}
                    className="surface-well flex flex-wrap items-center justify-between gap-3 rounded-xl p-3"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">
                          {svc === "tiktok" ? "TikTok" : "Pinterest"}
                        </span>
                        <Badge variant={signedIn ? "success" : "warning"}>
                          {signedIn ? `Signed in (${info?.effectiveMode})` : "Anonymous"}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {signedIn
                          ? `${info?.cookieCount ?? 0} cookies stored locally in ~/.viraliz/profiles/${svc}`
                          : svc === "tiktok"
                            ? "Connect once to unlock full live TikTok Search & viral blueprint scraping"
                            : "Optional: sign in for richer Pinterest boards & portrait sourcing"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={importingCdp === svc}
                        onClick={() => void handleImportCdp(svc)}
                      >
                        <Icon
                          icon={importingCdp === svc ? Loading03Icon : ComputerIcon}
                          className={cn(importingCdp === svc && "animate-spin-snappy")}
                        />
                        Import Chrome CDP
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={launchingQr === svc}
                        onClick={() => void handleQrLogin(svc)}
                      >
                        <Icon
                          icon={launchingQr === svc ? Loading03Icon : SmartPhone01Icon}
                          className={cn(launchingQr === svc && "animate-spin-snappy")}
                        />
                        QR Login
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <Separator />

          {/* ---- 3. CONNECTED CHANNELS & MCP CONFIG ---- */}
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Icon icon={Link01Icon} className="size-3.5" />
                MCP Agent Integration (Claude Code · Cursor · Codex · Antigravity)
              </span>
              <Button size="sm" variant="secondary" onClick={() => void copyMcpConfig()}>
                <Icon icon={copiedMcp ? CheckmarkCircle02Icon : Copy01Icon} />
                {copiedMcp ? "Copied" : "Copy MCP JSON"}
              </Button>
            </div>
            <pre className="surface-well overflow-x-auto rounded-xl p-3 font-mono text-xs leading-relaxed text-foreground">
              {mcpSnippet}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Data directory: <code className="font-mono text-foreground">{status?.dataDir ?? "~/.viraliz"}</code>
              </span>
              <span className="tabular-nums">
                Connected social channels: <strong className="text-foreground">{accounts.length}</strong>
              </span>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
