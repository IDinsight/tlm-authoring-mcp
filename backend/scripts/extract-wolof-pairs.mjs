#!/usr/bin/env node
/*
 * Pull Wolof → French sentence pairs out of a finished teacher guide (PDF), for
 * the Wolof test (scripts/eval-wolof.mjs).
 *
 * The experts write each spoken line in Wolof with its French beside it:
 *   « Tey, lan lanu jàng ? / Qu'est-ce qu'on a appris aujourd'hui ? »
 * but the layout is not regular — a stage direction may run straight into the
 * Wolof, the French may wrap onto the next lines, and some lines carry no slash
 * at all. So this keeps PRECISION over recall: a pair survives only when the
 * Wolof before a slash and the French after it have the same number of
 * sentences, each side reads as its own language, and their lengths are
 * plausible. Everything else is dropped rather than guessed.
 *
 * Each pair is tagged `split`: lessons from --test-from on are the TEST set and
 * must never be shown to the translator as examples; earlier lessons are the
 * BANK, free to mine for terms and examples. Keeping the two apart is what keeps
 * a later score honest.
 *
 * Needs `pdftotext` (poppler) on the PATH.
 * Usage: node scripts/extract-wolof-pairs.mjs <guide.pdf> <out.jsonl> [--test-from 31]
 */
import { writeFileSync } from "node:fs";
import {
  frenchHead,
  isPlausiblePair,
  paragraphs,
  pdfText,
  withoutFrenchLead,
  withoutSpeaker,
  wolofTail,
} from "./lib/guide-text.mjs";

function* pairsIn(paragraph) {
  const pieces = paragraph.split(" / ");
  for (let i = 0; i + 1 < pieces.length; i++) {
    const wolofSentences = wolofTail(pieces[i]);
    const frenchSentences = frenchHead(pieces[i + 1]).slice(0, wolofSentences.length);
    if (!wolofSentences.length || frenchSentences.length !== wolofSentences.length) continue;
    const wo = withoutFrenchLead(withoutSpeaker(wolofSentences.join(" ")));
    const fr = withoutSpeaker(frenchSentences.join(" "));
    if (isPlausiblePair(wo, fr)) yield { wo, fr };
  }
}

function main() {
  const [pdfPath, outPath, ...flags] = process.argv.slice(2);
  if (!pdfPath || !outPath) {
    console.error("Usage: node scripts/extract-wolof-pairs.mjs <guide.pdf> <out.jsonl> [--test-from 31]");
    process.exit(1);
  }
  const testFromFlag = flags.indexOf("--test-from");
  const testFrom = testFromFlag >= 0 ? Number(flags[testFromFlag + 1]) : 31;

  const text = pdfText(pdfPath);
  const seen = new Set();
  const perLesson = new Map();
  const rows = [];
  for (const { lesson, paragraph } of paragraphs(text.split("\n"))) {
    if (lesson === 0) continue; // the front matter holds no lesson
    for (const { wo, fr } of pairsIn(paragraph)) {
      const key = `${wo}\u0000${fr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const index = (perLesson.get(lesson) ?? 0) + 1;
      perLesson.set(lesson, index);
      const id = `L${String(lesson).padStart(2, "0")}-${String(index).padStart(2, "0")}`;
      rows.push({ id, lesson, split: lesson >= testFrom ? "test" : "bank", wo, fr });
    }
  }
  writeFileSync(outPath, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  const testCount = rows.filter((row) => row.split === "test").length;
  console.log(`${rows.length} pairs from ${perLesson.size} lessons — ${testCount} test (lessons ${testFrom}+), ${rows.length - testCount} bank`);
}

main();
