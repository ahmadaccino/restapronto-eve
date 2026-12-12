import { describe, expect, it } from "vitest";

import { roundMinutes, shownMinutes, statedMinutes } from "../src/minutes.js";
import { renderChatSummary, formatMinutes } from "../src/render.js";
import { rank } from "../src/rank.js";
import type { Candidate, LatLng, Person } from "../src/types.js";

/**
 * The badge and the reason sentence print the same trip. These tests pin that
 * the two can never disagree, including on boards stored before they shared a
 * rounding rule (where `minutes: 14.5` sits beside a frozen "14 min away").
 */

function matrixRouter(minutes: number[][]) {
  return {
    kind: "haversine" as const,
    async table(sources: LatLng[], destinations: LatLng[]) {
      // Midpoint search passes a large lattice; answer with a flat grid.
      if (destinations.length > 20) {
        return {
          kind: "haversine" as const,
          durations: sources.map(() => destinations.map(() => 5)),
        };
      }
      return { kind: "haversine" as const, durations: minutes };
    },
  };
}

const person: Person = {
  name: "Dev",
  lat: 38.9,
  lng: -77.05,
  diets: [],
  cuisineLove: [],
  cuisineNope: [],
  budget: 2,
  vibe: [],
  maxMinutes: 35,
};

const cand = (name: string): Candidate => ({
  name,
  lat: 38.93,
  lng: -77.04,
  cuisines: ["mezze"],
  price: 2,
  rating: 4.1,
  ratingSource: "listing",
  menuItems: [],
  osmId: `node/${name.length}`,
});

/** The `N` in a rendered `N min away …` reason. */
function reasonMinutes(reason: string): number {
  const match = /^(\d+) min away/.exec(reason);
  if (!match) throw new Error(`reason does not start with a minute count: ${reason}`);
  return Number(match[1]);
}

describe("minute rounding", () => {
  it("rounds .5 up, exactly like the number on the badge", () => {
    expect(roundMinutes(14.5)).toBe(15);
    expect(roundMinutes(7.5)).toBe(8);
    expect(roundMinutes(14.4)).toBe(14);
    expect(roundMinutes(14.6)).toBe(15);
  });

  it("reads the number out of a stored reason", () => {
    expect(statedMinutes("14 min away (your limit 35); 4.1★")).toBe(14);
    expect(statedMinutes("no road route from you")).toBeUndefined();
    expect(statedMinutes(undefined)).toBeUndefined();
  });

  it("lets a legacy stored sentence win over a drifted decimal", () => {
    // grp_FF9EDQ2BA8PC shipped exactly this pair: minutes rounded to 14.5,
    // reason frozen at "14 min away". The badge must say 14, not 15.
    expect(shownMinutes(14.5, "14 min away (your limit 35); 4.1★")).toBe(14);
    // Without a sentence there is nothing to contradict, so round normally.
    expect(shownMinutes(14.5)).toBe(15);
  });

  it("agrees with the formatted minute string", () => {
    for (const minutes of [1.5, 6.5, 7.5, 13.5, 14.45, 14.5, 14.55, 59.5]) {
      expect(formatMinutes(minutes)).toBe(`${roundMinutes(minutes)} min`);
    }
    // Under a minute the copy is deliberately vaguer than a rounded zero.
    expect(formatMinutes(0.4)).toBe("<1 min");
  });

  it("builds the reason from the same number the badge prints", async () => {
    // 14.5 is the boundary that produced "15 min" over "14 min away".
    const router = matrixRouter([[14.5], [14.5]]);
    const result = await rank([person], [cand("Mama Ayesha's")], { router });
    const entry = result.tiers.flatMap((bucket) => bucket.entries)[0];
    const [dev] = entry.people;

    expect(dev.minutes).toBe(14.5);
    expect(reasonMinutes(dev.reason)).toBe(shownMinutes(dev.minutes, dev.reason));
    expect(shownMinutes(dev.minutes, dev.reason)).toBe(15);
    expect(dev.reason).toContain("15 min away");
  });

  it("keeps the badge and the sentence together across the whole minute range", async () => {
    const minutes = Array.from({ length: 61 }, (_, index) => index + 0.5);
    const router = matrixRouter([minutes, minutes]);
    const candidates = minutes.map((_, index) => cand(`Place ${index}`));
    const result = await rank([person], candidates, { router });

    const entries = [...result.tiers.flatMap((bucket) => bucket.entries), ...result.stretch];
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      for (const dev of entry.people) {
        expect(reasonMinutes(dev.reason)).toBe(shownMinutes(dev.minutes, dev.reason));
      }
    }
  });

  it("keeps the chat summary's worst-trip minute in the same rule", async () => {
    const router = matrixRouter([[14.5], [14.5]]);
    const result = await rank([person], [cand("Mama Ayesha's")], { router });
    expect(renderChatSummary(result)).toContain(`worst trip ${formatMinutes(result.midpoint.maxMinutes)}.`);
  });
});
