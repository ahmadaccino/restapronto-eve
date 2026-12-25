import type { FindSpotsInput, FindSpotsOutput, FindSpotsResult, SpotOrigin } from "@rp/ranker";
import type { ToolUIPart, UIDataTypes, UIMessage } from "ai";

/** Mirrors `chatTools` in `apps/agent/lib/chat.ts`; the shapes live in the ranker. */
export type ChatTools = {
  findSpotsBetween: { input: FindSpotsInput; output: FindSpotsOutput };
};

export interface ChatMetadata {
  /** On questions: who wrote it. Missing on one this browser just sent. */
  senderId?: string;
  senderName?: string;
  /** On answers: the question it belongs to. */
  replyTo?: string;
}

export type ChatMessage = UIMessage<ChatMetadata, UIDataTypes, ChatTools>;

export interface Participant {
  id: string;
  name: string | null;
  role: "creator" | "member";
  joinedAt: string;
}

/** Mirrors `PublicSession` in `apps/agent/lib/chat-sessions.ts`. */
export interface SharedChat {
  id: string;
  creatorId: string;
  participants: Participant[];
  messages: ChatMessage[];
  /** Questions still being answered, whoever asked. */
  pending: { messageId: string; participantId: string; stopping?: boolean }[];
  hasOtherParticipantMessage: boolean;
  version: number;
}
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
