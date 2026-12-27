import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { APICallError, type LanguageModel } from "ai";

/** "provider:model". Keys come from GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY. */
export const DEFAULT_MODEL = "google:gemini-flash-latest";

type Model = Extract<LanguageModel, { specificationVersion: "v4" }>;

/** One "provider:model", or several separated by commas: the first is used, and the rest stand in for it in order. */
export function resolveModel(spec = process.env.GENIE_MODEL || DEFAULT_MODEL): LanguageModel {
  const models = spec.split(",").map((part) => part.trim()).filter(Boolean).map(resolveOne);
  if (models.length === 0) throw new Error("GENIE_MODEL is empty.");
  return models.length === 1 ? models[0]! : withFallback(models);
}

function resolveOne(spec: string): Model {
  const [provider, ...rest] = spec.split(":");
  const id = rest.join(":");
  if (!id) throw new Error(`GENIE_MODEL must look like "google:gemini-flash-latest", not "${spec}".`);
  if (provider === "google") return google(id);
  if (provider === "groq") return groq(id);
  throw new Error(`Unknown model provider "${provider}". Use google or groq.`);
}

/** Out of quota, overloaded or withdrawn: another model may still answer. A bad request or key would fail there too. */
const isUnavailable = (error: unknown) =>
  APICallError.isInstance(error) && (error.statusCode === 404 || error.statusCode === 429 || (error.statusCode ?? 0) >= 500);

/**
 * Tries each model in turn for every call. Free quotas are counted per model, so one running out doesn't stop Genie.
 * Only a call that fails before it answers moves on; the order gate and guardrails are the same whichever model runs.
 */
export function withFallback(models: Model[]): Model {
  async function firstAvailable<T>(run: (model: Model) => PromiseLike<T>): Promise<T> {
    let failure: unknown;
    for (const model of models) {
      try {
        return await run(model);
      } catch (error) {
        if (!isUnavailable(error)) throw error;
        console.warn(`${model.modelId} is unavailable (HTTP ${(error as APICallError).statusCode}).`);
        failure = error;
      }
    }
    throw failure;
  }
  const [first] = models;
  return {
    specificationVersion: "v4",
    provider: first!.provider,
    modelId: models.map((model) => model.modelId).join(","),
    supportedUrls: first!.supportedUrls,
    doGenerate: (options) => firstAvailable((model) => model.doGenerate(options)),
    doStream: (options) => firstAvailable((model) => model.doStream(options)),
  };
}
