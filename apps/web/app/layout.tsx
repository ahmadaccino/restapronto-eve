import type { Metadata, Viewport } from "next";

import "@fontsource-variable/outfit";
import "./globals.css";
import { site } from "@/config/site";

export const metadata: Metadata = {
  title: site.title,
  description: site.description,
  openGraph: { type: "website", title: site.title },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 5,
  themeColor: "#fff",
};

/** Mirrors `--page-max` in globals.css. */
const PAGE_MAX = 1280;

/*
 * The phone stage is sized from the page column's width (the viewport, up
 * to --page-max) on wide screens and from the height on tall ones. Decide
 * before first paint so nothing jumps; the scroll engine keeps this in sync
 * afterwards.
 */
const sizePhoneStage = `document.documentElement.classList.add(
  Math.min(innerWidth, ${PAGE_MAX}) * 0.4180556 - innerHeight * 0.5 >= 0.5
    ? "shim-not-null"
    : "shim-null",
  // Scripts run here, so scroll reveals may hide what they will bring in.
  "reveals",
)`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The class added before first paint is not in the server's markup.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: sizePhoneStage }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
