import { adapterFor, consoleAdapter, primaryAdapterName, SEND_BLUE_CONFIGURED } from "./adapters.js";

export interface PostTarget {
  threadId: string;
  adapterName: string;
}

/**
 * eve hands a workflow the channel's `continuationToken`, prefixed with the
 * channel kind (`group:sendblue:sendblue:...`). The Chat SDK adapter knows the
 * thread as `sendblue:...`, so strip only the channel prefix — posting to the
 * prefixed id lands in a thread nobody is reading.
 */
export function chatThreadId(continuationToken: string): string {
  const known = ["console", "sendblue"];
  if (known.some((name) => continuationToken.startsWith(`${name}:`))) return continuationToken;
  const colon = continuationToken.indexOf(":");
  if (colon === -1) return continuationToken;
  const rest = continuationToken.slice(colon + 1);
  return known.some((name) => rest.startsWith(`${name}:`)) ? rest : continuationToken;
}

/** Picks the adapter that owns a thread when a workflow only knows the token. */
export function adapterNameFromToken(continuationToken: string): string {
  const threadId = chatThreadId(continuationToken);
  return threadId.split(":")[0] ?? primaryAdapterName();
}

/**
 * Posts a plain message with no agent turn.
 *
 * `ctx.to(channel, target).send(...)` would start or resume an eve session, which
 * is the wrong shape for "the bot says one thing": it would run the model again.
 * Posting through the Chat SDK adapter is what a platform integration does
 * underneath, so this does that directly.
 */
export async function postToThread(target: PostTarget, text: string): Promise<void> {
  const adapter = adapterFor(target.adapterName);
  await adapter.postMessage(chatThreadId(target.threadId), { markdown: text });
}

export function transcript() {
  return consoleAdapter.transcript();
}

export function clearTranscript(): void {
  consoleAdapter.clear();
}

export { primaryAdapterName, SEND_BLUE_CONFIGURED };
