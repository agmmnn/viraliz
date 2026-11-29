import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { type DataPaths, resolveDataPaths } from "./paths.ts";
import { createStarterBlueprints } from "./starter-blueprints.ts";
import {
  type Account,
  AccountSchema,
  type AccountTokens,
  AccountTokensSchema,
  type AppSettings,
  AppSettingsSchema,
  type Asset,
  AssetOriginSchema,
  type Blueprint,
  BlueprintSchema,
  type Persona,
  PersonaSchema,
  type Product,
  ProductSchema,
  type SavedSound,
  SavedSoundSchema,
  type ScheduledJob,
  ScheduledJobSchema,
  type Slideshow,
  SlideshowSchema,
} from "./types.ts";

function guessContentType(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "image/jpeg";
  }
}

export type StoreChangeKind =
  | "deck.updated"
  | "deck.deleted"
  | "product.updated"
  | "asset.updated"
  | "blueprint.updated"
  | "persona.updated"
  | "sound.updated"
  | "account.updated"
  | "calendar.updated"
  | "settings.updated"
  | "external.sync";

export interface StoreChangeEvent {
  type: StoreChangeKind;
  id?: string;
  at: number;
}

export type StoreChangeListener = (event: StoreChangeEvent) => void;

export class Store {
  readonly paths: DataPaths;
  readonly db: Database;
  private listeners = new Set<StoreChangeListener>();

  onChange(listener: StoreChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emitChange(type: StoreChangeKind, id?: string): void {
    const event: StoreChangeEvent = { type, ...(id ? { id } : {}), at: Date.now() };
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {}
    }
  }

  /** Returns SQLite's `PRAGMA data_version` to detect writes from external CLI/MCP processes. */
  getDataVersion(): number {
    const row = this.db.query("PRAGMA data_version").get() as { data_version?: number } | null;
    return Number(row?.data_version ?? 0);
  }

  constructor(customRoot?: string) {
    this.paths = resolveDataPaths(customRoot);
    this.db = new Database(this.paths.db, { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
    this.seedDefaults();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT,
        niche TEXT NOT NULL DEFAULT 'general',
        mention_mode TEXT NOT NULL DEFAULT 'caption-only',
        brief_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        file_path TEXT NOT NULL,
        folder TEXT NOT NULL DEFAULT 'general',
        origin TEXT NOT NULL DEFAULT 'upload',
        content_type TEXT NOT NULL DEFAULT 'image/jpeg',
        bytes INTEGER NOT NULL DEFAULT 0,
        width INTEGER,
        height INTEGER,
        alt TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        product_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS blueprints (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        niche TEXT NOT NULL DEFAULT 'general',
        platform TEXT NOT NULL DEFAULT 'tiktok-9x16',
        source_url TEXT,
        source_handle TEXT,
        views INTEGER,
        followers INTEGER,
        hook_pattern TEXT NOT NULL DEFAULT '',
        look_json TEXT NOT NULL DEFAULT '{}',
        music_json TEXT,
        slides_json TEXT NOT NULL DEFAULT '[]',
        tags_json TEXT NOT NULL DEFAULT '[]',
        favourite INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS blueprints_fts USING fts5(
        id UNINDEXED,
        name,
        niche,
        hook_pattern,
        slide_text,
        tags
      );

      CREATE TABLE IF NOT EXISTS slideshows (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        blueprint_id TEXT,
        title TEXT NOT NULL,
        caption TEXT NOT NULL DEFAULT '',
        hashtags_json TEXT NOT NULL DEFAULT '[]',
        platform TEXT NOT NULL DEFAULT 'tiktok-9x16',
        status TEXT NOT NULL DEFAULT 'draft',
        music_json TEXT,
        slides_json TEXT NOT NULL DEFAULT '[]',
        rendered_files_json TEXT NOT NULL DEFAULT '[]',
        video_path TEXT,
        scheduled_at INTEGER,
        posted_at INTEGER,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        external_id TEXT NOT NULL,
        username TEXT,
        display_name TEXT NOT NULL DEFAULT 'Account',
        profile_url TEXT,
        scopes TEXT NOT NULL DEFAULT '',
        expires_at INTEGER,
        refresh_expires_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scheduled_jobs (
        id TEXT PRIMARY KEY,
        slideshow_id TEXT NOT NULL,
        account_id TEXT,
        target TEXT NOT NULL DEFAULT 'tiktok-api',
        post_mode TEXT NOT NULL DEFAULT 'draft',
        privacy_level TEXT NOT NULL DEFAULT 'PUBLIC_TO_EVERYONE',
        media_format TEXT NOT NULL DEFAULT 'photos',
        scheduled_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled',
        remote_job_id TEXT,
        publish_id TEXT,
        external_post_id TEXT,
        rerouted_to_draft INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        posted_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS personas (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        account_id TEXT,
        product_id TEXT,
        niche TEXT NOT NULL DEFAULT 'general',
        voice_profile TEXT NOT NULL DEFAULT 'genz-casual',
        mention_mode TEXT NOT NULL DEFAULT 'subtle',
        text_style TEXT NOT NULL DEFAULT 'tiktok-warm',
        default_width_pct REAL NOT NULL DEFAULT 64,
        caption_template TEXT,
        bio_template TEXT,
        visual_vibe TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sounds (
        id TEXT PRIMARY KEY,
        music_id TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL DEFAULT 'original sound',
        author TEXT,
        niche TEXT NOT NULL DEFAULT 'general',
        bpm REAL,
        duration_sec REAL,
        page_url TEXT,
        local_path TEXT,
        source_post_url TEXT,
        source_views INTEGER,
        tags_json TEXT NOT NULL DEFAULT '[]',
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      );
    `);

    // Additive column migrations for existing local SQLite databases
    for (const [table, col] of [
      ["blueprints", "music_json"],
      ["slideshows", "music_json"],
      ["products", "meta_json"],
    ]) {
      const cols = this.db
        .query<{ name: string }, []>(`PRAGMA table_info(${table})`)
        .all();
      if (!cols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} TEXT;`);
      }
    }
  }

  private seedDefaults(): void {
    const bpCount = this.db
      .query<{ count: number }, []>("SELECT COUNT(*) as count FROM blueprints")
      .get()?.count;
    if (!bpCount) {
      for (const bp of createStarterBlueprints()) {
        this.saveBlueprint(bp);
      }
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- Settings ----

  getSettings(): AppSettings {
    const row = this.db
      .query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?")
      .get("app");
    if (!row) return AppSettingsSchema.parse({});
    try {
      return AppSettingsSchema.parse(JSON.parse(row.value));
    } catch {
      return AppSettingsSchema.parse({});
    }
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next = AppSettingsSchema.parse({ ...this.getSettings(), ...patch });
    this.db
      .query("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
      .run("app", JSON.stringify(next));
    return next;
  }

  // ---- Products ----

  listProducts(): Product[] {
    const rows = this.db
      .query<Record<string, unknown>, []>(
        "SELECT * FROM products ORDER BY updated_at DESC",
      )
      .all();
    return rows.map((r) => this.mapProduct(r));
  }

  getProduct(id: string): Product | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>(
        "SELECT * FROM products WHERE id = ?",
      )
      .get(id);
    return row ? this.mapProduct(row) : null;
  }

  createProduct(input: {
    name: string;
    url?: string | null;
    niche?: string;
    mentionMode?: Product["mentionMode"];
    brief?: Partial<Product["brief"]>;
    iconAssetId?: string | null;
    screenshotAssetIds?: string[];
    appStoreId?: string | null;
    suggestedNicheIds?: string[];
  }): Product {
    const now = Date.now();
    const product = ProductSchema.parse({
      id: `prod_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name,
      url: input.url ?? null,
      niche: input.niche ?? "general",
      mentionMode: input.mentionMode ?? "caption-only",
      brief: input.brief ?? {},
      iconAssetId: input.iconAssetId ?? null,
      screenshotAssetIds: input.screenshotAssetIds ?? [],
      appStoreId: input.appStoreId ?? null,
      suggestedNicheIds: input.suggestedNicheIds ?? [],
      createdAt: now,
      updatedAt: now,
    });
    const meta = {
      iconAssetId: product.iconAssetId ?? null,
      screenshotAssetIds: product.screenshotAssetIds ?? [],
      appStoreId: product.appStoreId ?? null,
      suggestedNicheIds: product.suggestedNicheIds ?? [],
    };
    this.db
      .query(
        `INSERT INTO products (id, name, url, niche, mention_mode, brief_json, meta_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        product.id,
        product.name,
        product.url,
        product.niche,
        product.mentionMode,
        JSON.stringify(product.brief),
        JSON.stringify(meta),
        product.createdAt,
        product.updatedAt,
      );
    return product;
  }

  updateProduct(
    id: string,
    patch: Partial<Omit<Product, "id" | "createdAt">>,
  ): Product | null {
    const existing = this.getProduct(id);
    if (!existing) return null;
    const next = ProductSchema.parse({
      ...existing,
      ...patch,
      brief: patch.brief ? { ...existing.brief, ...patch.brief } : existing.brief,
      updatedAt: Date.now(),
    });
    const meta = {
      iconAssetId: next.iconAssetId ?? null,
      screenshotAssetIds: next.screenshotAssetIds ?? [],
      appStoreId: next.appStoreId ?? null,
      suggestedNicheIds: next.suggestedNicheIds ?? [],
    };
    this.db
      .query(
        `UPDATE products SET name=?, url=?, niche=?, mention_mode=?, brief_json=?, meta_json=?, updated_at=? WHERE id=?`,
      )
      .run(
        next.name,
        next.url,
        next.niche,
        next.mentionMode,
        JSON.stringify(next.brief),
        JSON.stringify(meta),
        next.updatedAt,
        id,
      );
    return next;
  }

  deleteProduct(id: string): boolean {
    const res = this.db.query("DELETE FROM products WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapProduct(r: Record<string, unknown>): Product {
    let meta: Record<string, unknown> = {};
    if (typeof r.meta_json === "string" && r.meta_json) {
      try {
        meta = JSON.parse(r.meta_json) as Record<string, unknown>;
      } catch {
        meta = {};
      }
    }
    return ProductSchema.parse({
      id: r.id,
      name: r.name,
      url: r.url ?? null,
      niche: r.niche,
      mentionMode: r.mention_mode,
      brief: JSON.parse(String(r.brief_json ?? "{}")),
      iconAssetId: (meta.iconAssetId as string | null | undefined) ?? null,
      screenshotAssetIds: Array.isArray(meta.screenshotAssetIds)
        ? (meta.screenshotAssetIds as string[])
        : [],
      appStoreId: (meta.appStoreId as string | null | undefined) ?? null,
      suggestedNicheIds: Array.isArray(meta.suggestedNicheIds)
        ? (meta.suggestedNicheIds as string[])
        : [],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  // ---- Assets (Library) ----

  listAssets(filter?: { folder?: string; productId?: string }): Asset[] {
    let sql = "SELECT * FROM assets";
    const conds: string[] = [];
    const params: string[] = [];
    if (filter?.folder) {
      conds.push("folder = ?");
      params.push(filter.folder);
    }
    if (filter?.productId) {
      conds.push("product_id = ?");
      params.push(filter.productId);
    }
    if (conds.length) sql += ` WHERE ${conds.join(" AND ")}`;
    sql += " ORDER BY created_at DESC";
    const rows = this.db.query<Record<string, unknown>, string[]>(sql).all(...params);
    return rows.map((r) => this.mapAsset(r));
  }

  getAsset(id: string): Asset | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>("SELECT * FROM assets WHERE id = ?")
      .get(id);
    return row ? this.mapAsset(row) : null;
  }

  addAssetFromFile(
    sourcePath: string,
    options?: {
      folder?: string;
      origin?: Asset["origin"];
      alt?: string;
      tags?: string[];
      productId?: string | null;
    },
  ): Asset {
    if (!existsSync(sourcePath)) {
      throw new Error(`Image file not found: ${sourcePath}`);
    }
    const id = `ast_${crypto.randomUUID().slice(0, 8)}`;
    const ext = extname(sourcePath) || ".jpg";
    const filename = `${id}${ext}`;
    const dest = join(this.paths.library, filename);
    copyFileSync(sourcePath, dest);
    const st = statSync(dest);
    const asset: Asset = {
      id,
      filename,
      filePath: dest,
      folder: options?.folder ?? "general",
      origin: AssetOriginSchema.parse(options?.origin ?? "upload"),
      contentType: guessContentType(sourcePath),
      bytes: st.size,
      width: null,
      height: null,
      alt: options?.alt ?? basename(sourcePath, ext),
      tags: options?.tags ?? [],
      productId: options?.productId ?? null,
      createdAt: Date.now(),
    };
    this.db
      .query(
        `INSERT INTO assets (id, filename, file_path, folder, origin, content_type, bytes, width, height, alt, tags_json, product_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        asset.id,
        asset.filename,
        asset.filePath,
        asset.folder,
        asset.origin,
        asset.contentType,
        asset.bytes,
        asset.width,
        asset.height,
        asset.alt,
        JSON.stringify(asset.tags),
        asset.productId,
        asset.createdAt,
      );
    return asset;
  }

  deleteAsset(id: string): boolean {
    const existing = this.getAsset(id);
    if (!existing) return false;
    rmSync(existing.filePath, { force: true });
    this.db.query("DELETE FROM assets WHERE id = ?").run(id);
    return true;
  }

  private mapAsset(r: Record<string, unknown>): Asset {
    return {
      id: String(r.id),
      filename: String(r.filename),
      filePath: String(r.file_path),
      folder: String(r.folder),
      origin: AssetOriginSchema.parse(r.origin),
      contentType: String(r.content_type),
      bytes: Number(r.bytes ?? 0),
      width: r.width != null ? Number(r.width) : null,
      height: r.height != null ? Number(r.height) : null,
      alt: r.alt != null ? String(r.alt) : null,
      tags: JSON.parse(String(r.tags_json ?? "[]")),
      productId: r.product_id != null ? String(r.product_id) : null,
      createdAt: Number(r.created_at),
    };
  }

  // ---- Blueprints ----

  listBlueprints(filter?: { niche?: string; query?: string; limit?: number }): Blueprint[] {
    const limit = filter?.limit ?? 50;
    if (filter?.query?.trim()) {
      const q = filter.query
        .trim()
        .replace(/[^\p{L}\p{N}\s-]/gu, " ")
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => `"${t}"*`)
        .join(" OR ");
      if (q) {
        const rows = this.db
          .query<Record<string, unknown>, [string, number]>(
            `SELECT b.* FROM blueprints b
             JOIN blueprints_fts f ON f.id = b.id
             WHERE blueprints_fts MATCH ?
             ORDER BY b.favourite DESC, b.created_at DESC
             LIMIT ?`,
          )
          .all(q, limit);
        const mapped = rows.map((r) => this.mapBlueprint(r));
        return filter.niche ? mapped.filter((b) => b.niche === filter.niche) : mapped;
      }
    }

    if (filter?.niche) {
      const rows = this.db
        .query<Record<string, unknown>, [string, number]>(
          `SELECT * FROM blueprints WHERE niche = ? ORDER BY favourite DESC, created_at DESC LIMIT ?`,
        )
        .all(filter.niche, limit);
      return rows.map((r) => this.mapBlueprint(r));
    }

    const rows = this.db
      .query<Record<string, unknown>, [number]>(
        `SELECT * FROM blueprints ORDER BY favourite DESC, created_at DESC LIMIT ?`,
      )
      .all(limit);
    return rows.map((r) => this.mapBlueprint(r));
  }

  getBlueprint(id: string): Blueprint | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>(
        "SELECT * FROM blueprints WHERE id = ?",
      )
      .get(id);
    return row ? this.mapBlueprint(row) : null;
  }

  saveBlueprint(
    input: Omit<Blueprint, "id" | "createdAt" | "music"> & {
      id?: string;
      createdAt?: number;
      music?: Blueprint["music"];
    },
  ): Blueprint {
    const bp = BlueprintSchema.parse({
      ...input,
      music: input.music ?? null,
      id: input.id ?? `bp_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: input.createdAt ?? Date.now(),
    });
    this.db
      .query(
        `INSERT OR REPLACE INTO blueprints
         (id, name, niche, platform, source_url, source_handle, views, followers, hook_pattern, look_json, music_json, slides_json, tags_json, favourite, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        bp.id,
        bp.name,
        bp.niche,
        bp.platform,
        bp.sourceUrl,
        bp.sourceHandle,
        bp.views,
        bp.followers,
        bp.hookPattern,
        JSON.stringify(bp.look),
        bp.music ? JSON.stringify(bp.music) : null,
        JSON.stringify(bp.slides),
        JSON.stringify(bp.tags),
        bp.favourite ? 1 : 0,
        bp.createdAt,
      );

    const slideText = bp.slides
      .flatMap((s) => [s.visualDescription, ...s.texts.map((t) => t.text)])
      .join(" ");
    this.db.query("DELETE FROM blueprints_fts WHERE id = ?").run(bp.id);
    this.db
      .query(
        `INSERT INTO blueprints_fts (id, name, niche, hook_pattern, slide_text, tags)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(bp.id, bp.name, bp.niche, bp.hookPattern, slideText, bp.tags.join(" "));
    return bp;
  }

  deleteBlueprint(id: string): boolean {
    this.db.query("DELETE FROM blueprints_fts WHERE id = ?").run(id);
    const res = this.db.query("DELETE FROM blueprints WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapBlueprint(r: Record<string, unknown>): Blueprint {
    return BlueprintSchema.parse({
      id: r.id,
      name: r.name,
      niche: r.niche,
      platform: r.platform,
      sourceUrl: r.source_url ?? null,
      sourceHandle: r.source_handle ?? null,
      views: r.views ?? null,
      followers: r.followers ?? null,
      hookPattern: r.hook_pattern ?? "",
      look: JSON.parse(String(r.look_json ?? "{}")),
      music: r.music_json ? JSON.parse(String(r.music_json)) : null,
      slides: JSON.parse(String(r.slides_json ?? "[]")),
      tags: JSON.parse(String(r.tags_json ?? "[]")),
      favourite: Boolean(r.favourite),
      createdAt: r.created_at,
    });
  }

  // ---- Slideshows ----

  listSlideshows(filter?: { productId?: string; status?: Slideshow["status"] }): Slideshow[] {
    let sql = "SELECT * FROM slideshows";
    const conds: string[] = [];
    const params: string[] = [];
    if (filter?.productId) {
      conds.push("product_id = ?");
      params.push(filter.productId);
    }
    if (filter?.status) {
      conds.push("status = ?");
      params.push(filter.status);
    }
    if (conds.length) sql += ` WHERE ${conds.join(" AND ")}`;
    sql += " ORDER BY updated_at DESC";
    const rows = this.db.query<Record<string, unknown>, string[]>(sql).all(...params);
    return rows.map((r) => this.mapSlideshow(r));
  }

  getSlideshow(id: string): Slideshow | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>(
        "SELECT * FROM slideshows WHERE id = ?",
      )
      .get(id);
    return row ? this.mapSlideshow(row) : null;
  }

  createSlideshow(input: {
    title: string;
    caption?: string;
    hashtags?: string[];
    productId?: string | null;
    blueprintId?: string | null;
    platform?: Slideshow["platform"];
    music?: Slideshow["music"];
    slides: Slideshow["slides"];
  }): Slideshow {
    const now = Date.now();
    const bpMusic =
      input.music !== undefined
        ? input.music
        : input.blueprintId
          ? (this.getBlueprint(input.blueprintId)?.music ?? null)
          : null;
    const slideshow = SlideshowSchema.parse({
      id: `shw_${crypto.randomUUID().slice(0, 8)}`,
      productId: input.productId ?? null,
      blueprintId: input.blueprintId ?? null,
      title: input.title,
      caption: input.caption ?? "",
      hashtags: input.hashtags ?? [],
      platform: input.platform ?? this.getSettings().defaultPlatform,
      status: "draft",
      music: bpMusic,
      slides: input.slides,
      renderedFiles: [],
      videoPath: null,
      scheduledAt: null,
      postedAt: null,
      error: null,
      createdAt: now,
      updatedAt: now,
    });

    this.db
      .query(
        `INSERT INTO slideshows
         (id, product_id, blueprint_id, title, caption, hashtags_json, platform, status, music_json, slides_json, rendered_files_json, video_path, scheduled_at, posted_at, error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        slideshow.id,
        slideshow.productId,
        slideshow.blueprintId,
        slideshow.title,
        slideshow.caption,
        JSON.stringify(slideshow.hashtags),
        slideshow.platform,
        slideshow.status,
        slideshow.music ? JSON.stringify(slideshow.music) : null,
        JSON.stringify(slideshow.slides),
        JSON.stringify(slideshow.renderedFiles),
        slideshow.videoPath,
        slideshow.scheduledAt,
        slideshow.postedAt,
        slideshow.error,
        slideshow.createdAt,
        slideshow.updatedAt,
      );
    this.emitChange("deck.updated", slideshow.id);
    return slideshow;
  }

  updateSlideshow(
    id: string,
    patch: Partial<Omit<Slideshow, "id" | "createdAt">>,
  ): Slideshow | null {
    const existing = this.getSlideshow(id);
    if (!existing) return null;
    const next = SlideshowSchema.parse({
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    });
    this.db
      .query(
        `UPDATE slideshows
         SET product_id=?, blueprint_id=?, title=?, caption=?, hashtags_json=?, platform=?, status=?, music_json=?, slides_json=?, rendered_files_json=?, video_path=?, scheduled_at=?, posted_at=?, error=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        next.productId,
        next.blueprintId,
        next.title,
        next.caption,
        JSON.stringify(next.hashtags),
        next.platform,
        next.status,
        next.music ? JSON.stringify(next.music) : null,
        JSON.stringify(next.slides),
        JSON.stringify(next.renderedFiles),
        next.videoPath,
        next.scheduledAt,
        next.postedAt,
        next.error,
        next.updatedAt,
        id,
      );
    this.emitChange("deck.updated", next.id);
    return next;
  }

  deleteSlideshow(id: string): boolean {
    rmSync(this.paths.renderDir(id), { recursive: true, force: true });
    const res = this.db.query("DELETE FROM slideshows WHERE id = ?").run(id);
    if (res.changes > 0) this.emitChange("deck.deleted", id);
    return res.changes > 0;
  }

  private mapSlideshow(r: Record<string, unknown>): Slideshow {
    return SlideshowSchema.parse({
      id: r.id,
      productId: r.product_id ?? null,
      blueprintId: r.blueprint_id ?? null,
      title: r.title,
      caption: r.caption ?? "",
      hashtags: JSON.parse(String(r.hashtags_json ?? "[]")),
      platform: r.platform,
      status: r.status,
      music: r.music_json ? JSON.parse(String(r.music_json)) : null,
      slides: JSON.parse(String(r.slides_json ?? "[]")),
      renderedFiles: JSON.parse(String(r.rendered_files_json ?? "[]")),
      videoPath: r.video_path ?? null,
      scheduledAt: r.scheduled_at ?? null,
      postedAt: r.posted_at ?? null,
      error: r.error ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  // ---- Secrets (0600 file for OAuth tokens) ----

  private readSecrets(): { tokens: Record<string, AccountTokens> } {
    if (!existsSync(this.paths.secrets)) return { tokens: {} };
    try {
      const parsed = JSON.parse(readFileSync(this.paths.secrets, "utf8")) as {
        tokens?: Record<string, AccountTokens>;
      };
      return { tokens: parsed.tokens ?? {} };
    } catch {
      return { tokens: {} };
    }
  }

  private writeSecrets(data: { tokens: Record<string, AccountTokens> }): void {
    writeFileSync(this.paths.secrets, JSON.stringify(data, null, 2), { mode: 0o600 });
  }

  getAccountTokens(accountId: string): AccountTokens | null {
    const raw = this.readSecrets().tokens[accountId];
    return raw ? AccountTokensSchema.parse(raw) : null;
  }

  setAccountTokens(accountId: string, tokens: AccountTokens): void {
    const s = this.readSecrets();
    s.tokens[accountId] = AccountTokensSchema.parse(tokens);
    this.writeSecrets(s);
  }

  deleteAccountTokens(accountId: string): void {
    const s = this.readSecrets();
    delete s.tokens[accountId];
    this.writeSecrets(s);
  }

  // ---- Accounts ----

  listAccounts(platform?: Account["platform"]): Account[] {
    const rows = platform
      ? this.db
          .query<Record<string, unknown>, [string]>(
            "SELECT * FROM accounts WHERE platform = ? ORDER BY updated_at DESC",
          )
          .all(platform)
      : this.db
          .query<Record<string, unknown>, []>(
            "SELECT * FROM accounts ORDER BY updated_at DESC",
          )
          .all();
    return rows.map((r) => this.mapAccount(r));
  }

  getAccount(id: string): Account | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>("SELECT * FROM accounts WHERE id = ?")
      .get(id);
    return row ? this.mapAccount(row) : null;
  }

  upsertAccount(input: {
    platform: Account["platform"];
    externalId: string;
    username?: string | null;
    displayName?: string;
    profileUrl?: string | null;
    scopes?: string;
    expiresAt?: number | null;
    refreshExpiresAt?: number | null;
    tokens?: AccountTokens;
  }): Account {
    const now = Date.now();
    const existing = this.listAccounts(input.platform).find(
      (a) => a.externalId === input.externalId,
    );
    const account = AccountSchema.parse({
      id: existing?.id ?? `acc_${crypto.randomUUID().slice(0, 8)}`,
      platform: input.platform,
      externalId: input.externalId,
      username: input.username ?? existing?.username ?? null,
      displayName: input.displayName ?? existing?.displayName ?? "Account",
      profileUrl: input.profileUrl ?? existing?.profileUrl ?? null,
      scopes: input.scopes ?? existing?.scopes ?? "",
      expiresAt: input.expiresAt ?? existing?.expiresAt ?? null,
      refreshExpiresAt: input.refreshExpiresAt ?? existing?.refreshExpiresAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    this.db
      .query(
        `INSERT OR REPLACE INTO accounts
         (id, platform, external_id, username, display_name, profile_url, scopes, expires_at, refresh_expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        account.id,
        account.platform,
        account.externalId,
        account.username,
        account.displayName,
        account.profileUrl,
        account.scopes,
        account.expiresAt,
        account.refreshExpiresAt,
        account.createdAt,
        account.updatedAt,
      );

    if (input.tokens) {
      this.setAccountTokens(account.id, input.tokens);
    }
    return account;
  }

  deleteAccount(id: string): boolean {
    this.deleteAccountTokens(id);
    const res = this.db.query("DELETE FROM accounts WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapAccount(r: Record<string, unknown>): Account {
    return AccountSchema.parse({
      id: r.id,
      platform: r.platform,
      externalId: r.external_id,
      username: r.username ?? null,
      displayName: r.display_name,
      profileUrl: r.profile_url ?? null,
      scopes: r.scopes ?? "",
      expiresAt: r.expires_at ?? null,
      refreshExpiresAt: r.refresh_expires_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  // ---- Scheduled Jobs & Calendar ----

  listScheduledJobs(filter?: {
    status?: ScheduledJob["status"];
    slideshowId?: string;
  }): ScheduledJob[] {
    let sql = "SELECT * FROM scheduled_jobs";
    const conds: string[] = [];
    const params: string[] = [];
    if (filter?.status) {
      conds.push("status = ?");
      params.push(filter.status);
    }
    if (filter?.slideshowId) {
      conds.push("slideshow_id = ?");
      params.push(filter.slideshowId);
    }
    if (conds.length) sql += ` WHERE ${conds.join(" AND ")}`;
    sql += " ORDER BY scheduled_at ASC";
    const rows = this.db.query<Record<string, unknown>, string[]>(sql).all(...params);
    return rows.map((r) => this.mapScheduledJob(r));
  }

  getScheduledJob(id: string): ScheduledJob | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>(
        "SELECT * FROM scheduled_jobs WHERE id = ?",
      )
      .get(id);
    return row ? this.mapScheduledJob(row) : null;
  }

  createScheduledJob(input: {
    slideshowId: string;
    accountId?: string | null;
    target?: ScheduledJob["target"];
    postMode?: ScheduledJob["postMode"];
    privacyLevel?: ScheduledJob["privacyLevel"];
    mediaFormat?: ScheduledJob["mediaFormat"];
    scheduledAt: number;
    remoteJobId?: string | null;
  }): ScheduledJob {
    const now = Date.now();
    const job = ScheduledJobSchema.parse({
      id: `job_${crypto.randomUUID().slice(0, 8)}`,
      slideshowId: input.slideshowId,
      accountId: input.accountId ?? null,
      target: input.target ?? "tiktok-api",
      postMode: input.postMode ?? "draft",
      privacyLevel: input.privacyLevel ?? "PUBLIC_TO_EVERYONE",
      mediaFormat: input.mediaFormat ?? "photos",
      scheduledAt: input.scheduledAt,
      status: "scheduled",
      remoteJobId: input.remoteJobId ?? null,
      publishId: null,
      externalPostId: null,
      reroutedToDraft: false,
      error: null,
      postedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    this.db
      .query(
        `INSERT INTO scheduled_jobs
         (id, slideshow_id, account_id, target, post_mode, privacy_level, media_format, scheduled_at, status, remote_job_id, publish_id, external_post_id, rerouted_to_draft, error, posted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.id,
        job.slideshowId,
        job.accountId,
        job.target,
        job.postMode,
        job.privacyLevel,
        job.mediaFormat,
        job.scheduledAt,
        job.status,
        job.remoteJobId,
        job.publishId,
        job.externalPostId,
        job.reroutedToDraft ? 1 : 0,
        job.error,
        job.postedAt,
        job.createdAt,
        job.updatedAt,
      );

    this.updateSlideshow(job.slideshowId, {
      status: "scheduled",
      scheduledAt: job.scheduledAt,
    });

    return job;
  }

  updateScheduledJob(
    id: string,
    patch: Partial<Omit<ScheduledJob, "id" | "createdAt">>,
  ): ScheduledJob | null {
    const existing = this.getScheduledJob(id);
    if (!existing) return null;
    const next = ScheduledJobSchema.parse({
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    });
    this.db
      .query(
        `UPDATE scheduled_jobs
         SET slideshow_id=?, account_id=?, target=?, post_mode=?, privacy_level=?, media_format=?, scheduled_at=?, status=?, remote_job_id=?, publish_id=?, external_post_id=?, rerouted_to_draft=?, error=?, posted_at=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        next.slideshowId,
        next.accountId,
        next.target,
        next.postMode,
        next.privacyLevel,
        next.mediaFormat,
        next.scheduledAt,
        next.status,
        next.remoteJobId,
        next.publishId,
        next.externalPostId,
        next.reroutedToDraft ? 1 : 0,
        next.error,
        next.postedAt,
        next.updatedAt,
        id,
      );
    return next;
  }

  getCalendar(options?: { fromMs?: number; toMs?: number }): Array<{
    date: string;
    items: Array<{
      jobId: string;
      slideshowId: string;
      title: string;
      target: ScheduledJob["target"];
      postMode: ScheduledJob["postMode"];
      status: ScheduledJob["status"];
      scheduledAt: number;
      scheduledIso: string;
      soundPageUrl: string | null;
    }>;
  }> {
    const jobs = this.listScheduledJobs().filter((j) => {
      if (j.status === "cancelled") return false;
      if (options?.fromMs && j.scheduledAt < options.fromMs) return false;
      if (options?.toMs && j.scheduledAt > options.toMs) return false;
      return true;
    });

    const grouped = new Map<string, Array<{
      jobId: string;
      slideshowId: string;
      title: string;
      target: ScheduledJob["target"];
      postMode: ScheduledJob["postMode"];
      status: ScheduledJob["status"];
      scheduledAt: number;
      scheduledIso: string;
      soundPageUrl: string | null;
    }>>();

    for (const j of jobs) {
      const iso = new Date(j.scheduledAt).toISOString();
      const day = iso.slice(0, 10);
      const shw = this.getSlideshow(j.slideshowId);
      const entry = {
        jobId: j.id,
        slideshowId: j.slideshowId,
        title: shw?.title ?? j.slideshowId,
        target: j.target,
        postMode: j.postMode,
        status: j.status,
        scheduledAt: j.scheduledAt,
        scheduledIso: iso,
        soundPageUrl: shw?.music?.pageUrl ?? null,
      };
      const arr = grouped.get(day) ?? [];
      arr.push(entry);
      grouped.set(day, arr);
    }

    return Array.from(grouped.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, items]) => ({ date, items }));
  }

  private mapScheduledJob(r: Record<string, unknown>): ScheduledJob {
    return ScheduledJobSchema.parse({
      id: r.id,
      slideshowId: r.slideshow_id,
      accountId: r.account_id ?? null,
      target: r.target,
      postMode: r.post_mode,
      privacyLevel: r.privacy_level,
      mediaFormat: r.media_format,
      scheduledAt: r.scheduled_at,
      status: r.status,
      remoteJobId: r.remote_job_id ?? null,
      publishId: r.publish_id ?? null,
      externalPostId: r.external_post_id ?? null,
      reroutedToDraft: Boolean(r.rerouted_to_draft),
      error: r.error ?? null,
      postedAt: r.posted_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  // ---- Personas (Creator Voices & Authorized Multi-Channel Profiles) ----

  listPersonas(filter?: { productId?: string; accountId?: string; niche?: string }): Persona[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (filter?.productId) {
      clauses.push("product_id = ?");
      params.push(filter.productId);
    }
    if (filter?.accountId) {
      clauses.push("account_id = ?");
      params.push(filter.accountId);
    }
    if (filter?.niche) {
      clauses.push("niche = ?");
      params.push(filter.niche);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .query<Record<string, unknown>, string[]>(
        `SELECT * FROM personas ${where} ORDER BY updated_at DESC`,
      )
      .all(...params);
    return rows.map((r) => this.mapPersona(r));
  }

  getPersona(id: string): Persona | null {
    const row = this.db
      .query<Record<string, unknown>, [string]>("SELECT * FROM personas WHERE id = ?")
      .get(id);
    return row ? this.mapPersona(row) : null;
  }

  createPersona(input: {
    name: string;
    accountId?: string | null;
    productId?: string | null;
    niche?: string;
    voiceProfile?: Persona["voiceProfile"];
    mentionMode?: Persona["mentionMode"];
    textStyle?: Persona["textStyle"];
    defaultWidthPct?: number;
    captionTemplate?: string | null;
    bioTemplate?: string | null;
    visualVibe?: string;
  }): Persona {
    const now = Date.now();
    const persona = PersonaSchema.parse({
      id: `per_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name,
      accountId: input.accountId ?? null,
      productId: input.productId ?? null,
      niche: input.niche ?? "general",
      voiceProfile: input.voiceProfile ?? "genz-casual",
      mentionMode: input.mentionMode ?? "subtle",
      textStyle: input.textStyle ?? "tiktok-warm",
      defaultWidthPct: input.defaultWidthPct ?? 64,
      captionTemplate: input.captionTemplate ?? null,
      bioTemplate: input.bioTemplate ?? null,
      visualVibe: input.visualVibe ?? "",
      createdAt: now,
      updatedAt: now,
    });
    this.db
      .query(
        `INSERT INTO personas
         (id, name, account_id, product_id, niche, voice_profile, mention_mode, text_style, default_width_pct, caption_template, bio_template, visual_vibe, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        persona.id,
        persona.name,
        persona.accountId,
        persona.productId,
        persona.niche,
        persona.voiceProfile,
        persona.mentionMode,
        persona.textStyle,
        persona.defaultWidthPct,
        persona.captionTemplate,
        persona.bioTemplate,
        persona.visualVibe,
        persona.createdAt,
        persona.updatedAt,
      );
    return persona;
  }

  updatePersona(
    id: string,
    patch: Partial<Omit<Persona, "id" | "createdAt">>,
  ): Persona | null {
    const existing = this.getPersona(id);
    if (!existing) return null;
    const next = PersonaSchema.parse({
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    });
    this.db
      .query(
        `UPDATE personas
         SET name=?, account_id=?, product_id=?, niche=?, voice_profile=?, mention_mode=?, text_style=?, default_width_pct=?, caption_template=?, bio_template=?, visual_vibe=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        next.name,
        next.accountId,
        next.productId,
        next.niche,
        next.voiceProfile,
        next.mentionMode,
        next.textStyle,
        next.defaultWidthPct,
        next.captionTemplate,
        next.bioTemplate,
        next.visualVibe,
        next.updatedAt,
        id,
      );
    return next;
  }

  deletePersona(id: string): boolean {
    const res = this.db.query("DELETE FROM personas WHERE id = ?").run(id);
    return res.changes > 0;
  }

  private mapPersona(r: Record<string, unknown>): Persona {
    return PersonaSchema.parse({
      id: r.id,
      name: r.name,
      accountId: r.account_id ?? null,
      productId: r.product_id ?? null,
      niche: r.niche,
      voiceProfile: r.voice_profile,
      mentionMode: r.mention_mode,
      textStyle: r.text_style,
      defaultWidthPct: r.default_width_pct,
      captionTemplate: r.caption_template ?? null,
      bioTemplate: r.bio_template ?? null,
      visualVibe: r.visual_vibe ?? "",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  }

  // ---- Sound Library (Reusable Trending TikTok Audio Pool) ----

  listSounds(filter?: { niche?: string; query?: string }): SavedSound[] {
    const rows = this.db
      .query<Record<string, unknown>, []>(
        "SELECT * FROM sounds ORDER BY COALESCE(source_views, 0) DESC, created_at DESC",
      )
      .all();
    let list = rows.map((r) => this.mapSound(r));
    if (filter?.niche) {
      const n = filter.niche.toLowerCase();
      list = list.filter((s) => s.niche.toLowerCase() === n || s.tags.some((t) => t.toLowerCase() === n));
    }
    if (filter?.query) {
      const q = filter.query.toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          (s.author?.toLowerCase().includes(q) ?? false) ||
          s.notes.toLowerCase().includes(q) ||
          s.musicId.includes(q),
      );
    }
    return list;
  }

  getSound(idOrMusicId: string): SavedSound | null {
    const row = this.db
      .query<Record<string, unknown>, [string, string]>(
        "SELECT * FROM sounds WHERE id = ? OR music_id = ?",
      )
      .get(idOrMusicId, idOrMusicId);
    return row ? this.mapSound(row) : null;
  }

  saveSound(input: {
    musicId: string;
    title?: string;
    author?: string | null;
    niche?: string;
    bpm?: number | null;
    durationSec?: number | null;
    pageUrl?: string | null;
    localPath?: string | null;
    sourcePostUrl?: string | null;
    sourceViews?: number | null;
    tags?: string[];
    notes?: string;
  }): SavedSound {
    const existing = this.getSound(input.musicId);
    const sound = SavedSoundSchema.parse({
      id: existing?.id ?? `snd_${crypto.randomUUID().slice(0, 8)}`,
      musicId: input.musicId,
      title: input.title ?? existing?.title ?? "original sound",
      author: input.author ?? existing?.author ?? null,
      niche: input.niche ?? existing?.niche ?? "general",
      bpm: input.bpm ?? existing?.bpm ?? null,
      durationSec: input.durationSec ?? existing?.durationSec ?? null,
      pageUrl: input.pageUrl ?? existing?.pageUrl ?? null,
      localPath: input.localPath ?? existing?.localPath ?? null,
      sourcePostUrl: input.sourcePostUrl ?? existing?.sourcePostUrl ?? null,
      sourceViews: input.sourceViews ?? existing?.sourceViews ?? null,
      tags: input.tags ?? existing?.tags ?? [],
      notes: input.notes ?? existing?.notes ?? "",
      createdAt: existing?.createdAt ?? Date.now(),
    });
    this.db
      .query(
        `INSERT OR REPLACE INTO sounds
         (id, music_id, title, author, niche, bpm, duration_sec, page_url, local_path, source_post_url, source_views, tags_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sound.id,
        sound.musicId,
        sound.title,
        sound.author,
        sound.niche,
        sound.bpm,
        sound.durationSec,
        sound.pageUrl,
        sound.localPath,
        sound.sourcePostUrl,
        sound.sourceViews,
        JSON.stringify(sound.tags),
        sound.notes,
        sound.createdAt,
      );
    this.emitChange("sound.updated", sound.id);
    return sound;
  }

  deleteSound(id: string): boolean {
    const res = this.db.query("DELETE FROM sounds WHERE id = ? OR music_id = ?").run(id, id);
    return res.changes > 0;
  }

  private mapSound(r: Record<string, unknown>): SavedSound {
    return SavedSoundSchema.parse({
      id: r.id,
      musicId: r.music_id,
      title: r.title,
      author: r.author ?? null,
      niche: r.niche,
      bpm: r.bpm ?? null,
      durationSec: r.duration_sec ?? null,
      pageUrl: r.page_url ?? null,
      localPath: r.local_path ?? null,
      sourcePostUrl: r.source_post_url ?? null,
      sourceViews: r.source_views ?? null,
      tags: JSON.parse(String(r.tags_json ?? "[]")),
      notes: r.notes ?? "",
      createdAt: r.created_at,
    });
  }
}
