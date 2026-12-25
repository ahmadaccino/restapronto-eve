import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  tool,
  toUIMessageStream,
  type InferUITools,
  type UIDataTypes,
  type UIMessage,
} from "ai";
import type { FindSpotsOutput } from "@rp/ranker";
import { z } from "zod";
import { chatModel } from "./chat-model.js";
import { findSpots } from "./find-spots.js";

const MAX_BODY_BYTES = 200_000;
const MAX_MESSAGES = 30;
const MAX_TEXT = 1_000;

const FindSpotsInputSchema = z.object({
  origins: z
    .array(
      z.object({
        label: z.string().min(1).max(40).describe('Who this is: "You" for the writer, otherwise a name or "Buddy"'),
        location: z.string().min(2).max(120).describe('Place with state or country, such as "Frankfort, IL"'),
      }),
    )
    .min(1)
    .max(6),
  query: z.string().min(2).max(80).describe('The craving with spelling fixed, such as "Yemeni coffee"'),
  searchTerms: z
    .array(z.string().max(40))
    .max(8)
    .optional()
    .describe(
      "Lowercase words found in the names or cuisine tags of matching places, including well-known chains. For Yemeni coffee: yemeni, qahwah, haraz, qamaria",
    ),
  diets: z.array(z.string().max(30)).max(5).optional().describe("Only diets the user asked for"),
  maxPrice: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  vibe: z.string().max(60).optional(),
  openLate: z.boolean().optional(),
  leanToward: z.string().max(40).optional().describe("The label of the person to sit closer to, when asked"),
});

function summarize(output: FindSpotsOutput) {
  if (output.status === "progress") return { status: output.status };
  return {
    query: output.query,
    note: output.note ?? null,
    midpoint: output.midpoint.label ?? null,
    spots: output.spots.map((spot) => ({
      rank: spot.rank,
      name: spot.name,
      address: spot.address,
      travel: spot.travel.map((leg) => `${leg.label} ${leg.minutes} min`).join(", "),
      caution: spot.caution ?? null,
    })),
  };
}

export const chatTools = {
  findSpotsBetween: tool({
    description:
      "Find real places to eat or drink that are a fair drive for everyone, with travel times. The app shows the results as cards and a map.",
    inputSchema: FindSpotsInputSchema,
    async *execute(input, { abortSignal }) {
      yield* findSpots(input, abortSignal);
    },
    // The cards need coordinates and links; the model only needs the gist.
    toModelOutput: ({ output }) => ({ type: "json", value: summarize(output) }),
  }),
};

export type ChatMessage = UIMessage<never, UIDataTypes, InferUITools<typeof chatTools>>;

const INSTRUCTIONS = `You are Restapronto. You find places to eat or drink that are fair for everyone meeting up.

When someone gives at least one location and a craving, call findSpotsBetween straight away. Fix typos ("yemini" means Yemeni). Label the writer "You". Label other people by name, or "Buddy" if unnamed. Add the state to each location; if a town is ambiguous, choose the one closest to the other people.

For a follow-up such as "closer to elmhurst" or "something open late", call findSpotsBetween again. Keep the earlier people and craving and change only what was asked.

If the location or the craving is missing, ask one short question.

After results, reply with one or two short plain sentences: name the top pick and the reason, using only facts from the result and quoting minutes exactly. The cards already list everything, so do not repeat the list, and do not use markdown. If a result has a caution, say that detail is unconfirmed. If there are no spots, say so and suggest one change to try. If the tool fails, say what went wrong in plain words.

Only help with finding places to eat or drink. Politely decline anything else.`;

function badRequest(error: string, status = 400): Response {
  return Response.json({ ok: false, error }, { status });
}

/** Trims what the client may replay, so one request cannot grow without bound. */
function tooLong(messages: UIMessage[]): boolean {
  return messages.some(
    (message) =>
      message.role === "user" &&
      message.parts.reduce((total, part) => total + (part.type === "text" ? part.text.length : 0), 0) > MAX_TEXT,
  );
}

export async function handleChat(request: Request): Promise<Response> {
  const model = chatModel();
  if (!model) return badRequest("chat is not configured", 503);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return badRequest("conversation is too long, start a new one", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return badRequest("body must be JSON");
  }
  const parsed = await safeValidateUIMessages<ChatMessage>({
    messages: (body as { messages?: unknown } | null)?.messages,
  });
  if (!parsed.success) return badRequest("invalid messages");
  const messages = parsed.data;
  if (messages.some((message) => message.role === "system")) return badRequest("invalid messages");
  if (messages.length > MAX_MESSAGES) return badRequest("conversation is too long, start a new one", 413);
  if (tooLong(messages)) return badRequest("message is too long", 413);

  const result = streamText({
    model,
    instructions: INSTRUCTIONS,
    messages: await convertToModelMessages(messages, { tools: chatTools, ignoreIncompleteToolCalls: true }),
    tools: chatTools,
    stopWhen: isStepCount(4),
    temperature: 0.2,
    abortSignal: request.signal,
    onError: ({ error }) => console.error(`[chat] ${(error as Error).name}: ${(error as Error).message}`),
  });

  // `result.toUIMessageStreamResponse()` is deprecated in AI SDK 7; these are
  // its documented replacements and produce the same stream.
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      tools: chatTools,
      sendReasoning: false,
      onError: (error) =>
        error instanceof Error && error.message.startsWith("Could not find")
          ? error.message
          : "Something went wrong while looking. Please try again.",
    }),
    headers: { "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
  });
}
