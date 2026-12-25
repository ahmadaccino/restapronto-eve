import type { FindSpotsInput, FindSpotsOutput, FindSpotsResult, SpotOrigin } from "@rp/ranker";
import type { ToolUIPart, UIDataTypes, UIMessage } from "ai";

/** Mirrors `chatTools` in `apps/agent/lib/chat.ts`; the shapes live in the ranker. */
export type ChatTools = {
  findSpotsBetween: { input: FindSpotsInput; output: FindSpotsOutput };
};

export type ChatMessage = UIMessage<never, UIDataTypes, ChatTools>;
export type FindSpotsPart = ToolUIPart<ChatTools>;

/** The finished shortlist in a tool part, or undefined while it is still working. */
export function finishedResult(part: FindSpotsPart): FindSpotsResult | undefined {
  return part.state === "output-available" && part.output.status === "done" ? part.output : undefined;
}

/** "Frankfort, IL" to "Frankfort". */
export function townName(place: string): string {
  return place.split(",")[0].trim();
}

export function originLabel(origin: SpotOrigin): string {
  return `${origin.label} · ${townName(origin.query)}`;
}

export function directionsUrl(spot: { name: string; address: string }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${spot.name}, ${spot.address}`)}`;
}
