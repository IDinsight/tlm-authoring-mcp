/*
 * Layer: services · module: glossary · match
 *
 * Does a passage use a lexicon term? One answer, shared by the translator's term
 * bank (which terms to hand the model for a passage) and the Wolof test (did the
 * expert, or the translator, use the lexicon's word).
 *
 * A term is matched as a WORD, not as a run of letters. Matching letters is what
 * the term bank used to do, and the Wolof test caught what that costs: « jour »
 * was found inside « aujourd'hui », so 29 sentences were translated with the
 * lexicon's « bëcëk » where the experts write « Tey »; « mag » was found inside
 * « image »; « un » inside almost everything.
 */
import { noAccents } from "../utils/index.js";

// How many letters a word may run on past a term and still be that term: a French
// plural or feminine (« objet » → « objets », « grand » → « grande »), a short
// Wolof suffix (« mboole » → « mboolem »). Three would let « jour » into « journée ».
const ENDING_ALLOWANCE = 2;

/*
 * The forms a lexicon rendering can actually take in a sentence. Renderings are
 * written for people: « Lim b- » carries the noun-class marker, « Ci kaw / kow »
 * gives two spellings, « Grand (être -) » adds a gloss in brackets.
 */
export function lexiconSpellings(rendering: string): string[] {
  return rendering
    .split(/[/,;]/)
    .map((spelling) =>
      spelling
        .replace(/\([^)]*\)/g, " ")
        .replace(/(^|\s)\p{L}{1,2}-(?=\s|$)/gu, " ") // the class marker: « b- », « k- »
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function wordPattern(spelling: string): RegExp {
  const term = escapeRegExp(noAccents(spelling));
  return new RegExp(`(^|[^\\p{L}])${term}\\p{L}{0,${ENDING_ALLOWANCE}}(?!\\p{L})`, "u");
}

/* True when the passage uses any spelling of the rendering, ignoring accents and case. */
export function mentionsTerm(passage: string, rendering: string): boolean {
  const haystack = noAccents(passage);
  return lexiconSpellings(rendering).some((spelling) => wordPattern(spelling).test(haystack));
}
