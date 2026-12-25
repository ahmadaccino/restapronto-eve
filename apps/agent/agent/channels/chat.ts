import { POST, defineChannel } from "eve/channels";
import { handleChat } from "../../lib/chat.js";
import { rateLimiter } from "../../lib/rate-limit.js";

const perVisitor = rateLimiter({ limit: 20, windowMs: 10 * 60_000 });
const everyone = rateLimiter({ limit: 200, windowMs: 10 * 60_000 });

/**
 * `POST /eve/v1/chat`: the streaming endpoint behind the web app's `/chat`.
 *
 * It lives on the agent because the model, search and routing keys do. It is a
 * plain request and response with no eve session: the browser holds the
 * conversation and sends it back each turn.
 */
export default defineChannel({
  routes: [
    POST("/eve/v1/chat", async (request) => {
      const visitor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      if (!perVisitor(visitor) || !everyone("all")) {
        return Response.json(
          { ok: false, error: "too many requests, try again in a few minutes" },
          { status: 429, headers: { "retry-after": "300" } },
        );
      }
      return handleChat(request);
    }),
  ],
});
