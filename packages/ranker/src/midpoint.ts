import { midpointCandidates } from "./geometry.js";
import type { FairMidpoint, LatLng, Person, Router, RouterResult } from "./types.js";

export interface FairMidpointResult {
  midpoint: FairMidpoint;
  /** durations[personIndex][candidateIndex] from the same table call. */
  table: RouterResult;
  /** The candidate list the optimizer searched, for inspection/debugging. */
  candidates: LatLng[];
}

/**
 * Minimax midpoint: the point that minimizes the worst one-way travel time for
 * any single member. Ties break on total travel, so a point that is equally
 * fair but shorter overall wins.
 */
export async function fairMidpoint(people: Person[], router: Router): Promise<FairMidpointResult> {
  if (people.length === 0) throw new Error("fairMidpoint() needs at least one person");
  const origins: LatLng[] = people.map((p) => ({ lat: p.lat, lng: p.lng }));
  const candidates = midpointCandidates(origins);
  const table = await router.table(origins, candidates);

  let best = 0;
  let bestMax = Number.POSITIVE_INFINITY;
  let bestSum = Number.POSITIVE_INFINITY;
  for (let c = 0; c < candidates.length; c += 1) {
    let max = 0;
    let sum = 0;
    for (let p = 0; p < origins.length; p += 1) {
      const minutes = table.durations[p][c];
      if (!Number.isFinite(minutes)) {
        max = Number.POSITIVE_INFINITY;
        break;
      }
      max = Math.max(max, minutes);
      sum += minutes;
    }
    if (max < bestMax - 1e-9 || (Math.abs(max - bestMax) < 1e-9 && sum < bestSum - 1e-9)) {
      best = c;
      bestMax = max;
      bestSum = sum;
    }
  }

  const pick = candidates[best];
  return {
    midpoint: {
      lat: pick.lat,
      lng: pick.lng,
      label: labelFor(pick, origins, people),
      maxMinutes: Number.isFinite(bestMax) ? round1(bestMax) : Number.POSITIVE_INFINITY,
      router: table.kind,
    },
    table,
    candidates,
  };
}

function labelFor(point: LatLng, origins: LatLng[], people: Person[]): string {
  for (let i = 0; i < origins.length; i += 1) {
    if (Math.abs(origins[i].lat - point.lat) < 1e-6 && Math.abs(origins[i].lng - point.lng) < 1e-6) {
      return `at ${people[i].name}'s origin`;
    }
  }
  return "optimized midpoint";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
