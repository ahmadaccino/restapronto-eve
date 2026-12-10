/**
 * Shared types for the Restapronto ranking engine.
 *
 * All coordinates are WGS84 decimal degrees. Travel times are minutes.
 */

export const DIETS = [
  "halal",
  "vegetarian",
  "vegan",
  "pescatarian",
  "kosher",
  "gluten-free",
] as const;

export type Diet = (typeof DIETS)[number];

export interface Person {
  name: string;
  lat: number;
  lng: number;
  /** Hard constraints: every one must be satisfiable from a verified menu item. */
  diets: Diet[];
  /** Cuisines this person actively wants (soft signal). */
  cuisineLove: string[];
  /** Cuisines this person refuses (hard signal, with a menu-majority escape hatch). */
  cuisineNope: string[];
  /** 1 (cheap) .. 4 (splurge). */
  budget: 1 | 2 | 3 | 4;
  vibe: string[];
  /** Hard cap on one-way travel from this person's origin. */
  maxMinutes: number;
}

export interface MenuItem {
  name: string;
  /** Free-form tags; diet tags are matched against `DIETS`, cuisine tags against cuisine names. */
  tags: string[];
  price?: number;
}

/**
 * How much we trust a menu.
 * - `confirmed`: pulled from a source we treat as authoritative (fixture data or a
 *   Firecrawl extraction whose page stated the tag).
 * - `unknown`: we have no menu; nothing about diets can be verified.
 */
export type MenuEvidence = "confirmed" | "unknown";

export interface Candidate {
  name: string;
  lat: number;
  lng: number;
  /** OpenStreetMap id (`node/123`) when the candidate came from live discovery. */
  osmId?: string;
  cuisines: string[];
  /** 0-5. A review score when `ratingSource` is `listing`; otherwise a labelled estimate. */
  rating: number;
  /**
   * Where the number came from.
   * - `listing`: an explicit rating attached to the listing.
   * - `osm-heuristic`: derived from OpenStreetMap completeness. Never shown as a review score.
   */
  ratingSource?: "listing" | "osm-heuristic";
  /** 1 .. 4, cost bucket. */
  price: 1 | 2 | 3 | 4;
  /** `menu` when a real median dish price set the bucket, `estimated` otherwise. */
  priceSource?: "menu" | "estimated";
  menuItems: MenuItem[];
  menuEvidence?: MenuEvidence;
  /** Free-form vibe tags: date-night, lively, counter-service, ... */
  vibes?: string[];
  neighborhood?: string;
  /** Provenance: fixture data, a Firecrawl menu extraction, or OSM listing diet tags. */
  menuSource?: "fixture" | "firecrawl" | "osm-tags";
  /** Page the menu came from, when there was one. */
  menuUrl?: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export type RouterKind = "ors" | "osrm" | "haversine";

export interface RouterResult {
  /** durations[sourceIndex][destinationIndex] in minutes. */
  durations: number[][];
  /** Which engine actually answered. */
  kind: RouterKind;
  /** Present when a preferred router failed and we fell back. */
  note?: string;
}

export interface Router {
  readonly kind: RouterKind;
  /** One-way travel minutes from each source to each destination. */
  table(sources: LatLng[], destinations: LatLng[]): Promise<RouterResult>;
}

export interface RankOptions {
  router: Router;
  /** Weight of the mean score vs. the worst member (least-misery). Default 0.6 mean / 0.4 min. */
  meanWeight?: number;
  /** Minimum group score for S tier. */
  sThreshold?: number;
  /** Minimum group score for A tier. */
  aThreshold?: number;
}

export interface FairMidpoint {
  lat: number;
  lng: number;
  /** Label of the location the optimizer landed on, when it is a known place. */
  label: string;
  /** Worst one-way travel time from any member to this point, in minutes. */
  maxMinutes: number;
  router: RouterKind;
}

export interface PersonResult {
  name: string;
  minutes: number;
  score: number;
  reason: string;
  dietMatches: Record<string, string[]>;
}

export interface RankedRestaurant {
  name: string;
  osmId?: string;
  neighborhood?: string;
  cuisines: string[];
  rating: number;
  ratingSource?: "listing" | "osm-heuristic";
  price: number;
  priceSource?: "menu" | "estimated";
  menuUrl?: string;
  tier: "S" | "A" | "B";
  groupScore: number;
  meanScore: number;
  minScore: number;
  /** True when the ordering penalty moved this candidate down inside its tier. */
  diversityAdjusted: boolean;
  /** One-line group-level justification for the tier. */
  groupReason: string;
  /** Set on stretch picks: this place is over the group's stated budget. */
  stretchReason?: string;
  conflictTolerated?: string;
  people: PersonResult[];
}

export interface RejectedRestaurant {
  name: string;
  reasons: string[];
}

export interface RankResult {
  midpoint: FairMidpoint;
  tiers: { tier: "S" | "A" | "B"; entries: RankedRestaurant[] }[];
  /**
   * Places that fail only the budget ceiling, offered explicitly as a stretch
   * instead of widening the filter. Empty when the shortlist is already full.
   */
  stretch: RankedRestaurant[];
  rejected: RejectedRestaurant[];
  meta: {
    router: RouterKind;
    routerNote?: string;
    people: number;
    candidatesIn: number;
    candidatesOut: number;
  };
}
