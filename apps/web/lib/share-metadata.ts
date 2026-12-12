import type { Metadata } from "next";

import { site } from "@/config/site";

/**
 * One place that builds the tags a link preview reads.
 *
 * Every route wants the same social shape — canonical, Open Graph, and a large
 * Twitter card — differing only in title, description and path. Writing it once
 * keeps a page from shipping half a preview, and keeps the image in step with
 * `site.ogImage` when the card is re-rendered.
 */
export const shareImage = {
  url: site.ogImage.path,
  width: site.ogImage.width,
  height: site.ogImage.height,
  alt: site.ogImage.alt,
} as const;

export function shareMetadata(input: {
  title: string;
  description: string;
  /** Route path, e.g. `/r/grp_FF9EDQ2BA8PC`; made absolute by `metadataBase`. */
  path: string;
}): Metadata {
  const { title, description, path } = input;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: site.name,
      url: path,
      title,
      description,
      images: [shareImage],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [site.ogImage.path],
    },
  };
}
