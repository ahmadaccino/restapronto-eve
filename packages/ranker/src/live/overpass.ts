import { cached, cacheKey, TTL } from "./cache.js";
import type { Candidate } from "../types.js";

/**
 * Restaurant discovery from OpenStreetMap's Overpass API.
 *
 * Free, no key, no signup. It gives names, coordinates, cuisine tags, websites,
 * and occasionally explicit diet tags (`diet:vegetarian=yes`), but **no ratings
 * and no prices**. Those are filled in later: prices from a Firecrawl menu
 * extraction when one exists, ratings from an explicitly-labelled listing
 * heuristic (see `ratingFromTags`). Nothing here pretends to be a review score.
 */

const DEFAULT_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export interface OverpassPlace {
  osmId: string;
  name: string;
  lat: number;
  lng: number;
  cuisines: string[];
  amenity: string;
  website?: string;
  menuUrl?: string;
  street?: string;
  phone?: string;
  openingHours?: string;
  dietTags: Record<string, "yes" | "only" | "no">;
  hasWikipedia: boolean;
  brand?: string;
}

export interface DiscoverOptions {
  lat: number;
  lng: number;
  /** Search radius in metres. */
  radiusM?: number;
  limit?: number;
  endpoints?: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Skip the cache (tests, or an explicit refresh). */
  noCache?: boolean;
  cacheNamespace?: string;
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const DIET_TAG_KEYS: Record<string, string> = {
  "diet:vegetarian": "vegetarian",
  "diet:vegan": "vegan",
  "diet:halal": "halal",
  "diet:kosher": "kosher",
  "diet:pescatarian": "pescatarian",
  "diet:gluten_free": "gluten-free",
  "diet:gluten-free": "gluten-free",
};

function overpassQuery(lat: number, lng: number, radiusM: number, limit: number): string {
  return `[out:json][timeout:25];
(
  nwr(around:${Math.round(radiusM)},${lat.toFixed(6)},${lng.toFixed(6)})["amenity"~"^(restaurant|fast_food)$"]["name"];
);
out center tags ${limit};`;
}

export function parseOverpass(body: unknown): OverpassPlace[] {
  const elements = (body as { elements?: OverpassElement[] })?.elements ?? [];
  const places: OverpassPlace[] = [];
  for (const element of elements) {
    const tags = element.tags ?? {};
    const name = tags.name?.trim();
    if (!name) continue;
    // A permanently closed place is not a dinner option.
    if (/^(yes|true)$/i.test(tags.disused ?? "") || /^closed$/i.test(tags["opening_hours"] ?? "")) continue;
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    if (typeof lat !== "number" || typeof lng !== "number") continue;

    const cuisines = (tags.cuisine ?? "")
      .split(";")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);

    const dietTags: OverpassPlace["dietTags"] = {};
    for (const [key, diet] of Object.entries(DIET_TAG_KEYS)) {
      const value = tags[key]?.toLowerCase();
      if (value === "yes" || value === "only" || value === "no") dietTags[diet] = value;
    }

    places.push({
      osmId: `${element.type}/${element.id}`,
      name,
      lat,
      lng,
      cuisines,
      amenity: tags.amenity ?? "restaurant",
      website: tags.website ?? tags["contact:website"] ?? undefined,
      menuUrl: tags["menu:url"] ?? tags["website:menu"] ?? tags["menu"] ?? undefined,
      street: [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ") || undefined,
      phone: tags.phone ?? tags["contact:phone"] ?? undefined,
      openingHours: tags.opening_hours ?? undefined,
      dietTags,
      hasWikipedia: Boolean(tags.wikipedia || tags.wikidata),
      brand: tags.brand ?? undefined,
    });
  }
  return places;
}

/**
 * A labelled listing-quality signal, not a rating.
 *
 * OSM has no review scores, and inventing stars would be dishonest. What OSM does
 * have is evidence that a place is actively maintained: a website, hours, a menu
 * link, a brand, a Wikipedia entry. This turns that into a 3.4-4.5 range so the
 * ranker's rating term still works, and every surface labels it as an estimate.
 */
export function ratingFromTags(place: OverpassPlace): number {
  let value = 3.5;
  if (place.website) value += 0.2;
  if (place.menuUrl) value += 0.1;
  if (place.phone) value += 0.05;
  if (place.openingHours) value += 0.15;
  if (place.cuisines.length > 0) value += 0.1;
  if (place.hasWikipedia) value += 0.2;
  if (place.amenity === "fast_food") value -= 0.15;
  return Math.round(Math.min(4.5, Math.max(3.4, value)) * 10) / 10;
}

/** Price bucket placeholder until a menu gives real prices. */
function estimatedPrice(place: OverpassPlace): 1 | 2 | 3 | 4 {
  if (place.amenity === "fast_food") return 1;
  return 2;
}

/** OSM diet tags are explicit listing statements, so they count as menu evidence. */
function listingMenuItems(place: OverpassPlace) {
  const items = [];
  for (const [diet, value] of Object.entries(place.dietTags)) {
    if (value === "yes" || value === "only") {
      items.push({ name: `Listed as ${value === "only" ? "fully " : ""}${diet}`, tags: [diet] });
    }
  }
  return items;
}

export function placeToCandidate(place: OverpassPlace): Candidate {
  const listingItems = listingMenuItems(place);
  return {
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    cuisines: place.cuisines.length > 0 ? place.cuisines : ["restaurant"],
    rating: ratingFromTags(place),
    ratingSource: "osm-heuristic",
    price: estimatedPrice(place),
    priceSource: "estimated",
    menuItems: listingItems,
    // With no menu and no listing diet tags nothing about diets is verified.
    menuEvidence: listingItems.length > 0 ? "confirmed" : "unknown",
    menuUrl: place.menuUrl ?? place.website,
    neighborhood: place.street,
    vibes: [],
    menuSource: listingItems.length > 0 ? "osm-tags" : undefined,
    osmId: place.osmId,
  };
}

export async function discoverPlaces(options: DiscoverOptions): Promise<{
  places: OverpassPlace[];
  source: "cache" | "overpass";
  endpoint?: string;
}> {
  const radiusM = options.radiusM ?? 5_000;
  const limit = options.limit ?? 120;
  const key = cacheKey(["overpass", options.lat.toFixed(4), options.lng.toFixed(4), radiusM, limit]);
  const namespace = options.cacheNamespace ?? "overpass";

  const load = async () => {
    const endpoints = options.endpoints ?? DEFAULT_ENDPOINTS;
    const errors: string[] = [];
    for (const endpoint of endpoints) {
      try {
        const response = await (options.fetchImpl ?? fetch)(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            // Overpass asks for an identifying agent and rejects generic ones.
            "user-agent": "restapronto/0.2 (dinner shortlist demo)",
          },
          body: `data=${encodeURIComponent(overpassQuery(options.lat, options.lng, radiusM, limit))}`,
          signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
        return { body: (await response.json()) as unknown, endpoint };
      } catch (error) {
        errors.push(`${endpoint}: ${(error as Error).message}`);
      }
    }
    throw new Error(`Overpass discovery failed on every endpoint — ${errors.join(" | ")}`);
  };

  if (options.noCache) {
    const fresh = await load();
    return { places: parseOverpass(fresh.body), source: "overpass", endpoint: fresh.endpoint };
  }

  const { value, hit } = await cached(namespace, key, TTL.overpass, async () => {
    const fresh = await load();
    return { places: parseOverpass(fresh.body), endpoint: fresh.endpoint };
  });
  return { ...value, source: hit ? "cache" : "overpass" };
}
