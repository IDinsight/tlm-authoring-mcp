/**
 * The official CB, palier, OA and OS of a fiche, in the Ministry's own words.
 *
 * The wording comes from the MOHEBS guides (official-wording.json). WHICH objective a séance works on
 * is a choice, made per fiche and passed in; this file only refuses a choice the guides do not print.
 */
import { readFileSync } from "node:fs";

const WORDING = JSON.parse(readFileSync(new URL("./official-wording.json", import.meta.url), "utf8"));

const TO_VALIDATE = " (proposition à valider)";

/** An OA met twice is printed once; its exact form wins over the one marked for validation. */
const withoutRepeats = (texts) =>
  [...new Set(texts)].filter((text) => !(text.endsWith(TO_VALIDATE) && texts.includes(text.slice(0, -TO_VALIDATE.length))));
const OS_OPENING = "Au terme de la séance, l'élève devra être capable de :";

// Some guides head a séance with the discipline's name in the national language.
const LANGAGE = /Langage|KAALGOL|WAXIN|A LAYOO[TƬ]/iu;
const LECTURE = /Lecture|[ÉE]criture|Graphisme|Compréhension|Fluidité/iu;
// A séance printed with no discipline, or under the wrong one, is known by its activities.
const LANGAGE_ACTIVITY = /^(Activité\s*\d*\s*[:|]?\s*)?(Acquisition( et Consolidation)?|Consolidation|Exploitation)$/iu;

/** langage | recitation | lecture | production — graphisme and écriture belong to lecture. */
export function disciplineOf(input) {
  const name = input.discipline || input.title || "";
  if (/Récitation/iu.test(name)) return "recitation";
  if (/Production/iu.test(name)) return "production";
  const titles = (input.activities ?? []).map((activity) => activity.title.trim());
  const onlyLangageActivities = titles.length > 0 && titles.every((title) => LANGAGE_ACTIVITY.test(title));
  if (LANGAGE.test(name) || onlyLangageActivities) return "langage";
  if (LECTURE.test(name) || !name.trim()) return "lecture";
  throw new Error(`no official competence for « ${name} »`);
}

export const gradeOf = (input) => (/\bCP\b/u.test(input.header.course) ? "CP" : "CI");

// CI covers paliers 1–4 and CP 5–8, on the weeks where the lesson guides themselves change palier.
export function palierNumber(grade, week) {
  const numbers = grade === "CP" ? [5, 6, 7, 8] : [1, 2, 3, 4];
  const found = numbers.find((number) => {
    const [first, last] = WORDING.paliers[number].weeks;
    return week >= first && week <= last;
  });
  if (!found) throw new Error(`week ${week} of ${grade} is in no palier`);
  return found;
}

/** { OA: [OS…] } as the guide prints them for one palier and discipline. */
export const printedObjectives = (palier, discipline) => WORDING.paliers[palier].objectives[discipline];

function languageOf(input) {
  const [, language] = /\((Pulaar|Wolof|Seereer)\)/u.exec(input.header.course) ?? [];
  if (!language) throw new Error(`no language in « ${input.header.course} »`);
  return language.toLowerCase();
}

const asSentence = (text) => (/[.…]$/u.test(text) ? text : `${text}.`);
const startsLower = (text) => text[0].toLowerCase() + text.slice(1);

/**
 * `objectives`: [{ oa, os: [...], fromPalier?, approximate?, part? }], one entry per activity of the séance.
 * - `fromPalier`: the wording is printed for another palier, so it is marked for validation.
 * - `approximate`: the closest printed objective, not an exact match; also marked for validation.
 * - `part`: the séance works on this piece of a longer official OS (« Tracer des cannes »).
 */
function checkedObjective({ oa, os, fromPalier, approximate, part }, palier, discipline) {
  const printed = printedObjectives(fromPalier ?? palier, discipline);
  if (!printed[oa]) throw new Error(`OA not in the guide (palier ${palier}, ${discipline}): ${oa}`);
  const unknown = os.find((text) => !printed[oa].includes(text));
  if (unknown) throw new Error(`OS not in the guide under « ${oa} »: ${unknown}`);
  const mark = fromPalier || approximate ? TO_VALIDATE : "";
  return { oa: asSentence(oa) + mark, os: (part ? [part] : os).map((text) => asSentence(text) + mark) };
}

const oneOrList = (lines) => (lines.length > 1 ? ["", ...lines].join("\n") : lines[0]);

/**
 * `ownOa` / `ownOs`: what the séance's own page prints; it wins over the general wording.
 * `pending`: why no objective can be fixed in advance (a remédiation follows the day's diagnosis).
 */
export function officialIdentity(input, { objectives = [], ownOa, ownOs, pending }) {
  const discipline = disciplineOf(input);
  const grade = gradeOf(input);
  const language = languageOf(input);
  const number = palierNumber(grade, input.header.week);
  const inLanguage = (text) => text.replaceAll("{language}", language);
  const identity = {
    cb: inLanguage(WORDING.cb[grade][discipline]),
    palier: { number, text: inLanguage(WORDING.paliers[number][discipline]) },
  };
  if (pending) return { ...identity, oa: `[à compléter : ${pending}]`, os: `${OS_OPENING} [à compléter : ${pending}]` };

  const checked = objectives.map((objective) => checkedObjective(objective, number, discipline));
  const oa = ownOa ? [ownOa] : withoutRepeats(checked.map((objective) => objective.oa));
  const os = ownOs ? [ownOs] : checked.flatMap((objective) => objective.os);
  return {
    ...identity,
    oa: oneOrList(oa),
    os: os.length > 1 ? [OS_OPENING, ...os].join("\n") : `${OS_OPENING} ${startsLower(os[0])}`,
  };
}
