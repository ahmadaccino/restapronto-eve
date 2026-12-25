import { generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { withBackupModel } from "../lib/chat-model.js";
import { rateLimiter } from "../lib/rate-limit.js";
import { groundSpots, type ExtractedSpot } from "../lib/spot-extraction.js";

const PAGE = {
  url: "https://harazcoffeehouse.com/pages/illinois-locations",
  title: "Illinois Locations – Haraz Coffee House",
  description: "Orland Park 13137 LaGrange Rd, Orland Park, IL 60462. Pistachio latte.",
};

function extracted(extra: Partial<ExtractedSpot> = {}): ExtractedSpot {
  return {
    page: 1,
    name: "Haraz Coffee House",
    street: "13137 LaGrange Rd",
    city: "Orland Park",
    state: "IL",
    category: "Yemeni Coffee House",
    vibeNote: "Serves a pistachio latte.",
    highlights: ["Pistachio latte", "Rooftop"],
    rating: null,
    price: null,
    openLate: null,
    diets: [],
    isOfficialSite: true,
    ...extra,
  };
}

describe("groundSpots", () => {
  it("keeps a place its page names", () => {
    expect(groundSpots([extracted()], [PAGE])).toMatchObject([
      { name: "Haraz Coffee House", address: "13137 LaGrange Rd, Orland Park, IL", highlights: ["Pistachio latte"] },
    ]);
  });

  it("drops invented names, addresses and page numbers", () => {
    const invented = [
      extracted({ name: "Mokha Palace" }),
      extracted({ street: "999 LaGrange Rd" }),
      extracted({ street: "" }),
      extracted({ page: 7 }),
    ];
    expect(groundSpots(invented, [PAGE])).toEqual([]);
  });

  it("drops an address that a social snippet only stitched to the name", () => {
    const post = {
      url: "https://www.instagram.com/reel/abc/",
      title: "OPEN NOW, Haraz Coffee House ...",
      description: "... Haraz Coffee House is here. ... 13137 LaGrange Rd, Orland Park",
    };
    expect(groundSpots([extracted()], [post])).toEqual([]);
    const plain = { ...post, description: "Haraz Coffee House, 13137 LaGrange Rd, Orland Park" };
    expect(groundSpots([extracted()], [plain])).toHaveLength(1);
  });

  it("does not trust a directory page about the brand for its neighbours' addresses", () => {
    const directory = {
      url: "https://haraz-coffee-house.wheree.example/",
      title: "Haraz Coffee House - Reviews",
      description: "Haraz Coffee House is a coffee shop … 13137 LaGrange Rd, Orland Park",
    };
    expect(groundSpots([extracted()], [directory])).toEqual([]);
  });

  it("takes a diet from the text about the place, not from the page title", () => {
    const claim = [extracted({ diets: ["halal"] })];
    const echo = { ...PAGE, title: "Best halal coffee: Haraz Coffee House" };
    const stated = { ...PAGE, description: `${PAGE.description} Halal kitchen.` };
    expect(groundSpots(claim, [echo])[0].diets).toEqual([]);
    expect(groundSpots(claim, [stated])[0].diets).toEqual(["halal"]);
  });

  it("drops ratings, prices and diets the page does not print", () => {
    const [spot] = groundSpots([extracted({ rating: 4.9, price: "$$", diets: ["halal"] })], [PAGE]);
    expect(spot.rating).toBeUndefined();
    expect(spot.price).toBeUndefined();
    expect(spot.diets).toEqual([]);
  });
});

describe("withBackupModel", () => {
  it("answers with the backup when the primary refuses", async () => {
    const primary = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("quota");
      },
    });
    const backup = new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: "from backup" }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }),
    });
    const { text } = await generateText({ model: withBackupModel(primary, backup), prompt: "hi" });
    expect(text).toBe("from backup");
  });
});

describe("rateLimiter", () => {
  it("limits per key and lets the window slide", () => {
    const allow = rateLimiter({ limit: 2, windowMs: 1_000 });
    expect([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2)]).toEqual([true, true, false, true]);
    expect(allow("a", 1_500)).toBe(true);
  });
});
