import { cached, cacheKey, TTL } from "../live/cache.js";
import type { LatLng } from "../types.js";
import { viewbox } from "./corridor.js";
import { nominatimSearch, requestSignal, type GeocodeOptions, type NominatimHit } from "./geocode.js";
import type { FindSpotsInput, SpotCandidate } from "./types.js";

/**
 * Specialty places in OpenStreetMap.
 *
 * `cuisine=` alone misses most of them (a Yemeni cafe is usually tagged
 * `coffee_shop`), so the name is matched as well.
 */

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

const FOOD = /^(cafe|restaurant|fast_food|bar|pub|ice_cream|food_court|coffee|bakery|pastry|confectionery|tea)$/;
const GENERIC = new Set([
  "coffee", "cafe", "shop", "house", "food", "restaurant", "spot", "place", "best", "good", "the", "and", "near",
]);

/** Lowercase words and phrases safe to place inside an Overpass regex. */
export function matchTerms(input: Pick<FindSpotsInput, "query" | "searchTerms">): string[] {
  const clean = (value: string) =>
    value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const words = clean(input.query).split(" ");
  const terms = [...(input.searchTerms ?? []).map(clean), ...words].filter(
    (term) => term.length >= 3 && !GENERIC.has(term),
  );
  // "coffee" on its own is a real search; as part of "yemeni coffee" it is noise.
  if (terms.length === 0) terms.push(...words.filter((word) => word.length >= 3));
  return [...new Set(terms)].slice(0, 10);
}

export function spotQuery(center: LatLng, radiusKm: number, terms: string[]): string {
  const around = `(around:${Math.round(radiusKm * 1000)},${center.lat.toFixed(5)},${center.lng.toFixed(5)})`;
  const name = terms.join("|");
  const cuisine = terms.map((term) => term.replace(/ /g, "_")).join("|");
  const kinds = '["amenity"~"^(cafe|restaurant|fast_food|bar|pub|ice_cream)$"]';
  return `[out:json][timeout:10];(nwr${around}${kinds}["name"~"${name}",i];nwr${around}${kinds}["name"]["cuisine"~"${cuisine}",i];nwr${around}["shop"~"^(coffee|bakery|pastry|tea)$"]["name"~"${name}",i];);out center tags 60;`;
}

interface OsmElement {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** True or false when the hours state a closing time, undefined otherwise. */
export function closesLate(openingHours?: string): boolean | undefined {
  if (!openingHours) return undefined;
  if (/24\/7/.test(openingHours)) return true;
  const closings = [...openingHours.matchAll(/-\s*(\d{1,2}):\d{2}/g)].map((match) => Number(match[1]));
  if (closings.length === 0) return undefined;
  return closings.some((hour) => hour >= 22 || hour <= 5);
}

function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function fromTags(tags: Record<string, string>, point: LatLng, address: string): SpotCandidate {
  const cuisine = tags.cuisine?.split(";")[0]?.trim();
  const diets = ["halal", "kosher", "vegan", "vegetarian", "gluten_free"]
    .filter((diet) => /^(yes|only)$/.test(tags[`diet:${diet}`] ?? ""))
    .map((diet) => diet.replace("_", "-"));
  const late = closesLate(tags.opening_hours);
  return {
    name: tags.name,
    ...point,
    address,
    category: titleCase(cuisine || tags.amenity || tags.shop || "Restaurant"),
    source: "osm",
    website: httpUrl(tags.website ?? tags["contact:website"]),
    openLate: late,
    diets,
    highlights: [
      ...(late ? ["Open late"] : []),
      ...(tags.outdoor_seating === "yes" ? ["Outdoor seating"] : []),
      ...(tags.internet_access === "wlan" ? ["Wi-Fi"] : []),
    ],
  };
}

/** Links come from open data and web pages, so only plain web URLs get through. */
export function httpUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(/^[a-z]+:/i.test(value) ? value : `https://${value}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function parseSpotElements(body: unknown): SpotCandidate[] {
  const elements = (body as { elements?: OsmElement[] })?.elements ?? [];
  return elements.flatMap((element) => {
    const tags = element.tags ?? {};
    const lat = element.lat ?? element.center?.lat;
    const lng = element.lon ?? element.center?.lon;
    if (!tags.name || lat === undefined || lng === undefined || tags.disused === "yes") return [];
    const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
    const address = [street, tags["addr:city"], tags["addr:state"]].filter(Boolean).join(", ");
    return [fromTags(tags, { lat, lng }, address)];
  });
}

export function parseNominatimSpots(hits: NominatimHit[]): SpotCandidate[] {
  return hits.flatMap((hit) => {
    if (!hit.name || !FOOD.test(hit.type ?? "")) return [];
    const at = hit.address ?? {};
    const street = [at.house_number, at.road].filter(Boolean).join(" ");
    const town = at.city ?? at.town ?? at.village;
    const address = [street, town, at.state].filter(Boolean).join(", ");
    return [
      fromTags(
        { ...(hit.extratags ?? {}), name: hit.name, amenity: hit.type ?? "" },
        { lat: Number(hit.lat), lng: Number(hit.lon) },
        address,
      ),
    ];
  });
}

async function viaOverpass(query: string, options: GeocodeOptions): Promise<SpotCandidate[]> {
  // The public instances fail independently and often, so ask both at once.
  const race = Promise.any(
    OVERPASS_ENDPOINTS.map(async (endpoint) => {
      const response = await (options.fetchImpl ?? fetch)(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "user-agent": "restapronto/0.3 (+https://restapronto.com)",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: requestSignal(7_000, options.signal),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return parseSpotElements(await response.json());
    }),
  );
  return race;
}

export async function osmSpots(
  center: LatLng,
  radiusKm: number,
  terms: string[],
  options: GeocodeOptions = {},
): Promise<SpotCandidate[]> {
  const query = spotQuery(center, radiusKm, terms);
  const overpass = options.noCache
    ? viaOverpass(query, options)
    : cached("spots-overpass", cacheKey([query]), TTL.overpass, () => viaOverpass(query, options)).then(
        (entry) => entry.value,
      );

  const box = viewbox(center, radiusKm);
  const bounded = {
    viewbox: [box.minLng, box.maxLat, box.maxLng, box.minLat].map((value) => value.toFixed(4)).join(","),
    bounded: "1",
    limit: "15",
    extratags: "1",
  };
  // Nominatim is throttled to one call a second, so only the best few terms.
  const nominatim = terms.slice(0, 3).map((q) => nominatimSearch({ q, ...bounded }, options).then(parseNominatimSpots));

  const settled = await Promise.allSettled([overpass, ...nominatim]);
  return settled.flatMap((entry) => (entry.status === "fulfilled" ? entry.value : []));
}
