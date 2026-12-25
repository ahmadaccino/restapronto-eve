import type { LatLng, RouterKind } from "../types.js";

/**
 * The contract between the chat agent's `findSpotsBetween` tool and the web
 * cards that render it. Types only, so the browser bundle can import it freely.
 */

export interface SpotOriginInput {
  /** How the cards name this person: "You", "Buddy", "Sam". */
  label: string;
  /** A geocodable place: "Frankfort, IL". */
  location: string;
}

export interface FindSpotsInput {
  origins: SpotOriginInput[];
  /** The craving, spelled correctly: "Yemeni coffee". */
  query: string;
  /** Words a matching place would carry in its name or cuisine tag. */
  searchTerms?: string[];
  diets?: string[];
  maxPrice?: 1 | 2 | 3 | 4;
  vibe?: string;
  openLate?: boolean;
  /** The label of the person the search should lean toward. */
  leanToward?: string;
}

export interface SpotOrigin extends LatLng {
  label: string;
  query: string;
}

export interface SpotTravel {
  label: string;
  minutes: number;
}

export type SpotTier = "S" | "A" | "B";

export interface Spot extends LatLng {
  id: string;
  rank: number;
  tier: SpotTier;
  name: string;
  category: string;
  address: string;
  /** Present only when a source page printed it. */
  price?: string;
  /** Present only when a source page printed it. */
  rating?: number;
  vibeNote: string;
  whyItFits: string;
  highlights?: string[];
  /** Something asked for that no source confirmed. */
  caution?: string;
  website?: string;
  mapsUrl: string;
  travel: SpotTravel[];
  maxMinutes: number;
  fairnessNote: string;
}

export interface SpotMidpoint extends LatLng {
  label?: string;
}

export interface FindSpotsResult {
  status: "done";
  query: string;
  origins: SpotOrigin[];
  midpoint: SpotMidpoint;
  spots: Spot[];
  /** `haversine` means the minutes are estimates, and the UI says so. */
  router: RouterKind;
  note?: string;
}

export type FindSpotsStage = "locating" | "searching" | "routing";

/** Streamed while the tool is still working. */
export interface FindSpotsProgress {
  status: "progress";
  stage: FindSpotsStage;
  query: string;
  origins?: SpotOrigin[];
  midpoint?: SpotMidpoint;
  found?: number;
}

export type FindSpotsOutput = FindSpotsProgress | FindSpotsResult;

/** A real place, before travel times and ranking. */
export interface SpotCandidate extends LatLng {
  name: string;
  address: string;
  category: string;
  source: "osm" | "web";
  website?: string;
  price?: string;
  rating?: number;
  vibeNote?: string;
  highlights?: string[];
  openLate?: boolean;
  /** Diets a listing or page states. Never inferred. */
  diets?: string[];
}
