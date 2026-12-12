import { appendFile, mkdir } from "node:fs/promises";
import type {
  Adapter,
  AdapterPostableMessage,
  ChatInstance,
  FormattedContent,
  RawMessage,
  ThreadInfo,
} from "chat";
import { Message, markdownToPlainText, stringifyMarkdown } from "chat";
import { env } from "./env.js";

export interface ConsoleMessage {
  id: string;
  threadId: string;
  text: string;
  edited: boolean;
  at: string;
}

/**
 * A real Chat SDK `Adapter` that prints to a transcript instead of a platform.
 *
 * It exists so `chatSdkChannel` can be exercised end to end with no provider
 * credentials and no chance of sending a real message. Every method either
 * records locally or throws `NotImplementedError`-shaped errors, which eve's
 * Chat SDK channel degrades around (no typing indicator, no reactions).
 *
 * Every post is also appended to `RP_STATE_DIR/transcript.jsonl`, so a message a
 * workflow posts survives a process restart and can be checked afterwards.
 */
export function createConsoleAdapter(options: { userName?: string } = {}) {
  const userName = options.userName ?? "restapronto";
  const messages = new Map<string, ConsoleMessage>();
  let sequence = 0;
  let chat: ChatInstance | undefined;

  // Chat SDK dedupes inbound messages by adapter + message id across threads and
  // across processes for a TTL, so ids must be unique per run. A plain counter
  // restarts at 1 in every new process, and eve's local world remembers the
  // recent keys — which silently drops the first message of a fresh run.
  const runId = crypto.randomUUID().slice(0, 8);
  const nextId = () => `msg_${runId}_${(sequence += 1).toString().padStart(4, "0")}`;
  const now = () => new Date().toISOString();
  const record = async (message: ConsoleMessage) => {
    const dir = env.RP_STATE_DIR;
    if (!dir) return;
    const path = `${dir}/transcript.jsonl`;
    // Append, not overwrite: the log is what a restart reads back. `appendFile`
    // works under Node and Bun, and a write failure must never take down a post.
    try {
      await mkdir(dir, { recursive: true });
      await appendFile(path, `${JSON.stringify(message)}\n`);
    } catch {
      // The transcript is a local debugging aid; a read-only or missing
      // directory must not break a message that the Chat SDK already accepted.
    }
  };

  const toText = (message: AdapterPostableMessage): string => {
    if (typeof message === "string") return message;
    if ("raw" in message && typeof message.raw === "string") return message.raw;
    if ("markdown" in message && typeof message.markdown === "string") {
      return markdownToPlainText(message.markdown);
    }
    if ("ast" in message) return markdownToPlainText(stringifyMarkdown(message.ast));
    return stringifyMarkdown(message as unknown as FormattedContent);
  };

  const adapter: Adapter = {
    name: "console",
    userName,
    botUserId: "bot_console",
    persistMessageHistory: false,
    persistThreadHistory: false,

    async initialize(instance: ChatInstance) {
      chat = instance;
    },
    async disconnect() {
      chat = undefined;
    },

    encodeThreadId(platformData: { threadId: string }) {
      return `console:${platformData.threadId}`;
    },
    decodeThreadId(threadId: string) {
      return { threadId: threadId.replace(/^console:/, "") };
    },
    channelIdFromThreadId(threadId: string) {
      return threadId;
    },
    isDM() {
      return false;
    },
    getChannelVisibility() {
      return "private";
    },

    async postMessage(threadId: string, message: AdapterPostableMessage): Promise<RawMessage> {
      const id = nextId();
      const entry: ConsoleMessage = { id, threadId, text: toText(message), edited: false, at: now() };
      messages.set(id, entry);
      await record(entry);
      console.log(`[console:${threadId}] ${entry.text}`);
      return { id, threadId, raw: { id } };
    },

    async editMessage(threadId, messageId, message) {
      const existing = messages.get(messageId);
      const text = toText(message);
      const entry: ConsoleMessage = existing
        ? { ...existing, text, edited: true, at: now() }
        : { id: messageId, threadId, text, edited: true, at: now() };
      messages.set(messageId, entry);
      await record(entry);
      console.log(`[console:${threadId}] (edit ${messageId}) ${text}`);
      return { id: messageId, threadId, raw: { id: messageId } };
    },

    async deleteMessage(_threadId, messageId) {
      messages.delete(messageId);
    },

    async startTyping(threadId) {
      console.log(`[console:${threadId}] typing…`);
    },

    async addReaction() {},
    async removeReaction() {},

    renderFormatted(content: FormattedContent) {
      return markdownToPlainText(stringifyMarkdown(content));
    },

    parseMessage(raw): Message {
      const payload = (raw ?? {}) as {
        id?: string;
        threadId?: string;
        text?: string;
        userName?: string;
        userId?: string;
      };
      const id = payload.id ?? nextId();
      const threadId = payload.threadId ?? "console:unknown";
      const text = payload.text ?? "";
      // A real `Message`, not an object literal: eve's chatSdkChannel serializes the
      // thread and calls `toJSON()` on the inbound message.
      return new Message({
        id,
        threadId,
        text,
        raw,
        author: {
          userId: payload.userId ?? "console",
          userName: payload.userName ?? "console",
          fullName: payload.userName ?? "Console",
          isBot: false,
          isMe: false,
        },
        metadata: { dateSent: new Date(), edited: false },
        // Chat SDK routes an unsubscribed thread only when the message looks like
        // a mention (or a DM). A local POST is always the bot being addressed.
        isMention: true,
        attachments: [],
        formatted: {
          type: "root",
          children: [{ type: "paragraph", children: [{ type: "text", value: text }] }],
        },
        links: [],
      }) as unknown as Message;
    },

    async fetchThread(threadId): Promise<ThreadInfo> {
      return {
        id: threadId,
        channelId: threadId,
        metadata: {},
        isDM: false,
        channelVisibility: "private",
      };
    },

    async fetchMessages(threadId) {
      return {
        messages: [...messages.values()]
          .filter((m) => m.threadId === threadId)
          .map((m) =>
            adapter.parseMessage({ id: m.id, threadId: m.threadId, text: m.text }),
          ),
      };
    },

    async handleWebhook(request: Request) {
      // The console adapter's inbound surface: a local POST that stands in for the
      // provider's webhook, so the chatSdkChannel → eve session path is exercised
      // end to end without a messaging account.
      //
      //   POST /eve/v1/console  { "threadId": "...", "text": "...", "userName": "..." }
      if (request.method !== "POST") {
        return Response.json({ ok: false, reason: "POST only" }, { status: 405 });
      }
      if (!chat) {
        return Response.json({ ok: false, reason: "adapter not initialized" }, { status: 503 });
      }

      let body: { threadId?: string; text?: string; userName?: string; userId?: string };
      try {
        body = (await request.json()) as typeof body;
      } catch {
        return Response.json({ ok: false, reason: "body must be JSON" }, { status: 400 });
      }
      if (!body.threadId || !body.text) {
        return Response.json(
          { ok: false, reason: "threadId and text are required" },
          { status: 400 },
        );
      }

      const inbound = adapter.parseMessage({
        id: nextId(),
        threadId: body.threadId,
        text: body.text,
        userName: body.userName ?? "caller",
        userId: body.userId ?? body.userName ?? "caller",
      });

      await chat.processMessage(adapter, body.threadId, inbound);
      return Response.json({ ok: true, threadId: body.threadId, messageId: inbound.id });
    },
  };

  return {
    adapter,
    /** Everything the bot has posted, newest last. Used by tests and the proof script. */
    transcript(): ConsoleMessage[] {
      return [...messages.values()].sort((a, b) => a.at.localeCompare(b.at));
    },
    clear() {
      messages.clear();
    },
    get chat() {
      return chat;
    },
  };
}
