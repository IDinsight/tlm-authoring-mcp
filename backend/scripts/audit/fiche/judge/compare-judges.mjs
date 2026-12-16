#!/usr/bin/env node
/*
 * Where two judges disagree on the same fiches: the Claude judge of the writing loop and an
 * impartial one from another provider (judge-fiches.mjs --provider gemini|openai). Agreement says
 * little; a line one judge flags and the other passes is where a person should look first, and
 * where a judge prompt may need tuning.
 *
 * With --experts it also scores each judge against people. The review screen does not record a
 * verdict yet (only free-text remarks), so the file is written by hand or exported later, in this
 * shape: { "s004-ours": "ok", "s009-ours": "a_corriger" }. "ok" = an expert would send it as is.
 *
 *   node scripts/audit/fiche/judge/compare-judges.mjs --a <loop>/judge --b <impartial out> \
 *     [--experts experts.json] [--out <dir>]
 *
 * Writes <out>/comparaison.md (for people, in French) and <out>/comparaison.json. <out> defaults
 * to --b.
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readJson, writerFixable } from "./judge-core.mjs";
import { flagsOf, verdictOf } from "./report.mjs";

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

// A judge's verdicts by fiche, from the <fiche>.json files of its output directory.
function verdictsIn(dir) {
  const verdicts = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json") || file === "summary.json") continue;
    const verdict = readJson(join(dir, file));
    if (verdict.aspects) verdicts[verdict.fiche] = verdict;
  }
  return verdicts;
}

// The bullets a flag points at: "P2.E3", or several in one repère ("P2.E3, P3.E1").
const labelsOf = (flag) => String(flag.repere ?? "").split(/[,;\s]+/).filter((label) => /^(P\d|ID)/.test(label));

function flaggedLines(verdict) {
  const lines = new Map();
  for (const flag of flagsOf(verdict)) for (const label of labelsOf(flag)) if (!lines.has(label)) lines.set(label, flag);
  return lines;
}

// "Clean" for a judge = nothing left for the writer: the fiche would go to an expert as is. A fault
// printed in the guide does not count, since the fiche keeps the guide's words.
const judgedClean = (verdict) => writerFixable(verdict).length === 0;

function compareFiche(a, b) {
  const linesA = flaggedLines(a);
  const linesB = flaggedLines(b);
  const onlyA = [...linesA].filter(([label]) => !linesB.has(label)).map(([label, flag]) => ({ label, resume: flag.resume }));
  const onlyB = [...linesB].filter(([label]) => !linesA.has(label)).map(([label, flag]) => ({ label, resume: flag.resume }));
  const both = [...linesA.keys()].filter((label) => linesB.has(label));
  return {
    fiche: a.fiche,
    verdictA: verdictOf(a),
    verdictB: verdictOf(b),
    cleanA: judgedClean(a),
    cleanB: judgedClean(b),
    both,
    onlyA,
    onlyB,
  };
}

// Against experts: a judge that passes a fiche the expert would correct MISSED something; one that
// holds a fiche the expert would send raised a FALSE ALARM. The first matters more.
function scoreAgainstExperts(rows, experts, side) {
  const score = { fiches: 0, agree: 0, missed: [], falseAlarm: [] };
  for (const row of rows) {
    const expert = experts[row.fiche];
    if (!expert) continue;
    score.fiches += 1;
    const judgeClean = side === "A" ? row.cleanA : row.cleanB;
    const expertClean = expert === "ok";
    if (judgeClean === expertClean) score.agree += 1;
    else if (judgeClean) score.missed.push(row.fiche);
    else score.falseAlarm.push(row.fiche);
  }
  return score;
}

function markdown({ modelA, modelB, rows, experts }) {
  const out = [`# Deux juges sur les mêmes fiches`, "", `- Juge A : ${modelA}`, `- Juge B : ${modelB}`, ""];
  const sameCall = rows.filter((row) => row.cleanA === row.cleanB).length;
  out.push(`Sur ${rows.length} fiches, les deux juges prennent la même décision (à corriger ou non) pour ${sameCall}.`, "");
  out.push("| Fiche | Juge A | Juge B | Lignes vues par les deux | Vues par A seul | Vues par B seul |", "|---|---|---|---|---|---|");
  for (const row of rows) {
    out.push(`| ${row.fiche} | ${row.verdictA} | ${row.verdictB} | ${row.both.length} | ${row.onlyA.length} | ${row.onlyB.length} |`);
  }
  out.push("", "## Où regarder d'abord", "", "Les lignes qu'un seul juge signale, fiche par fiche :", "");
  for (const row of rows) {
    if (!row.onlyA.length && !row.onlyB.length) continue;
    out.push(`### ${row.fiche}`, "");
    for (const item of row.onlyA) out.push(`- **A seul**, ${item.label} : ${item.resume}`);
    for (const item of row.onlyB) out.push(`- **B seul**, ${item.label} : ${item.resume}`);
    out.push("");
  }
  if (experts) {
    out.push("## Face aux experts", "");
    for (const [side, score] of Object.entries(experts)) {
      out.push(`- Juge ${side} : d'accord avec l'expert sur ${score.agree} fiches sur ${score.fiches}. ` +
        `Laissé passer une fiche à corriger : ${score.missed.length ? score.missed.join(", ") : "aucune"}. ` +
        `Retenu une fiche envoyable : ${score.falseAlarm.length ? score.falseAlarm.join(", ") : "aucune"}.`);
    }
    out.push("");
  }
  return out.join("\n");
}

function main() {
  const args = process.argv.slice(2);
  const dirA = option(args, "--a");
  const dirB = option(args, "--b");
  if (!dirA || !dirB) throw new Error("--a and --b are required (two judges' output directories)");
  const out = option(args, "--out") ?? dirB;
  const a = verdictsIn(dirA);
  const b = verdictsIn(dirB);
  const shared = Object.keys(a).filter((fiche) => b[fiche]).sort();
  if (!shared.length) throw new Error("the two directories judge no fiche in common");
  const rows = shared.map((fiche) => compareFiche(a[fiche], b[fiche]));

  const expertsPath = option(args, "--experts");
  const expertVerdicts = expertsPath && existsSync(expertsPath) ? readJson(expertsPath) : null;
  const experts = expertVerdicts ? { A: scoreAgainstExperts(rows, expertVerdicts, "A"), B: scoreAgainstExperts(rows, expertVerdicts, "B") } : null;

  const modelA = a[shared[0]].model;
  const modelB = b[shared[0]].model;
  writeFileSync(join(out, "comparaison.json"), JSON.stringify({ modelA, modelB, rows, experts }, null, 1));
  writeFileSync(join(out, "comparaison.md"), markdown({ modelA, modelB, rows, experts }));
  console.error(`${rows.length} fiches compared: ${join(out, "comparaison.md")}`);
}

try {
  main();
} catch (error) {
  console.error(error.message ?? error);
  process.exit(1);
}
