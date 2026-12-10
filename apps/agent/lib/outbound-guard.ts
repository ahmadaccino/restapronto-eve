import type { Adapter, AdapterPostableMessage, Message } from "chat";
import { markdownToPlainText, stringifyMarkdown } from "chat";

/**
 * Keeps the framework's internal diagnostics off people's phones.
 *
 * eve posts a notice into the thread when a turn fails or when a finished reply
 * cannot be delivered, for example:
 *
 *   "I finished, but couldn't deliver my answer in this chat (error id ...)."
 *   "I hit an error while handling your request ... Error id: ..."
 *   "This session could not recover from an error ... Error id: ..."
 *
 * That is operator information, not something a person at a dinner table should
 * receive as an iMessage. The adapter wrapper below drops those messages before
 * they reach the provider and logs them instead, keeping the error id in the
 * runtime logs (and in Vercel's function logs) where an operator can find it.
 *
 * It filters only the framework's fixed notice shapes; a model-written apology
 * is still delivered.
 */

const INTERNAL_NOTICE_PATTERNS: RegExp[] = [
  /^I finished, but couldn't deliver my answer in /i,
  /^I hit an error while handling your request\b/i,
  /^This session could not recover from an error\b/i,
];

export function isInternalNotice(text: string): boolean {
  const trimmed = text.trim();
  return INTERNAL_NOTICE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function messageText(message: AdapterPostableMessage): string {
  if (typeof message === "string") return message;
  if ("raw" in message && typeof message.raw === "string") return message.raw;
  if ("markdown" in message && typeof message.markdown === "string") {
    return markdownToPlainText(message.markdown);
  }
  if ("ast" in message) return markdownToPlainText(stringifyMarkdown(message.ast));
  return "";
}

/** Logs the diagnostic with its error id; never re-throws. */
function logSuppressed(adapterName: string, text: string): void {
  const errorId = /error id[ `]*([a-z0-9_-]+)/i.exec(text)?.[1];
  console.warn(
    `[outbound] suppressed internal notice on ${adapterName}${errorId ? ` (error id ${errorId})` : ""}: ${text}`,
  );
}

/**
 * Wraps an adapter so `postMessage` drops eve's internal failure notices.
 *
 * The drop returns a synthetic message id: callers of a notice (eve's delivery
 * failure path) discard the result, and no provider call is made.
 */
export function guardInternalNotices(adapter: Adapter, adapterName: string): Adapter {
  const original = adapter.postMessage.bind(adapter);
  const postMessage: Adapter["postMessage"] = async (threadId, message) => {
    const text = messageText(message);
    if (text && isInternalNotice(text)) {
      logSuppressed(adapterName, text);
      return {
        id: `suppressed_${Date.now().toString(36)}`,
        threadId,
        text,
        raw: { suppressed: true },
      } as unknown as Message;
    }
    return original(threadId, message);
  };

  // A proxy, not a copy: adapter instances carry private state, so every other
  // method has to run against the real object.
  return new Proxy(adapter, {
    get(target, property, receiver) {
      if (property === "postMessage") return postMessage;
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
