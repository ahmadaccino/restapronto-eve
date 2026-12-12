import { applyHardFilters, analyzeCandidate, type CandidateAnalysis } from "./filters.js";
import { explainGroup, explainPerson } from "./explain.js";
import { fairMidpoint } from "./midpoint.js";
import { groupScore, scorePerson } from "./scoring.js";
import type {
  Candidate,
  Person,
  RankedRestaurant,
  RankOptions,
  RankResult,
  RejectedRestaurant,
} from "./types.js";

const DEFAULT_S = 82;
const DEFAULT_A = 70;

/**
 * Tiers are relative to the best option this group can actually get, with
 * absolute floors so a bad night out is never dressed up as an S. A group whose
 * budgets and travel caps box out every great restaurant should see B-tier
 * options, not a fake S.
 */
const TIER_TUNING = {
  sWindow: 4,
  aWindow: 9,
  sFloor: 60,
  aFloor: 45,
} as const;

type ScoredEntry = Omit<RankedRestaurant, "tier" | "diversityAdjusted" | "groupReason">;

interface Scored {
  analysis: CandidateAnalysis;
  entry: ScoredEntry;
  /**
   * S-tier means "fits everyone", so it needs a confirmed menu *and* a price no
   * member has to stretch for. A place inside the group's ceiling but over one
   * person's budget can still rank well — it just can't be the top tier.
   */
  eligibleForS: boolean;
  /** Price is within every member's own budget. Drives the tier explanation. */
  fitsBudget: boolean;
}

/**
 * How many real options a group deserves before stretch picks get shown. Four is
 * the smallest number that still feels like a choice for a table of 3-4; below it
 * a shortlist is "the only place that works", which is not a recommendation.
 */
const MIN_SHORTLIST = 4;

/**
 * How much a budget stretch costs the group score.
 *
 * A place one person has to stretch for is a worse group answer than its blended
 * utilities suggest, and folding that into the single reported number means the
 * printed scores and the tiers can never contradict each other. Without it you get
 * an A-tier place showing 70.72 above an S-tier place showing 69.7, which reads as
 * a bug no matter how it is explained.
 *
 * Scales with how many people must stretch and by how many price buckets.
 */
const BUDGET_STRETCH_POINTS = 8;
const BUDGET_BUCKET_POINTS = 4;

function budgetStretchPenalty(people: Person[], price: number): { penalty: number; stretchCount: number } {
  const stretch = people.filter((person) => price > person.budget);
  if (stretch.length === 0) return { penalty: 0, stretchCount: 0 };
  const worstOvershoot = Math.max(...stretch.map((person) => price - person.budget));
  const severity = stretch.length / people.length;
  return {
    penalty: BUDGET_STRETCH_POINTS * severity + BUDGET_BUCKET_POINTS * worstOvershoot,
    stretchCount: stretch.length,
  };
}

export async function rank(
  people: Person[],
  candidates: Candidate[],
  options: RankOptions,
): Promise<RankResult> {
  if (people.length === 0) throw new Error("rank() needs at least one person");
  if (candidates.length === 0) throw new Error("rank() needs at least one candidate");

  const meanWeight = options.meanWeight ?? 0.6;

  const { midpoint, table } = await fairMidpoint(people, options.router);
  const routes = await options.router.table(
    people.map((p) => ({ lat: p.lat, lng: p.lng })),
    candidates.map((c) => ({ lat: c.lat, lng: c.lng })),
  );

  const scored: Scored[] = [];
  const budgetOnly: { scored: Scored; reason: string }[] = [];
  const rejected: RejectedRestaurant[] = [];

  const buildEntry = (
    candidate: Candidate,
    analysis: CandidateAnalysis,
    minutesByPerson: number[],
    filter: ReturnType<typeof applyHardFilters>,
  ): ScoredEntry => {
    const tolerated = filter.toleratedConflict ? [filter.toleratedConflict.cuisine.toLowerCase()] : [];
    const personScores = people.map((person, personIndex) =>
      scorePerson(analysis, person, minutesByPerson[personIndex], tolerated),
    );
    const totals = groupScore(
      personScores.map((s) => s.score),
      meanWeight,
    );
    // Fold the budget stretch into the single reported score, so the printed
    // number and the tier can never contradict each other.
    const { penalty } = budgetStretchPenalty(people, candidate.price);
    const adjustedGroup = Math.max(0, round2(totals.group - penalty));
    return {
      name: candidate.name,
      osmId: candidate.osmId,
      neighborhood: candidate.neighborhood,
      cuisines: candidate.cuisines,
      rating: candidate.rating,
      ratingSource: candidate.ratingSource,
      price: candidate.price,
      priceSource: candidate.priceSource,
      menuUrl: candidate.menuUrl,
      groupScore: adjustedGroup,
      meanScore: totals.mean,
      minScore: totals.min,
      conflictTolerated: filter.toleratedConflict
        ? `${filter.toleratedConflict.person}: ${filter.toleratedConflict.cuisine} (${filter.toleratedConflict.detail})`
        : undefined,
      people: people.map((person, personIndex) => {
        // The badge prints `minutes`; the sentence is built from that same
        // number, so one trip can never be rounded two different ways.
        const reportedMinutes = round1(minutesByPerson[personIndex]);
        return {
          name: person.name,
          minutes: reportedMinutes,
          score: personScores[personIndex].score,
          reason: explainPerson(
            analysis,
            person,
            reportedMinutes,
            personScores[personIndex],
            filter.toleratedConflict?.person === person.name
              ? {
                  cuisine: filter.toleratedConflict.cuisine,
                  detail: filter.toleratedConflict.detail,
                }
              : undefined,
          ),
          dietMatches: personScores[personIndex].signals.dietEvidence,
        };
      }),
    };
  };

  candidates.forEach((candidate, index) => {
    const analysis = analyzeCandidate(candidate);
    const minutesByPerson = people.map((_, personIndex) => routes.durations[personIndex][index]);
    const filter = applyHardFilters(analysis, people, minutesByPerson);
    const scoredItem: Scored = {
      analysis,
      eligibleForS:
        analysis.menuConfirmed && people.every((person) => candidate.price <= person.budget),
      fitsBudget: people.every((person) => candidate.price <= person.budget),
      entry: buildEntry(candidate, analysis, minutesByPerson, filter),
    };

    if (filter.passed) {
      scored.push(scoredItem);
      return;
    }

    // A place that clears travel, diets, and cuisine conflicts but misses only the
    // budget is a real option, just an expensive one. Offer it as a labeled stretch
    // rather than pretending the ceiling does not exist.
    const onlyBudget = filter.blockers.every((blocker) => blocker.kind === "budget");
    if (onlyBudget && filter.blockers.length > 0) {
      budgetOnly.push({ scored: scoredItem, reason: filter.blockers[0].detail });
      return;
    }

    rejected.push({ name: candidate.name, reasons: filter.reasons });
  });

  const bestScore = scored.reduce((max, item) => Math.max(max, item.entry.groupScore), 0);
  const bestEligibleScore = scored.reduce(
    (max, item) => (item.eligibleForS ? Math.max(max, item.entry.groupScore) : max),
    0,
  );

  /** The best tier an item could earn on its own merits, ignoring its neighbours. */
  const bestTierFor = (item: Scored, score: number): "S" | "A" | "B" => {
    if (options.sThreshold !== undefined || options.aThreshold !== undefined) {
      const s = options.sThreshold ?? DEFAULT_S;
      const a = options.aThreshold ?? DEFAULT_A;
      if (item.eligibleForS && score >= s) return "S";
      return score >= a ? "A" : "B";
    }
    if (
      item.eligibleForS &&
      bestEligibleScore > 0 &&
      score >= bestEligibleScore - TIER_TUNING.sWindow &&
      score >= TIER_TUNING.sFloor
    ) {
      return "S";
    }
    if (score >= bestScore - TIER_TUNING.aWindow && score >= TIER_TUNING.aFloor) return "A";
    return "B";
  };

  /**
   * One ordered list, then tier labels applied along it.
   *
   * The budget stretch is already inside `groupScore` (see `budgetStretchPenalty`),
   * so fairness needs no separate sorting band: a place one person must stretch for
   * simply scores lower than one that suits the table. A single pass means the
   * displayed score is the value the pass ordered on, and those values are
   * non-increasing by construction, so the printed numbers can never contradict the
   * order they are printed in.
   *
   * Tiers are then assigned walking that order and only ever moving downward, so no
   * lower tier can contain a place ranked above a higher tier. `eligibleForS` still
   * gates the top tier separately: a confirmed menu is required, and so is fitting
   * everyone's budget.
   */
  const ordered = diversify(scored);

  const tierRank = { S: 0, A: 1, B: 2 } as const;
  type Tier = "S" | "A" | "B";
  let floorTier: Tier = "S";
  const buckets: Record<Tier, RankedRestaurant[]> = { S: [], A: [], B: [] };

  for (const { item, adjusted, displayedScore } of ordered) {
    const own: Tier = bestTierFor(item, displayedScore);
    // Never better than the place ranked above it.
    const assigned: Tier = tierRank[own] > tierRank[floorTier] ? own : floorTier;
    floorTier = assigned;

    buckets[assigned].push({
      ...item.entry,
      groupScore: displayedScore,
      tier: assigned,
      diversityAdjusted: adjusted,
      groupReason: explainGroup(
        item.analysis,
        { mean: item.entry.meanScore, min: item.entry.minScore },
        assigned,
        { fitsBudget: item.fitsBudget },
      ),
    });
  }

  const tiers = (["S", "A", "B"] as const).map((tier) => ({ tier, entries: buckets[tier] }));

  const stretch =
    scored.length >= MIN_SHORTLIST
      ? []
      : budgetOnly
          .sort((a, b) => b.scored.entry.groupScore - a.scored.entry.groupScore)
          .slice(0, MIN_SHORTLIST - scored.length)
          .map(({ scored: item, reason }) => ({
            ...item.entry,
            tier: "B" as const,
            diversityAdjusted: false,
            groupReason: explainGroup(
              item.analysis,
              { mean: item.entry.meanScore, min: item.entry.minScore },
              "B",
            ),
            stretchReason: `${reason}, over budget, so its a stretch, not a pick`,
          }));

  return {
    midpoint,
    tiers,
    stretch,
    rejected,
    meta: {
      router: routes.kind,
      routerNote: table.kind !== routes.kind ? `midpoint used ${table.kind}` : undefined,
      people: people.length,
      candidatesIn: candidates.length,
      candidatesOut: scored.length,
    },
  };
}

/**
 * Greedy diversity pass: take the best remaining place, then penalize later picks
 * that repeat a cuisine or a price bucket already taken, so a tier reads like a set
 * of real options rather than four versions of the same dinner.
 *
 * Returns the value it ordered on (`raw score - penalty`) as `displayedScore`.
 * Both inputs are non-increasing along the output: the raw scores are sorted at the
 * start, and each step's penalty can only grow as cuisines and prices are consumed.
 * So `displayedScore` is non-increasing too, which is what lets the report show a
 * number that agrees with the order it is printed in.
 */
function diversify(
  members: Scored[],
  cuisinePenalty = 6,
  pricePenalty = 2,
): { item: Scored; adjusted: boolean; displayedScore: number }[] {
  const remaining = [...members].sort((a, b) => b.entry.groupScore - a.entry.groupScore);
  const out: { item: Scored; adjusted: boolean; displayedScore: number }[] = [];
  const usedCuisines = new Map<string, number>();
  const usedPrices = new Map<number, number>();

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestValue = Number.NEGATIVE_INFINITY;
    let bestPenalty = 0;
    remaining.forEach((item, index) => {
      const cuisinePenaltyValue = item.analysis.candidate.cuisines.reduce(
        (sum, cuisine) => sum + cuisinePenalty * (usedCuisines.get(cuisine.toLowerCase()) ?? 0),
        0,
      );
      const pricePenaltyValue = pricePenalty * (usedPrices.get(item.entry.price) ?? 0);
      const penalty = cuisinePenaltyValue + pricePenaltyValue;
      const value = item.entry.groupScore - penalty;
      if (value > bestValue + 1e-9) {
        bestValue = value;
        bestIndex = index;
        bestPenalty = penalty;
      }
    });
    const [chosen] = remaining.splice(bestIndex, 1);
    for (const cuisine of chosen.analysis.candidate.cuisines) {
      const key = cuisine.toLowerCase();
      usedCuisines.set(key, (usedCuisines.get(key) ?? 0) + 1);
    }
    usedPrices.set(chosen.entry.price, (usedPrices.get(chosen.entry.price) ?? 0) + 1);
    out.push({
      item: chosen,
      adjusted: bestPenalty > 0,
      displayedScore: Math.round((chosen.entry.groupScore - bestPenalty) * 100) / 100,
    });
  }
  return out;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
