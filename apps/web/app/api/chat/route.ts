import { ENV } from "varlock/env";

/** A search reads the web, a map and a router before the model answers. */
export const maxDuration = 120;

const PASSED_THROUGH = ["content-type", "cache-control", "x-vercel-ai-ui-message-stream", "retry-after"];

/**
 * Hands the chat to the agent and streams its answer back untouched.
 *
 * The model, search and routing keys belong to the agent's deployment, so this
 * app needs nothing but the agent's address.
 */
export async function POST(request: Request): Promise<Response> {
  const base = (ENV.AGENT_BASE_URL ?? "http://127.0.0.1:2000").replace(/\/+$/, "");
  const forwardedFor = request.headers.get("x-forwarded-for");
  try {
    const upstream = await fetch(`${base}/eve/v1/chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      },
      body: await request.text(),
      cache: "no-store",
      // Pressing Stop in the browser also stops the work on the agent.
      signal: request.signal,
    });
    const headers = new Headers({ "x-accel-buffering": "no" });
    for (const name of PASSED_THROUGH) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    if (!request.signal.aborted) console.error(`[chat] agent unreachable: ${(error as Error).message}`);
    return Response.json({ ok: false, error: "The kitchen isn’t answering. Try again in a moment." }, { status: 502 });
  }
}
