import { describe, expect, it } from "vitest";
import { rank } from "../src/rank.js";
import { haversineRouter } from "../src/router.js";
import { DC_PEOPLE, DC_RESTAURANTS } from "../src/fixtures/dc.js";
import type { Candidate, LatLng, Person, RankResult } from "../src/types.js";

/**
 * Tier ordering invariants.
 *
 * The shortlist is read top to bottom, so the printed numbers must never
 * contradict the tier labels. These were real bugs: an A-tier place once showed a
 * higher group score than the S-tier place above it, which reads as broken no
 * matter how the "why" is worded.
 */

const TIER_ORDER = { S: 0, A: 1, B: 2 } as const;

function ordered(result: RankResult) {
  return result.tiers.flatMap((bucket) =>
    bucket.entries.map((entry) => ({ tier: bucket.tier, name: entry.name, score: entry.groupScore })),
  );
}

/** No entry may be in a better tier than an entry below it with a higher score. */
function assertTiersAreMonotonic(result: RankResult, label: string) {
  const rows = ordered(result);
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const upper = rows[i];
      const lower = rows[j];
      // `j` is displayed below `i`, so it may not outrank it.
      expect(
        TIER_ORDER[upper.tier],
        `${label}: ${upper.name} (${upper.tier}, ${upper.score}) is shown above ${lower.name} (${lower.tier}, ${lower.score})`,
      ).toBeLessThanOrEqual(TIER_ORDER[lower.tier]);

      // Within the same tier, order must be non-increasing by score.
      if (upper.tier === lower.tier) {
        expect(
          upper.score,
          `${label}: ${upper.name} (${upper.score}) is above ${lower.name} (${lower.score}) in ${upper.tier}`,
        ).toBeGreaterThanOrEqual(lower.score - 1e-6);
      }
    }
  }
}

/** Walking the whole list, scores never increase as tiers get worse. */
function assertNoLowerTierOutranksAHigherOne(result: RankResult, label: string) {
  const rows = ordered(result);
  for (const better of rows) {
    for (const worse of rows) {
      if (TIER_ORDER[better.tier] >= TIER_ORDER[worse.tier]) continue;
      expect(
        better.score,
        `${label}: ${worse.tier}-tier ${worse.name} scores ${worse.score}, above ${better.tier}-tier ${better.name} at ${better.score}`,
      ).toBeGreaterThanOrEqual(worse.score - 1e-6);
    }
  }
}

function person(name: string, overrides: Partial<Person> = {}): Person {
  return {
    name,
    lat: 38.9072,
    lng: -77.0369,
    diets: [],
    cuisineLove: [],
    cuisineNope: [],
    budget: 3,
    vibe: [],
    maxMinutes: 60,
    ...overrides,
  };
}

function candidate(name: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    name,
    lat: 38.9072,
    lng: -77.0369,
    cuisines: ["italian"],
    rating: 4,
    price: 2,
    menuEvidence: "confirmed",
    menuItems: [
      { name: "Pasta", tags: ["italian", "vegetarian"] },
      { name: "Steak", tags: ["italian"] },
    ],
    ...overrides,
  };
}

/** Equal travel for everyone, so tiers are driven by score and budget only. */
function flatRouter() {
  return {
    kind: "haversine" as const,
    async table(sources: LatLng[], destinations: LatLng[]) {
      return {
        kind: "haversine" as const,
        durations: sources.map(() => destinations.map(() => 8)),
      };
    },
  };
}

describe("tier ordering", () => {
  it("keeps the DC fixture shortlist monotonic", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });
    assertTiersAreMonotonic(result, "DC fixture");
    assertNoLowerTierOutranksAHigherOne(result, "DC fixture");
  });

  it("keeps a tight-budget group monotonic", async () => {
    const group = DC_PEOPLE.map((member) => ({ ...member, budget: 2 as const }));
    const result = await rank(group, DC_RESTAURANTS, { router: haversineRouter() });
    assertTiersAreMonotonic(result, "tight budget");
    assertNoLowerTierOutranksAHigherOne(result, "tight budget");
  });

  it("keeps a mixed-budget group monotonic when pricey places score higher", async () => {
    // A $$$$ place with a great rating out-scores a cheaper option: exactly the
    // shape that produced the original bug.
    const group = [person("A", { budget: 1 }), person("B", { budget: 4 })];
    const candidates = [
      candidate("Cheap", { price: 1, rating: 4.0, cuisines: ["thai"] }),
      candidate("Pricey", { price: 4, rating: 5.0, cuisines: ["japanese"] }),
      candidate("Middle", { price: 3, rating: 4.5, cuisines: ["mexican"] }),
    ];
    const result = await rank(group, candidates, { router: flatRouter() });
    assertTiersAreMonotonic(result, "mixed budget");
    assertNoLowerTierOutranksAHigherOne(result, "mixed budget");
  });

  it("keeps a large board monotonic", async () => {
    const cuisines = ["thai", "mexican", "italian", "japanese", "indian", "greek", "korean"];
    const candidates = Array.from({ length: 18 }, (_, index) =>
      candidate(`Place ${index}`, {
        cuisines: [cuisines[index % cuisines.length]],
        rating: 3.4 + (index % 12) / 10,
        price: ((index % 4) + 1) as 1 | 2 | 3 | 4,
        menuItems: [{ name: `Dish ${index}`, tags: [cuisines[index % cuisines.length], "vegetarian"] }],
      }),
    );
    const group = [
      person("A", { budget: 3, cuisineLove: ["thai"] }),
      person("B", { budget: 2, cuisineNope: ["korean"] }),
      person("C", { budget: 4, cuisineLove: ["mexican"], diets: ["vegetarian"] }),
    ];
    const result = await rank(group, candidates, { router: flatRouter() });
    expect(ordered(result).length).toBeGreaterThan(6);
    assertTiersAreMonotonic(result, "large board");
    assertNoLowerTierOutranksAHigherOne(result, "large board");
  });

  it("keeps stretch picks from outranking the real shortlist", async () => {
    const group = [person("A", { budget: 1 })];
    const candidates = [
      candidate("Cheap One", { price: 1, cuisines: ["thai"] }),
      candidate("Cheap Two", { price: 1, cuisines: ["mexican"] }),
      candidate("Fancy", { price: 4, rating: 5.0, cuisines: ["japanese"] }),
    ];
    const result = await rank(group, candidates, { router: flatRouter() });
    expect(result.stretch.length).toBeGreaterThan(0);
    const worstReal = Math.min(...ordered(result).map((row) => row.score));
    for (const stretch of result.stretch) {
      expect(
        stretch.groupScore,
        `stretch ${stretch.name} (${stretch.groupScore}) outranks a real pick (${worstReal})`,
      ).toBeLessThanOrEqual(worstReal + 1e-6);
    }
  });

  it("never marks an over-budget place as S", async () => {
    const group = [person("A", { budget: 1 }), person("B", { budget: 4 })];
    const candidates = [candidate("Pricey", { price: 3, rating: 5.0 })];
    const result = await rank(group, candidates, { router: flatRouter() });
    for (const entry of result.tiers.find((bucket) => bucket.tier === "S")!.entries) {
      expect(entry.name).not.toBe("Pricey");
    }
  });
});
