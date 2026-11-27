#!/usr/bin/env bun
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

if (process.platform !== "darwin") process.exit(0);

const require = createRequire(import.meta.url);
const electronPkgDir = dirname(require.resolve("electron/package.json"));
const pkg = require("electron/package.json");
const pathTxt = join(electronPkgDir, "path.txt");
const frameworkBin = join(
  electronPkgDir,
  "dist/Electron.app/Contents/Frameworks/Electron Framework.framework/Electron Framework",
);

if (existsSync(pathTxt) && existsSync(frameworkBin)) {
  process.exit(0);
}

// Find cached Electron zip (macOS native unzip preserves .framework symlinks even on Node 26+)
const cacheRoot = join(homedir(), "Library/Caches/electron");
const targetZipName = `electron-v${pkg.version}-darwin-${process.arch}.zip`;

function findZip(dir) {
  if (!existsSync(dir)) return null;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isFile() && entry.name === targetZipName) return full;
    if (entry.isDirectory()) {
      const hit = findZip(full);
      if (hit) return hit;
    }
  }
  return null;
}

let zipPath = findZip(cacheRoot);
if (!zipPath) {
  execFileSync(process.execPath, [join(electronPkgDir, "install.js")], { stdio: "inherit" });
  zipPath = findZip(cacheRoot);
}

if (zipPath && (!existsSync(pathTxt) || !existsSync(frameworkBin))) {
  const distDir = join(electronPkgDir, "dist");
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", distDir], { stdio: "inherit" });
  writeFileSync(pathTxt, "Electron.app/Contents/MacOS/Electron", "utf8");
}
