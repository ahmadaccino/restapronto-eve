import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ChatApp } from "@/components/chat/chat-app";
import { ChatNotice } from "@/components/chat/chat-notice";
import type { SharedChat } from "@/components/chat/types";
import { agentUrl } from "@/lib/agent";
import { shareMetadata } from "@/lib/share-metadata";

/** Every chat is read fresh, so the page waits for it instead of prerendering. */
export const instant = false;

type Props = { params: Promise<{ id: string }> };

/** Reachable by link only, and the preview gives away nothing about the chat. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return {
    ...shareMetadata({
      title: "Find a spot between us · Restapronto",
      description: "Open the chat to see the places, the map and everyone’s drive, or add what you’re craving.",
      path: `/chat/${encodeURIComponent(id)}`,
    }),
    robots: { index: false, follow: false },
  };
}

/** The chat, null when there is none, or undefined when the agent can't say. */
async function loadChat(id: string): Promise<SharedChat | null | undefined> {
  try {
    const response = await fetch(agentUrl(`/eve/v1/chat/sessions/${encodeURIComponent(id)}`), { cache: "no-store" });
    if (response.status === 404) return null;
    if (!response.ok) return undefined;
    return ((await response.json()) as { session: SharedChat }).session;
  } catch {
    return undefined;
  }
}

export default async function SharedChatPage({ params }: Props) {
  const { id } = await params;
  const chat = await loadChat(id);
  if (chat === null) notFound();
  if (chat === undefined) {
    return (
      <ChatNotice title="The kitchen isn’t answering.">
        This chat is safe, but we can’t load it right now. Refresh in a moment.
      </ChatNotice>
    );
  }
  return <ChatApp initial={chat} />;
}
