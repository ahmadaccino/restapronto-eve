#!/usr/bin/env bun
/**
 * Demo screenshots: landing page, all four form screens, and the live board,
 * at phone (390) and desktop (1440) widths.
 *
 * Usage:
 *   BOARD_GROUP_ID=grp_xxx bun apps/web/scripts/screenshots.ts [baseUrl]
 *
 * The board shot needs a finished round (run demo-e2e.ts first). Without
 * BOARD_GROUP_ID the results page renders its "still cooking" state, which is
 * still worth capturing once.
 */
import { chromium, type Browser, type Page } from "@playwright/test";
import { join } from "node:path";

const baseUrl = (process.argv[2] ?? process.env.WEB_BASE_URL ?? "http://localhost:3100").replace(/\/+$/, "");
const outDir = join(import.meta.dir, "../../../artifacts");
// `Bun.write` has no mkdir; Bun shell is the cross-platform directory tool here.
await Bun.$`mkdir -p ${outDir}`.quiet();

const group = process.env.BOARD_GROUP_ID ?? "grp_demo3pXk9";
const token = process.env.BOARD_GROUP_TOKEN ?? `rp-taste-${group}`;
const formUrl = `${baseUrl}/f/${group}?t=${token}`;
const boardUrl = `${baseUrl}/r/${group}`;

const browser: Browser = await chromium.launch();

async function phone(url: string, fn: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    geolocation: { latitude: 38.9097, longitude: -77.0434 },
    permissions: ["geolocation"],
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await fn(page);
  await context.close();
}

async function desktop(name: string, url: string, prepare?: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  if (prepare) await prepare(page);
  const path = join(outDir, name);
  await page.screenshot({ path, fullPage: true });
  console.log(`✓ ${path}`);
  await context.close();
}

async function shot(page: Page, name: string): Promise<void> {
  const path = join(outDir, name);
  await page.screenshot({ path, fullPage: true });
  console.log(`✓ ${path}`);
}

// Landing, both widths.
await phone(`${baseUrl}/`, (page) => shot(page, "00-landing-390.png"));
await desktop("00-landing-1440.png", `${baseUrl}/`);

// Form screens at phone width: real taps, real geolocation.
await phone(formUrl, async (page) => {
  await page.getByTestId("name-input").fill("Priya");
  await page.getByTestId("diet-pescatarian").click();
  await page.getByTestId("diet-gluten-free").click();
  await page.waitForTimeout(250);
  await shot(page, "01-you-390.png");

  await page.getByTestId("next").click();
  await page.getByTestId("cuisine-deck").waitFor();
  await page.getByTestId("verdict-love").click();
  await page.waitForTimeout(200);
  await page.getByTestId("verdict-fine").click();
  await page.waitForTimeout(200);
  await page.getByTestId("verdict-nope").click();
  // Let the exit/enter spring settle so the card is not caught mid-drag.
  await page.waitForTimeout(900);
  await shot(page, "02-cuisine-390.png");

  await page.getByTestId("next").click();
  await page.getByTestId("budget-3").click();
  await page.getByTestId("vibe-lively").click();
  await page.getByTestId("vibe-date-night").click();
  await page.waitForTimeout(250);
  await shot(page, "03-budget-390.png");

  await page.getByTestId("next").click();
  await page.getByTestId("use-location").click();
  await page.getByTestId("travel-35").click();
  await page.waitForTimeout(500);
  await shot(page, "04-where-390.png");
});

// The board, both widths.
await desktop("05-board-1440.png", boardUrl);
await phone(boardUrl, (page) => shot(page, "05-board-390.png"));

await browser.close();
console.log("done");
