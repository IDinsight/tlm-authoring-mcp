/*
 * What the CP edition of the reading teacher's guide does its own way: which editions
 * exist, how its pages print their headings, which routines it tells in full and
 * where, and the notes the experts read in the conversion report. The parser itself
 * is shared with CI, in scripts/convert-reading-guide.mjs.
 */

// The grade, as the guide and the CBEB name it ("Guide du CBEB, étape 1, niveau 2").
export const GRADE = { label: "CP", cbebLevel: "étape 1, niveau 2" };

// The five editions of the CP guide. The namespace only seeds the node ids: the editions
// are merged into one graph, senegal/cp/reading (merge-reading-editions.mjs).
export const EDITIONS = {
  pulaar: { language: "Pulaar", namespace: "senegal/cp/reading-pulaar" },
  wolof: { language: "Wolof", namespace: "senegal/cp/reading-wolof" },
  sereer: { language: "Seereer", namespace: "senegal/cp/reading-sereer" },
  soninke: { language: "Sooninke", otherSpellings: ["Soninké"], namespace: "senegal/cp/reading-soninke" },
  mandinka: { language: "Mandinka", namespace: "senegal/cp/reading-mandinka" },
};

// Session titles only the CP guide uses: the remediations are run in both languages.
export const EXTRA_DISCIPLINES = ["Lecture L1/L2", "Production d'écrits L1/L2"];

// No CP graph is live yet, so every edition reads a Palier's language pair the same way.
export const FIRST_EDITIONS = new Set();

// How the CP pages print what the CI pages print otherwise. Each pattern returns the
// same groups as the CI one it replaces in the converter.
export const PATTERNS = {
  // "Langage L1 : Séance 1", "Lecture L1 : Travail sur les CGP  Séance 2", "Écriture L1Séance 3",
  // "Lecture L1 | Séance 1", "Lecture L1 : Révision hebdomadaireSéance 1 30 min" (the layout
  // glues the séance number to the minutes: "Séance 130 min"), "… Séance 1 | 30 mn",
  // "Lecture L2 : Révision | Séance 2 |", "Lecture L1 | Travail sur les CGP | séance 1".
  // The layout can print the end of a paragraph on the heading's line: far to its left
  // ("absent.                  Lecture L2  Séance 2"), where a wide gap ends what is not the
  // title, or right before it ("…la fluidité et l’expression. Langage L1 : Séance 2"), where
  // a full stop does, when a discipline's name follows.
  // Groups: title, séance number, minutes.
  sessionHeader:
    /^\s*(?:.*\S\s{8,}|.*\.\s+(?=(?:Langage|Lecture|[ÉE]criture|Production|Poésie)\b))?(\S.*?)\s*[:|]?\s*(?:S|(?<=\|\s*)s)[ée]ance\s*([1-9])(?:\s*\|?\s*(\d{2,3})\s*mi?n)?\s*\|?\s*$/,
  // "Activité 1 : Révision des lettres-sons vues au CI | 30 min", "Activité 2 | Consolidation | 30 min",
  // "Gollal / Activité 1 Jaŋde hesere / Acquisition / 30 min", and a bare "Compréhension à
  // l’audition | 30 min" (no "Activité", so the minutes are what make it a heading), also
  // after a discipline: "Lecture L 2 : Acquisition globale de mots | 15 min".
  // Groups: number, title, minutes.
  activityLine:
    /^\s*(?:(?:[^/:|]{1,40}\/\s*(?=Activit))?Activit[ée]s?\s*(\d+)?\s*(?::|\||(?<=\d)\s{2,}|(?<=\/\s*Activit[ée]\s*\d+)\s+)\s*|(?:Lecture\s*L\s*[12]\s*:\s*)?(?=[^|:]{3,70}\|\s*\d+\s*mi?n\s*$))(.+?)(?:\s*[|/]\s*(\d+)\s*mi?n(?!\p{L}).*)?\s*$/iu,
  // A session heading printed without its Séance number: "Lecture L1/L2 : Remédiation ciblée",
  // "Poésie – Récitation L2", "Production d’écrits L1 :". Groups: discipline, the rest of the title.
  unnumberedSessionHeading:
    /^\s*((?:Lecture|Langage|[ÉE]criture|Production d['’][ée]crits|Po[ée]sie\s*[-–]?\s*R[ée]citation)\s*L[12](?:\/L2)?)\s*(?::\s*([^|:]{0,70}?))?\s*$/iu,
  // "Guide de l’enseignant(e) | Pulaar 7"; two Wolof pages print "Guide de l'enseignant(e) CP".
  footer: (language) => new RegExp(`Guide de l.enseignant\\(e\\)\\s*(?:\\|\\s*${language}|CP)`, "i"),
};

// The glyph reader's test for a heading drawn over an older wording of itself (a CI
// misprint) finds coloured word lists on CP pages, which are printed once: no repair.
export const REPAIRS_OVERPRINTED_LINES = false;

// The guide tells every method in full again at the start of each period: weeks 1, 10, 15
// and 21 write out what the weeks after them only refer back to ("E suit la démarche de la
// semaine 10, jour 2 pour l'apprentissage de lettres…"). Each telling is its own routine, and
// a session uses the telling its sentence names, or else the latest one before it.
export const RETELLING_WEEKS = [1, 10, 15, 21];

// The methods sessions refer back to. `refers` is matched anywhere in the referring sentence
// (the guide words it many ways: "pour la leçon d'écriture de la semaine 15, jour 2", "de la
// semaine 1, jour 2 pour la leçon d'écriture"); the first entry that matches wins, so
// "réapprentissage" comes before "apprentissage". `toldIn` names the telling by its session
// title (`discipline`) and activity title (`activity`, empty for the whole session), as in CI.
// `byLanguage` takes L1 or L2 from the sentence, else from the session it is in; `{L}` in its
// patterns stands for that language, and `sibling` is where to look when that language
// has no telling of its own.
// The Langage lessons ("pour la leçon de Langage L2, Activité : Consolidation") are read apart.
export const ROUTINE_TABLE = [
  // Not inside a weekly review: the review routine tells its own dictation step.
  { refers: /dicter les mots/i, name: "Dictée de mots", toldIn: { discipline: "^Lecture L[12](?!.*Révision)", activity: "^dictée\\.?$" } },
  // Told once in L1 and once in L2, a day apart, with each language's own text.
  { refers: /lecture de petits textes/i, name: "Lecture et compréhension de petits textes", byLanguage: true, toldIn: { discipline: "^Lecture\\s*{L}", activity: "petit texte", sibling: "^Lecture" } },
  { refers: /acquisition glob/i, name: "Acquisition globale de mots", toldIn: { discipline: "^Lecture L[12]", activity: "acquisition globale" } },
  { refers: /réapprentissage de lettre/i, name: "Réapprentissage de lettres", toldIn: { discipline: "^Lecture L1", activity: "réapprentissage|révision des lettres-sons" } },
  { refers: /apprentissage de (?:nouvelles )?lettres/i, name: "Apprentissage de lettres", toldIn: { discipline: "^Lecture L[12]", activity: "apprentissage de (?:la )?nouvelles? lettres?" } },
  { refers: /chanson de l'alphabe/i, name: "Chanson de l'alphabet", toldIn: { discipline: "^Lecture L[12]", activity: "chanson de l'alphabet" } },
  { refers: /dictée à l'\s*adulte/i, name: "Dictée à l'adulte", toldIn: { discipline: "^Production", activity: "dictée à l.\\s*adulte" } },
  { refers: /[ée]criture inter-?\s*active/i, name: "Écriture interactive", toldIn: { discipline: "^Production", activity: "[ée]criture inter-?\\s*active" } },
  // "La démarche … pour la production d'écrits" in a session whose activity is a
  // Dictée à l'adulte or an Écriture interactive means that method (`narrowedBy`).
  { refers: /production d'é?c?ri?ts?/i, name: "Production d'écrits", narrowedBy: ["Dictée à l'adulte", "Écriture interactive"], toldIn: { discipline: "^Production d'écrits L1", activity: "" } },
  // The L1 and the L2 weekly reviews are different methods (the L2 one reads groups of
  // letters, syllables and words, then dictates).
  { refers: /révision hebdomadaire|leçon de révision/i, name: "Révision hebdomadaire", byLanguage: true, toldIn: { discipline: "^Lecture\\s*{L}\\s*:\\s*Révision", activity: "" } },
  // The letters' warm-up of the first period; later "Révision" activities are reviews.
  { refers: /r[ée]vision/i, name: "Révision des lettres", toldIn: { discipline: "^Lecture L1", activity: "^révision\\.?$" }, linkBy: { discipline: "^Lecture L1", activity: "^révision\\.?$", toWeek: 8 } },
  { refers: /[ée]c?ri?ture(?! inter-?\s*active)/i, name: "Écriture", toldIn: { discipline: "^[ÉE]criture", activity: "^[ée]criture" } },
  { refers: /remédiation syst[eéè]matique/i, name: "Remédiation systématique", toldIn: { discipline: "^Lecture L", activity: "remédiation syst[eéè]matique" } },
  { refers: /remédiation cibl[ée]e/i, name: "Remédiation ciblée", toldIn: { discipline: "^Lecture L", activity: "remédiation ciblée" } },
  { refers: /compr[eé]hension [àa] l'audition/i, name: "Compréhension à l'audition", byLanguage: true, toldIn: { discipline: "^Lecture\\s*{L}", activity: "compr[eé]hension [àa] l.audition", sibling: "^Lecture" } },
  { refers: /étude de texte/i, name: "Étude de texte", toldIn: { discipline: "^Lecture L1", activity: "[ée]tude de texte" } },
  { refers: /récitation l1/i, name: "Récitation L1", toldIn: { discipline: "^Poésie\\s*[-–]\\s*Récitation L1", activity: "" } },
  { refers: /récitation l2/i, name: "Récitation L2", toldIn: { discipline: "^Poésie\\s*[-–]\\s*Récitation L2", activity: "" } },

  // Told in full each period but never referred back to: later sessions write them out
  // again with their own content, and are linked by their activity title. Each is told
  // in L1 and again in L2 (the L2 Vocabulaire teaches French suffixes, the L1 one the first
  // language's): one routine per language. A weekly review opens on its own short
  // « vocabulaire » step, which is not this lesson.
  { refers: null, name: "Développement de la fluidité", byLanguage: true, toldIn: { discipline: "^Lecture\\s*{L}", activity: "^développement de la fluidité", sibling: "^Lecture" } },
  { refers: null, name: "Vocabulaire", byLanguage: true, toldIn: { discipline: "^Lecture\\s*{L}(?!.*Révision)", activity: "^vocabulaire", sibling: "^Lecture(?!.*Révision)" } },
];

export const EDITION_ROUTINE_NOTES = {};
export const EDITION_PAGE_NOTES = {};

// Session headings an edition misprints, corrected by tome and page. Only where the
// guide's own structure settles it: the L2 Récitation is taught on Jour 4, in French.
export const MISPRINTED_TITLES = {
  pulaar: [
    {
      tome: 2,
      page: 43,
      printed: "Poésie-Récitation L1",
      title: "Poésie-Récitation L2",
      why: "Semaine 15 Jour 4 teaches the French poem « Le jour, la nuit », the L2 Récitation the later weeks point to",
    },
  ],
};
export const COMMON_ROUTINE_NOTES = {};

// How the report explains the sessions linked by title rather than by "E suit la démarche".
export const WRITTEN_OUT_AGAIN =
  "Some sessions write a routine's activity out again instead of referring back.";
