import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Asset, PlatformProfile, Store } from "@viraliz/core";
import {
  buildPhotoPrompt,
  buildReferenceRedrawPrompt,
  buildTextCardRedrawPrompt,
} from "@viraliz/prompts";

export type ImageGenBackend = "auto" | "openai-api" | "gemini-api" | "codex-cli";
export type ImageGenMode = "scene" | "subtle" | "varied" | "text-card";

function sizeForPlatform(platform: PlatformProfile): {
  openaiSize: "1024x1536" | "1024x1024";
  aspectRatio: "9:16" | "4:5" | "1:1";
} {
  if (platform === "square-1x1") {
    return { openaiSize: "1024x1024", aspectRatio: "1:1" };
  }
  return {
    openaiSize: "1024x1536",
    aspectRatio: platform === "instagram-4x5" ? "4:5" : "9:16",
  };
}

async function generateViaOpenAiApi(
  prompt: string,
  size: "1024x1536" | "1024x1024",
): Promise<Buffer> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");

  const res = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-image-1",
      prompt,
      size,
      quality: "medium",
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    throw new Error(`OpenAI Images API failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = data.data?.[0];
  if (first?.b64_json) return Buffer.from(first.b64_json, "base64");
  if (first?.url) {
    const imgRes = await fetch(first.url);
    return Buffer.from(await imgRes.arrayBuffer());
  }
  throw new Error("OpenAI Images API returned no image payload");
}

async function generateViaGeminiApi(
  prompt: string,
  aspectRatio: "9:16" | "4:5" | "1:1",
): Promise<Buffer> {
  const apiKey = (process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY)?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      instances: [{ prompt }],
      parameters: {
        sampleCount: 1,
        aspectRatio: aspectRatio === "4:5" ? "3:4" : aspectRatio,
      },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    throw new Error(`Gemini Imagen API failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    predictions?: Array<{ bytesBase64Encoded?: string }>;
  };
  const b64 = data.predictions?.[0]?.bytesBase64Encoded;
  if (!b64) throw new Error("Gemini Imagen returned no image bytes");
  return Buffer.from(b64, "base64");
}

async function generateViaCodexCli(
  prompt: string,
  outPath: string,
  referenceImagePath?: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const instruction = `Use your image generation tool (imagegen) to generate ONE real image matching the exact prompt below, and save the resulting image file to: ${outPath}\n\nPrompt (pass verbatim without simplifying):\n${prompt}`;
    const args = [
      "exec",
      "--skip-git-repo-check",
      "--ephemeral",
      "--sandbox",
      "workspace-write",
      "-C",
      tmpdir(),
      ...(referenceImagePath && existsSync(referenceImagePath)
        ? ["-i", referenceImagePath]
        : []),
      "-",
    ];
    const child = spawn("codex", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("codex image generation timed out after 180s"));
    }, 180_000);
    child.stderr.on("data", (d) => {
      stderr = (stderr + d.toString("utf8")).slice(-2000);
    });
    child.stdout.on("data", (d) => {
      stdout = (stdout + d.toString("utf8")).slice(-2000);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && existsSync(outPath)) resolve();
      else {
        reject(
          new Error(
            `codex image generation did not produce ${outPath} (exit ${code}): ${[stderr, stdout].filter(Boolean).join("\n").slice(-500)}`,
          ),
        );
      }
    });
    child.stdin.end(instruction);
  });
}

export async function generateSlideImageToLibrary(
  store: Store,
  input: {
    subject: string;
    aesthetic?: string;
    platform?: PlatformProfile;
    backend?: ImageGenBackend;
    mode?: ImageGenMode;
    referenceImagePath?: string;
    cardStyle?: "iphone-notes" | "recipe-card" | "paper-journal" | "minimal-poster";
    bodyLines?: string[];
    folder?: string;
    productId?: string | null;
  },
): Promise<{ asset: Asset; backend: string; mode: ImageGenMode; prompt: string }> {
  const platform = input.platform ?? store.getSettings().defaultPlatform;
  const { openaiSize, aspectRatio } = sizeForPlatform(platform);
  const mode: ImageGenMode = input.mode ?? "scene";

  const prompt =
    mode === "subtle" || mode === "varied"
      ? buildReferenceRedrawPrompt({
          mode,
          subject: input.subject,
          aesthetic: input.aesthetic,
          aspectRatio,
        })
      : mode === "text-card"
        ? buildTextCardRedrawPrompt({
            cardStyle: input.cardStyle ?? "iphone-notes",
            heading: input.subject,
            bodyLines: input.bodyLines ?? [],
            aspectRatio,
          })
        : buildPhotoPrompt({
            subject: input.subject,
            aesthetic: input.aesthetic,
            aspectRatio,
          });

  const requested = input.backend ?? "auto";
  const chosen: Exclude<ImageGenBackend, "auto"> =
    requested !== "auto"
      ? requested
      : process.env.OPENAI_API_KEY
        ? "openai-api"
        : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
          ? "gemini-api"
          : "codex-cli";

  const dir = mkdtempSync(join(tmpdir(), "viraliz-imggen-"));
  const outPath = join(dir, "generated.png");

  try {
    if (chosen === "openai-api") {
      const buf = await generateViaOpenAiApi(prompt, openaiSize);
      writeFileSync(outPath, buf);
    } else if (chosen === "gemini-api") {
      const buf = await generateViaGeminiApi(prompt, aspectRatio);
      writeFileSync(outPath, buf);
    } else {
      await generateViaCodexCli(prompt, outPath, input.referenceImagePath);
    }

    const asset = store.addAssetFromFile(outPath, {
      folder: input.folder ?? "generated",
      origin: "generated",
      alt: input.subject.slice(0, 140),
      tags: ["ai-generated", chosen, mode],
      productId: input.productId ?? null,
    });

    return { asset, backend: chosen, mode, prompt };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
