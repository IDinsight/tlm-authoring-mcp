/**
 * Which official OA and OS a séance works on, by rule.
 *
 * The rules were read off the lesson guides and tested against 59 fiches chosen by hand:
 * - langage follows the lesson's theme (one theme per lesson, the same in the three languages);
 * - lecture follows the séance's activities, one objective per kind of activity;
 * - production and récitation take the objective their page prints, when it prints one.
 *
 * A séance no rule covers throws: a gap must be reported, never filled with a guess.
 */
import { disciplineOf, gradeOf, palierNumber, printedObjectives } from "./official-identity.mjs";

const PENDING_REMEDIATION = "objectif de la remédiation, selon la difficulté diagnostiquée chez les élèves";

const oneLine = (text) => String(text ?? "").replace(/\s+/gu, " ").trim();

/** Objectives are named here by the first words of their official text; the full text is looked up. */
function objective(input, oaStart, osStarts, marks = {}) {
  const palier = marks.fromPalier ?? palierNumber(gradeOf(input), input.header.week);
  const printed = printedObjectives(palier, disciplineOf(input));
  const only = (texts, start) => {
    const found = texts.filter((text) => text.startsWith(start));
    if (found.length !== 1) throw new Error(`« ${start} » names ${found.length} objectives of palier ${palier}`);
    return found[0];
  };
  const oa = only(Object.keys(printed), oaStart);
  return { oa, os: osStarts.map((start) => only(printed[oa], start)), ...marks };
}

// ---------------------------------------------------------------- langage

const ASK = "Demander/donner un renseignement";
const FACT = "Relater un fait";
const OTHERS_DID = [FACT, ["Relater ce qu’a fait"]];
const HEARD_TALE = ["Raconter un conte", ["Raconter un conte entendu"]];
const ADVISE = "Formuler des recommandations";
const DESCRIBE = "Décrire un animal ou une personne";
const COMPARE = "Comparer des objets";
const MAKING_STEPS = "Donner les différentes étapes";

// [grade, first lesson, last lesson, OA, OS, marks]
const LANGAGE_THEMES = [
  ["CI", 1, 1, "Acquérir de bonnes habitudes", ["Demander la parole"]],
  ["CI", 2, 2, "Acquérir de bonnes habitudes", ["Formuler des consignes"]],
  ["CI", 3, 3, "Acquérir de bonnes habitudes", ["Demander la parole", "Formuler des consignes"]],
  ["CI", 4, 6, "Saluer une personne", ["Saluer une personne"]],
  ["CI", 7, 9, "Se présenter", ["Se présenter"]],
  ["CI", 10, 12, "Présenter quelqu’un", ["Présenter quelqu’un"]],
  ["CI", 13, 15, "Produire des énoncés sur", ["Nommer différents"]],
  ["CI", 16, 18, "Saluer un groupe", ["Saluer un groupe"]],
  ["CI", 19, 21, "Prendre congé", ["Prendre congé"]],
  ["CI", 22, 24, ASK, ["Demander/Donner un renseignement sur un lieu"]],
  ["CI", 25, 27, ASK, ["Demander/donner un renseignement sur la manière"]],
  ["CI", 28, 28, ASK, ["Demander un renseignement sur le moment"]],
  ["CI", 29, 29, ASK, ["Donner un renseignement sur le moment"]],
  ["CI", 30, 30, ASK, ["Demander un renseignement sur le moment", "Donner un renseignement sur le moment"]],
  ["CI", 31, 31, ASK, ["Demander un renseignement sur l’auteur"]],
  ["CI", 32, 32, ASK, ["Demander un renseignement sur une action"]],
  ["CI", 33, 33, ASK, ["Demander un renseignement sur l’auteur", "Demander un renseignement sur une action"]],
  ["CI", 34, 34, ASK, ["Demander un renseignement sur le prix"]],
  ["CI", 35, 35, ASK, ["Demander un renseignement sur le nombre"]],
  ["CI", 36, 36, ASK, ["Demander un renseignement sur le prix", "Demander un renseignement sur le nombre"]],
  ["CI", 37, 39, "Exprimer ses besoins", ["Exprimer ses besoins"]],
  ["CI", 40, 42, "Exprimer ses besoins", ["Exprimer ses sensations"]],
  ["CI", 43, 45, "Exprimer ses préférences", ["Exprimer ses préférences"]],
  ["CI", 46, 48, "Exprimer son avis", ["Exprimer son avis"]],
  ["CI", 49, 51, "Demander/(rendre)", ["Demander la permission"]],
  ["CI", 52, 57, "Demander/(rendre)", ["Emprunter quelque chose"]],
  ["CI", 58, 60, "Demander/(rendre)", ["Demander de l’aide"]],
  ["CP", 1, 9, "Inviter quelqu’un", ["Inviter quelqu’un"]],
  ["CP", 10, 16, ADVISE, ["Recommander"]],
  ["CP", 17, 17, ADVISE, ["Formuler des conseils"]],
  ["CP", 18, 18, ADVISE, ["Recommander"]],
  ["CP", 19, 19, ADVISE, ["Formuler des conseils"]],
  ["CP", 20, 21, ADVISE, ["Recommander"]],
  ["CP", 22, 22, ADVISE, ["Formuler des conseils"]],
  ["CP", 23, 24, ADVISE, ["Recommander"]],
  ["CP", 25, 27, FACT, ["Relater ce qu’on a fait"]],
  ["CP", 28, 28, ...HEARD_TALE],
  ["CP", 29, 31, ...OTHERS_DID],
  ["CP", 32, 32, ...HEARD_TALE],
  ["CP", 33, 33, ...OTHERS_DID],
  ["CP", 34, 34, "Raconter un conte", ["Raconter un conte lu"]],
  ["CP", 35, 35, ...HEARD_TALE],
  ["CP", 36, 36, ...OTHERS_DID],
  ["CP", 37, 39, "Décrire un objet", ["Décrire un objet"]],
  ["CP", 40, 42, DESCRIBE, ["Décrire un animal"]],
  ["CP", 43, 45, DESCRIBE, ["Décrire une personne"]],
  ["CP", 46, 48, COMPARE, ["Comparer des objets"]],
  ["CP", 49, 51, COMPARE, ["Comparer des animaux"]],
  ["CP", 52, 54, "Donner des ordres", ["Interdire quelque chose"]],
  ["CP", 55, 55, "Donner des indications", ["Donner une recette"]],
  // Planting a tree, taking a medicine: steps to follow, but nothing is made.
  ["CP", 56, 57, "Donner des indications", [MAKING_STEPS], { approximate: true }],
  ["CP", 58, 60, "Donner des indications", [MAKING_STEPS]],
];

// Integration weeks hold no lesson, so lesson numbers skip them.
const INTEGRATION_WEEKS = [8, 14, 19];
const firstLessonOf = (week) => 3 * (week - 1 - INTEGRATION_WEEKS.filter((one) => one < week).length) + 1;

/**
 * The CI guides sometimes send a séance to another week's dialogue, and the fiche then teaches that
 * dialogue: its objective is the one of the lesson it really teaches.
 */
function lessonTaughtInstead(input, contenu) {
  if (gradeOf(input) !== "CI") return null;
  const week = Number(/contenu de la Semaine (\d+),? Jour \d/iu.exec(oneLine(contenu))?.[1]);
  return week && week !== input.header.week ? { week, lesson: firstLessonOf(week) } : null;
}

function langage(input, contenu) {
  const instead = lessonTaughtInstead(input, contenu);
  const lesson = instead?.lesson ?? input.header.lesson;
  const theme = LANGAGE_THEMES.find(([grade, first, last]) => grade === gradeOf(input) && lesson >= first && lesson <= last);
  if (!theme) throw new Error(`no langage theme for lesson ${lesson}`);
  const [, , , oa, os, themeMarks] = theme;
  const taughtPalier = instead && palierNumber(gradeOf(input), instead.week);
  const borrowed = taughtPalier && taughtPalier !== palierNumber(gradeOf(input), input.header.week);
  const marks = borrowed ? { ...themeMarks, fromPalier: taughtPalier } : themeMarks;
  return { objectives: [objective(input, oa, os, marks)] };
}

// ------------------------------------------------ what the séance's page prints

// What follows the objective on the page: the next heading, often in the national language.
const NEXT_HEADING = /\s(Objectif|Moyens|Contenus?|Documentation|Peeje|Cangnir|Tamloor|Kaɓirɗe|Kuutorɗe|Këmbe|Jumtukaay\w*|Li ci biir|Samandaal|Misaal|Yeru|Durée|Support)\b.*$/u;

// Two pages print another lesson's objective (a narration for an interdiction, a need for a permission).
const MISPRINTED_OBJECTIVE = /narration en utilisant la structure : « Sujet \+ Pronom|sous la direction de Le\b/u;

function printedOnPage(input) {
  const text = oneLine(input.text).replace(/'/gu, "’").replace(/intona-tion/gu, "intonation").replace(/ \(s\)/gu, "(s)");
  if (MISPRINTED_OBJECTIVE.test(text)) return {};
  const oa = /Objectif d[’']apprentissage\s*:\s*([^.:]+?)\s*(?:\.|Objectif|Faandaare|Njofnax|Nisaru|Jëmu)/iu.exec(text)?.[1];
  const os = /Objectif spécifique\s*:\s*(?:Objectif spécifique\s*:\s*)?Au terme de la (?:leçon|séance), l[’']apprenant(?:\(e\))? est capable,?\s*(?:de |d[’'])(.+)$/iu.exec(text)?.[1];
  return { oa: oa?.replace(/l’E$/u, "l’enseignant"), os: os && tidyPrintedOs(os) };
}

function tidyPrintedOs(printed) {
  const untilNextHeading = printed.replace(NEXT_HEADING, "");
  // An unquoted structure runs on in the national language with no clear end; a quoted one is kept.
  const withoutLooseStructure = untilNextHeading.replace(/\s*en utilisant la structure\s*:?\s*(?!\s*:?\s*«).*$/u, "");
  const firstSentence = /^.+?[.](?=\s|$)(?![^«]*»)/u.exec(withoutLooseStructure)?.[0] ?? withoutLooseStructure;
  return `${firstSentence.replace(/l’E\b/gu, "l’enseignant").replace("descriptif) +", "descriptif +").replace(/[\s.,;:]+$/u, "")}.`;
}

const comparable = (text) => oneLine(text).toLowerCase().replace(/[’']/gu, "'").replace(/\(e\)|[.\s]+$/gu, "").replace(/\be\b/gu, "enseignant");

/** The page's own objective wins over the general wording, but an OA the palier prints stays official. */
function withPageWording(input, chosen, { keepOa = false } = {}) {
  const page = printedOnPage(input);
  if (!page.os) return chosen;
  const printed = printedObjectives(palierNumber(gradeOf(input), input.header.week), disciplineOf(input));
  const official = page.oa && Object.keys(printed).find((oa) => comparable(oa) === comparable(page.oa));
  const sameAsOfficial = chosen.objectives.some(({ os }) => os.some((text) => comparable(text) === comparable(page.os)));
  if (sameAsOfficial) return chosen;
  if (keepOa || !page.oa) return { ...chosen, ownOs: page.os };
  if (official) return { objectives: [{ oa: official, os: printed[official].slice(0, 1) }], ownOs: page.os };
  return { ownOa: `${page.oa}.`, ownOs: page.os };
}

// ------------------------------------------------------ récitation and production

// The guides call these texts comptines the first week, then repeat them without the word.
const KNOWN_RHYMES = /« (Nehdi|Debbo) »|\bNehdi \/|Me ?xe jangaa a niir|Yaaram bi|Doom sama/u;

function recitation(input, contenu) {
  const title = oneLine(contenu).slice(0, 130);
  const isRhyme = /texte de comptine/iu.test(oneLine(input.text)) || KNOWN_RHYMES.test(title);
  const text = isRhyme ? "Mémoriser et restituer une comptine" : "Mémoriser et restituer un poème";
  return withPageWording(input, { objectives: [objective(input, "Restituer des comptines", [text])] }, { keepOa: true });
}

const DICTATED = /dictée à l[’']\s?adulte|fite mukàllaf|fiteb mukàllaf|fido mawɗo|bindloo/iu;
const COLLECTIVE = /interactive|denndan?gol|mbooloo|ndokir|collective|martyre|mbokatoor|no leng/iu;
const ON_THEIR_OWN = /autonome|gooto|sangof|amul ndimbal/iu;

// Paliers 6 to 8 of CP: writing follows the week's theme. [first week, last week, OA, OS]
const WRITING_THEMES = [
  [10, 10, "Relater par écrit des actions", ["Relater par écrit des actions accomplies par soi"]],
  [11, 13, "Relater par écrit des actions", ["Relater par écrit des actions accomplies par quelqu’un"]],
  [15, 15, "Décrire par écrit", ["Rédiger une petite description d’un objet"]],
  [16, 16, "Décrire par écrit", ["Rédiger une petite description d’un animal"]],
  [17, 17, "Décrire par écrit", ["Rédiger une petite description d’une personne"]],
  [18, 18, "Comparer par écrit", ["Rédiger une petite comparaison d’objets"]],
  [19, 19, "Comparer par écrit", ["Rédiger une petite comparaison d’animaux"]],
  [21, 21, "Produire des énoncés pour interdire", ["Écrire des énoncés pour interdire"]],
  [22, 23, "Produire des énoncés pour donner des indications", ["Produire des énoncés pour préparer"]],
];

function production(input) {
  const { week } = input.header;
  const palier = palierNumber(gradeOf(input), week);
  if (palier >= 6) {
    const theme = WRITING_THEMES.find(([first, last]) => week >= first && week <= last);
    if (!theme) throw new Error(`no writing theme for week ${week}`);
    return withPageWording(input, { objectives: [objective(input, theme[2], theme[3])] });
  }
  const ways = oneLine([input.title, ...input.activities.map((activity) => activity.title)].join(" · "));
  const objectives = [];
  if (DICTATED.test(ways)) objectives.push(objective(input, "Produire oralement", ["Produire un énoncé"]));
  if (COLLECTIVE.test(ways)) objectives.push(objective(input, "Participer à la production", ["Produire collectivement"]));
  if (ON_THEIR_OWN.test(ways) && palier >= 4) objectives.push(objective(input, "Rédiger un énoncé", ["Rédiger un énoncé"]));
  // CP weeks 2 to 8 repeat week 1's collective writing without naming it again.
  if (!objectives.length && palier === 5) objectives.push(objective(input, "Participer à la production", ["Produire collectivement"]));
  if (!objectives.length) throw new Error(`production: no rule for « ${ways} »`);
  return withPageWording(input, { objectives });
}

// ---------------------------------------------------------------- lecture

const SOUNDS = "Identifier les composantes sonores";
const WRITTEN_WORLD = "Se familiariser avec le monde";
const STROKES = "Maîtriser les graphismes";
const LETTERS_AND_SOUNDS = "Maîtriser des correspondances";
const ALL_STROKES = "Tracer des ronds, des points";
const APPROXIMATE = { approximate: true };

// Work on sounds, most precise first. The objectives are printed in palier 1 only.
const SOUND_RULES = [
  [/comptines/iu, "Dire des comptines"],
  [/riment/iu, "Identifier à l’oral"],
  [/compter les mots|nombre de mots/iu, "Distinguer des mots"],
  [/attaque|unir des syllabes/iu, "Scander des syllabes", APPROXIMATE],
  [/unir des phonèmes|compter les phonèmes/iu, "Localiser un son", APPROXIMATE],
  [/phonèmes identiques/iu, "Repérer des syllabes identiques", APPROXIMATE],
  [/syllabes identiques/iu, "Repérer des syllabes identiques"],
  [/locali[sz]er/iu, "Localiser un son"],
  [/remplacer|supprimer|ajouter|manipuler/iu, "Remplacer, supprimer"],
  [/(compter|dénombrer)[^.]{0,45}syllabes|nombre de syllabes/iu, "Dénombrer les syllabes"],
];

function sounds(input, wording) {
  const rule = SOUND_RULES.find(([pattern]) => pattern.test(wording));
  if (!rule) throw new Error(`sounds: no rule for « ${wording.slice(0, 90)} »`);
  const [, os, marks] = rule;
  const inPalierOne = palierNumber(gradeOf(input), input.header.week) === 1;
  return objective(input, SOUNDS, [os], { ...(inPalierOne ? {} : { fromPalier: 1 }), ...marks });
}

// Tracing: the official list names these strokes; the séance works on one of them.
const LISTED_STROKES = /^(des )?(ronds|points|lignes horizontales|lignes verticales|lignes obliques|courbes|boucles|cannes)$/iu;
const STROKE_RULES = [
  [/tenue/iu, "Tenir correctement"],
  [/ronds\/lignes? horizontales?/iu, "Tracer des combinaisons : ronds/ligne horizontale"],
  [/ronds\/lignes? verticales?/iu, "Tracer des combinaisons : ronds/ligne verticale"],
  [/lignes brisées/iu, "Tracer des lignes brisées"],
  [/successions de lignes courbes/iu, "Tracer des vagues", APPROXIMATE],
  [/ponts|triangles|chemin|fermées/iu, ALL_STROKES, APPROXIMATE],
];

function strokes(input, title) {
  const rule = STROKE_RULES.find(([pattern]) => pattern.test(title));
  if (rule) return objective(input, STROKES, [rule[1]], rule[2]);
  const stroke = /tracer (.+)$/iu.exec(title)?.[1];
  if (stroke && LISTED_STROKES.test(stroke)) return objective(input, STROKES, [ALL_STROKES], { part: `Tracer ${stroke}` });
  return objective(input, STROKES, [ALL_STROKES]);
}

// The kind of text a palier reads is part of its objectives' wording.
const TEXT_KIND = { 6: " narratif", 7: " descriptif", 8: " injonctif" };

function listening(input) {
  const palier = palierNumber(gradeOf(input), input.header.week);
  const oa = palier <= 4 ? "Écouter et comprendre" : "Lire et comprendre";
  const what = TEXT_KIND[palier] ? `texte${TEXT_KIND[palier]}` : "petit texte";
  const main = `Dégager l’idée générale d’un ${what} lu par le maître`;
  const retell = `Reformuler avec ses propres mots un ${what} lu par le maître`;
  const firstLanguageOnly = palier <= 4 && input.language === "L2";
  return objective(input, oa, firstLanguageOnly ? [main] : [main, retell]);
}

function readingAlone(input) {
  const palier = palierNumber(gradeOf(input), input.header.week);
  const main = "Dégager l’idée générale d’un";
  // Palier 2 prints this OA only for texts the teacher reads.
  if (palier === 2) return objective(input, "Comprendre de petits textes", [main, "Reformuler"], APPROXIMATE);
  if (TEXT_KIND[palier]) return objective(input, "Lire et comprendre", [`${main} petit texte${TEXT_KIND[palier]} lu par soi-même`]);
  const alone = `${main} texte lu par soi-même`;
  const retell = "Reformuler avec ses propres mots un petit texte lu par soi-même";
  return objective(input, "Lire et comprendre", palier <= 4 ? [alone, retell] : [alone]);
}

function strategy(input) {
  const kind = TEXT_KIND[palierNumber(gradeOf(input), input.header.week)];
  return objective(input, "Lire et comprendre", [`Dégager l’idée générale d’un texte${kind} lu par le maître`], APPROXIMATE);
}

function lettersAndSounds(input, isWeeklyReviewOrDictation) {
  const palier = palierNumber(gradeOf(input), input.header.week);
  if (palier === 2) return objective(input, LETTERS_AND_SOUNDS, ["Combiner"]);
  if (palier <= 5) return objective(input, LETTERS_AND_SOUNDS, ["Former des syllabes"]);
  const readAndWrite = "Lire/écrire des sons";
  return objective(input, LETTERS_AND_SOUNDS, isWeeklyReviewOrDictation ? [readAndWrite] : [readAndWrite, "Former des syllabes"]);
}

function wordMeaning(input) {
  const { week } = input.header;
  // CP weeks 15 to 19 build words from suffixes and families (week 19 only in French).
  const worksOnStructure = gradeOf(input) === "CP" && ((week >= 15 && week <= 18) || (week === 19 && input.language === "L2"));
  if (worksOnStructure) return objective(input, "Expliquer le sens", ["S’appuyer sur la structure"]);
  // In CI the pupils explain a word with examples and pictures, which the guides do not print as an OS.
  const marks = gradeOf(input) === "CI" ? APPROXIMATE : {};
  return objective(input, "Expliquer le sens", ["Identifier le sens"], marks);
}

const inPalier = (input, ...numbers) => numbers.includes(palierNumber(gradeOf(input), input.header.week));
const alphabet = (input) => objective(input, "Acquérir globalement les lettres", ["Identifier toutes les lettres"]);
const handwriting = (input) =>
  objective(input, LETTERS_AND_SOUNDS, ["Maîtriser la graphie"], inPalier(input, 1) ? { fromPalier: 2 } : {});
const fluency = (input) =>
  objective(input, "Développer la fluidité", ["Lire à haute voix"], inPalier(input, 1, 2) ? { fromPalier: 3 } : {});
const frequentWords = (input) =>
  objective(input, "Acquérir globalement des mots", ["Reconnaître"], inPalier(input, 5) ? { fromPalier: 6 } : {});
const writtenWorld = (input) => objective(input, WRITTEN_WORLD, ["Découvrir le monde"]);
const bookConventions = (input) => objective(input, WRITTEN_WORLD, ["Repérer les conventions"]);

// The first pattern an activity's title meets decides. `rest` is the séance's text from that title on.
const ACTIVITY_RULES = [
  [/audition/iu, listening],
  [/fluidité/iu, fluency],
  [/histoires lues|différents écrits|nature de l[’']écrit|lien oral|pourquoi apprendre|outils pour écrire/iu, writtenWorld],
  [/outil de classe|organisation d[’']un livre|sens\) de lecture|phrase dans un texte|connecteurs/iu, bookConventions],
  [/compréhension|[ée]tude de texte/iu, readingAlone],
  [/tenue correcte|tracer/iu, strokes],
  [/composantes sonores|manipulations phonologiques/iu, (input, title, rest) => sounds(input, rest)],
  [/conscience phono|syllabes? |syllabes$|phonèmes?|un son|comptines|compter les mots|rime/iu, sounds, /révision/iu],
  [/acquisition globale de mots/iu, frequentWords],
  [/voca?bulaire|vocbulaire/iu, wordMeaning],
  [/strat[ée]gie/iu, strategy],
  [/[ée]criture|copier/iu, handwriting],
];

function lectureActivity(input, title, rest) {
  if (inPalier(input, 1) && /remédiation systématique/iu.test(title)) return [alphabet(input), sounds(input, afterSounds(rest))];
  const rule = ACTIVITY_RULES.find(([pattern, , unless]) => pattern.test(title) && !unless?.test(title));
  if (rule) return [rule[1](input, title, rest)];
  if (/alphabet|lettres|prénom/iu.test(title) && inPalier(input, 1)) return [alphabet(input)];
  // A langage activity printed inside a lecture séance has no objective in this discipline.
  if (/: acquisition$/iu.test(title)) return [];
  // The alphabet song only opens these CP séances.
  if (/chanson de l[’']alphabet/iu.test(title)) return [];
  if (/hebdomadaire|dictée?/iu.test(title)) return [lettersAndSounds(input, true)];
  if (/révision|apprentissage|lettre|combinatoire|remédiation systématique|construction/iu.test(title)) return [lettersAndSounds(input, false)];
  throw new Error(`lecture: no rule for « ${title} »`);
}

const afterSounds = (text) => text.slice(Math.max(0, text.search(/composantes sonores/iu)));

/** Séances printed with no activity title (exercises to do at home) are read from their instructions. */
function untitledLecture(input) {
  const text = oneLine(input.text);
  const objectives = [];
  if (/graphisme/iu.test(input.discipline)) objectives.push(objective(input, STROKES, [ALL_STROKES]));
  if (/lettres de l[’']alphabet/iu.test(text)) objectives.push(alphabet(input));
  if (/nombre de mots/iu.test(text)) objectives.push(objective(input, SOUNDS, ["Distinguer des mots", "Dénombrer les syllabes"]));
  if (/présentation des nouvelles lettres/iu.test(text)) objectives.push(alphabet(input));
  if (/manière fluide/iu.test(text)) objectives.push(fluency(input));
  if (/copie /iu.test(text)) objectives.push(handwriting(input));
  if (!objectives.length) throw new Error("lecture: no activity title and no known instruction");
  return { objectives };
}

function merged(objectives) {
  const byOa = new Map();
  for (const one of objectives) {
    const key = [one.oa, one.fromPalier, one.approximate, one.part].join("|");
    const known = byOa.get(key);
    if (known) known.os = [...new Set([...known.os, ...one.os])];
    else byOa.set(key, { ...one, os: [...one.os] });
  }
  return [...byOa.values()];
}

/** Palier 6 on: « Lire/écrire… » comes first in the guide, whichever activity brought it. */
const inGuideOrder = (one, printed) => ({ ...one, os: printed[one.oa]?.filter((text) => one.os.includes(text)) ?? one.os });

function lecture(input) {
  const text = oneLine(input.text);
  const titles = input.activities.map((activity) => oneLine(activity.title)).filter((title) => !/^activité\s*:?\s*\d*\s*:?$/iu.test(title) && title);
  if (!titles.length) return untitledLecture(input);
  if (titles.every((title) => /rem[ée]diation cibl[ée]e/iu.test(title))) return { pending: PENDING_REMEDIATION };
  const objectives = titles.flatMap((title) => lectureActivity(input, title, text.slice(Math.max(0, text.indexOf(title)))));
  const alsoFluency = /fluidité/iu.test(input.title ?? "") && !objectives.some(({ oa }) => /fluidité/u.test(oa));
  if (alsoFluency) objectives.push(fluency(input));
  if (!objectives.length) throw new Error(`lecture: nothing but an opening in « ${titles.join(" · ")} »`);
  return { objectives: merged(objectives).map((one) => inGuideOrder(one, printedObjectives(one.fromPalier ?? palierNumber(gradeOf(input), input.header.week), "lecture"))) };
}

const BY_DISCIPLINE = { langage, recitation, production, lecture };

/** `contenu`: the fiche's own content, which says when it teaches another week's dialogue. */
export function chooseObjectives(input, contenu = "") {
  return BY_DISCIPLINE[disciplineOf(input)](input, contenu);
}
