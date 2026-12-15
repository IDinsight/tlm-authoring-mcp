/*
 * The model behind a judge or a writer, picked by name. Each provider module exports the same
 * shape: name, model, ready(), complete({ system, parts, schema }) → { json, usage },
 * describeError(error). `parts` is neutral: { text } or { image: { mimeType, data, path } }.
 * A provider is imported only when used, so judging on Gemini needs no Anthropic SDK credentials.
 */
const MODULES = {
  anthropic: "./anthropic.mjs",
  gemini: "./gemini.mjs",
  openai: "./openai.mjs",
};

export async function providerNamed(name) {
  const path = MODULES[name];
  if (!path) throw new Error(`unknown provider: ${name} (one of ${Object.keys(MODULES).join(", ")})`);
  return import(path);
}
