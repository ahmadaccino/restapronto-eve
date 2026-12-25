import { cached, cacheKey, readCache, writeCache } from "../live/cache.js";
import type { LatLng } from "../types.js";

/**
 * Free geocoders, no key: Nominatim for places people type, Photon as its
 * fallback and for naming towns, and the US Census for street addresses.
 */

const USER_AGENT = "restapronto/0.3 (+https://restapronto.com)";
const MONTH = 30 * 24 * 60 * 60 * 1000;
/** Nominatim's usage policy is one request per second, per application. */
const NOMINATIM_GAP_MS = 1_100;

export interface GeocodeOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  noCache?: boolean;
}

export interface GeocodedPlace extends LatLng {
  displayName: string;
}

let nominatimQueue: Promise<unknown> = Promise.resolve();

function inNominatimTurn<T>(run: () => Promise<T>): Promise<T> {
  const turn = nominatimQueue.then(run);
  nominatimQueue = turn
    .catch(() => undefined)
    .then(() => new Promise((resolve) => setTimeout(resolve, NOMINATIM_GAP_MS)));
  return turn;
}

export function requestSignal(timeoutMs: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function getJson<T>(url: string, options: GeocodeOptions, timeoutMs = 8_000): Promise<T> {
  const response = await (options.fetchImpl ?? fetch)(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: requestSignal(timeoutMs, options.signal),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as T;
}

export interface NominatimHit {
  osm_type?: string;
  osm_id?: number;
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  name?: string;
  display_name: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

export async function nominatimSearch(
  params: Record<string, string>,
  options: GeocodeOptions = {},
): Promise<NominatimHit[]> {
  const search = new URLSearchParams({ format: "jsonv2", addressdetails: "1", ...params });
  const load = () =>
    inNominatimTurn(() =>
      getJson<NominatimHit[]>(`https://nominatim.openstreetmap.org/search?${search}`, options),
    );
  if (options.noCache) return load();
  return (await cached("nominatim", cacheKey([search.toString()]), MONTH, load)).value;
}

interface PhotonFeature {
  properties: Record<string, string | undefined>;
  geometry: { coordinates: [number, number] };
}

async function photon(path: string, options: GeocodeOptions): Promise<PhotonFeature[]> {
  const load = async () =>
    (await getJson<{ features?: PhotonFeature[] }>(`https://photon.komoot.io/${path}`, options)).features ?? [];
  if (options.noCache) return load();
  return (await cached("photon", cacheKey([path]), MONTH, load)).value;
}

/** Where a person is. Throws a sentence the model can pass on when nothing matches. */
export async function geocodePlace(query: string, options: GeocodeOptions = {}): Promise<GeocodedPlace> {
  try {
    const [hit] = await nominatimSearch({ q: query, limit: "1" }, options);
    if (hit) return { lat: Number(hit.lat), lng: Number(hit.lon), displayName: hit.display_name };
  } catch (error) {
    if (options.signal?.aborted) throw error;
  }
  const [feature] = await photon(`api/?q=${encodeURIComponent(query)}&limit=1`, options).catch(() => []);
  if (feature) {
    const [lng, lat] = feature.geometry.coordinates;
    return { lat, lng, displayName: feature.properties.name ?? query };
  }
  throw new Error(`Could not find "${query}" on the map.`);
}

export interface Town {
  town: string;
  state?: string;
}

/** The town a point falls in, or undefined when nobody can say. */
export async function townAt(point: LatLng, options: GeocodeOptions = {}): Promise<Town | undefined> {
  const path = `reverse?lat=${point.lat.toFixed(4)}&lon=${point.lng.toFixed(4)}&limit=1`;
  const [feature] = await photon(path, options).catch(() => []);
  const place = feature?.properties;
  const town = place?.city ?? place?.town ?? place?.village ?? place?.county;
  return town ? { town, state: place?.state } : undefined;
}

interface CensusResponse {
  result?: { addressMatches?: { matchedAddress: string; coordinates: { x: number; y: number } }[] };
}

/** A street address to a point. Undefined when no geocoder matches it. */
export async function geocodeAddress(
  address: string,
  options: GeocodeOptions = {},
): Promise<LatLng | undefined> {
  const compute = async (): Promise<LatLng | null> => {
    const url =
      "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json" +
      `&address=${encodeURIComponent(address)}`;
    const census = await getJson<CensusResponse>(url, options).catch(() => undefined);
    const match = census?.result?.addressMatches?.[0];
    if (match) return { lat: match.coordinates.y, lng: match.coordinates.x };
    const hits = await nominatimSearch({ q: address, limit: "1" }, options).catch(() => []);
    // A town-level hit would pin the place to the middle of the city.
    const hit = hits.find((entry) => entry.address?.house_number || entry.address?.road);
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  };
  if (options.noCache) return (await compute()) ?? undefined;
  // Only hits are stored, so an outage is not remembered as "no such address".
  const key = cacheKey([address.toLowerCase()]);
  const stored = await readCache<LatLng>("address", key);
  if (stored) return stored;
  const found = await compute();
  if (found) await writeCache("address", key, found, MONTH);
  return found ?? undefined;
}
