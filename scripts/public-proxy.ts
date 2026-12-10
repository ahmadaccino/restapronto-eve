#!/usr/bin/env bun
/**
 * One public origin for the local demo.
 *
 * A quick tunnel is rate-limited (and free tunnels are happier with one host), so
 * this proxy gives the outside world a single URL:
 *
 *   /eve/*  -> the eve agent (webhooks + form API)
 *   *       -> the Next.js app (landing, form, results board)
 *
 * The two services stay separate processes with separate deploys; only the demo
 * puts them behind one hostname so the bot's links and the Sendblue webhook can
 * share a URL.
 *
 * Runs on Bun (`bun scripts/public-proxy.ts`) and uses `Bun.serve` for the
 * listener; the hop itself is a single `fetch`, so request and response bodies
 * stream instead of being buffered.
 */
const AGENT = process.env.AGENT_ORIGIN ?? "http://127.0.0.1:2000";
const WEB = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3100";
const PORT = Number(process.env.PROXY_PORT ?? 8080);

const agentUrl = new URL(AGENT);
const webUrl = new URL(WEB);

/** Hop-by-hop headers (plus the ones `fetch` already decoded) must not be copied. */
const DROP_REQUEST_HEADERS = ["host", "connection", "keep-alive", "transfer-encoding", "upgrade"];
const DROP_RESPONSE_HEADERS = ["connection", "keep-alive", "transfer-encoding", "upgrade", "content-encoding"];

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: PORT,
  async fetch(request) {
    const url = new URL(request.url);
    const target = url.pathname.startsWith("/eve/") ? agentUrl : webUrl;

    const headers = new Headers(request.headers);
    for (const name of DROP_REQUEST_HEADERS) headers.delete(name);
    headers.set("host", target.host);
    // Let the app see the real protocol/host it is being reached on.
    headers.set("x-forwarded-proto", request.headers.get("x-forwarded-proto") ?? "https");
    headers.set("x-forwarded-host", url.host);

    const started = performance.now();
    try {
      const upstream = await fetch(new URL(`${url.pathname}${url.search}`, target), {
        method: request.method,
        headers,
        body: request.body,
        redirect: "manual",
      });

      const responseHeaders = new Headers(upstream.headers);
      for (const name of DROP_RESPONSE_HEADERS) responseHeaders.delete(name);
      // `fetch` hands back a decoded body, so the upstream length would truncate it.
      responseHeaders.delete("content-length");

      console.log(
        `${request.method} ${url.pathname} -> ${target.host} ${upstream.status} ${Math.round(performance.now() - started)}ms`,
      );
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(
        `${request.method} ${url.pathname} -> ${target.host} 502 ${Math.round(performance.now() - started)}ms`,
      );
      return new Response(`proxy: ${target.host} unreachable (${message})`, {
        status: 502,
        headers: { "content-type": "text/plain" },
      });
    }
  },
});

console.log(
  `public proxy on http://127.0.0.1:${server.port} -> /eve/* ${agentUrl.host}, rest ${webUrl.host}`,
);
