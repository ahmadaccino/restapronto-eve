import type { Metadata } from "next";

import { TasteForm } from "@/components/taste-form";

/**
 * The path and query decide which round the answers land in, so this route reads
 * request data and must block rather than prerender with a placeholder group.
 */
export const instant = false;

/**
 * A round's form carries a hook token in its query string, so it is not a page
 * for a search index to keep: the link is for the people in that group chat.
 */
export const metadata: Metadata = {
  title: "Your dinner round",
  description: "One tap each: your cravings, diet and budget. No app, no account.",
  robots: { index: false, follow: false },
};

/**
 * `/f/[groupId]?t=<hook token>`
 *
 * The bot posts exactly this URL into the group. Nothing on the page requires
 * typing: name, diets, cuisines, budget, and vibe are all taps.
 */
export default async function TasteFormPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { groupId } = await params;
  const { t } = await searchParams;
  // Same-origin: the app rewrites `/eve/*` to the agent (see next.config.ts).
  return <TasteForm groupId={groupId} token={t ?? null} agentBaseUrl="" />;
}
