import { describe, expect, it } from "vitest";
import { rank } from "../src/rank.js";
import { haversineRouter } from "../src/router.js";
import { DC_PEOPLE, DC_RESTAURANTS } from "../src/fixtures/dc.js";
import type { Person } from "../src/types.js";

/**
 * The numbers the README cites for the cuisine signal. Kept as a test so the
 * claim cannot drift: generous travel caps (the labeled fallback inflates travel)
 * so Bammy's stays legal, and only Priya's `cuisineLove` changes.
 */
async function bammyScore(priyaLoves: string[]) {
  const people: Person[] = DC_PEOPLE.map((person) => ({
    ...person,
    maxMinutes: 60,
    ...(person.name === "Priya" ? { cuisineLove: priyaLoves } : {}),
  }));
  const result = await rank(people, DC_RESTAURANTS, { router: haversineRouter() });
  const bammy = result.tiers.flatMap((t) => t.entries).find((entry) => entry.name === "Bammy's");
  expect(bammy).toBeDefined();
  return {
    priya: bammy!.people.find((person) => person.name === "Priya")!.score,
    group: bammy!.groupScore,
  };
}

describe("cuisine love is a real signal", () => {
  it("raises the score of the person who loves the cuisine", async () => {
    const loved = await bammyScore(["caribbean"]);
    const indifferent = await bammyScore([]);
    expect(loved.priya).toBeGreaterThan(indifferent.priya);
    expect(loved.group).toBeGreaterThan(indifferent.group);
  });
});
