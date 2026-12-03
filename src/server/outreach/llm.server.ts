/**
 * Claude access for the five agents. Uses the official Anthropic SDK with structured JSON
 * output so every agent answer is schema-checked before the engine acts on it.
 * When ANTHROPIC_API_KEY is not set, `getLlm` returns null and agents fall back to their
 * deterministic behaviour (templates, rule-based intent) instead of pretending.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { ZodType } from "zod";
import { recordUsage, type Ctx } from "./ctx.server";

// USD per million tokens (input, output) for cost tracking in the API usage log.
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
// Models that accept the server-side refusal fallback.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export const AI_MODELS = Object.keys(PRICES);

export type JsonRequest<T> = {
  agent: string;
  operation: string;
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  schema: Record<string, unknown>;
  parse: ZodType<T>;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
};

export type Llm = { model: string; json<T>(req: JsonRequest<T>): Promise<T | null> };

export function getLlm(ctx: Ctx, model: string): Llm | null {
  const apiKey = ctx.env["ANTHROPIC_API_KEY"];
  if (!apiKey) return null;
  const client = new Anthropic({ apiKey, fetch: ctx.fetch, maxRetries: 2 });
  const chosen = PRICES[model] ? model : "claude-opus-5-5";
  return {
    model: chosen,
    async json<T>(req: JsonRequest<T>): Promise<T | null> {
      try {
        const res = await client.beta.messages.create({
          model: chosen,
          max_tokens: req.maxTokens ?? 4000,
          system: req.system,
          messages: req.messages,
          output_config: {
            effort: req.effort ?? "low",
            format: { type: "json_schema", schema: req.schema },
          },
          ...(FALLBACK_MODELS.has(chosen)
            ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
            : {}),
        });
        const [pin, pout] = PRICES[chosen] ?? [0, 0];
        const usage = res.usage;
        await recordUsage(ctx, {
          provider: "anthropic",
          operation: req.operation,
          agent: req.agent,
          inputTokens: usage.input_tokens,
          outputTokens: usage.output_tokens,
          costUsd: (usage.input_tokens * pin + usage.output_tokens * pout) / 1_000_000,
          ok: res.stop_reason !== "refusal",
          ...(res.stop_reason === "refusal" ? { error: "Model declined the request" } : {}),
        });
        if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
        const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
        const parsed = req.parse.safeParse(JSON.parse(text));
        return parsed.success ? parsed.data : null;
      } catch (e) {
        const msg =
          e instanceof Anthropic.APIError
            ? `API ${e.status}: ${e.message}`
            : e instanceof Error
              ? e.message
              : String(e);
        await recordUsage(ctx, {
          provider: "anthropic",
          operation: req.operation,
          agent: req.agent,
          ok: false,
          error: msg,
        });
        throw new Error(`AI request failed (${req.operation}): ${msg}`);
      }
    },
  };
}

/** Raw client for multi-step tool use (the personal assistants). Null without a key. */
export function anthropicFor(
  ctx: Ctx,
  model: string,
): { client: Anthropic; model: string; fallback: boolean } | null {
  const apiKey = ctx.env["ANTHROPIC_API_KEY"];
  if (!apiKey) return null;
  const chosen = PRICES[model] ? model : "claude-opus-5-5";
  return {
    client: new Anthropic({ apiKey, fetch: ctx.fetch, maxRetries: 2 }),
    model: chosen,
    fallback: FALLBACK_MODELS.has(chosen),
  };
}

export async function logLlmUsage(
  ctx: Ctx,
  model: string,
  agent: string,
  operation: string,
  usage: { input_tokens: number; output_tokens: number } | null,
  error?: string,
): Promise<void> {
  const [pin, pout] = PRICES[model] ?? [0, 0];
  await recordUsage(ctx, {
    provider: "anthropic",
    operation,
    agent,
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    costUsd: usage ? (usage.input_tokens * pin + usage.output_tokens * pout) / 1_000_000 : 0,
    ok: !error,
    ...(error ? { error } : {}),
  });
}
