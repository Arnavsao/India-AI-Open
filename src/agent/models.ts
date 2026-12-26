import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";

// The models Genie may run on, with prices in US dollars per million tokens (Anthropic's list prices,
// checked December 2026; a cache write costs 1.25 times the input price). The eval report uses the same table.
export const MODELS = {
  "claude-haiku-5-5": { input: 0.1, cache_read: 0.01, cache_write: 0.125, output: 0.5 },
  "claude-sonnet-5-6": { input: 2, cache_read: 0.1, cache_write: 2.5, output: 10 },
} as const;

export type ModelId = keyof typeof MODELS;

export const DEFAULT_MODEL: ModelId = "claude-haiku-5-5";

export function isModelId(value: unknown): value is ModelId {
  return typeof value === "string" && Object.hasOwn(MODELS, value);
}

// The key is read from ANTHROPIC_API_KEY, on the server only.
export function modelFor(id: ModelId): LanguageModel {
  return anthropic(id);
}

const CACHE = { type: "ephemeral" } as const;

// Marks the end of the fixed part of every request (tools, then the system prompt), which is then read from cache.
export const CACHE_HERE = { anthropic: { cacheControl: CACHE } };

// Low effort: ordering food needs quick, short thinking. The top-level cacheControl also caches the
// growing conversation between the steps of one turn.
export const PROVIDER_OPTIONS = {
  anthropic: { effort: "low", cacheControl: CACHE } satisfies AnthropicLanguageModelOptions,
};
