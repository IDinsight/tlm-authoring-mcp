/*
 * Claude, through the Anthropic API: the provider the fiches are written AND first judged with.
 *
 * Credentials come from wherever the SDK finds them: ANTHROPIC_API_KEY, or an `ant auth login`
 * profile. Model: ANTHROPIC_MODEL, default claude-opus-5-5. Effort: ANTHROPIC_EFFORT, default
 * high, because both writing and judging a fiche are careful reading.
 *
 * A request the model declines for safety (`stop_reason: "refusal"`) is re-run server-side on a
 * model the API picks (`fallbacks: "default"`), so one false alarm does not drop a fiche.
 */
import Anthropic from "@anthropic-ai/sdk";
import { strictSchema } from "./schema.mjs";

export const name = "anthropic";
export const model = process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5";
const effort = process.env.ANTHROPIC_EFFORT ?? "high";

// Dollars per million tokens, Claude Opus 5.5, from Anthropic's 2026-11 price list. A cache
// write costs 1.25× input. Used only to report what a run cost; another model reports no cost.
const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

let client;

export function ready() {
  client ??= new Anthropic();
  return true;
}

// Neutral parts ({text} or {image}) as Anthropic content blocks.
function contentBlocks(parts) {
  return parts.map((part) =>
    part.image
      ? { type: "image", source: { type: "base64", media_type: part.image.mimeType, data: part.image.data } }
      : { type: "text", text: part.text },
  );
}

function costOf(usage) {
  const price = PRICES[model];
  if (!price) return null;
  const dollars =
    usage.input_tokens * price.input +
    usage.output_tokens * price.output +
    (usage.cache_read_input_tokens ?? 0) * price.cacheRead +
    (usage.cache_creation_input_tokens ?? 0) * price.cacheWrite;
  return dollars / 1e6;
}

/**
 * One call: a system prompt, the user's parts, a JSON schema the answer must follow.
 * Returns { json, usage }. The system prompt is cached: it is the same for every fiche of an
 * aspect (or every writer call), so the second call onwards reads it at a tenth of the price.
 */
export async function complete({ system, parts, schema }) {
  ready();
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 64000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: contentBlocks(parts) }],
    output_config: { effort, format: { type: "json_schema", schema: strictSchema(schema) } },
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") {
    throw new Error(`refused (${message.stop_details?.category ?? "no category"}): ${message.stop_details?.explanation ?? ""}`);
  }
  if (message.stop_reason === "max_tokens") throw new Error("answer cut off at max_tokens");
  const text = message.content.filter((block) => block.type === "text").map((block) => block.text).join("");
  const usage = {
    model: message.model,
    input: message.usage.input_tokens,
    output: message.usage.output_tokens,
    cacheRead: message.usage.cache_read_input_tokens ?? 0,
    cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
    dollars: costOf(message.usage),
  };
  return { json: JSON.parse(text), usage };
}

export function describeError(error) {
  if (error instanceof Anthropic.AuthenticationError) return "no Anthropic credentials: run `ant auth login`, or set ANTHROPIC_API_KEY";
  if (error instanceof Anthropic.RateLimitError) return "rate limited after the SDK's retries";
  if (error instanceof Anthropic.APIError) return `Anthropic ${error.status}: ${error.message}`;
  return String(error?.message ?? error);
}
