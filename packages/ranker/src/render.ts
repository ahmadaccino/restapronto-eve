import { roundMinutes } from "./minutes.js";
import type { RankResult, RankedRestaurant } from "./types.js";

/**
 * A listing heuristic is not a review score, and printing `4.2★` for one would
 * be a lie. Estimated ratings are labelled; real listing ratings keep the star.
 */
export function ratingLabel(entry: { rating: number; ratingSource?: "listing" | "osm-heuristic" }): string {
  if (entry.ratingSource === "osm-heuristic") return `${entry.rating.toFixed(1)}/5 est.`;
  return `${entry.rating.toFixed(1)}★`;
}

function priceLabel(entry: RankedRestaurant): string {
  const dollars = "$".repeat(entry.price);
  return entry.priceSource === "menu" ? dollars : `${dollars}~`;
}

const BAR = "─".repeat(64);

/** Plain-text rendering, shared by the CLI and the agent's chat reply. */
export function renderRankResult(result: RankResult, options: { width?: number } = {}): string {
  const lines: string[] = [];
  lines.push(BAR);
  lines.push(`Fair midpoint: ${result.midpoint.lat.toFixed(5)}, ${result.midpoint.lng.toFixed(5)} (${result.midpoint.label})`);
  lines.push(
    `Worst one-way trip to midpoint: ${formatMinutes(result.midpoint.maxMinutes)} · router: ${result.meta.router}${
      result.meta.routerNote ? ` (${result.meta.routerNote})` : ""
    }`,
  );
  lines.push(
    `${result.meta.candidatesOut}/${result.meta.candidatesIn} candidates survived the hard filters for ${result.meta.people} people`,
  );
  lines.push(BAR);

  for (const bucket of result.tiers) {
    lines.push("");
    lines.push(`${bucket.tier} TIER${bucket.entries.length === 0 ? " (empty)" : ""}`);
    for (const entry of bucket.entries) {
      lines.push(
        `  ${entry.name} — ${entry.cuisines.join("/")} · ${priceLabel(entry)} · ${ratingLabel(entry)} · group ${entry.groupScore} (mean ${entry.meanScore}, min ${entry.minScore})`,
      );
      if (entry.groupReason) lines.push(`    ${entry.groupReason}`);
      if (entry.conflictTolerated) lines.push(`    tolerated conflict: ${entry.conflictTolerated}`);
      if (entry.diversityAdjusted) lines.push("    (moved down for cuisine/price variety)");
      for (const person of entry.people) {
        lines.push(`    · ${person.name} ${person.score.toFixed(0)}/100 — ${person.reason}`);
      }
    }
  }

  if (result.stretch.length > 0) {
    lines.push("");
    lines.push("STRETCH (over the group's budget, shown because the shortlist is thin)");
    for (const entry of result.stretch) {
      lines.push(
        `  ${entry.name} — ${entry.cuisines.join("/")} · ${priceLabel(entry)} · ${ratingLabel(entry)} · group ${entry.groupScore}`,
      );
      if (entry.stretchReason) lines.push(`    ${entry.stretchReason}`);
      for (const person of entry.people) {
        lines.push(`    · ${person.name} ${person.score.toFixed(0)}/100 — ${person.reason}`);
      }
    }
  }

  if (result.rejected.length > 0) {
    lines.push("");
    lines.push("REJECTED");
    const shown = result.rejected.slice(0, options.width ?? 10);
    for (const item of shown) {
      lines.push(`  ${item.name}: ${item.reasons.slice(0, 2).join("; ")}`);
    }
    if (result.rejected.length > shown.length) {
      lines.push(`  …and ${result.rejected.length - shown.length} more`);
    }
  }

  return lines.join("\n");
}

export function formatMinutes(value: number): string {
  if (!Number.isFinite(value)) return "no route";
  if (value < 1) return "<1 min";
  return `${roundMinutes(value)} min`;
}

/** Compact version for a chat message, where long lines get clipped by the client. */
export function renderChatSummary(result: RankResult, limitPerTier = 2): string {
  const parts: string[] = [];
  parts.push(
    `midpoint set at ${result.midpoint.lat.toFixed(4)}, ${result.midpoint.lng.toFixed(4)}, worst trip ${formatMinutes(result.midpoint.maxMinutes)}.`,
  );
  for (const bucket of result.tiers) {
    const entries = bucket.entries.slice(0, limitPerTier);
    if (entries.length === 0) continue;
    parts.push(`${bucket.tier}: ${entries.map((e) => `${e.name} (${"$".repeat(e.price)}, ${e.groupScore})`).join(", ")}`);
  }
  if (result.stretch.length > 0) {
    parts.push(
      `stretch: ${result.stretch.map((e) => `${e.name} (${"$".repeat(e.price)}, over budget)`).join(", ")}`,
    );
  }
  return parts.join("\n");
}

// Keep each chat message under iMessage's practical single-bubble length.
const CHAT_CHUNK_CHARS = 700;

/** iMessage renders long single messages badly; split the report into chunks. */
export function splitForChat(text: string, maxChars = CHAT_CHUNK_CHARS): string[] {
  const lines = text.split("\n");
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    if (current.length > 0 && current.length + line.length + 1 > maxChars) {
      chunks.push(current);
      current = line;
    } else {
      current = current.length === 0 ? line : `${current}\n${line}`;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * The message a group actually reads: tiers, then one line per person for the
 * top pick, because "why" is the part that ends the argument.
 *
 * Chat text, so it follows the bot's voice: lowercase, no em or en dashes.
 */
export function renderChatReport(result: RankResult, limitPerTier = 3): string {
  const parts = [renderChatSummary(result, limitPerTier)];
  const top = result.tiers.flatMap((tier) => tier.entries)[0];
  if (top) {
    parts.push("");
    parts.push(`why ${top.name}:`);
    for (const person of top.people) {
      parts.push(`· ${person.name}: ${person.reason}`);
    }
  } else if (result.stretch[0]) {
    parts.push("");
    parts.push(
      `nothing fits every rule. closest stretch: ${result.stretch[0].name}: ${result.stretch[0].stretchReason}`,
    );
  }
  return parts.join("\n");
}
