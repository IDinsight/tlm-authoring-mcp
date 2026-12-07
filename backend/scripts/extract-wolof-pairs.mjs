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
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const FRENCH_WORDS = new Set(`le la les des du un une est et que qui à au aux en dans sur pour par
avec vous nous il elle ils on ce cette ces mon ma mes ton ta tes son sa ses leur leurs quel quelle
quels quelles combien où comment pourquoi est-ce montre montrez dit écris écrivez mets mettez
regarde regardez observe observez dessin signe réponse aujourd'hui avons allons appris ensemble
image objet objets plus moins qu'est-ce nombre nombres élèves enfant enfants je tu ne pas fait faire`.split(/\s+/));

const WOLOF_WORDS = new Set(`yi bi ci la ak mu ngi dañuy danuy nanu lanu ngeen leen yu bu ba mi
ma naa nga ñu ñoo moo mooy lan ban fan ñaata naka tey jàng tontu li màndarga nataal mboole mboolem
am ab aw benn ñaar ñett bokk bokkul yëf këf xoolal xoolleen bindal bindleen tegal sottil wax ndax
kon ngir dafa dañu lañu lañuy mën def ay sa sunu seen seeni gis`.split(/\s+/));

// Words both languages use (« la », « ma », « sa »…). They may not decide that a
// stretch of Wolof still holds French.
const SHARED_WORDS = new Set(["la", "a", "ma", "sa", "ta", "ba", "mu", "am", "def"]);

// Page furniture: running footers, page and time marks, the section names printed
// as headings. Each ends the paragraph it interrupts.
const FURNITURE = /^(Pilote Approche.*|\d+|p\. ?\d+|\d+ min|Je fais|Nous faisons|Tu fais|Je retiens|Modelage|Révision|Rappel|Objectivation|Évaluation|Mise en situation|Séance \d.*|CONSOLIDATION.*|Semaine \d+)$/;
const LESSON_HEADING = /^(?:Semaine \d+\s+)?Leçon (\d+)\b/;
const SENTENCE_BREAK = /(?<=[.?!])\s+(?=[A-ZÀ-ÖØ-Ý•«(])/u;
const STAGE_DIRECTION = /^(E[. ]|•\s*E[. ])/;

const normalize = (word) => word.toLowerCase().replace(/’/g, "'").replace(/^[.,;:?!«»()•\-'"]+|[.,;:?!«»()•\-'"]+$/g, "").normalize("NFC");

function languageOf(text) {
  const words = text.split(/\s+/).map(normalize);
  const french = words.filter((w) => FRENCH_WORDS.has(w)).length;
  // Letters only Wolof uses settle a tie between the word lists.
  const wolof = words.filter((w) => WOLOF_WORDS.has(w)).length + 2 * (text.match(/[ñŋë]/g) ?? []).length;
  if (french === wolof) return "unknown";
  return french > wolof ? "fr" : "wo";
}

const sentencesOf = (text) => text.split(SENTENCE_BREAK).map((s) => s.trim()).filter(Boolean);

// Yields { lesson, paragraph }, with page furniture removed.
function* paragraphs(lines) {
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

const withoutSpeaker = (text) => text.replace(/^(E\. ?dit ?:|E\. demande.*?:|Objectivation ?:)\s*/, "").trim();

/*
 * A French stage direction glued to the front of the Wolof, with no full stop
 * between them (« E. attire l'attention … Ci ban kër … »), survives sentence
 * splitting. Cut at the first capitalised word after which no French remains.
 */
function withoutFrenchLead(text) {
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
function wolofTail(piece) {
  const tail = [];
  for (const sentence of sentencesOf(piece).reverse()) {
    if (languageOf(sentence) === "fr") break;
    tail.unshift(sentence);
  }
  return tail;
}

// The French sentences that open the piece after a slash, up to the next stage direction.
function frenchHead(piece) {
  const head = [];
  for (const sentence of sentencesOf(piece)) {
    if (languageOf(sentence) === "wo" || STAGE_DIRECTION.test(sentence)) break;
    head.push(sentence.replace(/\s+•\s*E[. ].*$/, ""));
  }
  return head;
}

function isPlausiblePair(wo, fr) {
  if (languageOf(wo) !== "wo" || languageOf(fr) !== "fr") return false;
  if (wo.includes("Réponse")) return false; // French leaking into the Wolof side
  const lengthRatio = wo.length / Math.max(fr.length, 1);
  return fr.length >= 8 && lengthRatio >= 0.4 && lengthRatio <= 2.5;
}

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

  const text = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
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
