import { haversineKm } from "../router.js";
import type { LatLng } from "../types.js";
import type { SpotCandidate } from "./types.js";

/** With one person there is no corridor, just "around here". */
const SOLO_RADIUS_KM = 9;
const MIN_RADIUS_KM = 5;
const MAX_RADIUS_KM = 60;

/** The longest straight line between any two people. */
export function spanKm(origins: LatLng[]): number {
  let span = 0;
  for (let i = 0; i < origins.length; i += 1) {
    for (let j = i + 1; j < origins.length; j += 1) {
      span = Math.max(span, haversineKm(origins[i], origins[j]));
    }
  }
  return span;
}

/** How far from the midpoint a place may sit and still count as "between". */
export function corridorRadiusKm(origins: LatLng[]): number {
  if (origins.length < 2) return SOLO_RADIUS_KM;
  return Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, spanKm(origins) * 0.5));
}

export function between(a: LatLng, b: LatLng, t: number): LatLng {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

/** Moves the search centre toward one person: "closer to Elmhurst". */
export function leanMidpoint(midpoint: LatLng, toward: LatLng | undefined, amount = 0.5): LatLng {
  return toward ? between(midpoint, toward, amount) : { lat: midpoint.lat, lng: midpoint.lng };
}

/**
 * Points whose towns are worth naming in a web search: the midpoint first, then
 * partway toward each person. A search engine knows "Orland Park", not a radius.
 */
export function corridorSamples(midpoint: LatLng, origins: LatLng[], limit = 4): LatLng[] {
  if (origins.length < 2) return [midpoint];
  return [midpoint, ...origins.map((origin) => between(midpoint, origin, 0.4))].slice(0, limit);
}

export function withinCorridor(point: LatLng, midpoint: LatLng, radiusKm: number): boolean {
  return haversineKm(point, midpoint) <= radiusKm;
}

export function viewbox(center: LatLng, radiusKm: number) {
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos((center.lat * Math.PI) / 180));
  return {
    minLat: center.lat - dLat,
    maxLat: center.lat + dLat,
    minLng: center.lng - dLng,
    maxLng: center.lng + dLng,
  };
}

const NAME_NOISE = /\b(the|co|company|cafe|coffee|house|shop|restaurant|yemeni|yemen|llc|inc)\b/g;

/** "Qamaria Yemeni Coffee Co." and "Qamaria Yemeni coffee" are one brand. */
export function brandKey(name: string): string {
  const flat = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const core = flat.replace(NAME_NOISE, " ").replace(/\s+/g, " ").trim();
  return core || flat;
}

/** A street number is what gets someone to the door, so it beats length. */
function fullerAddress(a: string, b: string): string {
  const numbered = (value: string) => /^\d/.test(value);
  if (numbered(a) !== numbered(b)) return numbered(a) ? a : b;
  return a.length >= b.length ? a : b;
}

const PLAIN_CATEGORY = /^(cafe|coffee shop|restaurant|fast food|bar|bakery)$/i;

function moreSpecific(category: string, other: string): string {
  return PLAIN_CATEGORY.test(category) ? other : category;
}

/** True when a name only repeats the craving: "Yemeni Coffee", "Best Ramen Near Me". */
export function isGenericName(name: string, query: string): boolean {
  const filler = new Set([...words(query), ...words("best top near me arabic late night open shops cafes")]);
  return words(name.toLowerCase().replace(NAME_NOISE, " ")).every((word) => filler.has(word));
}

function words(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** One door, two spellings: "Qahwah House" and "Qahwah" at 406 E Roosevelt Rd. */
function sameDoor(a: SpotCandidate, b: SpotCandidate): boolean {
  const number = /^\d+/.exec(a.address)?.[0];
  return number !== undefined && number === /^\d+/.exec(b.address)?.[0] && haversineKm(a, b) < 0.15;
}

/**
 * Folds the same place from two sources into one, keeping the surveyed OSM
 * position and whatever facts either side had.
 */
export function mergeCandidates(candidates: SpotCandidate[]): SpotCandidate[] {
  const merged: SpotCandidate[] = [];
  for (const candidate of candidates) {
    const key = brandKey(candidate.name);
    const index = merged.findIndex(
      (existing) =>
        (brandKey(existing.name) === key && haversineKm(existing, candidate) < 0.6) || sameDoor(existing, candidate),
    );
    if (index < 0) {
      merged.push(candidate);
      continue;
    }
    const existing = merged[index];
    const [primary, extra] =
      candidate.source === "osm" && existing.source !== "osm" ? [candidate, existing] : [existing, candidate];
    merged[index] = {
      ...primary,
      address: fullerAddress(primary.address, extra.address),
      category: moreSpecific(primary.category, extra.category),
      website: primary.website ?? extra.website,
      price: primary.price ?? extra.price,
      rating: primary.rating ?? extra.rating,
      vibeNote: primary.vibeNote ?? extra.vibeNote,
      openLate: primary.openLate ?? extra.openLate,
      highlights: [...new Set([...(primary.highlights ?? []), ...(extra.highlights ?? [])])],
      diets: [...new Set([...(primary.diets ?? []), ...(extra.diets ?? [])])],
    };
  }
  return merged;
}
