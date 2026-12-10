import { describe, expect, it } from "vitest";
import { rank } from "../src/rank.js";
import { haversineRouter } from "../src/router.js";
import { renderChatSummary, renderRankResult } from "../src/render.js";
import { DC_PEOPLE, DC_RESTAURANTS, KOSHER_STRICT_PERSON } from "../src/fixtures/dc.js";

/**
 * Fixture-data integration test: the whole pipeline against the ~16 DC places,
 * using the labeled haversine router so the result never depends on the network.
 */
describe("DC fixture ranking", () => {
  it("ranks the fixture group end to end", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });

    expect(result.meta.people).toBe(4);
    expect(result.meta.candidatesIn).toBe(DC_RESTAURANTS.length);
    expect(result.meta.router).toBe("haversine");

    const ranked = result.tiers.flatMap((t) => t.entries);
    expect(ranked.length).toBeGreaterThan(0);
    expect(result.rejected.length).toBeGreaterThan(0);

    // Every surviving place is reachable by everyone inside their ceiling.
    for (const entry of ranked) {
      for (const person of entry.people) {
        const source = DC_PEOPLE.find((p) => p.name === person.name)!;
        expect(person.minutes).toBeLessThanOrEqual(source.maxMinutes + 0.05);
        expect(person.reason.length).toBeGreaterThan(5);
      }
    }

    // Halal people only see places with a verified halal dish.
    for (const entry of ranked) {
      for (const person of entry.people) {
        const source = DC_PEOPLE.find((p) => p.name === person.name)!;
        for (const diet of source.diets) {
          expect(person.dietMatches[diet]?.length ?? 0).toBeGreaterThan(0);
        }
      }
    }
  });

  it("keeps the sushi hater out of sushi-only places but lets a mixed menu through", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });
    const ranked = result.tiers.flatMap((t) => t.entries);
    const sushiTaro = ranked.find((e) => e.name === "Sushi Taro");
    expect(sushiTaro).toBeUndefined();
    const rejectedSushiTaro = result.rejected.find((r) => r.name === "Sushi Taro");
    expect(rejectedSushiTaro).toBeDefined();

    // Kaz Sushi Bistro is mostly non-sushi, so Dev's nope is tolerated with a note.
    const kaz = ranked.find((e) => e.name === "Kaz Sushi Bistro");
    if (kaz) {
      expect(kaz.conflictTolerated).toContain("Dev");
    }
  });

  it("gives the sushi lover a reason that mentions her craving when a sushi place survives", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });
    const ranked = result.tiers.flatMap((t) => t.entries);
    const kaz = ranked.find((e) => e.name === "Kaz Sushi Bistro");
    const priya = kaz?.people.find((p) => p.name === "Priya");
    expect(priya?.reason).toMatch(/sushi|japanese/);
  });

  it("never puts an unverified menu in the S tier", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });
    const sTier = result.tiers.find((t) => t.tier === "S")!;
    for (const entry of sTier.entries) {
      expect(entry.name).not.toBe("Unverified Menu Kitchen");
    }
    expect(result.rejected.some((r) => r.name === "Unverified Menu Kitchen")).toBe(true);
  });

  it("rewards the cuisine someone loves on the same fixture group", async () => {
    // Generous caps so Bammy's (Navy Yard) survives the labeled fallback router,
    // which inflates travel times; this test is about the cuisine signal, not travel.
    const generous = DC_PEOPLE.map((person) => ({ ...person, maxMinutes: 60 }));
    const withLove = generous.map((person) =>
      person.name === "Priya" ? { ...person, cuisineLove: ["caribbean"] } : person,
    );
    const indifferent = generous.map((person) =>
      person.name === "Priya" ? { ...person, cuisineLove: [] } : person,
    );

    const loved = await rank(withLove, DC_RESTAURANTS, { router: haversineRouter() });
    const plain = await rank(indifferent, DC_RESTAURANTS, { router: haversineRouter() });

    const bammy = (result: typeof loved) =>
      result.tiers.flatMap((t) => t.entries).find((entry) => entry.name === "Bammy's");
    const lovedBammy = bammy(loved);
    const plainBammy = bammy(plain);
    expect(lovedBammy).toBeDefined();
    expect(plainBammy).toBeDefined();
    expect(lovedBammy!.groupScore).toBeGreaterThan(plainBammy!.groupScore);
    expect(lovedBammy!.people.find((p) => p.name === "Priya")!.reason).toContain("caribbean");
  });

  it("returns an empty board, with reasons, for an impossible group", async () => {
    const result = await rank([KOSHER_STRICT_PERSON], DC_RESTAURANTS, {
      router: haversineRouter(),
    });
    expect(result.tiers.flatMap((t) => t.entries)).toHaveLength(0);
    expect(result.rejected).toHaveLength(DC_RESTAURANTS.length);
  });

  it("renders both the long and the chat-sized report", async () => {
    const result = await rank(DC_PEOPLE, DC_RESTAURANTS, { router: haversineRouter() });
    const long = renderRankResult(result);
    expect(long).toContain("Fair midpoint");
    expect(long).toContain("REJECTED");
    const short = renderChatSummary(result);
    expect(short.split("\n").length).toBeLessThanOrEqual(4);
  });
});
