import { describe, expect, it, vi } from "vitest";
import {
  brandKey,
  closesLate,
  corridorRadiusKm,
  corridorSamples,
  geocodePlace,
  haversineKm,
  httpUrl,
  isGenericName,
  leanMidpoint,
  matchTerms,
  mergeCandidates,
  parseNominatimSpots,
  parseSpotElements,
  rankSpots,
  requestedDiets,
  searchQueries,
  spotQuery,
  withinCorridor,
  type SpotCandidate,
} from "../src/index.js";

const FRANKFORT = { label: "You", query: "Frankfort, IL", lat: 41.4979, lng: -87.8496 };
const ELMHURST = { label: "Buddy", query: "Elmhurst, IL", lat: 41.8995, lng: -87.9403 };
const MIDPOINT = { lat: 41.6987, lng: -87.895 };

function spot(name: string, extra: Partial<SpotCandidate> = {}): SpotCandidate {
  return { name, lat: 41.65, lng: -87.85, address: "1 Main St", category: "Cafe", source: "web", ...extra };
}

describe("corridor", () => {
  it("keeps the towns between two people and drops the ones past them", () => {
    const radius = corridorRadiusKm([FRANKFORT, ELMHURST]);
    expect(withinCorridor({ lat: 41.6303, lng: -87.8539 }, MIDPOINT, radius)).toBe(true); // Orland Park
    expect(withinCorridor({ lat: 41.8781, lng: -87.6298 }, MIDPOINT, radius)).toBe(false); // the Loop
  });

  it("still searches an area when there is one person, or two in one place", () => {
    expect(corridorRadiusKm([FRANKFORT])).toBeGreaterThan(5);
    expect(corridorRadiusKm([FRANKFORT, FRANKFORT])).toBeGreaterThanOrEqual(5);
  });

  it("samples the midpoint first, then toward each person", () => {
    const samples = corridorSamples(MIDPOINT, [FRANKFORT, ELMHURST]);
    expect(samples[0]).toEqual(MIDPOINT);
    expect(samples).toHaveLength(3);
    expect(samples[1].lat).toBeLessThan(MIDPOINT.lat);
    expect(samples[2].lat).toBeGreaterThan(MIDPOINT.lat);
  });

  it("leans toward one person only when asked", () => {
    expect(leanMidpoint(MIDPOINT, undefined)).toEqual(MIDPOINT);
    const leaned = leanMidpoint(MIDPOINT, ELMHURST);
    expect(haversineKm(leaned, ELMHURST)).toBeLessThan(haversineKm(MIDPOINT, ELMHURST));
  });
});

describe("matching", () => {
  it("drops the generic half of a specialty craving", () => {
    expect(matchTerms({ query: "Yemeni coffee", searchTerms: ["Qahwah"] })).toEqual(["qahwah", "yemeni"]);
    expect(matchTerms({ query: "coffee" })).toEqual(["coffee"]);
  });

  it("never lets a craving break out of the Overpass query", () => {
    const terms = matchTerms({ query: 'ramen"];out;(node["x' });
    expect(terms.join("")).toMatch(/^[a-z0-9 ]+$/);
    expect(spotQuery(MIDPOINT, 10, terms)).toContain('"name"~"ramen');
  });

  it("names towns in web searches, once each", () => {
    const towns = [{ town: "Orland Park", state: "Illinois" }, { town: "Orland Park", state: "Illinois" }];
    expect(searchQueries({ query: "tacos", diets: ["halal"], openLate: true }, towns)).toEqual([
      "halal tacos open late in Orland Park, Illinois address",
    ]);
  });

  it("reads late closing times", () => {
    expect(closesLate("Mo-Su 07:00-23:00")).toBe(true);
    expect(closesLate("Mo-Su 07:00-01:00")).toBe(true);
    expect(closesLate("Mo-Su 07:00-18:00")).toBe(false);
    expect(closesLate(undefined)).toBeUndefined();
  });

  it("only lets web links through", () => {
    expect(httpUrl("example.com")).toBe("https://example.com/");
    expect(httpUrl("javascript:alert(1)")).toBeUndefined();
  });

  it("parses OSM elements, and skips Nominatim hits that are not food", () => {
    const [place] = parseSpotElements({
      elements: [
        { lat: 1, lon: 2, tags: { name: "Haraz", amenity: "cafe", cuisine: "coffee_shop", "diet:halal": "yes" } },
        { tags: { name: "No position" } },
      ],
    });
    expect(place).toMatchObject({ name: "Haraz", category: "Coffee Shop", diets: ["halal"] });
    const hit = { lat: "1", lon: "2", display_name: "", name: "Yemen Street" };
    expect(parseNominatimSpots([{ ...hit, type: "residential" }, { ...hit, type: "cafe" }])).toHaveLength(1);
  });
});

describe("mergeCandidates", () => {
  it("folds one place from two sources and keeps both sets of facts", () => {
    const merged = mergeCandidates([
      spot("Qamaria Yemeni Coffee Co.", { rating: 4.4, category: "Yemeni Coffee House" }),
      spot("Qamaria Yemeni coffee", { source: "osm", address: "Main Street, Springfield, Illinois", lat: 41.6501, website: "https://q.test/" }),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      source: "osm",
      lat: 41.6501,
      rating: 4.4,
      website: "https://q.test/",
      category: "Yemeni Coffee House",
      address: "1 Main St",
    });
  });

  it("folds two names at one door, and spots headings posing as names", () => {
    const door = { address: "406 E Roosevelt Rd, Lombard, IL" };
    expect(mergeCandidates([spot("Qahwah House", door), spot("Lombard Yemeni Cafe", door)])).toHaveLength(1);
    expect(isGenericName("Yemeni Coffee - Arabic Coffee", "Yemeni coffee")).toBe(true);
    expect(isGenericName("Matari Coffee", "Yemeni coffee")).toBe(false);
  });

  it("keeps two branches of one brand apart", () => {
    expect(mergeCandidates([spot("Haraz"), spot("Haraz Coffee House", { lat: 41.75 })])).toHaveLength(2);
    expect(brandKey("Coffee House")).toBe("coffee house");
  });
});

describe("rankSpots", () => {
  const origins = [FRANKFORT, ELMHURST];

  it("puts the fairest drive first and rounds like the rest of the product", () => {
    const spots = rankSpots({
      origins,
      candidates: [spot("Lopsided"), spot("Even", { lat: 41.7 })],
      durations: [
        [10, 24.4],
        [45, 26.5],
      ],
      request: { query: "coffee" },
    });
    expect(spots.map((entry) => entry.name)).toEqual(["Even", "Lopsided"]);
    expect(spots[0].travel).toEqual([
      { label: "You", minutes: 24 },
      { label: "Buddy", minutes: 27 },
    ]);
    expect(spots[0].maxMinutes).toBe(27);
    expect(spots[0].fairnessNote).toContain("3 min apart");
    expect(spots[1].whyItFits).toContain("quickest trip for you");
  });

  it("follows a lean toward one person", () => {
    const run = (leanToward?: string) =>
      rankSpots({
        origins,
        candidates: [spot("Middle"), spot("Near Buddy", { lat: 41.8 })],
        durations: [
          [25, 38],
          [25, 10],
        ],
        request: { query: "coffee", leanToward },
      })[0].name;
    expect(run()).toBe("Middle");
    expect(run("buddy")).toBe("Near Buddy");
  });

  it("says when a diet or late hours are unconfirmed, and never calls that S tier", () => {
    const [confirmed, unknown] = rankSpots({
      origins: [FRANKFORT],
      candidates: [spot("Unknown"), spot("Confirmed", { lat: 41.7, diets: ["halal"], openLate: true })],
      durations: [[10, 10]],
      request: { query: "tacos", diets: ["Halal"], openLate: true },
    });
    expect(confirmed).toMatchObject({ name: "Confirmed", tier: "S" });
    expect(confirmed.caution).toBeUndefined();
    expect(unknown.caution).toContain("Halal or late hours");
    expect(unknown.tier).not.toBe("S");
  });

  it("treats a diet written into the craving as a hard rule", () => {
    const diets = requestedDiets({ query: "Halal tacos" });
    expect(diets).toEqual(["halal"]);
    expect(requestedDiets({ query: "gluten free pizza", diets: ["Vegan"] })).toEqual(["vegan", "gluten-free"]);
    const [first, second] = rankSpots({
      origins: [FRANKFORT],
      candidates: [spot("Next door"), spot("Halal but far", { lat: 41.9, diets: ["halal"] })],
      durations: [[1, 45]],
      request: { query: "Halal tacos", diets },
    });
    expect(first.name).toBe("Halal but far");
    expect(second).toMatchObject({ tier: "B", caution: expect.stringContaining("halal") });
  });

  it("never puts a better tier below a worse one", () => {
    const spots = rankSpots({
      origins: [FRANKFORT],
      candidates: [spot("Unsure"), spot("Late", { lat: 41.7, openLate: true })],
      durations: [[2, 15]],
      request: { query: "coffee", openLate: true },
    });
    expect(spots.map((entry) => [entry.name, entry.tier])).toEqual([
      ["Unsure", "A"],
      ["Late", "A"],
    ]);
  });

  it("caps one brand and drops places no road reaches", () => {
    const branches = [0, 1, 2].map((n) => spot("Haraz", { lat: 41.6 + n / 10 }));
    const spots = rankSpots({
      origins: [FRANKFORT],
      candidates: [...branches, spot("Island")],
      durations: [[5, 6, 7, Number.POSITIVE_INFINITY]],
      request: { query: "coffee" },
    });
    expect(spots).toHaveLength(2);
  });
});

describe("geocodePlace", () => {
  const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it("identifies itself to Nominatim", async () => {
    const fetchImpl = vi.fn(async () => reply([{ lat: "41.5", lon: "-87.8", display_name: "Frankfort" }]));
    const place = await geocodePlace("Frankfort, IL", { fetchImpl: fetchImpl as never, noCache: true });
    expect(place).toMatchObject({ lat: 41.5, lng: -87.8 });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers["user-agent"]).toContain("restapronto");
  });

  it("says which place it could not find", async () => {
    const fetchImpl = async (url: string) => reply(url.includes("photon") ? { features: [] } : []);
    await expect(geocodePlace("Nowhereville", { fetchImpl: fetchImpl as never, noCache: true })).rejects.toThrow(
      'Could not find "Nowhereville"',
    );
  });
});
