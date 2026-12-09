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
  // glues the séance number to the minutes: "Séance 130 min"), "… Séance 1 | 30 mn".
  // Groups: title, séance number, minutes.
  sessionHeader: /^\s*(\S.*?)\s*[:|]?\s*S[ée]ance\s*([1-9])(?:\s*\|?\s*(\d{2,3})\s*mi?n)?\s*$/,
  // "Activité 1 : Révision des lettres-sons vues au CI | 30 min", "Activité 2 | Consolidation | 30 min",
  // "Gollal / Activité 1 Jaŋde hesere / Acquisition / 30 min". Groups: number, title, minutes.
  activityLine:
    /^\s*(?:[^/:|]{1,40}\/\s*(?=Activit))?Activités?\s*(\d+)?\s*(?::|\||(?<=\d)\s{2,}|(?<=\/\s*Activité\s*\d+)\s+)\s*(.+?)(?:\s*[|/]\s*(\d+)\s*mi?n(?!\p{L}).*)?\s*$/iu,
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

// The routines the CP guide tells in full once and refers back to. Filled in from the
// guide's pages (see the conversion report).
export const ROUTINE_TABLE = [];

export const EDITION_ROUTINE_NOTES = {};
export const EDITION_PAGE_NOTES = {};
export const COMMON_ROUTINE_NOTES = {};

// How the report explains the sessions linked by title rather than by "E suit la démarche".
export const WRITTEN_OUT_AGAIN =
  "Some sessions write a routine's activity out again instead of referring back.";
