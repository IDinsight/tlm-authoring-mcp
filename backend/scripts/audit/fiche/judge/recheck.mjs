/*
 * Runs the free checks (fiche-checks.mjs) again over fiches already written, with no model, so a
 * check added today finds every older fiche with the same fault. This is how a defect fixed once
 * (DEFECTS.md) is looked for everywhere else: add or tighten the check, run this, redo what it lists.
 *
 * From backend/:
 *   node scripts/audit/fiche/judge/recheck.mjs --work <dir> [--work <dir> …] [--inputs <dir>] [--check AUTO-graphie]
 *
 * <dir> is a batch's work directory (fiches.json, inputs/, loop/). --inputs reads each fiche's input
 * from <inputs>/<batch>/inputs/ instead, for inputs rebuilt by a newer prepare-fiche-inputs.py; the
 * fiche itself is always the last draft in <dir>/loop/content/. Prints one line per failing fiche
 * and, last, a JSON object { "<dir>": ["<fiche>", …] } that write-and-judge.mjs --fiches can take.
 */
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { checkFiche } from "./fiche-checks.mjs";
import { readJson } from "./judge-core.mjs";

function optionsNamed(args, name) {
  return args.flatMap((arg, index) => (arg === name && args[index + 1] ? [args[index + 1]] : []));
}

function main() {
  const args = process.argv.slice(2);
  const works = optionsNamed(args, "--work");
  if (!works.length) throw new Error("--work is required");
  const [rebuiltInputs] = optionsNamed(args, "--inputs");
  const onlyChecks = new Set(optionsNamed(args, "--check"));

  const failing = {};
  for (const work of works) {
    const loop = join(work, "loop");
    if (!existsSync(join(loop, "loop.json"))) continue; // an integration week: no séances, no fiches
    const states = readJson(join(loop, "loop.json")).fiches;
    for (const fiche of Object.keys(states)) {
      const contentPath = join(loop, "content", `${fiche}.json`);
      if (!existsSync(contentPath)) continue;
      const inputDir = rebuiltInputs ? join(rebuiltInputs, basename(work), "inputs") : join(work, "inputs");
      const problems = checkFiche(readJson(join(inputDir, `${fiche}.json`)), readJson(contentPath))
        .filter((problem) => !onlyChecks.size || onlyChecks.has(problem.controle));
      if (!problems.length) continue;
      (failing[work] ??= []).push(fiche);
      console.log(`${basename(work)} ${fiche} (${states[fiche].state}): ${problems.map((p) => p.controle).join(", ")}`);
    }
  }
  console.log(JSON.stringify(failing));
}

main();
