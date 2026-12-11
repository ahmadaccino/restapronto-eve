import { XMLParser } from "fast-xml-parser";
import { cacheKey, readCache, TTL, writeCache } from "./cache.js";
import type { OverpassPlace } from "./overpass.js";

/**
 * Live OpenStreetMap data through the main OSM API's `/api/0.6/map` endpoint.
 *
 * Why this exists: Overpass is the right tool for "restaurants near a point", and
 * the product tries it first. But the public Overpass instance bans shared IPs
 * and its mirrors go down (seen while building this: overpass-api.de answered
 * "permanently banned", three mirrors had a broken database, one was
 * Switzerland-only). The OSM API is a different service, needs no key, and is not
 * rate-limited into uselessness for a handful of bounding-box reads.
 *
 * The trade-off is that the API caps a bbox at ~50k nodes, so the search area is
 * tiled into ~1.2 km squares. That is enough for a dinner round: the group's
 * midpoint plus a few kilometres.
 *
 * Everything here is real, current OSM data. No fixture, no ratings invented.
 */

const OSM_API = "https://api.openstreetmap.org/api/0.6/map";

export interface OsmApiOptions {
  lat: number;
  lng: number;
  radiusM: number;
  /** Hard cap on tile requests; each one is a multi-MB download. */
  maxTiles?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  noCache?: boolean;
  /** Polite gap between tile requests; the API asks for at most one per second. */
  gapMs?: number;
}

export interface OsmApiResult {
  places: OverpassPlace[];
  tiles: number;
  bytes: number;
  errors: string[];
  source: "cache" | "osm-api";
}

interface RawTag {
  "@_k"?: string;
  "@_v"?: string;
}

interface RawNode {
  "@_id"?: string;
  "@_lat"?: string;
  "@_lon"?: string;
  tag?: RawTag | RawTag[];
}

interface RawWay {
  "@_id"?: string;
  nd?: { "@_ref"?: string } | { "@_ref"?: string }[];
  tag?: RawTag | RawTag[];
}

interface RawRelation extends RawWay {
  member?: { "@_type"?: string; "@_ref"?: string } | { "@_type"?: string; "@_ref"?: string }[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) => ["node", "way", "relation", "tag", "nd", "member"].includes(name),
  parseAttributeValue: false,
  trimValues: true,
});

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function tagsOf(element: { tag?: RawTag | RawTag[] }): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const tag of toArray(element.tag)) {
    const key = tag["@_k"];
    const value = tag["@_v"];
    if (key && value !== undefined) tags[key] = value;
  }
  return tags;
}

/**
 * Parses one `/api/0.6/map` response into places.
 *
 * Ways and relations are reduced to the average of their member coordinates: a
 * restaurant building is a footprint, and the doorway is close enough to its
 * centre for a travel-time matrix.
 */
export function parseOsmApi(xml: string): OverpassPlace[] {
  const doc = parser.parse(xml) as {
    osm?: { node?: RawNode[]; way?: RawWay[]; relation?: RawRelation[] };
  };
  const nodes = toArray(doc.osm?.node);
  const coords = new Map<string, { lat: number; lng: number }>();
  for (const node of nodes) {
    const id = node["@_id"];
    const lat = Number(node["@_lat"]);
    const lng = Number(node["@_lon"]);
    if (id && Number.isFinite(lat) && Number.isFinite(lng)) coords.set(id, { lat, lng });
  }

  const places: OverpassPlace[] = [];
  const seen = new Set<string>();
  const push = (
    osmId: string,
    tags: Record<string, string>,
    point: { lat: number; lng: number } | undefined,
  ) => {
    const name = tags.name?.trim();
    const amenity = tags.amenity;
    if (!name || !point) return;
    if (amenity !== "restaurant" && amenity !== "fast_food") return;
    if (/^(yes|true)$/i.test(tags.disused ?? "") || /^closed$/i.test(tags["opening_hours"] ?? "")) return;
    if (seen.has(osmId)) return;
    seen.add(osmId);

    const cuisines = (tags.cuisine ?? "")
      .split(";")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);

    const dietTags: OverpassPlace["dietTags"] = {};
    const dietKeys: Record<string, string> = {
      "diet:vegetarian": "vegetarian",
      "diet:vegan": "vegan",
      "diet:halal": "halal",
      "diet:kosher": "kosher",
      "diet:pescatarian": "pescatarian",
      "diet:gluten_free": "gluten-free",
      "diet:gluten-free": "gluten-free",
    };
    for (const [key, diet] of Object.entries(dietKeys)) {
      const value = tags[key]?.toLowerCase();
      if (value === "yes" || value === "only" || value === "no") dietTags[diet] = value;
    }

    places.push({
      osmId,
      name,
      lat: point.lat,
      lng: point.lng,
      cuisines,
      amenity,
      website: tags.website ?? tags["contact:website"] ?? undefined,
      menuUrl: tags["menu:url"] ?? tags["website:menu"] ?? tags.menu ?? undefined,
      street: [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ") || undefined,
      phone: tags.phone ?? tags["contact:phone"] ?? undefined,
      openingHours: tags["opening_hours"] ?? undefined,
      dietTags,
      hasWikipedia: Boolean(tags.wikipedia || tags.wikidata),
      brand: tags.brand ?? undefined,
    });
  };

  for (const node of nodes) {
    const id = node["@_id"];
    if (!id) continue;
    push(`node/${id}`, tagsOf(node), coords.get(id));
  }

  for (const way of toArray(doc.osm?.way)) {
    const id = way["@_id"];
    if (!id) continue;
    const points = toArray(way.nd)
      .map((nd) => coords.get(nd["@_ref"] ?? ""))
      .filter((point): point is { lat: number; lng: number } => Boolean(point));
    if (points.length === 0) continue;
    const centre = {
      lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
      lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length,
    };
    push(`way/${id}`, tagsOf(way), centre);
  }

  for (const relation of toArray(doc.osm?.relation)) {
    const id = relation["@_id"];
    if (!id) continue;
    const points = toArray(relation.member)
      .filter((member) => member["@_type"] === "node")
      .map((member) => coords.get(member["@_ref"] ?? ""))
      .filter((point): point is { lat: number; lng: number } => Boolean(point));
    if (points.length === 0) continue;
    const centre = {
      lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length,
      lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length,
    };
    push(`relation/${id}`, tagsOf(relation), centre);
  }

  return places;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Tiles the search circle with squares small enough to stay under the node cap.
 * 0.008° of latitude is ~0.9 km; longitude is scaled by cos(lat) so the tiles are
 * roughly square in metres.
 */
export function tilesFor(lat: number, lng: number, radiusM: number, maxTiles = 9): {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}[] {
  const latDelta = 0.008;
  const lngDelta = latDelta / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const latRadius = radiusM / 111_320;
  const lngRadius = radiusM / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const rows = Math.ceil((latRadius * 2) / latDelta);
  const cols = Math.ceil((lngRadius * 2) / lngDelta);

  const tiles: { minLat: number; minLng: number; maxLat: number; maxLng: number }[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const minLat = lat - latRadius + row * latDelta;
      const minLng = lng - lngRadius + col * lngDelta;
      const tile = { minLat, minLng, maxLat: minLat + latDelta, maxLng: minLng + lngDelta };
      // Only tiles whose centre is inside the circle; corners are close enough.
      const centreLat = (tile.minLat + tile.maxLat) / 2;
      const centreLng = (tile.minLng + tile.maxLng) / 2;
      const metres = Math.hypot(
        (centreLat - lat) * 111_320,
        (centreLng - lng) * 111_320 * Math.cos((lat * Math.PI) / 180),
      );
      if (metres <= radiusM + 400) tiles.push(tile);
    }
  }

  // Closest tiles first, so a capped call still covers the middle.
  tiles.sort((a, b) => {
    const distance = (tile: { minLat: number; minLng: number; maxLat: number; maxLng: number }) =>
      Math.hypot(
        ((tile.minLat + tile.maxLat) / 2 - lat) * 111_320,
        ((tile.minLng + tile.maxLng) / 2 - lng) * 111_320 * Math.cos((lat * Math.PI) / 180),
      );
    return distance(a) - distance(b);
  });
  return tiles.slice(0, maxTiles);
}

export async function discoverViaOsmApi(options: OsmApiOptions): Promise<OsmApiResult> {
  const maxTiles = options.maxTiles ?? 6;
  const gapMs = options.gapMs ?? 600;
  const tiles = tilesFor(options.lat, options.lng, options.radiusM, maxTiles);
  const errors: string[] = [];
  let bytes = 0;

  const places: OverpassPlace[] = [];
  let cacheHits = 0;
  for (let index = 0; index < tiles.length; index += 1) {
    const tile = tiles[index];
    if (index > 0 && gapMs > 0) await sleep(gapMs);
    const key = cacheKey([
      "osm-api",
      tile.minLat.toFixed(5),
      tile.minLng.toFixed(5),
      tile.maxLat.toFixed(5),
      tile.maxLng.toFixed(5),
    ]);
    try {
      const cachedTile = options.noCache ? undefined : await readCache<TileValue>("osm-api", key);
      if (cachedTile) {
        places.push(...cachedTile.places);
        bytes += cachedTile.bytes;
        cacheHits += 1;
        continue;
      }
      const bbox = [tile.minLng, tile.minLat, tile.maxLng, tile.maxLat]
        .map((value) => value.toFixed(6))
        .join(",");
      const response = await (options.fetchImpl ?? fetch)(`${OSM_API}?bbox=${bbox}`, {
        headers: {
          "user-agent": "restapronto/0.2 (dinner shortlist demo; contact: ahmadaccino)",
          accept: "application/xml",
        },
        signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status} ${text.slice(0, 120)}`);
      }
      const xml = await response.text();
      bytes += xml.length;
      const parsed = parseOsmApi(xml);
      places.push(...parsed);
      await writeCache<TileValue>("osm-api", key, { places: parsed, bytes: xml.length }, TTL.overpass);
    } catch (error) {
      errors.push(`tile ${index + 1}/${tiles.length}: ${(error as Error).message}`);
    }
  }

  return {
    places,
    tiles: tiles.length,
    bytes,
    errors,
    source: cacheHits === tiles.length && tiles.length > 0 ? "cache" : "osm-api",
  };
}

interface TileValue {
  places: OverpassPlace[];
  bytes: number;
}
