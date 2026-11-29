import type {
  Asset,
  BackgroundJob,
  BeatAnalysisResult,
  Blueprint,
  CalendarEntry,
  ConnectedAccount,
  DeckReviewReport,
  FontSpec,
  HookVariant,
  LintReport,
  MobileShareResult,
  Persona,
  Product,
  SavedSound,
  Slide,
  Slideshow,
  StockCandidate,
  SystemStatus,
  ViralHookFormula,
  VoiceProfile,
} from "./types";

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error(data?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const studioApi = {
  health: () => apiFetch<{ ok: boolean; port: number; dataDir: string }>("/api/health"),
  status: () => apiFetch<SystemStatus>("/api/status"),

  updateSettings: (patch: {
    aiProvider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    chromeCdpUrl?: string | null;
    localOpenAiUrl?: string;
    localOpenAiModel?: string;
    relayUrl?: string | null;
    relaySecret?: string | null;
  }) =>
    apiFetch<{ aiProvider: string; relayUrl?: string | null }>("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  testRelay: (body?: { relayUrl?: string; relaySecret?: string }) =>
    apiFetch<{ ok: boolean; status: number; service?: string; detail: string }>("/api/relay/test", {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),

  claimTikTokAccount: (state: string, code: string) =>
    apiFetch<ConnectedAccount>("/api/accounts/claim-tiktok", {
      method: "POST",
      body: JSON.stringify({ state, code }),
    }),

  importAuthFromCdp: (service: "tiktok" | "pinterest" = "tiktok", cdpUrl?: string) =>
    apiFetch<{
      service: string;
      cdpUrl: string;
      importedCookies: number;
      signedIn: boolean;
      detail: string;
    }>("/api/auth/import-cdp", {
      method: "POST",
      body: JSON.stringify({ service, cdpUrl }),
    }),

  startAuthQrLogin: (service: "tiktok" | "pinterest" = "tiktok") =>
    apiFetch<BackgroundJob>("/api/auth/login-qr", {
      method: "POST",
      body: JSON.stringify({ service }),
    }),

  listSlideshows: () => apiFetch<Slideshow[]>("/api/slideshows"),
  getSlideshow: (id: string) => apiFetch<Slideshow>(`/api/slideshows/${encodeURIComponent(id)}`),
  createSlideshow: (body: Partial<Slideshow> & { title: string; slides: Slide[] }) =>
    apiFetch<Slideshow>("/api/slideshows", { method: "POST", body: JSON.stringify(body) }),
  updateSlideshow: (id: string, patch: Partial<Slideshow>) =>
    apiFetch<Slideshow>(`/api/slideshows/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteSlideshow: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/slideshows/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  previewHtml: (id: string, slide: Slide, showSafeZones: boolean, signal?: AbortSignal) =>
    apiFetch<{ html: string; width: number; height: number }>(
      `/api/slideshows/${encodeURIComponent(id)}/preview-html`,
      {
        method: "POST",
        body: JSON.stringify({ slide, showSafeZones }),
        signal,
      },
    ),

  previewAllHtml: (id: string, slides: Slide[], signal?: AbortSignal) =>
    apiFetch<{ width: number; height: number; slides: Array<{ id: string; html: string }> }>(
      `/api/slideshows/${encodeURIComponent(id)}/preview-all`,
      {
        method: "POST",
        body: JSON.stringify({ slides }),
        signal,
      },
    ),

  lintSlideshow: (
    id: string,
    body: {
      title: string;
      caption: string;
      hashtags: string[];
      slides: Slide[];
      voiceProfile?: VoiceProfile;
    },
  ) =>
    apiFetch<LintReport>(`/api/slideshows/${encodeURIComponent(id)}/lint`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  optimizeLayout: (id: string) =>
    apiFetch<{ slideshow?: Slideshow | null; adjustments?: Array<unknown> }>(
      `/api/slideshows/${encodeURIComponent(id)}/optimize-layout`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  renderSlideshow: (id: string, showSafeZones = false) =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/render`, {
      method: "POST",
      body: JSON.stringify({ showSafeZones }),
    }),

  exportVideo: (
    id: string,
    opts: {
      format?: "standard" | "micro-loop";
      beatSync?: boolean;
      soundId?: string;
      targetTotalSec?: number;
      mute?: boolean;
    },
  ) =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/video`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),

  generateDraft: (body: {
    topic: string;
    productId?: string;
    slideCount?: number;
    platform?: string;
    provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) =>
    apiFetch<BackgroundJob>("/api/slideshows/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  generateMicroLoop: (body: {
    topic: string;
    slideCount?: number;
    productId?: string;
    personaId?: string;
    soundId?: string;
    voiceProfile?: VoiceProfile;
    hookFormulaId?: string;
    provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) =>
    apiFetch<BackgroundJob>("/api/slideshows/micro-loop", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  generateBatch: (body: {
    topic: string;
    count?: number;
    slideCount?: number;
    productId?: string;
    provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
  }) =>
    apiFetch<BackgroundJob>("/api/slideshows/batch", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  rewriteSlide: (
    id: string,
    body: {
      slideIndex: number;
      text: string;
      mode?: "sharper" | "shorter" | "casual" | "hook" | "custom";
      instruction?: string;
      voiceProfile?: VoiceProfile;
      provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    },
  ) =>
    apiFetch<{ text: string }>(`/api/slideshows/${encodeURIComponent(id)}/rewrite-slide`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  generateSlideImage: (
    id: string,
    body: {
      slideIndex: number;
      subject?: string;
      aesthetic?: string;
    },
  ) =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/generate-image`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  createMobileShare: (id: string) =>
    apiFetch<MobileShareResult>(`/api/slideshows/${encodeURIComponent(id)}/mobile-share`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  polishSlideshow: (id: string) =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/polish`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  reviewDeck: (
    id: string,
    provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai",
  ) =>
    apiFetch<DeckReviewReport>(`/api/slideshows/${encodeURIComponent(id)}/review`, {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),

  generateHookVariants: (
    id: string,
    body: {
      slideIndex?: number;
      currentText?: string;
      voiceProfile?: VoiceProfile;
      provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    },
  ) =>
    apiFetch<{ variants: HookVariant[] }>(
      `/api/slideshows/${encodeURIComponent(id)}/hook-variants`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  generateCollageSlide: (
    id: string,
    body: {
      topic: string;
      itemCount?: number;
      aesthetic?: string;
      insertAt?: number;
      provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    },
  ) =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/collage`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  importSoundFromUrl: (url: string, niche?: string) =>
    apiFetch<BackgroundJob>("/api/sounds/import-url", {
      method: "POST",
      body: JSON.stringify({ url, niche }),
    }),

  uploadAsset: (body: {
    filename: string;
    dataUrl: string;
    folder?: string;
    alt?: string;
    productId?: string | null;
  }) =>
    apiFetch<Asset>("/api/assets/upload", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  fillImages: (id: string, source: "pinterest" | "unsplash" | "ai" = "pinterest") =>
    apiFetch<BackgroundJob>(`/api/slideshows/${encodeURIComponent(id)}/fill-images`, {
      method: "POST",
      body: JSON.stringify({ source }),
    }),

  listProducts: () => apiFetch<Product[]>("/api/products"),
  createProduct: (body: {
    name: string;
    url?: string;
    niche?: string;
    description?: string;
    mentionMode?: "caption-only" | "subtle" | "direct";
  }) => apiFetch<Product>("/api/products", { method: "POST", body: JSON.stringify(body) }),
  deleteProduct: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/products/${encodeURIComponent(id)}`, { method: "DELETE" }),
  onboardProductUrl: (url: string, mentionMode: "caption-only" | "subtle" | "direct" = "subtle") =>
    apiFetch<BackgroundJob>("/api/products/onboard-url", {
      method: "POST",
      body: JSON.stringify({ url, mentionMode }),
    }),

  listBlueprints: (q?: string, niche?: string) => {
    const qs = new URLSearchParams();
    if (q) qs.set("q", q);
    if (niche) qs.set("niche", niche);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<Blueprint[]>(`/api/blueprints${suffix}`);
  },
  remakeBlueprint: (
    blueprintId: string,
    body: {
      topic?: string;
      productId?: string;
      provider?: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    },
  ) =>
    apiFetch<BackgroundJob>(`/api/blueprints/${encodeURIComponent(blueprintId)}/remake`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  exploreNiche: (body: {
    query: string;
    productId?: string;
    limit?: number;
    sortBy?: "views" | "virality" | "recent";
    maxAgeDays?: number;
  }) =>
    apiFetch<BackgroundJob>("/api/research/learn", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  listPersonas: () => apiFetch<Persona[]>("/api/personas"),
  createPersona: (body: {
    name: string;
    productId?: string | null;
    niche?: string;
    voiceProfile?: VoiceProfile;
    textStyle?: "outline" | "shadow" | "plain" | "pill" | "glass-pill" | "tiktok-warm";
    defaultWidthPct?: number;
    visualVibe?: string;
  }) => apiFetch<Persona>("/api/personas", { method: "POST", body: JSON.stringify(body) }),
  deletePersona: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/personas/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listSounds: () => apiFetch<SavedSound[]>("/api/sounds"),
  deleteSound: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/sounds/${encodeURIComponent(id)}`, { method: "DELETE" }),
  analyzeSoundBeats: (id: string, slideCount: number) =>
    apiFetch<BeatAnalysisResult>(`/api/sounds/${encodeURIComponent(id)}/beats`, {
      method: "POST",
      body: JSON.stringify({ slideCount }),
    }),

  listAccounts: () => apiFetch<ConnectedAccount[]>("/api/accounts"),
  getCalendar: () => apiFetch<CalendarEntry[]>("/api/calendar"),
  scheduleSlideshow: (body: {
    slideshowId: string;
    accountId?: string | null;
    target?: "tiktok-api" | "tiktok-studio" | "instagram" | "youtube-shorts" | "publish-pack";
    postMode?: "draft" | "direct";
    mediaFormat?: "photos" | "video";
    scheduledAt: number;
  }) =>
    apiFetch<CalendarEntry["job"]>("/api/calendar/schedule", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cancelScheduledJob: (id: string) =>
    apiFetch<CalendarEntry["job"]>(`/api/calendar/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
    }),
  runSchedulerTick: () =>
    apiFetch<{
      syncedRemote: number;
      executedLocal: number;
      failedLocal: number;
      details: Array<{ jobId: string; status: string; note?: string }>;
    }>("/api/calendar/tick", { method: "POST" }),
  exportPublishPack: (id: string) =>
    apiFetch<{ packDir: string; files: string[] }>(
      `/api/slideshows/${encodeURIComponent(id)}/publish-pack`,
      { method: "POST" },
    ),

  listAssets: () => apiFetch<Asset[]>("/api/assets"),
  listFonts: () => apiFetch<FontSpec[]>("/api/fonts"),
  listHooks: () => apiFetch<ViralHookFormula[]>("/api/hooks"),
  listJobs: () => apiFetch<BackgroundJob[]>("/api/jobs"),

  searchImages: (query: string, source: "pinterest" | "unsplash" = "pinterest") =>
    apiFetch<StockCandidate[]>("/api/images/search", {
      method: "POST",
      body: JSON.stringify({ query, source, limit: 12 }),
    }),

  downloadImage: (imageUrl: string, alt?: string, productId?: string) =>
    apiFetch<Asset>("/api/images/download", {
      method: "POST",
      body: JSON.stringify({ imageUrl, alt, productId }),
    }),

  generateIosFolder: (body: {
    folderTitle: string;
    apps: Array<{ name: string; isFavorite?: boolean; badge?: string }>;
    theme?: "mauve" | "cream" | "sage" | "slate" | "midnight";
    subtitle?: string;
    productId?: string;
  }) =>
    apiFetch<{ asset: Asset }>("/api/images/ios-folder", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  generateEditorialCard: (body: {
    appName: string;
    description: string;
    callouts: string[];
    screenshotUrl?: string;
    runningHeader?: string;
    handleTag?: string;
    theme?: "cream-blush" | "cream-sage" | "cream-lavender" | "cream-butter";
    productId?: string;
  }) =>
    apiFetch<{ asset: Asset }>("/api/images/editorial-card", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  localFileUrl: (absPath: string, bust?: number) =>
    `/api/files?path=${encodeURIComponent(absPath)}${bust ? `&v=${bust}` : ""}`,

  assetFileUrl: (assetId: string) => `/api/assets/${encodeURIComponent(assetId)}/file`,
};
