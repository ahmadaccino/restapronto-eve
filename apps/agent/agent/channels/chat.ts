import { GET, PATCH, POST, defineChannel } from "eve/channels";
import { z } from "zod";
import { ChatRequestSchema, handleChat } from "../../lib/chat.js";
import {
  ChatSessionError,
  createSession,
  getSession,
  joinSession,
  pendingAnswers,
  publicSession,
  renameParticipant,
  stopAnswer,
} from "../../lib/chat-sessions.js";
import { rateLimiter } from "../../lib/rate-limit.js";

const WINDOW_MS = 10 * 60_000;
const MAX_BODY_BYTES = 10_000;

/** Answers cost model and search credits; the other writes only cost storage. */
const answers = {
  visitor: rateLimiter({ limit: 20, windowMs: WINDOW_MS }),
  everyone: rateLimiter({ limit: 200, windowMs: WINDOW_MS }),
};
const writes = {
  visitor: rateLimiter({ limit: 60, windowMs: WINDOW_MS }),
  everyone: rateLimiter({ limit: 1_000, windowMs: WINDOW_MS }),
};

const CredentialsSchema = z.object({ participantId: z.string(), token: z.string().max(200) });
const NameSchema = z.object({ name: z.string().max(200) });

function checkRate(request: Request, limits: typeof answers): void {
  const visitor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!limits.visitor(visitor) || !limits.everyone("all")) {
    throw new ChatSessionError("too many requests, try again in a few minutes", 429);
  }
}

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new ChatSessionError("message is too long", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ChatSessionError("body must be JSON", 400);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ChatSessionError("invalid request", 400);
  return parsed.data;
}

function json(body: object, status = 200): Response {
  return Response.json({ ok: true, ...body }, { status, headers: { "cache-control": "no-store" } });
}

async function respond(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    const known = error instanceof ChatSessionError;
    if (!known) console.error(`[chat] ${(error as Error).name}: ${(error as Error).message}`);
    return Response.json(
      { ok: false, error: known ? error.message : "something went wrong, try again" },
      { status: known ? error.status : 500, headers: { "cache-control": "no-store" } },
    );
  }
}

/**
 * The shared chat behind the web app's `/chat`.
 *
 * It lives on the agent because the model, search and routing keys do. These are
 * plain requests with no eve session: the conversation is one stored document
 * (`lib/chat-sessions.ts`) that everyone with the link reads.
 */
export default defineChannel({
  routes: [
    POST("/eve/v1/chat", (request, { waitUntil }) =>
      respond(async () => {
        checkRate(request, answers);
        return handleChat(await readBody(request, ChatRequestSchema), waitUntil);
      }),
    ),
    POST("/eve/v1/chat/sessions", (request) =>
      respond(async () => {
        checkRate(request, writes);
        return json(await createSession(), 201);
      }),
    ),
    // `?sinceVersion=` turns an unchanged chat into a reply of a few bytes.
    GET("/eve/v1/chat/sessions/:id", (request, { params }) =>
      respond(async () => {
        const session = await getSession(params.id);
        if (!session) throw new ChatSessionError("this chat does not exist", 404);
        if (new URL(request.url).searchParams.get("sinceVersion") === String(session.version)) {
          return json({ unchanged: true, version: session.version, pending: pendingAnswers(session) });
        }
        return json({ session: publicSession(session) });
      }),
    ),
    POST("/eve/v1/chat/sessions/:id/participants", (request, { params }) =>
      respond(async () => {
        checkRate(request, writes);
        const { name } = await readBody(request, NameSchema);
        return json(await joinSession(params.id, name), 201);
      }),
    ),
    PATCH("/eve/v1/chat/sessions/:id/participant", (request, { params }) =>
      respond(async () => {
        checkRate(request, writes);
        const { name, ...who } = await readBody(request, CredentialsSchema.extend(NameSchema.shape));
        return json({ session: publicSession(await renameParticipant(params.id, who, name)) });
      }),
    ),
    POST("/eve/v1/chat/sessions/:id/stop", (request, { params }) =>
      respond(async () => {
        await stopAnswer(params.id, await readBody(request, CredentialsSchema));
        return json({});
      }),
    ),
  ],
});
