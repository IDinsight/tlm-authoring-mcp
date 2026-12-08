/*
 * Layer: services · module: translation
 *
 * A single pure function that asks Google Gemini to translate between French and
 * Wolof. It is deliberately subject-agnostic: the caller (the server tool group)
 * decides which glossary terms are relevant and passes them in as data, so this
 * module depends only on config — never on the curriculum/adapter layers.
 *
 * We call the Gemini REST endpoint with Node's built-in fetch (no SDK, no new
 * dependency) and ask for a JSON response so the model reports which direction
 * it detected alongside the translation.
 */
import { CONFIG } from "../config.js";

// "auto" lets Gemini detect the source language; the explicit forms pin it.
export type TranslateDirection = "auto" | "fr>wo" | "wo>fr";

// One glossary term as the curriculum knows it. `wolof` may be null when the
// glossary has a French headword but no Wolof equivalent yet.
export type GlossaryTerm = { francais: string; wolof: string | null };

/*
 * A sentence pattern: the frame experts always use for one recurring sentence,
 * with [slots] for the part that changes (glossary/pattern.ts). `example` is one
 * real sentence that follows it, French → Wolof, which shows the model how a
 * slot gets filled better than any instruction does.
 */
export type SentencePattern = { francais: string; wolof: string; example?: string };

export type TranslateInput = {
  text: string;
  direction?: TranslateDirection;
  glossary?: GlossaryTerm[];
  patterns?: SentencePattern[];
};

export type TranslateResult = {
  translation: string;
  sourceLanguage: "French" | "Wolof";
  targetLanguage: "French" | "Wolof";
  model: string;
  /*
   * The term bank this translation was actually grounded in — the entries, not a
   * count of them.
   *
   * It used to be `glossaryTermsUsed: 5`, which told a caller that grounding had
   * happened but nothing about what it grounded ON. Reported from a real session:
   * a Wolof rendering had mis-grounded a geometry term onto an instrument, and it
   * was caught only by someone reading the Wolof and noticing. Had the response
   * said `Droite → Rëdd-jub`, the same mistake would have been visible without
   * reading Wolof at all. The count is `glossaryTerms.length`.
   */
  glossaryTerms: GlossaryTerm[];
  /*
   * The sentence patterns it was handed, for the same reason as the terms: a
   * line that came out in an unexpected shape can be traced to the frame that
   * shaped it — or to the absence of one.
   */
  patterns: SentencePattern[];
};

// Human-readable direction instruction handed to the model.
const DIRECTION_INSTRUCTION: Record<TranslateDirection, string> = {
  auto: "Detect whether the input text is French or Wolof, then translate it into the other language.",
  "fr>wo": "The input text is French. Translate it into Wolof.",
  "wo>fr": "The input text is Wolof. Translate it into French.",
};

// The model must return exactly this shape, so the tool can report the detected
// direction without re-parsing free text.
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    sourceLanguage: { type: "string", enum: ["French", "Wolof"] },
    targetLanguage: { type: "string", enum: ["French", "Wolof"] },
    translation: { type: "string" },
  },
  required: ["sourceLanguage", "targetLanguage", "translation"],
} as const;

// Render the glossary as a term bank the model should prefer over its own
// wording — this is what keeps translations consistent with existing materials.
// A term with no Wolof rendering grounds nothing, so it is neither sent to the
// model nor reported back as used. Shared by the prompt and the response so the
// term bank a caller is told about is exactly the one the model was given.
export const usableTerms = (glossary: GlossaryTerm[]): GlossaryTerm[] => glossary.filter((t) => t.wolof);

function glossaryBlock(glossary: GlossaryTerm[]): string {
  const usable = usableTerms(glossary);
  if (usable.length === 0) return "";
  const lines = usable.map((t) => `- ${t.francais} = ${t.wolof}`).join("\n");
  return (
    "\n\nUse this curriculum glossary for any term that appears in it; prefer " +
    "these established French/Wolof equivalents over alternatives:\n" +
    lines
  );
}

// Render the patterns as frames to follow. Said as frames to REUSE, not text to
// copy: the slots are filled from the passage, and a passage that only half
// follows a frame keeps its own meaning.
function patternBlock(patterns: SentencePattern[]): string {
  if (patterns.length === 0) return "";
  const lines = patterns
    .map((p) => `- French: ${p.francais}\n  Wolof: ${p.wolof}` + (p.example ? `\n  Example: ${p.example}` : ""))
    .join("\n");
  return (
    "\n\nThe curriculum's experts write these recurring sentences with fixed frames. " +
    "When the input follows one of them, write the translation with the matching frame, " +
    "filling each [bracketed] slot with the translation of what fills it in the input. " +
    "Keep the input's meaning wherever it departs from the frame:\n" +
    lines
  );
}

function buildSystemInstruction(direction: TranslateDirection, glossary: GlossaryTerm[], patterns: SentencePattern[]): string {
  return (
    "You are a professional translator for Senegalese primary-school teaching " +
    "materials, fluent in French and Wolof. " +
    DIRECTION_INSTRUCTION[direction] +
    " Preserve meaning, register, and any formatting or numbering. Translate " +
    "only — do not explain or add commentary." +
    glossaryBlock(glossary) +
    patternBlock(patterns)
  );
}

// Pull the model's text part out of a generateContent response, tolerating the
// candidates/parts nesting the REST API uses.
function extractText(payload: any): string {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p: any) => p?.text ?? "").join("");
}

export async function translate(input: TranslateInput): Promise<TranslateResult> {
  const text = input.text?.trim();
  if (!text) throw new Error("translate: `text` is empty.");
  if (!CONFIG.gemini.apiKey) throw new Error("translate: GEMINI_API_KEY is not configured on the server.");

  const direction = input.direction ?? "auto";
  const glossary = input.glossary ?? [];
  const patterns = input.patterns ?? [];
  const { model, baseUrl, apiKey } = CONFIG.gemini;

  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: buildSystemInstruction(direction, glossary, patterns) }] },
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
    },
  };

  // The key travels in a header, never in the URL/query string.
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Gemini API error ${res.status} ${res.statusText}: ${detail.slice(0, 500)}`);
  }

  const raw = extractText(await res.json());
  let parsed: { sourceLanguage: string; targetLanguage: string; translation: string };
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Gemini returned a non-JSON translation payload: ${raw.slice(0, 300)}`);
  }

  return {
    translation: parsed.translation ?? "",
    sourceLanguage: parsed.sourceLanguage as TranslateResult["sourceLanguage"],
    targetLanguage: parsed.targetLanguage as TranslateResult["targetLanguage"],
    model,
    glossaryTerms: usableTerms(glossary),
    patterns,
  };
}
