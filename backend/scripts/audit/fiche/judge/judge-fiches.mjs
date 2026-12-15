#!/usr/bin/env node
/*
 * Have an LLM judge flag what is wrong in the fiches of a batch, one aspect at a time.
 *
 * Each fiche is read four times, once per aspect (prompts/<aspect>.md, after prompts/commun.md):
 * does it follow its routine, does it teach what the guide says, is its French right for a
 * Senegalese CI teacher, is the bilingual design kept. Each read gets only what that aspect needs:
 * the séance as the fiche writer saw it (inputs/<fiche>.json), the guide's own pages as images
 * (they keep the columns and drawn symbols the PDF's text loses), and the fiche the writer
 * returned (content/<fiche>.json), every bullet labelled so a flag can point at it.
 *
 * The judge runs on Gemini, not on the model that wrote the fiches, so it does not share the
 * writer's blind spots (docs/design-notes/fiche-quality.md). It FLAGS; it never approves. A fiche
 * with no flag has only been passed on to a person.
 *
 * Two ways to run it, from backend/ after `npm run build`:
 *
 *   Through the Gemini API (GEMINI_API_KEY set, GEMINI_MODEL to change model):
 *     node scripts/audit/fiche/judge/judge-fiches.mjs --work <dir> --pages <batch dir>/pages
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
 * <dir> holds fiches.json, inputs/ and content/ (prepare-fiche-inputs.py and the writers).
 * Writes <out>/<fiche>.json (default <out> = <dir>/judge), <out>/summary.json and <out>/report.html,
 * the page a person reads (report.mjs). Through the API,
 * a fiche already judged with the same prompts and model is skipped unless --force.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { guidePages, labelledFiche } from "./fiche-source.mjs";
import { renderReport, verdictOf } from "./report.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { CONFIG } = await import(new URL("../../../../dist/config.js", import.meta.url));

// Which inputs each aspect reads. French gets the guide's text but not its pages: it needs the
// text to tell a writer's mistake from one the guide itself prints (« Elle vraiment est une bonne
// maman. » is the guide's), and the pages would only tempt it into checking content.
const ASPECTS = {
  routine: { seance: true, pages: true },
  fidelite: { seance: true, pages: true },
  langue: { seance: true, pages: false },
  bilingue: { seance: true, pages: true },
};

const LANGUAGE_NAMES = { Pulaar: "pulaar", Wolof: "wolof", Seereer: "seereer", Sereer: "seereer" };

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    signalements: {
      type: "array",
      items: {
        type: "object",
        properties: {
          controle: { type: "string", description: "Le code du contrôle : R1, F3, L2, B4…" },
          gravite: { type: "string", enum: ["bloquant", "a_revoir"] },
          resume: { type: "string", description: "Le problème en une phrase courte, sans code ni jargon." },
          repere: { type: "string", description: "Le repère de la puce : P2.E3, ID.contenu…" },
          fiche: { type: "string", description: "Le passage de la fiche, mot pour mot." },
          guide: { type: "string", description: "Le passage du guide, mot pour mot, ou « absent »." },
          pourquoi: { type: "string" },
          correction: { type: "string" },
          origine: {
            type: "string",
            enum: ["fiche", "guide"],
            description: "« guide » quand la fiche reprend mot pour mot un défaut que le guide imprime.",
          },
        },
        required: ["controle", "gravite", "resume", "repere", "fiche", "guide", "pourquoi"],
      },
    },
    non_verifie: { type: "array", items: { type: "string" } },
  },
  required: ["signalements", "non_verifie"],
};

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const prompt = (name) => readFileSync(join(here, "prompts", `${name}.md`), "utf8");

// One hash over every prompt and the model: a verdict is only reused if both are unchanged.
function promptVersion(model) {
  const hash = createHash("sha256");
  for (const name of ["commun", ...Object.keys(ASPECTS)]) hash.update(prompt(name));
  hash.update(model);
  return hash.digest("hex").slice(0, 12);
}

function systemText(aspect, input) {
  const language = LANGUAGE_NAMES[input.header.edition] ?? input.header.edition.toLowerCase();
  return `${prompt("commun")}\n\n${prompt(aspect)}`.replaceAll("{{langue}}", language);
}

// The fiche as labelled lines, the labels the judge cites and the report marks (fiche-source.mjs).
function numberedFiche(content) {
  const { identity, phases } = labelledFiche(content);
  const lines = identity.map((line) => `${line.label} : ${line.text}`);
  for (const phase of phases) {
    const activity = phase.activity ? ` — ${phase.activity}` : "";
    lines.push("", `${phase.label} — phase ${phase.phase}${activity} — ${phase.minutes ?? "?"} min — ${phase.modality}`);
    for (const line of [...phase.teacher, ...phase.pupils]) lines.push(`${line.label} : ${line.text}`);
  }
  return lines.join("\n");
}

function userParts(aspect, input, content, pagesDir) {
  const parts = [];
  const missing = [];
  if (ASPECTS[aspect].seance) {
    const { number, ...seance } = input;
    parts.push({ text: `LA SÉANCE\n\n${JSON.stringify(seance, null, 1)}` });
  } else {
    const { edition, week, day } = input.header;
    parts.push({ text: `LA SÉANCE : ${input.title}, édition ${edition}, semaine ${week}, jour ${day}, séance en ${input.language}.` });
  }
  if (ASPECTS[aspect].pages) {
    for (const { tome, page, file } of guidePages(input)) {
      const path = join(pagesDir, file);
      if (!existsSync(path)) {
        missing.push(file);
        parts.push({ text: `(La page ${page} du tome ${tome} n'a pas pu être fournie.)` });
        continue;
      }
      parts.push({ text: `LES PAGES DU GUIDE — page ${page}, tome ${tome} :` });
      parts.push({ inlineData: { mimeType: "image/jpeg", data: readFileSync(path).toString("base64") }, path });
    }
  }
  parts.push({ text: `LA FICHE\n\n${numberedFiche(content)}` });
  return { parts, missing };
}

// A request as one self-contained text file, for an agent that is not called through the API
// (a Claude agent, Gemini in Antigravity): the images become paths to open, the schema is spelled out.
function asText(system, parts, answerPath) {
  const body = parts.map((p) => p.text ?? `[IMAGE — ouvrez ce fichier et lisez-le : ${p.path}]`);
  return [
    `=== SYSTÈME ===\n${system}`,
    `=== MESSAGE ===\n${body.join("\n\n")}`,
    `=== SCHÉMA DE RÉPONSE (JSON) ===\n${JSON.stringify(RESPONSE_SCHEMA, null, 1)}`,
    `=== OÙ ÉCRIRE LA RÉPONSE ===\nÉcrivez l'objet JSON, et rien d'autre, dans : ${answerPath}`,
  ].join("\n\n") + "\n";
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// Gemini answers 429 when busy and 5xx now and then: wait and try again, three times.
async function callGemini(system, parts) {
  const { model, baseUrl, apiKey } = CONFIG.gemini;
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: parts.map(({ path, ...part }) => part) }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
  });
  for (const wait of [2000, 8000, 20000, null]) {
    // The key travels in a header, never in the URL.
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey }, body });
    if (res.ok) {
      const payload = await res.json();
      const text = (payload?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? "").join("");
      return { ...JSON.parse(text), usage: payload.usageMetadata };
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || wait === null) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await pause(wait);
  }
}

// Run the tasks a few at a time, so a batch of 1,400 fiches does not hit the rate limit at once.
async function inPool(tasks, size) {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) await tasks[next++]();
  };
  await Promise.all(Array.from({ length: size }, worker));
}

function summarize(verdicts) {
  const byAspect = {};
  const blocked = [];
  for (const verdict of verdicts) {
    for (const [aspect, result] of Object.entries(verdict.aspects)) {
      const tally = (byAspect[aspect] ??= { fiches: 0, flagged: 0, bloquant: 0, a_revoir: 0, errors: 0, byCheck: {} });
      tally.fiches += 1;
      if (result.error) {
        tally.errors += 1;
        continue;
      }
      if (result.signalements.length) tally.flagged += 1;
      for (const flag of result.signalements) {
        tally[flag.gravite] = (tally[flag.gravite] ?? 0) + 1;
        tally.byCheck[flag.controle] = (tally.byCheck[flag.controle] ?? 0) + 1;
      }
    }
    const blocking = Object.values(verdict.aspects).some((r) => r.signalements?.some((f) => f.gravite === "bloquant"));
    if (blocking) blocked.push(verdict.fiche);
  }
  const byVerdict = {};
  for (const verdict of verdicts) byVerdict[verdictOf(verdict)] = (byVerdict[verdictOf(verdict)] ?? 0) + 1;
  return { fiches: verdicts.length, byVerdict, byAspect, blocked };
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

async function main() {
  const args = process.argv.slice(2);
  const work = option(args, "--work");
  const pagesDir = option(args, "--pages");
  if (!work || !pagesDir) throw new Error("--work and --pages are required");
  const out = option(args, "--out") ?? join(work, "judge");
  const mode = args.includes("--requests") ? "requests" : args.includes("--collect") ? "collect" : "gemini";
  const force = args.includes("--force");
  const aspects = (option(args, "--aspects") ?? Object.keys(ASPECTS).join(",")).split(",");
  for (const aspect of aspects) if (!ASPECTS[aspect]) throw new Error(`unknown aspect: ${aspect}`);
  if (mode === "gemini" && !CONFIG.gemini.apiKey) throw new Error("GEMINI_API_KEY is not set (or use --requests).");

  const wanted = option(args, "--fiches")?.split(",");
  let fiches = readJson(join(work, "fiches.json")).filter((f) => !wanted || wanted.includes(f.fiche));
  fiches = fiches.filter((f) => existsSync(join(work, "content", `${f.fiche}.json`)));
  const limit = Number(option(args, "--limit") ?? fiches.length);
  fiches = fiches.slice(0, limit);

  // Outside the API the model is whoever answered: say so with --model, or it reads "agent".
  const model = mode === "gemini" ? CONFIG.gemini.model : option(args, "--model") ?? "agent";
  const version = promptVersion(model);
  for (const dir of [".", "requests", "answers"]) mkdirSync(join(out, dir), { recursive: true });

  const verdicts = [];
  const tasks = fiches.map((fiche) => async () => {
    const target = join(out, `${fiche.fiche}.json`);
    if (mode === "gemini" && !force && existsSync(target) && readJson(target).promptVersion === version) {
      verdicts.push(readJson(target));
      return;
    }
    const input = readJson(join(work, "inputs", `${fiche.fiche}.json`));
    const content = readJson(join(work, "content", `${fiche.fiche}.json`));
    const verdict = { ...fiche, model, promptVersion: version, judgedAt: new Date().toISOString(), aspects: {} };
    for (const aspect of aspects) {
      const answerPath = join(out, "answers", `${fiche.fiche}.${aspect}.json`);
      if (mode === "collect") {
        verdict.aspects[aspect] = collectedAnswer(answerPath);
        continue;
      }
      const system = systemText(aspect, input);
      const { parts, missing } = userParts(aspect, input, content, pagesDir);
      if (mode === "requests") {
        writeFileSync(join(out, "requests", `${fiche.fiche}.${aspect}.txt`), asText(system, parts, answerPath));
        continue;
      }
      try {
        verdict.aspects[aspect] = { ...(await callGemini(system, parts)), ...(missing.length ? { missingPages: missing } : {}) };
      } catch (error) {
        verdict.aspects[aspect] = { error: String(error.message ?? error) };
      }
    }
    if (mode === "requests") return;
    writeFileSync(target, JSON.stringify(verdict, null, 1));
    verdicts.push(verdict);
    const flags = Object.values(verdict.aspects).reduce((n, r) => n + (r.signalements?.length ?? 0), 0);
    console.error(`${fiche.fiche}: ${flags} flag(s)`);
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
