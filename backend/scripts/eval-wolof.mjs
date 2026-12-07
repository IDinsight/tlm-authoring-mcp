#!/usr/bin/env node
/*
 * The Wolof test: how close is our translator's Wolof to what the experts wrote?
 *
 * It takes the French side of each expert sentence pair (extracted by
 * scripts/extract-wolof-pairs.mjs), translates it exactly as the `translate` tool
 * does — same model, same prompt, same per-sentence term bank from the
 * workspace's live lexicon — and scores the result against the expert's Wolof.
 *
 * It reports three things:
 *   - chrF, 0–100: closeness letter by letter (src/translation/score.ts says why
 *     letters rather than words). Corpus-wide, per lesson, and the worst pairs.
 *   - for each lexicon term the sentences trigger: how often the EXPERT used the
 *     lexicon's Wolof word, and how often the TRANSLATOR did. A term the experts
 *     rarely follow is a lexicon entry to review with them.
 *   - every pair, so a person can read where it goes wrong.
 *
 * Only the TEST split is scored by default (lessons kept back so they are never
 * shown to the translator as examples). Run it before and after a change to the
 * translator and compare the two reports; the score alone, without a baseline,
 * says little.
 *
 * Not part of `npm test`: it calls Gemini (paid, and not repeatable to the
 * decimal) and reads the live lexicon from Firestore.
 *
 * Usage (after `npm run build`):
 *   node scripts/eval-wolof.mjs [workspace grade subject] [--pairs file.jsonl]
 *        [--split test|bank|all] [--limit N] [--no-glossary] [--lexicon terms.json]
 *        [--lexicon-patch changes.json] [--out report.json]
 * Defaults: senegal ci maths, test/fixtures/wolof/ci-maths-pilote.jsonl, test split.
 *
 * --lexicon reads the terms from a file ([{ "fr": "ensemble", "wo": "mboole" }, …])
 * instead of the live store: the way to score a proposed lexicon change before
 * anyone publishes it, and to run without store credentials.
 *
 * --lexicon-patch applies a short list of proposed changes ON TOP of the lexicon
 * read (live or --lexicon): fix a spelling everywhere, edit one entry, add one.
 * Run once without it and once with it, and the two reports differ by exactly the
 * proposal. The changes are the ones a curator would then make with edit_term /
 * add_terms, so a proposal that wins is applied as written.
 *
 * Env: GEMINI_API_KEY (GEMINI_MODEL to try another model), plus the store's
 * SERVICE_ACCOUNT_KEY_PATH (or _JSON) and TLM_BUCKET_PREFIX, as import-kg.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(resolve(REPO, "dist"))) {
  console.error("eval-wolof: dist/ not found — run `npm run build` first.");
  process.exit(1);
}

const { CONFIG } = await import(new URL("../dist/config.js", import.meta.url));
const { translateBatch, MAX_BATCH, chrfStats, addChrfStats, chrfFromStats, glossaryAgreement } =
  await import(new URL("../dist/translation/index.js", import.meta.url));
const { filterByText } = await import(new URL("../dist/server/glossary-read.js", import.meta.url));

// The translate tool hands the model at most this many terms per passage.
const TERMS_PER_PASSAGE = 40;
const WORST_SHOWN = 15;

function parseArgs(argv) {
  const flags = { pairs: resolve(REPO, "test/fixtures/wolof/ci-maths-pilote.jsonl"), split: "test", limit: Infinity, glossary: true, lexicon: null, patch: null, out: "wolof-eval.json" };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--pairs") flags.pairs = resolve(argv[++i]);
    else if (arg === "--split") flags.split = argv[++i];
    else if (arg === "--limit") flags.limit = Number(argv[++i]);
    else if (arg === "--out") flags.out = argv[++i];
    else if (arg === "--no-glossary") flags.glossary = false;
    else if (arg === "--lexicon") flags.lexicon = resolve(argv[++i]);
    else if (arg === "--lexicon-patch") flags.patch = resolve(argv[++i]);
    else positional.push(arg);
  }
  const [workspace = "senegal", grade = "ci", subject = "maths"] = positional;
  return { ...flags, workspace, grade, subject };
}

function readPairs(path, split, limit) {
  const rows = readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  return rows.filter((row) => split === "all" || row.split === split).slice(0, limit);
}

// Terms from a file, in the same shape the store yields.
function readLexiconFile(path) {
  return JSON.parse(readFileSync(path, "utf8")).map(({ fr, wo }) => ({ francais: fr, wolof: wo, renderings: { fr, wo } }));
}

const sameEntry = (entry, { fr, wo }) => entry.francais === fr && entry.wolof === wo;

function withText(entry, from, to) {
  const swap = (text) => (typeof text === "string" ? text.split(from).join(to) : text);
  const renderings = Object.fromEntries(Object.entries(entry.renderings).map(([language, text]) => [language, swap(text)]));
  return { francais: swap(entry.francais), wolof: swap(entry.wolof), renderings };
}

/*
 * Apply a proposal's changes, in order, to the lexicon. Each change is one of:
 *   { action: "replaceText", from, to }       — in every entry (a misspelt letter)
 *   { action: "edit", match: { fr, wo }, set: { fr?, wo? } }
 *   { action: "add", fr, wo }
 * An edit whose entry is not in the lexicon is an error, not a silent no-op: the
 * proposal was written against a lexicon that has since changed.
 */
function applyLexiconPatch(lexicon, changes) {
  let entries = lexicon;
  const summary = { rewritten: 0, edited: 0, added: 0 };
  for (const change of changes) {
    if (change.action === "replaceText") {
      entries = entries.map((entry) => {
        const changed = withText(entry, change.from, change.to);
        if (JSON.stringify(changed) !== JSON.stringify(entry)) summary.rewritten++;
        return changed;
      });
    } else if (change.action === "edit") {
      const matches = entries.filter((entry) => sameEntry(entry, change.match));
      if (!matches.length) throw new Error(`lexicon patch: no entry « ${change.match.fr} → ${change.match.wo} »`);
      entries = entries.map((entry) => {
        if (!sameEntry(entry, change.match)) return entry;
        const fr = change.set.fr ?? entry.francais;
        const wo = change.set.wo ?? entry.wolof;
        return { francais: fr, wolof: wo, renderings: { ...entry.renderings, fr, wo } };
      });
      summary.edited += matches.length;
    } else if (change.action === "add") {
      entries = [...entries, { francais: change.fr, wolof: change.wo, renderings: { fr: change.fr, wo: change.wo } }];
      summary.added++;
    } else {
      throw new Error(`lexicon patch: unknown action « ${change.action} »`);
    }
  }
  return { entries, summary };
}

// The workspace's published lexicon, narrowed to the subject — what `translate` reads.
async function readLexicon({ workspace, grade, subject }) {
  const { createFirestoreKgStore } = await import(new URL("../dist/kg-store/index.js", import.meta.url));
  const { glossaryNamespace, isLexiconNode, parseEntry, entryApplies } = await import(new URL("../dist/glossary/index.js", import.meta.url));
  const store = createFirestoreKgStore();
  const namespace = glossaryNamespace(workspace);
  const pointer = await store.readPointer(namespace);
  if (!pointer) throw new Error(`no lexicon published at ${namespace}`);
  const nodes = await store.listNodes(namespace, pointer.publishedSlot);
  return nodes
    .filter(isLexiconNode)
    .map(parseEntry)
    .filter((entry) => entryApplies(entry, { subject, grade }))
    .map((entry) => ({ francais: entry.renderings.fr ?? "", wolof: entry.renderings.wo ?? null, renderings: entry.renderings }));
}

async function translateAll(pairs, termsFor) {
  const results = [];
  for (let start = 0; start < pairs.length; start += MAX_BATCH) {
    const chunk = pairs.slice(start, start + MAX_BATCH);
    const batch = await translateBatch({ texts: chunk.map((pair) => pair.fr), direction: "fr>wo", glossaryFor: termsFor });
    results.push(...batch);
    console.error(`  translated ${Math.min(start + MAX_BATCH, pairs.length)} / ${pairs.length}`);
  }
  return results;
}

// Per lexicon term: in how many sentences it came up, and who used its Wolof word.
function tallyTerms(items) {
  const tally = new Map();
  for (const item of items) {
    const expert = glossaryAgreement(item.terms, item.expert);
    const machine = glossaryAgreement(item.terms, item.machine);
    for (const term of item.terms) {
      const key = `${term.francais}\u0000${term.wolof}`;
      const row = tally.get(key) ?? { francais: term.francais, wolof: term.wolof, sentences: 0, expertUsed: 0, translatorUsed: 0 };
      row.sentences++;
      if (expert.followed.includes(term)) row.expertUsed++;
      if (machine.followed.includes(term)) row.translatorUsed++;
      tally.set(key, row);
    }
  }
  // The terms the experts most often wrote differently come first.
  return [...tally.values()].sort((a, b) => a.expertUsed / a.sentences - b.expertUsed / b.sentences || b.sentences - a.sentences);
}

function corpusChrf(items) {
  return chrfFromStats(items.map((item) => item.stats).reduce(addChrfStats));
}

function byLesson(items) {
  const lessons = new Map();
  for (const item of items) lessons.set(item.lesson, [...(lessons.get(item.lesson) ?? []), item]);
  return [...lessons.entries()].sort(([a], [b]) => a - b).map(([lesson, rows]) => ({ lesson, pairs: rows.length, chrf: round(corpusChrf(rows)) }));
}

const round = (value) => Math.round(value * 10) / 10;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!CONFIG.gemini.apiKey) {
    console.error("eval-wolof: GEMINI_API_KEY is not set — the test needs the same translator the server uses.");
    process.exit(1);
  }

  const pairs = readPairs(args.pairs, args.split, args.limit);
  const baseLexicon = !args.glossary ? [] : args.lexicon ? readLexiconFile(args.lexicon) : await readLexicon(args);
  let lexicon = baseLexicon;
  if (args.patch) {
    const { entries, summary } = applyLexiconPatch(baseLexicon, JSON.parse(readFileSync(args.patch, "utf8")).changes);
    lexicon = entries;
    console.error(`eval-wolof: lexicon patch — ${summary.rewritten} entries respelt, ${summary.edited} edited, ${summary.added} added`);
  }
  const termsFor = (text) => filterByText(lexicon, text, TERMS_PER_PASSAGE).filter((term) => term.wolof).map(({ francais, wolof }) => ({ francais, wolof }));
  console.error(`eval-wolof: ${pairs.length} pairs (${args.split}), ${lexicon.length} lexicon terms, model ${CONFIG.gemini.model}`);

  const results = await translateAll(pairs, termsFor);
  const failed = results.filter((result) => !result.ok);
  const items = pairs.flatMap((pair, i) => {
    const result = results[i];
    if (!result.ok) return [];
    const stats = chrfStats(result.translation, pair.wo);
    return [{ id: pair.id, lesson: pair.lesson, french: pair.fr, expert: pair.wo, machine: result.translation, chrf: round(chrfFromStats(stats)), stats, terms: termsFor(pair.fr) }];
  });
  if (!items.length) throw new Error(`every translation failed; first error: ${failed[0]?.error}`);

  const report = {
    ranAt: new Date().toISOString(),
    model: CONFIG.gemini.model,
    pairsFile: args.pairs,
    split: args.split,
    glossary: args.glossary ? (args.lexicon ?? "live store") : false,
    lexiconPatch: args.patch,
    lexiconTerms: lexicon.length,
    scored: items.length,
    failed: failed.map((result) => ({ id: pairs[result.index].id, error: result.error })),
    chrf: round(corpusChrf(items)),
    byLesson: byLesson(items),
    terms: tallyTerms(items),
    worst: [...items].sort((a, b) => a.chrf - b.chrf).slice(0, WORST_SHOWN).map(({ id, french, expert, machine, chrf }) => ({ id, chrf, french, expert, machine })),
    items: items.map(({ stats, ...rest }) => rest),
  };
  writeFileSync(args.out, JSON.stringify(report, null, 2) + "\n");

  console.log(`chrF ${report.chrf} over ${report.scored} pairs${failed.length ? ` (${failed.length} failed)` : ""} — report in ${args.out}`);
  for (const term of report.terms.slice(0, 10)) {
    console.log(`  ${term.francais} → ${term.wolof}: expert ${term.expertUsed}/${term.sentences}, translator ${term.translatorUsed}/${term.sentences}`);
  }
}

await main();
