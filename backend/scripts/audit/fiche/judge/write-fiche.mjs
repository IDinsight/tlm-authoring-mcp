/*
 * The fiche writer: one model call that turns a séance (inputs/<fiche>.json) into a fiche, the
 * JSON FICHE_FORMAT.md asks for. Given a previous draft and the judge's flags, the same call
 * rewrites it.
 *
 * The writer reads FICHE_FORMAT.md and the séance, nothing else: no guide page and no other
 * fiche, exactly what the trial writers read, so a fiche can be traced to its inputs. The judge
 * in turn reads only the fiche and the guide, never the writer's reasoning.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const FORMAT_PATH = join(here, "..", "FICHE_FORMAT.md");

const line = { type: "array", items: { type: "string" } };

export const FICHE_SCHEMA = {
  type: "object",
  properties: {
    cb: { type: "string" },
    oa: { type: "string" },
    os: { type: "string" },
    contenu: { type: "string" },
    materiel: { type: "string" },
    phases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          etape: { type: "string", description: "le nom de l'étape tel que le guide l'imprime" },
          activite: { type: "string" },
          minutes: { anyOf: [{ type: "integer" }, { type: "null" }], description: "celles que le guide donne à l'étape, sinon null" },
          enseignant: line,
          eleves: line,
          modalites: { type: "string" },
        },
        required: ["etape", "activite", "minutes", "enseignant", "eleves", "modalites"],
      },
    },
  },
  required: ["cb", "oa", "os", "contenu", "materiel", "phases"],
};

// The instructions are the whole of FICHE_FORMAT.md, read at each call so an edit to the format
// reaches the next fiche. Being the same for every fiche, they are what the provider caches.
function writerSystem() {
  return [
    "Tu es le rédacteur des fiches pédagogiques décrites ci-dessous. Suis ces consignes à la lettre.",
    "Rends la fiche sous la forme JSON décrite à la fin, et rien d'autre.",
    "",
    readFileSync(FORMAT_PATH, "utf8"),
  ].join("\n");
}

// A flag as the writer reads it: where, what is wrong, both texts, and the judge's suggestion.
function flagForWriter(flag, index) {
  const lines = [`${index + 1}. [${flag.repere}] ${flag.resume}`];
  lines.push(`   Dans la fiche : « ${flag.fiche} »`);
  lines.push(`   Dans le guide : ${flag.guide === "absent" ? "absent" : `« ${flag.guide} »`}`);
  lines.push(`   Pourquoi : ${flag.pourquoi}`);
  if (flag.correction) lines.push(`   Correction proposée : ${flag.correction}`);
  return lines.join("\n");
}

// A person's notes on the fiche, from the review screen. They outrank the judge: a person read the
// fiche and the guide and decided, so the writer follows them over any flag that says otherwise.
function reviewerPart(notes) {
  return {
    text: [
      "CE QU'UNE PERSONNE A DÉCIDÉ",
      "Une personne a relu ta fiche avec les pages du guide. Applique chacune de ses décisions. Elles",
      "priment sur le relecteur automatique : si un signalement plus bas les contredit, suis la",
      "personne.",
      "",
      ...notes.map((note, index) => `${index + 1}. ${note}`),
    ].join("\n"),
  };
}

// The user turn: the séance, and on a rewrite the previous draft with what a person decided about
// it and what the judge found in it.
function writerParts(input, rewrite) {
  const parts = [{ text: `LA SÉANCE\n\n${JSON.stringify(input, null, 1)}` }];
  if (!rewrite) return parts;
  parts.push({ text: `TA FICHE PRÉCÉDENTE\n\n${JSON.stringify(rewrite.content, null, 1)}` });
  if (rewrite.notes?.length) parts.push(reviewerPart(rewrite.notes));
  if (!rewrite.flags.length) {
    parts.push({ text: "Réécris la fiche entière en appliquant ces décisions, sans rien changer d'autre." });
    return parts;
  }
  const finder = rewrite.fromChecks
    ? ["CE QUE LES CONTRÔLES AUTOMATIQUES Y ONT TROUVÉ", "Ils ont comparé ta fiche à la séance (exampleOnly, pageFacts, ses sources)."]
    : ["CE QU'UN RELECTEUR Y A TROUVÉ", "Il a comparé ta fiche aux pages du guide."];
  parts.push({
    text: [
      finder[0],
      `${finder[1]} Réécris la fiche entière en corrigeant ces points,`,
      "sans rien changer d'autre. Les repères (P2.E3 = 2e ligne du déroulement, 3e consigne de",
      "l'enseignant ; L = élèves ; ID = en-tête) désignent les puces visées.",
      "Les consignes de FICHE_FORMAT.md priment : si une correction proposée les contredit, ne la",
      "suis pas.",
      "",
      ...rewrite.flags.map(flagForWriter),
    ].join("\n"),
  });
  return parts;
}

/**
 * Write (or rewrite) one fiche. `rewrite` = { content, flags, notes?, fromChecks? } for a second round onwards
 * (fromChecks: the flags come from fiche-checks.mjs, not the judge),
 * or for a first round that starts from a reviewed draft (flags empty, a person's notes given).
 * Returns { content, usage }.
 */
export async function writeFiche({ provider, input, rewrite = null }) {
  const { json, usage } = await provider.complete({ system: writerSystem(), parts: writerParts(input, rewrite), schema: FICHE_SCHEMA });
  return { content: json, usage };
}
