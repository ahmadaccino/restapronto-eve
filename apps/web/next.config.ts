import type { NextConfig } from "next";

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

export default nextConfig;
