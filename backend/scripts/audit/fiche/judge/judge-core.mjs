/*
 * Judging one fiche, whatever the model: what each aspect reads, the answer it must give, and the
 * call itself. Shared by judge-fiches.mjs (judge a batch) and write-and-judge.mjs (the writing loop).
 *
 * Each fiche is read four times, once per aspect (prompts/<aspect>.md, after prompts/commun.md):
 * does it follow its routine, does it teach what the guide says, is its French right for a
 * Senegalese CI teacher, is the bilingual design kept. Each read gets only what that aspect needs:
 * the séance as the writer saw it, the guide's own pages as images (they keep the columns and
 * drawn symbols the PDF's text loses), and the fiche, every bullet labelled so a flag can point
 * at it. The judge never sees the writer's own notes.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { guidePages, labelledFiche } from "./fiche-source.mjs";
import { flagsOf, fromGuide, MINOR_CHECKS, verdictOf } from "./report.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// Which inputs each aspect reads. French gets the guide's text but not its pages: it needs the
// text to tell a writer's mistake from one the guide itself prints (« Elle vraiment est une bonne
// maman. » is the guide's), and the pages would only tempt it into checking content.
export const ASPECTS = {
  routine: { seance: true, pages: true },
  fidelite: { seance: true, pages: true },
  langue: { seance: true, pages: false },
  bilingue: { seance: true, pages: true },
};

const LANGUAGE_NAMES = { Pulaar: "pulaar", Wolof: "wolof", Seereer: "seereer", Sereer: "seereer" };

export const RESPONSE_SCHEMA = {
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

export const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const prompt = (name) => readFileSync(join(here, "prompts", `${name}.md`), "utf8");

// One hash over every prompt and the model: a verdict is only reused if both are unchanged.
export function promptVersion(model) {
  const hash = createHash("sha256");
  for (const name of ["commun", ...Object.keys(ASPECTS)]) hash.update(prompt(name));
  hash.update(model ?? "");
  return hash.digest("hex").slice(0, 12);
}

export function systemText(aspect, input) {
  const language = LANGUAGE_NAMES[input.header.edition] ?? input.header.edition.toLowerCase();
  return `${prompt("commun")}\n\n${prompt(aspect)}`.replaceAll("{{langue}}", language);
}

// The fiche as labelled lines, the labels the judge cites and the report marks (fiche-source.mjs).
function numberedFiche(content) {
  const { identity, phases } = labelledFiche(content);
  const lines = identity.map((line) => `${line.label} : ${line.text}`);
  for (const phase of phases) {
    const activity = phase.activity ? ` — ${phase.activity}` : "";
    const name = phase.step ? `« ${phase.step} »` : `phase ${phase.phase}`;
    const minutes = phase.minutes == null ? "" : ` — ${phase.minutes} min`;
    lines.push("", `${phase.label} — ${name}${activity}${minutes} — ${phase.modality}`);
    for (const line of [...phase.teacher, ...phase.pupils]) lines.push(`${line.label} : ${line.text}`);
  }
  return lines.join("\n");
}

// What one aspect reads, as neutral parts ({text} or {image}) every provider converts.
export function userParts(aspect, input, content, pagesDir) {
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
      parts.push({ image: { mimeType: "image/jpeg", data: readFileSync(path).toString("base64"), path } });
    }
  }
  parts.push({ text: `LA FICHE\n\n${numberedFiche(content)}` });
  return { parts, missing };
}

// A request as one self-contained text file, for an agent that is not called through an API
// (a Claude agent, Gemini in Antigravity): the images become paths to open, the schema is spelled out.
export function requestText(system, parts, answerPath) {
  const body = parts.map((p) => p.text ?? `[IMAGE — ouvrez ce fichier et lisez-le : ${p.image.path}]`);
  return [
    `=== SYSTÈME ===\n${system}`,
    `=== MESSAGE ===\n${body.join("\n\n")}`,
    `=== SCHÉMA DE RÉPONSE (JSON) ===\n${JSON.stringify(RESPONSE_SCHEMA, null, 1)}`,
    `=== OÙ ÉCRIRE LA RÉPONSE ===\nÉcrivez l'objet JSON, et rien d'autre, dans : ${answerPath}`,
  ].join("\n\n") + "\n";
}

/**
 * Judge one fiche on the given aspects, through a provider (providers/index.mjs). The aspects run
 * in parallel. A failed aspect is recorded as an error, never as "no flags": silence must not
 * pass for a clean fiche.
 */
export async function judgeFiche({ provider, input, content, pagesDir, aspects = Object.keys(ASPECTS) }) {
  const results = await Promise.all(
    aspects.map(async (aspect) => {
      const { parts, missing } = userParts(aspect, input, content, pagesDir);
      try {
        const { json, usage } = await provider.complete({ system: systemText(aspect, input), parts, schema: RESPONSE_SCHEMA });
        return [aspect, { ...json, usage, ...(missing.length ? { missingPages: missing } : {}) }];
      } catch (error) {
        return [aspect, { error: provider.describeError(error) }];
      }
    }),
  );
  return Object.fromEntries(results);
}

/**
 * The flags a rewrite can fix: the ones the judge lays on the fiche itself. A fault the guide
 * prints stays, since fiches keep the guide's words, and a minor check (MINOR_CHECKS) never
 * holds a fiche back.
 */
export function writerFixable(verdict) {
  return flagsOf(verdict).filter((flag) => !fromGuide(flag) && !MINOR_CHECKS.has(flag.controle));
}

export const hasErrors = (verdict) => Object.values(verdict.aspects).some((result) => result.error);

// What the calls of one verdict cost, summed over its aspects.
// A cost is known only when every call reported one: an agent's answer or another provider's
// leaves it null, never a misleading $0.
export function usageOf(aspects) {
  return addUsage(Object.values(aspects).map((result) => result.usage));
}

export function addUsage(usages) {
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, dollars: usages.length ? 0 : null };
  for (const usage of usages) {
    for (const key of ["input", "output", "cacheRead", "cacheWrite"]) total[key] += usage?.[key] ?? 0;
    total.dollars = usage?.dollars == null || total.dollars == null ? null : total.dollars + usage.dollars;
  }
  return total;
}

// Run the tasks a few at a time, so a batch of 1,400 fiches does not hit the rate limit at once.
export async function inPool(tasks, size) {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) await tasks[next++]();
  };
  await Promise.all(Array.from({ length: size }, worker));
}

// The batch's numbers for summary.json: verdicts, flags by aspect and check, and what it cost.
export function summarize(verdicts) {
  const byAspect = {};
  const blocked = [];
  let dollars = verdicts.length ? 0 : null;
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
    const cost = usageOf(verdict.aspects).dollars;
    dollars = cost == null || dollars == null ? null : dollars + cost;
  }
  const byVerdict = {};
  for (const verdict of verdicts) byVerdict[verdictOf(verdict)] = (byVerdict[verdictOf(verdict)] ?? 0) + 1;
  return { fiches: verdicts.length, byVerdict, byAspect, blocked, dollars };
}
