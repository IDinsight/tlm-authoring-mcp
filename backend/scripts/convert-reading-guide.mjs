#!/usr/bin/env node
/*
 * Build a reading graph (CI or CP) from the Ministry's teacher's guide.
 *
 * We have no curriculum file for CI or CP reading, only the two tomes of each grade's
 * teacher's guide (Guide de l'enseignant(e) CI – Pulaar, CP – Wolof…, MEN 2023). They hold
 * the whole year in a regular frame, so the course can be read off them:
 *
 *   Course → Semaine (LessonGrouping) → Leçon (LessonGrouping) → Jour (Lesson)
 *          → séance (Activity, its text as `content`)
 *
 * plus the routines the sessions refer back to ("E suit la démarche pour…"), the
 * integration and evaluation weeks (one Assessment each), and the standards the
 * guide quotes verbatim (Palier → objectif d'apprentissage → objectif spécifique).
 * The reading standards the guide never quotes are NOT invented here: that is a
 * separate, reviewable step. See docs/design-notes/ci-reading-from-guide.md.
 *
 * The output is the canonical `{ nodes, relationships }` envelope `import-kg`
 * reads. Everything the script had to guess, or could not place, goes into a
 * markdown report for the experts rather than silently into the graph.
 *
 * The CI and CP guides share this frame and this parser. What differs by grade — the
 * editions, which routines the guide tells in full and where, the notes for the
 * experts — sits in reading-guide/<grade>.mjs, chosen with `--grade` (CI by default).
 *
 * The guide comes in one edition per first language (Pulaar, Wolof, …), and each
 * edition is converted on its own: the letters taught each week, the texts and the
 * dialogues differ. `--edition` names the one being converted (see the grade's EDITIONS).
 * merge-reading-editions.mjs then puts a grade's editions into one graph.
 *
 * With `--inferred <file>` it also applies the reading standards we reconstructed
 * (seeds/senegal/<grade>/reading-<edition>/inferred-standards.mjs): those nodes and
 * alignments carry `provenance: "inferred-from-guide"` so experts can tell them
 * from quotes.
 *
 * With `--pydelity <domain.json>` it reads the guide from pydelity's reading of tome 1 (a
 * domain.json on the lesson_day → session schema) instead of from the PDF, and builds the
 * same graph with every rule below unchanged: a second, independent reading of the guide
 * whose fiches can be compared with ours. pydelity keeps a table's columns apart and reads
 * the symbols the guide draws as shapes (★ ▲), which pdftotext loses. Ids get their own
 * salt, so the two graphs never share a node id.
 *
 * Usage:
 *   node scripts/convert-reading-guide.mjs [--grade ci|cp] --edition <name> <tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]
 *   node scripts/convert-reading-guide.mjs [--grade ci|cp] --edition <name> --pydelity <domain.json> <out.json> [report.md] [--inferred <file>]
 *
 * Needs `pdftotext` (poppler) on PATH, and python3 with pdfplumber for the routines'
 * step tables (scripts/read-guide-tables.py) and for two printing habits the text layout
 * gets wrong (scripts/read-guide-glyphs.py). Ids are deterministic, so a re-run after a
 * parser fix keeps every node's id.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

function takeOption(list, flag) {
  const at = list.indexOf(flag);
  return at === -1 ? undefined : list.splice(at, 2)[1] ?? null;
}

// What differs between the CI and the CP guide (editions, routines, notes) lives in
// one file per grade under reading-guide/; everything else here is shared.
const GRADE_RULES = { ci: "./reading-guide/ci.mjs", cp: "./reading-guide/cp.mjs" };

const args = process.argv.slice(2);
const inferredPath = takeOption(args, "--inferred");
const pydelityPath = takeOption(args, "--pydelity");
const editionName = takeOption(args, "--edition");
const gradeName = takeOption(args, "--grade") ?? "ci";
if (!GRADE_RULES[gradeName]) {
  console.error(`convert-reading-guide: --grade must be one of ${Object.keys(GRADE_RULES).join(", ")}.`);
  process.exit(1);
}
const rules = await import(GRADE_RULES[gradeName]);
const { GRADE, EDITIONS, ROUTINE_TABLE } = rules;
const edition = EDITIONS[editionName];
if (args.length < (pydelityPath ? 1 : 3) || inferredPath === null || pydelityPath === null || !edition) {
  console.error(
    "convert-reading-guide: expected `[--grade ci|cp] --edition <" + Object.keys(EDITIONS).join("|") + "> " +
      "<tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]`, or `--pydelity <domain.json>` " +
      "in place of the two PDFs.",
  );
  process.exit(1);
}
const [tome1Path, tome2Path, outPath, reportPath] = pydelityPath ? [null, null, ...args] : args;
const pdfPaths = [tome1Path, tome2Path];

// ─── Shared properties ────────────────────────────────────────────────────────

const SOURCE_PROPS = {
  academicSubject: "Langue et Communication",
  author: "Ministère de l’Éducation nationale",
  attributionStatement:
    "© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale, 2023. " +
    `Source: Guide de l’enseignant(e) ${GRADE.label} – ${edition.language}, Tomes 1 et 2.`,
  license: "All rights reserved (source PDF)",
  provider: "IDinsight | Learning Commons",
  inLanguage: "fr",
};

// Which lesson of the week a day belongs to: lesson a on days 1–2, b on 3–4, c on 5.
const LESSON_INDEX_BY_DAY = { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2 };

// Session titles as the guide spells them, longest first so "Langage L1/L2" wins
// over "Langage L1". "Kaalgol" (Pulaar), "Waxin" (Wolof), "A layooƭ" (Seereer, once
// misprinted "A layoot"), "Sefe moxo" (Sooninke), "Diyaamuñaa" (Mandinka), "Fnsaante"
// (Balant) and "Woyohaaɗ" (Saafi-Saafi) title a Langage L1 session. Keys are matchingKey's
// form: lower case, accents and tildes dropped ("diyaamunaa").
const DISCIPLINES = [
  // A grade's own session titles, longest first like the rest (CP: "Lecture L1/L2").
  ...(rules.EXTRA_DISCIPLINES ?? []),
  "Langage L1/L2",
  "Langage L1",
  "Langage L2",
  "Lecture L1",
  "Lecture L2",
  "Production d'écrits L1",
  "Production d'écrits L2",
  "Écriture L1",
  "Écriture L2",
  "Graphisme",
  "Compréhension à l'audition",
  "Poésie – Récitation L1",
  "Poésie – Récitation L2",
  "Poésie – Récitation",
];
const DISCIPLINE_ALIASES = {
  kaalgol: "Langage L1",
  waxin: "Langage L1",
  "a layooƭ": "Langage L1",
  "a layoot": "Langage L1",
  "sefe moxo": "Langage L1",
  sefemoxo: "Langage L1",
  diyaamunaa: "Langage L1",
  fnsaante: "Langage L1",
  woyohaaɗ: "Langage L1",
};

// The standards strand a quoted Palier belongs to, by the session that quotes it.
function strandOfDiscipline(discipline) {
  if (discipline.startsWith("Production d'écrits")) return "Communication écrite – Production d'écrits";
  if (discipline.startsWith("Langage") || discipline.startsWith("Poésie")) return "Communication orale";
  return "Communication écrite – Lecture-écriture";
}

// ─── Small helpers ────────────────────────────────────────────────────────────

// A UUID derived from a stable key (UUIDv5-shaped), so re-runs keep ids.
function stableId(key) {
  const salt = pydelityPath ? `${edition.namespace}|pydelity` : edition.namespace;
  const bytes = createHash("sha1").update(`${salt}|${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// The guide mixes ’ and ', and wraps text with runs of spaces.
function normalizeText(text) {
  return text.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

function matchingKey(text) {
  return normalizeText(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

// Turn a session's layout lines into readable text: drop the shared indentation
// and runs of blank lines, keep the columns the guide lays out side by side.
function linesToContent(lines) {
  const texts = lines.map((line) => line.text.replace(/\s+$/, ""));
  const indents = texts.filter((t) => t.trim()).map((t) => t.match(/^ */)[0].length);
  const sharedIndent = indents.length ? Math.min(...indents) : 0;
  return texts
    .map((t) => t.slice(sharedIndent))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function pagesOf(lines) {
  return [...new Set(lines.map((line) => line.page))];
}

// ─── Reading the PDFs ─────────────────────────────────────────────────────────

function readPages(pdfPath) {
  const text = execFileSync("pdftotext", ["-layout", pdfPath, "-"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const quirks = readPrintQuirks(pdfPath);
  return text
    .replace(SYMBOL_FONT_CHARACTERS, (char) => SYMBOL_FONT_MEANINGS[char])
    .split("\f")
    .map((page, index) => repairPage(page, quirks[index + 1], index + 1));
}

// The CP guide draws the "|" between a heading's fields ("Révision hebdomadaire | Séance 1 |
// 30 min") in a symbol font, which pdftotext reports as a private-use code point. No CI
// guide prints it. (Other private-use code points mean different glyphs in different
// fonts — U+F0AB is a star block marker in both grades — so they are left as they are.)
const SYMBOL_FONT_MEANINGS = { "\uF07C": " | " };
const SYMBOL_FONT_CHARACTERS = new RegExp(`[${Object.keys(SYMBOL_FONT_MEANINGS).join("")}]`, "g");

// Two printing habits the text layout gets wrong, located from the PDF's own characters
// (scripts/read-guide-glyphs.py): a bullet drawn as a Wingdings "y", and a heading drawn
// over an older wording of itself (tome 1 p.78 of three editions).
const GLYPH_READER = new URL("./read-guide-glyphs.py", import.meta.url).pathname;

function readPrintQuirks(pdfPath) {
  const json = execFileSync("python3", [GLYPH_READER, pdfPath], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(json);
}

function repairPage(page, quirks, pageNumber) {
  page = separateTableHeaderFromActivity(page);
  if (!quirks) return page;
  let lines = page.split("\n");
  // Only the CI guide draws a heading over an older wording of itself; on CP pages the
  // same test finds coloured word lists, which are printed once.
  const overprinted = rules.REPAIRS_OVERPRINTED_LINES === false ? [] : quirks.doubledLines ?? [];
  for (const visible of overprinted) lines = replaceOverprintedLine(lines, visible, pageNumber);
  for (const word of quirks.bulletsBefore ?? []) lines = restoreBullet(lines, word, pageNumber);
  return lines.join("\n");
}

// Some CP pages print an activity heading across the "Activités de l’E" header of the
// table below it, and the layout interleaves the two, over two lines or on one:
//     Activités deActivité
//     l’E     1 | Acquisition | 30 min
//     Activités de l’EActivité 1 | Acquisition | 30 min Activités des élèves
// They become the heading the session reader knows, then the header.
const HEADER_OVER_ACTIVITY_TWO_LINES = /^(\s*)Activités de\s*Activit[ée]\s*\n\s*l['’]E\s+(\d\s*\|.*)$/gm;
const HEADER_OVER_ACTIVITY_ONE_LINE = /^(\s*)Activités de l['’]E\s*Activit[ée]\s*(\d\s*\|.*?\|\s*\d+\s*mi?n)\s*Activités des élèves\s*$/gm;

function separateTableHeaderFromActivity(page) {
  return page
    .replace(HEADER_OVER_ACTIVITY_TWO_LINES, "$1Activité $2\n$1Activités de l’E")
    .replace(HEADER_OVER_ACTIVITY_ONE_LINE, "$1Activité $2\n$1Activités de l’E   Activités des élèves");
}

// The layout spreads a line drawn twice over several staggered lines, from one holding
// its first word ("Activité") to the next blank line; they become the line as printed,
// its minutes set apart as on any other activity heading.
function replaceOverprintedLine(lines, visible, pageNumber) {
  const start = lines.findIndex((line, index) => {
    const opening = line.trim();
    return opening && visible.startsWith(opening) && lines[index + 1]?.trim().startsWith(opening);
  });
  if (start === -1) {
    console.warn(`convert-reading-guide: p.${pageNumber}: no staggered lines for "${visible}"`);
    return lines;
  }
  let end = start + 1;
  while (end < lines.length && lines[end].trim()) end += 1;
  const indent = lines[start].match(/^\s*/)[0];
  const line = indent + visible.replace(/\s+(\d+\s*min)$/, "      $1");
  return [...lines.slice(0, start), line, ...lines.slice(end)];
}

// A bullet's "y" is found by the word printed after it.
function restoreBullet(lines, word, pageNumber) {
  const bulletBefore = new RegExp(`(^|\\s)y(?=\\s+${escapeRegExp(word)})`);
  const index = lines.findIndex((line) => bulletBefore.test(line));
  if (index === -1) {
    console.warn(`convert-reading-guide: p.${pageNumber}: no "y" before "${word}"`);
    return lines;
  }
  const repaired = [...lines];
  repaired[index] = lines[index].replace(bulletBefore, "$1•");
  return repaired;
}


// The table of contents lists every week with its lessons, or says it is an
// integration or evaluation week. It is the only reliable week → lessons map:
// page headers are sometimes wrong (tome 1 has pages headed "Leçon 59").
// A week numbered no higher than the one before it is a misprint (the CP tome 2 lists
// "Semaine 21" twice; the second is week 22): it is the next week.
function readTableOfContents(pages, tomeNumber, report) {
  const tocPage = pages.find((page) => /TABLE DES MATI[ÈE]RES/.test(page));
  const weeks = [];
  for (const line of tocPage.split("\n")) {
    const entry = line.match(/Semaine\s+(\d+)\s*:\s*(.*?)\s*\.{4,}/);
    if (!entry) continue;
    const label = entry[2].replace(/[.\s]+$/, "");
    const lessons = label.match(/Leçons?\s+(\d+)\s*-\s*(\d+)/);
    const previous = weeks.at(-1);
    let number = Number(entry[1]);
    if (previous && number <= previous.number) {
      report.headerFixes.push(`Tome ${tomeNumber} table of contents: "Semaine ${number} : ${label}" follows Semaine ${previous.number}; read as Semaine ${previous.number + 1}.`);
      number = previous.number + 1;
    }
    weeks.push({
      number,
      label,
      kind: lessons ? "teaching" : /valuation|Ɓeto|Natt|liiƥ o podel|Xencende|Tenbesumaŋo|Ginliigi|Ɓees teembin/iu.test(label) ? "evaluation" : "integration",
      firstLesson: lessons ? Number(lessons[1]) : null,
    });
  }
  return weeks;
}

// Header lines carry only these words and numbers: "Semaine 3  Jour 1  Leçon 7",
// "Semaine 8  Tabitingol  Intégration" ("Boole mooñ" in Wolof; week 25 is "Ɓeto
// tolno" / "Nattum tolluwaay"; Seereer "A tokrand", "A liiƥ o podel"; Sooninke "Yeregende",
// "Xencende"; Mandinka "Kafuñoomoo", "Tenbesumaŋo"; Balant "Ginhótir", "NƁuuru ma nhotirre",
// "Ginɓuurur" (also "Gimbuurur"), "Ginliigi bjete"; Saafi-Saafi "Ɓekɗoh", "Ambsoh",
// "Ɓees teembin"), or a stray "12"
// from an overlaid layer.
// \b only knows ASCII letters, so the boundaries are spelled out for "Évaluation" and "ƁETO".
// Two overlaid layers can also glue a word to the other layer's number ("Semaine10"
// above "9", Seereer T1 p.141): that token marks a header line but is never read as a number.
const HEADER_WORDS =
  /(?<![\p{L}\d])((?:semaine|jour|leçon)\d+|semaine|jour|leçon|tabitingol|int[ée]gration|ɓeto|tolno|boole|mooñ|natt|nattum|tolluwaay|a tokrand|a liiƥ o podel|yeregende|xencende|kafuñoomoo|tenbesumaŋo|ginhótir|nɓuuru ma nhotirre|ginɓuurur|gimbuurur|ginliigi bjete|ɓekɗoh|ambsoh|ɓees teembin|évaluation|sigiran|tolnoévaluation|de|niveau|\d+)(?![\p{L}\d])/giu;

// The CP guide prints "SEMAINE 1 : Jour 1 | Leçon 1", with a colon and a bar between the
// fields, and its special weeks "SEMAINE 14 : MOOÑ / INTEGRATION", "SEMAINE 25 : Sigiran
// xencende" (Sooninke) or "Ɓeto tolnoÉvaluation" (Pulaar, two words run together).
function isHeaderLine(line) {
  return line.trim() !== "" && line.replace(HEADER_WORDS, "").replace(/[:|/]/g, "").trim() === "";
}

// The Balant tome 2 prints its footer over an older "CI - Wolof" one, which pdftotext
// splits into staggered fragments ("de l'enseignant(e)", "l'enseignant(e) CI", "CI -- Wolof",
// "Balant   21"); each fragment is dropped like the footer itself.
const OVERLAID_FOOTER_FRAGMENT =
  /^\s*(?:(?:de )?l.enseignant\(e\)(?: CI)?|CI -+ Wolof|Balant(?:\s+\d{1,3})?)\s*$/;

// It also leaves "Guide" and "Guide de" on lines of their own, sometimes beside the page
// number. Only for Balant: the other guides print a few such lines that are not footers.
const BALANT_FOOTER_FRAGMENT = /^\s*(?:\d{1,3}\s+)?Guide(?: de)?(?:\s+\d{1,3})?\s*$/;

const GRADE_FOOTER = rules.PATTERNS?.footer?.(edition.language);

function isFooterLine(line) {
  return (
    GRADE_FOOTER?.test(line) ||
    new RegExp(`Guide de l.enseignant\\(e\\) ${GRADE.label}\\s*-\\s*${edition.language}`, "i").test(line) ||
    /^\s*\d{1,3}\s*$/.test(line) ||
    OVERLAID_FOOTER_FRAGMENT.test(line) ||
    (editionName === "balant" && BALANT_FOOTER_FRAGMENT.test(line))
  );
}

// Split a page into its header fields and its body lines.
function readPage(pageText) {
  const lines = pageText.split("\n");
  const firstBodyLine = lines.findIndex((line) => line.trim() !== "" && !isHeaderLine(line));
  const headerText = lines.slice(0, firstBodyLine === -1 ? lines.length : firstBodyLine).join(" ");
  const number = (pattern) => {
    const found = headerText.match(pattern);
    return found ? Number(found[1]) : null;
  };
  return {
    header: {
      week: number(/Semaine\s+(\d{1,2})\b/i),
      // An overlaid layer can double the digit ("Jour 22" for Jour 2).
      day: number(/Jour\s+([1-5])(?:\1)?(?!\d)/i),
      lesson: number(/Leçon\s+(\d{1,2})\b/i),
      isSpecialWeek: /Tabitingol|Int[ée]gration|ƁETO|Boole mooñ|Natt|A tokrand|A liiƥ o podel|Yeregende|Xencende|Kafuñoomoo|Tenbesumaŋo|Ginhótir|NƁuuru ma nhotirre|Ginɓuurur|Gimbuurur|Ginliigi bjete|Ɓekɗoh|Ambsoh|Ɓees teembin|Évaluation de niveau/iu.test(headerText),
    },
    bodyLines: firstBodyLine === -1 ? [] : bodyBeforeFooter(lines.slice(firstBodyLine)).filter((line) => !isFooterLine(line)),
  };
}

// A footer printed over an older one ("CI - Pulaar" over "CI - Seereer", Pulaar tome 1 p.198;
// Sooninke tome 1; every even page of Balant tome 2) comes out as fragments, one per line,
// glued in places ("Guidede", "del'enseignant(e)") so no fragment pattern can list them all.
// They always open on the page number beside "Guide": the page ends there.
const OVERPRINTED_FOOTER_START = /^\s*\d{1,3}\s+Guide\s*$/;

function bodyBeforeFooter(lines) {
  const footerStart = lines.findIndex((line) => OVERPRINTED_FOOTER_START.test(line));
  return footerStart === -1 ? lines : lines.slice(0, footerStart);
}

// ─── Placing each page in the year ────────────────────────────────────────────

// Decide which week and day a page belongs to. Pages run in order, so a header
// that would move us backwards, or to a week this tome does not hold, is a typo:
// we keep the running position and report it.
function placePage(header, previous, weeksOfTome, pageRef, report, pageOpensSession, pageOpensFirstSeance) {
  const weekNumbers = new Set(weeksOfTome.map((week) => week.number));
  let week = previous.week;
  if (header.week !== null) {
    const plausible = weekNumbers.has(header.week) && (week === null || header.week >= week);
    if (plausible) week = header.week;
    else report.headerFixes.push(`${pageRef}: header says Semaine ${header.week}; kept Semaine ${week}.`);
  }
  if (week === null) return null; // front matter, before week 1

  const weekInfo = weeksOfTome.find((entry) => entry.number === week);
  if (weekInfo.kind !== "teaching") return { week, day: null, weekInfo };

  const weekChanged = week !== previous.week;
  const day = weekChanged
    ? header.day ?? 1
    : correctedDay(header.day, previous, pageOpensSession, pageOpensFirstSeance, `${pageRef} (Semaine ${week})`, report);
  const lesson = weekInfo.firstLesson + LESSON_INDEX_BY_DAY[day];
  if (header.lesson !== null && header.lesson !== lesson) {
    report.headerFixes.push(
      `${pageRef}: header says Leçon ${header.lesson}; Semaine ${week} Jour ${day} is Leçon ${lesson}.`,
    );
  }
  return { week, day, lesson, weekInfo };
}

// Every day ends with "Activités pour la maison", which is steadier than the page
// headers: a header that moves to the next day before the homework, or stays on a
// day whose homework is done, is a typo (week 22 has one). The one exception: a header
// that moves to the next day on a page opening that day's "Séance 1" is right, and the
// day before printed its homework with no heading (Sooninke week 20 Jour 1).
function correctedDay(headerDay, previous, pageOpensSession, pageOpensFirstSeance, pageRef, report) {
  if (previous.day === null) return headerDay ?? 1;
  const day = headerDay ?? previous.day;
  // A day never goes back within a week: a header that does is a misprint ("Jour 2" after
  // Jour 3, Sooninke T1 p.82) or a hidden layer of the page ("jour 1" under "2", T2 p.127).
  if (day < previous.day) {
    report.headerFixes.push(`${pageRef}: header says Jour ${day} after Jour ${previous.day}; kept Jour ${previous.day}.`);
    return previous.day;
  }
  if (day === previous.day && previous.dayClosed && pageOpensSession) {
    report.headerFixes.push(`${pageRef}: Jour ${day} already ended with its homework; this page is Jour ${day + 1}.`);
    return day + 1;
  }
  if (day === previous.day + 1 && !previous.dayClosed && pageOpensFirstSeance) {
    report.headerFixes.push(`${pageRef}: Jour ${previous.day}'s homework has no heading; this page opens Jour ${day}'s Séance 1.`);
    return day;
  }
  if (day > previous.day && !previous.dayClosed) {
    report.headerFixes.push(`${pageRef}: header says Jour ${day} before Jour ${previous.day}'s homework; kept Jour ${previous.day}.`);
    return previous.day;
  }
  return day;
}

// ─── Sessions ─────────────────────────────────────────────────────────────────

// A grade's own way of printing a heading (rules.PATTERNS) replaces CI's, with the same groups.
const SESSION_HEADER = rules.PATTERNS?.sessionHeader ?? /^\s*(\S.*?)\s{3,}S[ée]ance\s*(\d+)\s*$/;
const HOMEWORK_HEADER = /^\s*Activités pour la maison\s*$/;
// Some pages write "ACTIVITÉ 4 :", hence the case-insensitive Unicode match.
// The Wolof guide opens its first Langage L1 sessions bilingually, its own words
// before a slash: "Jotaayu njàng mu jëkk / Activité 1   Dal / Acquisition   30 min"
// (a colon or a wide gap after the number; Sooninke's week 1 prints a single space,
// "Golli fana / Activité 1 Xaran fanan kitayu / Acquisition"). On such a line only the
// French half of the title is kept; elsewhere a slash belongs to the title
// ("minuscules / majuscules"). Mandinka puts its own word after "Activité" instead:
// "Activité / Baaroo 1 : Acquisition / Dundaa", where the French half comes first.
const ACTIVITY_LINE = rules.PATTERNS?.activityLine ??
  /^\s*(?:[^/:]{1,40}\/\s*(?=Activit))?Activités?(?:\s*\/\s*Baaroo)?\s*(\d+)?(?:\s*:\s*|(?<=\d)\s{2,}|(?<=\/\s*Activité\s*\d+)\s+)(.+?)(?:\s{2,}(\d+)\s*min\b.*)?\s*$/iu;
const BILINGUAL_ACTIVITY_LINE = /^\s*[^/:]{1,40}\/\s*Activit/iu;
const LOCAL_WORD_AFTER_ACTIVITY = /^\s*Activités?\s*\/\s*Baaroo/iu;

function activityTitleOf(line, title) {
  if (BILINGUAL_ACTIVITY_LINE.test(line)) return title.split(/\s\/\s/).at(-1);
  if (LOCAL_WORD_AFTER_ACTIVITY.test(line)) return title.split(/\s\/\s/)[0];
  return title;
}

// A title's matching key, with any dash spaced the same way: the CP guide writes
// "Poésie-Récitation L1" as well as "Poésie – Récitation L1".
function disciplineKey(text) {
  return matchingKey(text.replace(/[()]/g, "")).replace(/\s*[-–]\s*/g, " – ");
}

// An edition's own name for a session, with the language after it ("KAALGOL L1", CP Pulaar).
function aliasWithLanguage(key) {
  const [, base, language] = key.match(/^(.*?)\s+(l[12])$/) ?? [];
  const alias = base && DISCIPLINE_ALIASES[base];
  return alias ? alias.replace(/L[12]$/, language.toUpperCase()) : null;
}

function disciplineOf(title, report, pageRef) {
  const key = disciplineKey(title);
  const alias = DISCIPLINE_ALIASES[key] ?? aliasWithLanguage(key);
  if (alias) return alias;
  const known = DISCIPLINES.find((name) => key.startsWith(disciplineKey(name)));
  if (known) return known;
  // The CP guide prefixes the title with the edition's own name for it ("WAXIN / Langage L1",
  // "SEFEMOXO/Langage L1"), and the layout can glue the end of a sentence from the column
  // beside it to the title ("… et l'expression. Langage L1"): the title is what follows.
  const tail = title.match(/(?:\/|\.\s)\s*([^/.]+)$/)?.[1];
  if (tail && startsWithDiscipline(tail)) return disciplineOf(tail, report, pageRef);
  // "SEFEMOXO/Langage" (no L1): the edition's own name says which session it is.
  const ownName = DISCIPLINE_ALIASES[disciplineKey(title.split("/")[0])];
  if (title.includes("/") && ownName) return ownName;
  report.unknownDisciplines.push(`${pageRef}: "${title}"`);
  return normalizeText(title.split(/\s*:\s*/)[0]);
}

function startsWithDiscipline(text) {
  const key = disciplineKey(text);
  return key in DISCIPLINE_ALIASES || aliasWithLanguage(key) !== null ||
    DISCIPLINES.some((name) => key.startsWith(disciplineKey(name)));
}

// Weeks 6 and 7 Jour 5 print their review heading as "Lecture L1 : Révision" (no gap, no
// Séance number). Without this, its three activities fold into the session above it.
const REVIEW_HEADING = /^\s*(Lecture L[12]) : Révision\s*$/;

// Tome 1 of the Pulaar guide prints four Lecture headings with their subtitle but no Séance
// badge, between two Langage blocks (pp.79, 106, 147, 186): "Lecture L1 : Compréhension à
// l'audition (L1)". Unread, the Lecture session's activities fold into the Langage session
// above it, and the day loses a session. A heading is centred, so it is indented; a body
// line that happens to start with "Lecture L1 :" is a sentence, ending in punctuation.
const UNBADGED_LECTURE_HEADING = /^\s{6,}(Lecture L[12]) : ([^.;?!,|]+?)\s*$/;

function readUnbadgedLectureHeading(line, report, pageRef) {
  const found = line.match(UNBADGED_LECTURE_HEADING);
  const holdsAnotherField = /\S\s{3,}\S|S[ée]ance|\bmin\b/.test(line);
  if (!found || holdsAnotherField) return null;
  const title = normalizeText(`${found[1]} : ${found[2]}`.replace(/\s*\(suite\)/i, ""));
  return { title, discipline: disciplineOf(found[1], report, pageRef), seance: null };
}

// A session opens with "<title>   Séance N", or, on review days, "<discipline>   Révision".
function readSessionHeader(line, report, pageRef) {
  const found = line.match(SESSION_HEADER);
  if (found) {
    const title = normalizeText(found[1].replace(/\(suite\)/i, ""));
    const minutes = found[3] ? { minutes: Number(found[3]) } : {};
    return { title, discipline: disciplineOf(title, report, pageRef), seance: Number(found[2]), ...minutes };
  }
  const review = line.match(REVIEW_HEADING);
  if (review) return { title: normalizeText(line), discipline: review[1], seance: null };
  // A heading with no Séance number, in a grade that prints them ("Lecture L1/L2 : Remédiation ciblée", CP).
  const unnumbered = rules.PATTERNS?.unnumberedSessionHeading && line.match(rules.PATTERNS.unnumberedSessionHeading);
  if (unnumbered) {
    const title = normalizeText(unnumbered[2] ? `${unnumbered[1]} : ${unnumbered[2]}` : unnumbered[1]);
    return { title, discipline: disciplineOf(unnumbered[1], report, pageRef), seance: null };
  }
  // Tome 1 of the Seereer guide writes "Poésie - Récitation L1" with a hyphen.
  const bareTitle = normalizeText(line).replace(/^(Poésie) - /, "$1 – ");
  if (bareTitle && DISCIPLINES.some((name) => matchingKey(name) === matchingKey(bareTitle))) {
    return { title: bareTitle, discipline: disciplineOf(bareTitle, report, pageRef), seance: null };
  }
  const unbadged = readUnbadgedLectureHeading(line, report, pageRef);
  if (unbadged) return unbadged;
  const parts = line.trim().split(/\s{3,}/);
  const isLabelledDiscipline =
    parts.length === 2 && parts[1].length <= 30 && startsWithDiscipline(parts[0]) && !ACTIVITY_LINE.test(line);
  if (!isLabelledDiscipline) return null;
  const discipline = disciplineOf(parts[0], report, pageRef);
  // "Lecture L1 : Développement de la fluidité   30 min" is a title and a duration.
  const duration = parts[1].match(/^(\d+)\s*min$/);
  if (duration) return { title: normalizeText(parts[0]), discipline, seance: null, minutes: Number(duration[1]) };
  return { title: normalizeText(`${parts[0]} – ${parts[1]}`), discipline, seance: null };
}

const BARE_SEANCE = /^\s*S[ée]ance\s*(\d+)\s*$/;

function looksLikeSessionStart(line) {
  return [SESSION_HEADER, BARE_SEANCE, ACTIVITY_LINE].some((pattern) => pattern.test(line)) ||
    startsWithDiscipline(line.trim());
}

// A day's first session sometimes has no title line (its title is a graphic).
// If it opens on an "Activité : Compréhension à l'audition (L2)" line, that names
// it; otherwise every such day in the guide opens with Langage, L1 on odd days.
function guessUntitledSession(line, day) {
  const activity = line.match(ACTIVITY_LINE);
  if (activity && startsWithDiscipline(activity[2])) {
    const title = normalizeText(activity[2]);
    return { title, discipline: DISCIPLINES.find((name) => matchingKey(title.replace(/[()]/g, "")).startsWith(matchingKey(name))) };
  }
  const discipline = day % 2 === 1 ? "Langage L1" : "Langage L2";
  return { title: discipline, discipline };
}

// The guide opens a session with "Activité N : title   30 min". We keep the list
// (number, title, minutes) and the lines of each block, so a routine can quote
// the first full telling of an activity.
function splitIntoActivities(lines) {
  const activities = [];
  for (const [index, line] of lines.entries()) {
    const found = line.text.match(ACTIVITY_LINE);
    if (found) {
      const activity = {
        number: found[1] ? Number(found[1]) : null,
        title: normalizeText(activityTitleOf(line.text, found[2])),
        minutes: found[3] ? Number(found[3]) : null,
        lines: [],
      };
      if (activity.minutes === null) readDisplacedMinutes(activity, lines.slice(index + 1));
      activities.push(activity);
    } else if (activities.length) {
      activities.at(-1).lines.push(line);
    }
  }
  return activities;
}

// When an activity's title is long, the layout prints its duration a line or two lower:
// alone ("Activité 3 : Manipuler des syllabes (ajouter, supprimer, ou remplacer une" /
// "10 min" / "syllabe dans un mot donné)."), or at the end of the sentence below ("E suit
// la démarche pour la leçon de Récitation L2 avec le continu suivant :   30 min"). The
// duration is the first one before the next activity; a title cut inside a parenthesis
// takes back the words that close it.
const MINUTES_ALONE = /^\s*(\d+)\s*min\s*$/;
const MINUTES_AT_LINE_END = /\s{3,}(\d+)\s*min\s*$/;

function readDisplacedMinutes(activity, linesBelow) {
  const nextLines = linesBelow.filter((line) => line.text.trim()).slice(0, 2);
  for (const [position, line] of nextLines.entries()) {
    // A step's or the next activity's own duration is not this activity's.
    if (ACTIVITY_LINE.test(line.text) || NUMBERED_STEP.test(line.text)) return;
    const found = line.text.match(MINUTES_ALONE) ?? line.text.match(MINUTES_AT_LINE_END);
    if (!found) continue;
    activity.minutes = Number(found[1]);
    const titleLeftOpen = activity.title.split("(").length > activity.title.split(")").length;
    const rest = nextLines[position + 1]?.text.trim();
    if (titleLeftOpen && MINUTES_ALONE.test(line.text) && rest?.includes(")")) {
      activity.title = normalizeText(`${activity.title} ${rest.replace(/\.$/, "")}`);
    }
    return;
  }
}

// ─── Quoted standards ─────────────────────────────────────────────────────────

const STANDARD_FIELD = /^\s*(Palier\s*(\d+)|Objectif d.apprentissage|Objectif sp[ée]cifique)\s*:\s*(.*)$/i;
// A field runs on until a blank line or the next label (French or a national language:
// Balant "Gifuuŋin…", Saafi-Saafi "Yuriɗkohaaɗi…", Sooninke "Xaranŋunde muurifo" and
// Mandinka "Nikindiri bayindikuo" head the session's objective in L1; Sooninke also
// spells it "Xaranŋundi", and heads the contents "Teŋera").
const FIELD_STOP =
  /^\s*(Rogere|Faandaare|Kaɓirɗe|Moyens|Duttorɗe|Documentation|Contenus|Palier|Objectif|Activité|Hito|Ngonka|Kaaldigal|Mbildi|Kelmeendi|Sumb|Nisaru|Jumtukaay|Sukkandikukaay|Digand|Njofnax|Cangnir|A kayit|Tamloor|Pofe|Ndamlooxand|Gifuuŋin|Yuriɗkohaa|Xaranŋund[ei]|Teŋera|Nikindiri)/iu;

// The guide was adapted from a Wolof edition, so a Palier names "pulaar",
// "wolof", "seereer" or "langue nationale (L1)" for the same CBEB statement. The CBEB wording
// is the generic one; the guide's own wordings are kept on the node.
// The Seereer guide writes "en Seereer (L1)" too; Wolof's "en wolof (L1)" is left as it was quoted.
// That pattern stays as it is for the first three editions: a Palier's id derives from its
// wording, and those graphs are live. The editions added later name their own language,
// with or without a space before "(L1)" ("en Sooninke(L1)"), or wrongly another one (the
// Balant guide's "en wolof (L1)"), or print "(L2)" with no space or "en en": every such
// wording is the one CBEB statement.
const LANGUAGE_PAIR = rules.FIRST_EDITIONS.has(editionName)
  ? /en (?:pulaar|wolof|(?:seereer|langue nationale)(?: \(L1\))?) et en français(?: \(L2\))?/i
  : /en (?:en )?(?:pulaar|wolof|seereer|soonink[eé]|sonink[eé]|mandinka|balant|saafi-saafi|langue nationale) ?(?:\(L1\))? et en français(?: ?\(L2\))?/i;

// The Wolof guide also hyphenates a Palier at line ends ("intona- tif") on some pages.
function canonicalPalierWording(text) {
  return text
    .replace(LANGUAGE_PAIR, "en langue nationale (L1) et en français (L2)")
    .replace(/(\p{Ll})- (?=\p{Ll})/gu, "$1")
    .replace(/\.$/, "");
}

// A Langage or Production d'écrits session that opens a new objective quotes its
// curriculum reference: Palier, objectif d'apprentissage, objectif spécifique.
function readCurriculumReference(lines) {
  const fields = {};
  let open = null;
  for (const { text } of lines) {
    const found = text.match(STANDARD_FIELD);
    if (found) {
      const name = found[2] ? "palier" : /apprentissage/i.test(found[1]) ? "learningObjective" : "specificObjective";
      open = { name, palierNumber: found[2] ? Number(found[2]) : null, parts: [found[3]] };
      fields[name] = open;
    } else if (open && text.trim() && !FIELD_STOP.test(text)) {
      open.parts.push(text);
    } else {
      open = null;
    }
  }
  if (!fields.palier) return null;
  // The Seereer guide once prints the label twice: "Objectif spécifique : Objectif Spécifique : Au terme…".
  const textOf = (field) =>
    field ? normalizeText(field.parts.join(" ")).replace(/^(?:Objectif sp[ée]cifique\s*:\s*)+/i, "") : null;
  return {
    palierNumber: fields.palier.palierNumber,
    palier: textOf(fields.palier),
    learningObjective: textOf(fields.learningObjective),
    specificObjective: textOf(fields.specificObjective),
  };
}

// ─── Routines ─────────────────────────────────────────────────────────────────
//
// The guide tells each recurring activity in full the first time (every step,
// what the teacher says, what the pupils do) and afterwards writes only "E suit
// la démarche pour … avec le contenu suivant : …". The full telling is kept once,
// as an InstructionalRoutine split into its steps (as CE1's routines are); each
// later session keeps its own content and points to it with `usesRoutine`, so a
// full lesson plan is the routine's steps filled with that session's content.

// A session that only refers back. "En suivant la démarche Je fais…" is one too.
// The CP guide also writes "E utilise la démarche de révision hebdomadaire…".
const REFERS_BACK = /(?:E suit|En suivant|E utilise) (?:la|les) démarches? /;

// "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition et Consolidation, …"
// "E suit la démarche pour la leçon de Langage L2 : Révision avec le contenu suivant"
const LANGAGE_REFERENCE =
  /(?:E suit|En suivant) (?:la|les) démarches? (?:pour|de) (?:la|les) leçons? de (Langage L[12])\s*(?:,\s*Activités?\s*:|:)\s*(.+?)(?:,|\.|\s+en se r|\s+avec|$)/gi;
const ANY_REFERENCE = /(?:E suit|En suivant) (?:la|les) démarches? (.{0,120})/g;

// What the experts should know about a routine's telling, printed in the report:
// the grade's notes for this edition, then those for every edition.
const ROUTINE_NOTES = { ...rules.EDITION_ROUTINE_NOTES[editionName], ...rules.COMMON_ROUTINE_NOTES };

// Which routines a session refers back to, and the phrases no routine explains.
function routineReferencesIn(sessionText) {
  const text = normalizeText(sessionText);
  const references = [];
  for (const found of text.matchAll(LANGAGE_REFERENCE)) {
    const discipline = found[1];
    const sibling = discipline.endsWith("L1") ? discipline.replace("L1", "L2") : discipline.replace("L2", "L1");
    for (const part of found[2].split(/\s+et\s+/)) {
      const activity = normalizeText(part);
      references.push({
        lessonDiscipline: discipline,
        name: `${discipline} – ${activity}`,
        toldIn: { discipline: `^${discipline}`, activity: `^${activity}$`, sibling: `^${sibling}` },
        // A period re-telling names several parts at once: "Acquisition et Consolidation".
        linkBy: { discipline: `^${discipline}`, activity: `\\b${escapeRegExp(activity)}\\b` },
      });
    }
  }
  const unexplained = [];
  if (!references.length) {
    for (const found of text.matchAll(ANY_REFERENCE)) {
      const entry = ROUTINE_TABLE.find((routine) => routine.refers?.test(found[1]));
      if (entry) references.push(entry);
      else unexplained.push(found[1].slice(0, 70));
    }
  }
  return { references, unexplained };
}

// The guide marks a routine's steps in one of three ways:
//  - a numbered line, "Étape 2 : Lire l'image" (or "Phase 2 :");
//  - a phase label, "Mise en situation :", "Expérience d'apprentissage :", "Objectivation :";
//  - a ruled table whose first column names the step, beside the teacher's and
//    the pupils' roles ("Étapes | Rôle de l'E | Rôle des élèves").
// A table's step names wrap over several lines that the text layout interleaves
// with the other columns, so its rows are read from the PDF's ruling lines instead
// (scripts/read-guide-tables.py, pdfplumber).
const NUMBERED_STEP = /^\s*(?:Étape|Etape|Phase)\s*\d+\s*:\s*(.*)$/i;
const PHASE_LABEL = /^\s*(Mise en situation|Expérience d['’]apprentissage|Objectivation)\s*:\s*(.*)$/i;
// The Sooninke guide heads one table "Musen sikken / Activités de l'E".
// Balant prints its own header line above the French one ("Bjete   Wii yaan Múse ma …"),
// which would otherwise end the routine's introduction.
const TABLE_HEADER = /Rôle de l['’]E|Golle jannginoowo|Yëngute [Mm]use|Strat[ée]gies de l['’]E|Activités de l['’]E|Wii yaan Múse ma/;
const TABLE_READER = new URL("./read-guide-tables.py", import.meta.url).pathname;

// A tome's drawn tables on some pages: from the PDF's ruling lines, or, when the guide is read
// from pydelity, from the tables pydelity read (see pydelityTablesOn).
function readTables(tome, pages) {
  if (pydelityPath) return pydelityTablesOn(pages);
  const json = execFileSync("python3", [TABLE_READER, pdfPaths[tome - 1], ...pages.map(String)], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(json);
}

// A table cell's text as paragraphs: a line that opens with a dash or a bullet,
// or follows a colon, starts a new paragraph; any other line continues the one
// above (rejoining words the layout hyphenated).
function cellToText(cell) {
  const paragraphs = [];
  for (const line of cell.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const startsItem = /^[-–•]/.test(line) || !paragraphs.length || paragraphs.at(-1).endsWith(":");
    if (startsItem) paragraphs.push(line);
    else if (/\p{L}-$/u.test(paragraphs.at(-1)) && /^\p{Ll}/u.test(line)) paragraphs.push(paragraphs.pop().slice(0, -1) + line);
    else paragraphs.push(`${paragraphs.pop()} ${line}`);
  }
  return paragraphs.join("\n");
}

function stepTitleOf(cell) {
  return normalizeText(cell.replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1").replace(/\n/g, " "));
}

// The next activity or session, where a step table ends: "Activité 2 : …",
// "Lecture L1 : …", "Poésie – Récitation L2". ("Activités pour la maison" is not one.)
const NEXT_TITLE = /^(?:Activité(?:\s*\d+)?\s*:|(?:Lecture|Langage|Production d['’]écrits|Écriture) L[12]\b|Poésie\s*[–-])|S[ée]ance\s*\d+$/u;

// A step row as [step, teacher, pupils]. Some tables carry empty spacer columns
// ("Étapes |  | Rôle de l'E | Activités des LVs |  "); those are squeezed out,
// keeping the first cell even when it is empty (a row continuing the step above).
function stepRowOf(row) {
  if (row.length === 3) return row;
  if (row.length < 3) return null;
  const [label, ...rest] = row;
  const filled = rest.filter(Boolean);
  return filled.length === 2 ? [label, ...filled] : null;
}

// The French half of a bilingual step name: "Paamgol / Compréhension" → "compréhension".
function frenchNameOf(title) {
  return matchingKey(title.split("/").at(-1));
}

// The rows of the step table that starts on the telling's first page, in page
// order, until the next activity's title or a second header. pdfplumber also
// reports stray two-column "tables" spanning a page; their rows are skipped.
// A row with an empty first cell continues the step above, and so does a row
// opening a page under the same step name (the guide repeats it after a break).
// The table runs on across a page break, never into a second table on the same
// page: that one is the homework box ("Activités pour la maison") under it. Some
// pages of the Wolof guide repeat the header itself on a continuation page: a
// header on one of `continuedPages`, before any row of that page, is skipped.
// The telling's first page can also open on the end of the activity before it, under
// a header of its own (Wolof T1 p.14: Langage L2, then the comptine). pdfplumber
// reports each activity heading as a one-cell "table", so when the telling's
// `heading` is among them, only a header below it can start the table.
function tableSteps(tome, pages, continuedPages = new Set(), heading = null) {
  const tablesByPage = readTables(tome, pages);
  const steps = [];
  let started = false;
  let startedOnPage = null;
  const isHeadingRow = (cells) =>
    heading !== null && cells.filter(Boolean).length === 1 && matchingKey(cells.find(Boolean)).includes(matchingKey(heading));
  let headingPassed = !(tablesByPage[pages[0]] ?? []).some((table) => table.some(isHeadingRow));
  for (const page of pages) {
    let rowsReadOnPage = 0;
    for (const table of tablesByPage[page] ?? []) {
      if (started && page === startedOnPage) return steps;
      // A table nested under its activity heading can open on empty columns
      // ("|  |  | Étapes | Rôle de l'E | …", Seereer T1 p.14): its header says how
      // many, and the rest of that table is read without them.
      let emptyColumnsInFront = 0;
      for (const cells of table) {
        let row = stepRowOf(cells.slice(emptyColumnsInFront));
        if (!started && row === null && cells.findIndex(Boolean) > 0) {
          const shifted = stepRowOf(cells.slice(cells.findIndex(Boolean)));
          if (shifted && TABLE_HEADER.test(shifted[1])) {
            emptyColumnsInFront = cells.findIndex(Boolean);
            row = shifted;
          }
        }
        const isHeader = row !== null && TABLE_HEADER.test(row[1]);
        if (!started) {
          if (isHeadingRow(cells)) headingPassed = true;
          started = isHeader && headingPassed;
          if (started) startedOnPage = page;
          continue;
        }
        const continuesTable = isHeader && rowsReadOnPage === 0 && continuedPages.has(page);
        if (continuesTable) continue;
        if (isHeader || cells.some((cell) => NEXT_TITLE.test(cell))) return steps;
        if (!row) continue;
        rowsReadOnPage += 1;
        const [label, teacher, pupils] = row;
        // "Rappel des énoncés… (suite)" carries the step above over a page break.
        const title = stepTitleOf(label).replace(/\s*\(suite\)$/i, "");
        const previous = steps.at(-1);
        const repeatsPrevious = previous && previous.page !== page && frenchNameOf(previous.title) === frenchNameOf(title);
        if (repeatsPrevious && title.length > previous.title.length) previous.title = title;
        else if ((label && !repeatsPrevious) || !steps.length) steps.push({ title, page, parts: [[], []] });
        const step = steps.at(-1);
        if (teacher) step.parts[0].push(cellToText(teacher));
        if (pupils) step.parts[1].push(cellToText(pupils));
      }
    }
  }
  return steps;
}

function tableStepText(step, columns) {
  return step.parts
    .map((part, index) => (part.length ? `${columns[index]} :\n${part.join("\n")}` : ""))
    .filter(Boolean)
    .join("\n\n");
}

// The later pages of a telling whose first line is the step table's header again.
function pagesReopeningTheTable(lines, firstPage) {
  const firstLineOf = new Map();
  for (const line of lines) {
    if (line.page !== firstPage && line.text.trim() && !firstLineOf.has(line.page)) firstLineOf.set(line.page, line.text);
  }
  return new Set([...firstLineOf].filter(([, text]) => TABLE_HEADER.test(text)).map(([page]) => page));
}

// The header fields that say how a lesson is run, rather than what this one lesson
// teaches: the teaching methods and the materials (French, Pulaar, Wolof, Seereer labels).
const METHOD_FIELD = /^\s*(Moyens pédagogiques|Mat[ée]riels?|Kuutorɗe jannginirɗe|Kaɓirɗe|Jumtukaay yi|Tamloor cangnir|Calir ke)\s*:/i;
const ANY_FIELD = /^\s*[^\s:][^:]{0,45}:\s*\S/;

// A routine told by a whole session (Récitation) opens on that lesson's header: its
// Palier and objectives, its poem ("Contenu"), its book page, its activity banner. A
// generator would carry one poem's objective into every other poem's lesson, so the
// intro keeps only the method fields. Intros that quote no Palier are left as they are.
function methodPartOf(introLines) {
  if (!readCurriculumReference(introLines)) return introLines;
  const kept = [];
  let inMethodField = false;
  for (const line of introLines) {
    if (!line.text.trim()) inMethodField = false;
    else if (ANY_FIELD.test(line.text)) inMethodField = METHOD_FIELD.test(line.text);
    if (inMethodField) kept.push(line);
  }
  return kept;
}

function splitIntoSteps(lines, tome, heading = null) {
  const headerAt = lines.findIndex((line) => TABLE_HEADER.test(line.text));
  if (headerAt >= 0) {
    const tableLines = lines.slice(headerAt);
    const pages = pagesOf(tableLines);
    const steps = tableSteps(tome, pages, pagesReopeningTheTable(tableLines, pages[0]), heading);
    const columns = ["Rôle de l'E", "Rôle des élèves"];
    return {
      intro: linesToContent(methodPartOf(lines.slice(0, headerAt))),
      steps: steps.map((step) => ({ title: step.title, text: tableStepText(step, columns), pages: [step.page] })),
    };
  }
  const introLines = [];
  const steps = [];
  for (const line of lines) {
    const numbered = line.text.match(NUMBERED_STEP);
    const phase = line.text.match(PHASE_LABEL);
    if (numbered) steps.push({ title: normalizeText(numbered[1].split(/\s{2,}/)[0]), lines: [] });
    else if (phase) steps.push({ title: normalizeText(phase[1]), lines: phase[2].trim() ? [{ ...line, text: phase[2] }] : [] });
    else if (steps.length) steps.at(-1).lines.push(line);
    else introLines.push(line);
  }
  return {
    intro: linesToContent(methodPartOf(introLines)),
    steps: steps.map((step) => ({ title: step.title, text: linesToContent(step.lines), pages: pagesOf(step.lines) })),
  };
}

// The parts of a session that write a routine's activity out (rather than refer
// back to it): the blocks whose session title and activity title match `toldIn`,
// from `fromWeek` on. An empty `activity` means the whole session. A block with
// nothing under its title ("Activité : Tracer des courbes") counts when linking
// (its title is its content) but can never be a telling.
function writtenOutBlocks(session, toldIn, discipline = toldIn.discipline, { allowEmpty = false } = {}) {
  if (toldIn.fromWeek && session.week < toldIn.fromWeek) return [];
  if (toldIn.toWeek && session.week > toldIn.toWeek) return [];
  if (toldIn.days && !toldIn.days.includes(session.day)) return [];
  if (discipline && !new RegExp(discipline, "i").test(session.title)) return [];
  const activity = new RegExp(toldIn.activity, "i");
  // A session with no activity headings is one activity, named by its own title
  // ("Lecture L1 : Développement de la fluidité" is named by what follows the colon) —
  // unless it opens on a later step ("Étape 4 :"), the rest of an activity begun before
  // a misprinted heading. A title with no colon can be named on the line under it
  // instead ("Production d'écrits L1" / "MIIRAKUU SAFEE : jamaa safeeroo", Mandinka).
  const firstLine = normalizeText(session.lines.find((line) => line.text.trim())?.text ?? "");
  const nameUnderTitle = firstLine.match(/^[^:]{2,40}:\s*(.{2,60})$/)?.[1];
  const nameAfterColon = session.title.replace(/^[^:]*:\s*/, "");
  const titleNamesIt = session.title.includes(":") && nameAfterColon !== "";
  // A title with no colon still names the session itself when the line under it is a
  // form's label ("Langage L2 Révision" over "ÉTAPE : LANGAGE Date :", Mandinka CP).
  const sessionNames = titleNamesIt ? [nameAfterColon] : [nameUnderTitle ?? nameAfterColon, session.title];
  const openingStep = (session.lines.find((line) => line.text.trim())?.text ?? "").match(/^\s*(?:Étape|Etape)\s*(\d+)\s*:/i);
  const isContinuation = openingStep !== null && Number(openingStep[1]) > 1;
  const wholeSession =
    !toldIn.activity ||
    (!session.activities.length && !isContinuation && sessionNames.some((name) => activity.test(name)));
  const blocks = wholeSession
    ? [{ title: session.title, lines: session.lines }]
    : session.activities.filter((block) => activity.test(block.title));
  return blocks
    .map(({ title, lines }) => ({ title, lines, text: linesToContent(lines) }))
    .filter(({ text }) => (allowEmpty || text) && !REFERS_BACK.test(normalizeText(text)));
}

// The first place the guide tells a routine in full: the earliest session that
// writes its activity out.
function findTelling(sessions, toldIn, discipline = toldIn.discipline) {
  for (const session of sessions) {
    if (toldIn.week && session.week !== toldIn.week) continue;
    if (toldIn.days && !toldIn.days.includes(session.day)) continue;
    const [block] = writtenOutBlocks(session, toldIn, discipline);
    if (block) return { session, title: block.title, lines: block.lines, length: block.text.length };
  }
  return null;
}

function addRoutine(graph, reference, sessions, report) {
  let telling = findTelling(sessions, reference.toldIn);
  let toldFor = null;
  if (!telling && reference.toldIn.sibling) {
    // Langage L1 never tells Consolidation in full; Langage L2 does, with the same steps.
    telling = findTelling(sessions, reference.toldIn, reference.toldIn.sibling);
    toldFor = telling?.session.discipline ?? null;
  }
  const key = matchingKey(reference.name);
  if (!telling) {
    report.routinesWithoutSource.push(reference.name);
    const id = graph.node(`routine|${key}`, "InstructionalRoutine", {
      ...SOURCE_PROPS,
      description: reference.name,
      metadata: { provenance: "named-by-guide" },
    });
    return { id, telling: null, reference };
  }
  const split = splitIntoSteps(telling.lines, telling.session.tome, telling.title);
  // A telling with no marked steps is one step, so every routine is read the same way.
  const { intro, steps } = split.steps.length
    ? split
    : { intro: "", steps: [{ title: reference.name, text: split.intro, pages: pagesOf(telling.lines) }] };
  const source = { tome: telling.session.tome, pages: pagesOf(telling.lines), week: telling.session.week };
  const routineId = graph.node(`routine|${key}`, "InstructionalRoutine", {
    ...SOURCE_PROPS,
    description: [reference.name, intro].filter(Boolean).join("\n\n"),
    metadata: { provenance: "quoted-from-guide", ...source, ...(toldFor ? { toldFor } : {}), steps: steps.length },
  });
  steps.forEach((step, index) => {
    const stepId = graph.node(`routine-step|${key}|${index + 1}`, "InstructionalRoutine", {
      ...SOURCE_PROPS,
      description: [step.title || `Étape ${index + 1}`, step.text].filter(Boolean).join("\n\n"),
      position: index + 1,
      metadata: { provenance: "quoted-from-guide", tome: source.tome, pages: step.pages },
    });
    graph.edge("hasPart", routineId, stepId);
  });
  // A borrowed telling (Langage L1 – Consolidation, told by a Langage L2 session) is not
  // used by the session that tells it: that one already uses its own L2 routine.
  if (!toldFor) graph.edge("usesRoutine", telling.session.id, routineId);
  report.routines.push({ name: reference.name, steps: steps.length, ...source, toldFor, writtenOut: { inFull: 0, contentOnly: 0 } });
  return { id: routineId, telling, reference };
}

// The guide also writes a routine's activity out again without referring back:
// at the start of each period (weeks 9, 15 and 20, with that period's letters),
// and every week for an activity whose content is the week's own text. Those
// sessions are linked too, matched by their activity title. Whatever the link, a
// generator reads it one way: the session's own words win, and the routine fills
// in what they leave out. `writtenInFull` only estimates how much that is — set
// when the session's text is at least half as long as the first telling.
function linkWrittenOutSessions(graph, sessions, routines, report) {
  for (const { id, telling, reference } of routines.values()) {
    if (!telling) continue;
    const tally = report.routines.find((r) => r.name === reference.name).writtenOut;
    for (const session of sessions) {
      if (session.id === telling.session.id || graph.hasEdge("usesRoutine", session.id, id)) continue;
      const blocks = writtenOutBlocks(session, reference.linkBy ?? reference.toldIn, undefined, { allowEmpty: true });
      if (blocks.length) {
        const longest = Math.max(...blocks.map((block) => block.text.length));
        const writtenInFull = longest >= telling.length / 2;
        graph.edge("usesRoutine", session.id, id, { matchedBy: "activity title", writtenInFull });
        tally[writtenInFull ? "inFull" : "contentOnly"] += 1;
      } else if (listsAsStep(session, reference)) {
        graph.edge("usesRoutine", session.id, id, { matchedBy: "step title", writtenInFull: false });
        tally.contentOnly += 1;
      }
    }
  }
}

// Does the session run this routine as one of its steps ("Étape 1 : Chanson de
// l'alphabet" inside an alphabet remediation)?
// Does the session run this routine as one of its steps ("Étape 1 : Chanson de
// l'alphabet" inside an alphabet remediation)? With `says`, the step must also say it
// in its own lines. A remediation is found by its session title or by any of its
// activity headings (week 3 Jour 2 opens on "Activité 1 : Chanson de l'alphabet").
function listsAsStep(session, reference) {
  const { stepOf } = reference;
  if (!stepOf || session.week > stepOf.toWeek) return false;
  const remediation = new RegExp(stepOf.activity, "i");
  const isRemediation =
    remediation.test(session.title.replace(/^[^:]*:\s*/, "")) || session.activities.some((block) => remediation.test(block.title));
  if (!isRemediation) return false;
  const stepLine = new RegExp(`^\\s*(?:Étape|Etape|Phase)\\s*\\d+\\s*:\\s*${escapeRegExp(stepOf.step)}`, "i");
  const lines = session.lines.map((line) => normalizeText(line.text));
  const at = lines.findIndex((line) => stepLine.test(line));
  if (at === -1) return false;
  if (!stepOf.says) return true;
  const nextStep = lines.findIndex((line, index) => index > at && NUMBERED_STEP.test(line));
  const says = new RegExp(stepOf.says, "i");
  return lines.slice(at + 1, nextStep === -1 ? undefined : nextStep).some((line) => says.test(line));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The routine an activity heading names in place of the one its "E suit la démarche"
// phrase names (see `takesOverFrom`), when every such phrase in the session sits under
// that heading. Otherwise the phrase's own routine.
function routineByHeading(session, reference) {
  const heading = ROUTINE_TABLE.find((entry) => entry.takesOverFrom === reference.name);
  if (!heading) return reference;
  const headingPattern = new RegExp(heading.toldIn.activity, "i");
  const headedLines = new Set(
    session.activities.filter((block) => headingPattern.test(block.title)).flatMap((block) => block.lines),
  );
  const refersIn = (lines) => routineReferencesIn(linesToContent(lines)).references.includes(reference);
  const underHeading = refersIn([...headedLines]);
  const elsewhere = refersIn(session.lines.filter((line) => !headedLines.has(line)));
  return underHeading && !elsewhere ? heading : reference;
}

// ─── Routines told again each period (CP) ─────────────────────────────────────
//
// The CP guide tells every method in full again at the start of each period
// (rules.RETELLING_WEEKS), and its sessions say which telling they follow: "E suit la
// démarche de la semaine 10, jour 2 pour l'apprentissage de lettres". Each telling is
// a routine of its own, named after its week when a method has more than one.

const RETELLING_WEEKS = rules.RETELLING_WEEKS ?? null;

// One referring sentence: from "E suit la démarche" to its full stop, or to the colon
// of "avec le contenu suivant :" (a poem or a word list follows, often with no full
// stop for a while), or else its first 200 characters.
// A sentence also ends where the next one or the next activity starts, when no full stop
// separates them ("E suit la démarche pour dicter les mots suivants Je fais : … Activité 7").
const REFERRING_SENTENCE =
  /(?:E suit|En suivant|E utilise) (?:la|les) démarches?\s*(.{0,200}?(?:(?=\.(?:\s|$))|$|(?<=(?:suivants?|ci-dessous|ci-dessus)\s?:)|(?=\s(?:E suit|En suivant|E utilise|Activit[ée]\s*\d)))|.{200})/g;
// The week the sentence points to: "de la semaine 10, jour 2", "semaine1", "du jour 5 de la semaine 1".
const POINTED_WEEK = /\bsem[ai]+ne\s*(\d{1,2})\b/i;
const LANGAGE_LESSON = /\blangage\s*(L[12])\b/i;
const LANGAGE_ACTIVITY = /\b(acquisition|consolidation|exploitation|révision)\b/i;

// What a CP session refers back to: a Langage lesson's activity or a method of the
// grade's ROUTINE_TABLE, each with the week the sentence points to, if any.
function pointedReferencesIn(session, report) {
  const text = normalizeText(session.content);
  const references = [];
  const unexplained = [];
  for (const [, sentence] of text.matchAll(REFERRING_SENTENCE)) {
    const pointedWeek = Number(sentence.match(POINTED_WEEK)?.[1]) || null;
    const reference = langageReferenceIn(sentence, session, report) ?? methodReferenceIn(sentence, session, report);
    if (reference) references.push({ ...reference, pointedWeek, sentence });
    else unexplained.push(sentence.slice(0, 70));
  }
  return { references, unexplained };
}

// "E suit la démarche pour la leçon de Langage L2, Activité : Acquisition…"; when the
// sentence names no activity, the session's own activity heading does. A Langage session
// follows its own language's lesson even when its sentence names the other one (several
// Langage L2 sessions say "leçon de Langage L1"), and its review sentence may name no
// lesson at all ("la leçon de révision de la semaine 15, jour 5").
function langageReferenceIn(sentence, session, report) {
  const ownLanguage = session.discipline.match(/^Langage\s*(L[12])\b/i)?.[1].toUpperCase() ?? null;
  const named = sentence.match(LANGAGE_LESSON)?.[1].toUpperCase() ?? null;
  const language = ownLanguage ?? named;
  const activity =
    sentence.match(LANGAGE_ACTIVITY) ?? session.activities.map((block) => block.title.match(LANGAGE_ACTIVITY)).find(Boolean);
  if (!language || !activity) return null;
  if (named && ownLanguage && named !== ownLanguage) noteOtherLanguage(report, session, sentence, `Langage ${ownLanguage}`);
  return langageReference(language, activity[1]);
}

function noteOtherLanguage(report, session, sentence, readAs) {
  report.otherLanguage.push(
    `Tome ${session.tome} p.${pagesOf(session.lines)[0]} (Semaine ${session.week}, ${session.title}): "${sentence.slice(0, 80)}…" — read as ${readAs}.`,
  );
}

// "Langage L2 – Consolidation": a Langage lesson's activity, told in that lesson or,
// failing that, in its sibling (Langage L1 never tells Consolidation in full).
function langageReference(language, activity) {
  const discipline = `Langage ${language}`;
  const activityName = activity[0].toUpperCase() + activity.slice(1).toLowerCase();
  const sibling = language === "L1" ? "Langage L2" : "Langage L1";
  return {
    name: `${discipline} – ${activityName}`,
    toldIn: { discipline: `^${discipline}`, activity: `\\b${activityName}\\b`, sibling: `^${sibling}` },
  };
}

function methodReferenceIn(sentence, session, report) {
  const method = ROUTINE_TABLE.find((routine) => routine.refers?.test(sentence)) ?? methodOfOwnHeading(sentence, session);
  const entry = method?.narrowedBy ? (narrowerMethodOf(session, method) ?? method) : method;
  if (!entry || !entry.byLanguage) return entry ?? null;
  // The session's own language wins over the sentence's: an L2 listening session that
  // says "la compréhension à l'audition L1" follows the L2 method.
  const ownLanguage = session.discipline.match(/\b(L[12])\b(?!\s*\/)/)?.[1] ?? null;
  const namedLanguage = sentence.match(/\b(L[12])\b/i)?.[1].toUpperCase() ?? null;
  if (namedLanguage && ownLanguage && namedLanguage !== ownLanguage) noteOtherLanguage(report, session, sentence, `${entry.name} (${ownLanguage})`);
  return languageVariant(entry, ownLanguage ?? namedLanguage ?? "L1");
}

// "E suit la démarche pour la leçon de la semaine 15 jour 2": a sentence that points to a
// week but names no method follows the one the session's own activity heading names.
function methodOfOwnHeading(sentence, session) {
  if (!POINTED_WEEK.test(sentence)) return null;
  const headings = session.activities.map((block) => block.title);
  return ROUTINE_TABLE.find((routine) => headings.some((heading) => routine.refers?.test(heading))) ?? null;
}

// The more precise method a session's own activity heading names, when its sentence
// names only the broad one ("pour la production d'écrits" over an "Écriture interactive").
function narrowerMethodOf(session, entry) {
  const headings = [...session.activities.map((block) => block.title), normalizeText(session.lines.find((line) => line.text.trim())?.text ?? "")];
  return ROUTINE_TABLE.find(
    (candidate) =>
      entry.narrowedBy.includes(candidate.name) &&
      headings.some((heading) => new RegExp(candidate.toldIn.activity, "i").test(heading)),
  );
}

// A method told once per language ("Compréhension à l'audition" in L1, then in L2): `{L}`
// in its patterns is that language.
function languageVariant(entry, language) {
  const forLanguage = (pattern) => pattern?.replaceAll("{L}", language);
  return {
    ...entry,
    name: `${entry.name} (${language})`,
    toldIn: { ...entry.toldIn, discipline: forLanguage(entry.toldIn.discipline), activity: forLanguage(entry.toldIn.activity) },
  };
}

// Every method a CP session can follow, so that each period's telling becomes a routine
// even when no sentence of that period refers back to it: the sessions that write it
// out again are then linked to it by their title.
const LANGAGE_ACTIVITIES = ["Acquisition", "Consolidation", "Exploitation", "Révision"];
function everyMethod() {
  const methods = ROUTINE_TABLE.flatMap((entry) => (entry.byLanguage ? ["L1", "L2"].map((language) => languageVariant(entry, language)) : [entry]));
  const langage = ["L1", "L2"].flatMap((language) => LANGAGE_ACTIVITIES.map((activity) => langageReference(language, activity)));
  return [...langage, ...methods];
}

// The first telling of a reference in one week, its own or (Langage L1 consolidation) its sibling's.
function tellingInWeek(sessions, reference, week) {
  const toldIn = { ...reference.toldIn, week };
  return findTelling(sessions, toldIn) ?? (toldIn.sibling ? findTelling(sessions, toldIn, toldIn.sibling) : null);
}

// Which period's telling a session follows: the week its sentence names, else the latest
// period at or before the session that tells the method, else the first that does.
function periodOfTelling(sessions, reference, session, report) {
  const periods = tellingWeeksOf(sessions, reference);
  if (reference.pointedWeek) {
    if (tellingInWeek(sessions, reference, reference.pointedWeek)) return reference.pointedWeek;
    report.pointersWithoutTelling.push(
      `Tome ${session.tome} p.${pagesOf(session.lines)[0]} (Semaine ${session.week}): "${reference.sentence.slice(0, 90)}…" ` +
        `— week ${reference.pointedWeek} tells no ${reference.name}; ${periods.length ? "the period's telling is used" : "not linked"}.`,
    );
  }
  return periods.filter((week) => week <= session.week).at(-1) ?? periods[0] ?? null;
}

const tellingWeeksCache = new Map();
function tellingWeeksOf(sessions, reference) {
  if (!tellingWeeksCache.has(reference.name)) {
    tellingWeeksCache.set(reference.name, RETELLING_WEEKS.filter((week) => tellingInWeek(sessions, reference, week)));
  }
  return tellingWeeksCache.get(reference.name);
}

// The reference narrowed to one period: its telling is in `week`, and the sessions that
// write the method out again are linked to it up to the next period that tells it.
function periodReference(sessions, reference, week) {
  const periods = tellingWeeksOf(sessions, reference);
  const nextPeriod = periods.find((period) => period > week);
  const range = { fromWeek: week, ...(nextPeriod ? { toWeek: nextPeriod - 1 } : {}) };
  const { week: _ignored, days: _alsoIgnored, ...linkBy } = reference.linkBy ?? reference.toldIn;
  return {
    ...reference,
    name: periods.length > 1 ? `${reference.name} (semaine ${week})` : reference.name,
    toldIn: { ...reference.toldIn, week },
    linkBy: { ...linkBy, ...range },
  };
}

// A CP session's references, each narrowed to the period whose telling it follows.
function periodReferencesIn(session, sessions, report) {
  const found = pointedReferencesIn(session, report);
  const references = found.references.map((reference) => {
    const week = periodOfTelling(sessions, reference, session, report);
    return week === null ? reference : periodReference(sessions, reference, week);
  });
  return { references, unexplained: found.unexplained };
}

function addRoutines(graph, sessions, report) {
  const routines = new Map(); // name → { id, telling }
  for (const session of sessions) {
    const found = RETELLING_WEEKS ? periodReferencesIn(session, sessions, report) : routineReferencesIn(session.content);
    const references = RETELLING_WEEKS ? found.references : found.references.map((reference) => routineByHeading(session, reference));
    const { unexplained } = found;
    for (const phrase of unexplained) report.unexplainedReferences.set(phrase, (report.unexplainedReferences.get(phrase) ?? 0) + 1);
    if (references.length || unexplained.length) report.sessionsReferringBack += 1;
    for (const reference of references) {
      if (!routines.has(reference.name)) routines.set(reference.name, addRoutine(graph, reference, sessions, report));
      graph.edge("usesRoutine", session.id, routines.get(reference.name).id);
    }
    const reachesFullTelling =
      references.length > 0 && !unexplained.length &&
      references.every((reference) => !report.routinesWithoutSource.includes(reference.name));
    if (reachesFullTelling) report.sessionsReachingFullTelling += 1;
  }
  // The routines no session refers back to (unless a heading already reached one); in CP,
  // every method, once for each period that tells it.
  const unreferenced = RETELLING_WEEKS ? everyMethod() : ROUTINE_TABLE.filter((routine) => !routine.refers);
  // A reading of part of the year (pydelity's tome 1) misses the references the rest of the year
  // makes: it also builds every routine it holds a telling of, so the sessions written out under
  // that routine's heading are still linked to it (Remédiation ciblée is told in week 9 and only
  // referred back to from tome 2).
  const toldHere = pydelityPath && !RETELLING_WEEKS
    ? ROUTINE_TABLE.filter((routine) => routine.refers && !routines.has(routine.name) && findTelling(sessions, routine.toldIn))
    : [];
  for (const entry of [...unreferenced, ...toldHere]) {
    const perPeriod = RETELLING_WEEKS ? tellingWeeksOf(sessions, entry).map((week) => periodReference(sessions, entry, week)) : [entry];
    for (const reference of perPeriod.filter((ref) => !routines.has(ref.name))) {
      routines.set(reference.name, addRoutine(graph, reference, sessions, report));
    }
  }
  linkWrittenOutSessions(graph, sessions, routines, report);
  // In CP every method gets a routine in every period that tells it, but some are
  // followed by no session (Langage L1 never runs its Consolidation the L2 way): drop
  // those, so the graph holds no routine nothing uses.
  if (RETELLING_WEEKS) {
    for (const [name, routine] of routines) {
      if (graph.isUsed("usesRoutine", routine.id)) continue;
      graph.removeTree(routine.id);
      routines.delete(name);
    }
  }
  report.sessionsWithoutRoutine = sessions.filter(
    (session) => session.discipline !== "Activités pour la maison" && ![...routines.values()].some((r) => graph.hasEdge("usesRoutine", session.id, r.id)),
  );
  return routines.size;
}

// ─── Reading the guide from pydelity instead of the PDF ───────────────────────
//
// pydelity reads each page from its image and keeps what it read as structure: a day holds
// sessions, a session its planning box, contents table and activities, an activity its
// paragraphs, steps, tables, lists and texts — every string citing the pages it came from.
// Each session is written back out as the lines the PDF reader would have produced, so every
// rule after this point (activities, standards, routines, alignment) runs unchanged. Two
// things are written differently, because pydelity reads them better than the text layout:
//   - a table comes out column by column ("Je fais :" then its text, "Nous faisons :" …)
//     instead of as interleaved lines;
//   - a routine's step table is read from pydelity's cells, not from the PDF's ruling lines
//     (pydelityTablesOn below).

// Every pydelity table, by the first page it cites, for the routine reader.
const pydelityTables = new Map();

function pydelityTablesOn(pages) {
  // A pydelity table is whole, never cut at a page break: only the table's own first page holds it.
  return { [pages[0]]: pydelityTables.get(pages[0]) ?? [] };
}

// Where each part of pydelity's reading sits in the guide, by JSON pointer, counting what is below
// it: the pages it cites (from 1, like pdftotext's) and its earliest place stamp. A stamp
// ("u-p0120-011") names the page and the position on it, so sorting by stamp is reading order.
function pydelitySources(domain) {
  const pages = new Map();
  const firstPlace = new Map();
  for (const entry of [...domain.strings, ...domain.objects]) {
    const cited = (entry.citations ?? []).flatMap((citation) => citation.pages.map((page) => page + 1));
    const places = (entry.citations ?? []).map((citation) => citation.place).filter(Boolean).sort();
    let pointer = entry.pointer ?? "";
    while (pointer) {
      if (!pages.has(pointer)) pages.set(pointer, new Set());
      for (const page of cited) pages.get(pointer).add(page);
      if (places.length && !(firstPlace.get(pointer) <= places[0])) firstPlace.set(pointer, places[0]);
      pointer = pointer.slice(0, pointer.lastIndexOf("/"));
    }
  }
  return { pages, firstPlace };
}

function numberIn(text) {
  const found = (text ?? "").match(/\d+/);
  return found ? Number(found[0]) : null;
}

// Writes one session's structure out as page-tagged lines.
class PydelityLines {
  constructor(sources) {
    this.pagesByPointer = sources.pages;
    this.firstPlace = sources.firstPlace;
    this.lines = [];
    this.page = null;
  }

  at(pointer) {
    const cited = this.pagesByPointer.get(pointer);
    if (cited?.size) this.page = Math.min(...cited);
    return this;
  }

  // Multi-line text becomes one line per printed line, as the PDF reader gives it.
  add(text = "") {
    for (const line of String(text).split("\n")) this.lines.push({ text: line, page: this.page });
    return this;
  }

  blank() {
    if (this.lines.length && this.lines.at(-1).text !== "") this.add("");
    return this;
  }

  // A table, column by column. A step table ("Étapes | Rôle de l'E | …") also keeps its header
  // line, which is how the routine reader finds it; its rows go to pydelityTables.
  table(table, pointer) {
    this.at(pointer);
    const headers = table.column_headers ?? [];
    const rows = (table.rows ?? []).map((row) => row.cells.map((cell) => cell ?? ""));
    if (table.heading) this.add(table.heading);
    if (headers.length && TABLE_HEADER.test(headers.join("   "))) {
      this.add(headers.join("   "));
      // pydelity repeats a step's name on every row the step spans; the step reader reads an
      // empty first cell as "the step above goes on".
      const stepRows = rows.map((cells, index) => (index && cells[0] && cells[0] === rows[index - 1][0] ? ["", ...cells.slice(1)] : cells));
      const onPage = pydelityTables.get(this.page) ?? [];
      onPage.push([headers, ...stepRows]);
      pydelityTables.set(this.page, onPage);
    }
    for (const cells of rows) {
      // A header-less box whose first cell is its label ("Tu fais | Mettez-vous en groupes…").
      const labelled = !headers.length && cells.length === 2 && cells[0].length <= 30;
      const columns = labelled ? [[cells[0], cells[1]]] : cells.map((cell, index) => [headers[index], cell]);
      for (const [header, cell] of columns) {
        if (!cell.trim()) continue;
        if (header) this.add(`${header} :`);
        this.add(cell).blank();
      }
    }
    return this.blank();
  }

  // An activity's or a step's contents. pydelity files them by kind (every paragraph, then every
  // table…); they are written back in the order the page prints them, by their place stamps, so a
  // phase label ("Objectivation") or a step's table stays where it was.
  body(part, pointer) {
    const parts = [];
    const each = (kind, write) => (part[kind] ?? []).forEach((item, n) => parts.push({ pointer: `${pointer}/${kind}/${n}`, write: () => write(item, `${pointer}/${kind}/${n}`) }));
    each("paragraphs", (paragraph) => {
      // "Objectivation" → "Objectivation :", the way the guide prints a phase label.
      const label = paragraph.label && !/:\s*$/.test(paragraph.label) ? `${paragraph.label} :` : paragraph.label;
      this.add([label, paragraph.text].filter(Boolean).join(" "));
      if (paragraph.french_translation) this.add(paragraph.french_translation);
    });
    each("board_displays", (board) => {
      for (const row of board.rows ?? []) this.add(row.cells.filter(Boolean).join("   "));
      if (board.text) this.add(board.text);
      if (board.page_reference) this.add(board.page_reference);
    });
    each("tables", (table, at) => this.table(table, at));
    each("reading_texts", (reading) => this.add([reading.portion_label, reading.title].filter(Boolean).join(" ")).add(reading.text).blank());
    each("lists", (list) => {
      if (list.heading) this.add(list.heading);
      for (const item of list.items ?? []) this.add(`${"  ".repeat(item.level ?? 0)}${[item.marker, item.text].filter(Boolean).join(" ")}`);
      this.blank();
    });
    each("illustrations", (picture) => picture.printed_text && this.add(picture.printed_text));
    each("other_text", (other) => this.add(other.text ?? other));
    each("steps", (step, at) => {
      // A duration set apart by a wide gap, as the guide prints it beside a heading.
      this.blank().add([step.title, step.duration].filter(Boolean).join("      "));
      this.body(step, at);
    });
    if (part.page_reference) parts.push({ pointer: `${pointer}/page_reference`, write: () => this.add(part.page_reference) });
    // A part with no stamp keeps its place among its own kind, after the stamped ones.
    const placeOf = (entry) => this.firstPlace.get(entry.pointer) ?? "~";
    parts
      .map((entry, index) => ({ ...entry, index }))
      .sort((a, b) => (placeOf(a) < placeOf(b) ? -1 : placeOf(a) > placeOf(b) ? 1 : a.index - b.index))
      .forEach((entry) => {
        this.at(entry.pointer);
        entry.write();
      });
    return this;
  }

  session(session, pointer) {
    (session.planning ?? []).forEach((row, n) => {
      this.at(`${pointer}/planning/${n}`);
      if (row.pulaar_label || row.pulaar_text) this.add(`${row.pulaar_label ?? ""} : ${row.pulaar_text ?? ""}`).blank();
      if (row.french_label || row.french_text) this.add(`${row.french_label ?? ""} : ${row.french_text ?? ""}`).blank();
    });
    if (session.contents_heading) this.at(`${pointer}/contents`).add(session.contents_heading);
    (session.contents ?? []).forEach((row, n) => {
      const label = [row.pulaar_label, row.french_label].filter(Boolean).join(" / ");
      this.at(`${pointer}/contents/${n}`).add(`${label} : ${row.content_pulaar ?? ""}`);
      if (row.content_french) this.add(row.content_french);
    });
    if (session.contents_note) this.add(session.contents_note);
    this.blank();
    (session.activities ?? []).forEach((activity, n) => {
      const activityPointer = `${pointer}/activities/${n}`;
      this.blank().at(activityPointer).add([activity.title ?? "Activité", activity.duration].filter(Boolean).join("      "));
      this.body(activity, activityPointer);
    });
    this.body({ other_text: session.other_text, illustrations: session.illustrations }, pointer);
    this.body({ lists: session.items ? [{ items: session.items.map((item) => (typeof item === "string" ? { text: item } : item)) }] : [] }, pointer);
    return this.lines;
  }
}

// A session's title, discipline and séance number from pydelity's subject and badge, written
// the way the PDF reader writes them (readSessionHeader).
function pydelitySessionHeading(session, firstLine, day, report, pageRef) {
  const subject = normalizeText((session.subject ?? "").replace(/\(suite\)/i, ""));
  const badge = normalizeText(session.session_badge ?? "");
  if (!subject) {
    const guess = guessUntitledSession(firstLine, day);
    report.untitledSessions.push(`${pageRef}: pydelity read no title; titled "${guess.title}".`);
    return { ...guess, seance: numberIn(badge) };
  }
  const seance = /^S[ée]ance\s*\d+$/i.test(badge) ? numberIn(badge) : null;
  // "Lecture L1 – Révision", as readSessionHeader writes a heading and its badge. (Weeks 6 and 7
  // print "Lecture L1 : Révision", which pydelity's badge cannot tell apart.)
  const title = badge && seance === null ? `${subject} – ${badge}` : subject;
  return { title, discipline: disciplineOf(subject, report, pageRef), seance };
}

// The same { weeksOfTome, sessions, specialWeeks } that collectTome reads off the PDF.
function collectTomeFromPydelity(domain, tomeNumber, report) {
  const sources = pydelitySources(domain);
  const sessions = [];
  const weeks = new Map();
  const specialWeeks = new Map();

  domain.value.lesson_days.forEach((lessonDay, index) => {
    const pointer = `/lesson_days/${index}`;
    const week = numberIn(lessonDay.week);
    const day = numberIn(lessonDay.day);
    const lesson = numberIn(lessonDay.lesson);
    // Only a teaching day carries a day number; the rest is an integration or evaluation week.
    if (day === null) {
      const label = normalizeText([lessonDay.day, lessonDay.lesson].filter(Boolean).join(" "));
      const kind = /valuation|Ɓeto|Natt|liiƥ o podel|Xencende|Tenbesumaŋo|Ginliigi|Ɓees teembin/iu.test(label) ? "evaluation" : "integration";
      weeks.set(week, { number: week, label, kind, firstLesson: null });
      const entry = specialWeeks.get(week) ?? { number: week, label, kind, tome: tomeNumber, lines: [] };
      lessonDay.sessions.forEach((session, n) => {
        entry.lines.push(...new PydelityLines(sources).session(session, `${pointer}/sessions/${n}`));
      });
      specialWeeks.set(week, entry);
      return;
    }
    const known = weeks.get(week);
    weeks.set(week, { number: week, label: "", kind: "teaching", firstLesson: Math.min(known?.firstLesson ?? lesson, lesson) });
    const place = { week, day, lesson };

    lessonDay.sessions.forEach((session, n) => {
      const lines = new PydelityLines(sources).session(session, `${pointer}/sessions/${n}`);
      const pageRef = `Tome ${tomeNumber} p.${lines.find((line) => line.page)?.page ?? "?"}`;
      const firstLine = lines.find((line) => line.text.trim())?.text ?? "";
      const heading = pydelitySessionHeading(session, firstLine, day, report, pageRef);
      if (lines.some((line) => line.text.trim())) sessions.push({ tome: tomeNumber, ...place, ...heading, kind: "lesson", minutes: null, lines });
    });
    const home = lessonDay.home_activities;
    if (home) {
      const lines = new PydelityLines(sources).session(
        { activities: [], items: home.items, illustrations: home.illustrations },
        `${pointer}/home_activities`,
      );
      sessions.push({
        tome: tomeNumber, ...place, title: "Activités pour la maison", discipline: "Activités pour la maison",
        seance: null, kind: "homework", minutes: null, lines,
      });
    }
  });

  const weeksOfTome = [...weeks.values()].sort((a, b) => a.number - b.number);
  for (const week of weeksOfTome) {
    if (week.kind === "teaching") week.label = `Leçons ${week.firstLesson} - ${week.firstLesson + 2}`;
  }
  return { weeksOfTome, sessions, specialWeeks: [...specialWeeks.values()] };
}

// ─── Building the graph ───────────────────────────────────────────────────────

class GraphBuilder {
  constructor() {
    this.nodes = new Map();
    this.relationships = new Map();
  }

  node(key, label, properties) {
    const id = stableId(`${label}|${key}`);
    if (!this.nodes.has(id)) {
      this.nodes.set(id, { id, labels: [label], properties: { identifier: id, ...properties } });
    }
    return id;
  }

  hasEdge(type, start, end) {
    return this.relationships.has(stableId(`${type}|${start}|${end}`));
  }

  // Does any edge of this type point to `end`?
  isUsed(type, end) {
    return [...this.relationships.values()].some((edge) => edge.type === type && edge.end === end);
  }

  // A node, everything under it along hasPart, and every edge touching them.
  removeTree(rootId) {
    const doomed = new Set([rootId]);
    for (const id of doomed) {
      for (const edge of this.relationships.values()) if (edge.type === "hasPart" && edge.start === id) doomed.add(edge.end);
    }
    for (const id of doomed) this.nodes.delete(id);
    for (const [key, edge] of this.relationships) if (doomed.has(edge.start) || doomed.has(edge.end)) this.relationships.delete(key);
  }

  edge(type, start, end, metadata = null) {
    const id = stableId(`${type}|${start}|${end}`);
    if (!this.relationships.has(id)) {
      const properties = { identifier: id, relationshipType: type, ...(metadata ? { metadata } : {}) };
      this.relationships.set(id, { id, type, start, end, properties });
    }
  }

  envelope() {
    return { nodes: [...this.nodes.values()], relationships: [...this.relationships.values()] };
  }
}

function newReport() {
  return {
    headerFixes: [],
    unknownDisciplines: [],
    untitledSessions: [],
    otherLanguageSlips: [], // a Palier naming another edition's language, e.g. "en wolof" in the Pulaar guide
    routines: [], // { name, steps, tome, pages, week, toldFor }
    routinesWithoutSource: [],
    unexplainedReferences: new Map(), // phrase after "la démarche" → count
    sessionsReferringBack: 0,
    sessionsReachingFullTelling: 0,
    sessionsWithoutRoutine: [],
    pointersWithoutTelling: [], // CP: a sentence naming a week that does not tell the method
    otherLanguage: [], // CP: an L2 session pointing to the L1 lesson's method, or the reverse
    palierWordings: new Map(), // "strand|Palier N" → Set of wordings
    weeksQuotingAPalier: new Set(),
    alignmentKinds: new Map(), // session id → Set of "quoted" | "inferred" | "palier" | "carried forward"
    objectivesWithoutSessions: [],
  };
}

// Walk one tome page by page and collect its sessions and special weeks.
function collectTome(pages, tomeNumber, report) {
  const weeksOfTome = readTableOfContents(pages, tomeNumber, report);
  const sessions = [];
  const specialWeeks = new Map();
  let position = { week: null, day: null };
  let session = null;

  const closeSession = () => {
    if (session && session.lines.some((line) => line.text.trim())) sessions.push(session);
    session = null;
  };

  pages.forEach((pageText, index) => {
    const page = index + 1;
    const pageRef = `Tome ${tomeNumber} p.${page}`;
    const { header, bodyLines } = readPage(pageText);
    if (!bodyLines.some((line) => line.trim())) return;
    const firstLine = bodyLines.find((line) => line.trim()) ?? "";
    const opensFirstSeance = looksLikeSessionStart(firstLine) && /S[ée]ance\s*1\b/i.test(firstLine);
    const place = placePage(header, position, weeksOfTome, pageRef, report, looksLikeSessionStart(firstLine), opensFirstSeance);
    if (!place) return;

    if (place.day === null) {
      closeSession();
      const week = specialWeeks.get(place.week) ?? { ...place.weekInfo, tome: tomeNumber, lines: [] };
      week.lines.push(...bodyLines.map((text) => ({ text, page })));
      specialWeeks.set(place.week, week);
      position = { week: place.week, day: null };
      return;
    }

    if (place.week !== position.week || place.day !== position.day) {
      closeSession();
      position = { week: place.week, day: place.day, dayClosed: false };
    }
    const openSession = (title, discipline, seance, kind, minutes = null) => {
      closeSession();
      session = { tome: tomeNumber, ...place, title, discipline, seance, kind, minutes, lines: [] };
    };

    const firstBodyLine = bodyLines.findIndex((line) => line.trim());
    for (const [lineIndex, text] of bodyLines.entries()) {
      const bareSeance = text.match(BARE_SEANCE);
      if (bareSeance) {
        const guess = guessUntitledSession("", place.day);
        report.untitledSessions.push(`${pageRef} (Semaine ${place.week} Jour ${place.day}): "Séance ${bareSeance[1]}" titled "${guess.title}".`);
        openSession(guess.title, guess.discipline, Number(bareSeance[1]), "lesson");
        continue;
      }
      const sessionHeader = readSessionHeader(text, report, pageRef);
      if (sessionHeader) {
        // A session that runs over a page repeats its title at the top of the next
        // one. The same title anywhere else is a new session with a misprinted title.
        const sameSession =
          lineIndex === firstBodyLine &&
          session && session.discipline === sessionHeader.discipline && session.seance === sessionHeader.seance;
        if (!sameSession) {
          const { title, discipline, seance, minutes } = sessionHeader;
          openSession(title, discipline, seance, "lesson", minutes);
        }
        continue;
      }
      if (HOMEWORK_HEADER.test(text)) {
        openSession("Activités pour la maison", "Activités pour la maison", null, "homework");
        position.dayClosed = true;
        continue;
      }
      if (!session) {
        if (!text.trim()) continue;
        const guess = guessUntitledSession(text, place.day);
        report.untitledSessions.push(`${pageRef} (Semaine ${place.week} Jour ${place.day}): titled "${guess.title}".`);
        openSession(guess.title, guess.discipline, null, "lesson");
      }
      session.lines.push({ text, page });
    }
  });
  closeSession();
  return { weeksOfTome, sessions, specialWeeks: [...specialWeeks.values()] };
}

// Reading sessions never quote a Palier. One that does, and whose own text says
// "E suit la démarche pour la leçon de Langage L1", has a misprinted title.
// The headings a grade's rules list as misprinted for this edition (rules.MISPRINTED_TITLES).
function correctListedTitle(session, report) {
  const fix = (rules.MISPRINTED_TITLES?.[editionName] ?? []).find(
    (entry) => entry.tome === session.tome && entry.page === pagesOf(session.lines)[0] && entry.printed === session.title,
  );
  if (!fix) return;
  report.headerFixes.push(`Tome ${fix.tome} p.${fix.page}: session titled "${fix.printed}" retitled "${fix.title}": ${fix.why}.`);
  session.title = fix.title;
  session.discipline = disciplineOf(fix.title, report, `Tome ${fix.tome} p.${fix.page}`);
}

function correctMisprintedTitle(session, reference, report) {
  if (!reference || !session.discipline.startsWith("Lecture")) return;
  const namedLesson = routineReferencesIn(linesToContent(session.lines)).references.find((ref) => ref.lessonDiscipline);
  if (!namedLesson) return;
  report.headerFixes.push(
    `Tome ${session.tome} p.${pagesOf(session.lines)[0]}: session titled "${session.title}" quotes a Palier and ` +
      `follows the ${namedLesson.lessonDiscipline} lesson; retitled "${namedLesson.lessonDiscipline}".`,
  );
  session.title = namedLesson.lessonDiscipline;
  session.discipline = namedLesson.lessonDiscipline;
}

function addStandards(graph, frameworkId, session, sessionId, weekId, report) {
  const reference = readCurriculumReference(session.lines);
  if (!reference) return;
  const strand = strandOfDiscipline(session.discipline);
  const source = { tome: session.tome, pages: pagesOf(session.lines), provenance: "quoted-from-guide" };
  const standard = (key, statementType, normalizedStatementType, description, extra = {}) =>
    graph.node(`sfi|${key}`, "StandardsFrameworkItem", {
      ...SOURCE_PROPS,
      description,
      statementType,
      normalizedStatementType,
      metadata: { ...source, ...extra },
    });

  const strandId = standard(strand, "strand", "Standard Grouping", strand, { provenance: "named-by-guide" });
  graph.edge("hasChild", frameworkId, strandId);

  const palierWording = canonicalPalierWording(reference.palier);
  const palierId = standard(`${strand}|${matchingKey(palierWording)}`, "substage", "Standard Grouping",
    `Palier ${reference.palierNumber} : ${palierWording}`, { palierNumber: reference.palierNumber, wordingsInGuide: [] });
  const wordingsInGuide = graph.nodes.get(palierId).properties.metadata.wordingsInGuide;
  if (!wordingsInGuide.includes(reference.palier)) wordingsInGuide.push(reference.palier);
  const namedLanguage = reference.palier.match(
    /en (pulaar|wolof|seereer|soonink[eé]|sonink[eé]|mandinka|balant|saafi-saafi) ?(?:\(L1\))? et en français/i,
  )?.[1];
  const ownNames = [edition.language, ...(edition.otherSpellings ?? [])].map(matchingKey);
  if (namedLanguage && !ownNames.includes(matchingKey(namedLanguage))) {
    const where = `${session.tome === 1 ? "Tome 1" : "Tome 2"} p.${pagesOf(session.lines)[0]}`;
    report.otherLanguageSlips.push(`${where}: Palier ${reference.palierNumber} says "en ${namedLanguage}".`);
  }
  graph.edge("hasChild", strandId, palierId);
  graph.edge("hasEducationalAlignment", weekId, palierId);
  report.weeksQuotingAPalier.add(session.week);
  const wordingKey = `${strand} · Palier ${reference.palierNumber}`;
  if (!report.palierWordings.has(wordingKey)) report.palierWordings.set(wordingKey, new Set());
  report.palierWordings.get(wordingKey).add(palierWording);

  let alignTo = palierId;
  if (reference.learningObjective) {
    const learningId = standard(`${palierId}|${matchingKey(reference.learningObjective)}`, "expectation",
      "Standard", reference.learningObjective);
    graph.edge("hasChild", alignTo, learningId);
    alignTo = learningId;
  }
  if (reference.specificObjective) {
    const specificId = standard(`${alignTo}|${matchingKey(reference.specificObjective)}`, "Objectif spécifique",
      "Standard", reference.specificObjective);
    graph.edge("hasChild", alignTo, specificId);
    alignTo = specificId;
  }
  graph.edge("hasEducationalAlignment", sessionId, alignTo);
  noteAlignment(report, sessionId, "quoted");
  // The lessons that follow work on this learning objective too (see carryForward).
  session.quotedObjectiveId = learningObjectiveOf(graph, alignTo, palierId);
}

function noteAlignment(report, sessionId, kind) {
  if (!report.alignmentKinds.has(sessionId)) report.alignmentKinds.set(sessionId, new Set());
  report.alignmentKinds.get(sessionId).add(kind);
}

// The objectif d'apprentissage above a quoted objectif spécifique, which is what
// the following lessons share (the spécifique one names that lesson's structure).
function learningObjectiveOf(graph, standardId, palierId) {
  const parentEdge = [...graph.relationships.values()].find((edge) => edge.type === "hasChild" && edge.end === standardId);
  const parent = parentEdge ? graph.nodes.get(parentEdge.start) : null;
  if (parent?.properties.statementType === "expectation") return parent.id;
  return graph.nodes.get(standardId)?.properties.statementType === "expectation" ? standardId : palierId;
}

// ─── Reconstructed standards ──────────────────────────────────────────────────

function periodOfWeek(inferred, week) {
  return inferred.paliers.find((palier) => week >= palier.weeks[0] && week <= palier.weeks[1]) ?? null;
}

// A rule names sessions by their title (`discipline`) and activity titles
// (`activity`); an empty pattern matches every session. A session whose activity
// heading is misprinted ("Activité Remédiation…" with no colon, Sooninke T2 p.40) or
// missing ("E suit la démarche pour la construction…", Mandinka T1 p.176) is named
// by its opening line instead.
function matchesRule(session, rule) {
  const openingLine = session.activities.length
    ? []
    : [normalizeText(session.lines.find((line) => line.text.trim())?.text ?? "")];
  const titles = [session.title, ...session.activities.map((activity) => activity.title), ...openingLine];
  const disciplineMatches = !rule.discipline || new RegExp(rule.discipline, "i").test(session.title);
  const activityMatches = !rule.activity || titles.some((title) => new RegExp(rule.activity, "i").test(title));
  return disciplineMatches && activityMatches;
}

function addInferredStandards(graph, frameworkId, sessions, weekIdOf, inferred, report) {
  const inferredMetadata = { provenance: "inferred-from-guide" };
  const standard = (key, statementType, normalizedStatementType, description, metadata) =>
    graph.node(`sfi|${key}`, "StandardsFrameworkItem", {
      ...SOURCE_PROPS,
      description,
      statementType,
      normalizedStatementType,
      metadata: { ...inferredMetadata, ...metadata },
    });
  const strandId = standard(inferred.strand, "strand", "Standard Grouping", inferred.strand, {});
  graph.edge("hasChild", frameworkId, strandId);

  for (const palier of inferred.paliers) {
    const inPeriod = sessions.filter((session) => periodOfWeek(inferred, session.week) === palier);
    const palierId = standard(`inferred|palier-${palier.number}|${inferred.strand}`, "substage", "Standard Grouping",
      `Palier ${palier.number} : ${palier.statement}`, { palierNumber: palier.number, weeks: palier.weeks });
    graph.edge("hasChild", strandId, palierId);
    for (let week = palier.weeks[0]; week <= palier.weeks[1]; week += 1) {
      if (inPeriod.some((session) => session.week === week)) {
        graph.edge("hasEducationalAlignment", weekIdOf({ number: week }), palierId, inferredMetadata);
      }
    }

    for (const objective of palier.objectives) {
      const teaching = inPeriod.filter((session) => matchesRule(session, objective.sessions));
      if (!teaching.length) {
        report.objectivesWithoutSessions.push(`Palier ${palier.number} · ${objective.key}`);
        continue;
      }
      const objectiveId = standard(`inferred|${objective.key}`, "Objectif spécifique", "Standard", objective.statement, {
        weeks: palier.weeks,
        sessions: teaching.length,
        samplePages: teaching.slice(0, 3).map((session) => `Tome ${session.tome} p.${pagesOf(session.lines)[0]}`),
      });
      graph.edge("hasChild", palierId, objectiveId);
      for (const session of teaching) {
        graph.edge("hasEducationalAlignment", session.id, objectiveId, inferredMetadata);
        noteAlignment(report, session.id, "inferred");
      }
    }

    for (const session of inPeriod.filter((s) => inferred.alignToPalier.some((rule) => matchesRule(s, rule)))) {
      graph.edge("hasEducationalAlignment", session.id, palierId, inferredMetadata);
      noteAlignment(report, session.id, "palier");
    }
  }
}

// Sessions of a quoted kind (Langage, Récitation, Production d'écrits) that do not
// quote anything themselves align to the last quoted learning objective of their
// kind in the same period, or, before the period's first quote, to that one.
function carryQuotedObjectivesForward(graph, sessions, inferred, report) {
  const familyOf = (session) => inferred.carryForward.find((family) => session.discipline.startsWith(family));
  const quotesByFamilyAndPeriod = new Map(); // "family|period" → [{ index, objectiveId }] in reading order
  sessions.forEach((session, index) => {
    const family = familyOf(session);
    if (!family || !session.quotedObjectiveId) return;
    const key = `${family}|${periodOfWeek(inferred, session.week)?.number}`;
    if (!quotesByFamilyAndPeriod.has(key)) quotesByFamilyAndPeriod.set(key, []);
    quotesByFamilyAndPeriod.get(key).push({ index, objectiveId: session.quotedObjectiveId });
  });

  sessions.forEach((session, index) => {
    const family = familyOf(session);
    if (!family || session.quotedObjectiveId) return;
    const quotes = quotesByFamilyAndPeriod.get(`${family}|${periodOfWeek(inferred, session.week)?.number}`);
    if (!quotes) return;
    const quote = quotes.filter((q) => q.index < index).at(-1) ?? quotes[0];
    graph.edge("hasEducationalAlignment", session.id, quote.objectiveId, { provenance: "carried-forward" });
    noteAlignment(report, session.id, "carried forward");
  });
}

function minutesOf(activities) {
  return activities.reduce((sum, activity) => sum + (activity.minutes ?? 0), 0);
}

function buildGraph(tomes, report, inferred) {
  const graph = new GraphBuilder();
  const courseId = graph.node("course", "Course", {
    ...SOURCE_PROPS,
    description: `Lecture ${GRADE.label} (${edition.language}) – Guide de l’enseignant(e)`,
    normalizedType: "Course",
    position: 1,
    audience: "teacher",
    metadata: {
      gradeLevel: GRADE.label,
      firstLanguage: edition.language,
      tomes: tomes.length,
      ...(pydelityPath ? { readBy: "pydelity", source: "pydelity domain.json, tome 1" } : {}),
    },
  });
  const frameworkId = graph.node("framework", "StandardsFramework", {
    ...SOURCE_PROPS,
    description: `CBEB – Langue et Communication, ${GRADE.cbebLevel} (${GRADE.label})`,
    jurisdiction: "Sénégal",
    adoptionStatus: "Adopted",
    metadata: { provenance: "named-by-guide", citedAs: `Guide du CBEB, ${GRADE.cbebLevel}` },
  });

  const weekIdOf = (week) =>
    graph.node(`week|${week.number}`, "LessonGrouping", {
      ...SOURCE_PROPS,
      description: `Semaine ${week.number}`,
      normalizedType: "Lesson Grouping",
      groupName: "Semaine",
      position: week.number,
      metadata: { tome: week.tome, kind: week.kind, ...(week.kind === "teaching" ? {} : { label: week.label }) },
    });
  for (const tome of tomes) {
    for (const week of tome.weeksOfTome) graph.edge("hasPart", courseId, weekIdOf({ ...week, tome: tome.number }));
  }

  const allSessions = tomes.flatMap((tome) => tome.sessions);
  const orderInDay = new Map();
  for (const session of allSessions) {
    const weekId = weekIdOf({ number: session.week, tome: session.tome, kind: "teaching" });
    const lessonId = graph.node(`lesson|${session.lesson}`, "LessonGrouping", {
      ...SOURCE_PROPS,
      description: `Leçon ${session.lesson}`,
      normalizedType: "Lesson Grouping",
      groupName: "Leçon",
      position: session.lesson,
    });
    graph.edge("hasPart", weekId, lessonId);
    const dayId = graph.node(`day|${session.week}|${session.day}`, "Lesson", {
      ...SOURCE_PROPS,
      description: `Jour ${session.day}`,
      normalizedType: "Lesson",
      position: session.day,
      metadata: { week: session.week, lesson: session.lesson },
    });
    graph.edge("hasPart", lessonId, dayId);

    const dayKey = `${session.week}|${session.day}`;
    const position = (orderInDay.get(dayKey) ?? 0) + 1;
    orderInDay.set(dayKey, position);
    correctMisprintedTitle(session, readCurriculumReference(session.lines), report);
    correctListedTitle(session, report);
    session.activities = splitIntoActivities(session.lines);
    session.content = linesToContent(session.lines);
    const minutes = minutesOf(session.activities) || session.minutes;
    const language = session.discipline.match(/\bL[12]\b/)?.[0] ?? null;
    session.id = graph.node(`session|${dayKey}|${position}`, "Activity", {
      ...SOURCE_PROPS,
      description: session.title,
      normalizedType: "Activity",
      educationalUse: "Instruction",
      position,
      content: session.content,
      ...(minutes ? { timeRequired: `PT${minutes}M` } : {}),
      metadata: {
        tome: session.tome,
        pages: pagesOf(session.lines),
        discipline: session.discipline,
        sessionKind: session.kind,
        ...(session.seance ? { seance: session.seance } : {}),
        ...(language ? { language } : {}),
        activities: session.activities.map(({ number, title, minutes: m }) => ({ number, title, minutes: m })),
      },
    });
    graph.edge("hasPart", dayId, session.id);
    addStandards(graph, frameworkId, session, session.id, weekId, report);
  }

  for (const tome of tomes) {
    for (const week of tome.specialWeeks) {
      const assessmentId = graph.node(`assessment|${week.number}`, "Assessment", {
        ...SOURCE_PROPS,
        description: `Semaine ${week.number} – ${week.label}`,
        normalizedType: "Assessment",
        educationalUse: "Assessment",
        position: 1,
        content: linesToContent(week.lines),
        metadata: { tome: week.tome, pages: pagesOf(week.lines), kind: week.kind },
      });
      graph.edge("hasPart", weekIdOf({ ...week, tome: tome.number }), assessmentId);
    }
  }

  if (inferred) {
    addInferredStandards(graph, frameworkId, allSessions, weekIdOf, inferred, report);
    carryQuotedObjectivesForward(graph, allSessions, inferred, report);
  }
  const routineCount = addRoutines(graph, allSessions, report);
  return { graph, routineCount, sessions: allSessions };
}

// ─── Report ───────────────────────────────────────────────────────────────────

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

// How each kind of session is aligned: by a quote, by a reconstructed objective,
// to its period's Palier, by carrying a quote forward, or not at all.
function coverageTable(sessions, report) {
  const kinds = ["quoted", "inferred", "palier", "carried forward"];
  const rows = new Map();
  for (const session of sessions) {
    const row = rows.get(session.discipline) ?? { total: 0, none: 0, ...Object.fromEntries(kinds.map((k) => [k, 0])) };
    row.total += 1;
    const found = report.alignmentKinds.get(session.id);
    if (!found) row.none += 1;
    for (const kind of found ?? []) row[kind] += 1;
    rows.set(session.discipline, row);
  }
  const sorted = [...rows].sort((a, b) => b[1].total - a[1].total);
  return [
    "| Sessions | Count | Quoted | Reconstructed | Period Palier | Carried forward | Not aligned |",
    "|---|---|---|---|---|---|---|",
    ...sorted.map(([name, r]) => `| ${name} | ${r.total} | ${r.quoted} | ${r.inferred} | ${r.palier} | ${r["carried forward"]} | ${r.none} |`),
  ];
}

function writeReport(envelope, tomes, report, routineCount, sessions, inferred) {
  const labelOf = (node) => {
    const p = node.properties;
    return node.labels[0] + (p.groupName ? ` (${p.groupName})` : p.statementType ? ` (${p.statementType})` : "");
  };
  const teachingWeeks = tomes.flatMap((tome) => tome.weeksOfTome).filter((week) => week.kind === "teaching");
  const weeksWithoutPalier = teachingWeeks.map((w) => w.number).filter((n) => !report.weeksQuotingAPalier.has(n));
  const palierConflicts = [...report.palierWordings].filter(([, wordings]) => wordings.size > 1);
  const list = (items) => (items.length ? items.map((item) => `- ${item}`).join("\n") : "- none");

  const lines = [
    `# ${GRADE.label} reading (${edition.language} edition): conversion report`,
    "",
    "## What was built",
    "",
    "| Node | Count |",
    "|---|---|",
    ...[...countBy(envelope.nodes, labelOf)].sort().map(([label, n]) => `| ${label} | ${n} |`),
    "",
    "| Edge | Count |",
    "|---|---|",
    ...[...countBy(envelope.relationships, (r) => r.type)].sort().map(([type, n]) => `| ${type} | ${n} |`),
    "",
    "## Routines",
    "",
    `The guide tells an activity in full once, then refers back to it ("E suit la démarche pour…"). ` +
      `Each full telling is kept once, as a routine split into its steps. ` +
      `${report.sessionsReachingFullTelling} of the ${report.sessionsReferringBack} sessions that refer back reach a full telling.`,
    "",
    `${rules.WRITTEN_OUT_AGAIN} They are linked by their activity title. On every link ` +
      "the session's own words win and the routine fills in what they leave out; *written in full* " +
      "marks a session at least half as long as the first telling, *content only* a shorter one.",
    "",
    "| Routine | Steps | First told in full | Written in full again | Content only |",
    "|---|---|---|---|---|",
    ...report.routines.map((r) =>
      `| ${r.name} | ${r.steps} | Semaine ${r.week}, Tome ${r.tome} p.${r.pages.join(", ")}${r.toldFor ? ` (told for ${r.toldFor})` : ""} ` +
      `| ${r.writtenOut.inFull || ""} | ${r.writtenOut.contentOnly || ""} |`),
    "",
    `Routines: ${routineCount}.`,
    "",
    `### Sessions no routine covers (${report.sessionsWithoutRoutine.length}, homework left aside)`,
    "",
    "A long one is its own full script. A short one has no full script anywhere in the guide; an " +
      "untitled one is usually a piece the conversion split off the session before it.",
    "",
    list(report.sessionsWithoutRoutine.map((session) =>
      `Semaine ${session.week}, ${session.title || "(untitled)"}: ${session.content.length} characters`)),
    "",
    "### Notes on the routines",
    "",
    list(Object.entries(ROUTINE_NOTES).map(([name, note]) => `**${name}.** ${note}`)),
    "",
    ...(inferred
      ? [
          "## How the sessions are aligned",
          "",
          "*Quoted*: the session quotes its standard. *Reconstructed* and *Period Palier*: a standard we",
          "wrote from the guide (`provenance: inferred-from-guide`), for experts to confirm. *Carried",
          "forward*: the last quoted objective of the same kind, in the same period. A session can count",
          "in more than one column.",
          "",
          ...coverageTable(sessions, report),
          "",
          `Reconstructed objectives that matched no session: ${report.objectivesWithoutSessions.join(", ") || "none"}.`,
          "",
        ]
      : []),
    "## For the experts",
    "",
    ...(rules.EDITION_PAGE_NOTES[editionName]
      ? [`### Misprints kept as printed (${rules.EDITION_PAGE_NOTES[editionName].length})`, "", list(rules.EDITION_PAGE_NOTES[editionName]), ""]
      : []),
    `### Page headers corrected (${report.headerFixes.length})`,
    "",
    list(report.headerFixes),
    "",
    `### Sessions with no title line (${report.untitledSessions.length})`,
    "",
    list(report.untitledSessions),
    "",
    `### Session titles not recognised (${report.unknownDisciplines.length})`,
    "",
    list(report.unknownDisciplines),
    "",
    `### Routines named but never told in full (${report.routinesWithoutSource.length})`,
    "",
    list(report.routinesWithoutSource),
    "",
    ...(RETELLING_WEEKS
      ? [
          `### Sentences naming a week that does not tell the method (${report.pointersWithoutTelling.length})`, "", list(report.pointersWithoutTelling), "",
          `### Sessions pointing to the other language's method (${report.otherLanguage.length})`, "", list(report.otherLanguage), "",
          "Each follows its own language's method.", "",
        ]
      : []),
    `### "E suit la démarche…" phrases no routine explains (${report.unexplainedReferences.size})`,
    "",
    list([...report.unexplainedReferences].map(([phrase, n]) => `${n}× "${phrase}…"`)),
    "",
    `### One Palier number, several wordings (${palierConflicts.length})`,
    "",
    ...palierConflicts.flatMap(([key, wordings]) => [`- **${key}**`, ...[...wordings].map((w) => `  - ${w}`)]),
    "",
    `### Paliers that name another language than ${edition.language} (${report.otherLanguageSlips.length})`,
    "",
    list(report.otherLanguageSlips),
    "",
    `### Teaching weeks that quote no Palier (${weeksWithoutPalier.length})`,
    "",
    weeksWithoutPalier.length ? `Semaines ${weeksWithoutPalier.join(", ")}.` : "- none",
    "",
  ];
  return lines.join("\n");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const report = newReport();
const tomes = pydelityPath
  ? [{ number: 1, ...collectTomeFromPydelity(JSON.parse(readFileSync(pydelityPath, "utf8")), 1, report) }]
  : [tome1Path, tome2Path].map((path, index) => ({
      number: index + 1,
      ...collectTome(readPages(path), index + 1, report),
    }));
const inferred = inferredPath ? (await import(pathToFileURL(resolve(inferredPath)).href)).default : null;
const { graph, routineCount, sessions } = buildGraph(tomes, report, inferred);
const envelope = graph.envelope();
writeFileSync(outPath, JSON.stringify(envelope, null, 2));
const reportText = writeReport(envelope, tomes, report, routineCount, sessions, inferred);
if (reportPath) writeFileSync(reportPath, reportText);
console.log(reportText.split("## For the experts")[0]);
console.log(`Wrote ${envelope.nodes.length} nodes, ${envelope.relationships.length} relationships → ${outPath}`);
