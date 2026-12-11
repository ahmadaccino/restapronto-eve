import type { NextConfig } from "next";
import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";

/**
 * The form posts to `/eve/*` on its own origin. Next proxies that to the agent,
 * so the browser never makes a cross-origin request and there is no CORS
 * configuration to get wrong — locally, through a tunnel, or on Vercel.
 */
const agentOrigin = (process.env.AGENT_INTERNAL_URL ?? "http://127.0.0.1:2000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/eve/:path*", destination: `${agentOrigin}/eve/:path*` }];
  },
  /**
   * `/pronto.vcf` is the tap-to-save contact card. Sendblue's sandbox number
   * cannot set an iMessage display name, so the card is how the bot introduces
   * itself as Pronto. iOS only offers "Save contact" for a real vCard type, and
   * Next's static handler does not know the extension, so set it here.
   */
  async headers() {
    return [
      {
        source: "/pronto.vcf",
        headers: [
          { key: "Content-Type", value: "text/vcard; charset=utf-8" },
          { key: "Content-Disposition", value: 'inline; filename="pronto.vcf"' },
        ],
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

/**
 * Varlock owns this app's env loading: `apps/web/.env.schema` declares and
 * validates every var, and the plugin adds log redaction + leak detection.
 * `freezeIntoBundle: "auto"` bakes the resolved env into the build on Vercel,
 * where varlock cannot resolve at request time — that needs `_VARLOCK_ENV_KEY`
 * in the Vercel project (build and runtime); see README.
 */
export default varlockNextConfigPlugin({ freezeIntoBundle: "auto" })(nextConfig);
