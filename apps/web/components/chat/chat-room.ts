import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";

import type { ChatMessage, SharedChat } from "@/components/chat/types";

const POLL_MS = 3_000;
const SESSIONS = "/api/chat/sessions";

/** This browser's seat in a chat. The token is what proves it. */
interface Seat {
  participantId: string;
  token: string;
  role: "creator" | "member";
  name?: string;
}

export interface RoomState {
  id?: string;
  /** Null means not in the chat yet; undefined means not known yet. */
  me: Seat | null | undefined;
  /** Everything about the chat but its messages, which `chat` holds. */
  info?: Omit<SharedChat, "messages">;
}

const seatKey = (id: string) => `rp_chat_me_${id}`;

function readSeat(id: string): Seat | null {
  try {
    return JSON.parse(localStorage.getItem(seatKey(id)) ?? "null") as Seat | null;
  } catch {
    // Storage is blocked or the entry is damaged: join again.
    return null;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(SESSIONS + path, init);
  const text = await response.text();
  if (!response.ok) throw new Error(text);
  return JSON.parse(text) as T;
}

const send = (method: string, body?: object): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body ?? {}),
});

/** Keeps messages that did not change, so their cards and the map stay put. */
function merge(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const known = new Map(current.map((message) => [message.id, message]));
  return incoming.map((message) => {
    const local = known.get(message.id);
    return local && JSON.stringify(local.parts) === JSON.stringify(message.parts)
      ? { ...message, parts: local.parts }
      : message;
  });
}

/**
 * One shared chat as this browser sees it: the conversation, who is here, and
 * the polling that brings in what other people do.
 */
export class ChatRoom {
  readonly chat: Chat<ChatMessage>;
  private draftName = "";
  private state: RoomState;
  private readonly initialState: RoomState;
  private readonly listeners = new Set<() => void>();

  constructor(initial?: SharedChat) {
    this.state = this.initialState = initial
      ? { id: initial.id, me: undefined, info: infoOf(initial) }
      : { me: null };
    this.chat = new Chat<ChatMessage>({
      messages: initial?.messages ?? [],
      transport: new DefaultChatTransport<ChatMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: async ({ messages }) => {
          const { participantId, token } = await this.takeSeat();
          const question = messages.findLast((message) => message.role === "user");
          const text = question?.parts.map((part) => (part.type === "text" ? part.text : "")).join("") ?? "";
          return {
            body: { sessionId: this.state.id, participantId, token, message: { id: question?.id, text } },
          };
        },
      }),
    });
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = (): RoomState => this.state;
  getInitialState = (): RoomState => this.initialState;

  private set(next: Partial<RoomState>): void {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  private get busy(): boolean {
    return this.chat.status === "submitted" || this.chat.status === "streaming";
  }

  /** A name typed but not saved, for the next message to take along. */
  bringName(name: string): void {
    this.draftName = name;
  }

  /** Looks up whether this browser is already in the chat. */
  restore(): void {
    if (this.state.id && this.state.me === undefined) this.set({ me: readSeat(this.state.id) });
  }

  private sit(id: string, me: Seat): Seat {
    try {
      localStorage.setItem(seatKey(id), JSON.stringify(me));
    } catch {
      // Without storage the seat lasts as long as the page.
    }
    this.set({ id, me });
    return me;
  }

  /** Starts the chat, joins it, or saves a waiting name: whatever a message needs first. */
  private async takeSeat(): Promise<Seat> {
    const { id, me } = this.state;
    if (!id) {
      const made = await call<{ id: string; participantId: string; creatorToken: string }>("", send("POST"));
      // Same page, new address: the answer keeps streaming into it.
      window.history.replaceState(null, "", `/chat/${made.id}`);
      return this.sit(made.id, { participantId: made.participantId, token: made.creatorToken, role: "creator" });
    }
    const name = this.draftName;
    if (!me) {
      const joined = await call<{ participantId: string; participantToken: string }>(
        `/${id}/participants`,
        send("POST", { name }),
      );
      return this.sit(id, { participantId: joined.participantId, token: joined.participantToken, role: "member", name });
    }
    if (name) await this.saveName(name);
    return this.state.me ?? me;
  }

  async saveName(name: string): Promise<void> {
    const { id, me, info } = this.state;
    if (!id || !me) return;
    const { participantId, token } = me;
    const { session } = await call<{ session: SharedChat }>(
      `/${id}/participant`,
      send("PATCH", { participantId, token, name }),
    );
    this.draftName = "";
    this.sit(id, { ...me, name });
    if (info) this.set({ info: { ...info, participants: session.participants } });
  }

  /** Stops the answer here, and on the server, where it would otherwise go on. */
  async stop(): Promise<void> {
    const { id, me } = this.state;
    void this.chat.stop();
    if (!id || !me) return;
    const { participantId, token } = me;
    await call(`/${id}/stop`, send("POST", { participantId, token })).catch(() => {
      // The answer then finishes and shows up like anyone else's.
    });
  }

  /** Follows the chat until the returned function is called. */
  watch(): () => void {
    const gone = new AbortController();
    let timer = 0;
    const next = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        await this.refresh(gone.signal).catch(() => {
          // Offline or a slow agent: the next round tries again.
        });
      }
      if (gone.signal.aborted) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(next, POLL_MS);
    };
    const onVisible = () => document.visibilityState === "visible" && void next();
    document.addEventListener("visibilitychange", onVisible);
    void next();
    return () => {
      gone.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  private async refresh(signal: AbortSignal): Promise<void> {
    const { id, info } = this.state;
    const reply = await call<{ session: SharedChat } | { unchanged: true; pending: SharedChat["pending"] }>(
      `/${id}${info ? `?sinceVersion=${info.version}` : ""}`,
      { signal },
    );
    if (signal.aborted || this.busy) return;
    if ("session" in reply) this.apply(reply.session);
    // An answer whose server died expires without a new version.
    else if (info && info.pending.length !== reply.pending.length) this.set({ info: { ...info, pending: reply.pending } });
  }

  private apply(session: SharedChat): void {
    // Our stopped answer is still being filed; until then this browser knows more.
    if (session.pending.some((entry) => entry.stopping && entry.participantId === this.state.me?.participantId)) return;
    if (this.chat.status === "error") {
      // Replacing the messages would hide the failed one and its "Try again",
      // unless only the connection failed and the answer is there after all.
      const failed = this.chat.messages.findLast((message) => message.role === "user")?.id;
      const reached =
        session.pending.some((entry) => entry.messageId === failed) ||
        session.messages.some((message) => message.metadata?.replyTo === failed);
      if (!reached) return;
      this.chat.clearError();
    }
    this.chat.messages = merge(this.chat.messages, session.messages);
    this.set({ info: infoOf(session) });
  }
}

function infoOf(session: SharedChat): RoomState["info"] {
  const { id, creatorId, participants, pending, hasOtherParticipantMessage, version } = session;
  return { id, creatorId, participants, pending, hasOtherParticipantMessage, version };
}
