#!/usr/bin/env node
/*
 * Have an LLM judge flag what is wrong in the fiches of a batch, one aspect at a time
 * (judge-core.mjs says what each aspect reads). It FLAGS; it never approves. A fiche with no flag
 * has only been passed on to a person.
 *
 * Two uses (README.md beside this file):
 *  - While fiches are written, Claude judges them inside the writing loop (write-and-judge.mjs).
 *  - Afterwards, an "impartial" judge from ANOTHER provider reads the same fiches, so what the
 *    writer and the first judge both miss surfaces (compare-judges.mjs lists where they differ).
 *
 * Run from backend/ after `npm run build`:
 *
 *   Through an API:
 *     node scripts/audit/fiche/judge/judge-fiches.mjs --work <dir> --pages <batch dir>/pages \
 *       [--provider gemini|openai|anthropic]       default gemini
 *
 *   Through an agent (a Claude agent, Gemini in Antigravity), in two steps around it:
 *     … --requests              writes <out>/requests/<fiche>.<aspect>.txt: one self-contained
 *                               request each (instructions, image paths to open, answer schema,
 *                               and the file <out>/answers/<fiche>.<aspect>.json to write)
 *     … --collect --model <who> reads those answers back
 *
 * Common options: [--out <dir>] [--fiches s001-ours,s004-ours] [--limit 5]
 *   [--aspects routine,langue] [--parallel 4] [--force]
 *   [--inline-pages]  put the guide pages inside report.html (one file to send; fine for a
 *                     sample) instead of copying them to <out>/pages/ beside it
 * <dir> holds fiches.json, inputs/ and content/. Writes <out>/<fiche>.json (default
 * <out> = <dir>/judge), <out>/summary.json and <out>/report.html, the page a person reads
 * (report.mjs). Through an API, a fiche already judged with the same prompts and model is
 * skipped unless --force.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASPECTS, inPool, judgeFiche, promptVersion, readJson, requestText, summarize, systemText, userParts } from "./judge-core.mjs";
import { providerNamed } from "./providers/index.mjs";
import { renderReport } from "./report.mjs";

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

// An agent's answer, read back from the file its request named. A missing or unreadable answer
// is recorded as an error, never as "no flags": silence must not pass for a clean fiche.
function collectedAnswer(path) {
  if (!existsSync(path)) return { error: "no answer written" };
  try {
    const answer = readJson(path);
    if (!Array.isArray(answer.signalements)) return { error: "answer has no signalements array" };
    return answer;
  } catch (error) {
    return { error: `unreadable answer: ${error.message}` };
  }
}

function writeRequests({ out, fiche, input, content, pagesDir, aspects }) {
  for (const aspect of aspects) {
    const answerPath = join(out, "answers", `${fiche.fiche}.${aspect}.json`);
    const { parts } = userParts(aspect, input, content, pagesDir);
    writeFileSync(join(out, "requests", `${fiche.fiche}.${aspect}.txt`), requestText(systemText(aspect, input), parts, answerPath));
  }
}

async function main() {
  const args = process.argv.slice(2);
  const work = option(args, "--work");
  const pagesDir = option(args, "--pages");
  if (!work || !pagesDir) throw new Error("--work and --pages are required");
  const out = option(args, "--out") ?? join(work, "judge");
  const mode = args.includes("--requests") ? "requests" : args.includes("--collect") ? "collect" : "api";
  const force = args.includes("--force");
  const aspects = (option(args, "--aspects") ?? Object.keys(ASPECTS).join(",")).split(",");
  for (const aspect of aspects) if (!ASPECTS[aspect]) throw new Error(`unknown aspect: ${aspect}`);
  const provider = mode === "api" ? await providerNamed(option(args, "--provider") ?? "gemini") : null;
  provider?.ready();

  const wanted = option(args, "--fiches")?.split(",");
  let fiches = readJson(join(work, "fiches.json")).filter((f) => !wanted || wanted.includes(f.fiche));
  fiches = fiches.filter((f) => existsSync(join(work, "content", `${f.fiche}.json`)));
  fiches = fiches.slice(0, Number(option(args, "--limit") ?? fiches.length));

  // Outside an API the model is whoever answered: say so with --model, or it reads "agent".
  const model = provider ? `${provider.name}:${provider.model}` : option(args, "--model") ?? "agent";
  const version = promptVersion(model);
  for (const dir of [".", "requests", "answers"]) mkdirSync(join(out, dir), { recursive: true });

  const verdicts = [];
  const tasks = fiches.map((fiche) => async () => {
    const target = join(out, `${fiche.fiche}.json`);
    if (mode === "api" && !force && existsSync(target) && readJson(target).promptVersion === version) {
      verdicts.push(readJson(target));
      return;
    }
    const input = readJson(join(work, "inputs", `${fiche.fiche}.json`));
    const content = readJson(join(work, "content", `${fiche.fiche}.json`));
    if (mode === "requests") return writeRequests({ out, fiche, input, content, pagesDir, aspects });

    const verdict = { ...fiche, model, promptVersion: version, judgedAt: new Date().toISOString(), aspects: {} };
    if (mode === "collect") {
      for (const aspect of aspects) verdict.aspects[aspect] = collectedAnswer(join(out, "answers", `${fiche.fiche}.${aspect}.json`));
    } else {
      verdict.aspects = await judgeFiche({ provider, input, content, pagesDir, aspects });
    }
    writeFileSync(target, JSON.stringify(verdict, null, 1));
    verdicts.push(verdict);
    const flags = Object.values(verdict.aspects).reduce((n, r) => n + (r.signalements?.length ?? 0), 0);
    const errors = Object.entries(verdict.aspects).filter(([, r]) => r.error).map(([a, r]) => `${a}: ${r.error}`);
    console.error(`${fiche.fiche}: ${flags} flag(s)${errors.length ? ` — errors: ${errors.join("; ")}` : ""}`);
  });
  await inPool(tasks, Number(option(args, "--parallel") ?? 4));

  if (mode === "requests") {
    console.error(`${fiches.length} fiches × ${aspects.length} aspects: requests in ${join(out, "requests")}, answers expected in ${join(out, "answers")}`);
    return;
  }
  const summary = { model, promptVersion: version, ...summarize(verdicts) };
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));
  const report = renderReport({
    verdicts,
    summary,
    inputsDir: join(work, "inputs"),
    contentDir: join(work, "content"),
    pagesDir,
    outDir: out,
    inlinePages: args.includes("--inline-pages"),
  });
  writeFileSync(join(out, "report.html"), report);
  console.log(JSON.stringify(summary, null, 1));
  console.error(`report: ${join(out, "report.html")}`);
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
