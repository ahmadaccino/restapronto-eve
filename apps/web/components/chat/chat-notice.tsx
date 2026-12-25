import Link from "next/link";

import { BrandMark } from "@/components/app-shell";

/** Stands in for a shared chat that can't be shown. */
export function ChatNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-white">
      <header className="flex h-16 items-center px-5 sm:px-6">
        <Link href="/" aria-label="Restapronto home" className="rounded-md py-3 focus-visible:outline-2">
          <BrandMark />
        </Link>
      </header>
      <div className="m-auto w-full max-w-2xl px-5 pt-8 pb-24 sm:px-6">
        <h1 className="text-[clamp(2.25rem,7vw,3.75rem)] leading-[1.02] font-semibold tracking-display text-balance">
          {title}
        </h1>
        <p className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-pretty text-black/60">{children}</p>
        <Link
          href="/chat"
          className="mt-8 inline-flex h-11 items-center rounded-pill bg-black px-5 text-[15px] font-semibold tracking-pill text-white transition-colors hover:bg-black/80 focus-visible:outline-2"
        >
          Start a new chat
        </Link>
      </div>
    </main>
  );
}
