import {
  discoverLiveCandidates,
  haversineRouter,
  rank,
  renderChatReport,
  resolveRouter,
  withHaversineFallback,
  type Candidate,
  type LiveDiscovery,
  type RankResult,
  type RouterKind,
} from "@rp/ranker";
import { env } from "./env.js";
import { CANDIDATES, toPeople } from "./roster.js";
import type { TasteSubmission } from "./taste-form.js";

export interface DinnerPlan {
  /** Compact chat-ready text. */
  summary: string;
  /** Full structured result, for logs and the web app. */
  result: RankResult;
  /** Which travel engine answered. */
  router: RouterKind;
  /** Submissions from people the roster did not know and who sent no location. */
  unknownPeople: string[];
  /** Live discovery report, when the live pipeline ran. */
  live: LiveDiscovery | null;
  /** True when the restaurant data is the hand-written demo fixture. */
  fixtureFallback: boolean;
}

export function liveEnabled(): boolean {
  // A runtime switch, so a local proof started with RP_LIVE_DATA=0 never reaches
  // the network even though the built server carries the deployment's value.
  if (process.env.RP_LIVE_DATA === "0") return false;
  return env.RP_LIVE_DATA;
}

/**
 * Runs inside a workflow `"use step"`, so network calls, clocks, and randomness
 * are allowed here and are not replayed on resume.
 *
 * This is the product path: discover real restaurants around the group with
 * OpenStreetMap, enrich the top handful with Firecrawl menus, then let the
 * existing ranker do the fairness work. Discovery failures are reported, and only
 * then does the hand-written fixture stand in — labelled, never silent.
 */
export async function rankGroup(
  submissions: TasteSubmission[],
  options: { offline?: boolean; live?: boolean } = {},
): Promise<DinnerPlan> {
  const { people, unknown } = toPeople(submissions);

  const resolved = options.offline
    ? { router: haversineRouter(), kind: "haversine" as RouterKind, note: undefined }
    : await resolveRouter();
  const wrapped = withHaversineFallback(resolved.router);
  const router = options.offline || resolved.kind === "haversine" ? resolved.router : wrapped.router;

  // `offline` means "no network": it also pins the data to the fixture, which is
  // what the unit tests and an air-gapped demo need.
  const wantLive = options.live ?? (liveEnabled() && !options.offline);
  let candidates: Candidate[] = CANDIDATES;
  let live: LiveDiscovery | null = null;
  let fixtureFallback = true;

  if (wantLive) {
    const discovered = await discoverLiveCandidates(people, {
      menuLimit: env.RP_MENU_LIMIT,
      maxCandidates: env.RP_MAX_CANDIDATES,
      firecrawlApiKey: env.FIRECRAWL_API_KEY,
    });
    live = discovered.discovery;
    if (discovered.candidates.length >= 3) {
      candidates = discovered.candidates;
      fixtureFallback = false;
    }
  }

  const result = await rank(people, candidates, { router });
  const summary = [
    renderChatReport(result, 3),
    unknown.length > 0
      ? `(${unknown.join(", ")}: no saved location, assumed downtown dc)`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    summary,
    result,
    router: result.meta.router,
    unknownPeople: unknown,
    live,
    fixtureFallback,
  };
}
