import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface DataPaths {
  root: string;
  db: string;
  secrets: string;
  library: string;
  audio: string;
  renders: string;
  exports: string;
  profiles: string;
  profileDir(service: "tiktok" | "pinterest"): string;
  renderDir(slideshowId: string): string;
  exportDir(slideshowId: string): string;
}

export function resolveDataPaths(customRoot?: string): DataPaths {
  const root = resolve(
    customRoot ??
      process.env.VIRALIZ_DATA_DIR ??
      join(homedir(), ".viraliz"),
  );

  const paths: DataPaths = {
    root,
    db: join(root, "viraliz.sqlite"),
    secrets: join(root, "secrets.json"),
    library: join(root, "library"),
    audio: join(root, "audio"),
    renders: join(root, "renders"),
    exports: join(root, "exports"),
    profiles: join(root, "profiles"),
    profileDir(service: "tiktok" | "pinterest") {
      return join(root, "profiles", service);
    },
    renderDir(slideshowId: string) {
      return join(root, "renders", slideshowId);
    },
    exportDir(slideshowId: string) {
      return join(root, "exports", slideshowId);
    },
  };

  for (const dir of [
    paths.root,
    paths.library,
    paths.audio,
    paths.renders,
    paths.exports,
    paths.profiles,
  ]) {
    mkdirSync(dir, { recursive: true });
  }

  return paths;
}
