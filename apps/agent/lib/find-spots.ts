import {
  corridorRadiusKm,
  corridorSamples,
  fairMidpoint,
  geocodeAddress,
  geocodePlace,
  haversineRouter,
  leanMidpoint,
  matchTerms,
  mergeCandidates,
  orsRouter,
  osmSpots,
  rankSpots,
  requestedDiets,
  sameLabel,
  searchQueries,
  searchWeb,
  townAt,
  withinCorridor,
  type FindSpotsInput,
  type FindSpotsOutput,
  type LatLng,
  type Router,
  type Spot,
  type SpotCandidate,
  type SpotOrigin,
  type Town,
  type WebPage,
} from "@rp/ranker";
import { env } from "./env.js";
import { extractSpots } from "./spot-extraction.js";

/** Suburban driving. The ranker's default (24 km/h) is tuned for city dinners. */
const FALLBACK_SPEED_KMH = 45;
const MAX_ROUTED = 24;

/** Road times when ORS answers, straight-line estimates when it does not. */
function travelRouter(): Router {
  const fallback = haversineRouter({ speedKmh: FALLBACK_SPEED_KMH });
  const ors = env.ORS_API_KEY ? orsRouter({ apiKey: env.ORS_API_KEY, timeoutMs: 10_000 }) : undefined;
  return {
    kind: ors?.kind ?? fallback.kind,
    async table(sources, destinations) {
      if (!ors) return fallback.table(sources, destinations);
      try {
        return await ors.table(sources, destinations);
      } catch (error) {
        console.warn(`[chat] ${(error as Error).message}; using straight-line estimates`);
        return fallback.table(sources, destinations);
      }
    },
  };
}

function reportFailures(source: string, results: PromiseSettledResult<unknown>[]): void {
  for (const result of results) {
    if (result.status === "rejected") console.warn(`[chat] ${source}: ${(result.reason as Error).message}`);
  }
}

async function searchPages(input: FindSpotsInput, towns: Town[], signal?: AbortSignal): Promise<WebPage[]> {
  const key = env.FIRECRAWL_API_KEY;
  if (!key) return [];
  const results = await Promise.allSettled(
    searchQueries(input, towns).map((query) => searchWeb(query, key, { signal })),
  );
  reportFailures("web search", results);
  const pages = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  return [...new Map(pages.map((page) => [page.url, page])).values()];
}

async function discover(
  input: FindSpotsInput,
  origins: SpotOrigin[],
  center: LatLng,
  radiusKm: number,
  towns: Town[],
  signal?: AbortSignal,
): Promise<SpotCandidate[]> {
  const [listings, pages] = await Promise.all([
    osmSpots(center, radiusKm, matchTerms(input), { signal }),
    searchPages(input, towns, signal),
  ]);
  const read = await extractSpots({ query: input.query, pages, listings, signal }).catch((error: Error) => {
    if (signal?.aborted) throw error;
    console.warn(`[chat] extraction failed: ${error.name}`);
    return { spots: [], unrelated: new Set<number>() };
  });

  const located = await Promise.all(
    read.spots.map(async ({ city: _city, ...spot }): Promise<SpotCandidate[]> => {
      const point = await geocodeAddress(spot.address, { signal });
      return point ? [{ ...spot, ...point, source: "web" }] : [];
    }),
  );
  const mapped = await Promise.all(
    listings
      .filter((_, index) => !read.unrelated.has(index))
      .map(async (spot) => {
        if (spot.address) return spot;
        const at = await townAt(spot, { signal });
        return { ...spot, address: [at?.town, at?.state].filter(Boolean).join(", ") };
      }),
  );
  return mergeCandidates([...mapped, ...located.flat()])
    .filter((spot) => withinCorridor(spot, center, radiusKm))
    .sort((a, b) => distance(a, center) - distance(b, center))
    .slice(0, MAX_ROUTED);
}

function distance(a: LatLng, b: LatLng): number {
  return Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((b.lat * Math.PI) / 180));
}

function noteFor(spots: Spot[], input: FindSpotsInput, estimated: boolean): string | undefined {
  if (spots.length === 0) return `No ${input.query} spots turned up in this area.`;
  const notes: string[] = [];
  // Unconfirmed places sort last, so the first one speaks for the whole list.
  if (input.diets?.length && spots[0].tier === "B") {
    notes.push(`None of these places say they are ${input.diets.join(" and ")}. Call before you go.`);
  }
  if (estimated) notes.push("Drive times are estimates right now.");
  return notes.join(" ") || undefined;
}

/**
 * The work behind the `findSpotsBetween` tool. Yields progress as it learns
 * things, and the finished shortlist last.
 */
export async function* findSpots(request: FindSpotsInput, signal?: AbortSignal): AsyncGenerator<FindSpotsOutput> {
  const input = { ...request, diets: requestedDiets(request) };
  const { query } = input;
  yield { status: "progress", stage: "locating", query };

  const origins: SpotOrigin[] = await Promise.all(
    input.origins.map(async ({ label, location }) => {
      const { lat, lng } = await geocodePlace(location, { signal });
      return { label, query: location, lat, lng };
    }),
  );
  const router = travelRouter();
  const fair =
    origins.length === 1
      ? origins[0]
      : (
          await fairMidpoint(
            origins.map((origin) => ({
              name: origin.label,
              lat: origin.lat,
              lng: origin.lng,
              diets: [],
              cuisineLove: [],
              cuisineNope: [],
              budget: 4 as const,
              vibe: [],
              maxMinutes: Number.POSITIVE_INFINITY,
            })),
            router,
          )
        ).midpoint;
  const center = leanMidpoint(
    fair,
    origins.find((origin) => sameLabel(input.leanToward, origin.label)),
  );
  const towns = await Promise.all(corridorSamples(center, origins).map((point) => townAt(point, { signal })));
  const midpoint = { ...center, ...(towns[0] ? { label: towns[0].town } : {}) };
  yield { status: "progress", stage: "searching", query, origins, midpoint };

  // Nobody could name the towns: the people's own towns still make a search.
  const named = towns.filter((town) => town !== undefined);
  const searchTowns = named.length > 0 ? named : origins.map((origin) => ({ town: origin.query }));
  const candidates = await discover(input, origins, center, corridorRadiusKm(origins), searchTowns, signal);
  yield { status: "progress", stage: "routing", query, origins, midpoint, found: candidates.length };

  const table = candidates.length > 0 ? await router.table(origins, candidates) : { durations: [], kind: router.kind };
  const spots = rankSpots({ origins, candidates, durations: table.durations, request: input });
  const note = noteFor(spots, input, table.kind === "haversine");
  yield { status: "done", query, origins, midpoint, spots, router: table.kind, ...(note ? { note } : {}) };
}
