import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // Tests run under Bun (`bun --bun x vitest run`), so the `Bun` global is
    // available. Inlining zod keeps Vite's ESM transform in charge of it
    // instead of Bun's CJS/ESM interop.
    server: { deps: { inline: ["zod"] } },
  },
});
