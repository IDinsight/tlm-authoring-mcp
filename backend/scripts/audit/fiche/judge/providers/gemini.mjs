/*
 * Gemini, through Google's API: an "impartial" judge, from another provider than the writer.
 * Key, model and base URL come from the server's own config (GEMINI_API_KEY, GEMINI_MODEL).
 */
const { CONFIG } = await import(new URL("../../../../../dist/config.js", import.meta.url));

export const name = "gemini";
export const model = CONFIG.gemini.model;

export function ready() {
  if (!CONFIG.gemini.apiKey) throw new Error("GEMINI_API_KEY is not set");
  return true;
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function geminiParts(parts) {
  return parts.map((part) => (part.image ? { inlineData: { mimeType: part.image.mimeType, data: part.image.data } } : { text: part.text }));
}

// Gemini answers 429 when busy and 5xx now and then: wait and try again, three times.
export async function complete({ system, parts, schema }) {
  ready();
  const { baseUrl, apiKey } = CONFIG.gemini;
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: geminiParts(parts) }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: schema },
  });
  for (const wait of [2000, 8000, 20000, null]) {
    // The key travels in a header, never in the URL.
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body });
    if (res.ok) {
      const payload = await res.json();
      const text = (payload?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? "").join("");
      const meta = payload.usageMetadata ?? {};
      return { json: JSON.parse(text), usage: { model, input: meta.promptTokenCount, output: meta.candidatesTokenCount, dollars: null } };
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || wait === null) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await pause(wait);
  }
}

export const describeError = (error) => String(error?.message ?? error);
