import { describe, expect, it } from "vitest";
import { groupScore, scorePerson } from "../src/scoring.js";
import { analyzeCandidate } from "../src/filters.js";
import { rank } from "../src/rank.js";
import type { Candidate, LatLng, Person } from "../src/types.js";

/** Deterministic travel time in minutes driven by a fixed matrix. */
function matrixRouter(minutes: number[][]) {
  return {
    kind: "haversine" as const,
    calls: 0,
    async table(sources: LatLng[], destinations: LatLng[]) {
      this.calls += 1;
      // The midpoint search passes a large lattice; answer with a uniform grid so
      // the first candidate wins and the real matrix is used for ranking.
      if (destinations.length > 20) {
        return {
          kind: "haversine" as const,
          durations: sources.map(() => destinations.map(() => 10)),
        };
      }
      return { kind: "haversine" as const, durations: minutes };
    },
  };
}

const people: Person[] = [
  {
    name: "A",
    lat: 38.9,
    lng: -77.05,
    diets: [],
    cuisineLove: ["thai"],
    cuisineNope: [],
    budget: 2,
    vibe: [],
    maxMinutes: 30,
  },
  {
    name: "B",
    lat: 38.9,
    lng: -77.0,
    diets: [],
    cuisineLove: [],
    cuisineNope: [],
    budget: 2,
    vibe: [],
    maxMinutes: 30,
  },
];

function cand(name: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    name,
    lat: 38.9,
    lng: -77.02,
    cuisines: ["thai"],
    rating: 4.5,
    price: 2,
    menuEvidence: "confirmed",
    menuItems: [{ name: "Pad thai", tags: ["thai", "vegetarian"] }],
    ...overrides,
  };
}

describe("group score", () => {
  it("separates mean from min and blends them", () => {
    const result = groupScore([90, 90, 30], 0.6);
    expect(result.mean).toBe(70);
    expect(result.min).toBe(30);
    expect(result.group).toBeCloseTo(0.6 * 70 + 0.4 * 30, 5);
  });

  it("punishes one miserable member harder as meanWeight drops", () => {
    const balanced = groupScore([70, 70, 70], 0.6).group;
    const lopsided = groupScore([95, 95, 20], 0.6).group;
    const lopsidedLeastMisery = groupScore([95, 95, 20], 0.2).group;
    expect(balanced).toBeGreaterThan(lopsided);
    expect(lopsidedLeastMisery).toBeLessThan(lopsided);
  });

  it("rewards a cuisine someone asked for", () => {
    const analysis = analyzeCandidate(cand("Thai Place"));
    const person = people[0];
    const loved = scorePerson(analysis, person, 10, []);
    const neutral = scorePerson(analysis, people[1], 10, []);
    expect(loved.score).toBeGreaterThan(neutral.score);
  });

  it("docks a person for the cuisine conflict they tolerated", () => {
    const analysis = analyzeCandidate(cand("Thai Place"));
    const tolerant = { ...people[0], cuisineNope: ["thai"] };
    const withConflict = scorePerson(analysis, tolerant, 10, ["thai"]);
    const without = scorePerson(analysis, tolerant, 10, []);
    expect(withConflict.score).toBeLessThan(without.score);
  });
});

describe("rank()", () => {
  it("never marks an unverified menu as S-tier, even when it scores best", async () => {
    const router = matrixRouter([
      [5, 5, 5],
      [5, 5, 5],
    ]);
    const unverified = cand("No Menu", {
      menuEvidence: "unknown",
      menuItems: [],
      rating: 5,
    });
    const result = await rank(people, [unverified], { router });
    const sTier = result.tiers.find((t) => t.tier === "S")!;
    expect(sTier.entries).toHaveLength(0);
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(1);
  });

  it("keeps a place out of S-tier when someone has to stretch their budget for it", async () => {
    const router = matrixRouter([
      [5, 5],
      [5, 5],
    ]);
    // Group ceiling is $$$, so it passes the hard filter, but B capped at $$.
    const mixedBudget: Person[] = [
      { ...people[0], budget: 3 },
      { ...people[1], budget: 2 },
    ];
    const pricey = cand("Pricey", { price: 3, rating: 5 });
    const result = await rank(mixedBudget, [pricey], { router });
    const entries = result.tiers.flatMap((t) => t.entries);
    expect(entries).toHaveLength(1);
    expect(entries[0].tier).not.toBe("S");
  });

  it("is stable: same input, same order", async () => {
    const router = matrixRouter([
      [6, 20],
      [20, 6],
    ]);
    const candidates = [cand("West", { lat: 38.9, lng: -77.05 }), cand("East")];
    const first = await rank(people, candidates, { router });
    const second = await rank(people, candidates, { router });
    expect(JSON.stringify(first.tiers)).toBe(JSON.stringify(second.tiers));
  });

  it("rejects everything when a person's constraints cannot be met", async () => {
    const router = matrixRouter([
      [5, 5],
      [5, 5],
    ]);
    const strict: Person = { ...people[0], diets: ["kosher"], maxMinutes: 5 };
    const result = await rank([strict], [cand("Thai")], { router });
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(0);
    expect(result.rejected[0].reasons.join(" ")).toContain("kosher");
  });

  it("breaks cuisine repetition inside a tier for diversity", async () => {
    const router = matrixRouter([
      [7, 7, 7, 7],
      [7, 7, 7, 7],
    ]);
    // No cuisine love at all, so rating and diversity are the only levers.
    const neutralPeople: Person[] = people.map((p) => ({ ...p, cuisineLove: [] }));
    const candidates = [
      cand("Thai One", { rating: 4.9 }),
      cand("Thai Two", { rating: 4.9 }),
      cand("Thai Three", { rating: 4.9 }),
      cand("Mexican", { cuisines: ["mexican"], rating: 4.9 }),
    ];
    const result = await rank(neutralPeople, candidates, { router });
    const ordered = result.tiers.flatMap((t) => t.entries);
    const names = ordered.map((e) => e.name);
    // Without the diversity pass the three identical Thai spots would sweep the
    // order; the third one collects a 12-point cuisine penalty and drops.
    expect(names.indexOf("Mexican")).toBeLessThan(names.indexOf("Thai Three"));
    expect(ordered.find((e) => e.name === "Thai Three")!.diversityAdjusted).toBe(true);
    // The first pick in a tier is never counted as a diversity demotion.
    expect(ordered[0].diversityAdjusted).toBe(false);
  });

  it("explains each person with travel, evidence and a rating", async () => {
    const router = matrixRouter([
      [9, 9],
      [11, 11],
    ]);
    const result = await rank(people, [cand("Thai")], { router });
    const entry = result.tiers.flatMap((t) => t.entries)[0];
    expect(entry.people).toHaveLength(2);
    expect(entry.people[0].reason).toContain("9 min away");
    expect(entry.people[0].reason).toContain("4.5★");
    expect(entry.people[1].minutes).toBeCloseTo(11, 5);
  });

  it("reports which router answered", async () => {
    const router = matrixRouter([
      [9, 9],
      [9, 9],
    ]);
    const result = await rank(people, [cand("Thai")], { router });
    expect(result.meta.router).toBe("haversine");
  });

  it("shows a budget-only failure as a labeled stretch when the shortlist is thin", async () => {
    const router = matrixRouter([
      [6, 6],
      [6, 6],
    ]);
    const budgetPeople: Person[] = people.map((p) => ({ ...p, budget: 1 as const }));
    const result = await rank(
      budgetPeople,
      [cand("Pricey Thai", { price: 3 }), cand("Also Pricey", { price: 4 })],
      { router },
    );
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(0);
    expect(result.stretch).toHaveLength(2);
    expect(result.stretch[0].stretchReason).toContain("over budget");
    expect(result.rejected).toHaveLength(0);
  });

  it("does not show stretch picks when there is a real shortlist", async () => {
    const router = matrixRouter([
      [6, 6, 6, 6],
      [6, 6, 6, 6],
    ]);
    const budgetPeople: Person[] = people.map((p) => ({ ...p, budget: 1 as const }));
    const result = await rank(
      budgetPeople,
      [
        cand("Cheap One", { price: 1 }),
        cand("Cheap Two", { cuisines: ["mexican"], price: 1 }),
        cand("Cheap Three", { cuisines: ["italian"], price: 1 }),
        cand("Cheap Four", { cuisines: ["thai", "laotian"], price: 1 }),
        cand("Pricey", { price: 4 }),
      ],
      { router },
    );
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(4);
    expect(result.stretch).toHaveLength(0);
  });

  it("tops a short list up to four with labeled stretch picks", async () => {
    const router = matrixRouter([
      [6, 6, 6, 6],
      [6, 6, 6, 6],
    ]);
    const budgetPeople: Person[] = people.map((p) => ({ ...p, budget: 1 as const }));
    const result = await rank(
      budgetPeople,
      [
        cand("Cheap One", { price: 1 }),
        cand("Cheap Two", { cuisines: ["mexican"], price: 1 }),
        cand("Pricey One", { price: 3 }),
        cand("Pricey Two", { cuisines: ["italian"], price: 4 }),
      ],
      { router },
    );
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(2);
    expect(result.stretch).toHaveLength(2);
    expect(result.stretch.every((entry) => entry.stretchReason?.includes("over budget"))).toBe(true);
  });
});
