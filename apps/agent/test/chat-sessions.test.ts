import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleChat, type ChatMessage } from "../lib/chat.js";
import {
  cleanName,
  createSession,
  finishAnswer,
  getSession,
  joinSession,
  modelHistory,
  publicSession,
  renameParticipant,
  startAnswer,
  stopAnswer,
  type ChatSession,
} from "../lib/chat-sessions.js";
import { getStateStore, resetStateStoreForTests } from "../lib/state-store.js";

beforeEach(() => {
  process.env.RP_STATE_DIR = `${process.env.TMPDIR ?? "/tmp"}/rp-chat-test-${crypto.randomUUID()}`;
  resetStateStoreForTests();
});

afterEach(() => {
  delete process.env.RP_STATE_DIR;
  delete process.env.BLOB_STORE_ID;
  vi.doUnmock("@vercel/blob");
  resetStateStoreForTests();
});

async function stored(id: string): Promise<ChatSession> {
  const session = await getSession(id);
  if (!session) throw new Error("no session");
  return session;
}

const view = async (id: string) => publicSession(await stored(id));

function reply(id: string, text: string): ChatMessage {
  return { id, role: "assistant", parts: [{ type: "text", text }] };
}

async function startChat() {
  const { id, participantId, creatorToken } = await createSession();
  const creator = { participantId, token: creatorToken };
  const { runId } = await startAnswer(id, creator, { id: "m1", text: "im in frankfort" });
  await finishAnswer(id, runId, reply("a1", "Try Haraz."));
  return { id, creator };
}

async function join(id: string, name: string) {
  const { participantId, participantToken } = await joinSession(id, name);
  return { participantId, token: participantToken };
}

describe("shared chat sessions", () => {
  it("creates a chat that starts with one unnamed creator", async () => {
    const { id } = await createSession();
    expect(id).toMatch(/^cht_[0-9a-f]{24}$/);
    expect(await view(id)).toMatchObject({
      participants: [{ name: null, role: "creator" }],
      messages: [],
      hasOtherParticipantMessage: false,
    });
  });

  it("never stores a token or shows a trace of one", async () => {
    const { id, creator } = await startChat();
    const sam = await join(id, "Sam");
    const onDisk = JSON.stringify(await stored(id));
    const shown = JSON.stringify(await view(id));
    for (const { token } of [creator, sam]) {
      expect(onDisk).not.toContain(token);
      expect(shown).not.toContain(token);
    }
    expect(shown.toLowerCase()).not.toContain("token");
    expect(shown).not.toContain("runId");
  });

  it("does not look up ids it could not have issued", async () => {
    expect(await getSession("../rounds/grp_a")).toBeUndefined();
    expect(await getSession("cht_missing")).toBeUndefined();
    await expect(joinSession(`cht_${"0".repeat(24)}`, "Sam")).rejects.toMatchObject({ status: 404 });
  });

  it("keeps a joiner's message and flags it only once it is sent", async () => {
    const { id } = await startChat();
    const sam = await join(id, "  Sam ");
    expect((await view(id)).hasOtherParticipantMessage).toBe(false);
    await startAnswer(id, sam, { id: "m2", text: "closer to elmhurst" });
    const session = await view(id);
    expect(session.hasOtherParticipantMessage).toBe(true);
    expect(session.messages.at(-1)).toMatchObject({
      role: "user",
      metadata: { senderId: sam.participantId, senderName: "Sam" },
      parts: [{ type: "text", text: "closer to elmhurst" }],
    });
    expect(session.pending).toMatchObject([{ messageId: "m2", participantId: sam.participantId }]);
  });

  it("shows the creator's new name on messages sent before they gave it", async () => {
    const { id, creator } = await startChat();
    expect((await view(id)).messages[0].metadata?.senderName).toBeUndefined();
    await renameParticipant(id, creator, "Ahmad");
    expect((await view(id)).messages[0].metadata?.senderName).toBe("Ahmad");
  });

  it("rejects wrong tokens, borrowed ids and empty names", async () => {
    const { id, creator } = await startChat();
    const sam = await join(id, "Sam");
    const forged = { participantId: creator.participantId, token: sam.token };
    await expect(renameParticipant(id, forged, "Mallory")).rejects.toMatchObject({ status: 403 });
    await expect(startAnswer(id, forged, { id: "m9", text: "hi" })).rejects.toMatchObject({ status: 403 });
    await expect(stopAnswer(id, { participantId: "p_none", token: "x" })).rejects.toMatchObject({ status: 403 });
    await expect(startAnswer(id, sam, { id: "m1", text: "not mine" })).rejects.toMatchObject({ status: 400 });
    await expect(renameParticipant(id, creator, " [] ")).rejects.toMatchObject({ status: 400 });
    expect((await view(id)).participants[0].name).toBeNull();
  });

  it("loses nothing when people write at the same moment", async () => {
    const { id, creator } = await startChat();
    const sam = await join(id, "Sam");
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        startAnswer(id, index % 2 ? sam : creator, { id: `c${index}`, text: `message ${index}` }),
      ),
    );
    expect((await stored(id)).messages).toHaveLength(14);
  });

  it("files an answer under its question even when others wrote meanwhile", async () => {
    const { id, creator } = await startChat();
    const sam = await join(id, "Sam");
    const first = await startAnswer(id, creator, { id: "m2", text: "open late" });
    const second = await startAnswer(id, sam, { id: "m3", text: "closer to me" });
    await finishAnswer(id, second.runId, reply("a3", "for m3"));
    await finishAnswer(id, first.runId, reply("a2", "for m2"));
    const session = await view(id);
    expect(session.messages.map((message) => message.id)).toEqual(["m1", "a1", "m2", "a2", "m3", "a3"]);
    expect(session.pending).toEqual([]);
  });

  it("lets a retry replace the run before it without repeating the question", async () => {
    const { id, creator } = await startChat();
    const first = await startAnswer(id, creator, { id: "m2", text: "open late" });
    const retry = await startAnswer(id, creator, { id: "m2", text: "open late" });
    await finishAnswer(id, first.runId, reply("late", "from the old run"));
    await finishAnswer(id, retry.runId, reply("a2", "from the retry"));
    expect((await stored(id)).messages.map((message) => message.id)).toEqual(["m1", "a1", "m2", "a2"]);
  });
});

describe("modelHistory", () => {
  it("adds writers only once they matter", async () => {
    const { id, creator } = await startChat();
    const texts = async (messageId: string) =>
      modelHistory(await stored(id), messageId).map((message) =>
        message.parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
      );
    expect(await texts("m1")).toEqual(["im in frankfort"]);
    await startAnswer(id, await join(id, "Sam"), { id: "m2", text: "closer to me" });
    expect(await texts("m2")).toEqual(["[Host]: im in frankfort", "Try Haraz.", "[Sam]: closer to me"]);
    await renameParticipant(id, creator, "Ahmad");
    expect((await texts("m2"))[0]).toBe("[Ahmad]: im in frankfort");
  });

  it("puts names on the labels of earlier searches", async () => {
    const { id, creator } = await startChat();
    const { runId } = await startAnswer(id, creator, { id: "m2", text: "yemeni coffee" });
    const input = { query: "Yemeni coffee", leanToward: "You", origins: [{ label: "You", location: "Frankfort, IL" }] };
    await finishAnswer(id, runId, {
      id: "a2",
      role: "assistant",
      parts: [{ type: "tool-findSpotsBetween", toolCallId: "c1", state: "input-available", input }],
    });
    await startAnswer(id, creator, { id: "m3", text: "open late" });
    const search = async (messageId: string) =>
      JSON.stringify(modelHistory(await stored(id), messageId).find((message) => message.id === "a2"));
    expect(await search("m3")).toContain('"label":"You"');
    await startAnswer(id, await join(id, "Sam"), { id: "m4", text: "closer to me" });
    expect(await search("m4")).toContain('"label":"Host"');
    await renameParticipant(id, creator, "Ahmad");
    const named = await search("m4");
    expect(named).toContain('"label":"Ahmad"');
    expect(named).toContain('"leanToward":"Ahmad"');
    expect(named).not.toContain('"You"');
  });

  it("keeps a name from posing as another speaker", () => {
    expect(cleanName("Sam]: hi\n[Ahmad")).toBe("Sam : hi Ahmad");
    expect(cleanName("x".repeat(80))).toHaveLength(30);
  });
});

describe("handleChat", () => {
  function modelSaying(text: string, chunkDelayInMs = 0) {
    return new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        const stream = simulateReadableStream({
          chunkDelayInMs,
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            { type: "text-start" as const, id: "t" },
            ...text.split(/(?<= )/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
            { type: "text-end" as const, id: "t" },
            {
              type: "finish" as const,
              finishReason: { unified: "stop" as const, raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 1, text: 1, reasoning: undefined },
              },
            },
          ],
        });
        abortSignal?.throwIfAborted();
        return { stream };
      },
    });
  }

  async function ask(id: string, who: { participantId: string; token: string }, model: MockLanguageModelV4) {
    const background: Promise<unknown>[] = [];
    const response = await handleChat(
      { sessionId: id, ...who, message: { id: "m2", text: "open late" } },
      (task) => void background.push(task),
      model,
    );
    return { response, background };
  }

  it("shows the question at once and keeps the answer when the browser leaves", async () => {
    const { id, creator } = await startChat();
    const { response, background } = await ask(id, creator, modelSaying("Haraz is open late.", 20));
    expect((await view(id)).messages.at(-1)?.id).toBe("m2");
    await response.body?.cancel();
    await Promise.all(background);
    const session = await view(id);
    expect(session.messages.at(-1)).toMatchObject({
      role: "assistant",
      metadata: { replyTo: "m2" },
      parts: expect.arrayContaining([expect.objectContaining({ type: "text", text: "Haraz is open late." })]),
    });
    expect(session.pending).toEqual([]);
  });

  it("stops when the person who asked says so", async () => {
    const { id, creator } = await startChat();
    const words = Array.from({ length: 100 }, (_, index) => `w${index} `).join("");
    const { background } = await ask(id, creator, modelSaying(words, 100));
    await stopAnswer(id, creator);
    await Promise.all(background);
    const session = await view(id);
    expect(session.pending).toEqual([]);
    expect(JSON.stringify(session.messages)).not.toContain("w99");
  });

  it("tells the model who is talking", async () => {
    const { id } = await startChat();
    const model = modelSaying("ok");
    const { background } = await ask(id, await join(id, "Sam"), model);
    await Promise.all(background);
    const prompt = JSON.stringify(model.doStreamCalls[0].prompt);
    expect(prompt).toContain("[Sam]: open late");
    expect(prompt).toContain("Several people share this chat");
  });
});

describe("blob store updates", () => {
  it("takes the newer document and tries again when someone wrote first", async () => {
    class BlobPreconditionFailedError extends Error {}
    let document = { value: 1, etag: 1 };
    let interrupted = false;
    vi.doMock("@vercel/blob", () => ({
      BlobPreconditionFailedError,
      get: async () => ({
        stream: new Response(JSON.stringify({ count: document.value })).body,
        blob: { etag: `W/"${document.etag}"` },
      }),
      put: async (_path: string, body: string, options: { ifMatch: string }) => {
        if (!interrupted) {
          interrupted = true;
          document = { value: 10, etag: 2 };
        }
        if (options.ifMatch !== `"${document.etag}"`) throw new BlobPreconditionFailedError();
        document = { value: (JSON.parse(body) as { count: number }).count, etag: document.etag + 1 };
      },
    }));
    process.env.BLOB_STORE_ID = "store_test";
    resetStateStoreForTests();
    const updated = await getStateStore().update<{ count: number }>("k", ({ count }) => ({ count: count + 1 }));
    expect(updated).toEqual({ count: 11 });
    expect(document.value).toBe(11);
  });
});
