import { randomUUID } from "node:crypto";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type InferUITools,
  type LanguageModel,
  type UIDataTypes,
  type UIMessage,
} from "ai";
import type { FindSpotsOutput } from "@rp/ranker";
import { z } from "zod";
import { chatModel } from "./chat-model.js";
import {
  ANSWER_TIMEOUT_MS,
  finishAnswer,
  getSession,
  hasOtherParticipantMessage,
  modelHistory,
  startAnswer,
  type ChatSession,
} from "./chat-sessions.js";
import { findSpots } from "./find-spots.js";

const STOP_CHECK_MS = 1_500;

export const ChatRequestSchema = z.object({
  sessionId: z.string(),
  participantId: z.string(),
  token: z.string().max(200),
  message: z.object({
    id: z.string().regex(/^[\w-]{1,64}$/),
    text: z.string().trim().min(1).max(1_000),
  }),
});

const FindSpotsInputSchema = z.object({
  origins: z
    .array(
      z.object({
        label: z.string().min(1).max(40).describe('Who this is: a name when known, otherwise "You" for the writer or "Buddy"'),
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

export interface ChatMetadata {
  /** On questions: the participant who wrote it, and their name as of this read. */
  senderId?: string;
  senderName?: string;
  /** On answers: the question it belongs to. */
  replyTo?: string;
}

export type ChatMessage = UIMessage<ChatMetadata, UIDataTypes, InferUITools<typeof chatTools>>;

const INSTRUCTIONS = `You are Restapronto. You find places to eat or drink that are fair for everyone meeting up.

When someone gives at least one location and a craving, call findSpotsBetween straight away. Fix typos ("yemini" means Yemeni). Label the writer "You". Label other people by name, or "Buddy" if unnamed. Add the state to each location; if a town is ambiguous, choose the one closest to the other people.

For a follow-up such as "closer to elmhurst" or "something open late", call findSpotsBetween again. Keep the earlier people and craving and change only what was asked.

If the location or the craving is missing, ask one short question.

After results, reply with one or two short plain sentences: name the top pick and the reason, using only facts from the result and quoting minutes exactly. The cards already list everything, so do not repeat the list, and do not use markdown. If a result has a caution, say that detail is unconfirmed. If there are no spots, say so and suggest one change to try. If the tool fails, say what went wrong in plain words.

Only help with finding places to eat or drink. Politely decline anything else.`;

/** What changes once more than one person is writing. */
function instructionsFor(session: ChatSession): string {
  if (!hasOtherParticipantMessage(session)) return INSTRUCTIONS;
  return `${INSTRUCTIONS}

Several people share this chat. Each message starts with its writer in brackets, such as "[Sam]: ". In this chat, never use "You" as a label: label a writer with the name in the brackets. When a writer says where they are, use their name for that location. Search only with people whose location was written in the chat, even if that is one person: never guess where someone is. A label such as "Buddy" is someone who may not be here: keep it, in searches and in replies, until a writer says it is them. When anyone asks for "closer to" a town, set leanToward to the label of the person located there, such as "Buddy". Never start a reply with a name in brackets, and refer to people by name.`;
}

/**
 * Answers one question in a shared chat.
 *
 * The search belongs to the chat, not to the browser that asked: closing the
 * page, or switching apps to share the link, must not cost the others their
 * answer. So a lost connection is ignored, and Stop arrives through the session.
 */
export async function handleChat(
  input: z.infer<typeof ChatRequestSchema>,
  waitUntil: (task: Promise<unknown>) => void,
  model: LanguageModel | undefined = chatModel(),
): Promise<Response> {
  if (!model) return Response.json({ ok: false, error: "chat is not configured" }, { status: 503 });

  const { sessionId, message } = input;
  const { session, runId } = await startAnswer(sessionId, input, message);

  const stopped = new AbortController();
  const stopCheck = setInterval(() => {
    void getSession(sessionId)
      .then((latest) => {
        const run = latest?.pending.find((entry) => entry.runId === runId);
        if (latest && (!run || run.stopping)) stopped.abort();
      })
      .catch((error: Error) => console.warn(`[chat] stop check failed: ${error.message}`));
  }, STOP_CHECK_MS);

  const messages = modelHistory(session, message.id);
  try {
    const result = streamText({
      model,
      instructions: instructionsFor(session),
      messages: await convertToModelMessages(messages, { tools: chatTools, ignoreIncompleteToolCalls: true }),
      tools: chatTools,
      stopWhen: isStepCount(4),
      temperature: 0.2,
      abortSignal: AbortSignal.any([stopped.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]),
      onError: ({ error }) => console.error(`[chat] ${(error as Error).name}: ${(error as Error).message}`),
    });

    // `result.toUIMessageStreamResponse()` is deprecated in AI SDK 7; these are
    // its documented replacements and produce the same stream.
    return createUIMessageStreamResponse({
      stream: toUIMessageStream<typeof chatTools, ChatMessage>({
        stream: result.stream,
        tools: chatTools,
        originalMessages: messages,
        generateMessageId: () => `msg_${randomUUID()}`,
        messageMetadata: () => ({ replyTo: message.id }),
        sendReasoning: false,
        onError: (error) =>
          error instanceof Error && error.message.startsWith("Could not find")
            ? error.message
            : "Something went wrong while looking. Please try again.",
        onEnd: async ({ responseMessage }) => {
          clearInterval(stopCheck);
          const answered = responseMessage.parts.some((part) => part.type !== "step-start");
          await finishAnswer(sessionId, runId, answered ? responseMessage : undefined);
        },
      }),
      // A second reader keeps the answer going to its end if the browser leaves.
      consumeSseStream: ({ stream }) =>
        waitUntil(
          consumeStream({
            stream,
            onError: (error) => console.error(`[chat] stream failed: ${(error as Error).message}`),
          }),
        ),
      headers: { "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
    });
  } catch (error) {
    clearInterval(stopCheck);
    await finishAnswer(sessionId, runId, undefined);
    throw error;
  }
}
