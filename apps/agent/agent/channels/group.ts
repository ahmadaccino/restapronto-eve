import { createMemoryState } from "@chat-adapter/state-memory";
import type { Message, Thread } from "chat";
import { chatSdkChannel } from "eve/channels/chat-sdk";
import { adapters, primaryAdapterName, SEND_BLUE_CONFIGURED } from "../../lib/adapters.js";
import { chatThreadId } from "../../lib/transport.js";

/**
 * The group-chat surface.
 *
 * Sendblue is the real one: it speaks iMessage, and the webhook lives at
 * `/eve/v1/sendblue`. The console adapter is always registered too, so the same
 * code path is provable locally with no provider and no chance of a stray text.
 *
 * Sendblue-specific facts that shaped this file:
 *   - there is **no webhook when the bot is added to a group**, so the intro has
 *     to fire on the group's first message. That is exactly what
 *     `onNewMention` does for a new inbound thread: `isMention` is true for every
 *     inbound message, and the first one subscribes the thread.
 *   - there are no inbound tapbacks, so votes are numbered replies or the web
 *     form; nothing here waits for a reaction.
 *   - messages cannot be edited, so `streaming: false` posts each reply once.
 */
export const { bot, channel, send } = chatSdkChannel({
  userName: "restapronto",
  adapters: adapters as never,
  state: createMemoryState(),
  streaming: false,
});

function groupSizeFrom(message: Message): number | undefined {
  const raw = message.raw as { participants?: string[]; group_id?: string } | undefined;
  if (!raw?.participants || raw.participants.length === 0) return undefined;
  // One participant is the bot's own line; the rest are the people at the table.
  return Math.max(1, raw.participants.length - 1);
}

async function rememberThread(thread: Thread, message: Message): Promise<void> {
  // The workflow needs two things the model cannot reliably see: how many people
  // are in this group, and which adapter to answer on.
  const { saveThreadMeta } = await import("../../lib/rounds-store.js");
  const threadId = chatThreadId(thread.id);
  await saveThreadMeta(threadId, {
    participants: groupSizeFrom(message),
    adapterName: threadId.split(":")[0] ?? primaryAdapterName(),
    updatedAt: new Date().toISOString(),
  });
}

bot.onNewMention(async (thread: Thread, message: Message) => {
  await thread.subscribe();
  await rememberThread(thread, message);
  await send(message.text, {
    thread,
    idempotencyKey: message.id,
    title: `Dinner poll ${thread.id}`,
  });
});

bot.onSubscribedMessage(async (thread: Thread, message: Message) => {
  await rememberThread(thread, message);
  await send(message.text, {
    thread,
    idempotencyKey: message.id,
  });
});

console.log(
  `[channels] group surface ready — primary adapter: ${primaryAdapterName()}${
    SEND_BLUE_CONFIGURED ? "" : " (console; send no real messages)"
  }`,
);

export default channel;
