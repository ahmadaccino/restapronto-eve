import type { LatLng, Router, RouterResult } from "../types.js";

/**
 * openrouteservice matrix client (hosted at api.heigit.org for the free tier).
 *
 * This is the preferred travel-time source for the live product: it is a real
 * road router with a generous free quota and a key the project already has.
 * `resolveRouter` falls back to the public OSRM demo server and then to the
 * labelled haversine estimate, so a dead key degrades the answer instead of the
 * whole round.
 *
 * ORS takes `[lng, lat]` pairs and returns seconds; the rest of the codebase
 * speaks minutes and `{lat, lng}`.
 */

export interface OrsRouterOptions {
  apiKey?: string;
  baseUrl?: string;
  profile?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** ORS rejects matrices with more than this many routes; larger calls are split. */
  maxRoutes?: number;
}

interface OrsMatrixResponse {
  durations?: (number | null)[][];
  error?: { message?: string; code?: number } | string;
}

export function orsRouter(options: OrsRouterOptions = {}): Router {
  const apiKey = options.apiKey ?? process.env.ORS_API_KEY;
  const baseUrl = (options.baseUrl ?? "https://api.heigit.org/openrouteservice/v2").replace(/\/+$/, "");
  const profile = options.profile ?? "driving-car";
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxRoutes = options.maxRoutes ?? 3_000;
  const doFetch = options.fetchImpl ?? fetch;

  const request = async (sources: LatLng[], destinations: LatLng[]): Promise<number[][]> => {
    if (!apiKey) throw new Error("ORS_API_KEY is not set");
    const locations = [...sources, ...destinations].map((p) => [p.lng, p.lat]);
    const sourceIndexes = sources.map((_, index) => index);
    const destinationIndexes = destinations.map((_, index) => sources.length + index);

    const response = await doFetch(`${baseUrl}/matrix/${profile}`, {
      method: "POST",
      headers: {
        // heigit's hosted ORS expects the raw key in Authorization, not a Bearer token.
        authorization: apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        locations,
        sources: sourceIndexes,
        destinations: destinationIndexes,
        metrics: ["duration"],
        units: "m",
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const body = (await response.json().catch(() => ({}))) as OrsMatrixResponse;
    if (!response.ok) {
      const detail =
        typeof body.error === "string" ? body.error : (body.error?.message ?? response.statusText);
      throw new Error(`ORS matrix failed: HTTP ${response.status} ${detail}`);
    }
    if (!body.durations) throw new Error("ORS matrix returned no durations");
    return body.durations.map((row) =>
      row.map((seconds) => (seconds === null || seconds === undefined ? Number.POSITIVE_INFINITY : seconds / 60)),
    );
  };

  return {
    kind: "ors",
    async table(sources, destinations): Promise<RouterResult> {
      if (sources.length === 0 || destinations.length === 0) {
        return { durations: sources.map(() => []), kind: "ors" };
      }
      // Only split when the free-tier pair limit would be exceeded.
      if (sources.length * destinations.length <= maxRoutes) {
        return { durations: await request(sources, destinations), kind: "ors" };
      }
      const durations: number[][] = Array.from({ length: sources.length }, () => []);
      let filled = 0;
      while (filled < destinations.length) {
        const remaining = Math.max(1, Math.floor(maxRoutes / sources.length));
        const chunk = destinations.slice(filled, filled + remaining);
        const chunkDurations = await request(sources, chunk);
        chunkDurations.forEach((row, index) => {
          durations[index].push(...row);
        });
        filled += chunk.length;
      }
      return { durations, kind: "ors" };
    },
  };
}
