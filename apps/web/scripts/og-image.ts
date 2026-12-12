/**
 * Renders `public/og.png` — the 1200×630 card every link preview shows.
 *
 * Satori (Next's `ImageResponse`) only takes TTF/OTF/WOFF, and the brand ships
 * Outfit as a variable WOFF2, so the card is drawn in a real browser instead:
 * one HTML page in the page's own type and colours, screenshotted at 2× and
 * scaled down to exactly 1200×630.
 *
 * Run it after changing the copy or the brand colour:
 *
 *   bun run --filter web og:image
 */
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const WIDTH = 1200;
const HEIGHT = 630;
const SCALE = 2;

const root = join(import.meta.dir, "..");
const fontPath = join(root, "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2");

const font = (await readFile(fontPath)).toString("base64");

/** Brand tokens, copied from `app/globals.css` (`:root`). */
const ink = "#000";
const accent = "#de1f9c";
const muted = "rgb(0 0 0 / 0.55)";

const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      @font-face {
        font-family: "Outfit";
        font-style: normal;
        font-weight: 100 900;
        src: url(data:font/woff2;base64,${font}) format("woff2");
      }
      * { box-sizing: border-box; margin: 0; }
      html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
      body {
        position: relative;
        overflow: hidden;
        background: #fff;
        color: ${ink};
        font-family: "Outfit", system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
        text-rendering: geometricPrecision;
      }
      /* The warm aura the landing page opens with, kept to one corner. */
      .glow {
        position: absolute;
        top: -260px;
        right: -200px;
        width: 760px;
        height: 760px;
        border-radius: 999px;
        background: radial-gradient(
          closest-side,
          rgb(249 101 27 / 0.18),
          rgb(238 111 182 / 0.1) 58%,
          rgb(255 255 255 / 0) 80%
        );
      }
      .frame {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 62px 68px 58px;
      }
      .row { display: flex; align-items: center; justify-content: space-between; }
      .mark { font-size: 34px; font-weight: 700; letter-spacing: -1.5px; }
      .mark .dot { color: ${accent}; }
      .pill {
        border: 1px solid rgb(0 0 0 / 0.12);
        border-radius: 999px;
        padding: 10px 18px 11px;
        font-size: 17px;
        font-weight: 600;
        letter-spacing: 0.01em;
        color: rgb(0 0 0 / 0.5);
      }
      h1 {
        font-size: 106px;
        font-weight: 700;
        line-height: 0.92;
        letter-spacing: -4.4px;
      }
      h1 .accent {
        background-image: linear-gradient(166.14deg, #ff9a52 0, #ee6fb6 100%);
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
      }
      h1 .stop { color: ${accent}; }
      .sub {
        margin-top: 26px;
        max-width: 700px;
        font-size: 25px;
        font-weight: 450;
        line-height: 1.36;
        color: ${muted};
      }
      .tags { display: flex; gap: 10px; }
      .tag {
        border-radius: 999px;
        background: #fff4ec;
        color: #a33c07;
        padding: 11px 18px 12px;
        font-size: 16px;
        font-weight: 600;
      }
      .url { font-size: 17px; font-weight: 600; color: rgb(0 0 0 / 0.35); }
    </style>
  </head>
  <body>
    <div class="glow"></div>
    <div class="frame">
      <div class="row">
        <div class="mark">restapronto<span class="dot">.</span></div>
        <div class="pill">in your group chat · no app</div>
      </div>
      <div>
        <h1>
          Group dinner.<br />
          Finally <span class="accent">decided</span><span class="stop">.</span>
        </h1>
        <p class="sub">
          One tap each — cravings, diet, budget. Then real restaurants that work
          for every single person in the chat.
        </p>
      </div>
      <div class="row">
        <div class="tags">
          <span class="tag">diets are hard limits</span>
          <span class="tag">budgets respected</span>
          <span class="tag">travel kept fair</span>
        </div>
        <div class="url">restapronto.com</div>
      </div>
    </div>
  </body>
</html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: SCALE,
  });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const large = await page.screenshot({ type: "png", scale: "device" });

  // Scale 2× down to the exact card size, so the file is 1200×630 rather than
  // 2400×1260 — crawlers crop, and the declared size should be the real one.
  const fit = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });
  await fit.setContent(
    `<style>html,body{margin:0;width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden}
     img{display:block;width:${WIDTH}px;height:${HEIGHT}px}</style>
     <img src="data:image/png;base64,${large.toString("base64")}" />`,
    { waitUntil: "load" },
  );
  const png = await fit.screenshot({ type: "png" });

  await writeFile(join(root, "public/og.png"), png);
  console.log(`public/og.png — ${WIDTH}×${HEIGHT}, ${(png.length / 1024).toFixed(1)} KB`);
} finally {
  await browser.close();
}
