export type PlatformProfile = "tiktok-9x16" | "instagram-4x5" | "square-1x1";
export type TextStyle = "outline" | "shadow" | "plain" | "pill" | "glass-pill" | "tiktok-warm";
export type VoiceProfile = "observant-human" | "genz-casual" | "emotion-arc" | "coach-direct";

export interface TextBlock {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  align: "left" | "center" | "right";
  fontFamily: string;
  color: string;
  backgroundColor?: string;
  fontScale: number;
  weight: number;
  italic: boolean;
  style: TextStyle;
  lineHeight: number;
}

export interface ImageOverlay {
  id: string;
  imageAssetId?: string | null;
  imagePath?: string | null;
  x: number;
  y: number;
  width: number;
  borderRadius: number;
  shadow: boolean;
  backgroundColor?: string | null;
}

export interface Slide {
  id: string;
  kind: "photo" | "text-card" | "graphic" | "collage";
  imageAssetId?: string | null;
  imagePath?: string | null;
  backgroundColor: string;
  backgroundGradient?: string | null;
  fit: "cover" | "contain";
  scrimOpacity: number;
  exposureBoost?: number;
  overlays: ImageOverlay[];
  texts: TextBlock[];
  imagePrompt?: string | null;
  notes?: string | null;
}

export interface MusicTrack {
  id: string;
  title: string;
  author: string | null;
  durationSec: number | null;
  pageUrl: string | null;
  playUrl: string | null;
  localPath: string | null;
}

export interface Slideshow {
  id: string;
  productId: string | null;
  blueprintId: string | null;
  title: string;
  caption: string;
  hashtags: string[];
  platform: PlatformProfile;
  status: "draft" | "rendered" | "scheduled" | "posted" | "failed";
  music: MusicTrack | null;
  slides: Slide[];
  renderedFiles: string[];
  videoPath: string | null;
  scheduledAt: number | null;
  postedAt: number | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface Product {
  id: string;
  name: string;
  url: string | null;
  niche: string;
  mentionMode: "caption-only" | "subtle" | "direct";
}

export interface Asset {
  id: string;
  filename: string;
  filePath: string;
  folder: string;
  origin: string;
  alt: string | null;
  tags: string[];
  productId: string | null;
  createdAt: number;
}

export interface SavedSound {
  id: string;
  musicId: string;
  title: string;
  author: string | null;
  niche: string;
  bpm: number | null;
  durationSec: number | null;
  pageUrl: string | null;
  localPath: string | null;
}

export interface Persona {
  id: string;
  name: string;
  productId: string | null;
  niche: string;
  voiceProfile: VoiceProfile;
  textStyle: TextStyle;
  defaultWidthPct: number;
}

export interface LintIssue {
  severity: "error" | "warning";
  location: string;
  rule: string;
  match: string;
  suggestion: string;
}

export interface LintReport {
  passed: boolean;
  score: number;
  errorCount: number;
  warningCount: number;
  issues: LintIssue[];
  metrics: {
    slideCount: number;
    perSlideWords: number[];
    perSlideReadSec: number[];
    estimatedDeckReadSec: number;
    hashtagCount: number;
    captionWordsWithoutHashtags: number;
  };
}

export interface BackgroundJob {
  id: string;
  kind: string;
  label: string;
  status: "queued" | "running" | "succeeded" | "failed";
  progress: number;
  message: string;
  result: unknown;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface StockCandidate {
  id: string;
  source: "pinterest" | "unsplash";
  imageUrl: string;
  thumbUrl: string;
  pageUrl: string;
  width: number | null;
  height: number | null;
  alt: string;
}

export interface ViralHookFormula {
  id: string;
  name: string;
  pattern: string;
  example: string;
  bestVoice: VoiceProfile;
}

export interface FontSpec {
  name: string;
  role: string;
  cssFamily?: string;
  googleFamily?: string;
  localFontFaces?: Array<{ family: string; file: string; weight: string; style?: "normal" | "italic" }>;
}

export interface Blueprint {
  id: string;
  name: string;
  niche: string;
  platform?: PlatformProfile;
  sourceUrl: string | null;
  sourceHandle?: string | null;
  views?: number | null;
  followers?: number | null;
  hookPattern?: string;
  look?: {
    description?: string;
    paletteWords?: string;
    lighting?: string;
  };
  music?: MusicTrack | null;
  tags: string[];
  favourite?: boolean;
  slides: Array<{
    index?: number;
    role: string;
    kind?: "photo" | "graphic" | "text-card";
    visualDescription?: string;
    searchQueries?: string[];
    texts?: TextBlock[];
  }>;
  createdAt: number;
}

export interface ConnectedAccount {
  id: string;
  platform: "tiktok" | "instagram" | "youtube";
  handle: string;
  displayName: string;
}

export interface CalendarEntry {
  job: {
    id: string;
    slideshowId: string;
    accountId: string | null;
    target: "tiktok-api" | "tiktok-studio" | "instagram" | "youtube-shorts" | "publish-pack";
    postMode: "draft" | "direct";
    mediaFormat: "photos" | "video";
    scheduledAt: number;
    status: "scheduled" | "running" | "posted" | "failed" | "cancelled";
    error: string | null;
    postedAt: number | null;
  };
  slideshow: {
    id: string;
    title: string;
    slideCount: number;
    status: string;
  } | null;
  account: {
    id: string;
    platform: string;
    handle: string;
  } | null;
}

export interface BeatAnalysisResult {
  sound: SavedSound;
  beats: {
    durationMs: number;
    timeMs: number[];
    energy: number[];
    value: number[];
    estimatedBpm: number;
  };
  plan: {
    slideDurationsSec: number[];
    cutPointsSec: number[];
    avgBeatErrorMs: number;
    totalDurationSec: number;
    estimatedBpm: number;
    beatsDetected: number;
  };
}

export interface SystemStatus {
  dataDir: string;
  exportRoot?: string;
  mcpUrl: string;
  stdioEntryPath?: string;
  settings: {
    aiProvider: "claude-cli" | "codex-cli" | "gemini-cli" | "local-openai";
    aiModel?: string | null;
    localOpenAiUrl?: string;
    localOpenAiModel?: string;
    chromeCdpUrl?: string | null;
    autoContrast?: boolean;
    relayUrl?: string | null;
  };
  relay?: {
    configured: boolean;
    url: string | null;
    hasSecret: boolean;
    source: "env" | "settings" | "none";
  };
  counts: Record<string, number>;
  providers: Array<{ id: string; available: boolean; detail: string }>;
  auth?: {
    configuredCdpUrl: string | null;
    discoveredDevTools: Array<{
      channel: string;
      port: number;
      wsUrl: string;
    }>;
    cdp: {
      reachable: boolean;
      cdpUrl: string;
      browser: string | null;
      error: string | null;
    } | null;
    services: Array<{
      service: "tiktok" | "pinterest";
      profileExists: boolean;
      persistentSignedIn: boolean;
      cookieCount: number;
      cdpSignedIn: boolean | null;
      effectiveMode: "cdp" | "persistent" | "anonymous";
    }>;
    hints: string[];
  };
}

export interface MobileShareResult {
  url: string;
  lanIp: string;
  port: number;
  qrSvg: string;
  expiresAt: number;
  exportDir: string | null;
  slideCount: number;
  hasVideo: boolean;
  files: Array<{ name: string; path: string; kind: "slide" | "video" }>;
}

export interface DeckReviewReport {
  cohesionScore: number;
  passed: boolean;
  weakestSlideIndex: number | null;
  summary: string;
  slideFindings: Array<{
    slideIndex: number;
    score: number;
    issues: string[];
    recommendedAction:
      | "none"
      | "repick-photo"
      | "adjust-placement"
      | "increase-scrim"
      | "rewrite-copy";
  }>;
}

export interface HookVariant {
  formula: string;
  text: string;
  why: string;
}
