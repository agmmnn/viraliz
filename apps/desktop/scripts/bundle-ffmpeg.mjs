#!/usr/bin/env node
/**
 * Ensures the platform static `ffmpeg` binary (from `ffmpeg-static`) is downloaded
 * and copied to `apps/desktop/dist/bin/ffmpeg` for zero-dependency DMG packaging.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const pkgJsonPath = require.resolve("ffmpeg-static/package.json");
const pkgDir = dirname(pkgJsonPath);
const binName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
let sourceBin = require("ffmpeg-static");

if (!sourceBin || !existsSync(sourceBin)) {
  console.log("[bundle-ffmpeg] Downloading static ffmpeg binary via ffmpeg-static/install.js...");
  const res = spawnSync(process.execPath, [join(pkgDir, "install.js")], {
    cwd: pkgDir,
    stdio: "inherit",
    env: process.env,
  });
  if (res.status !== 0) {
    throw new Error(`ffmpeg-static install failed with exit code ${res.status}`);
  }
  sourceBin = join(pkgDir, binName);
}

if (!existsSync(sourceBin)) {
  throw new Error(`Static ffmpeg binary not found at ${sourceBin}`);
}

const destDir = resolve(import.meta.dirname, "../dist/bin");
mkdirSync(destDir, { recursive: true });
const destBin = join(destDir, binName);
copyFileSync(sourceBin, destBin);
chmodSync(destBin, 0o755);

const sizeMb = (statSync(destBin).size / (1024 * 1024)).toFixed(1);
console.log(`[bundle-ffmpeg] Ready: ${destBin} (${sizeMb} MB)`);
