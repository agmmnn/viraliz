import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AiProviderId } from "@viraliz/core";

export interface DetectedProvider {
  id: AiProviderId;
  available: boolean;
  detail: string;
}

function which(cmd: string): Promise<string | null> {
  return new Promise((resolve) => {
    const proc = spawn("which", [cmd], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    proc.stdout.on("data", (d) => {
      out += d.toString("utf8");
    });
    proc.on("close", (code) => {
      resolve(code === 0 ? out.trim() : null);
    });
    proc.on("error", () => resolve(null));
  });
}

async function probeLocalOpenAi(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/models`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function detectLocalProviders(
  localOpenAiUrl = "http://localhost:11434/v1",
): Promise<DetectedProvider[]> {
  const [claude, codex, gemini, localOk] = await Promise.all([
    which("claude"),
    which("codex"),
    which("gemini"),
    probeLocalOpenAi(localOpenAiUrl),
  ]);

  return [
    {
      id: "claude-cli",
      available: Boolean(claude),
      detail: claude ?? "claude binary not found on PATH",
    },
    {
      id: "codex-cli",
      available: Boolean(codex),
      detail: codex ?? "codex binary not found on PATH",
    },
    {
      id: "gemini-cli",
      available: Boolean(gemini),
      detail: gemini ?? "gemini binary not found on PATH",
    },
    {
      id: "local-openai",
      available: localOk,
      detail: localOk
        ? `Responding at ${localOpenAiUrl}`
        : `No OpenAI-compatible server responding at ${localOpenAiUrl}`,
    },
  ];
}

function runCliProcess(
  cmd: string,
  args: string[],
  stdinText?: string,
  timeoutMs = 180_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    let done = false;

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      child.kill("SIGTERM");
      reject(new Error(`${cmd} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else {
        const detail = [stderr.trim(), stdout.trim()]
          .filter(Boolean)
          .join("\n")
          .slice(-800);
        reject(new Error(`${cmd} exited with code ${code}${detail ? `: ${detail}` : ""}`));
      }
    });

    if (stdinText !== undefined) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();
  });
}

export interface CompletionOptions {
  provider: AiProviderId;
  system: string;
  prompt: string;
  model?: string | null;
  images?: string[];
  localOpenAiUrl?: string;
  localOpenAiModel?: string;
}

export async function runTextCompletion(
  options: CompletionOptions,
): Promise<string> {
  if (options.provider === "claude-cli") {
    const imageNote = options.images?.length
      ? `\n\nInspect these local image files carefully:\n${options.images.map((p, i) => `- Image ${i + 1}: ${p}`).join("\n")}`
      : "";
    const args = [
      "-p",
      "--output-format",
      "text",
      "--no-session-persistence",
      ...(options.images?.length ? ["--allowedTools", "Read"] : ["--tools", ""]),
      "--append-system-prompt",
      options.system,
      ...(options.model ? ["--model", options.model] : []),
    ];
    return runCliProcess("claude", args, `${options.prompt}${imageNote}`);
  }

  if (options.provider === "codex-cli") {
    const combined = `${options.system}\n\n---\n\n${options.prompt}`;
    const tempDir = mkdtempSync(join(tmpdir(), "viraliz-codex-"));
    const outFile = join(tempDir, "last-message.txt");
    try {
      const imageArgs = (options.images ?? []).flatMap((img) => ["-i", img]);
      const args = [
        "exec",
        "--skip-git-repo-check",
        "--ephemeral",
        "--sandbox",
        "read-only",
        ...imageArgs,
        "-o",
        outFile,
        ...(options.model ? ["-m", options.model] : []),
        "-",
      ];
      const stdout = await runCliProcess("codex", args, combined);
      if (existsSync(outFile)) {
        const msg = readFileSync(outFile, "utf8").trim();
        if (msg) return msg;
      }
      return stdout;
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  if (options.provider === "gemini-cli") {
    const imageRefs = options.images?.length
      ? `\n\nAttached images:\n${options.images.map((p) => `@${p}`).join("\n")}`
      : "";
    const combined = `${options.system}\n\n---\n\n${options.prompt}${imageRefs}`;
    const args = [
      "-p",
      combined,
      ...(options.model ? ["-m", options.model] : []),
    ];
    return runCliProcess("gemini", args);
  }

  // local-openai (Ollama / LM Studio / vLLM / OpenAI-compatible)
  const baseUrl = (options.localOpenAiUrl ?? "http://localhost:11434/v1").replace(
    /\/$/,
    "",
  );
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.OPENAI_API_KEY
        ? { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }
        : {}),
    },
    body: JSON.stringify({
      model: options.model ?? options.localOpenAiModel ?? "llama3.2",
      messages: [
        { role: "system", content: options.system },
        { role: "user", content: options.prompt },
      ],
      temperature: 0.7,
    }),
  });
  if (!res.ok) {
    throw new Error(`Local OpenAI server error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content?.trim() ?? "";
}

/** Robustly extract the first JSON object from an LLM reply (even if wrapped in fences). */
export function extractJsonObject<T = Record<string, unknown>>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error(`Could not parse JSON from AI response: ${cleaned.slice(0, 200)}`);
  }
}
