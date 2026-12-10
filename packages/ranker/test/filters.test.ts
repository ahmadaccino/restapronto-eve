import { describe, expect, it } from "vitest";
import { applyHardFilters, analyzeCandidate } from "../src/filters.js";
import type { Candidate, Person } from "../src/types.js";

const people: Person[] = [
  {
    name: "Aisha",
    lat: 38.91,
    lng: -77.04,
    diets: ["halal"],
    cuisineLove: [],
    cuisineNope: [],
    budget: 2,
    vibe: [],
    maxMinutes: 30,
  },
  {
    name: "Dev",
    lat: 38.9,
    lng: -77.0,
    diets: ["vegetarian", "gluten-free"],
    cuisineLove: [],
    cuisineNope: ["sushi"],
    budget: 2,
    vibe: [],
    maxMinutes: 30,
  },
];

function candidate(overrides: Partial<Candidate>): Candidate {
  return {
    name: "Testaurant",
    lat: 38.9,
    lng: -77.02,
    cuisines: ["mediterranean"],
    rating: 4.4,
    price: 2,
    menuEvidence: "confirmed",
    menuItems: [
      { name: "Chicken plate", tags: ["mediterranean", "halal"] },
      { name: "Falafel", tags: ["mediterranean", "vegetarian", "gluten-free"] },
    ],
    ...overrides,
  };
}

const close = [8, 9];

describe("hard diet filters", () => {
  it("passes a place with verified dishes for every hard diet", () => {
    const outcome = applyHardFilters(analyzeCandidate(candidate({})), people, close);
    expect(outcome.passed).toBe(true);
    expect(outcome.reasons).toEqual([]);
  });

  it("rejects when a diet has no verified dish", () => {
    const outcome = applyHardFilters(
      analyzeCandidate(
        candidate({
          menuItems: [{ name: "Falafel", tags: ["mediterranean", "vegetarian"] }],
        }),
      ),
      people,
      close,
    );
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("no verified halal dish");
  });

  it("rejects an unverified menu even if the fixture claims diet tags", () => {
    const outcome = applyHardFilters(
      analyzeCandidate(candidate({ menuEvidence: "unknown" })),
      people,
      close,
    );
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("unverified");
  });

  it("rejects a dish labeled with a different diet, so tags are not fuzzy-matched", () => {
    const outcome = applyHardFilters(
      analyzeCandidate(
        candidate({
          menuItems: [
            { name: "Veggie bowl", tags: ["vegetarian"] },
            { name: "Halal-ish chicken", tags: ["gluten-free"] },
          ],
        }),
      ),
      people,
      close,
    );
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("halal");
  });
});

describe("conflict handling", () => {
  it("rejects a cuisine someone nopes when the menu is mostly that cuisine", () => {
    const sushi = candidate({
      cuisines: ["japanese", "sushi"],
      menuItems: [
        { name: "Nigiri", tags: ["sushi"] },
        { name: "Roll", tags: ["sushi"] },
        { name: "Chicken karaage", tags: ["japanese", "halal"] },
        { name: "Edamame", tags: ["japanese", "vegetarian", "gluten-free"] },
        { name: "Chirashi", tags: ["sushi"] },
      ],
    });
    const outcome = applyHardFilters(analyzeCandidate(sushi), people, close);
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("nopes sushi");
  });

  it("tolerates the nope when most of the menu is other cuisines", () => {
    const mixed = candidate({
      cuisines: ["japanese", "sushi"],
      menuItems: [
        { name: "Karaage", tags: ["japanese", "halal"] },
        { name: "Tempura", tags: ["japanese", "vegetarian", "gluten-free"] },
        { name: "Edamame", tags: ["japanese", "vegetarian", "gluten-free"] },
        { name: "Salmon nigiri", tags: ["sushi", "halal"] },
      ],
    });
    const outcome = applyHardFilters(analyzeCandidate(mixed), people, close);
    expect(outcome.passed).toBe(true);
    expect(outcome.toleratedConflict?.person).toBe("Dev");
    expect(outcome.toleratedConflict?.detail).toContain("25%");
  });
});

describe("travel and budget ceilings", () => {
  it("rejects a place past one person's max minutes", () => {
    const outcome = applyHardFilters(analyzeCandidate(candidate({})), people, [8, 45]);
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("Dev would travel 45 min");
  });

  it("rejects an unreachable place", () => {
    const outcome = applyHardFilters(analyzeCandidate(candidate({})), people, [
      Number.POSITIVE_INFINITY,
      9,
    ]);
    expect(outcome.reasons.join(" ")).toContain("no road route");
  });

  it("rejects a place far above the group's budget ceiling", () => {
    const outcome = applyHardFilters(analyzeCandidate(candidate({ price: 4 })), people, close);
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("over the group's ceiling");
  });

  it("rejects one price bucket above the ceiling instead of calling it close enough", () => {
    // Both people capped at $$; a $$$ dinner is a different plan, not a stretch.
    const outcome = applyHardFilters(analyzeCandidate(candidate({ price: 3 })), people, close);
    expect(outcome.passed).toBe(false);
    expect(outcome.reasons.join(" ")).toContain("$$$ price is over the group's ceiling ($$)");
  });

  it("keeps a place at the ceiling", () => {
    const outcome = applyHardFilters(analyzeCandidate(candidate({ price: 2 })), people, close);
    expect(outcome.passed).toBe(true);
  });
});
