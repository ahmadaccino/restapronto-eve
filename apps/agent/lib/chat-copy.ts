import { splitForChat } from "@rp/ranker";

/**
 * Every word the bot posts into the group chat, in one place.
 *
 * Pronto's voice, and the reason this file exists:
 *   - all lowercase, sentences start lowercase;
 *   - no apostrophes in contractions (im, youre, dont, times, heres);
 *   - no em dashes or en dashes, ever;
 *   - short, plain, like a friend in the group chat.
 *
 * Pure on purpose: the `"use workflow"` body imports this file, so it may not
 * reach `fs`, the clock, or the network.
 */

export type CloseCause = "complete" | "deadline";

/**
 * The opener. One link, one sentence of context, nothing else.
 *
 * Under 300 characters: Sendblue's sandbox rejects longer messages to a
 * contact who has not replied yet, and the text has to make sense with no link
 * preview at all. The board link is deliberately absent; it is empty until the
 * round closes, and `resultsBoardLine` carries it at the end.
 */
export function openerText(input: { url: string; deadlineMinutes: number }): string {
  return [
    `hey im pronto, i pick dinner spots the whole group can agree on. tap this to put in what youre craving, diets, and where youre coming from (${input.deadlineMinutes} min):`,
    input.url,
  ].join("\n");
}

/** The first line of the results: what happened, then what follows. */
export function resultsHeader(people: number, closedBy: CloseCause): string {
  return closedBy === "complete"
    ? `all ${people} in. heres the shortlist:`
    : `times up with ${people} in. heres the shortlist:`;
}

/** Where travel times came from, said plainly. */
export function travelFooter(router: string): string {
  return router === "haversine"
    ? "travel times are straight line estimates (the road router was unavailable)."
    : `travel times: openrouteservice driving (${router}).`;
}

/** Where the restaurants came from, so a fixture round is never a silent lie. */
export function dataFooter(input: {
  fixtureFallback: boolean;
  live: { candidates: number; menus: number } | null;
}): string {
  if (input.fixtureFallback) return "restaurant data: demo fixture (live discovery failed this round).";
  if (!input.live) return "";
  return `real places: ${input.live.candidates} near the midpoint from openstreetmap, ${input.live.menus} with a scraped menu.`;
}

/** The last line of every round: the full board, for the reasons. */
export function resultsBoardLine(resultsUrl: string): string {
  return `full board with the reasons: ${resultsUrl}`;
}

export interface CloseRoundInput {
  /** How many people answered. Zero closes the round silently. */
  submissions: number;
  outcome: CloseCause;
  /** The ranker's chat summary; unused when nobody answered. */
  summary: string;
  /** Data and travel provenance lines, already joined. */
  footer: string;
  resultsUrl: string;
  /** Longest single chat message the adapter will take. */
  chunk: number;
  /** The one side effect: an adapter post. Injected so this stays testable. */
  post: (text: string) => Promise<void>;
}

/**
 * The one thing that happens when a round ends.
 *
 * Zero submissions posts nothing at all. The bot does not narrate an empty
 * round, and it does not ask to be pinged: a dinner bot that speaks without
 * being spoken to is the thing people mute. The round is still closed, so the
 * form stops accepting answers.
 */
export async function closeRound(input: CloseRoundInput): Promise<"empty" | CloseCause> {
  if (input.submissions === 0) return "empty";

  const header = resultsHeader(input.submissions, input.outcome);
  const board = resultsBoardLine(input.resultsUrl);
  const messages = splitForChat(
    [header, input.summary, input.footer, board].filter(Boolean).join("\n"),
    input.chunk,
  );
  for (const message of messages) await input.post(message);
  return input.outcome;
}
