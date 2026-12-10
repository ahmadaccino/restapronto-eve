#!/usr/bin/env node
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
 */
import http from "node:http";

const AGENT = process.env.AGENT_ORIGIN ?? "http://127.0.0.1:2000";
const WEB = process.env.WEB_ORIGIN ?? "http://127.0.0.1:3100";
const PORT = Number(process.env.PROXY_PORT ?? 8080);

const agentUrl = new URL(AGENT);
const webUrl = new URL(WEB);

const server = http.createServer(async (req, res) => {
  const target = req.url?.startsWith("/eve/") ? agentUrl : webUrl;
  const headers = { ...req.headers, host: target.host };
  // Let the app see the real protocol/host it is being reached on.
  headers["x-forwarded-proto"] = req.headers["x-forwarded-proto"] ?? "https";
  headers["x-forwarded-host"] = req.headers.host ?? "";

  const started = Date.now();
  res.on("finish", () => {
    console.log(`${req.method} ${req.url} -> ${target.host} ${res.statusCode} ${Date.now() - started}ms`);
  });

  const upstream = http.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: req.url,
      headers,
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers);
      response.pipe(res);
    },
  );

  upstream.on("error", (error) => {
    res.writeHead(502, { "content-type": "text/plain" });
    res.end(`proxy: ${target.host} unreachable (${error.message})`);
  });

  req.pipe(upstream);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`public proxy on http://127.0.0.1:${PORT} -> /eve/* ${agentUrl.host}, rest ${webUrl.host}`);
});
