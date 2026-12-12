import { readFile } from "node:fs/promises";
import { env } from "./env.js";

export interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  edited: boolean;
  at: string;
}

/** Reads the console adapter's append-only log, last write per message id wins. */
export async function readTranscript(): Promise<TranscriptLine[]> {
  const dir = env.RP_STATE_DIR;
  if (!dir) return [];
  let text: string;
  try {
    text = await readFile(`${dir}/transcript.jsonl`, "utf8");
  } catch {
    // No transcript yet, or none readable on this host (e.g. a read-only
    // deployment filesystem). An empty transcript is the honest answer.
    return [];
  }
  const byId = new Map<string, TranscriptLine>();
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    try {
      const parsed = JSON.parse(line) as TranscriptLine;
      byId.set(parsed.id, parsed);
    } catch {
      // A torn final line from a killed process is not worth failing over.
    }
  }
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}
