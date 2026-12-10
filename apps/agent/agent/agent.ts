import { defineAgent } from "eve";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

/**
 * The chat turn needs a real model: it decides when to start a round and writes
 * the one-line reply around the tool's message. Tool choice is the only hard
 * requirement; the writing is one or two sentences.
 *
 * Provider order:
 *   1. OpenCode Go (`OPENCODE_API_KEY`) — an existing subscription, effectively
 *      free inside its allowance, and the same model family this workspace runs.
 *      It needs an `x-opencode-session` header, which is why the provider is
 *      constructed explicitly instead of through an env-var convention.
 *   2. Gemini (`GEMINI_API_KEY`) — free tier, small quota; used when no OpenCode
 *      key is present. Google retires model ids for new keys, so the id is an env
 *      var with a current default.
 *   3. Vercel AI Gateway — the deployment path, with `AI_GATEWAY_API_KEY`.
 *
 * There is no mock-model fallback: eve's mock only routes a message that
 * literally names the tool, which would make a live demo look broken.
 */
const opencodeKey = process.env.OPENCODE_API_KEY;
const geminiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY;

function selectModel() {
  if (opencodeKey) {
    const provider = createOpenAICompatible({
      name: "opencode-go",
      baseURL: process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/zen/go/v1",
      apiKey: opencodeKey,
      headers: { "x-opencode-session": process.env.OPENCODE_SESSION ?? "restapronto-eve" },
      includeUsage: true,
    });
    return provider(process.env.OPENCODE_MODEL ?? "deepseek-v4.1-flash");
  }
  if (geminiKey) {
    const provider = createGoogleGenerativeAI({ apiKey: geminiKey });
    return provider(process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite");
  }
  return "openai/gpt-6-luna-fast";
}

export default defineAgent({
  // The bot has exactly one job. eve's default tools include a sandboxed bash,
  // which this build has no provider for, and which a dinner bot should never
  // reach for; the authored tool in agent/tools/ stays available.
  defaultTools: false,
  model: selectModel(),
  // AI Gateway has no metadata for a custom OpenAI-compatible endpoint, and eve
  // needs a context size to decide when to compact.
  modelContextWindowTokens: Number(process.env.MODEL_CONTEXT_WINDOW ?? 128_000),
});
