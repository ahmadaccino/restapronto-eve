import { ENV } from "varlock/env";

const PASSED_THROUGH = ["content-type", "cache-control", "x-vercel-ai-ui-message-stream", "retry-after"];

/** Where the agent answers. Its deployment holds the model, search and storage access. */
export function agentUrl(path: string): string {
  return `${(ENV.AGENT_BASE_URL ?? "http://127.0.0.1:2000").replace(/\/+$/, "")}${path}`;
}

/** Hands a request to the agent and its answer back untouched, streams included. */
export async function forwardToAgent(request: Request, path: string): Promise<Response> {
  const forwardedFor = request.headers.get("x-forwarded-for");
  try {
    const upstream = await fetch(agentUrl(path), {
      method: request.method,
      headers: {
        "content-type": "application/json",
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}),
      },
      ...(request.method === "GET" ? {} : { body: await request.text() }),
      cache: "no-store",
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
