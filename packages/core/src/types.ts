import { z } from "zod";

export const PlatformProfileSchema = z.enum([
  "tiktok-9x16",
  "instagram-4x5",
  "square-1x1",
]);
export type PlatformProfile = z.infer<typeof PlatformProfileSchema>;

export const PLATFORM_DIMENSIONS: Record<
  PlatformProfile,
  { width: number; height: number; label: string }
> = {
  "tiktok-9x16": { width: 1080, height: 1920, label: "TikTok / Reels / Shorts (9:16)" },
  "instagram-4x5": { width: 1080, height: 1350, label: "Instagram Carousel (4:5)" },
  "square-1x1": { width: 1080, height: 1080, label: "Square Carousel (1:1)" },
};

export const TextStyleSchema = z.enum([
  "outline",
  "shadow",
  "plain",
  "pill",
  "glass-pill",
  "tiktok-warm",
]);
export type TextStyle = z.infer<typeof TextStyleSchema>;

export const VoiceProfileSchema = z.enum([
  "observant-human",
  "genz-casual",
  "emotion-arc",
  "coach-direct",
]);
export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export const TextAlignSchema = z.enum(["left", "center", "right"]);
export type TextAlign = z.infer<typeof TextAlignSchema>;

export const TextBlockSchema = z.object({
  id: z.string().min(1).default(() => crypto.randomUUID()),
  text: z.string().max(600),
  /** Center X position as percentage of canvas width (0-100). */
  x: z.number().min(0).max(100).default(50),
  /** Center Y position as percentage of canvas height (0-100). */
  y: z.number().min(0).max(100).default(50),
  /** Max box width as percentage of canvas width (15-95). */
  width: z.number().min(15).max(95).default(82),
  align: TextAlignSchema.default("center"),
  fontFamily: z.string().default("TikTok Sans"),
  color: z.string().default("#ffffff"),
  outlineColor: z.string().optional(),
  backgroundColor: z.string().optional(),
  /** Relative font size multiplier where 1.0 = ~54px on a 1080px canvas. */
  fontScale: z.number().min(0.4).max(3.0).default(1.0),
  weight: z.number().int().min(300).max(900).default(700),
  italic: z.boolean().default(false),
  style: TextStyleSchema.default("outline"),
  lineHeight: z.number().min(0.95).max(1.8).default(1.2),
});
export type TextBlock = z.infer<typeof TextBlockSchema>;

export const SlideKindSchema = z.enum(["photo", "graphic", "text-card"]);
export type SlideKind = z.infer<typeof SlideKindSchema>;

export const ImageOverlaySchema = z.object({
  id: z.string().min(1).default(() => crypto.randomUUID()),
  imageAssetId: z.string().nullable().default(null),
  imagePath: z.string().nullable().default(null),
  /** Center X position as percentage of canvas width (0-100). */
  x: z.number().min(0).max(100).default(20),
  /** Center Y position as percentage of canvas height (0-100). */
  y: z.number().min(0).max(100).default(31),
  /** Box width as percentage of canvas width (8-90). */
  width: z.number().min(8).max(90).default(30),
  borderRadius: z.number().min(0).max(64).default(12),
  shadow: z.boolean().default(true),
  backgroundColor: z.string().nullable().default("#ffffff"),
});
export type ImageOverlay = z.infer<typeof ImageOverlaySchema>;

export const SlideSchema = z.object({
  id: z.string().min(1).default(() => crypto.randomUUID()),
  kind: SlideKindSchema.default("photo"),
  imageAssetId: z.string().nullable().default(null),
  /** Optional direct local file path or data/http URL for quick rendering. */
  imagePath: z.string().nullable().default(null),
  backgroundColor: z.string().default("#111114"),
  backgroundGradient: z.string().nullable().default(null),
  fit: z.enum(["cover", "contain"]).default("cover"),
  /** Subtle dark scrim over photo (0..0.7) for automatic readability. */
  scrimOpacity: z.number().min(0).max(0.75).default(0),
  /** Optional exposure lift (0.8..1.3, default 1.0) calibrated to TikTok PhotoModeBrightnessConfig (enhanceLimit=1.2). */
  exposureBoost: z.number().min(0.8).max(1.3).optional(),
  overlays: z.array(ImageOverlaySchema).default([]),
  texts: z.array(TextBlockSchema).default([]),
  imagePrompt: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});
export type Slide = z.infer<typeof SlideSchema>;

export const BrandBriefSchema = z.object({
  tagline: z.string().default(""),
  audience: z.string().default(""),
  painPoints: z.array(z.string()).default([]),
  contentAngles: z.array(z.string()).default([]),
  toneOfVoice: z.string().default(""),
  competitors: z.array(z.string()).default([]),
  searchQueries: z.array(z.string()).default([]),
  doNotSay: z.array(z.string()).default([]),
});
export type BrandBrief = z.infer<typeof BrandBriefSchema>;

export const MentionModeSchema = z.enum(["caption-only", "subtle", "direct"]);
export type MentionMode = z.infer<typeof MentionModeSchema>;

export const ProductSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().nullable().default(null),
  niche: z.string().default("general"),
  mentionMode: MentionModeSchema.default("caption-only"),
  brief: BrandBriefSchema.prefault({}),
  /** Optional local library asset ID of the product/app icon (auto-fetched on onboarding). */
  iconAssetId: z.string().nullable().optional(),
  /** Optional local library asset IDs of App Store / product screenshots. */
  screenshotAssetIds: z.array(z.string()).optional(),
  /** Optional Apple App Store numeric trackId (e.g. "1660982988"). */
  appStoreId: z.string().nullable().optional(),
  /** Top suggested niche IDs from NICHE_CATALOG during onboarding. */
  suggestedNicheIds: z.array(z.string()).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Product = z.infer<typeof ProductSchema>;

export const AssetOriginSchema = z.enum([
  "upload",
  "pinterest",
  "unsplash",
  "generated",
  "research",
]);
export type AssetOrigin = z.infer<typeof AssetOriginSchema>;

export const AssetSchema = z.object({
  id: z.string().min(1),
  filename: z.string().min(1),
  filePath: z.string().min(1),
  folder: z.string().default("general"),
  origin: AssetOriginSchema.default("upload"),
  contentType: z.string().default("image/jpeg"),
  bytes: z.number().int().nonnegative().default(0),
  width: z.number().int().positive().nullable().default(null),
  height: z.number().int().positive().nullable().default(null),
  alt: z.string().nullable().default(null),
  tags: z.array(z.string()).default([]),
  productId: z.string().nullable().default(null),
  createdAt: z.number(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const BlueprintSlideSchema = z.object({
  index: z.number().int().nonnegative(),
  role: z.enum(["hook", "body", "proof", "list-item", "cta", "plug"]).default("body"),
  kind: SlideKindSchema.default("photo"),
  visualDescription: z.string().default(""),
  searchQueries: z.array(z.string()).default([]),
  texts: z.array(TextBlockSchema).default([]),
});
export type BlueprintSlide = z.infer<typeof BlueprintSlideSchema>;

export const BlueprintLookSchema = z.object({
  description: z.string().default(""),
  paletteWords: z.string().default(""),
  lighting: z.string().default(""),
});
export type BlueprintLook = z.infer<typeof BlueprintLookSchema>;

export const MusicTrackSchema = z.object({
  id: z.string().min(1),
  title: z.string().default("original sound"),
  author: z.string().nullable().default(null),
  durationSec: z.number().nonnegative().nullable().default(null),
  /** Canonical TikTok sound page, e.g. https://www.tiktok.com/music/original-sound-7566846619828718367 */
  pageUrl: z.string().nullable().default(null),
  /** Direct CDN audio stream URL as observed at scrape time (may expire). */
  playUrl: z.string().nullable().default(null),
  /** Locally cached MP3/M4A file under <dataDir>/audio/ for offline FFmpeg video export. */
  localPath: z.string().nullable().default(null),
});
export type MusicTrack = z.infer<typeof MusicTrackSchema>;

export const BlueprintSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  niche: z.string().default("general"),
  platform: PlatformProfileSchema.default("tiktok-9x16"),
  sourceUrl: z.string().nullable().default(null),
  sourceHandle: z.string().nullable().default(null),
  views: z.number().int().nonnegative().nullable().default(null),
  followers: z.number().int().nonnegative().nullable().default(null),
  hookPattern: z.string().default(""),
  look: BlueprintLookSchema.prefault({}),
  music: MusicTrackSchema.nullable().default(null),
  slides: z.array(BlueprintSlideSchema).min(1),
  tags: z.array(z.string()).default([]),
  favourite: z.boolean().default(false),
  createdAt: z.number(),
});
export type Blueprint = z.infer<typeof BlueprintSchema>;

export const SlideshowStatusSchema = z.enum([
  "draft",
  "rendered",
  "scheduled",
  "posted",
  "failed",
]);
export type SlideshowStatus = z.infer<typeof SlideshowStatusSchema>;

export const SlideshowSchema = z.object({
  id: z.string().min(1),
  productId: z.string().nullable().default(null),
  blueprintId: z.string().nullable().default(null),
  title: z.string().max(90),
  caption: z.string().max(2200).default(""),
  hashtags: z.array(z.string()).default([]),
  platform: PlatformProfileSchema.default("tiktok-9x16"),
  status: SlideshowStatusSchema.default("draft"),
  music: MusicTrackSchema.nullable().default(null),
  slides: z.array(SlideSchema).min(1).max(35),
  renderedFiles: z.array(z.string()).default([]),
  videoPath: z.string().nullable().default(null),
  scheduledAt: z.number().nullable().default(null),
  postedAt: z.number().nullable().default(null),
  error: z.string().nullable().default(null),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Slideshow = z.infer<typeof SlideshowSchema>;

export const AiProviderIdSchema = z.enum([
  "claude-cli",
  "codex-cli",
  "gemini-cli",
  "local-openai",
]);
export type AiProviderId = z.infer<typeof AiProviderIdSchema>;

export const AppSettingsSchema = z.object({
  aiProvider: AiProviderIdSchema.default("claude-cli"),
  aiModel: z.string().nullable().default(null),
  localOpenAiUrl: z.string().default("http://localhost:11434/v1"),
  localOpenAiModel: z.string().default("llama3.2"),
  defaultPlatform: PlatformProfileSchema.default("tiktok-9x16"),
  autoContrast: z.boolean().default(true),
  unsplashAccessKey: z.string().nullable().default(null),
  imageProvider: z.enum(["auto", "pinterest", "unsplash", "ai"]).default("auto"),
  /** Optional self-hosted Cloudflare Workers + R2 relay URL (e.g. https://relay.yourdomain.com). */
  relayUrl: z.string().nullable().default(null),
  /** Shared bearer secret configured on your Cloudflare Worker (`RELAY_SECRET`). */
  relaySecret: z.string().nullable().default(null),
  /** Optional Chrome / Chrome Beta remote-debugging CDP URL (e.g. http://127.0.0.1:9222). */
  chromeCdpUrl: z.string().nullable().default(null),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const AccountPlatformSchema = z.enum(["tiktok", "instagram", "youtube"]);
export type AccountPlatform = z.infer<typeof AccountPlatformSchema>;

export const AccountSchema = z.object({
  id: z.string().min(1),
  platform: AccountPlatformSchema,
  externalId: z.string().min(1),
  username: z.string().nullable().default(null),
  displayName: z.string().default("Account"),
  profileUrl: z.string().nullable().default(null),
  scopes: z.string().default(""),
  expiresAt: z.number().nullable().default(null),
  refreshExpiresAt: z.number().nullable().default(null),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Account = z.infer<typeof AccountSchema>;

export const AccountTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().nullable().default(null),
});
export type AccountTokens = z.infer<typeof AccountTokensSchema>;

export const PublishTargetSchema = z.enum([
  "tiktok-api",
  "tiktok-studio",
  "instagram",
  "youtube-shorts",
  "publish-pack",
]);
export type PublishTarget = z.infer<typeof PublishTargetSchema>;

export const PublishModeSchema = z.enum(["direct", "draft"]);
export type PublishMode = z.infer<typeof PublishModeSchema>;

export const PrivacyLevelSchema = z.enum([
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
]);
export type PrivacyLevel = z.infer<typeof PrivacyLevelSchema>;

export const ScheduledJobStatusSchema = z.enum([
  "scheduled",
  "running",
  "posted",
  "failed",
  "cancelled",
]);
export type ScheduledJobStatus = z.infer<typeof ScheduledJobStatusSchema>;

export const ScheduledJobSchema = z.object({
  id: z.string().min(1),
  slideshowId: z.string().min(1),
  accountId: z.string().nullable().default(null),
  target: PublishTargetSchema.default("tiktok-api"),
  postMode: PublishModeSchema.default("draft"),
  privacyLevel: PrivacyLevelSchema.default("PUBLIC_TO_EVERYONE"),
  mediaFormat: z.enum(["photos", "video"]).default("photos"),
  scheduledAt: z.number(),
  status: ScheduledJobStatusSchema.default("scheduled"),
  remoteJobId: z.string().nullable().default(null),
  publishId: z.string().nullable().default(null),
  externalPostId: z.string().nullable().default(null),
  reroutedToDraft: z.boolean().default(false),
  error: z.string().nullable().default(null),
  postedAt: z.number().nullable().default(null),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type ScheduledJob = z.infer<typeof ScheduledJobSchema>;

export const PersonaSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  accountId: z.string().nullable().default(null),
  productId: z.string().nullable().default(null),
  niche: z.string().default("general"),
  voiceProfile: VoiceProfileSchema.default("genz-casual"),
  mentionMode: MentionModeSchema.default("subtle"),
  textStyle: TextStyleSchema.default("tiktok-warm"),
  /** Preferred text block width % (55..84; narrow 58..66 gives classic viral stacked look). */
  defaultWidthPct: z.number().min(45).max(84).default(64),
  /** Optional recurring signature caption template (e.g. "made my night actually @Brand #niche"). */
  captionTemplate: z.string().nullable().default(null),
  /** Optional channel bio copy (e.g. "Download YouCan | add me: @handle"). */
  bioTemplate: z.string().nullable().default(null),
  /** Visual vibe prompt hint for photo sourcing (e.g. "dim gym mirror selfies and cozy late-night room"). */
  visualVibe: z.string().default(""),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Persona = z.infer<typeof PersonaSchema>;

export const SavedSoundSchema = z.object({
  id: z.string().min(1),
  musicId: z.string().min(1),
  title: z.string().default("original sound"),
  author: z.string().nullable().default(null),
  niche: z.string().default("general"),
  bpm: z.number().positive().nullable().default(null),
  durationSec: z.number().nonnegative().nullable().default(null),
  pageUrl: z.string().nullable().default(null),
  localPath: z.string().nullable().default(null),
  sourcePostUrl: z.string().nullable().default(null),
  sourceViews: z.number().int().nonnegative().nullable().default(null),
  tags: z.array(z.string()).default([]),
  notes: z.string().default(""),
  createdAt: z.number(),
});
export type SavedSound = z.infer<typeof SavedSoundSchema>;
