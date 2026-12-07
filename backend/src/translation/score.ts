/*
 * Layer: services · module: translation · score
 *
 * How close is a machine translation to the one an expert wrote? Two measures,
 * both pure so they can be tested without calling the translator.
 *
 * chrF compares the two texts as runs of characters rather than whole words. It
 * is the usual choice for a language like Wolof, where one word carries several
 * suffixes: « mboolem » and « mboole » share most of their letters, so a near
 * miss earns most of the credit instead of none. 100 means identical, 0 means
 * no character sequence in common.
 *
 * The glossary check asks a narrower question: when a passage contains a French
 * term our lexicon fixes a Wolof word for, did the expert use that word? A term
 * the experts keep writing differently is a lexicon entry to review.
 */
import { mentionsTerm } from "../glossary/index.js";

// chrF's standard settings: character runs of 1 to 6 letters, and recall weighted
// twice as heavily as precision (beta 2), since leaving out meaning is worse than
// adding a word.
const MAX_ORDER = 6;
const BETA = 2;

/** Matched / candidate / reference character-run counts, kept per run length. */
export type ChrfStats = { matched: number[]; hypothesis: number[]; reference: number[] };

// chrF ignores spaces: « ci kow » and « cikow » differ in spacing, not in wording.
const letters = (text: string): string => text.normalize("NFC").replace(/\s+/g, "");

function characterRuns(text: string, length: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i + length <= text.length; i++) {
    const run = text.slice(i, i + length);
    counts.set(run, (counts.get(run) ?? 0) + 1);
  }
  return counts;
}

/** The raw counts for one sentence pair; sum them to score a whole corpus. */
export function chrfStats(hypothesis: string, reference: string): ChrfStats {
  const hyp = letters(hypothesis);
  const ref = letters(reference);
  const stats: ChrfStats = { matched: [], hypothesis: [], reference: [] };
  for (let length = 1; length <= MAX_ORDER; length++) {
    const hypRuns = characterRuns(hyp, length);
    const refRuns = characterRuns(ref, length);
    let matched = 0;
    for (const [run, count] of hypRuns) matched += Math.min(count, refRuns.get(run) ?? 0);
    stats.matched.push(matched);
    stats.hypothesis.push(Math.max(hyp.length - length + 1, 0));
    stats.reference.push(Math.max(ref.length - length + 1, 0));
  }
  return stats;
}

export function addChrfStats(a: ChrfStats, b: ChrfStats): ChrfStats {
  const add = (x: number[], y: number[]) => x.map((value, i) => value + y[i]);
  return { matched: add(a.matched, b.matched), hypothesis: add(a.hypothesis, b.hypothesis), reference: add(a.reference, b.reference) };
}

/*
 * The score, 0–100, from counts. Precision and recall are averaged over the run
 * lengths that occur at all, so a two-letter answer (« 5. ») is not punished for
 * having no six-letter runs.
 */
export function chrfFromStats(stats: ChrfStats): number {
  let precisionSum = 0;
  let recallSum = 0;
  let lengthsSeen = 0;
  for (let i = 0; i < MAX_ORDER; i++) {
    if (stats.hypothesis[i] === 0 && stats.reference[i] === 0) continue;
    precisionSum += stats.hypothesis[i] ? stats.matched[i] / stats.hypothesis[i] : 0;
    recallSum += stats.reference[i] ? stats.matched[i] / stats.reference[i] : 0;
    lengthsSeen++;
  }
  if (lengthsSeen === 0) return 0;
  const precision = precisionSum / lengthsSeen;
  const recall = recallSum / lengthsSeen;
  if (precision + recall === 0) return 0;
  const betaSquared = BETA * BETA;
  return (100 * (1 + betaSquared) * precision * recall) / (betaSquared * precision + recall);
}

export const chrf = (hypothesis: string, reference: string): number => chrfFromStats(chrfStats(hypothesis, reference));

/** One lexicon term as the translator receives it. */
export type GlossaryPair = { francais: string; wolof: string };

/** For one sentence: which lexicon terms the expert followed, and which they did not. */
export type GlossaryAgreement = { followed: GlossaryPair[]; departed: GlossaryPair[] };

/* Compare the lexicon terms a French sentence triggers with a Wolof sentence. */
export function glossaryAgreement(terms: GlossaryPair[], wolofSentence: string): GlossaryAgreement {
  const followed: GlossaryPair[] = [];
  const departed: GlossaryPair[] = [];
  for (const term of terms) (mentionsTerm(wolofSentence, term.wolof) ? followed : departed).push(term);
  return { followed, departed };
}
