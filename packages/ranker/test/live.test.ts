import { beforeEach, describe, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { cacheDir, cacheKey, clearCache, readCache, writeCache, TTL } from "../src/live/cache.js";
import {
  parseOverpass,
  placeToCandidate,
  ratingFromTags,
  type OverpassPlace,
} from "../src/live/overpass.js";
import { orsRouter } from "../src/live/ors.js";
import { priceBucketFromMedian, mergeExtraction, sanitizeDietTags } from "../src/live/menus.js";
import { applySectionTags } from "../src/firecrawl.js";
import { parseOsmApi, tilesFor } from "../src/live/osm-api.js";
import { centroidOf, radiusForPeople } from "../src/live/index.js";

beforeEach(() => {
  // A fresh directory per test; the cache creates it on first write.
  process.env.RP_CACHE_DIR = `${Bun.env.TMPDIR ?? "/tmp"}/rp-cache-${crypto.randomUUID()}`;
});

const overpassBody = {
  elements: [
    {
      type: "node",
      id: 1,
      lat: 38.91,
      lon: -77.04,
      tags: {
        amenity: "restaurant",
        name: "Maydan",
        cuisine: "middle_eastern;lebanese",
        website: "https://maydandc.com",
        "diet:vegetarian": "yes",
        "diet:halal": "yes",
        phone: "+1 202 555 0100",
        opening_hours: "Mo-Su 17:00-23:00",
        "addr:street": "1346 Florida Ave NW",
        wikidata: "Q1",
      },
    },
    {
      type: "way",
      id: 2,
      center: { lat: 38.88, lon: -77.0 },
      tags: { amenity: "fast_food", name: "Corner Slice", cuisine: "pizza" },
    },
    // No name: not a place a person can choose.
    { type: "node", id: 3, lat: 38.9, lon: -77.0, tags: { amenity: "restaurant" } },
    // Permanently closed.
    {
      type: "node",
      id: 4,
      lat: 38.9,
      lon: -77.0,
      tags: { amenity: "restaurant", name: "Gone", disused: "yes" },
    },
  ],
};

describe("Overpass discovery", () => {
  it("keeps named, open places and reads listing attributes", () => {
    const places = parseOverpass(overpassBody);
    expect(places.map((place) => place.name)).toEqual(["Maydan", "Corner Slice"]);
    const maydan = places[0];
    expect(maydan.cuisines).toEqual(["middle_eastern", "lebanese"]);
    expect(maydan.dietTags).toEqual({ vegetarian: "yes", halal: "yes" });
    expect(maydan.menuUrl).toBeUndefined();
    expect(maydan.website).toBe("https://maydandc.com");
  });

  it("turns explicit listing diet tags into menu evidence, unsupported diets into nothing", () => {
    const places = parseOverpass(overpassBody);
    const candidate = placeToCandidate(places[0]);
    expect(candidate.menuEvidence).toBe("confirmed");
    expect(candidate.menuSource).toBe("osm-tags");
    expect(candidate.menuItems.map((item) => item.tags[0]).sort()).toEqual(["halal", "vegetarian"]);
    // No listing tags at all: nothing about diets is verified.
    const plain = placeToCandidate(places[1]);
    expect(plain.menuEvidence).toBe("unknown");
    expect(plain.menuItems).toEqual([]);
    expect(plain.price).toBe(1); // fast food
  });

  it("labels the rating as a heuristic and keeps it in a believable range", () => {
    const places = parseOverpass(overpassBody);
    const rich = ratingFromTags(places[0]);
    const bare = ratingFromTags(places[1]);
    expect(rich).toBeGreaterThan(bare);
    expect(rich).toBeLessThanOrEqual(4.5);
    expect(bare).toBeGreaterThanOrEqual(3.3);
    expect(placeToCandidate(places[0]).ratingSource).toBe("osm-heuristic");
  });

  it("converts way centers and node coordinates the same way", () => {
    const places = parseOverpass(overpassBody);
    expect(places[1].lat).toBeCloseTo(38.88, 5);
    expect(places[1].lng).toBeCloseTo(-77.0, 5);
    expect(places[0].lat).toBeCloseTo(38.91, 5);
  });
});

describe("cache", () => {
  it("reads back a value until it expires", async () => {
    const key = cacheKey(["x", 1]);
    await writeCache("t", key, { hello: "world" }, 50);
    expect(await readCache<{ hello: string }>("t", key)).toEqual({ hello: "world" });
    await writeCache("t", key, { hello: "stale" }, -1);
    expect(await readCache("t", key)).toBeUndefined();
  });

  it("writes under the temp dir on Vercel, where the deployment root is read-only", async () => {
    const saved = {
      VERCEL: process.env.VERCEL,
      RP_CACHE_DIR: process.env.RP_CACHE_DIR,
    };
    try {
      delete process.env.RP_CACHE_DIR;
      process.env.VERCEL = "1";
      expect(cacheDir()).toBe(`${tmpdir()}/rp-cache`);

      const key = cacheKey(["vercel", 1]);
      await writeCache("vercel-probe", key, { ok: true }, 50);
      expect(await readCache("vercel-probe", key)).toEqual({ ok: true });
    } finally {
      await clearCache("vercel-probe");
      if (saved.VERCEL === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = saved.VERCEL;
      if (saved.RP_CACHE_DIR === undefined) delete process.env.RP_CACHE_DIR;
      else process.env.RP_CACHE_DIR = saved.RP_CACHE_DIR;
    }
  });

  it("never throws when the cache directory cannot be written", async () => {
    const saved = process.env.RP_CACHE_DIR;
    process.env.RP_CACHE_DIR = "/dev/null/rp-cache";
    try {
      const key = cacheKey(["read-only", 1]);
      await expect(writeCache("probe", key, { nope: true }, 50)).resolves.toBeUndefined();
      expect(await readCache("probe", key)).toBeUndefined();
    } finally {
      if (saved === undefined) delete process.env.RP_CACHE_DIR;
      else process.env.RP_CACHE_DIR = saved;
    }
  });

  it("keys on the inputs, not on call order", () => {
    expect(cacheKey(["a", "b"])).toBe(cacheKey(["a", "b"]));
    expect(cacheKey(["a", "b"])).not.toBe(cacheKey(["b", "a"]));
  });

  it("has a menu TTL measured in days, because credits are the scarce resource", () => {
    expect(TTL.firecrawl).toBeGreaterThan(7 * 24 * 60 * 60 * 1000);
  });
});

describe("ORS matrix client", () => {
  const a = { lat: 38.9072, lng: -77.032 };
  const b = { lat: 38.8977, lng: -77.0365 };

  it("sends [lng,lat] pairs, the raw key, and converts seconds to minutes", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.locations).toEqual([
        [-77.032, 38.9072],
        [-77.0365, 38.8977],
      ]);
      expect(body.sources).toEqual([0]);
      expect(body.destinations).toEqual([1]);
      expect((init?.headers as Record<string, string>).authorization).toBe("test-key");
      return new Response(JSON.stringify({ durations: [[420]] }), { status: 200 });
    });
    const router = orsRouter({ apiKey: "test-key", fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await router.table([a], [b]);
    expect(result.kind).toBe("ors");
    expect(result.durations[0][0]).toBeCloseTo(7, 5);
  });

  it("turns null durations into unreachable edges", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ durations: [[null]] }), { status: 200 });
    const router = orsRouter({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await router.table([a], [b]);
    expect(result.durations[0][0]).toBe(Number.POSITIVE_INFINITY);
  });

  it("throws rather than guessing when the key is missing or the call fails", async () => {
    const router = orsRouter({
      apiKey: undefined,
      fetchImpl: (async () => new Response("{}")) as unknown as typeof fetch,
    });
    await expect(router.table([a], [b])).rejects.toThrow(/ORS_API_KEY/);

    const failing = orsRouter({
      apiKey: "k",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429 })) as unknown as typeof fetch,
    });
    await expect(failing.table([a], [b])).rejects.toThrow(/429.*quota/);
  });

  it("splits a matrix that exceeds the per-request route limit", async () => {
    const calls: number[] = [];
    const fetchImpl = async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body.destinations.length);
      return new Response(
        JSON.stringify({
          durations: body.sources.map(() => body.destinations.map(() => 60)),
        }),
        { status: 200 },
      );
    };
    const router = orsRouter({
      apiKey: "k",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      maxRoutes: 4,
    });
    const sources = [a, b];
    const destinations = Array.from({ length: 5 }, (_, index) => ({
      lat: 38.9 + index / 100,
      lng: -77.03,
    }));
    const result = await router.table(sources, destinations);
    expect(result.durations[0]).toHaveLength(5);
    expect(calls.every((count) => count <= 2)).toBe(true);
  });
});

describe("diet implications", () => {
  it("lets a verified vegan dish cover vegetarian and pescatarian, never the reverse", async () => {
    const { analyzeCandidate } = await import("../src/filters.js");
    const analysis = analyzeCandidate({
      name: "Veg Place",
      lat: 0,
      lng: 0,
      cuisines: ["thai"],
      rating: 4,
      price: 2,
      menuItems: [{ name: "Tofu curry", tags: ["vegan"], price: 16 }],
      menuEvidence: "confirmed",
    });
    expect(analysis.dietEvidence.vegan).toEqual(["Tofu curry"]);
    expect(analysis.dietEvidence.vegetarian).toEqual(["Tofu curry"]);
    expect(analysis.dietEvidence.pescatarian).toEqual(["Tofu curry"]);
    expect(analysis.dietEvidence.halal).toBeUndefined();

    const vegetarianOnly = analyzeCandidate({
      name: "Veg Only",
      lat: 0,
      lng: 0,
      cuisines: ["thai"],
      rating: 4,
      price: 2,
      menuItems: [{ name: "Pad thai", tags: ["vegetarian"], price: 16 }],
      menuEvidence: "confirmed",
    });
    expect(vegetarianOnly.dietEvidence.pescatarian).toEqual(["Pad thai"]);
    // Vegetarian is not vegan: that would be a false guarantee.
    expect(vegetarianOnly.dietEvidence.vegan).toBeUndefined();
  });
});

describe("menu enrichment helpers", () => {
  it("buckets a median dish price into the form's budget chips", () => {
    expect(priceBucketFromMedian(11)).toBe(1);
    expect(priceBucketFromMedian(22)).toBe(2);
    expect(priceBucketFromMedian(41)).toBe(3);
    expect(priceBucketFromMedian(90)).toBe(4);
    expect(priceBucketFromMedian(undefined)).toBeUndefined();
  });

  it("uses the median, not the mean, so one splurge dish does not move the bucket", () => {
    const extraction = {
      restaurantName: "Testaurant",
      menuItems: [
        { name: "A", price: 14, dietaryTags: [] as [], cuisineTags: ["thai"] },
        { name: "B", price: 16, dietaryTags: [] as [], cuisineTags: ["thai"] },
        { name: "C", price: 300, dietaryTags: [] as [], cuisineTags: ["thai"] },
      ],
    };
    const merged = mergeExtraction(
      {
        name: "Testaurant",
        lat: 0,
        lng: 0,
        cuisines: ["thai"],
        rating: 4,
        price: 2,
        menuItems: [],
        menuEvidence: "unknown",
      },
      extraction,
    );
    expect(merged.price).toBe(2); // median 16 -> $$
    expect(merged.priceSource).toBe("menu");
    expect(merged.menuEvidence).toBe("confirmed");
  });

  it("tags items listed under a dietary section heading, and only those items", () => {
    const extraction = {
      restaurantName: "Testaurant",
      menuItems: [
        { name: "Hummus", price: 9, dietaryTags: [] as [], cuisineTags: ["middle eastern"] },
        { name: "Lamb kebab", price: 21, dietaryTags: [] as [], cuisineTags: ["middle eastern"] },
        { name: "Baklava", price: 7, dietaryTags: [] as [], cuisineTags: ["middle eastern"] },
      ],
    };
    const markdown = [
      "## Mezze",
      "Hummus 9",
      "## Vegetarian",
      "Falafel plate 14",
      "Hummus 9",
      "## Desserts",
      "Baklava 7",
    ].join("\n");
    const tagged = applySectionTags(extraction, markdown);
    const byName = Object.fromEntries(
      tagged.menuItems.map((item: { name: string; dietaryTags: string[] }) => [item.name, item.dietaryTags]),
    );
    expect(byName.Hummus).toEqual(["vegetarian"]);
    // Outside the section, even though the item exists elsewhere on the page.
    expect(byName.Baklava).toEqual([]);
    expect(byName["Lamb kebab"]).toEqual([]);
  });

  it("does not treat prose that mentions a diet as a section heading", () => {
    const extraction = {
      restaurantName: "X",
      menuItems: [{ name: "Lamb", price: 20, dietaryTags: [] as [], cuisineTags: [] }],
    };
    const markdown = "Our kitchen can accommodate vegetarian guests on request.\nLamb 20";
    expect(applySectionTags(extraction, markdown).menuItems[0].dietaryTags).toEqual([]);
  });
});

describe("live discovery geometry", () => {
  it("centres the search on the group", () => {
    const center = centroidOf([
      { lat: 38.9, lng: -77.0 },
      { lat: 39.1, lng: -77.2 },
    ]);
    expect(center.lat).toBeCloseTo(39.0, 6);
    expect(center.lng).toBeCloseTo(-77.1, 6);
  });

  it("sizes the radius from the tightest travel cap, clamped", () => {
    expect(radiusForPeople([{ maxMinutes: 60 }, { maxMinutes: 10 }])).toBe(3_500);
    expect(radiusForPeople([{ maxMinutes: 5 }])).toBe(2_000);
    expect(radiusForPeople([{ maxMinutes: 120 }])).toBe(8_000);
  });
});

describe("diet contradiction guard", () => {
  it("drops a gluten-free tag on a dish whose name is plainly wheat", () => {
    const items = sanitizeDietTags([
      { name: "Bulgur Salad", tags: ["gluten-free", "vegetarian"] },
      { name: "Cheese Pizza", tags: ["vegan"] },
    ]);
    expect(items[0].tags).toEqual(["vegetarian"]);
    // Dairy in the name contradicts vegan; nothing in "pizza" contradicts GF here.
    expect(items[1].tags).toEqual([]);
  });

  it("keeps an explicit gluten-free or vegan label", () => {
    const items = sanitizeDietTags([
      { name: "Gluten-Free Pasta", tags: ["gluten-free"] },
      { name: "Vegan Cheese Plate", tags: ["vegan"] },
    ]);
    expect(items[0].tags).toEqual(["gluten-free"]);
    expect(items[1].tags).toEqual(["vegan"]);
  });

  it("never adds a tag", () => {
    expect(sanitizeDietTags([{ name: "Falafel", tags: [] }])[0].tags).toEqual([]);
  });
});

describe("OSM API fallback", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<osm version="0.6">
  <node id="1" lat="38.9100" lon="-77.0400">
    <tag k="amenity" v="restaurant"/>
    <tag k="name" v="Maydan"/>
    <tag k="cuisine" v="middle_eastern"/>
    <tag k="diet:vegetarian" v="yes"/>
    <tag k="website" v="https://maydandc.com"/>
  </node>
  <node id="2" lat="38.9101" lon="-77.0401"/>
  <node id="3" lat="38.9102" lon="-77.0402"/>
  <way id="10">
    <nd ref="2"/><nd ref="3"/>
    <tag k="amenity" v="restaurant"/>
    <tag k="name" v="Corner Slice"/>
    <tag k="cuisine" v="pizza"/>
  </way>
  <node id="4" lat="38.92" lon="-77.05">
    <tag k="amenity" v="cafe"/>
    <tag k="name" v="Not Dinner"/>
  </node>
  <node id="5" lat="38.93" lon="-77.06">
    <tag k="amenity" v="restaurant"/>
  </node>
</osm>`;

  it("parses nodes and ways into places, ignoring other amenities and unnamed nodes", () => {
    const places = parseOsmApi(xml);
    expect(places.map((place) => place.name)).toEqual(["Maydan", "Corner Slice"]);
    const maydan = places[0];
    expect(maydan.dietTags).toEqual({ vegetarian: "yes" });
    expect(maydan.cuisines).toEqual(["middle_eastern"]);
    expect(maydan.osmId).toBe("node/1");
    const way = places[1];
    expect(way.osmId).toBe("way/10");
    expect(way.lat).toBeCloseTo(38.91015, 5);
  });

  it("tiles the circle, closest first, and respects the tile cap", () => {
    const tiles = tilesFor(38.9026, -77.026, 4_000, 6);
    expect(tiles.length).toBeLessThanOrEqual(6);
    expect(tiles.length).toBeGreaterThan(1);
    const first = tiles[0];
    const centre = { lat: (first.minLat + first.maxLat) / 2, lng: (first.minLng + first.maxLng) / 2 };
    // The first tile covers the midpoint itself.
    expect(Math.abs(centre.lat - 38.9026)).toBeLessThan(0.01);
    expect(Math.abs(centre.lng - -77.026)).toBeLessThan(0.01);
    // Every tile is small enough to stay under the API's node cap in a dense city.
    expect(first.maxLat - first.minLat).toBeCloseTo(0.008, 6);
  });
});

describe("candidate shape from a listing", () => {
  it("keeps a stable identity for dedupe", () => {
    const place: OverpassPlace = {
      osmId: "node/42",
      name: "Maydan",
      lat: 38.91,
      lng: -77.04,
      cuisines: ["lebanese"],
      amenity: "restaurant",
      dietTags: {},
      hasWikipedia: false,
    };
    expect(placeToCandidate(place).osmId).toBe("node/42");
  });
});
