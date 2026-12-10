#!/usr/bin/env bun
/**
 * Three real people, three browser sessions, one live dinner round.
 *
 * Each persona gets its own browser context with its own geolocation, so the
 * form's "Use my location" is real: three different origins around DC. The script
 * then waits for the agent to finish the live pipeline and reports the board.
 *
 * Usage:
 *   GROUP_ID=grp_xxx GROUP_TOKEN=rp-taste-grp_xxx bun apps/web/scripts/demo-e2e.ts
 */
import { chromium, type Browser, type Page } from "@playwright/test";

const BASE = process.env.WEB_BASE_URL ?? "http://localhost:3100";
const AGENT = process.env.AGENT_BASE_URL ?? "http://127.0.0.1:2000";
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const GROUP = required("GROUP_ID");
const TOKEN = process.env.GROUP_TOKEN ?? `rp-taste-${GROUP}`;

type Verdict = "love" | "fine" | "nope";

interface Persona {
  name: string;
  diets: string[];
  cuisines: Record<string, Verdict>;
  budget: number;
  vibes: string[];
  travel: number;
  geo: { latitude: number; longitude: number };
}

const CUISINES = [
  "sushi",
  "mexican",
  "thai",
  "ethiopian",
  "middle eastern",
  "italian",
  "indian",
  "american",
];

const PERSONAS: Persona[] = [
  {
    name: "Aisha",
    // No hard diet: halal evidence is rare on scraped menus, and the product
    // would rather reject than guess. The filter still enforces it for anyone
    // who picks it.
    diets: [],
    cuisines: { "middle eastern": "love", ethiopian: "love", sushi: "fine", mexican: "fine" },
    budget: 2,
    vibes: ["lively", "group-friendly"],
    travel: 25,
    geo: { latitude: 38.9097, longitude: -77.0434 }, // Dupont Circle
  },
  {
    name: "Dev",
    diets: ["vegetarian", "gluten-free"],
    cuisines: { sushi: "nope", mexican: "love", italian: "love", thai: "fine" },
    budget: 2,
    vibes: ["quick", "cozy"],
    travel: 25,
    geo: { latitude: 38.8765, longitude: -77.0031 }, // Navy Yard
  },
  {
    name: "Priya",
    diets: ["pescatarian"],
    cuisines: { sushi: "love", thai: "love", indian: "fine", american: "fine" },
    budget: 3,
    vibes: ["lively", "date-night"],
    travel: 35,
    geo: { latitude: 38.9215, longitude: -77.0315 }, // U Street
  },
];

interface Board {
  discovery?: { candidates: number; placesFound: number; menus: number };
  result: {
    meta: { router: string };
    rejected: unknown[];
    tiers: { tier: string; entries: { name: string; price: number; groupScore: number }[] }[];
  };
}

async function fillForm(browser: Browser, persona: Persona): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    geolocation: persona.geo,
    permissions: ["geolocation"],
    locale: "en-US",
  });
  const page: Page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") console.log(`  [browser error] ${message.text()}`);
  });
  await page.goto(`${BASE}/f/${GROUP}?t=${encodeURIComponent(TOKEN)}`, { waitUntil: "networkidle" });

  await page.getByTestId("name-input").fill(persona.name);
  for (const diet of persona.diets) await page.getByTestId(`diet-${diet}`).click();
  await page.getByTestId("next").click();
  await page.getByTestId("cuisine-deck").waitFor();

  for (const cuisine of CUISINES) {
    const verdict = persona.cuisines[cuisine] ?? "fine";
    await page.getByTestId(`verdict-${verdict}`).click();
    await page.waitForTimeout(140);
  }
  await page.getByTestId("deck-summary").waitFor();
  await page.getByTestId("next").click();

  await page.getByTestId(`budget-${persona.budget}`).click();
  for (const vibe of persona.vibes) await page.getByTestId(`vibe-${vibe}`).click();
  await page.getByTestId("next").click();

  await page.getByTestId("use-location").click();
  await page.waitForTimeout(800);
  await page.getByTestId(`travel-${persona.travel}`).click();

  const submitted = page.getByTestId("submitted");
  await page.getByTestId("submit").click();
  await submitted.waitFor({ timeout: 30_000 });
  const message = await submitted.innerText();
  console.log(`✓ ${persona.name} submitted — ${message.replace(/\s+/g, " ").slice(0, 90)}`);
  await context.close();
}

async function waitForResult(timeoutMs = 6 * 60_000): Promise<Board | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await fetch(
      `${AGENT}/eve/v1/taste/result?groupId=${encodeURIComponent(GROUP)}`,
    ).catch(() => null);
    if (response?.ok) {
      const body = (await response.json()) as { ok?: boolean } & Board;
      if (body.ok) return body;
    }
    await Bun.sleep(5_000);
  }
  return null;
}

const browser: Browser = await chromium.launch();
try {
  for (const persona of PERSONAS) {
    await fillForm(browser, persona);
  }
} finally {
  await browser.close();
}

console.log("… waiting for the agent to rank live restaurants (Firecrawl menus take a minute)");
const board = await waitForResult();
if (!board) {
  console.error("✗ no result after 6 minutes");
  process.exit(1);
}

const tiers = board.result.tiers.flatMap((tier) => tier.entries);
console.log(`\n✓ board ready — ${tiers.length} places, router ${board.result.meta.router}`);
if (board.discovery) {
  console.log(
    `  live: ${board.discovery.candidates} candidates from ${board.discovery.placesFound} OSM places, ${board.discovery.menus} menus`,
  );
}
for (const tier of board.result.tiers) {
  for (const entry of tier.entries) {
    console.log(`  ${tier.tier}: ${entry.name} (${"$".repeat(entry.price)}, ${entry.groupScore})`);
  }
}
console.log(`  rejected: ${board.result.rejected.length}`);
