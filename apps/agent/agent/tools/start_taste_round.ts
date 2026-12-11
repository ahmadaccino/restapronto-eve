import { defineWorkflowTool } from "eve/tools";
import { createHook, sleep } from "eve/workflow";
import { z } from "zod";
import type { TasteSubmission } from "../../lib/taste-form.js";
import type { CloseCause } from "../../lib/chat-copy.js";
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
 * `endsTurn` is the reason the bot never speaks first. The call settles minutes
 * later, with the shortlist already in the chat, and the turn ends there: eve
 * does not run the model again, so no trailing "round closed" paragraph follows
 * the results. Text the model wrote before the call is not posted either.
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
      deadlineMinutes: input.deadlineMinutes,
    });

    const outcome = await Promise.race([
      collect(hook, groupId, expected),
      sleep(input.deadlineMinutes * 60_000).then(() => ({ kind: "deadline" as const })),
    ]);
    hook.dispose();

    const submissions = await readSubmissions(groupId);
    const closedBy: CloseCause = outcome.kind === "complete" ? "complete" : "deadline";

    if (submissions.length === 0) {
      // Nobody tapped. Close silently: no one asked for a status report, and a
      // bot that narrates an empty round is the thing people mute. The round is
      // still closed, so the form stops taking answers.
      await postClose({
        threadId,
        adapterName: context.adapterName,
        submissions: 0,
        outcome: closedBy,
        summary: "",
        resultsUrl,
        router: null,
        fixtureFallback: true,
        live: null,
      });
      return { ok: true, closed: "empty", submissions: 0 };
    }

    const ranked = await rankAndFormat(groupId, submissions);
    await postClose({
      threadId,
      adapterName: context.adapterName,
      submissions: submissions.length,
      outcome: closedBy,
      summary: ranked.summary,
      router: ranked.router,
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
  // The tool's own message is the whole answer. A round that ran to its end
  // must not be followed by the model's summary of it, and a round that closed
  // with nobody in it must not be followed by an apology. A failed call (say, a
  // round already waiting for this group) is not "ok", so the model may explain
  // that and only that.
  endsTurn: (output) => output.ok === true,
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
  deadlineMinutes: number;
}): Promise<void> {
  "use step";
  const { postToThread } = await import("../../lib/transport.js");
  const { openerText } = await import("../../lib/chat-copy.js");
  // One link, and enough context to know what tapping it does. Reads correctly
  // as plain text: iMessage may show "Tap to load preview" for a number that is
  // not in the reader's contacts. Under 300 characters on purpose, because
  // Sendblue's sandbox rejects longer messages to a contact who has not replied.
  const text = openerText({ url: input.url, deadlineMinutes: input.deadlineMinutes });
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
  const { rankGroup, liveEnabled } = await import("../../lib/rank-step.js");
  const { saveResult } = await import("../../lib/rounds-store.js");
  // With live data switched off the whole round stays offline: fixture
  // restaurants and straight-line travel, so a local demo needs no network at
  // all. With it on (the default) the live pipeline decides, as before.
  const plan = await rankGroup(submissions.map((submission) => TasteSubmissionSchema.parse(submission)), {
    offline: !liveEnabled(),
  });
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

async function postClose(input: {
  threadId: string;
  adapterName: string;
  submissions: number;
  outcome: CloseCause;
  summary: string;
  router: string | null;
  resultsUrl: string;
  live: { source: string; placesFound: number; candidates: number; menus: number } | null;
  fixtureFallback: boolean;
}): Promise<void> {
  "use step";
  const { postToThread } = await import("../../lib/transport.js");
  const { closeRound, dataFooter, travelFooter } = await import("../../lib/chat-copy.js");
  const footer =
    input.submissions === 0
      ? ""
      : [
          dataFooter({ fixtureFallback: input.fixtureFallback, live: input.live }),
          travelFooter(input.router ?? "haversine"),
        ]
          .filter(Boolean)
          .join(" ");

  // Chunked: iMessage shows one huge bubble badly, and the per-person "why"
  // lines are the part people actually read.
  // Sendblue's sandbox caps a first message at 300 characters, and iMessage shows
  // long bubbles badly anyway; 260 keeps both cases happy.
  await closeRound({
    submissions: input.submissions,
    outcome: input.outcome,
    summary: input.summary,
    footer,
    resultsUrl: input.resultsUrl,
    chunk: input.adapterName === "sendblue" ? 260 : 700,
    post: (text) => postToThread({ threadId: input.threadId, adapterName: input.adapterName }, text),
  });
}
