/*
 * The answer schemas are written once, in the loose form Gemini accepts. Anthropic and OpenAI
 * enforce a schema only in a stricter form, derived here so the three cannot drift apart.
 */

const isObject = (node) => node && typeof node === "object" && !Array.isArray(node);

// Anthropic: every object closed with additionalProperties: false; optional fields stay optional.
export function strictSchema(node) {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (!isObject(node)) return node;
  const copy = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, strictSchema(value)]));
  if (copy.type === "object") copy.additionalProperties = false;
  return copy;
}

// OpenAI strict mode also wants every property listed as required: an optional one becomes
// "this type, or null".
export function requiredEverywhereSchema(node) {
  if (Array.isArray(node)) return node.map(requiredEverywhereSchema);
  if (!isObject(node)) return node;
  const copy = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, requiredEverywhereSchema(value)]));
  if (copy.type !== "object") return copy;
  const required = new Set(copy.required ?? []);
  for (const [key, property] of Object.entries(copy.properties ?? {})) {
    if (required.has(key)) continue;
    copy.properties[key] = { ...property, type: [property.type, "null"], ...(property.enum ? { enum: [...property.enum, null] } : {}) };
  }
  copy.required = Object.keys(copy.properties ?? {});
  copy.additionalProperties = false;
  return copy;
}

// What OpenAI returns as null for an optional field is dropped, so every provider's answer reads the same.
export function withoutNulls(node) {
  if (Array.isArray(node)) return node.map(withoutNulls);
  if (!isObject(node)) return node;
  return Object.fromEntries(Object.entries(node).filter(([, value]) => value !== null).map(([key, value]) => [key, withoutNulls(value)]));
}
