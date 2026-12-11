import { applyExtraction, firecrawlExtractor, type MenuExtraction } from "../firecrawl.js";
import type { MenuItem } from "../types.js";
import type { Candidate } from "../types.js";
import { cacheKey, readCache, TTL, writeCache } from "./cache.js";

/**
 * Menu enrichment.
 *
 * Restaurant discovery gives no prices and no dietary detail, so the top handful
 * of candidates get one Firecrawl scrape each. The extraction prompt only allows
 * diet tags the page actually states, so the hard filters stay honest; what
 * changes is that a vegetarian can now be matched to a real dish name.
 *
 * Firecrawl credits are the scarce resource in this project, so:
 *   - only the first `limit` candidates (ranked by listing quality) are scraped,
 *   - each URL is cached for two weeks,
 *   - failures are recorded and the candidate keeps its listing-only evidence.
 */

export interface EnrichOptions {
  apiKey?: string;
  /** How many candidates to enrich. Keep this small; 1 credit per scrape. */
  limit?: number;
  concurrency?: number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  noCache?: boolean;
}

export interface EnrichReport {
  candidates: Candidate[];
  requested: number;
  enriched: number;
  skipped: number;
  errors: { name: string; url?: string; error: string }[];
  creditsUsed: number;
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Dollars per person to a 1..4 bucket, matching the form's budget chips. */
export function priceBucketFromMedian(value: number | undefined): 1 | 2 | 3 | 4 | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  if (value < 15) return 1;
  if (value < 30) return 2;
  if (value < 60) return 3;
  return 4;
}

function cuisinesFromExtraction(extraction: MenuExtraction): string[] {
  const counts = new Map<string, number>();
  for (const item of extraction.menuItems) {
    for (const tag of item.cuisineTags) {
      const key = tag.trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([tag]) => tag);
}

/**
 * Contradiction guard for diet tags.
 *
 * An extractor can tag "Bulgur Salad" gluten-free because the page had a
 * gluten-free section nearby. Bulgur is wheat, and telling a celiac that is worse
 * than saying nothing, so a diet tag is dropped when the dish name plainly
 * contradicts it — unless the name itself says "gluten-free" or "GF".
 *
 * This only removes tags. It never adds one, so the "never guess a diet" rule
 * still holds.
 */
const CONTRADICTS: Record<string, RegExp> = {
  "gluten-free": /(bulgur|couscous|pita|bread|baguette|pasta|noodle|flour|wheat|barley|rye|seitan|matzo|cracker|bun|toast)/i,
  vegan: /(cheese|feta|parmesan|yogurt|butter|cream|milk|egg|mayo|chicken|beef|pork|lamb|bacon|ham|sausage|turkey|duck|fish|salmon|tuna|shrimp)/i,
  vegetarian: /(chicken|beef|pork|lamb|bacon|ham|sausage|turkey|duck|fish|salmon|tuna|shrimp|anchovy)/i,
};

export function sanitizeDietTags(items: MenuItem[]): MenuItem[] {
  return items.map((item) => {
    const name = item.name.toLowerCase();
    const explicitlyLabelled = /gluten[-\s]?free|\(gf\)|\bgf\b|vegan|\(v\)|vegetarian/i.test(name);
    if (explicitlyLabelled) return item;
    const tags = item.tags.filter((tag) => {
      const pattern = CONTRADICTS[tag.toLowerCase()];
      return !(pattern && pattern.test(name));
    });
    return tags.length === item.tags.length ? item : { ...item, tags };
  });
}

/** Merges an extraction into a discovered candidate, keeping provenance. */
export function mergeExtraction(candidate: Candidate, extraction: MenuExtraction): Candidate {
  const enriched = applyExtraction(candidate, extraction);
  enriched.menuItems = sanitizeDietTags(enriched.menuItems);
  const prices = extraction.menuItems
    .map((item) => item.price)
    .filter((price): price is number => typeof price === "number" && price > 0);
  const bucket = priceBucketFromMedian(median(prices));
  const extractedCuisines = cuisinesFromExtraction(extraction);
  return {
    ...enriched,
    cuisines:
      extractedCuisines.length > 0
        ? [...new Set([...candidate.cuisines, ...extractedCuisines])]
        : candidate.cuisines,
    ...(bucket ? { price: bucket, priceSource: "menu" as const } : {}),
    menuUrl: candidate.menuUrl,
  };
}

export async function enrichMenus(
  candidates: Candidate[],
  options: EnrichOptions = {},
): Promise<EnrichReport> {
  const limit = options.limit ?? 12;
  const concurrency = Math.max(1, options.concurrency ?? 3);
  const extractor = firecrawlExtractor({
    apiKey: options.apiKey,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });

  // Listing quality first: a place with a menu link and a website is more likely
  // to yield a real extraction than one with neither.
  const ranked = candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((a, b) => {
      const score = (c: Candidate) => (c.menuUrl ? 2 : 0) + (c.menuSource === "osm-tags" ? 1 : 0) + c.rating;
      return score(b.candidate) - score(a.candidate);
    });

  const targets = ranked.filter(({ candidate }) => Boolean(candidate.menuUrl)).slice(0, limit);
  const errors: EnrichReport["errors"] = [];
  const updates = new Map<number, Candidate>();
  let creditsUsed = 0;
  let enriched = 0;

  if (!extractor.enabled) {
    return {
      candidates,
      requested: targets.length,
      enriched: 0,
      skipped: candidates.length,
      errors: [{ name: "*", error: "FIRECRAWL_API_KEY is not set; keeping listing-only evidence" }],
      creditsUsed: 0,
    };
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < targets.length) {
      const target = targets[cursor];
      cursor += 1;
      const { candidate, index } = target;
      const url = candidate.menuUrl as string;
      const key = cacheKey(["firecrawl-menu", url]);
      try {
        let value = options.noCache ? undefined : await readCache<MenuExtraction>("firecrawl", key);
        if (value === undefined) {
          value = await extractor.extract(url);
          creditsUsed += 1;
          await writeCache("firecrawl", key, value, TTL.firecrawl);
        }
        updates.set(index, mergeExtraction(candidate, value));
        enriched += 1;
      } catch (error) {
        errors.push({ name: candidate.name, url, error: (error as Error).message });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));

  return {
    candidates: candidates.map((candidate, index) => updates.get(index) ?? candidate),
    requested: targets.length,
    enriched,
    skipped: candidates.length - targets.length,
    errors,
    creditsUsed,
  };
}
