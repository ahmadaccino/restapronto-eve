import type { RankResult } from "@rp/ranker";
import { getStateStore, keyPart } from "./state-store.js";
import type { TasteSubmission } from "./taste-form.js";

/**
 * App-level round registry.
 *
 * Two things live here that eve's durable workflow state does not hold for us:
 * the short bookkeeping a form submission needs (is this round open, how many
 * people are expected, which thread to answer in), and the ranked board the web
 * page renders.
 *
 * Storage is behind `state-store.ts`: files locally, a private Vercel Blob store
 * on the deployment. Everything is async because of that, and because a
 * serverless function has no durable filesystem.
 *
 * Steps only — it touches I/O, so it must never be imported by a `"use workflow"`
 * body (eve's bundler rejects Node builtins there).
 */
export interface GroupPlan {
  groupId: string;
  threadId: string;
  adapterName: string;
  expected: number;
  closesAt: number;
  createdAt: number;
}

const roundKey = (groupId: string) => `rounds/${keyPart(groupId)}`;
const subsKey = (groupId: string) => `subs/${keyPart(groupId)}`;
const threadKey = (threadId: string) => `threads/${keyPart(threadId)}`;
const resultKey = (groupId: string) => `results/${keyPart(groupId)}`;

export async function createGroup(input: {
  groupId: string;
  threadId: string;
  adapterName: string;
  expected: number;
  deadlineMinutes: number;
}): Promise<GroupPlan> {
  const plan: GroupPlan = {
    groupId: input.groupId,
    threadId: input.threadId,
    adapterName: input.adapterName,
    expected: input.expected,
    closesAt: Date.now() + input.deadlineMinutes * 60_000,
    createdAt: Date.now(),
  };
  const store = getStateStore();
  await store.write(roundKey(input.groupId), plan);
  await store.write(subsKey(input.groupId), []);
  return plan;
}

export async function getGroup(groupId: string): Promise<GroupPlan | undefined> {
  return getStateStore().read<GroupPlan>(roundKey(groupId));
}

export async function listGroups(): Promise<GroupPlan[]> {
  const store = getStateStore();
  const keys = await store.keys("rounds");
  const groups = await Promise.all(keys.map((key) => store.read<GroupPlan>(key)));
  return groups.filter((group): group is GroupPlan => group !== undefined);
}

/**
 * Records one person's answer and returns the distinct count for the round.
 *
 * Read-modify-write on one document: two taps landing in the same instant can
 * lose one. A demo group taps over seconds, not milliseconds, and the duplicate
 * guard is what matters here; production needs a transaction (see state-store).
 */
export async function recordSubmission(groupId: string, submission: TasteSubmission): Promise<number> {
  const store = getStateStore();
  const key = subsKey(groupId);
  const list = (await store.read<TasteSubmission[]>(key)) ?? [];
  if (!list.some((entry) => entry.name.toLowerCase() === submission.name.toLowerCase())) {
    list.push(submission);
  }
  await store.write(key, list);
  return list.length;
}

export async function submissionsFor(groupId: string): Promise<TasteSubmission[]> {
  return (await getStateStore().read<TasteSubmission[]>(subsKey(groupId))) ?? [];
}

export async function resetState(): Promise<void> {
  const store = getStateStore();
  const keys = [
    ...(await store.keys("rounds")),
    ...(await store.keys("subs")),
    ...(await store.keys("threads")),
    ...(await store.keys("results")),
  ];
  await Promise.all(keys.map((key) => store.remove(key)));
}

/* -------------------------------------------------------------------------- */
/* Thread metadata                                                            */
/* -------------------------------------------------------------------------- */

export interface ThreadMeta {
  /** People in the group, from the provider's participant list; bot excluded. */
  participants?: number;
  adapterName?: string;
  updatedAt: string;
}

export async function saveThreadMeta(threadId: string, meta: ThreadMeta): Promise<void> {
  const store = getStateStore();
  const key = threadKey(threadId);
  const existing = (await store.read<ThreadMeta>(key)) ?? undefined;
  await store.write(key, { ...existing, ...meta });
}

export async function getThreadMeta(threadId: string): Promise<ThreadMeta | undefined> {
  return getStateStore().read<ThreadMeta>(threadKey(threadId));
}

/* -------------------------------------------------------------------------- */
/* Last result, for the web results page                                      */
/* -------------------------------------------------------------------------- */

export interface StoredResult {
  groupId: string;
  createdAt: string;
  summary: string;
  result: RankResult;
  discovery?: {
    source: string;
    center: { lat: number; lng: number };
    radiusM: number;
    placesFound: number;
    candidates: number;
    menus: number;
    note?: string;
  };
}

export async function saveResult(stored: StoredResult): Promise<void> {
  await getStateStore().write(resultKey(stored.groupId), stored);
}

export async function getResult(groupId: string): Promise<StoredResult | undefined> {
  return getStateStore().read<StoredResult>(resultKey(groupId));
}
