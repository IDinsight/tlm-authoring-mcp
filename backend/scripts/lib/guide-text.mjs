/*
 * Reading a finished Senegal maths teacher guide (PDF text) where each spoken line is
 * written in Wolof with its French beside it, after a slash. Shared by
 * extract-wolof-pairs.mjs (the guide's own pairs) and extract-pupil-pairs.mjs (the
 * pupil tool's Wolof, paired with the French the guide prints beside it).
 */
import { execFileSync } from "node:child_process";

export const FRENCH_WORDS = new Set(`le la les des du un une est et que qui à au aux en dans sur pour par
avec vous nous il elle ils on ce cette ces mon ma mes ton ta tes son sa ses leur leurs quel quelle
quels quelles combien où comment pourquoi est-ce montre montrez dit écris écrivez mets mettez
regarde regardez observe observez dessin signe réponse aujourd'hui avons allons appris ensemble
image objet objets plus moins qu'est-ce nombre nombres élèves enfant enfants je tu ne pas fait faire`.split(/\s+/));

export const WOLOF_WORDS = new Set(`yi bi ci la ak mu ngi dañuy danuy nanu lanu ngeen leen yu bu ba mi
ma naa nga ñu ñoo moo mooy lan ban fan ñaata naka tey jàng tontu li màndarga nataal mboole mboolem
am ab aw benn ñaar ñett bokk bokkul yëf këf xoolal xoolleen bindal bindleen tegal sottil wax ndax
kon ngir dafa dañu lañu lañuy mën def ay sa sunu seen seeni gis`.split(/\s+/));

// Words both languages use (« la », « ma », « sa »…). They may not decide that a
// stretch of Wolof still holds French.
export const SHARED_WORDS = new Set(["la", "a", "ma", "sa", "ta", "ba", "mu", "am", "def"]);

// Page furniture: running footers, page and time marks, the section names printed
// as headings. Each ends the paragraph it interrupts.
export const FURNITURE = /^(Pilote Approche.*|\d+|p\. ?\d+|\d+ min|Je fais|Nous faisons|Tu fais|Je retiens|Modelage|Révision|Rappel|Objectivation|Évaluation|Mise en situation|Séance \d.*|CONSOLIDATION.*|Semaine \d+)$/;
export const LESSON_HEADING = /^(?:Semaine \d+\s+)?Leçon (\d+)\b/;
export const SENTENCE_BREAK = /(?<=[.?!])\s+(?=[A-ZÀ-ÖØ-Ý•«(])/u;
export const STAGE_DIRECTION = /^(E[. ]|•\s*E[. ])/;

export const normalize = (word) => word.toLowerCase().replace(/’/g, "'").replace(/^[.,;:?!«»()•\-'"]+|[.,;:?!«»()•\-'"]+$/g, "").normalize("NFC");

export function languageOf(text) {
  const words = text.split(/\s+/).map(normalize);
  const french = words.filter((w) => FRENCH_WORDS.has(w)).length;
  // Letters only Wolof uses settle a tie between the word lists.
  const wolof = words.filter((w) => WOLOF_WORDS.has(w)).length + 2 * (text.match(/[ñŋë]/g) ?? []).length;
  if (french === wolof) return "unknown";
  return french > wolof ? "fr" : "wo";
}

export const sentencesOf = (text) => text.split(SENTENCE_BREAK).map((s) => s.trim()).filter(Boolean);

// Yields { lesson, paragraph }, with page furniture removed.
export function* paragraphs(lines) {
  let lesson = 0;
  let buffer = [];
  const flush = function* () {
    if (buffer.length) yield { lesson, paragraph: buffer.join(" ") };
    buffer = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    const heading = line.match(LESSON_HEADING);
    if (heading) {
      yield* flush();
      lesson = Number(heading[1]);
    } else if (!line || FURNITURE.test(line)) {
      yield* flush();
    } else {
      buffer.push(line);
    }
  }
  yield* flush();
}

export const withoutSpeaker = (text) => text.replace(/^(E\. ?dit ?:|E\. demande.*?:|Objectivation ?:)\s*/, "").trim();

/*
 * A French stage direction glued to the front of the Wolof, with no full stop
 * between them (« E. attire l'attention … Ci ban kër … »), survives sentence
 * splitting. Cut at the first capitalised word after which no French remains.
 */
export function withoutFrenchLead(text) {
  const words = text.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    if (!/^\p{Lu}/u.test(words[i])) continue;
    const lead = words.slice(0, i).join(" ");
    const rest = words.slice(i).map(normalize);
    const frenchLeft = rest.some((w) => FRENCH_WORDS.has(w) && !SHARED_WORDS.has(w));
    if (languageOf(lead) === "fr" && !frenchLeft) return words.slice(i).join(" ");
  }
  return text;
}

// The Wolof sentences that end the piece before a slash.
export function wolofTail(piece) {
  const tail = [];
  for (const sentence of sentencesOf(piece).reverse()) {
    if (languageOf(sentence) === "fr") break;
    tail.unshift(sentence);
  }
  return tail;
}

// The French sentences that open the piece after a slash, up to the next stage direction.
export function frenchHead(piece) {
  const head = [];
  for (const sentence of sentencesOf(piece)) {
    if (languageOf(sentence) === "wo" || STAGE_DIRECTION.test(sentence)) break;
    head.push(sentence.replace(/\s+•\s*E[. ].*$/, ""));
  }
  return head;
}

export function isPlausiblePair(wo, fr) {
  if (languageOf(wo) !== "wo" || languageOf(fr) !== "fr") return false;
  if (wo.includes("Réponse")) return false; // French leaking into the Wolof side
  const lengthRatio = wo.length / Math.max(fr.length, 1);
  return fr.length >= 8 && lengthRatio >= 0.4 && lengthRatio <= 2.5;
}


// The PDF's text in reading order. Needs `pdftotext` (poppler) on the PATH.
export const pdfText = (path) => execFileSync("pdftotext", [path, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
