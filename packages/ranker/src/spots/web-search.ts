import { cached, cacheKey } from "../live/cache.js";
import { requestSignal, type GeocodeOptions, type Town } from "./geocode.js";
import type { FindSpotsInput } from "./types.js";

const WEEK = 7 * 24 * 60 * 60 * 1000;

export interface WebPage {
  url: string;
  title: string;
  description: string;
}

/** One search per corridor town: search engines understand towns, not radii. */
export function searchQueries(
  input: Pick<FindSpotsInput, "query" | "diets" | "vibe" | "openLate">,
  towns: Town[],
): string[] {
  const query = input.query.toLowerCase();
  const diets = (input.diets ?? []).filter((diet) => !query.includes(diet.toLowerCase()));
  const asks = [...diets, input.query, input.vibe, input.openLate ? "open late" : undefined]
    .filter(Boolean)
    .join(" ");
  const places = [...new Set(towns.map((at) => [at.town, at.state].filter(Boolean).join(", ")))];
  return places.map((place) => `${asks} in ${place} address`);
}

/** Drops template text that sites leave in their page descriptions. */
function tidy(description = ""): string {
  return description.replace(/\bthis is a placeholder\.?/gi, "").trim().slice(0, 1_500);
}

export async function searchWeb(
  query: string,
  apiKey: string,
  options: GeocodeOptions = {},
): Promise<WebPage[]> {
  const load = async (): Promise<WebPage[]> => {
    const response = await (options.fetchImpl ?? fetch)("https://api.firecrawl.dev/v2/search", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query, limit: 10 }),
      signal: requestSignal(15_000, options.signal),
    });
    if (!response.ok) throw new Error(`Firecrawl search failed: HTTP ${response.status}`);
    const body = (await response.json()) as { data?: { web?: Partial<WebPage>[] } };
    return (body.data?.web ?? []).flatMap((page) =>
      page.url
        ? [{ url: page.url, title: page.title ?? "", description: tidy(page.description) }]
        : [],
    );
  };
  if (options.noCache) return load();
  return (await cached("web-search", cacheKey([query.toLowerCase()]), WEEK, load)).value;
}
