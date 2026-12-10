/** Cuisines shown in the swipe deck. Order is deliberate: city staples first. */
export const CUISINES = [
  { id: "sushi", label: "Sushi", emoji: "🍣", gradient: "from-zinc-900 to-zinc-700" },
  { id: "mexican", label: "Mexican", emoji: "🌮", gradient: "from-zinc-800 to-amber-700" },
  { id: "thai", label: "Thai", emoji: "🍜", gradient: "from-zinc-900 to-rose-800" },
  { id: "ethiopian", label: "Ethiopian", emoji: "🍲", gradient: "from-zinc-900 to-emerald-800" },
  { id: "middle eastern", label: "Middle Eastern", emoji: "🥙", gradient: "from-zinc-900 to-orange-800" },
  { id: "italian", label: "Italian", emoji: "🍝", gradient: "from-zinc-900 to-red-800" },
  { id: "indian", label: "Indian", emoji: "🍛", gradient: "from-zinc-900 to-yellow-700" },
  { id: "american", label: "American", emoji: "🍔", gradient: "from-zinc-900 to-stone-600" },
] as const;

export const DIETS = [
  { id: "halal", label: "Halal", emoji: "🕌" },
  { id: "vegetarian", label: "Vegetarian", emoji: "🥕" },
  { id: "vegan", label: "Vegan", emoji: "🌱" },
  { id: "pescatarian", label: "Pescatarian", emoji: "🐟" },
  { id: "kosher", label: "Kosher", emoji: "✡️" },
  { id: "gluten-free", label: "Gluten-free", emoji: "🌾" },
] as const;

export const BUDGETS = [
  { value: 1, label: "$", detail: "Under $15" },
  { value: 2, label: "$$", detail: "$15–30" },
  { value: 3, label: "$$$", detail: "$30–60" },
  { value: 4, label: "$$$$", detail: "$60+" },
] as const;

export const VIBES = [
  { id: "lively", label: "Lively", emoji: "🔊" },
  { id: "cozy", label: "Cozy", emoji: "🕯️" },
  { id: "quick", label: "Quick", emoji: "⚡" },
  { id: "date-night", label: "Date night", emoji: "🍷" },
  { id: "group-friendly", label: "Big group", emoji: "🪑" },
  { id: "outdoor", label: "Outdoor", emoji: "🌤️" },
] as const;

/** Travel caps, in minutes. One tap; no sliders. */
export const TRAVEL = [
  { value: 15, label: "15 min", detail: "close by" },
  { value: 25, label: "25 min", detail: "normal" },
  { value: 35, label: "35 min", detail: "worth it" },
  { value: 45, label: "45 min", detail: "adventure" },
] as const;

/**
 * Demo origin picks. A production bot geocodes the member's saved home area
 * once; the browser's location button is the real path, and these chips are the
 * fallback when someone denies the prompt (and what makes the demo work from a
 * laptop in another city).
 */
export const AREAS = [
  { id: "dupont", label: "Dupont Circle", lat: 38.9097, lng: -77.0434 },
  { id: "navy-yard", label: "Navy Yard", lat: 38.8765, lng: -77.0031 },
  { id: "capitol-hill", label: "Capitol Hill", lat: 38.8899, lng: -76.9955 },
  { id: "shaw", label: "Shaw", lat: 38.9122, lng: -77.0219 },
  { id: "bethesda", label: "Bethesda", lat: 38.9847, lng: -77.0947 },
  { id: "arlington", label: "Clarendon", lat: 38.8869, lng: -77.0951 },
] as const;

export type Verdict = "love" | "fine" | "nope";

export interface Origin {
  lat: number;
  lng: number;
  label: string;
}

export interface FormState {
  name: string;
  diets: string[];
  cuisines: Record<string, Verdict>;
  budget: number;
  vibes: string[];
  origin: Origin | null;
  maxMinutes: number;
}

export const EMPTY_FORM: FormState = {
  name: "",
  diets: [],
  cuisines: {},
  budget: 2,
  vibes: [],
  origin: null,
  maxMinutes: 25,
};
