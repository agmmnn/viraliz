export interface LocalFontFace {
  family: string;
  /** Filename inside packages/renderer/assets/fonts/ */
  file: string;
  /** CSS font-weight descriptor (e.g. "700" or "300 900" for variable fonts). */
  weight: string;
  style?: "normal" | "italic";
}

export interface FontSpec {
  name: string;
  cssFamily: string;
  googleFamily?: string;
  localFontFaces?: LocalFontFace[];
  weights: number[];
  trackingEm: number;
  /** Optional natural line-height measured from OpenType tables (e.g. 1.122 for TikTok Display/Text). */
  defaultLineHeight?: number;
  role: string;
}

export const FONT_CATALOG: FontSpec[] = [
  {
    name: "TikTok Sans",
    cssFamily: "'TikTok Sans', 'TikTok Display', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    googleFamily: "Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,700",
    localFontFaces: [
      { family: "TikTok Sans", file: "TikTokSans-VF.otf", weight: "300 900" },
    ],
    weights: [300, 400, 500, 600, 700, 800],
    trackingEm: -0.02,
    defaultLineHeight: 1.15,
    role: "Official TikTok Sans variable font (SIL OFL 1.1, bundled offline).",
  },
  {
    name: "TikTok Display",
    cssFamily: "'TikTok Display', 'TikTok Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    localFontFaces: [
      { family: "TikTok Display", file: "TikTok-Display-Regular.otf", weight: "400" },
      { family: "TikTok Display", file: "TikTok-Display-Medium.otf", weight: "500" },
      { family: "TikTok Display", file: "TikTok-Display-Bold.otf", weight: "700" },
    ],
    weights: [400, 500, 700],
    trackingEm: -0.02,
    defaultLineHeight: 1.122,
    role: "Native TikTok Display font (1.122 tight line-height) for punchy hooks and exercise/list titles.",
  },
  {
    name: "TikTok Text",
    cssFamily: "'TikTok Text', 'TikTok Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    localFontFaces: [
      { family: "TikTok Text", file: "TikTok-Text-Regular.otf", weight: "400" },
      { family: "TikTok Text", file: "TikTok-Text-Medium.otf", weight: "500" },
      { family: "TikTok Text", file: "TikTok-Text-Bold.otf", weight: "700" },
    ],
    weights: [400, 500, 700],
    trackingEm: -0.015,
    defaultLineHeight: 1.122,
    role: "Native TikTok Text font (high x-height 0.536) for crisp pill boxes and body callouts.",
  },
  {
    name: "Inter",
    cssFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
    googleFamily: "Inter:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400;1,700",
    weights: [400, 500, 600, 700, 800],
    trackingEm: -0.015,
    role: "Clean neutral UI and minimal list typography.",
  },
  {
    name: "SF Pro",
    cssFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', sans-serif",
    weights: [400, 500, 600, 700, 800],
    trackingEm: -0.01,
    role: "Native iOS Notes / Messages / Reminders screenshot style.",
  },
  {
    name: "Montserrat",
    cssFamily: "'Montserrat', 'Inter', sans-serif",
    googleFamily: "Montserrat:ital,wght@0,500;0,600;0,700;0,800;1,600",
    weights: [500, 600, 700, 800],
    trackingEm: -0.01,
    role: "Bold geometric headlines and high-impact hooks.",
  },
  {
    name: "Poppins",
    cssFamily: "'Poppins', 'Inter', sans-serif",
    googleFamily: "Poppins:ital,wght@0,400;0,500;0,600;0,700;1,400",
    weights: [400, 500, 600, 700],
    trackingEm: -0.01,
    role: "Friendly rounded geometric caption look.",
  },
  {
    name: "Playfair Display",
    cssFamily: "'Playfair Display', Georgia, serif",
    googleFamily: "Playfair+Display:ital,wght@0,500;0,600;0,700;1,400;1,600",
    weights: [500, 600, 700],
    trackingEm: -0.005,
    role: "Editorial quotes, book notes, and aesthetic serif cards.",
  },
  {
    name: "Instrument Serif",
    cssFamily: "'Instrument Serif', Georgia, serif",
    googleFamily: "Instrument+Serif:ital@0;1",
    weights: [400],
    trackingEm: 0,
    role: "Tall condensed editorial serif popular in lifestyle carousels.",
  },
  {
    name: "Arial Narrow",
    cssFamily: "'Arial Narrow', 'Roboto Condensed', sans-serif",
    googleFamily: "Roboto+Condensed:ital,wght@0,400;0,700;1,400",
    weights: [400, 700],
    trackingEm: -0.01,
    role: "Tight condensed sans for white text cards and dense lists.",
  },
  {
    name: "Caveat",
    cssFamily: "'Caveat', cursive",
    googleFamily: "Caveat:wght@500;600;700",
    weights: [500, 600, 700],
    trackingEm: 0.01,
    role: "Handwritten journal notes and casual annotations.",
  },
];

export function resolveFont(name?: string): FontSpec {
  if (!name) return FONT_CATALOG[0];
  const lower = name.trim().toLowerCase();
  return (
    FONT_CATALOG.find((f) => f.name.toLowerCase() === lower) ??
    FONT_CATALOG.find((f) => lower.includes(f.name.toLowerCase())) ??
    FONT_CATALOG[0]
  );
}
