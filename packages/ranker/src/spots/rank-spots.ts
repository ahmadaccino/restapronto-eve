import { roundMinutes } from "../minutes.js";
import { brandKey } from "./corridor.js";
import type { FindSpotsInput, Spot, SpotCandidate, SpotOrigin, SpotTier } from "./types.js";

export interface RankSpotsOptions {
  origins: SpotOrigin[];
  candidates: SpotCandidate[];
  /** durations[originIndex][candidateIndex], in minutes. */
  durations: number[][];
  request: Pick<FindSpotsInput, "query" | "diets" | "maxPrice" | "openLate" | "leanToward">;
  limit?: number;
  /** Two branches of one chain are fine; five are not a shortlist. */
  maxPerBrand?: number;
}

export function mapsUrl(name: string, address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${address}`)}`;
}

export function sameLabel(a: string | undefined, b: string): boolean {
  return a?.trim().toLowerCase() === b.trim().toLowerCase();
}

function fairnessNote(travel: Spot["travel"]): string {
  if (travel.length === 1) return `${travel[0].minutes} min away`;
  const sorted = [...travel].sort((a, b) => a.minutes - b.minutes);
  const near = sorted[0];
  const far = sorted[sorted.length - 1];
  const gap = far.minutes - near.minutes;
  if (gap === 0) return "Same drive for everyone";
  if (gap <= 5) return `Nearly even, ${gap} min apart`;
  return `${near.label} ${near.label.toLowerCase() === "you" ? "get" : "gets"} the shorter drive by ${gap} min`;
}

function priceLevel(price?: string): number | undefined {
  const match = /^\$+/.exec(price ?? "");
  return match ? match[0].length : undefined;
}

/**
 * Lower is better. The worst single drive leads, because that is the person who
 * would say no; imbalance and unconfirmed asks then break ties.
 */
function cost(minutes: number[], candidate: SpotCandidate, options: RankSpotsOptions): number {
  const { request, origins } = options;
  const max = Math.max(...minutes);
  const min = Math.min(...minutes);
  const leanIndex = origins.findIndex((origin) => sameLabel(request.leanToward, origin.label));
  let value =
    leanIndex >= 0 ? minutes[leanIndex] * 1.5 + max * 0.4 : max + (max - min) * 0.35;
  if (request.openLate && !candidate.openLate) value += candidate.openLate === false ? 30 : 12;
  for (const diet of request.diets ?? []) {
    // Far enough that a confirmed place always comes before an unconfirmed one.
    if (!hasDiet(candidate, diet)) value += 200;
  }
  const level = priceLevel(candidate.price);
  if (request.maxPrice && level && level > request.maxPrice) value += 15;
  if (candidate.rating) value -= (candidate.rating - 4) * 3;
  return value;
}

const DIETS = ["halal", "kosher", "vegan", "vegetarian", "gluten-free", "pescatarian"];

/**
 * The diets a request asks for, including one written into the craving itself:
 * "halal tacos" is a diet rule even when nobody listed it as one.
 */
export function requestedDiets(request: Pick<FindSpotsInput, "query" | "diets">): string[] {
  const query = request.query.toLowerCase().replace(/gluten free/g, "gluten-free");
  const written = DIETS.filter((diet) => new RegExp(`\\b${diet}\\b`).test(query));
  const listed = (request.diets ?? []).map((diet) => diet.trim().toLowerCase().replace(/[_ ]/g, "-")).filter(Boolean);
  return [...new Set([...listed, ...written])];
}

function hasDiet(candidate: SpotCandidate, diet: string): boolean {
  return (candidate.diets ?? []).some((value) => sameLabel(value, diet));
}

function cautionFor(candidate: SpotCandidate, request: RankSpotsOptions["request"]): string | undefined {
  const unknown = (request.diets ?? []).filter((diet) => !hasDiet(candidate, diet));
  if (request.openLate && !candidate.openLate) unknown.push("late hours");
  if (unknown.length === 0) return undefined;
  return `Couldn’t confirm ${unknown.join(" or ")}. Check before you go.`;
}

const TIERS: SpotTier[] = ["S", "A", "B"];

function lowerTier(a: SpotTier, b: SpotTier): SpotTier {
  return TIERS[Math.max(TIERS.indexOf(a), TIERS.indexOf(b))];
}

function tierFor(costGap: number, caution: string | undefined, dietsConfirmed: boolean): SpotTier {
  if (!dietsConfirmed) return "B";
  if (costGap <= 6 && !caution) return "S";
  return costGap <= 16 ? "A" : "B";
}

/** The one travel fact that sets a place apart from the rest of the list. */
function whyItFits(index: number, trips: Spot["travel"][], leanToward?: string): string {
  const travel = trips[index];
  const worst = (legs: Spot["travel"]) => Math.max(...legs.map((leg) => leg.minutes));
  const max = worst(travel);
  if (travel.length === 1) return index === 0 ? "The best match close by." : `${max} min door to door.`;

  const leaned = travel.find((leg) => sameLabel(leanToward, leg.label));
  if (index === 0 && leaned) return `Leans toward ${leaned.label}, and nobody drives more than ${max} min.`;
  if (trips.every((other) => worst(other) >= max)) return `The fairest drive on the list: nobody goes over ${max} min.`;

  const quickest = travel.find((leg, person) => trips.every((other) => other[person].minutes >= leg.minutes));
  if (quickest) {
    const who = quickest.label.toLowerCase() === "you" ? "you" : quickest.label;
    return `The quickest trip for ${who}, at ${quickest.minutes} min.`;
  }
  return `Nobody drives more than ${max} min.`;
}

export function rankSpots(options: RankSpotsOptions): Spot[] {
  const { origins, candidates, durations, request } = options;
  const scored = candidates
    .map((candidate, index) => ({
      candidate,
      minutes: origins.map((_, person) => durations[person]?.[index] ?? Number.POSITIVE_INFINITY),
    }))
    .filter((entry) => entry.minutes.every(Number.isFinite))
    .map((entry) => ({ ...entry, cost: cost(entry.minutes, entry.candidate, options) }))
    .sort((a, b) => a.cost - b.cost);

  const perBrand = new Map<string, number>();
  const kept = scored
    .filter(({ candidate }) => {
      const key = brandKey(candidate.name);
      const count = perBrand.get(key) ?? 0;
      perBrand.set(key, count + 1);
      return count < (options.maxPerBrand ?? 2);
    })
    .slice(0, options.limit ?? 6);

  const trips = kept.map(({ minutes }) =>
    origins.map((origin, person) => ({ label: origin.label, minutes: roundMinutes(minutes[person]) })),
  );
  let tier: SpotTier = "S";
  return kept.map(({ candidate, cost: value }, index) => {
    const travel = trips[index];
    const caution = cautionFor(candidate, request);
    const dietsConfirmed = (request.diets ?? []).every((diet) => hasDiet(candidate, diet));
    // Tiers only step down the list, so a caution higher up cannot leave an S under an A.
    tier = lowerTier(tier, tierFor(value - kept[0].cost, caution, dietsConfirmed));
    return {
      id: `${brandKey(candidate.name).replace(/\s+/g, "-")}-${candidate.lat.toFixed(4)}-${candidate.lng.toFixed(4)}`,
      rank: index + 1,
      tier,
      name: candidate.name,
      category: candidate.category,
      address: candidate.address,
      lat: candidate.lat,
      lng: candidate.lng,
      ...(candidate.price ? { price: candidate.price } : {}),
      ...(candidate.rating ? { rating: candidate.rating } : {}),
      vibeNote: candidate.vibeNote ?? "",
      whyItFits: whyItFits(index, trips, request.leanToward),
      ...(candidate.highlights?.length ? { highlights: candidate.highlights.slice(0, 3) } : {}),
      ...(caution ? { caution } : {}),
      ...(candidate.website ? { website: candidate.website } : {}),
      mapsUrl: mapsUrl(candidate.name, candidate.address),
      travel,
      maxMinutes: Math.max(...travel.map((leg) => leg.minutes)),
      fairnessNote: fairnessNote(travel),
    };
  });
}
