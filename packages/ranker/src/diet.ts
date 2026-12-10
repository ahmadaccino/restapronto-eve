import type { Diet } from "./types.js";
import { DIETS } from "./types.js";

const DIET_ALIASES: Record<string, Diet> = {
  halal: "halal",
  vegetarian: "vegetarian",
  veggie: "vegetarian",
  vegan: "vegan",
  pescatarian: "pescatarian",
  pescetarian: "pescatarian",
  kosher: "kosher",
  "gluten-free": "gluten-free",
  "gluten free": "gluten-free",
  gf: "gluten-free",
};

export function normalizeDiet(tag: string): Diet | undefined {
  return DIET_ALIASES[tag.trim().toLowerCase()];
}

/**
 * Diets a single verified tag also covers.
 *
 * A vegan dish is vegetarian and pescatarian; a vegetarian dish is pescatarian.
 * The reverse never holds. This matters for real menus: almost no page prints
 * "pescatarian", but a verified vegan dish genuinely satisfies that eater, and
 * refusing it would make the product worse for no honesty gain.
 */
export function dietsSatisfiedBy(tag: string): Diet[] {
  const diet = normalizeDiet(tag);
  if (!diet) return [];
  if (diet === "vegan") return ["vegan", "vegetarian", "pescatarian"];
  if (diet === "vegetarian") return ["vegetarian", "pescatarian"];
  return [diet];
}

/** True when a menu item's tags satisfy a diet, including the safe implications above. */
export function itemSatisfies(item: { tags: string[] }, diet: Diet): boolean {
  return item.tags.some((tag) => dietsSatisfiedBy(tag).includes(diet));
}

/**
 * Dietary synonyms seen on menus that are *not* safe to treat as the diet itself.
 * Used only to avoid pretending, e.g., "contains dairy" means vegan.
 */
export function isKnownDietTag(tag: string): boolean {
  return normalizeDiet(tag) !== undefined;
}

export function assertDiet(value: string): Diet {
  if (!(DIETS as readonly string[]).includes(value)) {
    throw new Error(`Unknown diet "${value}". Expected one of: ${DIETS.join(", ")}`);
  }
  return value as Diet;
}
