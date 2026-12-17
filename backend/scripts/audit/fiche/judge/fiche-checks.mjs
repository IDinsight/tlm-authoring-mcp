/*
 * Checks a fiche against its séance with no model, so they cost nothing: run after each draft, and a
 * fiche that fails one goes back to the writer before the judge is paid to read it.
 *
 * Each check is a fault the judges kept finding by hand, fiche after fiche:
 *   example word   a word of a routine's (or a borrowed séance's) example that this séance does not
 *                  have: « dara et radi », « Nam o jangitkaa o ñuxur ? » teach another lesson.
 *                  The words come from the input's `exampleOnly` (prepare-fiche-inputs.py).
 *   abbreviation   a sigle no source prints.
 *   procedure      a named classroom procedure no source asks for (« procédé La Martinière »).
 *   capitals       capitals said to be on a pupil's-book page that prints none (p. 10), from the
 *                  input's `pageFacts`.
 *   empty step     a step whose teacher lines are all placeholders: the writer had nothing to
 *                  write it from (a refer-back it never received), and the fiche is a shell.
 *   spelling       a national-language word that differs from one the séance prints only by a
 *                  hooked letter (« ɓor » for « ƥor »): the writer changed a letter.
 *
 * A problem has the shape of a judge's flag, so the writer reads both the same way.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { labelledFiche } from "./fiche-source.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// The format's own notations (LV, RX, CBEB…) are not invented sigles.
const FORMAT_TEXT = readFileSync(join(here, "..", "FICHE_FORMAT.md"), "utf8");

const WORD = /\p{L}+(?:['’]\p{L}+)*/gu;
// Two capitals or more, alone, with an optional plural s: « PLM », « LVs ».
const ABBREVIATION = /(?<![\p{L}\d])\p{Lu}{2,}s?(?![\p{L}\d])/gu;
const SPEAKS_OF_CAPITALS = /majuscule|capitale/i;
const DENIES_CAPITALS = /(?:pas de|sans|aucune|ni)\s+(?:lettres?\s+)?(?:majuscule|capitale)/i;
const PAGE_NUMBER = /\bp(?:age|\.)\s*(\d+)/gi;

const withoutBrackets = (text) => text.replace(/\[[^\]]*\]/g, " ");

// Every line of the fiche a check can point at, with the label the judge would use.
function bulletsOf(content) {
  const { identity, phases } = labelledFiche(content);
  const lines = identity.map(({ label, text }) => ({ label, text }));
  for (const phase of phases) {
    lines.push({ label: `${phase.label}.activite`, text: phase.activity });
    lines.push(...phase.teacher, ...phase.pupils);
  }
  return lines.filter((line) => line.text);
}

function problem({ check, label, text, resume, pourquoi, correction }) {
  return { controle: check, gravite: "bloquant", repere: label, fiche: text, guide: "absent", resume, pourquoi, correction };
}

function exampleWords(input, lines) {
  const example = new Set((input.exampleOnly ?? []).map((word) => word.toLocaleLowerCase("fr")));
  if (!example.size) return [];
  const found = [];
  for (const { label, text } of lines) {
    // A bracketed note may name the example precisely to set it aside: « [… et non les situations de l'exemple …] ».
    const words = new Set((withoutBrackets(text).match(WORD) ?? []).map((word) => word.toLocaleLowerCase("fr")));
    for (const word of [...words].filter((w) => example.has(w))) {
      found.push(problem({
        check: "AUTO-exemple",
        label,
        text,
        resume: `Le mot « ${word} » vient de l'exemple d'une démarche ou d'une séance reprise ; cette séance ne l'a pas.`,
        pourquoi: "L'exemple d'une démarche appartient à une autre leçon : la fiche porte le contenu de cette séance (ses lettres, ses mots, son dialogue, ses situations).",
        correction: "Remplace-le par le contenu de cette séance. Si ce mot appartient à la conduite elle-même et non au contenu de l'exemple, garde-le.",
      }));
    }
  }
  return found;
}

function inventedAbbreviations(input, lines) {
  const sources = `${JSON.stringify(input)}\n${FORMAT_TEXT}`;
  const found = [];
  for (const { label, text } of lines) {
    const sigles = new Set(text.match(ABBREVIATION) ?? []);
    for (const sigle of [...sigles].filter((s) => !sources.includes(s))) {
      found.push(problem({
        check: "AUTO-sigle",
        label,
        text,
        resume: `Le sigle « ${sigle} » n'est imprimé dans aucune source de la séance.`,
        pourquoi: "La fiche reprend les mots du guide ; un sigle qu'il n'emploie pas est inventé.",
        correction: "Retire le sigle, ou écris ce que le guide écrit.",
      }));
    }
  }
  return found;
}

// A clause of a bullet: what a comma, a semicolon or a sentence end sets apart. « minuscules p. 10,
// majuscules p. 11 » is right; « p. 10 : E | F | G » is not.
const CLAUSE_BREAK = /[;,\n]|\.\s+(?=\p{Lu})/u;
const LONE_CAPITALS = /(?<![\p{L}])\p{Lu}(?![\p{L}])/gu;

function claimsCapitals(clause) {
  if (DENIES_CAPITALS.test(clause) || /tableau/i.test(clause)) return false; // capitals on the board are the teacher's
  return SPEAKS_OF_CAPITALS.test(clause) || (clause.match(LONE_CAPITALS) ?? []).length >= 3;
}

// Classroom procedures a writer reaches for out of habit. « Procédé La Martinière » turned up on oral
// steps of ten fiches whose séance never names it: the guide asks for it where it wants slates.
const NAMED_PROCEDURES = [{ name: "procédé La Martinière", pattern: /la\s+martini[eè]re|\bPLM\b/i }];

function unsourcedProcedures(input, lines) {
  const sources = JSON.stringify(input);
  const found = [];
  for (const { name, pattern } of NAMED_PROCEDURES.filter(({ pattern }) => !pattern.test(sources))) {
    for (const { label, text } of lines.filter((line) => pattern.test(withoutBrackets(line.text)))) {
      found.push(problem({
        check: "AUTO-procede",
        label,
        text,
        resume: `La fiche fait employer le ${name}, que ni la séance ni sa démarche ne demandent.`,
        pourquoi: "La fiche suit la conduite que le guide donne ; un procédé qu'il ne nomme pas pour cette séance est ajouté.",
        correction: `Retire le ${name} et garde la modalité que le guide donne pour cette étape.`,
      }));
    }
  }
  return found;
}

function capitalsClaims(input, lines) {
  const withoutCapitals = new Set(
    (input.pageFacts ?? []).filter((fact) => !fact.capitals).map((fact) => fact.page.match(/p\.\s*(\d+)/)?.[1]).filter(Boolean),
  );
  if (!withoutCapitals.size) return [];
  const found = [];
  for (const { label, text } of lines) {
    const clauses = withoutBrackets(text).split(CLAUSE_BREAK);
    const pages = clauses.flatMap((clause) =>
      claimsCapitals(clause) ? [...clause.matchAll(PAGE_NUMBER)].map((match) => match[1]).filter((page) => withoutCapitals.has(page)) : []);
    for (const page of new Set(pages)) {
      found.push(problem({
        check: "AUTO-majuscules",
        label,
        text,
        resume: `La puce place des majuscules à la page ${page} de l'outil de l'élève, qui n'en imprime aucune.`,
        pourquoi: "Les rangées de cette page ne portent que des minuscules (pageFacts).",
        correction: "Ne rattache à cette page que ce qu'elle imprime : les minuscules. Les majuscules viennent d'ailleurs (le tableau, une autre page) : dis d'où.",
      }));
    }
  }
  return found;
}

// A placeholder line: « [à compléter …] » or « [le guide ne précise pas …] », with at most a few
// words around it. « [à compléter en pulaar] » after a described line is not one: the line says what to do.
const PLACEHOLDER_LINE = /^\W*(?:\p{L}+\W*){0,3}\[(?:à compléter|le guide ne précise pas)[^\]]*\]\W*$/iu;

function emptySteps(input, content) {
  const found = [];
  for (const phase of labelledFiche(content).phases) {
    const lines = phase.teacher.filter(({ text }) => text.trim());
    if (lines.length && lines.every(({ text }) => PLACEHOLDER_LINE.test(text.trim()))) {
      found.push(problem({
        check: "AUTO-etape-vide",
        label: `${phase.label}.activite`,
        text: phase.activity,
        resume: "Toutes les consignes de cette étape sont des marques à compléter : l'étape n'a aucun contenu.",
        pourquoi: "Une fiche dont une étape est vide ne peut pas servir en classe. Le contenu est souvent dans la séance à laquelle elle renvoie (`referenced`).",
        correction: "Écris l'étape à partir de la séance ou du contenu qu'elle reprend. Si aucune source ne le donne, garde les marques : une personne regardera la fiche.",
      }));
    }
  }
  return found;
}

// The letters a writer swaps for their plain twin. Apostrophes are one letter whatever their shape
// (« j'ai » and « j’ai » are the same word), so they are made alike before anything is compared.
const HOOKED = { "ɓ": "b", "ɗ": "d", "ƴ": "y", "ƥ": "p", "ƈ": "c", "ŋ": "n", "ñ": "n" };
const sameApostrophe = (word) => word.toLocaleLowerCase("fr").replace(/[’ʼ]/g, "'");
const plainForm = (word) => [...word].map((letter) => HOOKED[letter] ?? letter).join("");

function changedLetters(input, lines) {
  const printed = new Set((JSON.stringify(input).match(WORD) ?? []).map(sameApostrophe));
  const printedByPlainForm = new Map();
  for (const word of printed) {
    const plain = plainForm(word);
    if (plain !== word || printedByPlainForm.has(plain)) printedByPlainForm.set(plain, [...(printedByPlainForm.get(plain) ?? []), word]);
  }
  const found = [];
  for (const { label, text } of lines) {
    const words = new Set((withoutBrackets(text).match(WORD) ?? []).map(sameApostrophe));
    for (const word of [...words].filter((w) => w.length >= 3 && !printed.has(w))) {
      const guideForms = (printedByPlainForm.get(plainForm(word)) ?? []).filter((form) => form !== word);
      if (!guideForms.length) continue;
      found.push(problem({
        check: "AUTO-graphie",
        label,
        text,
        resume: `La fiche écrit « ${word} » ; la séance imprime « ${guideForms.join(" » / « ")} ».`,
        pourquoi: "Une lettre à crochet ou une apostrophe a changé : c'est un autre mot pour les élèves.",
        correction: `Écris le mot comme la séance l'imprime (« ${guideForms[0]} »).`,
      }));
    }
  }
  return found;
}

/** Every problem the free checks find in `content`, written from `input`. Empty when none. */
export function checkFiche(input, content) {
  const lines = bulletsOf(content);
  return [
    ...exampleWords(input, lines),
    ...inventedAbbreviations(input, lines),
    ...unsourcedProcedures(input, lines),
    ...capitalsClaims(input, lines),
    ...emptySteps(input, content),
    ...changedLetters(input, lines),
  ];
}
