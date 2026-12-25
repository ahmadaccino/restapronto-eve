import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel } from "ai";
import { env } from "./env.js";

type ChatModel = Extract<Parameters<typeof wrapLanguageModel>[0]["model"], { specificationVersion: "v4" }>;

/**
 * Answers with `backup` when `primary` refuses a call (quota, outage, retired
 * model id). Only the call itself is covered: once a stream has started, the
 * reader has seen part of it and switching would contradict that.
 */
export function withBackupModel(primary: ChatModel, backup: ChatModel): ChatModel {
  return wrapLanguageModel({
    model: primary,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await doGenerate();
        } catch (error) {
          if (params.abortSignal?.aborted) throw error;
          console.warn(`[chat] primary model failed, using backup: ${(error as Error).name}`);
          return backup.doGenerate(params);
        }
      },
      wrapStream: async ({ doStream, params }) => {
        try {
          return await doStream();
        } catch (error) {
          if (params.abortSignal?.aborted) throw error;
          console.warn(`[chat] primary model failed, using backup: ${(error as Error).name}`);
          return backup.doStream(params);
        }
      },
    },
  });
}

/**
 * The model behind `/eve/v1/chat`. Gemini leads here, unlike the group bot,
 * because this route also needs schema-constrained output; OpenCode backs it up.
 */
export function chatModel(): ChatModel | undefined {
  const geminiKey = env.GEMINI_API_KEY ?? env.GOOGLE_GENERATIVE_AI_API_KEY;
  const gemini = geminiKey
    ? createGoogleGenerativeAI({ apiKey: geminiKey })(env.GEMINI_MODEL)
    : undefined;
  const opencode = env.OPENCODE_API_KEY
    ? createOpenAICompatible({
        name: "opencode-go",
        baseURL: env.OPENCODE_BASE_URL,
        apiKey: env.OPENCODE_API_KEY,
        headers: { "x-opencode-session": env.OPENCODE_SESSION },
        includeUsage: true,
      })(env.OPENCODE_MODEL)
    : undefined;
  if (gemini && opencode) return withBackupModel(gemini, opencode);
  return gemini ?? opencode;
}
