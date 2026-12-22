import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

/** "provider:model". Keys come from GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY. */
export const DEFAULT_MODEL = "google:gemini-flash-latest";

export function resolveModel(spec = process.env.GENIE_MODEL || DEFAULT_MODEL): LanguageModel {
  const [provider, ...rest] = spec.split(":");
  const id = rest.join(":");
  if (!id) throw new Error(`GENIE_MODEL must look like "google:gemini-flash-latest", not "${spec}".`);
  if (provider === "google") return google(id);
  if (provider === "groq") return groq(id);
  throw new Error(`Unknown model provider "${provider}". Use google or groq.`);
}
