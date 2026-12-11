import { GET, POST, defineChannel } from "eve/channels";
import { resumeHook } from "eve/workflow/api";
import { z } from "zod";
import { getGroup, getResult, recordSubmission } from "../../lib/rounds-store.js";
import { tasteHookToken } from "../../lib/rounds.js";
import { TasteSubmissionSchema } from "../../lib/taste-form.js";
import { env } from "../../lib/env.js";

const SubmitBodySchema = z.object({
  groupId: z.string().min(1),
  answers: TasteSubmissionSchema,
});

/**
 * The web form's submit target: `POST /eve/v1/taste/submit`
 * with `{ groupId, answers }`.
 *
 * Two things, nothing else:
 *   1. record the answer, so a late joiner is still counted even if the workflow
 *      closed the round at its deadline;
 *   2. `resumeHook(tasteHookToken(groupId), submission)` wakes the waiting
 *      workflow for that group.
 *
 * A 404 means the round is over or never started, and the form says so instead of
 * pretending the tap landed.
 */
export default defineChannel({
  // The taste form posts from the browser, so this route needs CORS. Narrow
  // `origin` to the deployed form's URL before this is reachable from anywhere.
  cors: {
    origin: (env.TASTE_FORM_ORIGIN ?? "http://localhost:3100")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    methods: ["GET", "POST"],
    allowHeaders: ["content-type"],
  },
  routes: [
    /**
     * The web results page reads the same board the bot posted. One source of
     * truth: the ranker's structured `RankResult`, not a re-parse of chat text.
     */
    GET("/eve/v1/taste/result", async (request) => {
      const url = new URL(request.url);
      const groupId = url.searchParams.get("groupId") ?? "";
      if (!groupId) {
        return Response.json({ ok: false, error: "groupId is required" }, { status: 400 });
      }
      const stored = await getResult(groupId);
      if (!stored) {
        return Response.json({ ok: false, error: "no result for this group yet", groupId }, { status: 404 });
      }
      return Response.json({ ok: true, ...stored });
    }),
    POST("/eve/v1/taste/submit", async (request) => {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json({ ok: false, error: "body must be JSON" }, { status: 400 });
      }

      const parsed = SubmitBodySchema.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { ok: false, error: "invalid submission", issues: parsed.error.issues },
          { status: 400 },
        );
      }

      const { groupId, answers } = parsed.data;
      const plan = await getGroup(groupId);
      if (!plan) {
        return Response.json(
          { ok: false, error: "unknown or finished group", groupId },
          { status: 404 },
        );
      }

      const submission = { ...answers, submittedAt: new Date().toISOString() };
      const count = await recordSubmission(groupId, submission);

      try {
        await resumeHook(tasteHookToken(groupId), submission);
      } catch (error) {
        // The round may already have closed at its deadline. The answer is still
        // recorded, so report success with the reason it did not wake anything.
        return Response.json({
          ok: true,
          recorded: true,
          resumed: false,
          note: `round already closed: ${(error as Error).message}`,
          count,
          expected: plan.expected,
        });
      }

      return Response.json({
        ok: true,
        recorded: true,
        resumed: true,
        count,
        expected: plan.expected,
      });
    }),
  ],
});
