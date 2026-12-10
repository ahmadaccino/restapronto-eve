import { z } from "zod";
import type { Candidate, MenuItem } from "./types.js";

/**
 * Optional Firecrawl-backed menu extractor.
 *
 * Skipped entirely when `FIRECRAWL_API_KEY` is unset. It is not part of the
 * ranking path in this proof of concept: the CLI can opt in with
 * `--enrich-menus`, which replaces each candidate's fixture menu with whatever
 * Firecrawl extracts from the page (and downgrades `menuEvidence` when the
 * extraction is empty, so the hard filters stay honest).
 */

export const MenuExtractionSchema = z.object({
  restaurantName: z.string(),
  menuItems: z.array(
    z.object({
      name: z.string(),
      price: z.number().nullable().optional(),
      /** Diet tags the page actually states. Never inferred. */
      dietaryTags: z.array(
        z.enum(["halal", "vegetarian", "vegan", "pescatarian", "kosher", "gluten-free"]),
      ),
      cuisineTags: z.array(z.string()),
    }),
  ),
  /** The page said "these are the vegetarian options", etc. */
  notes: z.string().nullable().optional(),
});

export type MenuExtraction = z.infer<typeof MenuExtractionSchema>;

export interface FirecrawlExtractorOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface FirecrawlExtractor {
  enabled: boolean;
  extract(url: string): Promise<MenuExtraction>;
}

export function firecrawlExtractor(options: FirecrawlExtractorOptions = {}): FirecrawlExtractor {
  const apiKey = options.apiKey ?? process.env.FIRECRAWL_API_KEY;
  const baseUrl = (options.baseUrl ?? "https://api.firecrawl.dev").replace(/\/+$/, "");
  // Firecrawl moved the scrape API to v2; v1 now answers HTTP 400 to the JSON format.
  const apiVersion = "v2";
  const doFetch = options.fetchImpl ?? fetch;

  if (!apiKey) {
    return {
      enabled: false,
      async extract() {
        throw new Error(
          "Firecrawl extractor disabled: set FIRECRAWL_API_KEY to enable it (skipped by default).",
        );
      },
    };
  }

  return {
    enabled: true,
    async extract(url) {
      const prompt = [
        "Extract every menu item from this restaurant menu page.",
        "For each item, include a price when one is printed.",
        "Add a dietary tag ONLY when the page itself says the item is halal, vegetarian,",
        "vegan, pescatarian, kosher, or gluten-free. Do not guess from the dish name.",
        "If the page groups items under a heading such as 'Vegetarian', 'Vegan',",
        "'Gluten-Free', 'Halal', or 'Kosher', tag every item listed under that heading.",
        "Add cuisine tags that describe the dish (e.g. 'turkish', 'sushi').",
      ].join(" ");

      const response = await doFetch(`${baseUrl}/${apiVersion}/scrape`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          url,
          formats: [
            // Markdown is not used for text extraction; it is what makes the
            // section-heading fallback below possible when the JSON pass leaves
            // dietary tags empty.
            "markdown",
            {
              type: "json",
              schema: {
                type: "object",
                properties: {
                  restaurantName: { type: "string" },
                  menuItems: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        name: { type: "string" },
                        price: { type: ["number", "null"] },
                        dietaryTags: {
                          type: "array",
                          items: {
                            type: "string",
                            enum: [
                              "halal",
                              "vegetarian",
                              "vegan",
                              "pescatarian",
                              "kosher",
                              "gluten-free",
                            ],
                          },
                        },
                        cuisineTags: { type: "array", items: { type: "string" } },
                      },
                      required: ["name", "dietaryTags", "cuisineTags"],
                    },
                  },
                  notes: { type: ["string", "null"] },
                },
                required: ["restaurantName", "menuItems"],
              },
              prompt,
            },
          ],
          timeout: options.timeoutMs ?? 30_000,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 35_000),
      });

      if (!response.ok) {
        throw new Error(`Firecrawl scrape failed: HTTP ${response.status} ${response.statusText}`);
      }
      const body = (await response.json()) as {
        success?: boolean;
        data?: { json?: unknown; markdown?: string };
      };
      if (!body.success || !body.data?.json) {
        throw new Error("Firecrawl scrape returned no structured JSON");
      }
      const parsed = MenuExtractionSchema.parse(body.data.json);
      return applySectionTags(parsed, body.data.markdown);
    },
  };
}

/**
 * Section-heading diet pass.
 *
 * Menus usually state dietary facts with layout, not per dish: a "Vegetarian"
 * column or a "Gluten-Free Options" heading. The JSON pass cannot see that
 * structure reliably, so the page markdown is scanned line by line: while inside
 * a diet-labelled section, any menu item whose name appears on a line inherits
 * that tag. Nothing is inferred from a dish name, and items outside such a
 * section are untouched.
 */
const SECTION_DIETS: { pattern: RegExp; diet: MenuExtraction["menuItems"][number]["dietaryTags"][number] }[] = [
  { pattern: /gluten[-\s]?free/i, diet: "gluten-free" },
  { pattern: /vegetarian/i, diet: "vegetarian" },
  { pattern: /vegan/i, diet: "vegan" },
  { pattern: /pescatarian/i, diet: "pescatarian" },
  { pattern: /halal/i, diet: "halal" },
  { pattern: /kosher/i, diet: "kosher" },
];

/** `null` means "not a heading"; an empty array means "a heading for something else". */
function headingDiets(line: string): string[] | null {
  // Only headings/short labels can open a section; a long sentence that happens
  // to contain "vegetarian" is prose, not a menu section.
  const trimmed = line.replace(/^[#>*\-\s]+/, "").replace(/[*_`:]/g, "").trim();
  if (trimmed.length === 0 || trimmed.length > 80) return null;
  const isHeading =
    /^#{1,6}\s/.test(line.trim()) ||
    /[:]$/.test(trimmed) ||
    (trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed));
  if (!isHeading) return null;
  return SECTION_DIETS.filter((entry) => entry.pattern.test(trimmed)).map((entry) => entry.diet);
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function applySectionTags(extraction: MenuExtraction, markdown?: string): MenuExtraction {
  if (!markdown || extraction.menuItems.length === 0) return extraction;

  const names = extraction.menuItems.map((item) => ({ raw: item.name, normalized: normalize(item.name) }));
  const active = new Set<string>();
  const found = new Map<string, Set<string>>();

  for (const line of markdown.split("\n")) {
    const diets = headingDiets(line);
    if (diets !== null) {
      // Any heading closes the previous section, even one with no diet label
      // ("Desserts" ends a "Vegetarian" section).
      active.clear();
      diets.forEach((diet) => active.add(diet));
      continue;
    }
    if (active.size === 0) continue;
    // A blank line ends an explicit section only if the next non-blank line is a
    // new heading; menus use blank lines inside a section, so keep it open and let
    // the heading change close it.
    const normalizedLine = normalize(line);
    if (!normalizedLine) continue;
    for (const name of names) {
      if (name.normalized.length < 3) continue;
      if (normalizedLine.includes(name.normalized)) {
        const bucket = found.get(name.raw) ?? new Set<string>();
        active.forEach((diet) => bucket.add(diet));
        found.set(name.raw, bucket);
      }
    }
  }

  if (found.size === 0) return extraction;
  return {
    ...extraction,
    menuItems: extraction.menuItems.map((item) => {
      const extra = found.get(item.name);
      if (!extra) return item;
      return {
        ...item,
        dietaryTags: [
          ...new Set<MenuExtraction["menuItems"][number]["dietaryTags"][number]>([
            ...item.dietaryTags,
            ...(extra as Iterable<MenuExtraction["menuItems"][number]["dietaryTags"][number]>),
          ]),
        ],
      };
    }),
  };
}

/** Splices an extraction into a candidate, keeping provenance visible. */
export function applyExtraction(candidate: Candidate, extraction: MenuExtraction): Candidate {
  const menuItems: MenuItem[] = extraction.menuItems.map((item) => ({
    name: item.name,
    tags: [...item.dietaryTags, ...item.cuisineTags],
    ...(item.price === null || item.price === undefined ? {} : { price: item.price }),
  }));
  return {
    ...candidate,
    menuItems,
    menuEvidence: menuItems.length > 0 ? "confirmed" : "unknown",
    menuSource: "firecrawl",
  };
}
