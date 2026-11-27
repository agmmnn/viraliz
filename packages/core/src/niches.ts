export type NicheCategory =
  | "Health & body"
  | "Food & drink"
  | "Productivity & focus"
  | "Finance & career"
  | "Beauty & lifestyle"
  | "Learning & relationships"
  | "Creator & tech";

export interface NicheDefinition {
  id: string;
  name: string;
  category: NicheCategory;
  description: string;
  /** High-signal English TikTok Photo Mode queries used to seed fresh viral blueprints. */
  tiktokQueries: string[];
  /** Keywords used for deterministic matching against App Store descriptions and site copy. */
  keywords: string[];
}

export const NICHE_CATALOG: NicheDefinition[] = [
  // ---- Health & body ----
  {
    id: "gym-workout-apps",
    name: "Gym & workout apps",
    category: "Health & body",
    description: "For gym workout planners, gym logs, strength training apps, personal trainers",
    tiktokQueries: ["push day workout", "gym split routine", "chest workout guide", "hypertrophy training tips"],
    keywords: ["gym", "workout", "strength", "lifting", "weights", "hypertrophy", "muscle", "dumbbell", "barbell", "split", "fitness tracker", "exercise log", "personal trainer", "pr", "sets and reps"],
  },
  {
    id: "calorie-macro-trackers",
    name: "Calorie & macro trackers",
    category: "Health & body",
    description: "For calorie counters, macro and protein trackers, weight loss apps",
    tiktokQueries: ["high protein meals", "calorie deficit tips", "macro friendly snacks", "fat loss habits"],
    keywords: ["calorie", "macro", "protein", "weight loss", "deficit", "diet", "food log", "nutrition tracker", "kcal", "tdee", "fat loss"],
  },
  {
    id: "gut-health-nutrition",
    name: "Gut health & nutrition",
    category: "Health & body",
    description: "For nutrition apps, supplement brands, gut health and bloating trackers",
    tiktokQueries: ["gut health habits", "debloat routine", "anti inflammatory foods", "supplements that work"],
    keywords: ["gut", "bloat", "bloating", "probiotic", "supplement", "digestion", "microbiome", "ibs", "nutrition", "fiber", "inflammation"],
  },
  {
    id: "womens-fitness-challenges",
    name: "Women's fitness & challenges",
    category: "Health & body",
    description: "For pilates, glute programs, 75-soft challenges, and women's strength apps",
    tiktokQueries: ["glute workout routine", "pilates glow up", "gym girl routine", "hour glass workout"],
    keywords: ["pilates", "glute", "women", "female", "challenge", "75 soft", "toned", "barre", "sculpt"],
  },
  {
    id: "running-sports",
    name: "Running & sports",
    category: "Health & body",
    description: "For running plans, marathon training, cycling, swimming, and sports trackers",
    tiktokQueries: ["5k running tips", "beginner runner mistakes", "marathon prep", "zone 2 running"],
    keywords: ["run", "running", "marathon", "5k", "10k", "pace", "stride", "cycling", "triathlon", "gps", "sport", "cadence"],
  },
  {
    id: "step-counters-walking",
    name: "Step counters & walking",
    category: "Health & body",
    description: "For pedometers, 10k step challenges, hot girl walks, and daily movement apps",
    tiktokQueries: ["10k steps a day", "walking for weight loss", "hot girl walk habits"],
    keywords: ["step", "steps", "pedometer", "walk", "walking", "10k", "daily movement"],
  },
  {
    id: "home-workouts-calisthenics",
    name: "Home workouts & calisthenics",
    category: "Health & body",
    description: "For bodyweight workouts, calisthenics progressions, and no-equipment home training",
    tiktokQueries: ["home workout no equipment", "calisthenics beginner", "15 min ab workout"],
    keywords: ["home workout", "bodyweight", "calisthenics", "no equipment", "pushup", "pullup", "abs", "hiit"],
  },
  {
    id: "yoga-stretching-posture",
    name: "Yoga, stretching & posture",
    category: "Health & body",
    description: "For mobility routines, stretching apps, yoga flows, and posture correction",
    tiktokQueries: ["morning stretch routine", "fix posture exercises", "hip mobility routine"],
    keywords: ["yoga", "stretch", "stretching", "mobility", "posture", "flexibility", "back pain", "neck", "spine"],
  },
  {
    id: "period-cycle-trackers",
    name: "Period & cycle trackers",
    category: "Health & body",
    description: "For cycle syncing, period tracking, fertility, and hormone wellness apps",
    tiktokQueries: ["cycle syncing guide", "luteal phase tips", "hormone balance habits"],
    keywords: ["period", "cycle", "menstrual", "ovulation", "fertility", "luteal", "follicular", "pcos", "hormone"],
  },
  {
    id: "sleep-apps",
    name: "Sleep apps",
    category: "Health & body",
    description: "For sleep trackers, smart alarms, white noise, and circadian rhythm apps",
    tiktokQueries: ["better sleep habits", "night routine deep sleep", "fix sleep schedule"],
    keywords: ["sleep", "insomnia", "alarm", "circadian", "snore", "white noise", "rem", "nap", "bedtime", "melatonin"],
  },
  {
    id: "fasting-glp1",
    name: "Fasting & GLP-1",
    category: "Health & body",
    description: "For intermittent fasting timers and GLP-1 companion trackers",
    tiktokQueries: ["intermittent fasting tips", "16 8 fasting results", "glp1 protein meals"],
    keywords: ["fasting", "intermittent", "omad", "glp-1", "glp1", "ozempic", "autophagy", "eating window"],
  },
  {
    id: "heart-stress-blood-sugar",
    name: "Heart, stress & blood sugar trackers",
    category: "Health & body",
    description: "For HRV, wearable recovery, blood pressure, glucose, and stress tracking apps",
    tiktokQueries: ["lower cortisol habits", "hrv recovery tips", "blood sugar hacks"],
    keywords: ["hrv", "heart rate", "blood pressure", "glucose", "blood sugar", "cortisol", "stress", "recovery", "wearable", "whoop", "oura"],
  },
  {
    id: "food-scanners-clean-eating",
    name: "Food scanners & clean eating",
    category: "Health & body",
    description: "For barcode ingredient scanners, seed-oil / additive checkers, and grocery swaps",
    tiktokQueries: ["grocery store swaps", "hidden ingredients food", "clean eating haul"],
    keywords: ["scanner", "barcode", "ingredients", "clean eating", "additives", "organic", "ultra processed", "grocery", "label"],
  },
  {
    id: "sobriety-quitting",
    name: "Sobriety & quitting",
    category: "Health & body",
    description: "For quitting alcohol, nicotine, vaping, sugar, or bad habits",
    tiktokQueries: ["quit vaping tips", "30 days no alcohol", "dopamine detox habits"],
    keywords: ["sober", "sobriety", "quit", "alcohol", "vape", "vaping", "smoking", "nicotine", "addiction", "clean days", "dopamine"],
  },

  // ---- Food & drink ----
  {
    id: "recipes-meal-planning",
    name: "Recipes & meal planning",
    category: "Food & drink",
    description: "For recipe organizers, weekly meal planners, grocery lists, and quick dinners",
    tiktokQueries: ["easy weeknight dinners", "sunday meal prep", "5 ingredient recipes"],
    keywords: ["recipe", "recipes", "meal plan", "meal prep", "cooking", "dinner", "kitchen", "grocery list", "chef"],
  },
  {
    id: "baking-sourdough",
    name: "Baking & sourdough",
    category: "Food & drink",
    description: "For sourdough calculators, baking timers, and pastry recipe apps",
    tiktokQueries: ["sourdough tips beginner", "baking mistakes", "easy dessert recipes"],
    keywords: ["baking", "bake", "sourdough", "bread", "pastry", "cake", "fermentation", "starter"],
  },
  {
    id: "coffee-cocktails-wine",
    name: "Coffee, cocktails & wine",
    category: "Food & drink",
    description: "For espresso logs, matcha/coffee recipes, wine scanners, and home bartending",
    tiktokQueries: ["iced coffee recipes", "home espresso tips", "matcha latte guide"],
    keywords: ["coffee", "espresso", "matcha", "latte", "wine", "cocktail", "bartender", "barista", "pour over"],
  },

  // ---- Productivity & focus ----
  {
    id: "habits-focus-screen-time",
    name: "Habits, focus & screen time",
    category: "Productivity & focus",
    description: "For habit trackers, app blockers, Pomodoro timers, and digital minimalism",
    tiktokQueries: ["reduce screen time", "habits changed my life", "deep work routine", "morning routine habits"],
    keywords: ["habit", "habits", "streak", "focus", "pomodoro", "screen time", "blocker", "distraction", "routine", "discipline", "consistency", "procrastination", "adhd"],
  },
  {
    id: "notes-journaling-pkms",
    name: "Notes, journaling & second brain",
    category: "Productivity & focus",
    description: "For journaling prompts, note-taking apps, Notion templates, and daily reflection",
    tiktokQueries: ["journal prompts self growth", "notion setup ideas", "second brain tips"],
    keywords: ["journal", "journaling", "diary", "notes", "note taking", "notion", "obsidian", "second brain", "reflection", "gratitude"],
  },
  {
    id: "to-do-planners-calendar",
    name: "To-do lists, planners & calendars",
    category: "Productivity & focus",
    description: "For daily planners, time-blocking calendars, and task managers",
    tiktokQueries: ["sunday reset routine", "time blocking tips", "productivity system"],
    keywords: ["todo", "to-do", "task", "planner", "calendar", "schedule", "time blocking", "organize", "checklist", "reminder"],
  },

  // ---- Finance & career ----
  {
    id: "budgeting-personal-finance",
    name: "Budgeting & personal finance",
    category: "Finance & career",
    description: "For expense trackers, budgeting apps, saving challenges, and debt payoff",
    tiktokQueries: ["budgeting tips 20s", "money habits save", "stop overspending"],
    keywords: ["budget", "budgeting", "expense", "spending", "savings", "money", "debt", "personal finance", "bill", "subscription"],
  },
  {
    id: "investing-crypto-wealth",
    name: "Investing, trading & wealth",
    category: "Finance & career",
    description: "For portfolio trackers, index investing education, and market analytics",
    tiktokQueries: ["investing basics beginner", "wealth building habits", "money rules"],
    keywords: ["invest", "investing", "stock", "portfolio", "etf", "dividend", "crypto", "trading", "wealth", "net worth"],
  },

  // ---- Learning & relationships ----
  {
    id: "study-flashcards-language",
    name: "Study, flashcards & language learning",
    category: "Learning & relationships",
    description: "For flashcard apps, AI study tutors, exam prep, and language learning",
    tiktokQueries: ["study tips exams", "learn language fast", "active recall method"],
    keywords: ["study", "flashcard", "exam", "student", "university", "language", "vocabulary", "anki", "quiz", "learn", "homework", "gpa"],
  },
  {
    id: "reading-books-audiobooks",
    name: "Reading, books & audiobooks",
    category: "Learning & relationships",
    description: "For reading trackers, book summaries, BookTok apps, and audiobook players",
    tiktokQueries: ["books changed my perspective", "booktok recommendations", "read more books"],
    keywords: ["book", "books", "reading", "reader", "audiobook", "summary", "kindle", "library", "pages"],
  },
  {
    id: "mental-health-therapy-affirmations",
    name: "Mental health, mood & affirmations",
    category: "Learning & relationships",
    description: "For CBT/anxiety tools, mood trackers, meditation, breathwork, and affirmations",
    tiktokQueries: ["calm anxiety fast", "mindset shifts", "daily reminders peace"],
    keywords: ["mental health", "anxiety", "therapy", "cbt", "mood", "meditation", "breathwork", "mindfulness", "affirmation", "calm", "stress relief"],
  },
  {
    id: "dating-relationships-couples",
    name: "Dating, relationships & couples",
    category: "Learning & relationships",
    description: "For couples question apps, relationship trackers, and dating advice tools",
    tiktokQueries: ["green flags relationship", "date night ideas", "healthy relationship habits"],
    keywords: ["couple", "couples", "dating", "relationship", "partner", "marriage", "love", "date night", "anniversary"],
  },
  {
    id: "parenting-pregnancy-baby",
    name: "Parenting, pregnancy & baby trackers",
    category: "Learning & relationships",
    description: "For baby feeding/sleep logs, pregnancy week trackers, and parenting guides",
    tiktokQueries: ["newborn essentials", "toddler routine tips", "pregnancy must haves"],
    keywords: ["baby", "newborn", "pregnancy", "pregnant", "parent", "parenting", "toddler", "feeding", "nap tracker", "milestone"],
  },

  // ---- Beauty & lifestyle ----
  {
    id: "skincare-beauty-routines",
    name: "Skincare & beauty routines",
    category: "Beauty & lifestyle",
    description: "For skin scanners, skincare routine logs, SPF trackers, and glow-up guides",
    tiktokQueries: ["glass skin routine", "skincare mistakes", "morning skincare order"],
    keywords: ["skincare", "skin", "acne", "spf", "sunscreen", "retinol", "beauty", "makeup", "glow", "haircare", "dermatology"],
  },
  {
    id: "fashion-outfits-wardrobe",
    name: "Fashion, outfits & wardrobe planners",
    category: "Beauty & lifestyle",
    description: "For digital closets, outfit planners, capsule wardrobes, and style apps",
    tiktokQueries: ["capsule wardrobe basics", "outfit formulas", "closet organization"],
    keywords: ["outfit", "fashion", "wardrobe", "closet", "style", "capsule", "clothes", "styling", "lookbook"],
  },
  {
    id: "travel-itineraries-maps",
    name: "Travel, itineraries & maps",
    category: "Beauty & lifestyle",
    description: "For trip planners, packing lists, flight deals, and scratch-map trackers",
    tiktokQueries: ["travel packing tips", "solo travel guide", "hidden gems europe"],
    keywords: ["travel", "trip", "itinerary", "flight", "packing", "vacation", "hotel", "map", "bucket list", "passport"],
  },
  {
    id: "pets-dog-cat-care",
    name: "Pet care & training",
    category: "Beauty & lifestyle",
    description: "For puppy training plans, vet logs, dog walk trackers, and pet health",
    tiktokQueries: ["puppy training tips", "dog body language", "cat care hacks"],
    keywords: ["pet", "dog", "puppy", "cat", "kitten", "vet", "dog training", "leash", "breed"],
  },

  // ---- Creator & tech ----
  {
    id: "ai-tools-developer-saas",
    name: "AI tools, coding & indie SaaS",
    category: "Creator & tech",
    description: "For AI assistants, developer tools, creator apps, and indie software",
    tiktokQueries: ["underrated ai tools", "mac apps productivity", "coding tips beginner"],
    keywords: ["ai", "saas", "developer", "coding", "app", "software", "automation", "workflow", "creator", "video editor", "photo editor", "startup"],
  },
];

export function getNicheById(id?: string | null): NicheDefinition | undefined {
  if (!id) return undefined;
  const clean = id.trim().toLowerCase();
  return (
    NICHE_CATALOG.find((n) => n.id === clean) ??
    NICHE_CATALOG.find((n) => n.name.toLowerCase() === clean)
  );
}

export function listNicheCategories(): NicheCategory[] {
  return Array.from(new Set(NICHE_CATALOG.map((n) => n.category)));
}

export function searchNiches(query?: string, category?: string): NicheDefinition[] {
  let list = NICHE_CATALOG;
  if (category) {
    const cat = category.trim().toLowerCase();
    list = list.filter((n) => n.category.toLowerCase().includes(cat));
  }
  if (!query?.trim()) return list;
  const q = query.trim().toLowerCase();
  return list.filter(
    (n) =>
      n.id.includes(q) ||
      n.name.toLowerCase().includes(q) ||
      n.description.toLowerCase().includes(q) ||
      n.category.toLowerCase().includes(q) ||
      n.keywords.some((k) => k.includes(q)),
  );
}

/**
 * Deterministic keyword scorer that picks the closest niche from `NICHE_CATALOG`
 * based on App Store description, genre, website copy, or product name.
 */
export function suggestNicheDeterministic(text: string): {
  suggested: NicheDefinition;
  alternatives: NicheDefinition[];
  scores: Array<{ id: string; score: number }>;
} {
  const lower = text.toLowerCase();
  const scored = NICHE_CATALOG.map((n) => {
    let score = 0;
    for (const kw of n.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matches = lower.match(new RegExp(`\\b${escaped}\\b`, "g"));
      if (matches) {
        // Multi-word keywords carry stronger niche signal
        const weight = kw.includes(" ") ? 3 : 1.5;
        score += Math.min(4, matches.length) * weight;
      }
    }
    if (lower.includes(n.name.toLowerCase())) score += 5;
    return { niche: n, score: Number(score.toFixed(2)) };
  }).sort((a, b) => b.score - a.score);

  const suggested = scored[0]?.score > 0 ? scored[0].niche : NICHE_CATALOG[17]; // habits-focus-screen-time fallback
  const alternatives = scored
    .filter((s) => s.niche.id !== suggested.id)
    .slice(0, 4)
    .map((s) => s.niche);

  return {
    suggested,
    alternatives,
    scores: scored.slice(0, 8).map((s) => ({ id: s.niche.id, score: s.score })),
  };
}
