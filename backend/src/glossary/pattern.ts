/*
 * Layer: services · module: glossary · pattern
 *
 * A sentence PATTERN is a lexicon entry for a whole recurring sentence rather
 * than a word: the frame the experts always use for one kind of classroom line.
 * The finished CI maths guide writes « Écris le signe du panier vide. Réponse :
 * le signe X. » about a hundred times, and always as « Bindal màndarga … bi …
 * Tontu li : màndarga X. » — a term list cannot carry that, a frame can.
 *
 * A frame is ordinary text with SLOTS in square brackets for the part that
 * changes from one sentence to the next:
 *
 *     fr: Écris le signe [de l'objet] qui [condition].
 *     wo: Bindal màndarga [këf ki] [condition].
 *
 * What a slot says inside its brackets is a hint for people and for the model;
 * matching ignores it. A passage USES a pattern when every fixed piece of the
 * frame appears in it, in order, as whole words — the same whole-word rule the
 * term bank follows (match.ts), for the same reason: « jour » inside
 * « aujourd'hui » is not « jour ».
 */
import { noAccents } from "../utils/index.js";

// A slot: anything in square brackets, « [chose] », « […] », « [...] ».
const SLOT = /\[[^\]]*\]/g;

// The fixed words of a frame must carry at least this many letters in all. Below
// it a pattern is almost nothing but slots — « [A] et [B] » — and would fire on
// most sentences of the book.
export const MIN_FIXED_LETTERS = 6;

// Apostrophes and quotes come in several shapes in the experts' files (’ ' « »);
// matching should not depend on which keyboard typed them.
function normalise(text: string): string {
  return noAccents(text)
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Punctuation at the edge of a fixed piece is layout, not wording: « Réponse : »
// still matches « Réponse: », and a frame's closing « . » or « ? » never decides.
const EDGE_PUNCTUATION = /^[\s.,;:!?«»"()–—-]+|[\s.,;:!?«»"()–—-]+$/g;

/** The fixed pieces of a frame, in order, normalised for matching. */
export function patternFragments(frame: string): string[] {
  return normalise(frame)
    .split(SLOT)
    .map((piece) => piece.replace(EDGE_PUNCTUATION, "").trim())
    .filter((piece) => /\p{L}/u.test(piece));
}

/** True when the frame has at least one slot — otherwise it is a phrase, i.e. a term. */
export const hasSlot = (frame: string): boolean => /\[[^\]]*\]/.test(frame);

const letterCount = (pieces: string[]): number =>
  pieces.join("").replace(/[^\p{L}]/gu, "").length;

/**
 * Why a frame cannot be a pattern, or null when it can.
 * Shared by the write path, so an entry that could never match is refused when
 * it is written rather than discovered later as a pattern that never fires.
 */
export function frameProblem(frame: string): string | null {
  if (!hasSlot(frame)) return "it has no [slot] — a frame marks the changing part with square brackets, e.g. « Écris le signe [de l'objet] qui [condition]. »";
  if (letterCount(patternFragments(frame)) < MIN_FIXED_LETTERS) {
    return `its fixed words carry fewer than ${MIN_FIXED_LETTERS} letters, so it would match almost any sentence`;
  }
  return null;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// One fixed piece as a whole-word match: no letter may touch either end.
const wholeWords = (piece: string): string => `(?<!\\p{L})${escapeRegExp(piece)}(?!\\p{L})`;

/** True when the passage uses every fixed piece of the frame, in order. */
export function usesPattern(passage: string, frame: string): boolean {
  const pieces = patternFragments(frame);
  if (pieces.length === 0) return false;
  const inOrder = new RegExp(pieces.map(wholeWords).join("[\\s\\S]*?"), "u");
  return inOrder.test(normalise(passage));
}
