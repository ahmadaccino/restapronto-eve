import type { Candidate, LatLng, Person } from "../types.js";
import { discoverPlaces, placeToCandidate } from "./overpass.js";
import { discoverViaOsmApi } from "./osm-api.js";
import { enrichMenus, type EnrichReport } from "./menus.js";

/**
 * The live data pipeline: real restaurants around the group, real menus where a
 * page exists, then the normal ranker.
 *
 * Discovery is anchored on the centroid of everyone's origin. The ranker later
 * solves the true minimax midpoint; using the centroid here only sizes the search
 * circle, so an approximate radius is fine and saves an extra routing call.
 */

export interface LiveDiscoveryOptions {
  /** Upper bound on candidates handed to the ranker. */
  maxCandidates?: number;
  /** How many of those get a Firecrawl menu scrape. */
  menuLimit?: number;
  firecrawlApiKey?: string;
  /** Force search radius; otherwise derived from the tightest person's cap. */
  radiusM?: number;
  fetchImpl?: typeof fetch;
  /** Disable network entirely (tests / offline demos). */
  enabled?: boolean;
  noCache?: boolean;
}

export interface LiveDiscovery {
  source: "overpass" | "osm-api" | "cache" | "disabled" | "failed";
  center: LatLng;
  radiusM: number;
  placesFound: number;
  candidates: number;
  menus: EnrichReport["enriched"];
  creditsUsed: number;
  note?: string;
  errors: string[];
}

/** "450 K Street Northwest" -> "450 K St NW"; short enough for a chat line. */
export function compactStreet(street: string): string {
  return street
    .replace(/\bNorthwest\b/gi, "NW")
    .replace(/\bNortheast\b/gi, "NE")
    .replace(/\bSouthwest\b/gi, "SW")
    .replace(/\bSoutheast\b/gi, "SE")
    .replace(/\bStreet\b/gi, "St")
    .replace(/\bAvenue\b/gi, "Ave")
    .replace(/\bRoad\b/gi, "Rd")
    .replace(/\bBoulevard\b/gi, "Blvd");
}

export function centroidOf(people: LatLng[]): LatLng {
  const total = people.reduce(
    (acc, person) => ({ lat: acc.lat + person.lat, lng: acc.lng + person.lng }),
    { lat: 0, lng: 0 },
  );
  return { lat: total.lat / people.length, lng: total.lng / people.length };
}

/**
 * Search radius from the group's travel caps: a 30-minute ride at roughly 22 km/h
 * is ~11 km of road, but restaurants beyond ~8 km from the centroid rarely win a
 * fairness ranking, and Overpass queries get slow. 350 m per allowed minute,
 * clamped to 2-8 km, keeps the round quick and the candidate list local.
 */
export function radiusForPeople(people: Pick<Person, "maxMinutes">[]): number {
  const tightest = Math.min(...people.map((person) => person.maxMinutes));
  return Math.min(8_000, Math.max(2_000, Math.round(tightest * 350)));
}

const CHAIN_HINTS = /^(mcdonald'?s|subway|starbucks|chipotle|dunkin|kfc|burger king|taco bell|wendy'?s)$/i;

/**
 * Two locations of the same restaurant are two real options, but a shortlist
 * that says "Busboys and Poets" twice reads like a bug. Only when a name repeats
 * does the street get appended, so the common case stays clean.
 */
function disambiguateNames(candidates: Candidate[]): Candidate[] {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const key = candidate.name.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return candidates.map((candidate) => {
    if ((counts.get(candidate.name.toLowerCase()) ?? 0) < 2) return candidate;
    const where = candidate.neighborhood
      ? compactStreet(candidate.neighborhood)
      : `${candidate.lat.toFixed(3)}, ${candidate.lng.toFixed(3)}`;
    return { ...candidate, name: `${candidate.name} (${where})` };
  });
}

function dedupe(candidates: Candidate[]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const candidate of candidates) {
    // Same restaurant mapped as a node and a building: same name, same corner.
    const key = `${candidate.name.toLowerCase()}|${candidate.lat.toFixed(4)}|${candidate.lng.toFixed(4)}`;
    const existing = seen.get(key);
    if (!existing || (candidate.menuItems?.length ?? 0) > (existing.menuItems?.length ?? 0)) {
      seen.set(key, candidate);
    }
  }
  return [...seen.values()];
}

export async function discoverLiveCandidates(
  people: Person[],
  options: LiveDiscoveryOptions = {},
): Promise<{ candidates: Candidate[]; discovery: LiveDiscovery }> {
  const center = centroidOf(people);
  const radiusM = options.radiusM ?? radiusForPeople(people);
  const base: LiveDiscovery = {
    source: "disabled",
    center,
    radiusM,
    placesFound: 0,
    candidates: 0,
    menus: 0,
    creditsUsed: 0,
    errors: [],
  };

  if (options.enabled === false) {
    return { candidates: [], discovery: { ...base, note: "live discovery disabled" } };
  }

  let places;
  let source: LiveDiscovery["source"];
  let note: string | undefined;
  const errors: string[] = [];

  try {
    const discovered = await discoverPlaces({
      lat: center.lat,
      lng: center.lng,
      radiusM: Math.min(radiusM, 4_500),
      limit: 150,
      fetchImpl: options.fetchImpl,
      noCache: options.noCache,
      timeoutMs: 20_000,
    });
    places = discovered.places;
    source = discovered.source === "cache" ? "cache" : "overpass";
  } catch (error) {
    errors.push(`Overpass: ${(error as Error).message}`);
    // Overpass bans shared IPs and its mirrors fail independently; the main OSM
    // API is a separate service with real, current data, so use it rather than
    // pretending there are no restaurants.
    try {
      const fallback = await discoverViaOsmApi({
        lat: center.lat,
        lng: center.lng,
        radiusM: Math.min(radiusM, 4_500),
        maxTiles: Number(process.env.RP_OSM_TILES ?? 8),
        fetchImpl: options.fetchImpl,
        noCache: options.noCache,
      });
      places = fallback.places;
      source = fallback.source === "cache" ? "cache" : "osm-api";
      if (fallback.errors.length > 0) {
        note = `OSM API: ${fallback.tiles - fallback.errors.length}/${fallback.tiles} tiles answered`;
        errors.push(...fallback.errors.slice(0, 2));
      }
    } catch (fallbackError) {
      errors.push(`OSM API: ${(fallbackError as Error).message}`);
      return {
        candidates: [],
        discovery: {
          ...base,
          source: "failed",
          note: `Restaurant discovery failed: ${errors.join(" | ")}`,
          errors,
        },
      };
    }
  }

  const maxCandidates = options.maxCandidates ?? 40;
  const converted = dedupe(
    places
      .filter((place) => !CHAIN_HINTS.test(place.name))
      .map(placeToCandidate)
      .sort((a, b) => b.rating - a.rating || Number(Boolean(b.menuUrl)) - Number(Boolean(a.menuUrl))),
  ).slice(0, maxCandidates);

  const named = disambiguateNames(converted);
  const enriched = await enrichMenus(named, {
    apiKey: options.firecrawlApiKey,
    limit: options.menuLimit ?? 12,
    fetchImpl: options.fetchImpl,
    noCache: options.noCache,
  });

  if (enriched.errors.some((error) => error.name === "*")) {
    note = enriched.errors[0].error;
  }

  return {
    candidates: enriched.candidates,
    discovery: {
      ...base,
      source,
      placesFound: places.length,
      candidates: enriched.candidates.length,
      menus: enriched.enriched,
      creditsUsed: enriched.creditsUsed,
      errors: enriched.errors.filter((error) => error.name !== "*").map((e) => `${e.name}: ${e.error}`),
      note,
    },
  };
}
