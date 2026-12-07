#!/usr/bin/env node
/*
 * Pull Wolof → French sentence pairs out of a finished PUPIL tool, for the Wolof
 * test (scripts/eval-wolof.mjs --pairs …).
 *
 * The pupil tool is printed in Wolof only. Its French has to come from somewhere,
 * and the graph is NOT that place: the experts reworded the French while
 * finishing the books, so the graph's directive for a question often says
 * something else (lesson 1: the guide prints « Quel objet n'appartient pas à
 * l'ensemble des fruits ? », the graph « Écris le signe du petit panier… »).
 *
 * The teacher guide is. It prints most pupil questions in the experts' Wolof with
 * the experts' French beside it. So a pupil sentence is paired only when the guide
 * of the same lesson holds the SAME Wolof sentence (case and punctuation aside) and
 * the guide's French beside it lines up sentence for sentence. A sentence the guide
 * words differently is NOT paired: one word can change the meaning (the pupil tool
 * says « ñaari buum », two ropes, where the guide says « ñaari bant », two sticks).
 *
 * Three files come out:
 *   <out>.jsonl            the pairs, tagged `split` like the guide's pairs
 *   <out>.review.jsonl     sentences a person should look at: the guide words them
 *                          differently, or its French cannot be lined up
 *   <out>.wolof-only.jsonl sentences with no French anywhere (lessons the guide does
 *                          not cover, or nothing close in it) — useful for the lexicon
 *
 * Needs `pdftotext` (poppler) on the PATH.
 * Usage: node scripts/extract-pupil-pairs.mjs <out.jsonl> --guide <guide.pdf>
 *          <pupil.pdf> [more pupil PDFs…] [--test-from 31]
 */
import { writeFileSync } from "node:fs";
import {
  FURNITURE,
  frenchHead,
  isPlausiblePair,
  languageOf,
  paragraphs,
  pdfText,
  sentencesOf,
  withoutFrenchLead,
  withoutSpeaker,
  wolofTail,
} from "./lib/guide-text.mjs";

const PUPIL_LESSON_HEADING = /^Lesoŋ\s*(\d+)\b/;
const PUPIL_FOOTER = /^Pilote Approche|^\d+$/;
// A guide sentence giving the answer, not the question: « Tontu li : O . », « Réponse : le signe X . »
const WOLOF_ANSWER = /^Tontu li\b/;
const FRENCH_ANSWER = /^\(?Réponse\b/;
// How close a differently worded guide sentence must be to go on the review list
// rather than the Wolof-only one (letter-trigram overlap, 0–1).
const REVIEW_SIMILARITY = 0.7;

// One sentence's identity for matching: case, punctuation and spacing aside.
const keyOf = (text) =>
  text.normalize("NFC").toLowerCase().replace(/[’']/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();

const isAllCaps = (line) => /\p{L}/u.test(line) && line === line.toUpperCase();
const endsSentence = (text) => /[.?!]$/.test(text);

/*
 * The pupil tool's sentences, by lesson. A sentence often wraps over several
 * lines; a wrapped line carries on in lower case. A line opening with a capital
 * after an unfinished one starts something new: the unfinished one was a label
 * under a picture (« Orãas », « càmmooñ »), and it is dropped.
 */
function pupilSentences(text) {
  const byLesson = new Map();
  let lesson = 0;
  let buffer = "";

  const flush = () => {
    if (lesson && buffer) {
      const found = buffer.split(/(?<=[.?!])\s+/).map((s) => s.replace(/^•\s*/, "").trim());
      const sentences = found.filter((s) => endsSentence(s) && s.split(" ").length >= 2);
      byLesson.get(lesson).push(...sentences);
    }
    buffer = "";
  };

  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const heading = line.match(PUPIL_LESSON_HEADING);
    if (heading) {
      flush();
      lesson = Number(heading[1]);
      if (!byLesson.has(lesson)) byLesson.set(lesson, []);
      continue;
    }
    if (!line || PUPIL_FOOTER.test(line) || isAllCaps(line)) {
      flush();
      continue;
    }
    const startsAnew = /^\p{Lu}/u.test(line) && buffer && !endsSentence(buffer);
    if (startsAnew) flush();
    buffer = buffer ? `${buffer} ${line}` : line;
  }
  flush();
  return byLesson;
}

/*
 * What the guide says, by lesson:
 *   aligned  Wolof sentence → the French sentence printed beside it
 *   grouped  Wolof sentences whose French cannot be lined up one for one
 *   wolof    every Wolof sentence of the lesson, to find a differently worded match
 */
function guideLessons(text) {
  const byLesson = new Map();
  const lessonEntry = (lesson) => {
    if (!byLesson.has(lesson)) byLesson.set(lesson, { aligned: new Map(), grouped: [], wolof: [] });
    return byLesson.get(lesson);
  };

  for (const { lesson, paragraph } of paragraphs(text.split("\n"))) {
    if (lesson === 0) continue;
    const entry = lessonEntry(lesson);

    for (const sentence of sentencesOf(paragraph)) {
      const spoken = withoutSpeaker(sentence);
      if (languageOf(spoken) === "wo" && !WOLOF_ANSWER.test(spoken)) entry.wolof.push(spoken);
    }

    // The slash between Wolof and French is sometimes glued to the full stop (« … ./ Quel … »).
    const pieces = paragraph.split(/(?<=[\s.?!])\/(?=\s)/);
    for (let i = 0; i + 1 < pieces.length; i++) {
      const wolof = wolofTail(pieces[i]).filter((s) => !WOLOF_ANSWER.test(s));
      const french = untilAnswer(frenchHead(pieces[i + 1]));
      if (!wolof.length || !french.length) continue;
      wolof[0] = withoutFrenchLead(withoutSpeaker(wolof[0]));
      if (wolof.length === french.length) {
        wolof.forEach((wo, k) => {
          if (isPlausiblePair(wo, french[k])) entry.aligned.set(keyOf(wo), french[k]);
        });
      } else {
        entry.grouped.push({ wolof, french });
      }
    }
  }
  return byLesson;
}

function untilAnswer(frenchSentences) {
  const cut = frenchSentences.findIndex((s) => FRENCH_ANSWER.test(s));
  const question = cut < 0 ? frenchSentences : frenchSentences.slice(0, cut);
  return question.map((s) => withoutSpeaker(s.replace(/\s*\(Réponse.*?\)/, "")));
}

const trigrams = (text) => {
  const counts = new Map();
  const padded = ` ${text} `;
  for (let i = 0; i + 3 <= padded.length; i++) {
    const gram = padded.slice(i, i + 3);
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
};

function similarity(a, b) {
  const [ga, gb] = [trigrams(a), trigrams(b)];
  let shared = 0;
  for (const [gram, count] of ga) shared += Math.min(count, gb.get(gram) ?? 0);
  const total = [...ga.values(), ...gb.values()].reduce((sum, n) => sum + n, 0);
  return total ? (2 * shared) / total : 0;
}

function closestGuideSentence(sentence, guideWolof) {
  const key = keyOf(sentence);
  let best = { wo: null, score: 0 };
  for (const candidate of guideWolof) {
    const score = similarity(key, keyOf(candidate));
    if (score > best.score) best = { wo: candidate, score };
  }
  return best;
}

/* Sorts one pupil sentence into a pair, a review item, or a Wolof-only line. */
function classify(lesson, sentence, guide) {
  if (!guide) return { kind: "wolofOnly", row: { lesson, wo: sentence, reason: "lesson not in the guide" } };

  const key = keyOf(sentence);
  const french = guide.aligned.get(key);
  if (french) return { kind: "pair", row: { lesson, wo: sentence, fr: french } };

  const group = guide.grouped.find((g) => g.wolof.some((wo) => keyOf(wo) === key));
  if (group) {
    const reason = "same Wolof in the guide, but its French does not line up sentence for sentence";
    return { kind: "review", row: { lesson, wo: sentence, reason, guideWo: group.wolof.join(" "), guideFr: group.french.join(" ") } };
  }

  const closest = closestGuideSentence(sentence, guide.wolof);
  if (closest.score < REVIEW_SIMILARITY) {
    return { kind: "wolofOnly", row: { lesson, wo: sentence, reason: "nothing close in the guide" } };
  }
  // The guide may print the very same Wolof with its French somewhere other than beside it.
  const reason = keyOf(closest.wo) === key ? "same Wolof in the guide, but no French beside it" : "the guide words it differently";
  const guideFr = guide.aligned.get(keyOf(closest.wo)) ?? null;
  const row = { lesson, wo: sentence, reason, similarity: Number(closest.score.toFixed(2)), guideWo: closest.wo, guideFr };
  return { kind: "review", row };
}

function parseArgs(argv) {
  const args = { out: null, guide: null, pupils: [], testFrom: 31 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--guide") args.guide = argv[++i];
    else if (argv[i] === "--test-from") args.testFrom = Number(argv[++i]);
    else if (!args.out) args.out = argv[i];
    else args.pupils.push(argv[i]);
  }
  if (!args.out?.endsWith(".jsonl") || !args.guide || !args.pupils.length) {
    console.error("Usage: node scripts/extract-pupil-pairs.mjs <out.jsonl> --guide <guide.pdf> <pupil.pdf>… [--test-from 31]");
    process.exit(1);
  }
  return args;
}

const writeJsonl = (path, rows) => writeFileSync(path, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");

function main() {
  const args = parseArgs(process.argv.slice(2));
  const guide = guideLessons(pdfText(args.guide));
  const pupil = pupilSentences(args.pupils.map(pdfText).join("\n"));

  const found = { pair: [], review: [], wolofOnly: [] };
  for (const [lesson, sentences] of [...pupil].sort(([a], [b]) => a - b)) {
    const seen = new Set();
    for (const sentence of sentences) {
      if (seen.has(keyOf(sentence))) continue; // a directive repeated on the page counts once
      seen.add(keyOf(sentence));
      const { kind, row } = classify(lesson, sentence, guide.get(lesson));
      found[kind].push(row);
    }
  }

  const perLesson = new Map();
  const pairs = found.pair.map(({ lesson, wo, fr }) => {
    const index = (perLesson.get(lesson) ?? 0) + 1;
    perLesson.set(lesson, index);
    const id = `E${String(lesson).padStart(2, "0")}-${String(index).padStart(2, "0")}`;
    return { id, lesson, split: lesson >= args.testFrom ? "test" : "bank", wo, fr };
  });

  const base = args.out.replace(/\.jsonl$/, "");
  writeJsonl(args.out, pairs);
  writeJsonl(`${base}.review.jsonl`, found.review);
  writeJsonl(`${base}.wolof-only.jsonl`, found.wolofOnly);

  const testCount = pairs.filter((p) => p.split === "test").length;
  console.log(`${pairs.length} pairs (${testCount} test, lessons ${args.testFrom}+), ${found.review.length} to review, ${found.wolofOnly.length} Wolof only`);
}

main();
