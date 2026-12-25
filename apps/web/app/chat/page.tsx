import type { Metadata } from "next";

import { ChatApp } from "@/components/chat/chat-app";

/** Not announced yet: nothing links here, and crawlers are told to skip it. */
export const metadata: Metadata = {
  title: "Find a spot between you · Restapronto",
  description: "Say where everyone is and what you’re craving, and get real places that are a fair drive for all of you.",
  alternates: { canonical: "/chat" },
  robots: { index: false, follow: false },
};

export default function ChatPage() {
  return <ChatApp />;
}
