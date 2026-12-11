import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "./env.js";

export interface TranscriptLine {
  id: string;
  threadId: string;
  text: string;
  edited: boolean;
  at: string;
}

/** Reads the console adapter's append-only log, last write per message id wins. */
export function readTranscript(): TranscriptLine[] {
  const dir = env.RP_STATE_DIR;
  if (!dir) return [];
  const path = join(dir, "transcript.jsonl");
  if (!existsSync(path)) return [];
  const byId = new Map<string, TranscriptLine>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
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
