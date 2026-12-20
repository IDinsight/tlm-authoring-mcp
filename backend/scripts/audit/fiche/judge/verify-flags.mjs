/*
 * Check the impartial judge's flags against the printed page, before any fiche is rewritten.
 *
 * A Gemini flag is not proof: on CI reading, of 24 blocks checked on the page, 9 were real, 8 minor
 * and 7 wrong. On CI that check was done by hand. Here Claude does it, one call per fiche: it reads
 * the séance, the guide's pages, the fiche and Gemini's flags, and answers per flag TRUE (the page
 * confirms a real fault in the fiche), MINOR (real but harmless to a teacher) or WRONG (the page or
 * the writing rules contradict the flag). Each TRUE flag comes with a correction note in the shape a
 * reviewer writes, ready for `write-and-judge.mjs --review`.
 *
 * Usage (from backend/):
 *   node scripts/audit/fiche/judge/verify-flags.mjs --work <week>/loop --pages <batch>/pages \
 *     --impartial <gemini dir> --out <dir> [--parallel 4] [--only do_not_send] [--skip s001-ours,…]
 * Writes <out>/<fiche>.json (the verdict per flag) and <out>/notes.json ({fiche: [note, …]}).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, userParts } from "./judge-core.mjs";
import { flagsOf, fromGuide, verdictOf } from "./report.mjs";
import { providerNamed } from "./providers/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const writingRules = readFileSync(join(here, "..", "FICHE_FORMAT.md"), "utf8");

const SYSTEM = `Vous vérifiez, sur les pages imprimées du guide de l'enseignant(e), les signalements qu'un AUTRE relecteur (un modèle) a faits sur une fiche pédagogique. Ses signalements ne sont pas des preuves : environ un tiers sont faux, un tiers mineurs.

Pour chaque signalement, lisez la page du guide et la fiche, puis répondez :
- TRUE : la page confirme un vrai défaut de la fiche, qu'un(e) enseignant(e) suivrait à tort (une étape, une consigne, une réponse, un mot ou une lettre que la fiche change, invente, omet ou déplace par rapport au guide).
- MINOR : le défaut est réel mais sans effet sur la séance (forme, ponctuation, une formulation équivalente).
- WRONG : la page ou les règles d'écriture ci-dessous contredisent le signalement (la fiche fait ce que le guide imprime, ou ce que les règles demandent).

Règles que la fiche DOIT suivre (ce n'est pas un défaut de les suivre) :
- La fiche garde les mots du guide, fautes de français comprises. Personne ne corrige le texte du Ministère.
- Les marques « [à vérifier : …] », « [le guide ne précise pas : …] », « [proposition : …] » et « ◊ » sont attendues là où les règles les demandent. Une réponse attendue, une modalité ou un matériel que le guide ne donne pas n'ont pas de marque ; une parole en français dans une séance de L1 non plus (« [à traduire …] » n'est plus employé).
- Le texte en langue nationale est lu par des locuteurs, pas par vous : ne confirmez jamais un signalement qui ne porte que sur la formulation en langue nationale, sauf si la fiche s'écarte des mots imprimés sur la page.

Pour chaque signalement TRUE, écrivez une note de correction comme l'écrirait un relecteur : commencez par « (Vérifié sur la page) », nommez la phase et la puce, citez la page (« p. 26 : « … » »), dites exactement quoi retirer, remplacer ou ajouter, et terminez par « Le reste de la fiche ne change pas. ». Ne demandez rien que la page ne justifie pas.

LES RÈGLES D'ÉCRITURE DE LA FICHE :

${writingRules}`;

const SCHEMA = {
  type: "object",
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          numero: { type: "integer", description: "Le numéro du signalement." },
          verdict: { type: "string", enum: ["TRUE", "MINOR", "WRONG"] },
          pourquoi: { type: "string", description: "Ce que la page montre, en une ou deux phrases, avec la page citée." },
          note: { type: "string", description: "Pour TRUE seulement : la note de correction. Vide sinon." },
        },
        required: ["numero", "verdict", "pourquoi", "note"],
      },
    },
  },
  required: ["verdicts"],
};

function option(args, name) {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

function flagsText(flags) {
  return flags
    .map((f, i) => [
      `${i + 1}. [${f.gravite}] ${f.repere} — ${f.resume}`,
      `   fiche : ${f.fiche}`,
      `   guide : ${f.guide}`,
      `   pourquoi : ${f.pourquoi}`,
      f.correction ? `   correction proposée : ${f.correction}` : null,
    ].filter(Boolean).join("\n"))
    .join("\n\n");
}

async function inPool(tasks, size) {
  const queue = [...tasks];
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await queue.shift()();
  }));
}

async function verifyOne({ provider, fiche, work, pagesDir, impartial, out }) {
  const verdict = readJson(join(impartial, `${fiche}.json`));
  // Only the faults the judge lays on the fiche itself: a fault the guide prints is kept on purpose.
  const flags = flagsOf(verdict).filter((f) => !fromGuide(f));
  if (!flags.length) return null;
  const input = readJson(join(work, "inputs", `${fiche}.json`));
  const content = readJson(join(work, "content", `${fiche}.json`));
  const { parts } = userParts("fidelite", input, content, pagesDir);
  parts.push({ text: `LES SIGNALEMENTS DE L'AUTRE RELECTEUR\n\n${flagsText(flags)}` });
  const { json, usage } = await provider.complete({ system: SYSTEM, parts, schema: SCHEMA });
  const answers = json.verdicts.map((v) => ({ ...v, flag: flags[v.numero - 1] ?? null }));
  const record = { fiche, impartialVerdict: verdictOf(verdict), answers, usage };
  writeFileSync(join(out, `${fiche}.json`), JSON.stringify(record, null, 1));
  return record;
}

async function main() {
  const args = process.argv.slice(2);
  const work = option(args, "--work");
  const pagesDir = option(args, "--pages");
  const impartial = option(args, "--impartial");
  const out = option(args, "--out");
  if (!work || !pagesDir || !impartial || !out) throw new Error("--work, --pages, --impartial and --out are required");
  const only = (option(args, "--only") ?? "do_not_send").split(",");
  // Fiches to leave alone, e.g. ones that will be rewritten anyway for another reason.
  const skip = new Set((option(args, "--skip") ?? "").split(",").filter(Boolean));
  mkdirSync(out, { recursive: true });
  const provider = await providerNamed("anthropic");
  provider.ready();

  const fiches = readJson(join(work, "fiches.json"))
    .map((f) => f.fiche)
    .filter((f) => !skip.has(f))
    .filter((f) => existsSync(join(impartial, `${f}.json`)))
    .filter((f) => only.includes(verdictOf(readJson(join(impartial, `${f}.json`)))));

  const records = {};
  const tasks = fiches.map((fiche) => async () => {
    const done = join(out, `${fiche}.json`);
    try {
      records[fiche] = existsSync(done) ? readJson(done) : await verifyOne({ provider, fiche, work, pagesDir, impartial, out });
    } catch (error) {
      console.error(`${fiche}: ${provider.describeError(error)}`);
    }
  });
  await inPool(tasks, Number(option(args, "--parallel") ?? 4));

  const notes = {};
  let dollars = 0;
  const tally = { TRUE: 0, MINOR: 0, WRONG: 0 };
  for (const [fiche, record] of Object.entries(records)) {
    if (!record) continue;
    dollars += record.usage?.dollars ?? 0;
    for (const answer of record.answers) tally[answer.verdict] = (tally[answer.verdict] ?? 0) + 1;
    const confirmed = record.answers.filter((a) => a.verdict === "TRUE" && a.note).map((a) => a.note);
    if (confirmed.length) notes[fiche] = confirmed;
  }
  writeFileSync(join(out, "notes.json"), JSON.stringify(notes, null, 1));
  console.log(JSON.stringify({ fiches: fiches.length, tally, toRewrite: Object.keys(notes).length, dollars: Number(dollars.toFixed(2)) }));
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
