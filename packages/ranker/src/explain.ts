import type { CandidateAnalysis } from "./filters.js";
import { roundMinutes } from "./minutes.js";
import type { PersonScore } from "./scoring.js";
import type { Person } from "./types.js";

/** Turns the score breakdown into one sentence a person would actually read. */
export function explainPerson(
  analysis: CandidateAnalysis,
  person: Person,
  minutes: number,
  score: PersonScore,
  tolerated: { cuisine: string; detail: string } | undefined,
): string {
  const bits: string[] = [];
  const candidate = analysis.candidate;

  if (Number.isFinite(minutes)) {
    // Same rule as the badge the board prints: one number, two places.
    bits.push(`${roundMinutes(minutes)} min away (your limit ${person.maxMinutes})`);
  } else {
    bits.push("no road route from you");
  }

  if (score.signals.cuisineLoved.length > 0) {
    bits.push(`hits your ${score.signals.cuisineLoved.join(" / ")} craving`);
  } else if (person.cuisineNope.length > 0 && tolerated) {
    bits.push(`it is ${tolerated.cuisine}, but ${tolerated.detail}`);
  }

  for (const [diet, dishes] of Object.entries(score.signals.dietEvidence)) {
    const shown = dishes.slice(0, 2).join(" and ");
    bits.push(`${diet} verified: ${shown}`);
  }
  if (candidate.menuItems.length === 0) {
    bits.push("menu unverified, so nothing diet-wise is confirmed");
  }

  if (score.signals.overBudget) {
    bits.push(`over your budget (${"$".repeat(candidate.price)} vs your ${"$".repeat(person.budget)})`);
  } else if (candidate.price < person.budget - 1) {
    bits.push(`cheaper than you planned (${"$".repeat(candidate.price)})`);
  }

  if (score.signals.vibesMatched.length > 0) {
    bits.push(`matches ${score.signals.vibesMatched.join(" + ")}`);
  }

  bits.push(`${candidate.rating.toFixed(1)}★`);

  return bits.join("; ");
}

/**
 * Short group-level reason for why this place sits in its tier.
 *
 * The budget note matters: a place can score higher than an S-tier one and still
 * sit below it, because S means "fits everyone". Saying so out loud is the
 * difference between a ranking that reads as considered and one that reads as
 * broken.
 */
export function explainGroup(
  analysis: CandidateAnalysis,
  scores: { mean: number; min: number },
  tier: "S" | "A" | "B",
  options: { fitsBudget?: boolean } = {},
): string {
  const menuNote = analysis.menuConfirmed
    ? "verified menu covers every hard diet"
    : "menu unverified, so it cannot be S-tier";
  const budgetNote =
    options.fitsBudget === false ? "; over at least one member's budget, so it cannot be S-tier" : "";
  const worst = scores.min >= 70 ? "nobody drew the short straw" : `worst member scores ${scores.min}`;
  return `${tier}-tier: ${menuNote}${budgetNote}; ${worst} (mean ${scores.mean})`;
}
