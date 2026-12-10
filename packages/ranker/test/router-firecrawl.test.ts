import { describe, expect, it, vi } from "vitest";
import { haversineKm, osrmRouter, resolveRouter, withHaversineFallback } from "../src/router.js";
import { applyExtraction, firecrawlExtractor, MenuExtractionSchema } from "../src/firecrawl.js";
import { DC_RESTAURANTS } from "../src/fixtures/dc.js";

const a = { lat: 38.9072, lng: -77.032 };
const b = { lat: 38.8977, lng: -77.0365 };

describe("haversine", () => {
  it("roughly matches a known DC distance", () => {
    const km = haversineKm(a, b);
    expect(km).toBeGreaterThan(1);
    expect(km).toBeLessThan(1.5);
  });
});

describe("OSRM client", () => {
  it("converts seconds to minutes and sends the driver path", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain("/table/v1/driving/-77.032,38.9072;-77.0365,38.8977");
      // OSRM answers one column per point in the path: source first, then destination.
      return new Response(JSON.stringify({ code: "Ok", durations: [[0, 420]] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    const router = osrmRouter({ fetchImpl: fetchImpl as unknown as typeof fetch, delayMs: 0 });
    const result = await router.table([a], [b]);
    expect(result.kind).toBe("osrm");
    expect(result.durations[0][0]).toBeCloseTo(7, 5);
  });

  it("reads destination columns past the source chunk", async () => {
    const sources = [a, b];
    const destinations = [{ lat: 38.9, lng: -77.02 }, { lat: 38.95, lng: -77.15 }];
    const fetchImpl = async (url: string) => {
      expect(url).toContain("sources=0;1");
      // 4 columns: source a, source b, destination 1, destination 2.
      return new Response(
        JSON.stringify({
          code: "Ok",
          durations: [
            [0, 30, 600, 1800],
            [30, 0, 900, 1200],
          ],
        }),
        { status: 200 },
      );
    };
    const router = osrmRouter({ fetchImpl: fetchImpl as unknown as typeof fetch, delayMs: 0 });
    const result = await router.table(sources, destinations);
    expect(result.durations[0][0]).toBeCloseTo(10, 5);
    expect(result.durations[0][1]).toBeCloseTo(30, 5);
    expect(result.durations[1][0]).toBeCloseTo(15, 5);
    expect(result.durations[1][1]).toBeCloseTo(20, 5);
  });

  it("turns a null duration into an unreachable edge", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ code: "Ok", durations: [[null]] }), { status: 200 });
    const router = osrmRouter({ fetchImpl: fetchImpl as unknown as typeof fetch, delayMs: 0 });
    const result = await router.table([a], [b]);
    expect(result.durations[0][0]).toBe(Number.POSITIVE_INFINITY);
  });

  it("throws on an HTTP error instead of guessing", async () => {
    const fetchImpl = async () => new Response("nope", { status: 429 });
    const router = osrmRouter({ fetchImpl: fetchImpl as unknown as typeof fetch, delayMs: 0 });
    await expect(router.table([a], [b])).rejects.toThrow(/429/);
  });

  it("falls back to haversine when the preferred router fails", async () => {
    const failing = {
      kind: "osrm" as const,
      async table() {
        throw new Error("rate limited");
      },
    };
    const wrapped = withHaversineFallback(failing);
    const result = await wrapped.router.table([a], [b]);
    expect(result.kind).toBe("haversine");
    expect(wrapped.notes[0]).toContain("rate limited");
  });

  it("reports which engine was resolved", async () => {
    const failingFetch = async () => {
      throw new Error("offline");
    };
    const resolved = await resolveRouter({
      fetchImpl: failingFetch as unknown as typeof fetch,
    });
    expect(resolved.kind).toBe("haversine");
    expect(resolved.note).toContain("OSRM unreachable");
  });

  it("uses OSRM when the probe answers", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ code: "Ok", durations: [[60]] }), { status: 200 });
    const resolved = await resolveRouter({ fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(resolved.kind).toBe("osrm");
  });
});

describe("Firecrawl extractor", () => {
  it("is disabled without a key and says so", async () => {
    const extractor = firecrawlExtractor({ apiKey: undefined, fetchImpl: (async () => {
      throw new Error("should not be called");
    }) as unknown as typeof fetch });
    if (process.env.FIRECRAWL_API_KEY) return; // env wins over the explicit undefined
    expect(extractor.enabled).toBe(false);
    await expect(extractor.extract("https://example.com/menu")).rejects.toThrow(/FIRECRAWL_API_KEY/);
  });

  it("parses a schema-shaped extraction and splices it into a candidate", async () => {
    const payload = {
      restaurantName: "Testaurant",
      menuItems: [
        { name: "Lamb kebab", price: 18, dietaryTags: ["halal", "gluten-free"], cuisineTags: ["turkish"] },
        { name: "Falafel", price: null, dietaryTags: ["vegan"], cuisineTags: ["turkish"] },
      ],
      notes: null,
    };
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => {
      return new Response(JSON.stringify({ success: true, data: { json: payload } }), { status: 200 });
    });
    const extractor = firecrawlExtractor({
      apiKey: "fc-test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(extractor.enabled).toBe(true);
    const extraction = await extractor.extract("https://example.com/menu");

    const body = JSON.parse(String(fetchImpl.mock.calls[0][1]!.body));
    // Markdown first (used for the section-heading diet pass), then the schema.
    expect(body.formats[0]).toBe("markdown");
    const jsonFormat = body.formats.find((format: { type?: string }) => format.type === "json");
    expect(jsonFormat).toBeDefined();
    expect(jsonFormat.schema.properties.menuItems.items.properties.dietaryTags.items.enum).toContain(
      "gluten-free",
    );

    const candidate = applyExtraction(DC_RESTAURANTS[0], extraction);
    expect(candidate.menuEvidence).toBe("confirmed");
    expect(candidate.menuSource).toBe("firecrawl");
    expect(candidate.menuItems[0].tags).toContain("halal");
  });

  it("downgrades to an unverified menu when extraction comes back empty", async () => {
    const extraction = MenuExtractionSchema.parse({ restaurantName: "X", menuItems: [] });
    const candidate = applyExtraction(DC_RESTAURANTS[0], extraction);
    expect(candidate.menuEvidence).toBe("unknown");
  });
});
