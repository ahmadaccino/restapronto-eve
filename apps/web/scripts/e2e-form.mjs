#!/usr/bin/env node
/**
 * End-to-end proof across both apps:
 *
 *   eve server (mock model) ──posts link──▶ transcript
 *   Playwright fills the real Next.js form 3×  ──POST──▶ /eve/v1/taste/submit
 *   eve resumes the hook, ranks, posts the shortlist ──▶ transcript
 *
 * Requirements: the web dev server on WEB_BASE_URL (default 3100).
 * Starts and stops its own eve server on a free port.
 *
 * Usage: node scripts/e2e-form.mjs
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const WEB_BASE_URL = (process.env.WEB_BASE_URL ?? "http://localhost:3100").replace(/\/+$/, "");
const stateDir = mkdtempSync(join(tmpdir(), "rp-e2e-"));
const people = ["Aisha", "Dev", "Priya"];

/**
 * One verdict per card in deck order (see `CUISINES` in the web app):
 * sushi, mexican, thai, ethiopian, middle eastern, italian, indian, american.
 * Distinct enough to prove the deck actually reaches the ranker.
 */
const VERDICTS = {
  Aisha: ["fine", "fine", "fine", "love", "love", "fine", "fine", "fine"],
  Dev: ["nope", "love", "fine", "fine", "fine", "fine", "fine", "fine"],
  Priya: ["love", "fine", "fine", "fine", "fine", "fine", "fine", "fine"],
};

const DIETS = {
  Aisha: ["halal"],
  Dev: ["vegetarian", "gluten-free"],
  Priya: ["pescatarian"],
};

function log(step, detail) {
  console.log(`\n▸ ${step}${detail ? `\n  ${String(detail).replace(/\n/g, "\n  ")}` : ""}`);
}
function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

async function requireFreePort(port) {
  const free = await new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port, "0.0.0.0");
  });
  if (!free) {
    fail(
      `port ${port} is busy. The web app is configured to POST to AGENT_BASE_URL ` +
        `(default http://127.0.0.1:2000), so this script needs that exact port free.`,
    );
  }
}

// The web form's submit target comes from the web app's AGENT_BASE_URL, so the
// agent has to listen where the page points rather than on a random port.
const port = Number(process.env.E2E_AGENT_PORT ?? 2000);
await requireFreePort(port);
const agentBaseUrl = `http://127.0.0.1:${port}`;

const child = spawn("./node_modules/.bin/eve", ["start"], {
  // The eve app lives in apps/agent; this script lives in apps/web/scripts.
  cwd: new URL("../../agent", import.meta.url).pathname,
  env: {
    ...process.env,
    PORT: String(port),
    RP_STATE_DIR: stateDir,
    // Isolated workflow world: a stranded run from an earlier killed proof would
    // otherwise replay into this run's transcript.
    WORKFLOW_LOCAL_DATA_DIR: join(stateDir, "workflow-data"),
    EVE_MOCK_AUTHORED_MODELS: "1",
    RP_POC_ALLOW_ANONYMOUS: "1",
    TASTE_FORM_BASE_URL: WEB_BASE_URL,
  },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
const logs = [];
child.stdout.on("data", (chunk) => logs.push(String(chunk)));
child.stderr.on("data", (chunk) => logs.push(String(chunk)));

function readTranscript() {
  const path = join(stateDir, "transcript.jsonl");
  if (!existsSync(path)) return [];
  const byId = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line);
      byId.set(parsed.id, parsed);
    } catch {
      /* torn line */
    }
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

async function waitFor(predicate, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  fail(`timed out waiting for ${label}\n${logs.join("")}`);
}

try {
  await waitFor(() => logs.join("").includes("server listening"), 90_000, "eve server");
  log("eve agent up", agentBaseUrl);

  const session = await fetch(`${agentBaseUrl}/eve/v1/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: 'start_taste_round with expected to "3" and deadlineMinutes to "9"',
    }),
  }).then((r) => r.json());
  log("agent session created", session.sessionId);

  const linkLine = await waitFor(
    () => readTranscript().find((line) => line.text.includes("/f/")),
    60_000,
    "form link in transcript",
  );
  const formPath = /(http:\/\/\S+\/f\/\S+)/.exec(linkLine.text)?.[1];
  if (!formPath) fail(`no form URL in: ${linkLine.text}`);
  log("bot posted the link into the group", formPath);

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  // Capture each POST so the proof can assert the three people really sent three
  // different answer sets, not the same one three times.
  const payloads = [];
  page.on("request", (request) => {
    if (request.url().includes("/taste/submit")) {
      payloads.push(JSON.parse(request.postData() ?? "{}"));
    }
  });

  for (const [index, name] of people.entries()) {
    await page.goto(formPath, { waitUntil: "networkidle" });
    await page.getByTestId(`name-${name.toLowerCase()}`).click();
    for (const diet of DIETS[name]) {
      await page.getByTestId(`diet-${diet}`).click();
    }

    await page.getByTestId("next").click();
    await page.waitForTimeout(300);
    // Walk the deck in order, tapping the verdict this person would give.
    for (const verdict of VERDICTS[name]) {
      await page.getByTestId(`verdict-${verdict}`).click();
      await page.waitForTimeout(110);
    }
    await page.getByTestId("next").click();
    await page.waitForTimeout(250);
    await page.getByTestId("vibe-lively").click();
    await page.getByTestId("submit").click();

    await page.getByTestId("submitted").waitFor({ timeout: 20_000 });
    const text = await page.getByTestId("submitted").innerText();
    log(`form submitted by ${name} (#${index + 1})`, text.replace(/\n/g, " "));
  }

  await browser.close();

  if (payloads.length !== people.length) {
    fail(`expected ${people.length} submissions, captured ${payloads.length}`);
  }
  const signature = (payload) =>
    JSON.stringify({
      name: payload.answers?.name,
      diets: [...(payload.answers?.diets ?? [])].sort(),
      cuisines: payload.answers?.cuisines ?? {},
    });
  const signatures = new Set(payloads.map(signature));
  if (signatures.size !== people.length) {
    fail(`the three submissions were not distinct:\n${payloads.map(signature).join("\n")}`);
  }
  log(
    "three distinct answer sets reached the agent",
    payloads
      .map((p) => `${p.answers.name}: diets=[${p.answers.diets.join(",")}] love=[${Object.entries(p.answers.cuisines).filter(([, v]) => v === "love").map(([k]) => k).join(",")}]`)
      .join("\n"),
  );

  const shortlist = await waitFor(
    () => readTranscript().find((line) => line.text.includes("shortlist")),
    90_000,
    "ranked shortlist",
  );
  log("bot posted the ranked shortlist", shortlist.text);

  // The "why" lines are the product; prove they came from the ranker, not the model.
  if (!shortlist.text.includes("verified") && !shortlist.text.includes("stretch")) {
    fail(`the shortlist carries no per-person evidence:\n${shortlist.text}`);
  }

  console.log("\n✓ pass — form → resume → rank → post");
} finally {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    /* gone */
  }
}
