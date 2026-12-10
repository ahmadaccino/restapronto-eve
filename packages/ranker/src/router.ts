import type { LatLng, Router, RouterKind, RouterResult } from "./types.js";
import { orsRouter } from "./live/ors.js";

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Straight-line distance inflated by a road-winding factor, then divided by an
 * average urban speed. Deliberately crude: this is the labeled fallback used when
 * the OSRM demo router is unreachable.
 */
export function haversineRouter(options: { speedKmh?: number; windingFactor?: number } = {}): Router {
  const speedKmh = options.speedKmh ?? 24;
  const windingFactor = options.windingFactor ?? 1.32;
  return {
    kind: "haversine",
    async table(sources, destinations) {
      const durations = sources.map((source) =>
        destinations.map((dest) => (haversineKm(source, dest) * windingFactor * 60) / speedKmh),
      );
      return { durations, kind: "haversine" };
    },
  };
}

export interface OsrmRouterOptions {
  baseUrl?: string;
  timeoutMs?: number;
  /** Max coordinates per table request; the public demo server rejects long URLs with 414. */
  chunkSize?: number;
  /** Polite gap between chunk requests; the public demo server rate limits. */
  delayMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * OSRM `table` service client. Both axes are chunked because the public demo
 * server answers a long coordinate list with HTTP 414, and requests are spaced
 * out because it rate limits.
 *
 * The demo server (router.project-osrm.org) is not meant for production traffic,
 * so every failure surfaces as a thrown error and the caller decides whether to
 * fall back.
 */
export function osrmRouter(options: OsrmRouterOptions = {}): Router {
  const baseUrl = (options.baseUrl ?? "https://router.project-osrm.org").replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 8_000;
  const chunkSize = options.chunkSize ?? 24;
  const delayMs = options.delayMs ?? 250;
  const doFetch = options.fetchImpl ?? fetch;

  return {
    kind: "osrm",
    async table(sources, destinations) {
      const durations: number[][] = Array.from({ length: sources.length }, () =>
        Array.from({ length: destinations.length }, () => 0),
      );
      let requestIndex = 0;
      for (let sourceStart = 0; sourceStart < sources.length; sourceStart += chunkSize) {
        const sourceChunk = sources.slice(sourceStart, sourceStart + chunkSize);
        for (let destStart = 0; destStart < destinations.length; destStart += chunkSize) {
          const destChunk = destinations.slice(destStart, destStart + chunkSize);
          if (requestIndex > 0 && delayMs > 0) await sleep(delayMs);
          requestIndex += 1;
          const path = [...sourceChunk, ...destChunk].map((p) => `${p.lng},${p.lat}`).join(";");
          const url =
            `${baseUrl}/table/v1/driving/${path}` +
            `?sources=${sourceChunk.map((_, index) => index).join(";")}` +
            `&annotations=duration`;
          const response = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
          if (!response.ok) {
            throw new Error(`OSRM table failed: HTTP ${response.status} ${response.statusText}`);
          }
          const body = (await response.json()) as {
            code?: string;
            durations?: (number | null)[][];
            message?: string;
          };
          if (body.code !== "Ok" || !body.durations) {
            throw new Error(`OSRM table returned ${body.code ?? "no code"}: ${body.message ?? ""}`);
          }
          // OSRM answers with one row per source and one column per point in the
          // path, so the destination columns start after the source chunk.
          const destinationsOffset = sourceChunk.length;
          body.durations.forEach((row, rowIndex) => {
            destChunk.forEach((_, chunkIndex) => {
              const seconds = row[destinationsOffset + chunkIndex];
              durations[sourceStart + rowIndex][destStart + chunkIndex] =
                seconds === null || seconds === undefined ? Number.POSITIVE_INFINITY : seconds / 60;
            });
          });
        }
      }
      return { durations, kind: "osrm" };
    },
  };
}

export interface ResolveRouterOptions {
  /** Set false to force the labeled haversine fallback. */
  preferOsrm?: boolean;
  /** Set false to skip openrouteservice even when a key is configured. */
  preferOrs?: boolean;
  orsApiKey?: string;
  /** Used for both ORS and OSRM when set. */
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** A cheap probe table used once to decide whether a router answers at all. */
  probe?: { sources: LatLng[]; destinations: LatLng[] };
}

export interface ResolvedRouter {
  router: Router;
  kind: RouterKind;
  note?: string;
  /** Cached probe result so the first real call does not pay for it twice. */
  probeResult?: RouterResult;
}

/**
 * Wraps a router so a mid-run failure (rate limit, 414, timeout) degrades to the
 * labeled haversine estimate instead of failing the whole ranking. The returned
 * `notes` says what happened, and `kind` reports whichever engine answered.
 */
export function withHaversineFallback(router: Router): { router: Router; notes: string[] } {
  const notes: string[] = [];
  const fallback = haversineRouter();
  return {
    notes,
    router: {
      kind: router.kind,
      async table(sources, destinations) {
        try {
          return await router.table(sources, destinations);
        } catch (error) {
          const note = `${router.kind} failed (${(error as Error).message}); fell back to haversine`;
          notes.push(note);
          return fallback.table(sources, destinations);
        }
      },
    },
  };
}

export async function resolveRouter(options: ResolveRouterOptions = {}): Promise<ResolvedRouter> {
  const fallback = haversineRouter();
  if (options.preferOsrm === false) {
    return { router: fallback, kind: "haversine", note: "OSRM disabled; using haversine estimate" };
  }
  const probe = options.probe ?? {
    sources: [{ lat: 38.9072, lng: -77.032 }],
    destinations: [{ lat: 38.8977, lng: -77.0365 }],
  };

  // openrouteservice first: it is a real road router with a free quota, and the
  // public OSRM demo server is explicitly not for production traffic.
  const orsKey = options.orsApiKey ?? process.env.ORS_API_KEY;
  let orsNote: string | undefined;
  if (options.preferOrs !== false && orsKey) {
    const ors = orsRouter({
      apiKey: orsKey,
      timeoutMs: options.timeoutMs,
      fetchImpl: options.fetchImpl,
    });
    try {
      const probeResult = await ors.table(probe.sources, probe.destinations);
      return { router: ors, kind: "ors", probeResult };
    } catch (error) {
      orsNote = `ORS unreachable (${(error as Error).message})`;
    }
  }

  const osrm = osrmRouter(options);
  try {
    const probeResult = await osrm.table(probe.sources, probe.destinations);
    return { router: osrm, kind: "osrm", probeResult, ...(orsNote ? { note: orsNote } : {}) };
  } catch (error) {
    const osrmNote = `OSRM unreachable (${(error as Error).message})`;
    return {
      router: fallback,
      kind: "haversine",
      note: `${[orsNote, osrmNote].filter(Boolean).join("; ")}; using haversine at 24 km/h with a 1.32 winding factor`,
    };
  }
}
