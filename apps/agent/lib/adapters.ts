import type { Adapter } from "chat";
import { createConsoleAdapter } from "./console-adapter.js";
import { guardInternalNotices } from "./outbound-guard.js";

/**
 * Which messaging adapters this process has.
 *
 * The console adapter is always present: it is the local proof surface, and it
 * keeps the product testable with no provider account. Sendblue is added when its
 * three credentials exist, and becomes the primary surface because a deployment
 * with credentials is a deployment that wants real texts.
 *
 * Adapters are swappable on purpose. The workflow posts through
 * `postToThread({ threadId, adapterName })`, and the adapter name travels with the
 * thread from the inbound message, so a console thread never gets answered over
 * Sendblue (or the reverse).
 *
 * Every adapter is wrapped so eve's internal failure notices ("I finished, but
 * couldn't deliver my answer...", error ids) are logged instead of stamped to
 * someone's phone. See `outbound-guard.ts`.
 */

export const consoleAdapter = createConsoleAdapter({ userName: "restapronto" });

export const SEND_BLUE_CONFIGURED = Boolean(
  process.env.SENDBLUE_API_KEY && process.env.SENDBLUE_API_SECRET && process.env.SENDBLUE_FROM_NUMBER,
);

type AdapterRegistry = Record<string, Adapter>;

const registry: AdapterRegistry = {
  console: guardInternalNotices(consoleAdapter.adapter, "console"),
};

if (SEND_BLUE_CONFIGURED) {
  // Dynamic on purpose: the package is optional, and a missing credential must
  // never break booting the agent.
  const { createSendblueAdapter } = await import("chat-adapter-sendblue");
  const adapter = createSendblueAdapter({
    ...(process.env.SENDBLUE_WEBHOOK_SECRET
      ? { webhookSecret: process.env.SENDBLUE_WEBHOOK_SECRET }
      : {}),
  });
  registry.sendblue = guardInternalNotices(adapter as unknown as Adapter, "sendblue");
  console.log("[adapters] sendblue enabled — real texts will be sent from this process");
} else {
  console.log("[adapters] sendblue credentials absent — console adapter only");
}

/**
 * Linq is the fallback provider, deliberately a stub.
 *
 * The adapter package is not installed and no Linq account was created for this
 * build, so this only runs when someone supplies `LINQ_API_KEY`, names an adapter
 * package in `LINQ_ADAPTER_PACKAGE` (e.g. `@linqapp/chat-sdk-adapter`), and has it
 * installed. The specifier is read from the environment rather than written as a
 * literal so eve's bundler does not fail the build on a package that is
 * intentionally absent. Keeping the seam here means swapping providers is a
 * credential change, not a rewrite — which is the point of the adapter layer.
 */
const LINQ_CONFIGURED = Boolean(process.env.LINQ_API_KEY);

if (LINQ_CONFIGURED) {
  const specifier = process.env.LINQ_ADAPTER_PACKAGE;
  try {
    if (!specifier) throw new Error("set LINQ_ADAPTER_PACKAGE to the adapter package name");
    const mod = (await import(/* @vite-ignore */ specifier)) as {
      createLinqAdapter?: (config: Record<string, unknown>) => Adapter;
    };
    if (!mod.createLinqAdapter) throw new Error("package has no createLinqAdapter export");
    registry.linq = guardInternalNotices(
      mod.createLinqAdapter({
        apiKey: process.env.LINQ_API_KEY,
        ...(process.env.LINQ_PHONE_NUMBER ? { phoneNumber: process.env.LINQ_PHONE_NUMBER } : {}),
      }),
      "linq",
    );
    console.log("[adapters] linq fallback enabled");
  } catch (error) {
    console.warn(
      `[adapters] LINQ_API_KEY is set but the Linq adapter is unavailable (${(error as Error).message}); ` +
        "sendblue/console remain active",
    );
  }
}

export const adapters = registry;

/** The adapter a new conversation should be answered on. */
export function primaryAdapterName(): string {
  return SEND_BLUE_CONFIGURED ? "sendblue" : "console";
}

export function adapterFor(name: string): Adapter {
  const adapter = registry[name] ?? registry.console;
  return adapter;
}

export function knownAdapterNames(): string[] {
  return Object.keys(registry);
}
