/**
 * One rounding rule for every travel time a person reads.
 *
 * A trip is printed twice: as the `minutes` badge on a card, and inside the
 * reason sentence ("14 min away (your limit 35)"). Those two used to round
 * different numbers — the sentence rounded the raw router output while the
 * stored value had already been rounded to one decimal — so a 14.4999-minute
 * trip could read "15 min" on the badge and "14 min away" on the line below it.
 *
 * `roundMinutes()` is the single rule both sides use now. `shownMinutes()` adds
 * the one thing rounding cannot repair on its own: boards stored before this
 * rule existed have the sentence frozen into the JSON, so when a reason already
 * states a number, that number is the truth the reader has seen.
 */

/** Minutes as the reader sees them. Every minute on the board rounds this way. */
export function roundMinutes(minutes: number): number {
  return Math.round(minutes);
}

/** The `N` in a stored `N min away …` reason, when it states one. */
export function statedMinutes(reason?: string): number | undefined {
  const match = /^(\d+)\s*min\b/.exec(reason?.trim() ?? "");
  return match ? Number(match[1]) : undefined;
}

/**
 * The number to show next to a person.
 *
 * Prefers the minute count their reason sentence already claims, so a board
 * stored before the two sides agreed cannot contradict itself on screen.
 */
export function shownMinutes(minutes: number, reason?: string): number {
  return statedMinutes(reason) ?? roundMinutes(minutes);
}
