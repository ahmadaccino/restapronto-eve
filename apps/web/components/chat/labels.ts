import type { FindSpotsResult } from "@rp/ranker";

/** Who "You" and "Host" are, from where this viewer sits. */
export interface LabelNames {
  you: string;
  host: string;
}

/** The ranker writes these three sentences around a label; see `rank-spots.ts`. */
function renameIn(sentence: string, from: string, to: string): string {
  const inline = (label: string) => (label === "You" ? "you" : label);
  return sentence
    .replace(from === "You" ? /^You get / : new RegExp(`^${from} gets `), () => (to === "You" ? "You get " : `${to} gets `))
    .replace(`Leans toward ${from},`, () => `Leans toward ${inline(to)},`)
    .replace(`trip for ${inline(from)},`, () => `trip for ${inline(to)},`);
}

const cache = new WeakMap<FindSpotsResult, { key: string; result: FindSpotsResult }>();

/**
 * Results are stored with the labels of whoever asked, where "You" is that
 * person. Anyone else needs a name there instead.
 *
 * The same names give back the same object: the map redraws when it changes.
 */
export function relabel(result: FindSpotsResult, names: LabelNames): FindSpotsResult {
  if (names.you === "You" && names.host === "Host") return result;
  const key = JSON.stringify(names);
  const known = cache.get(result);
  if (known?.key === key) return known.result;

  const label = (value: string) => (value === "You" ? names.you : value === "Host" ? names.host : value);
  const present = new Set(result.origins.map((origin) => origin.label));
  const sentence = (value: string) => {
    if (present.has("You")) return renameIn(value, "You", names.you);
    return present.has("Host") ? renameIn(value, "Host", names.host) : value;
  };
  const renamed: FindSpotsResult = {
    ...result,
    origins: result.origins.map((origin) => ({ ...origin, label: label(origin.label) })),
    spots: result.spots.map((spot) => ({
      ...spot,
      travel: spot.travel.map((leg) => ({ ...leg, label: label(leg.label) })),
      whyItFits: sentence(spot.whyItFits),
      fairnessNote: sentence(spot.fairnessNote),
    })),
  };
  cache.set(result, { key, result: renamed });
  return renamed;
}
