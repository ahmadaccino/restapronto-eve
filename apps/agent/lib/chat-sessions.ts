import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ChatMessage } from "./chat.js";
import { getStateStore } from "./state-store.js";

/**
 * Shared chats: one JSON document per chat, holding who is in it and every
 * message with its results.
 *
 * Each person proves who they are with a secret token issued once, when they
 * start or join a chat. Only its hash is stored, and `publicSession` is the only
 * shape that leaves the server.
 */
export interface Participant {
  id: string;
  /** Null until the person who started the chat gives a name. */
  name: string | null;
  role: "creator" | "member";
  joinedAt: string;
}

/** A question Restapronto is working on. */
export interface PendingAnswer {
  /** Unique per attempt, so a retry is not mistaken for the run it replaced. */
  runId: string;
  messageId: string;
  participantId: string;
  startedAt: number;
  stopping?: boolean;
}

export interface ChatSession {
  id: string;
  creatorId: string;
  participants: (Participant & { tokenHash: string })[];
  messages: ChatMessage[];
  pending: PendingAnswer[];
  /** Goes up by one with every change; viewers poll against it. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicSession {
  id: string;
  creatorId: string;
  participants: Participant[];
  messages: ChatMessage[];
  pending: Omit<PendingAnswer, "runId">[];
  hasOtherParticipantMessage: boolean;
  version: number;
  updatedAt: string;
}

export interface Credentials {
  participantId: string;
  token: string;
}

export class ChatSessionError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** An answer still pending after this long belongs to a server that died. */
export const ANSWER_TIMEOUT_MS = 115_000;
const MAX_MESSAGES = 80;
const MAX_PARTICIPANTS = 20;
const MAX_NAME = 30;

const missing = () => new ChatSessionError("this chat does not exist", 404);
const sessionKey = (id: string) => `chats/${id}`;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function newId(prefix: string, bytes: number): string {
  return `${prefix}_${randomBytes(bytes).toString("hex")}`;
}

/** Ids arrive in URLs, so anything we could not have issued never reaches storage. */
function validId(id: string): boolean {
  return /^cht_[0-9a-f]{24}$/.test(id);
}

/** One short line without the brackets that mark a speaker to the model. */
export function cleanName(name: string): string {
  const line = name.replace(/[\p{C}[\]<>{}]/gu, " ").replace(/\s+/g, " ").trim();
  return [...line].slice(0, MAX_NAME).join("").trim();
}

function requireName(name: string): string {
  const cleaned = cleanName(name);
  if (!cleaned) throw new ChatSessionError("enter a name", 400);
  return cleaned;
}

function authenticate(session: ChatSession, { participantId, token }: Credentials): Participant {
  const found = session.participants.find((participant) => participant.id === participantId);
  if (!found || !timingSafeEqual(Buffer.from(hash(token)), Buffer.from(found.tokenHash))) {
    throw new ChatSessionError("you are not in this chat", 403);
  }
  return found;
}

async function change(id: string, edit: (session: ChatSession) => Partial<ChatSession>): Promise<ChatSession> {
  if (!validId(id)) throw missing();
  const updated = await getStateStore().update<ChatSession>(sessionKey(id), (session) => ({
    ...session,
    ...edit(session),
    version: session.version + 1,
    updatedAt: new Date().toISOString(),
  }));
  if (!updated) throw missing();
  return updated;
}

export async function createSession(): Promise<{ id: string; participantId: string; creatorToken: string }> {
  const creatorToken = newId("tok", 24);
  const now = new Date().toISOString();
  const creator = { id: newId("p", 8), name: null, role: "creator" as const, joinedAt: now, tokenHash: hash(creatorToken) };
  const session: ChatSession = {
    id: newId("cht", 12),
    creatorId: creator.id,
    participants: [creator],
    messages: [],
    pending: [],
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  await getStateStore().write(sessionKey(session.id), session);
  return { id: session.id, participantId: creator.id, creatorToken };
}

export async function getSession(id: string): Promise<ChatSession | undefined> {
  return validId(id) ? getStateStore().read<ChatSession>(sessionKey(id)) : undefined;
}

export async function joinSession(id: string, name: string): Promise<{ participantId: string; participantToken: string }> {
  const cleaned = requireName(name);
  const participantToken = newId("tok", 24);
  const participantId = newId("p", 8);
  await change(id, (session) => {
    if (session.participants.length >= MAX_PARTICIPANTS) throw new ChatSessionError("this chat is full", 409);
    return {
      participants: [
        ...session.participants,
        {
          id: participantId,
          name: cleaned,
          role: "member",
          joinedAt: new Date().toISOString(),
          tokenHash: hash(participantToken),
        },
      ],
    };
  });
  return { participantId, participantToken };
}

export async function renameParticipant(id: string, who: Credentials, name: string): Promise<ChatSession> {
  const cleaned = requireName(name);
  return change(id, (session) => {
    const { id: participantId } = authenticate(session, who);
    return {
      participants: session.participants.map((entry) =>
        entry.id === participantId ? { ...entry, name: cleaned } : entry,
      ),
    };
  });
}

/**
 * Stores a question before anyone starts answering it, so the others see it
 * while the search runs. Sending the same message id again is a retry.
 */
export async function startAnswer(
  id: string,
  who: Credentials,
  message: { id: string; text: string },
): Promise<{ session: ChatSession; runId: string }> {
  const runId = newId("run", 8);
  const session = await change(id, (current) => {
    const sender = authenticate(current, who);
    const existing = current.messages.find((entry) => entry.id === message.id);
    if (existing && existing.metadata?.senderId !== sender.id) {
      throw new ChatSessionError("invalid message", 400);
    }
    if (!existing && current.messages.length >= MAX_MESSAGES) {
      throw new ChatSessionError("this chat is full, start a new one", 413);
    }
    const question: ChatMessage = {
      id: message.id,
      role: "user",
      metadata: { senderId: sender.id },
      parts: [{ type: "text", text: message.text }],
    };
    return {
      messages: existing ? current.messages : [...current.messages, question],
      pending: [
        ...current.pending.filter((entry) => entry.messageId !== message.id && isFresh(entry)),
        { runId, messageId: message.id, participantId: sender.id, startedAt: Date.now() },
      ],
    };
  });
  return { session, runId };
}

/**
 * Files an answer under its question. Someone else may have written, or been
 * answered, since the search began, so it goes next to the question and not at
 * the end. A run that a retry has replaced is dropped.
 */
export async function finishAnswer(id: string, runId: string, answer: ChatMessage | undefined): Promise<void> {
  await change(id, (session) => {
    const run = session.pending.find((entry) => entry.runId === runId);
    if (!run) return {};
    const pending = session.pending.filter((entry) => entry !== run);
    if (!answer) return { pending };
    const others = session.messages.filter((entry) => entry.metadata?.replyTo !== run.messageId);
    const at = others.findIndex((entry) => entry.id === run.messageId) + 1;
    const reply = { ...answer, metadata: { ...answer.metadata, replyTo: run.messageId } };
    return { pending, messages: [...others.slice(0, at), reply, ...others.slice(at)] };
  });
}

/** Asks whichever server is answering this person's question to stop. */
export async function stopAnswer(id: string, who: Credentials): Promise<void> {
  await change(id, (session) => {
    const { id: participantId } = authenticate(session, who);
    return {
      pending: session.pending.map((entry) =>
        entry.participantId === participantId ? { ...entry, stopping: true } : entry,
      ),
    };
  });
}

function isFresh(entry: PendingAnswer): boolean {
  return Date.now() - entry.startedAt < ANSWER_TIMEOUT_MS + 10_000;
}

export function pendingAnswers(session: ChatSession): PublicSession["pending"] {
  return session.pending.filter(isFresh).map(({ runId: _runId, ...entry }) => entry);
}

export function hasOtherParticipantMessage(session: ChatSession): boolean {
  return session.messages.some((entry) => entry.role === "user" && entry.metadata?.senderId !== session.creatorId);
}

/** What anyone with the link may see: no tokens, and today's name on every message. */
export function publicSession(session: ChatSession): PublicSession {
  const names = new Map(session.participants.map((entry) => [entry.id, entry.name]));
  return {
    id: session.id,
    creatorId: session.creatorId,
    participants: session.participants.map(({ id, name, role, joinedAt }) => ({ id, name, role, joinedAt })),
    messages: session.messages.map((message) => {
      const senderName = names.get(message.metadata?.senderId ?? "");
      return senderName ? { ...message, metadata: { ...message.metadata, senderName } } : message;
    }),
    pending: pendingAnswers(session),
    hasOtherParticipantMessage: hasOtherParticipantMessage(session),
    version: session.version,
    updatedAt: session.updatedAt,
  };
}

/** How the chat names the person who started it until they say. */
export const UNNAMED_CREATOR = "Host";

/**
 * Earlier searches call their writer "You", or "Host" before the creator gave a
 * name. Repeated in someone else's turn, either would point at the wrong person.
 */
function nameLabels(message: ChatMessage, you: string, host: string): ChatMessage {
  const names = new Map([
    ["You", you],
    [UNNAMED_CREATOR, host],
  ]);
  return JSON.parse(JSON.stringify(message), (key, value) =>
    key === "label" || key === "leanToward" ? (names.get(value) ?? value) : value,
  ) as ChatMessage;
}

/**
 * The conversation as the model should read it, ending with the question being
 * answered. Once names matter, everything says who it is about.
 */
export function modelHistory(session: ChatSession, messageId: string, limit = 30): ChatMessage[] {
  const end = session.messages.findIndex((entry) => entry.id === messageId) + 1;
  const recent = session.messages.slice(Math.max(0, end - limit), end);
  const history = recent.slice(recent.findIndex((entry) => entry.role === "user"));
  if (!hasOtherParticipantMessage(session)) return history;

  const names = new Map(session.participants.map((entry) => [entry.id, entry.name ?? UNNAMED_CREATOR]));
  const nameOf = (senderId: string | undefined) => names.get(senderId ?? "") ?? UNNAMED_CREATOR;
  const askers = new Map(session.messages.map((entry) => [entry.id, nameOf(entry.metadata?.senderId)]));
  return history.map((message) => {
    if (message.role !== "user") {
      const asker = askers.get(message.metadata?.replyTo ?? "") ?? UNNAMED_CREATOR;
      return nameLabels(message, asker, nameOf(session.creatorId));
    }
    const name = nameOf(message.metadata?.senderId);
    return {
      ...message,
      parts: message.parts.map((part) => (part.type === "text" ? { ...part, text: `[${name}]: ${part.text}` } : part)),
    };
  });
}
