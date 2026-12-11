import { defineWorkflowTool } from "eve/tools";
import { createHook, sleep } from "eve/workflow";
import { z } from "zod";
import type { TasteSubmission } from "../../lib/taste-form.js";
import { formUrlFor, groupIdFromSessionId, resultsUrlFor, tasteHookToken } from "../../lib/rounds.js";
import { env } from "../../lib/env.js";

/**
 * `start_taste_round`
 *
 * The bot's one job in the group: post the tap-only form link, wait for N
 * submissions (or the deadline), rank, and post the tiers.
 *
 * Durable shape:
 *   - the hook token is deterministic (`tasteHookToken(groupId)`), so
 *     `POST /eve/v1/taste/submit` can find the hook with only the group id;
 *   - `resumeHook(token, payload)` delivers one submission;
 *   - `Promise.race([collect(), sleep(deadline)])` bounds the wait;
 *   - every side effect (file writes, posting, HTTP) lives in a `"use step"`.
 *
 * eve bundles the `"use workflow"` body separately from steps and rejects any
 * Node.js builtin reachable from the body, so the body may only import pure
 * modules (`lib/rounds.ts`, `lib/taste-form.ts`). Everything that touches `fs`
 * is imported dynamically inside its step.
 */
export default defineWorkflowTool({
  description:
    "Start a dinner poll in this chat group: post the taste-form link, wait for everyone to submit (or for the deadline), rank restaurants near the fair midpoint, then post tiered results with a reason per person.",
  inputSchema: z.object({
    /** How many people are expected to fill the form. Defaults to the group size. */
    expected: z.coerce.number().int().min(1).max(20).optional(),
    /** Minutes to wait before closing the round anyway. */
    deadlineMinutes: z.coerce.number().int().min(1).max(24 * 60).default(10),
    /** Base URL of the taste form; falls back to TASTE_FORM_BASE_URL, then localhost. */
    formBaseUrl: z.string().optional(),
  }),
  async execute(input, ctx) {
    "use workflow";

    const groupId = groupIdFromSessionId(ctx.session.id);
    const token = tasteHookToken(groupId);
    const hook = createHook<TasteSubmission>({ token });

    // Register the token before handing out the link, so a submission that
    // arrives immediately is not dropped.
    const conflict = await hook.getConflict();
    if (conflict) {
      return {
        ok: false,
        reason: `a taste round for this group is already waiting (run ${conflict.runId})`,
      };
    }

    const formBaseUrl = await resolveFormBaseUrl(input.formBaseUrl);
    const url = formUrlFor(formBaseUrl, groupId, token);
    const resultsUrl = resultsUrlFor(formBaseUrl, groupId);
    const threadId = ctx.channel?.continuationToken ?? `console:${groupId}`;
    const context = await threadContext(threadId);
    const expected = input.expected ?? context.participants ?? 3;

    await openRound({
      groupId,
      threadId,
      adapterName: context.adapterName,
      expected,
      deadlineMinutes: input.deadlineMinutes,
    });

    await postLink({
      threadId,
      adapterName: context.adapterName,
      url,
      resultsUrl,
      expected,
      deadlineMinutes: input.deadlineMinutes,
    });

    const outcome = await Promise.race([
      collect(hook, groupId, expected),
      sleep(input.deadlineMinutes * 60_000).then(() => ({ kind: "deadline" as const })),
    ]);
    hook.dispose();

    const submissions = await readSubmissions(groupId);
    const closedBy = outcome.kind === "complete" ? "complete" : "deadline";

    if (submissions.length === 0) {
      await postEmpty({ threadId, adapterName: context.adapterName, deadlineMinutes: input.deadlineMinutes });
      return { ok: true, closed: "empty", submissions: 0 };
    }

    const ranked = await rankAndFormat(groupId, submissions);
    await postResults({
      threadId,
      adapterName: context.adapterName,
      summary: ranked.summary,
      router: ranked.router,
      people: submissions.length,
      closedBy,
      resultsUrl,
      live: ranked.live,
      fixtureFallback: ranked.fixtureFallback,
    });

    return {
      ok: true,
      closed: closedBy,
      submissions: submissions.length,
      router: ranked.router,
      summary: ranked.summary,
    };
  },
});

/**
 * Reads the deployment's form URL in a step: the workflow body must stay
 * deterministic, so the env read belongs here rather than in the body.
 */
async function resolveFormBaseUrl(value: string | undefined): Promise<string> {
  "use step";
  const configured = env.TASTE_FORM_BASE_URL;
  const candidate = value ?? configured ?? "http://localhost:3000";
  return /^https?:\/\//i.test(candidate)
    ? candidate.replace(/\/+$/, "")
    : (configured ?? "http://localhost:3000").replace(/\/+$/, "");
}

/** Group size and adapter come from the inbound message, not from the model. */
async function threadContext(threadId: string): Promise<{ participants?: number; adapterName: string }> {
  "use step";
  const { getThreadMeta } = await import("../../lib/rounds-store.js");
  const { adapterNameFromToken, primaryAdapterName } = await import("../../lib/transport.js");
  const meta = await getThreadMeta(threadId);
  return {
    participants: meta?.participants,
    adapterName: meta?.adapterName ?? adapterNameFromToken(threadId) ?? primaryAdapterName(),
  };
}

async function collect(
  hook: AsyncIterable<TasteSubmission>,
  groupId: string,
  expected: number,
): Promise<{ kind: "complete" }> {
  // No directive: a plain helper inside the workflow body, so it runs in the
  // workflow context and its awaits are replayable.
  for await (const submission of hook) {
    const count = await countSubmission(groupId, submission);
    if (count >= expected) return { kind: "complete" };
  }
  return { kind: "complete" };
}

async function openRound(input: {
  groupId: string;
  threadId: string;
  adapterName: string;
  expected: number;
  deadlineMinutes: number;
}): Promise<void> {
  "use step";
  const { createGroup } = await import("../../lib/rounds-store.js");
  await createGroup(input);
}

async function postLink(input: {
  threadId: string;
  adapterName: string;
  url: string;
  resultsUrl: string;
  expected: number;
  deadlineMinutes: number;
}): Promise<void> {
  "use step";
  const { postToThread } = await import("../../lib/transport.js");
  // Reads correctly as plain text: Sendblue/iMessage may show "Tap to load
  // preview" for a number that is not in the reader's contacts, so the message
  // must make sense with no preview at all.
  // Under 300 characters on purpose: Sendblue's sandbox rejects longer messages
  // to a contact who has not replied yet, and the same text must read fine with
  // no link preview at all.
  const text = [
    "Dinner round — one tap each:",
    input.url,
    `${input.expected} ${input.expected === 1 ? "person" : "people"}, ${input.deadlineMinutes} min. Board: ${input.resultsUrl}`,
  ].join("\n");
  await postToThread({ threadId: input.threadId, adapterName: input.adapterName }, text);
}

async function countSubmission(groupId: string, submission: TasteSubmission): Promise<number> {
  "use step";
  const { recordSubmission } = await import("../../lib/rounds-store.js");
  return await recordSubmission(groupId, submission);
}

async function readSubmissions(groupId: string): Promise<TasteSubmission[]> {
  "use step";
  const { submissionsFor } = await import("../../lib/rounds-store.js");
  return await submissionsFor(groupId);
}

/**
 * Rank, then persist the board for the web results page. One step because both
 * halves touch the network and the filesystem; the workflow body stays pure.
 */
async function rankAndFormat(groupId: string, submissions: TasteSubmission[]) {
  "use step";
  const { TasteSubmissionSchema } = await import("../../lib/taste-form.js");
  const { rankGroup } = await import("../../lib/rank-step.js");
  const { saveResult } = await import("../../lib/rounds-store.js");
  const plan = await rankGroup(submissions.map((submission) => TasteSubmissionSchema.parse(submission)));
  await saveResult({
    groupId,
    createdAt: new Date().toISOString(),
    summary: plan.summary,
    result: plan.result,
    ...(plan.live
      ? {
          discovery: {
            source: plan.live.source,
            center: plan.live.center,
            radiusM: plan.live.radiusM,
            placesFound: plan.live.placesFound,
            candidates: plan.live.candidates,
            menus: plan.live.menus,
            ...(plan.live.note ? { note: plan.live.note } : {}),
          },
        }
      : {}),
  });
  return plan;
}

async function postResults(input: {
  threadId: string;
  adapterName: string;
  summary: string;
  router: string;
  people: number;
  closedBy: string;
  resultsUrl: string;
  live: { source: string; placesFound: number; candidates: number; menus: number } | null;
  fixtureFallback: boolean;
}): Promise<void> {
  "use step";
  const { postToThread } = await import("../../lib/transport.js");
  const { splitForChat } = await import("@rp/ranker");
  const header =
    input.closedBy === "complete"
      ? `All ${input.people} in. Here's the shortlist:`
      : `Time's up with ${input.people} in. Here's the shortlist:`;
  const travel =
    input.router === "haversine"
      ? "Travel times are straight-line estimates (the road router was unavailable)."
      : `Travel times: openrouteservice driving (${input.router}).`;
  const data = input.fixtureFallback
    ? "Restaurant data: demo fixture (live discovery failed this round)."
    : input.live
      ? `Real places: ${input.live.candidates} near the midpoint from OpenStreetMap, ${input.live.menus} with a scraped menu.`
      : undefined;
  const footer = [data, travel].filter(Boolean).join(" ");
  const board = `Full board with every reason: ${input.resultsUrl}`;

  // Chunked: iMessage shows one huge bubble badly, and the per-person "why"
  // lines are the part people actually read.
  // Sendblue's sandbox caps a first message at 300 characters, and iMessage shows
  // long bubbles badly anyway; 260 keeps both cases happy.
  const chunk = input.adapterName === "sendblue" ? 260 : 700;
  const messages = splitForChat([header, input.summary, footer, board].join("\n"), chunk);
  for (const message of messages) {
    await postToThread({ threadId: input.threadId, adapterName: input.adapterName }, message);
  }
}

async function postEmpty(input: {
  threadId: string;
  adapterName: string;
  deadlineMinutes: number;
}): Promise<void> {
  "use step";
  const { postToThread } = await import("../../lib/transport.js");
  await postToThread(
    { threadId: input.threadId, adapterName: input.adapterName },
    `Nobody tapped the form in ${input.deadlineMinutes} min, so I'm not guessing. Ping me to start another round.`,
  );
}
