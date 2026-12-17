#!/usr/bin/env node
/*
 * Write each fiche, judge it, and rewrite it until the judge finds nothing it lays on the fiche,
 * at most --rounds times. No fiche leaves this loop approved: the best it gets is "ready for an
 * expert", and the chatbot serves only fiches an expert approved.
 *
 *   round 1   the writer writes the fiche from its séance            (write-fiche.mjs)
 *             free checks read it, no model (fiche-checks.mjs); what they find goes back to the
 *             writer once before the judge is paid to read the draft
 *             the judge reads it against the guide's pages            (judge-core.mjs)
 *   then      if the judge lays a flag on the fiche itself, the writer rewrites it with those
 *             flags in hand, and the judge reads the new draft afresh
 *
 * Each fiche ends in one of three states:
 *   ready      nothing left for the writer to fix. Faults the guide itself prints may remain:
 *              fiches keep the guide's words, mistakes included; the report lists them.
 *   held       still flagged after the last round, by the judge or a free check: a person looks
 *              before anything else happens.
 *   incomplete a call failed (or was refused): the fiche was not fully judged.
 *
 * Writer and judge both run on Claude (Anthropic); the judge never sees the writer's notes, only
 * the fiche and the guide. The impartial second read, from another provider, is judge-fiches.mjs
 * run on this loop's output afterwards.
 *
 * From backend/ after `npm run build`, with Anthropic credentials (`ant auth login`, or
 * ANTHROPIC_API_KEY):
 *
 *   node scripts/audit/fiche/judge/write-and-judge.mjs --work <dir> --pages <batch dir>/pages \
 *     [--out <dir>] [--fiches s001-ours,s004-ours] [--limit 5] [--rounds 3] [--parallel 2]
 *     [--inline-pages] [--force] [--review <notes.json>]
 *
 * --review takes a person's decisions from the review screen, { "<fiche>": ["note", …] }. Each fiche
 * it names is done again, starting from its last draft rewritten with those notes rather than from
 * a blank page; the notes stay with every later rewrite, ranked above the judge's flags.
 *
 * <dir> holds fiches.json and inputs/ (the séances). <out> (default <dir>/loop) becomes a work
 * directory of its own, so the impartial judge can run on it with --work <out>:
 *   fiches.json, inputs/          copied from <dir>
 *   content/<fiche>.json          the last draft
 *   judge/<fiche>.json            the judge's verdict on it; judge/report.html, the page to read
 *   rounds/<fiche>.r<N>.content.json and .verdict.json   every draft and verdict, in order
 *   loop.json                     each fiche's state, rounds and cost, and the batch's totals
 * A fiche already in loop.json is skipped unless --force, so a stopped run picks up where it was.
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkFiche } from "./fiche-checks.mjs";
import { addUsage, hasErrors, inPool, judgeFiche, promptVersion, readJson, summarize, usageOf, writerFixable } from "./judge-core.mjs";
import { providerNamed } from "./providers/index.mjs";
import { renderReport, verdictOf } from "./report.mjs";
import { writeFiche } from "./write-fiche.mjs";

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 1));

/**
 * One fiche through the loop. Returns its record for loop.json: state, rounds, cost, and the
 * flags left for the writer at the end (none when ready).
 */
export async function loopOne({ fiche, provider, out, pagesDir, maxRounds, version, notes = null }) {
  const input = readJson(join(out, "inputs", `${fiche.fiche}.json`));
  const usages = [];
  const rounds = [];
  // A reviewed fiche starts from its last draft and the person's notes, not from a blank page.
  let rewrite = notes ? { content: readJson(join(out, "content", `${fiche.fiche}.json`)), flags: [], notes } : null;
  let content = null;
  let verdict = null;
  let writerError = null;

  for (let round = 1; round <= maxRounds; round += 1) {
    try {
      const written = await writeFiche({ provider, input, rewrite });
      content = written.content;
      usages.push(written.usage);
    } catch (error) {
      writerError = `writer, round ${round}: ${provider.describeError(error)}`;
      break;
    }
    // What the free checks find goes back to the writer once, before the judge reads the draft.
    const checked = checkFiche(input, content);
    if (checked.length) {
      writeJson(join(out, "rounds", `${fiche.fiche}.r${round}.checks.json`), checked);
      try {
        const fixed = await writeFiche({ provider, input, rewrite: { content, flags: checked, fromChecks: true, ...(notes ? { notes } : {}) } });
        content = fixed.content;
        usages.push(fixed.usage);
      } catch (error) {
        writerError = `writer after checks, round ${round}: ${provider.describeError(error)}`;
        break;
      }
    }
    const checksLeft = checkFiche(input, content).length;
    writeJson(join(out, "rounds", `${fiche.fiche}.r${round}.content.json`), content);

    const aspects = await judgeFiche({ provider, input, content, pagesDir });
    verdict = { ...fiche, model: `${provider.name}:${provider.model}`, promptVersion: version, judgedAt: new Date().toISOString(), round, aspects };
    usages.push(usageOf(aspects));
    writeJson(join(out, "rounds", `${fiche.fiche}.r${round}.verdict.json`), verdict);

    const fixable = writerFixable(verdict);
    rounds.push({ round, checks: checked.length, checksLeft, verdict: verdictOf(verdict), fixable: fixable.length, errors: hasErrors(verdict) });
    if (hasErrors(verdict) || fixable.length === 0) break;
    rewrite = { content, flags: fixable, ...(notes ? { notes } : {}) };
  }

  const cost = addUsage(usages);
  if (!verdict) return { fiche: fiche.fiche, state: "incomplete", rounds, error: writerError, cost };
  // A rewrite that failed leaves the last judged draft standing, still marked incomplete.
  const lastJudged = writerError ? readJson(join(out, "rounds", `${fiche.fiche}.r${verdict.round}.content.json`)) : content;
  writeJson(join(out, "content", `${fiche.fiche}.json`), lastJudged);
  writeJson(join(out, "judge", `${fiche.fiche}.json`), verdict);
  const left = writerFixable(verdict);
  // A free check the last rewrite did not clear holds the fiche as surely as a judge's flag: an
  // empty step means the writer had nothing to write it from, and a person has to look.
  const checksLeft = checkFiche(input, lastJudged).length;
  const state = writerError || hasErrors(verdict) ? "incomplete" : left.length || checksLeft ? "held" : "ready";
  return { fiche: fiche.fiche, state, rounds, flagsLeft: left.length, checksLeft, cost, ...(writerError ? { error: writerError } : {}) };
}

function batchTotals(records) {
  const byState = {};
  for (const record of Object.values(records)) byState[record.state] = (byState[record.state] ?? 0) + 1;
  const cost = addUsage(Object.values(records).map((record) => record.cost));
  const fiches = Object.keys(records).length;
  const perFiche = cost.dollars == null || !fiches ? null : cost.dollars / fiches;
  return { fiches, byState, cost, dollarsPerFiche: perFiche };
}

async function main() {
  const args = process.argv.slice(2);
  const work = option(args, "--work");
  const pagesDir = option(args, "--pages");
  if (!work || !pagesDir) throw new Error("--work and --pages are required");
  const out = option(args, "--out") ?? join(work, "loop");
  const maxRounds = Number(option(args, "--rounds") ?? 3);
  const provider = await providerNamed("anthropic");
  provider.ready();
  const version = promptVersion(`${provider.name}:${provider.model}`);

  for (const dir of ["inputs", "content", "judge", "rounds"]) mkdirSync(join(out, dir), { recursive: true });
  // The output stays a whole work directory, whichever fiches this run takes on: --fiches or --limit
  // narrows what is written, never what the report, the renderer or the impartial judge see.
  const fiches = readJson(join(work, "fiches.json"));
  writeJson(join(out, "fiches.json"), fiches);
  for (const fiche of fiches) copyFileSync(join(work, "inputs", `${fiche.fiche}.json`), join(out, "inputs", `${fiche.fiche}.json`));
  const wanted = option(args, "--fiches")?.split(",");
  let selected = fiches.filter((f) => !wanted || wanted.includes(f.fiche));
  selected = selected.slice(0, Number(option(args, "--limit") ?? selected.length));

  const loopPath = join(out, "loop.json");
  const records = existsSync(loopPath) ? readJson(loopPath).fiches : {};
  const reviewPath = option(args, "--review");
  const review = reviewPath ? readJson(reviewPath) : {};
  const redo = (f) => args.includes("--force") || Boolean(review[f.fiche]) || !records[f.fiche] || records[f.fiche].state === "incomplete";
  const todo = selected.filter(redo);

  const tasks = todo.map((fiche) => async () => {
    const record = await loopOne({ fiche, provider, out, pagesDir, maxRounds, version, notes: review[fiche.fiche] ?? null });
    records[fiche.fiche] = record;
    // Saved after every fiche, so a stopped run loses at most the fiches in flight.
    writeJson(loopPath, { model: `${provider.name}:${provider.model}`, maxRounds, fiches: records, totals: batchTotals(records) });
    const dollars = record.cost.dollars == null ? "" : ` — $${record.cost.dollars.toFixed(2)}`;
    console.error(`${fiche.fiche}: ${record.state} after ${record.rounds.length} round(s)${dollars}${record.error ? ` — ${record.error}` : ""}`);
  });
  await inPool(tasks, Number(option(args, "--parallel") ?? 2));

  const verdicts = fiches.filter((f) => existsSync(join(out, "judge", `${f.fiche}.json`))).map((f) => readJson(join(out, "judge", `${f.fiche}.json`)));
  const summary = { model: `${provider.name}:${provider.model}`, promptVersion: version, ...summarize(verdicts) };
  writeJson(join(out, "judge", "summary.json"), summary);
  const report = renderReport({
    verdicts,
    summary,
    inputsDir: join(out, "inputs"),
    contentDir: join(out, "content"),
    pagesDir,
    outDir: join(out, "judge"),
    inlinePages: args.includes("--inline-pages"),
  });
  writeFileSync(join(out, "judge", "report.html"), report);
  console.log(JSON.stringify(batchTotals(records), null, 1));
  console.error(`report: ${join(out, "judge", "report.html")}`);
}

// Run only as a script, so a test can drive loopOne with a stand-in provider.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message ?? error);
    process.exit(1);
  });
}
