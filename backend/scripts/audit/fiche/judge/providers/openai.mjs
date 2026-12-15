/*
 * OpenAI, through its Chat Completions API: the other "impartial" judge.
 * OPENAI_API_KEY, and OPENAI_MODEL naming the model to judge with. There is no default model,
 * on purpose: which one is a choice to make when the judge is calibrated, not a guess in code.
 */
import { requiredEverywhereSchema, withoutNulls } from "./schema.mjs";

export const name = "openai";
export const model = process.env.OPENAI_MODEL;
const baseUrl = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";

export function ready() {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  if (!model) throw new Error("OPENAI_MODEL is not set: name the model to judge with");
  return true;
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function openaiContent(parts) {
  return parts.map((part) =>
    part.image
      ? { type: "image_url", image_url: { url: `data:${part.image.mimeType};base64,${part.image.data}` } }
      : { type: "text", text: part.text },
  );
}

export async function complete({ system, parts, schema }) {
  ready();
  const body = JSON.stringify({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: openaiContent(parts) },
    ],
    response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: requiredEverywhereSchema(schema) } },
  });
  for (const wait of [2000, 8000, 20000, null]) {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body,
    });
    if (res.ok) {
      const payload = await res.json();
      const choice = payload.choices?.[0];
      if (choice?.message?.refusal) throw new Error(`refused: ${choice.message.refusal}`);
      const usage = { model: payload.model, input: payload.usage?.prompt_tokens, output: payload.usage?.completion_tokens, dollars: null };
      return { json: withoutNulls(JSON.parse(choice.message.content)), usage };
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || wait === null) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await pause(wait);
  }
}

export const describeError = (error) => String(error?.message ?? error);
