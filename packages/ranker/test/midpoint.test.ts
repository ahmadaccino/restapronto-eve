import { describe, expect, it } from "vitest";
import { midpointCandidates } from "../src/geometry.js";
import { fairMidpoint } from "../src/midpoint.js";
import { centroid } from "../src/geometry.js";
import { haversineKm, haversineRouter } from "../src/router.js";
import type { LatLng, Person } from "../src/types.js";

function person(name: string, lat: number, lng: number, extra: Partial<Person> = {}): Person {
  return {
    name,
    lat,
    lng,
    diets: [],
    cuisineLove: [],
    cuisineNope: [],
    budget: 3,
    vibe: [],
    maxMinutes: 60,
    ...extra,
  };
}

/** Straight-line "router" with a known, inspectable metric. */
const euclidRouter = {
  kind: "haversine" as const,
  async table(sources: LatLng[], destinations: LatLng[]) {
    return {
      kind: "haversine" as const,
      durations: sources.map((s) => destinations.map((d) => haversineKm(s, d) * 5)),
    };
  },
};

describe("fair midpoint", () => {
  it("beats the plain centroid on worst-case travel", async () => {
    const people = [
      person("west", 38.9, -77.1),
      person("east", 38.9, -76.95),
      person("north", 39.0, -77.02),
    ];
    const result = await fairMidpoint(people, euclidRouter);

    const centroidPoint = centroid(people.map((p) => ({ lat: p.lat, lng: p.lng })));
    const centroidWorst = Math.max(
      ...people.map((p) => haversineKm(p, centroidPoint) * 5),
    );

    expect(result.midpoint.maxMinutes).toBeLessThanOrEqual(centroidWorst + 0.06); // maxMinutes is rounded to 0.1
    expect(result.midpoint.maxMinutes).toBeGreaterThan(0);
  });

  it("puts the midpoint between two people, not on one of them", async () => {
    const people = [person("a", 38.9, -77.1), person("b", 38.9, -76.95)];
    const { midpoint } = await fairMidpoint(people, euclidRouter);
    expect(midpoint.lng).toBeGreaterThan(-77.09);
    expect(midpoint.lng).toBeLessThan(-76.96);
    const a = haversineKm(people[0], midpoint);
    const b = haversineKm(people[1], midpoint);
    expect(Math.abs(a - b)).toBeLessThan(1.5);
  });

  it("searches more than the raw member coordinates", () => {
    const points = [person("a", 38.9, -77.1), person("b", 38.9, -76.95)];
    expect(midpointCandidates(points).length).toBeGreaterThan(points.length + 2);
  });

  it("labels a fallback router honestly", async () => {
    const result = await fairMidpoint([person("a", 38.9, -77.05)], haversineRouter());
    expect(result.midpoint.router).toBe("haversine");
  });
});
