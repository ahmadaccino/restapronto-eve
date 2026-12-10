import type { CandidateAnalysis } from "./filters.js";
import type { Person } from "./types.js";

export interface PersonScore {
  /** 0..100 */
  score: number;
  /** Human-facing breakdown used to build the "why". */
  parts: {
    travel: number;
    cuisine: number;
    budget: number;
    vibe: number;
    rating: number;
  };
  signals: {
    cuisineLoved: string[];
    cuisineTolerated: string[];
    overBudget: boolean;
    vibesMatched: string[];
    dietEvidence: Record<string, string[]>;
  };
}

/**
 * Travel weight stays highest because fairness is the product, but the hard
 * `maxMinutes` cap already removes the unacceptable trips, so the curve inside
 * the cap is deliberately gentle: a 30-minute ride is a cost, not a failure.
 */
const WEIGHTS = {
  travel: 0.35,
  cuisine: 0.25,
  budget: 0.12,
  vibe: 0.12,
  rating: 0.16,
} as const;

/** Per-person utility in 0..100. Travel dominates: the group came for fairness. */
export function scorePerson(
  analysis: CandidateAnalysis,
  person: Person,
  minutes: number,
  toleratedCuisines: string[],
): PersonScore {
  const candidate = analysis.candidate;

  const travelRatio = Number.isFinite(minutes) ? Math.min(1, minutes / Math.max(person.maxMinutes, 1)) : 1;
  const travel = 100 * (1 - travelRatio ** 1.6);

  const loved = person.cuisineLove
    .map((c) => c.toLowerCase())
    .filter((c) => analysis.cuisineLabels.includes(c) || analysis.vibes.includes(c));
  const tolerated = person.cuisineNope.filter((c) => toleratedCuisines.includes(c.toLowerCase()));
  let cuisine = 50;
  if (loved.length > 0) cuisine += 35 * Math.min(1, loved.length);
  if (!analysis.menuConfirmed) cuisine -= 10;
  cuisine -= 30 * tolerated.length;
  cuisine = clamp(cuisine);

  const overBudget = candidate.price > person.budget;
  const budgetGap = candidate.price - person.budget;
  let budget = 100;
  if (overBudget) budget = clamp(100 - 40 * Math.max(1, budgetGap));
  else if (budgetGap <= -2) budget = 70; // much cheaper than they wanted: fine, not exciting
  else budget = 95;

  const wanted = person.vibe.map((v) => v.toLowerCase());
  const vibesMatched = wanted.filter((v) => analysis.vibes.includes(v));
  const vibe = wanted.length === 0 ? 60 : clamp((vibesMatched.length / wanted.length) * 100);

  const rating = clamp((candidate.rating / 5) * 100);

  const score =
    WEIGHTS.travel * travel +
    WEIGHTS.cuisine * cuisine +
    WEIGHTS.budget * budget +
    WEIGHTS.vibe * vibe +
    WEIGHTS.rating * rating;

  return {
    score: round2(score),
    parts: {
      travel: round2(travel),
      cuisine: round2(cuisine),
      budget: round2(budget),
      vibe: round2(vibe),
      rating: round2(rating),
    },
    signals: {
      cuisineLoved: loved,
      cuisineTolerated: tolerated,
      overBudget,
      vibesMatched: [...vibesMatched],
      dietEvidence: pickEvidence(analysis, person),
    },
  };
}

function pickEvidence(analysis: CandidateAnalysis, person: Person): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const diet of person.diets) {
    const dishes = analysis.dietEvidence[diet] ?? [];
    if (dishes.length > 0) out[diet] = dishes.slice(0, 3);
  }
  return out;
}

/** Blend of mean and min: the "least misery" family, with a configurable mix. */
export function groupScore(personScores: number[], meanWeight = 0.6): { mean: number; min: number; group: number } {
  if (personScores.length === 0) return { mean: 0, min: 0, group: 0 };
  const mean = personScores.reduce((a, b) => a + b, 0) / personScores.length;
  const min = Math.min(...personScores);
  const group = meanWeight * mean + (1 - meanWeight) * min;
  return { mean: round2(mean), min: round2(min), group: round2(group) };
}

export function clamp(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
