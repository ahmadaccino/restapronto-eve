import { describe, expect, it } from "vitest";
import { rankGroup } from "../lib/rank-step.js";
import type { TasteSubmission } from "../lib/taste-form.js";

const submissions: TasteSubmission[] = [
  {
    name: "Aisha",
    diets: ["halal"],
    cuisines: { "middle eastern": "love" },
    budget: 2,
    vibes: ["cozy"],
  },
  {
    name: "Dev",
    diets: ["vegetarian", "gluten-free"],
    cuisines: { sushi: "nope", mexican: "love" },
    budget: 2,
    vibes: ["quick"],
  },
  {
    name: "Priya",
    diets: ["pescatarian"],
    cuisines: { sushi: "love" },
    budget: 2,
    vibes: ["lively"],
  },
];

describe("rankGroup (workflow step)", () => {
  it("ranks the fixture candidates for a group that filled the form", async () => {
    const plan = await rankGroup(submissions, { offline: true });
    expect(plan.router).toBe("haversine");
    expect(plan.unknownPeople).toEqual([]);
    expect(plan.result.meta.people).toBe(3);
    expect(plan.summary).toContain("midpoint set at");
    expect(plan.result.tiers.flatMap((t) => t.entries).length).toBeGreaterThan(0);
  });

  it("names people it had to place at downtown DC", async () => {
    const plan = await rankGroup(
      [{ name: "Nobody", diets: [], cuisines: {}, budget: 3, vibes: [] }],
      { offline: true },
    );
    expect(plan.unknownPeople).toEqual(["Nobody"]);
    expect(plan.summary).toContain("no saved location");
  });
});
