import { dietsSatisfiedBy, itemSatisfies } from "./diet.js";
import type { Candidate, Diet, MenuItem, Person } from "./types.js";

export const VIBE_VOCAB = [
  "date-night",
  "group-friendly",
  "quick",
  "lively",
  "cozy",
  "outdoor",
  "counter-service",
  "splurge",
] as const;

export interface CandidateAnalysis {
  candidate: Candidate;
  cuisineLabels: string[];
  vibes: string[];
  /** diet -> names of menu items that carry that verified diet tag. */
  dietEvidence: Record<string, string[]>;
  /** cuisine label -> share of menu items tagged with it (0..1). */
  cuisineShares: Record<string, number>;
  menuConfirmed: boolean;
}

export function analyzeCandidate(candidate: Candidate): CandidateAnalysis {
  const menuConfirmed = (candidate.menuEvidence ?? "unknown") === "confirmed";
  const items: MenuItem[] = menuConfirmed ? candidate.menuItems : [];

  const dietEvidence: Record<string, string[]> = {};
  const cuisineShares: Record<string, number> = {};
  const cuisineLabels = candidate.cuisines.map((c) => c.toLowerCase());

  for (const item of items) {
    for (const tag of item.tags) {
      const diet = tag.toLowerCase();
      if ((DIET_LIKE as readonly string[]).includes(diet)) {
        // Record implied diets too (vegan -> vegetarian -> pescatarian), so a
        // pescatarian can be matched to a verified vegan dish.
        for (const satisfied of dietsSatisfiedBy(diet)) {
          dietEvidence[satisfied] ??= [];
          if (!dietEvidence[satisfied].includes(item.name)) dietEvidence[satisfied].push(item.name);
        }
      }
    }
    for (const cuisine of cuisineLabels) {
      if (item.tags.some((tag) => tag.toLowerCase() === cuisine)) {
        cuisineShares[cuisine] = (cuisineShares[cuisine] ?? 0) + 1;
      }
    }
  }
  for (const cuisine of Object.keys(cuisineShares)) {
    cuisineShares[cuisine] = cuisineShares[cuisine] / items.length;
  }

  const vibes = new Set<string>((candidate.vibes ?? []).map((v) => v.toLowerCase()));
  for (const item of items) {
    for (const tag of item.tags) {
      const lower = tag.toLowerCase();
      if ((VIBE_VOCAB as readonly string[]).includes(lower)) vibes.add(lower);
    }
  }

  return {
    candidate,
    cuisineLabels,
    vibes: [...vibes],
    dietEvidence,
    cuisineShares,
    menuConfirmed,
  };
}

const DIET_LIKE = [
  "halal",
  "vegetarian",
  "vegan",
  "pescatarian",
  "kosher",
  "gluten-free",
] as const;

export type BlockerKind = "travel" | "budget" | "diet" | "conflict";

export interface FilterOutcome {
  passed: boolean;
  reasons: string[];
  /** Machine-readable reason kinds, so callers can ask "was budget the only problem?". */
  blockers: { kind: BlockerKind; detail: string }[];
  toleratedConflict?: { person: string; cuisine: string; detail: string };
}

/**
 * Hard filters, in the order a person would care about:
 *   1. per-person travel ceiling,
 *   2. group budget ceiling,
 *   3. every hard diet satisfiable from a *verified* menu item,
 *   4. cuisine conflicts, with the menu-majority escape hatch.
 */
export function applyHardFilters(
  analysis: CandidateAnalysis,
  people: Person[],
  minutesByPerson: number[],
): FilterOutcome {
  const reasons: string[] = [];
  const blockers: { kind: BlockerKind; detail: string }[] = [];
  const candidate = analysis.candidate;

  const block = (kind: BlockerKind, detail: string) => {
    reasons.push(detail);
    blockers.push({ kind, detail });
  };

  people.forEach((person, index) => {
    const minutes = minutesByPerson[index];
    if (!Number.isFinite(minutes)) {
      block("travel", `${person.name}: no road route`);
    } else if (minutes > person.maxMinutes) {
      block("travel", `${person.name} would travel ${Math.round(minutes)} min (limit ${person.maxMinutes})`);
    }
  });

  // The ceiling is the most generous budget anyone named: if every member caps at
  // $$, a $$$$ dinner is not a "slightly over" answer, it is a different plan.
  const budgetCeiling = Math.max(...people.map((p) => p.budget));
  if (candidate.price > budgetCeiling) {
    block(
      "budget",
      `${"$".repeat(candidate.price)} price is over the group's ceiling (${"$".repeat(budgetCeiling)})`,
    );
  }

  for (const person of people) {
    for (const diet of person.diets as Diet[]) {
      const dishes = analysis.dietEvidence[diet] ?? [];
      if (!analysis.menuConfirmed) {
        block("diet", `${person.name} needs ${diet}, and this menu is unverified`);
      } else if (dishes.length === 0) {
        block("diet", `${person.name} needs ${diet}, and no verified ${diet} dish exists`);
      }
    }
  }

  let toleratedConflict: FilterOutcome["toleratedConflict"];
  for (const person of people) {
    for (const nope of person.cuisineNope) {
      const cuisine = nope.toLowerCase();
      const isThisCuisine = analysis.cuisineLabels.includes(cuisine);
      if (!isThisCuisine) continue;
      const share = analysis.cuisineShares[cuisine] ?? (analysis.menuConfirmed ? 0 : 1);
      const mostlyOther = analysis.menuConfirmed && analysis.cuisineLabels.length > 1 && share < 0.5;
      if (mostlyOther && !toleratedConflict) {
        toleratedConflict = {
          person: person.name,
          cuisine,
          detail: `only ${Math.round(share * 100)}% of the menu is ${cuisine}`,
        };
      } else if (!mostlyOther) {
        block(
          "conflict",
          `${person.name} nopes ${cuisine}, and ${
            analysis.menuConfirmed
              ? `${Math.round(share * 100)}% of the menu is ${cuisine}`
              : "the menu is unverified"
          }`,
        );
      }
    }
  }

  return { passed: blockers.length === 0, reasons, blockers, toleratedConflict };
}

export function satisfiesDiet(item: MenuItem, diet: string): boolean {
  return itemSatisfies(item, diet as Diet);
}
