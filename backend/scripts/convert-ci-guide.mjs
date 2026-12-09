#!/usr/bin/env node
/*
 * Build the CI reading graph from the Ministry's teacher's guide.
 *
 * We have no curriculum file for CI reading, only the two tomes of the teacher's
 * guide (Guide de l'enseignant(e) CI – Pulaar, – Wolof…, MEN 2023). They hold the whole year
 * in a regular frame, so the course can be read off them:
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
 * The guide comes in one edition per first language (Pulaar, Wolof, …), and each
 * edition is its own graph: the letters taught each week, the texts and the
 * dialogues differ. `--edition` names the one being converted (see EDITIONS).
 *
 * With `--inferred <file>` it also applies the reading standards we reconstructed
 * (seeds/senegal/ci/reading-<edition>/inferred-standards.mjs): those nodes and
 * alignments carry `provenance: "inferred-from-guide"` so experts can tell them
 * from quotes.
 *
 * Usage:
 *   node scripts/convert-ci-guide.mjs --edition <name> <tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]
 *
 * Needs `pdftotext` (poppler) on PATH, and python3 with pdfplumber for the routines'
 * step tables (scripts/read-guide-tables.py) and for two printing habits the text layout
 * gets wrong (scripts/read-guide-glyphs.py). Ids are deterministic, so a re-run after a
 * parser fix keeps every node's id.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The editions of the guide this converter knows. An edition sets the graph's
// namespace (every node id is derived from it) and the language its guide is in.
// The parser's patterns also carry each edition's own words — step names
// ("Golle jannginoowo"), week labels ("Tabitingol", "Ɓeto"; Wolof "Boole mooñ",
// "Natt"), field labels — so a new edition adds its words beside the others there.
const EDITIONS = {
  pulaar: { language: "Pulaar", namespace: "senegal/ci/reading-pulaar" },
  wolof: { language: "Wolof", namespace: "senegal/ci/reading-wolof" },
  sereer: { language: "Seereer", namespace: "senegal/ci/reading-sereer" },
  // The guide spells it "Sooninke"; a few of its Paliers write "Soninké".
  soninke: { language: "Sooninke", otherSpellings: ["Soninké"], namespace: "senegal/ci/reading-soninke" },
  mandinka: { language: "Mandinka", namespace: "senegal/ci/reading-mandinka" },
  balant: { language: "Balant", namespace: "senegal/ci/reading-balant" },
  saafi: { language: "Saafi-Saafi", namespace: "senegal/ci/reading-saafi" },
};

function takeOption(list, flag) {
  const at = list.indexOf(flag);
  return at === -1 ? undefined : list.splice(at, 2)[1] ?? null;
}

const args = process.argv.slice(2);
const inferredPath = takeOption(args, "--inferred");
const editionName = takeOption(args, "--edition");
const edition = EDITIONS[editionName];
if (args.length < 3 || inferredPath === null || !edition) {
  console.error(
    "convert-ci-guide: expected `--edition <" + Object.keys(EDITIONS).join("|") + "> " +
      "<tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]`.",
  );
  process.exit(1);
}
const [tome1Path, tome2Path, outPath, reportPath] = args;
const pdfPaths = [tome1Path, tome2Path];

// ─── Shared properties ────────────────────────────────────────────────────────

const SOURCE_PROPS = {
  academicSubject: "Langue et Communication",
  author: "Ministère de l’Éducation nationale",
  attributionStatement:
    "© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale, 2023. " +
    `Source: Guide de l’enseignant(e) CI – ${edition.language}, Tomes 1 et 2.`,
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
  const bytes = createHash("sha1").update(`${edition.namespace}|${key}`).digest().subarray(0, 16);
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
  return text.split("\f").map((page, index) => repairPage(page, quirks[index + 1], index + 1));
}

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
  if (!quirks) return page;
  let lines = page.split("\n");
  for (const visible of quirks.doubledLines ?? []) lines = replaceOverprintedLine(lines, visible, pageNumber);
  for (const word of quirks.bulletsBefore ?? []) lines = restoreBullet(lines, word, pageNumber);
  return lines.join("\n");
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
    console.warn(`convert-ci-guide: p.${pageNumber}: no staggered lines for "${visible}"`);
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
    console.warn(`convert-ci-guide: p.${pageNumber}: no "y" before "${word}"`);
    return lines;
  }
  const repaired = [...lines];
  repaired[index] = lines[index].replace(bulletBefore, "$1•");
  return repaired;
}


// The table of contents lists every week with its lessons, or says it is an
// integration or evaluation week. It is the only reliable week → lessons map:
// page headers are sometimes wrong (tome 1 has pages headed "Leçon 59").
function readTableOfContents(pages) {
  const tocPage = pages.find((page) => /TABLE DES MATI[ÈE]RES/.test(page));
  const weeks = [];
  for (const line of tocPage.split("\n")) {
    const entry = line.match(/Semaine\s+(\d+)\s*:\s*(.*?)\s*\.{4,}/);
    if (!entry) continue;
    const label = entry[2].replace(/[.\s]+$/, "");
    const lessons = label.match(/Leçons?\s+(\d+)\s*-\s*(\d+)/);
    weeks.push({
      number: Number(entry[1]),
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
  /(?<![\p{L}\d])((?:semaine|jour|leçon)\d+|semaine|jour|leçon|tabitingol|int[ée]gration|ɓeto|tolno|boole|mooñ|natt|nattum|tolluwaay|a tokrand|a liiƥ o podel|yeregende|xencende|kafuñoomoo|tenbesumaŋo|ginhótir|nɓuuru ma nhotirre|ginɓuurur|gimbuurur|ginliigi bjete|ɓekɗoh|ambsoh|ɓees teembin|évaluation|de|niveau|\d+)(?![\p{L}\d])/giu;

function isHeaderLine(line) {
  return line.trim() !== "" && line.replace(HEADER_WORDS, "").trim() === "";
}

// The Balant tome 2 prints its footer over an older "CI - Wolof" one, which pdftotext
// splits into staggered fragments ("de l'enseignant(e)", "l'enseignant(e) CI", "CI -- Wolof",
// "Balant   21"); each fragment is dropped like the footer itself.
const OVERLAID_FOOTER_FRAGMENT =
  /^\s*(?:(?:de )?l.enseignant\(e\)(?: CI)?|CI -+ Wolof|Balant(?:\s+\d{1,3})?)\s*$/;

// It also leaves "Guide" and "Guide de" on lines of their own, sometimes beside the page
// number. Only for Balant: the other guides print a few such lines that are not footers.
const BALANT_FOOTER_FRAGMENT = /^\s*(?:\d{1,3}\s+)?Guide(?: de)?(?:\s+\d{1,3})?\s*$/;

function isFooterLine(line) {
  return (
    new RegExp(`Guide de l.enseignant\\(e\\) CI\\s*-\\s*${edition.language}`, "i").test(line) ||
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
    bodyLines: firstBodyLine === -1 ? [] : lines.slice(firstBodyLine).filter((line) => !isFooterLine(line)),
  };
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

const SESSION_HEADER = /^\s*(\S.*?)\s{3,}S[ée]ance\s*(\d+)\s*$/;
const HOMEWORK_HEADER = /^\s*Activités pour la maison\s*$/;
// Some pages write "ACTIVITÉ 4 :", hence the case-insensitive Unicode match.
// The Wolof guide opens its first Langage L1 sessions bilingually, its own words
// before a slash: "Jotaayu njàng mu jëkk / Activité 1   Dal / Acquisition   30 min"
// (a colon or a wide gap after the number; Sooninke's week 1 prints a single space,
// "Golli fana / Activité 1 Xaran fanan kitayu / Acquisition"). On such a line only the
// French half of the title is kept; elsewhere a slash belongs to the title
// ("minuscules / majuscules"). Mandinka puts its own word after "Activité" instead:
// "Activité / Baaroo 1 : Acquisition / Dundaa", where the French half comes first.
const ACTIVITY_LINE =
  /^\s*(?:[^/:]{1,40}\/\s*(?=Activit))?Activités?(?:\s*\/\s*Baaroo)?\s*(\d+)?(?:\s*:\s*|(?<=\d)\s{2,}|(?<=\/\s*Activité\s*\d+)\s+)(.+?)(?:\s{2,}(\d+)\s*min\b.*)?\s*$/iu;
const BILINGUAL_ACTIVITY_LINE = /^\s*[^/:]{1,40}\/\s*Activit/iu;
const LOCAL_WORD_AFTER_ACTIVITY = /^\s*Activités?\s*\/\s*Baaroo/iu;

function activityTitleOf(line, title) {
  if (BILINGUAL_ACTIVITY_LINE.test(line)) return title.split(/\s\/\s/).at(-1);
  if (LOCAL_WORD_AFTER_ACTIVITY.test(line)) return title.split(/\s\/\s/)[0];
  return title;
}

function disciplineOf(title, report, pageRef) {
  const key = matchingKey(title.replace(/[()]/g, ""));
  const alias = DISCIPLINE_ALIASES[key];
  if (alias) return alias;
  const known = DISCIPLINES.find((name) => key.startsWith(matchingKey(name)));
  if (known) return known;
  report.unknownDisciplines.push(`${pageRef}: "${title}"`);
  return normalizeText(title.split(/\s*:\s*/)[0]);
}

function startsWithDiscipline(text) {
  const key = matchingKey(text.replace(/[()]/g, ""));
  return key in DISCIPLINE_ALIASES || DISCIPLINES.some((name) => key.startsWith(matchingKey(name)));
}

// Weeks 6 and 7 Jour 5 print their review heading as "Lecture L1 : Révision" (no gap, no
// Séance number). Without this, its three activities fold into the session above it.
const REVIEW_HEADING = /^\s*(Lecture L[12]) : Révision\s*$/;

// A session opens with "<title>   Séance N", or, on review days, "<discipline>   Révision".
function readSessionHeader(line, report, pageRef) {
  const found = line.match(SESSION_HEADER);
  if (found) {
    const title = normalizeText(found[1].replace(/\(suite\)/i, ""));
    return { title, discipline: disciplineOf(title, report, pageRef), seance: Number(found[2]) };
  }
  const review = line.match(REVIEW_HEADING);
  if (review) return { title: normalizeText(line), discipline: review[1], seance: null };
  // Tome 1 of the Seereer guide writes "Poésie - Récitation L1" with a hyphen.
  const bareTitle = normalizeText(line).replace(/^(Poésie) - /, "$1 – ");
  if (bareTitle && DISCIPLINES.some((name) => matchingKey(name) === matchingKey(bareTitle))) {
    return { title: bareTitle, discipline: disciplineOf(bareTitle, report, pageRef), seance: null };
  }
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
  for (const line of lines) {
    const found = line.text.match(ACTIVITY_LINE);
    if (found) {
      activities.push({
        number: found[1] ? Number(found[1]) : null,
        title: normalizeText(activityTitleOf(line.text, found[2])),
        minutes: found[3] ? Number(found[3]) : null,
        lines: [],
      });
    } else if (activities.length) {
      activities.at(-1).lines.push(line);
    }
  }
  return activities;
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
const FIRST_EDITIONS = new Set(["pulaar", "wolof", "sereer"]);
const LANGUAGE_PAIR = FIRST_EDITIONS.has(editionName)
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
const REFERS_BACK = /(?:E suit|En suivant) (?:la|les) démarches? /;

// "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition et Consolidation, …"
// "E suit la démarche pour la leçon de Langage L2 : Révision avec le contenu suivant"
const LANGAGE_REFERENCE =
  /(?:E suit|En suivant) (?:la|les) démarches? (?:pour|de) (?:la|les) leçons? de (Langage L[12])\s*(?:,\s*Activités?\s*:|:)\s*(.+?)(?:,|\.|\s+en se r|\s+avec|$)/gi;
const ANY_REFERENCE = /(?:E suit|En suivant) (?:la|les) démarches? (.{0,120})/g;

// The other ways the guide refers back, and where each routine is first told in
// full. The Wolof guide titles its first écriture interactive in Wolof ("Mbindum mbooloo"); the
// Seereer guide re-tells it in week 20 as "A pind no leng"; the later editions tell it under
// their own L1 title (Sooninke "Kafon safande", Mandinka "Jamaa safeeroo", Balant "Ginsafi
// fnbúŋ", Saafi-Saafi "Minsin yakak"). `refers` is matched against the words after "la démarche"; `toldIn`
// against the session title (`discipline`) and the activity title (`activity`;
// empty means the whole session is the telling).
const ROUTINE_TABLE = [
  { refers: /^pour l'apprentissage de lettres/i, name: "Apprentissage de lettres", toldIn: { discipline: "^Lecture L1", activity: "apprentissage de nouvelles lettres" } },
  { refers: /^pour la leçon d'écriture/i, name: "Écriture", toldIn: { discipline: "^Écriture", activity: "^écriture$" } },
  { refers: /^pour dicter les mots/i, name: "Dictée de mots", toldIn: { discipline: "^Lecture L1", activity: "^dictée$" } },
  { refers: /^pour la construction et lecture de mots/i, name: "Construction et lecture de mots", toldIn: { discipline: "^Lecture L1", activity: "construction et lecture de mots?" } },
  { refers: /^pour la lecture de petits textes/i, name: "Lecture et compréhension de petits textes", toldIn: { discipline: "^Lecture L1", activity: "petits textes" } },
  { refers: /^pour la dictée à l'adulte/i, name: "Dictée à l'adulte", toldIn: { discipline: "^Production", activity: "dictée à l'adulte" } },
  // Weeks 1–7 remediate the alphabet; from week 9 on it is the combinatoire one that is referred back to.
  { refers: /^pour la remédiation systématique/i, name: "Remédiation systématique", toldIn: { discipline: "^Lecture L1", activity: "remédiation systématique", fromWeek: 9 } },
  // Same for targeted remediation: weeks 2–7 only list the alphabet steps; week 9 tells the five phases later weeks refer back to.
  { refers: /^pour la remédiation ciblée/i, name: "Remédiation ciblée", toldIn: { discipline: "^Lecture L1", activity: "remédiation ciblée", fromWeek: 9 } },
  { refers: /^pour la compréhension à l'audition \(L1\)/i, name: "Compréhension à l'audition (L1)", toldIn: { discipline: "", activity: "compréhension à l'audition \\(?L1" } },
  { refers: /^pour la compréhension à l'audition \(L2\)/i, name: "Compréhension à l'audition (L2)", toldIn: { discipline: "", activity: "compréhension à l'audition \\(?L2" } },
  { refers: /^pour (?:la leçon de |la )?récitation L1/i, name: "Récitation L1", toldIn: { discipline: "^Poésie – Récitation(?! L2)", activity: "" } },
  { refers: /^pour (?:la leçon de |la )?récitation L2/i, name: "Récitation L2", toldIn: { discipline: "^Poésie – Récitation L2", activity: "" } },
  { refers: /^pour l'Activité de chanter des comptines/i, name: "Chanter des comptines", toldIn: { discipline: "^Lecture L1", activity: "comptines" } },
  { refers: /^Je fais [–-] Nous faisons [–-] Tu fais, E fait repérer/i, name: "Repérer des syllabes identiques et différentes", toldIn: { discipline: "^Lecture L1", activity: "repérer des syllabes" }, stepOf: SOUND_STEP("E fait repérer") },
  { refers: /^Je fais [–-] Nous faisons [–-] Tu fais, E fait manipuler/i, name: "Manipuler des syllabes", toldIn: { discipline: "^Lecture L1", activity: "^manipuler des syllabes" }, stepOf: SOUND_STEP("E fait manipuler(?! des phonèmes)") },
  { refers: /écriture interactive/i, name: "Écriture interactive", toldIn: { discipline: "^Production", activity: "écriture interactive|mbindum mbooloo|^a pind no leng|^kafon safande|jamaa safeeroo|^ginsafi fnbúŋ|^minsin yakak" } },
  { refers: /production individuelle/i, name: "Production individuelle", toldIn: { discipline: "^Production", activity: "production individuelle" } },

  // Activities the guide never refers back to, but tells in full once and then
  // writes again as step titles and that week's letters or text only. `week`
  // pins the telling. `stepOf` also links a session that lists the routine as one
  // of its steps: weeks 2–7 remediate the alphabet as "Étape 1 : Chanson de
  // l'alphabet, Étape 2 : Identification de lettres avec des étiquettes, …".
  { refers: null, name: "Chanson de l'alphabet", toldIn: { discipline: "^Lecture L1", activity: "^chanson de l'alphabet", week: 1, days: [1, 3, 5] } },
  { refers: null, name: "Chanson de l'alphabet (remédiation)", toldIn: { discipline: "^Lecture L1", activity: "^chanson de l'alphabet", week: 1, days: [2, 4] }, stepOf: { activity: "^remédiation", toWeek: 8, step: "Chanson de l'alphabet" } },
  { refers: null, name: "Révision des lettres", toldIn: { discipline: "^Lecture L1", activity: "^révision des lettres", week: 1 } },
  { refers: null, name: "Identification de lettres dans son prénom", toldIn: { discipline: "^Lecture L1", activity: "^identification de lettres dans son prénom", week: 1 } },
  { refers: null, name: "Présentation des nouvelles lettres", toldIn: { discipline: "^Lecture L1", activity: "^présentation des nouvelles lettres", week: 1 } },
  { refers: null, name: "Identification de lettres avec des étiquettes", toldIn: { discipline: "^Lecture L1", activity: "^identification de lettres avec des étiquettes", week: 1 }, stepOf: { activity: "^remédiation", toWeek: 8, step: "Identification de lettres avec des étiquettes" } },
  { refers: null, name: "Identification des composantes sonores", toldIn: { discipline: "^Lecture L1", activity: "^identification des composantes sonores", week: 1 }, stepOf: SOUND_STEP(/compter (?:les|des) syllabes/) },
  { refers: null, name: "L'outil de classe", toldIn: { discipline: "^Lecture L1", activity: "^l'organisation d'un livre$|^l'outil de classe", week: 1, toWeek: 4 } },
  { refers: null, name: "Révision avec évaluation formative", toldIn: { discipline: "^Lecture L1", activity: "^révision avec évaluation formative", week: 9 } },
  // Later sessions under this heading say "E suit la démarche pour dicter les mots suivants…
  // E note ceux qui ont des lacunes": the evaluation dictation, not the plain one. The
  // heading names the routine, so it wins over the phrase (`takesOverFrom`).
  { refers: null, name: "Dictée avec évaluation formative", toldIn: { discipline: "^Lecture L1", activity: "^dictée avec évaluation formative", week: 9 }, takesOverFrom: "Dictée de mots" },
  { refers: null, name: "Développement de la fluidité", toldIn: { discipline: "^Lecture L1", activity: "^développement de la fluidité", week: 15 } },
  { refers: null, name: "Graphisme : tracer des formes", toldIn: { discipline: "^Graphisme", activity: "^tracer des ", week: 2 }, linkBy: { discipline: "^Graphisme", activity: "tracer" } },
];

// Step 3 of an alphabet remediation is always titled "Identification des composantes
// sonores" but teaches that week's skill, named in its first line: "E fait repérer…",
// "E fait manipuler…", "E fait (identifier et) compter des syllabes…". Each is linked to
// the routine for that skill; the skills no routine tells (attaque/rime, phonemes —
// Wolof week 7 says "E fait manipuler des phonèmes") are not.
function SOUND_STEP(says) {
  return { activity: "^remédiation", toWeek: 8, step: "Identification des composantes sonores", says };
}

// What the experts should know about a routine's telling, printed in the report.
// Some notes hold for one edition's printing only (the Wolof p.6 table is aligned).
const EDITION_ROUTINE_NOTES = {
  // Written against the Pulaar guide's pages.
  pulaar: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (the cover, the back); weeks 2–4 take the class " +
      "book further page by page and list only their step titles. They are linked for the method, not the pages. " +
      "Weeks 5 and 6 sessions under the same heading teach something else and are not linked.",
    "Chanson de l'alphabet":
      "Told twice in week 1: learning the song (Jour 1, used for Jours 1, 3 and 5) and reworking it " +
      "(Jour 2, \"Chanson de l'alphabet (remédiation)\", used for Jours 2 and 4 and for step 1 of every " +
      "alphabet remediation in weeks 2–7). Both descriptions open on week 1's letters and page, which a " +
      "generator should replace with the session's own.",
    "Identification des composantes sonores":
      "Step 3 of an alphabet remediation keeps this title every week but teaches that week's skill. It is " +
      "linked here only when it counts syllables; to \"Repérer…\" or \"Manipuler des syllabes\" when it says " +
      "so; and to nothing when it segments onset and rhyme, blends or locates phonemes (weeks 5–7), " +
      "which no routine tells.",
    "Chanter des comptines":
      "Not linked: week 6 Jour 4 prints \"[Comptine du jour …]\" under a misprinted heading (\"Tracer des " +
      "combinaisons lignes fermées/ouvertes\"). Weeks 5 and 7 Jour 3 hold alphabet activities inside the " +
      "Langage L1 session (their \"Lecture L1\" heading has no Séance number), so they are not linked either.",
    "Graphisme : tracer des formes":
      "The name is ours. The guide tells the method once, as \"Tracer des ronds\" (week 2); every later " +
      "\"Tracer des …\" session is a title only.",
    "Développement de la fluidité":
      "Week 9 tells it too, but under no title; the week 15 telling is used.",
    "Langage L1 – Acquisition":
      "On p.7 the guide prints each step name one row above the text it names (the first row is headed " +
      "\"Daawe/ Étapes\" and holds the phonétique préventive; \"Explication des structures\" holds the " +
      "conjugation that the next row repeats). Quoted as printed, for the experts to realign.",
  },
  // From a review of every Wolof link made by title (2026-12-09).
  wolof: {
    "Apprentissage de lettres":
      "Told from the vowel lesson a–aa–à (T1 p.122), which has no syllable step; the consonant lessons " +
      "after it also build and read syllables (the l–ll \"(suite)\" on T1 p.123–124 tells that part). " +
      "T2 p.86–87 is headed \"Apprentissage de nouvelles lettres (suite)\" but builds and reads words with " +
      "y–yy, i.e. Construction et lecture de mots. In week 18, T2 p.65 (Construction et lecture de mots) " +
      "refers back to this routine by mistake.",
    "Chanson de l'alphabet (remédiation)":
      "Opens with \"Préparation : divers journaux…\", which belongs to \"Différents écrits de " +
      "l'environnement\" on T1 p.17.",
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\"; weeks 2–4 list their own steps (first and last " +
      "page, sentence, word) and are linked for the method only. T1 p.64 (week 4: counting the spaces and " +
      "the words of a sentence) teaches something else.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "two sessions (a path on the slate, T1 p.102; lines traced with a ruler, T1 p.105) fit it loosely. " +
      "Week 4's \"Tracer des ponts\" (T1 p.67) is not linked: no heading separates it from the listening " +
      "session after it, so its node holds both.",
    "Langage L2 – Consolidation":
      "Weeks 16, 22 and 23 (T2 p.41, 126, 139) print \"E suit la démarche pour la lecture de petits textes\" " +
      "under a Langage L2 Consolidation and Exploitation heading: a misprint. They are linked to this " +
      "routine by their heading, and wrongly to \"Lecture et compréhension de petits textes\" by the sentence.",
    "Remédiation ciblée":
      "In week 18, T2 p.75 refers back to \"remédiation systématique\" under a Remédiation ciblée heading; " +
      "the experts should say which is meant. T2 p.72 (Compréhension à l'audition L2) refers back to the " +
      "Langage L2 acquisition by mistake.",
  },
  // From a review of every Seereer link made by title (2026-12-09): 205 right, 18 partly, 1 wrong.
  sereer: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27); weeks 2–4 take the class book further " +
      "(first and last page, T1 p.39; cover, pages, pictures and text, p.45; first and last sentence, p.58; " +
      "first and last word, p.71) and are linked for the method only. T1 p.65 (week 4: counting the spaces " +
      "and the words of a sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the u–uu lesson (T1 p.122), which only presents and reads the letter; the lessons after it " +
      "also build and read syllables (the n \"(suite)\" on T1 p.123–124 tells that part). Four \"(suite)\" " +
      "sessions present a new letter but refer back to \"construction et lecture de mots\" (T2 p.37 j, p.50 mb, " +
      "p.62 c, p.111 nj), so they are not linked here; T2 p.63 (Construction et lecture de mots) refers back " +
      "to this routine by mistake.",
    "Dictée à l'adulte":
      "The L1 production sessions of weeks 16–18 and 21 refer back to \"la dictée à l'adulte\" (the Wolof " +
      "guide says écriture interactive there) and are linked as the guide says. T2 p.13–14 (week 15, \"Dictée " +
      "à l'adulte L1 et écriture interactive\") and T2 p.100–101 (week 20, L2) have the pupils write on the " +
      "board, which is the écriture interactive method, and so do T2 p.50, p.63 and p.111 (\"A pind ndokir\", " +
      "\"a pind mbokatoor\": the pupils write on the board); T2 p.37 has the teacher write, as the guide says. " +
      "T2 p.116 is headed \"Écriture interactive\" but has the pupils dictate to the teacher. T1 p.163 is headed " +
      "\"Dictée à l'adulte L1\" but refers back to \"production individuelle (voir fiche)\".",
    "Écriture interactive":
      "Told again in full in week 20 as \"A pind no leng\" (T2 p.86–88), and linked by that title.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "two sessions (a path on the slate, T1 p.102; ruled lines traced with a ruler, T1 p.105) fit it loosely. " +
      "Week 4's \"Tracer des ponts\" (T1 p.67) runs on into the listening session after it, whose heading is " +
      "missing, so its node holds both.",
    "Langage L2 – Consolidation":
      "Week 22, T2 p.126 prints \"E suit la démarche pour la lecture de petits textes\" under a Langage L2 " +
      "Consolidation and Exploitation heading: a misprint (its Exploitation is not linked). Week 20 Jour 4 (T2 p.104) prints the same two " +
      "activities with no session heading, so they sit inside the Lecture L1 session before them.",
    "Langage L1 – Acquisition":
      "Week 17, T2 p.48 prints a Langage L1 session's contents with no activity heading and no \"E suit la " +
      "démarche\", so it is not linked. T2 p.54 (\"A LAYOOƬ\", Langage L1 contents) refers back to Langage L2 " +
      "by mistake.",
    "Récitation L2":
      "T1 p.86 and p.112 head a session \"Récitation L1\", with a Seereer poem, and refer back to the Récitation " +
      "L2 démarche. The other way round, six sessions headed and referred back as Récitation L1 hold a French " +
      "poem (T1 p.166, p.192; T2 p.40, p.66, p.114, p.140): the weeks alternate Seereer and French poems.",
    // From a review of every Seereer routine against its pages (2026-12-09).
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): the pupils " +
      "are told to read sentences and letter grids. The second telling (T1 p.21) has the right step: go to " +
      "page 10, touch each letter and sing. Both descriptions open on week 1's letters and page, which a " +
      "generator should replace with the session's own.",
    "Manipuler des syllabes":
      "The activity's heading wraps onto a second line (\"…(ajouter/supprimer une syllabe dans un mot " +
      "donné)\"), whose end opens the intro. Its Je fais / Nous faisons / Tu fais grid (T1 p.44–45) is kept " +
      "as laid out, and where two columns touch a line runs across them: read the examples off the page.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.146–147), with the same two steps; the week 15 telling (T2 p.33) " +
      "is used.",
  },
  // From reviews of the four 2026-12-09 editions against their pages (each about 220
  // links by title: Sooninke 214 right / 8 partly / 1 wrong, Mandinka 208 / 8 / 2,
  // Balant 211 / 9 / 1, Saafi-Saafi 203 / 14 / 3).
  soninke: {
    "Langage L1 – Acquisition":
      "Told in week 1 (T1 p.6–8) under a heading with no colon (\"Golli fana / Activité 1 Xaran fanan kitayu / " +
      "Acquisition\"). In this edition its table also holds the consolidation (Fixation des notions, a second " +
      "Production de dialogues).",
    "Langage L1 – Consolidation":
      "The L1 sessions headed \"Acquisition et Consolidation\" (T2 p.6–8, p.81–83) hold the consolidation in their " +
      "own table; this routine only adds the French examples of the Langage L2 telling.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens on reading " +
      "sentences \"sous le mouton\" and ends on reading letters. The second telling (T1 p.21) has the right step: go " +
      "to page 10, touch each letter and sing. Both open on week 1's letters and page.",
    "Chanson de l'alphabet (remédiation)":
      "Opens with \"Préparation : Divers journaux…\", which belongs to \"Différents écrits de l'environnement\" on T1 p.17.",
    "Révision des lettres":
      "Its one step is printed \"Étape 1 : Oralisation de toute la chanson\" (T1 p.21) but has the pupils point at, " +
      "name and underline the letter.",
    "Récitation L1":
      "Step 3 (\"xaraŋŋe / Apprentissage\") is empty: on T1 p.30 its label sits halfway down the rows, so the reciting " +
      "rows went to step 2 (Compréhension). Read step 2's last six lines as step 3.",
    "Récitation L2":
      "T1 p.87 and p.113 head a session \"Récitation L1\", with a Sooninke poem, and refer back to Récitation L2; " +
      "T2 p.115 heads one \"Récitation L2\", with a French poem, and refers back to L1.",
    "Apprentissage de lettres":
      "Told from the vowel lesson a–aa (T1 p.122–123), which has no syllable step; the f \"(suite)\" on T1 p.124–125 " +
      "tells that part.",
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.59, p.72) and are linked for the method only. T1 p.66 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Graphisme : tracer des formes":
      "The name is ours: told once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two sessions (a path on the " +
      "slate, T1 p.103; ruled lines, T1 p.106) fit it loosely.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.147–148), with the same two steps; the week 15 telling (T2 p.33–34) is used.",
    "Remédiation ciblée":
      "T1 p.146 prints the same teacher's role for Entraînement/Renforcement and for Évaluation de l'effet.",
  },
  mandinka: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.59, p.72) and are linked for the method only. T1 p.66 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the vowel lesson o–oo (T1 p.123), which has no syllable step; the t \"(suite)\" on T1 p.124–125 tells " +
      "that part. T2 p.84–85 (week 20) is headed \"Apprentissage de nouvelles lettres (suite)\" but builds and reads " +
      "words with h, i.e. Construction et lecture de mots.",
    "Construction et lecture de mots":
      "T2 p.38, p.51 and p.64 refer back to \"l'apprentissage de lettres\", and T2 p.122 to the Langage L1 " +
      "Exploitation (week 22 Jour 1 prints no Exploitation session); linked as the guide says. T2 p.25–26 announces " +
      "« ó et óo » and models « paanoo » while it builds words with p – pp.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): the pupils are told " +
      "to read sentences under the sheep. The second telling (T1 p.21) has the right step: go to page 10, touch each " +
      "letter and sing. Both open on week 1's letters and page.",
    "Écriture":
      "Teaches o, oo and t (T1 p.134), but its objectivation says \"(Écrire a et l)\" and its last line \"E répète la " +
      "même procédure avec totoo\": both misprints.",
    "Écriture interactive":
      "Told in week 15 by the Production d'écrits L1 session \"MIIRAKUU SAFEE : jamaa safeeroo\" (T2 p.12–14); later " +
      "weeks refer back under \"Jamaa safeeroo\" or \"Kunkiliŋ safeeroo\" (individual writing, T2 p.85, p.109). In " +
      "step 6 the words to learn (koleyaa, sotoo, lopitaanoo, ñaato) are not in the dictated text (« N na, konkoo be " +
      "n na »), as printed (T2 p.14). T2 p.122 and p.135 still carry an editor's note, \"insérer la fiche allégée\".",
    "Dictée à l'adulte":
      "T2 p.26–27 (week 15, L2) is headed \"Production d'écrits : Écriture interactive\" but is a Dictée à l'adulte L2 " +
      "(the teacher writes), and is linked here. T1 p.163 is headed \"Dictée à l'adulte L1\" but refers back to " +
      "\"production individuelle (voir fiche)\".",
    "Récitation L1":
      "Weeks 15 and 20 tell a Mandinka poem in full under \"Poésie – Récitation\" (T2 p.21–22, p.92–93) with the " +
      "five-step L2 table; linked here by language. T1 p.87 and p.113 head a session \"Récitation L1\", with a " +
      "Mandinka poem, but refer back to the Récitation L2 démarche. T1 p.192 is headed and referred back as L1 but " +
      "holds the French poem « Mon école ».",
    "Récitation L2":
      "First told in week 9 (T1 p.135–136); weeks 2–7 refer back to it before that (T1 p.46, 73, 100). T1 p.153 is " +
      "headed \"Poésie – Récitation L2\" but runs Récitation L1 with a Mandinka poem; T2 p.41 and p.67 are headed " +
      "\"Poésie – Récitation L1\" but run Récitation L2 with a French poem.",
    "Langage L1 – Exploitation":
      "Week 9 writes it out again (T1 p.124) under a heading in Mandinka only, \"Baara 2 ŋo : Taamandiroo\", so that " +
      "session is not linked.",
    "Langage L1 – Acquisition":
      "Week 18, T2 p.62 prints a Langage L1 session's contents with no activity and no \"E suit la démarche\", so it " +
      "is not linked. T2 p.55 (\"DIYAAMUÑAA\", week 17) refers back to Langage L2 by mistake.",
    "Compréhension à l'audition (L2)":
      "T2 p.70 (week 18) refers back to the Langage L2 acquisition by mistake.",
    "Remédiation ciblée":
      "T2 p.73 (week 18) refers back to \"remédiation systématique\" under a Remédiation ciblée heading; T2 p.54 " +
      "(week 17) is headed Remédiation ciblée but runs a Remédiation systématique.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "\"Tracer un chemin sur son ardoise\" (T1 p.103) fits it loosely; T1 p.106 and p.108 are not linked.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.146–147), under no activity heading; the week 15 telling (T2 p.34–35) is used.",
  },
  balant: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 list their own steps (T1 p.39, p.45, " +
      "p.58, p.71) and are linked for the method only. T1 p.64 (counting the spaces and the words of a sentence) " +
      "teaches something else.",
    "Apprentissage de lettres":
      "Told from the i–ii lesson (T1 p.122), which has no syllable step and says \"E pointe a et A\" for i; the b " +
      "lesson (T1 p.134–136) tells the syllable part. T2 p.65 (Construction et lecture de mots) refers back to this " +
      "routine by mistake.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens on reading " +
      "sentences \"sous le mouton\". The second telling (T1 p.21) has the right step. Both open on week 1's letters " +
      "and page.",
    "Langage L1 – Acquisition":
      "Words printed in colour inside the table cells come out of place: step 1 (T1 p.6) reads \"mots ng contenant " +
      "[ ] en position médiane anguunti reeng ( )…\" for \"[ng] en position médiane (anguunti), finale (reeng)…\", " +
      "and step 9 (T1 p.8) \"faire Wóyde utiliser « »\"; read them off the page. T1 p.188 (a Langage L2 session) " +
      "refers back to this routine by mistake; T2 p.63 prints Langage L1 contents with no activity heading and no " +
      "\"E suit la démarche\", so it is not linked.",
    "Dictée à l'adulte":
      "Step 5 (T1 p.32) has its coloured words out of place (\"Raani Fait montrer le mot ciblé (ex. )\"); read it off " +
      "the page.",
    "Langage L2 – Acquisition":
      "Three sessions refer back to it by mistake: T1 p.191 (headed Langage L1), T2 p.56 (headed \"Fnsaante\", " +
      "\"Acquisition et Consolidation\") and T2 p.72–73 (Compréhension à l'audition L2). The retellings on T2 p.17 " +
      "and p.90 say \"structures étudiées en wolof\".",
    "Langage L1 – Exploitation":
      "T2 p.102 (Langage L2, Activité 1 : Acquisition) refers back to this routine by mistake.",
    "Langage L2 – Consolidation":
      "Weeks 16, 22 and 23 (T2 p.41, 127, 140) print \"E suit la démarche pour la lecture de petits textes\" under a " +
      "Langage L2 Consolidation and Exploitation heading: a misprint. They are linked to this routine by their " +
      "heading, and wrongly to \"Lecture et compréhension de petits textes\" by the sentence.",
    "Remédiation ciblée":
      "T2 p.55 (week 17 Jour 2) is headed \"Remédiation ciblée\" but is the day's remédiation systématique; T2 p.75 " +
      "(week 18 Jour 4) is headed Remédiation ciblée and refers back to \"remédiation systématique\". Both are linked " +
      "to Remédiation systématique, as their sentence says.",
    "Récitation L2":
      "Told only in week 9 (T1 p.132–133); weeks 2–7 already refer back to it (T1 p.46, 72, 99). T1 p.112 is headed " +
      "Récitation L1 (Balant poem) but refers back to Récitation L2; T1 p.150 is headed Récitation L2 (Balant poem) " +
      "but refers back to Récitation L1.",
    "Récitation L1":
      "T2 p.69 (week 18) is headed and referred back as Récitation L1 but holds the French poem \"A toi ma sœur\" of " +
      "week 16. T2 p.24 (week 15) has a Wolof activity title, « Tëralinu njàng mi/doxalin », and opens on a Révision " +
      "step, as the L2 method does.",
    "Écriture interactive":
      "Told under \"Ginsafi fnbúŋ\" (T2 p.14–16). Its example words (gdímbaaya; armuwaar, mtaande, btuur, ordinatóor) " +
      "are not in the dictated text (\"Nna, ngí ngi gul\"). Weeks 20–21 (T2 p.88, 112) title the activity in Wolof, " +
      "« Mbindum mbooloo ».",
    "Écriture":
      "The first telling (T1 p.131) teaches i–ii but announces « a » et « l » and mimes \"la lettre a\"; Dictée de " +
      "mots (T1 p.127–128) likewise ends on \"Écrire la lettre a\". Left over from another edition.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two " +
      "sessions (T1 p.102, p.105) fit it loosely. Week 4's \"Tracer des ponts\" (T1 p.67) runs on into the listening " +
      "session after it, whose heading is missing, so its node holds both.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.143–144, under no activity heading), with the same two steps; the week 15 " +
      "telling (T2 p.35–36) is used.",
  },
  saafi: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.58, p.71) and are linked for the method only. T1 p.64 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the vowel lesson a (T1 p.122; its \"(suite)\" on p.123 only reads the letter), which has no syllable " +
      "step; the lessons after it build and read syllables (ɗ T1 p.134–135; t T2 p.10–11; e p.24–26; l–g p.83–84; " +
      "nd–p p.95–97). Two \"(suite)\" sessions linked here by title build and read words, i.e. Construction et " +
      "lecture de mots (T2 p.12–13 t; p.85–86 l–g). T2 p.64 (week 18) refers back to this routine by mistake.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens \"Nous allons " +
      "lire des phrases…\" and the pupils read letters. The second telling (T1 p.21) has the right step: go to page " +
      "10, touch each letter and sing.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.143–144), with the same two steps; the week 15 telling (T2 p.34–35) is used.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two " +
      "sessions (a path on the slate, T1 p.102; lines traced with a ruler, p.105) fit it loosely.",
    "Langage L2 – Acquisition":
      "The telling (T1 p.14, again p.127) has the pupils compare structures \"en wolof et en français\": the Wolof " +
      "guide's wording; read L1.",
    "Langage L1 – Acquisition":
      "Wrong back-references: T1 p.187 (a Langage L2 session → Langage L1), T1 p.190 (Langage L1 → Langage L2), T2 " +
      "p.55 (Langage L1 → Langage L2), T2 p.100 (Langage L2 Acquisition → \"Langage L1, Activité : Exploitation\"). " +
      "Week 18, T2 p.62 prints Langage L1 contents with no activity heading and no démarche, so it is not linked.",
    "Langage L2 – Consolidation":
      "Weeks 16 and 22 (T2 p.40, p.125) print \"E suit la démarche pour la lecture de petits textes\" under a Langage " +
      "L2 Consolidation and Exploitation heading: a misprint. They are linked here by the heading, and wrongly to " +
      "\"Lecture et compréhension de petits textes\" by the sentence. Week 15 Jour 4 (T2 p.29–33) prints no " +
      "Consolidation or Exploitation.",
    "Compréhension à l'audition (L2)":
      "T2 p.71 (week 18) refers back to the Langage L2 acquisition by mistake.",
    "Remédiation ciblée":
      "T2 p.74 (week 18) refers back to \"remédiation systématique\" under a Remédiation ciblée heading.",
    "Récitation L2":
      "Told only in week 9 (T1 p.132–133), but weeks 2, 4 and 6 (T1 p.46, 72, 99) already refer back to it. T1 p.112 " +
      "is headed Récitation L1, with a Saafi-Saafi poem, but refers back to the Récitation L2 démarche. T1 p.150 is " +
      "headed L2, with a Saafi-Saafi poem, and refers back to L1. T2 p.68 is headed and referred back as Récitation " +
      "L1 but holds a French poem (\"A toi ma sœur\", week 16's L2 poem).",
    "Écriture interactive":
      "Told under the Saafi-Saafi title \"minsin yakak\" (T2 p.13–15), the words Tome 1 uses for the dictée à " +
      "l'adulte. Step 6 targets words (holaaɗi, ros, nungi, neɓsuu) that are not in the dictated text (\"Yaay, ŋ " +
      "adkiɗ !\"). T2 p.38 (week 16) titles the session in Wolof (\"Mbindum mbooloo\").",
  },
};
// Misprints in an edition's pages that the converter keeps as printed (a wrong heading, a
// heading printed late or not at all), for the experts. Printed in the report only when an
// edition has some.
const EDITION_PAGE_NOTES = {
  // From a review of the Seereer graph's structure against the guide (2026-12-09).
  sereer: [
    "T1 p.39 (week 2 Jour 2) prints a \"Graphisme Séance 2\" heading with nothing under it; no session is made for it.",
    "T1 p.81–82 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's " +
      "Compréhension à l'audition (L1); it is kept under its printed title.",
    "T1 p.117: the objectif spécifique's example is Wolof (\"Fan la … nekk ? Ana … ?\"), kept as printed.",
    "T2 p.28 (week 15 Jour 4) and p.64 (week 18 Jour 2) are headed \"Langage L1\" but hold a Langage L2 " +
      "session (Phonétique préventive L2, Vocabulaire L2, the Langage L2 démarche).",
    "T2 p.62–63 (week 18 Jour 1): the \"Lecture L1 Séance 3\" heading is printed after the presentation of " +
      "the letter c, so that activity sits inside the Langage L1 session above it and is not aligned to the " +
      "letter objective.",
  ],
  // From the 2026-12-09 reviews of the four new editions.
  soninke: [
    "T1 p.52 (week 3 Jour 2): the remediation's Chanson de l'alphabet prints week 2's letters (f g h i j).",
    "T1 p.93 (week 6 Jour 2): the remediation's \"Chanson de l'alphabet\" step prints \"[Comptine du jour…]\".",
    "T1 p.82–83 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's Compréhension " +
      "à l'audition (L1); it is kept under its printed title.",
    "T1 p.164 (week 11 Jour 1) is headed \"Dictée à l'adulte L1\" but refers back to \"production individuelle (voir fiche)\".",
    "T2 p.40 (week 16 Jour 2): the remediation is printed \"Activité Remédiation systématique…\" (no colon) under a " +
      "bare \"Lecture L1\" heading, so it is not linked; the Récitation L2 after it is headed \"Activité : Écriture\".",
    "T2 p.43 (week 16 Jour 4) prints a Langage L2 session's contents with no activity heading and no \"E suit la " +
      "démarche\", so it is not linked.",
    "T2 p.48–50 (week 17 Jour 1): the \"Lecture L1 Séance 2\" heading is missing, so the Révision and the j–jj " +
      "letter lesson sit inside the Compréhension à l'audition session.",
    "T2 p.54, p.121 and p.128 print the remediation activity with no Lecture L1 séance heading, so it sits inside " +
      "the Écriture session.",
    "T2 p.102 (week 20 Jour 4) opens on \"Langage L1/L2 … Exploitation\" referring to Langage L1, where the day's " +
      "Langage L2 Acquisition belongs; on p.104 the Langage L2 Consolidation and Exploitation have no session heading " +
      "and sit inside the Lecture L1 session.",
    "T2 p.13 and p.26 word Palier 3 differently (\"de deux phrases … en soninké et en français\" / \"d'une à deux phrases\").",
  ],
  mandinka: [
    "T1 p.82–83 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's Compréhension " +
      "à l'audition (L1); it is kept under its printed title.",
    "T1 p.129 (week 9 Jour 2) prints the Contenus L1/L2 table above the \"Langage L2 Séance 1\" heading; the table " +
      "is kept as a session of its own, titled Langage L2.",
    "T2 p.49–50 (week 17 Jour 1): the \"Langage L1\" heading sits over the Compréhension à l'audition (L1), and the " +
      "Langage L1 Acquisition sits inside the \"Lecture L1 Séance 2\" session with the letter activities.",
    "T2 p.65 (week 18 Jour 2) is headed \"Langage L1\" but holds a Langage L2 session; the next session takes its " +
      "title from a stray line, \"Compréhension à l'audition (L2)\", but holds Révision, Dictée and Vocabulaire.",
    "T2 p.81 (week 20 Jour 1) prints no session heading over the Compréhension à l'audition (L1), so it sits inside " +
      "the Langage L1 session before it.",
    "T2 p.100–101 (week 20 Jour 4): the Langage L2 Consolidation and Exploitation are printed with no session " +
      "heading, inside the Lecture L1 session before them.",
    "T2 p.122 (week 22 Jour 1) prints no Langage L1 Exploitation session; its \"E suit la démarche\" line sits under " +
      "Construction et lecture de mots.",
    "The Production d'écrits Palier 3 is printed cut short on T2 p.12 (L1) and in full on T2 p.26 (L2): it is the same Palier.",
  ],
  balant: [
    "T1 p.146–147 (week 10 Jour 1) prints \"Activité 4 : Construction et lecture de mots\" with no Lecture L1 " +
      "heading, so it sits inside the Langage L1 Exploitation session above it and is not linked to its routine.",
    "T2 p.56 (week 17 Jour 3) and p.70 (week 18 Jour 3) head the Langage L1 session \"Fnsaante\" (the Balant name); " +
      "kept as printed.",
    "T2 p.66 (week 18 Jour 2) is headed \"Langage L1\" but holds the Langage L2 session; under the next heading a " +
      "stray \"Compréhension à l'audition (L2)\" line titles the Révision / Dictée / Vocabulaire session.",
    "Tome 2 is printed over the Wolof edition: the footer reads \"CI - Wolof\" under \"Balant\", and five Paliers " +
      "(T2 p.6, 23, 25, 95, 97) say \"en wolof (L1)\"; kept as printed.",
    "T2 p.14 prints Palier 3 of Production d'écrits cut short; T2 p.28 has the full wording.",
  ],
  saafi: [
    "T1 p.40, 48, 61 head the Langage L1 session \"woyohaaɗ\"; T2 p.55 and p.69 head it \"Waxin\" (the Wolof word). " +
      "Kept as printed.",
    "T1 p.67–68 (week 4 Jour 3): no heading separates \"Tracer des ponts\" from the Compréhension à l'audition (L1) " +
      "after it, so the Graphisme session holds the listening session.",
    "T1 p.117, 124 and 134 (week 9): the Palier 2 says \"en wolof et en français\", kept as printed.",
    "T1 p.147 (week 10 Jour 1): \"Activité 4 : Construction et lecture de mots\" has no Lecture L1 heading, so it " +
      "sits inside the Langage L1 session before it and is not linked to its routine.",
    "T1 p.197 (week 14, Intégration): the footer reads \"CI - Wolof\".",
    "T2 p.54 (week 17 Jour 2) is headed \"Lecture L1 : Remédiation ciblée\" but runs the Jour 2 remédiation " +
      "systématique sur la combinatoire.",
    "T2 p.65 (week 18 Jour 2) is headed \"Langage L1\" but holds a Langage L2 session; below it, a stray " +
      "\"Compréhension à l'audition (L2)\" line titles the session holding Révision, Dictée and Vocabulaire.",
    "T2 p.138 (week 23 Jour 2) prints the Consolidation and Exploitation headings with nothing under them; a " +
      "sentence hidden behind the heading band (\"E suit la démarche pour la lecture de petits textes\") is read " +
      "into the session's text, interleaved with the heading.",
    "Production d'écrits Palier 3 is printed in two wordings: shorter for L1 (T2 p.13), with \"relative à " +
      "l'expression de besoins, de goûts et de préférences\" for L2 (T2 p.27).",
  ],
};

const ROUTINE_NOTES = {
  ...EDITION_ROUTINE_NOTES[editionName],
  "Langage L1 – Consolidation":
    "The guide never tells it for Langage L1; the Langage L2 telling, which has the same steps, is used.",
  "Production individuelle":
    "The guide says \"(voir fiche)\": the script is on a separate sheet that is not in the guide.",
  "Dictée avec évaluation formative":
    "The later day-5 sessions under this heading say \"E suit la démarche pour dicter les mots suivants\" " +
    "and then \"E note ceux qui ont des lacunes\". They are linked to this routine by their heading, not to " +
    "Dictée de mots by the phrase.",
  "Récitation L1 and L2":
    "Each is told by a whole session, which opens on that lesson's header (Palier, objectives, the poem, the book " +
    "page). The routine keeps only the teaching methods and materials from it; each poem's objective stays " +
    "with its own session. Its steps still quote that first poem (its text, its picture, its questions) as " +
    "the worked example, which a generator should replace with the session's own poem.",
};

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

function readTables(pdfPath, pages) {
  const json = execFileSync("python3", [TABLE_READER, pdfPath, ...pages.map(String)], {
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
function tableSteps(pdfPath, pages, continuedPages = new Set(), heading = null) {
  const tablesByPage = readTables(pdfPath, pages);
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

function splitIntoSteps(lines, pdfPath, heading = null) {
  const headerAt = lines.findIndex((line) => TABLE_HEADER.test(line.text));
  if (headerAt >= 0) {
    const tableLines = lines.slice(headerAt);
    const pages = pagesOf(tableLines);
    const steps = tableSteps(pdfPath, pages, pagesReopeningTheTable(tableLines, pages[0]), heading);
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
  const sessionName = session.title.includes(":") || !nameUnderTitle ? session.title.replace(/^[^:]*:\s*/, "") : nameUnderTitle;
  const openingStep = (session.lines.find((line) => line.text.trim())?.text ?? "").match(/^\s*(?:Étape|Etape)\s*(\d+)\s*:/i);
  const isContinuation = openingStep !== null && Number(openingStep[1]) > 1;
  const wholeSession =
    !toldIn.activity || (!session.activities.length && !isContinuation && activity.test(sessionName));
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
  const split = splitIntoSteps(telling.lines, pdfPaths[telling.session.tome - 1], telling.title);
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

function addRoutines(graph, sessions, report) {
  const routines = new Map(); // name → { id, telling }
  for (const session of sessions) {
    const found = routineReferencesIn(session.content);
    const references = found.references.map((reference) => routineByHeading(session, reference));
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
  // The routines no session refers back to (unless a heading already reached one).
  for (const entry of ROUTINE_TABLE.filter((routine) => !routine.refers && !routines.has(routine.name))) {
    routines.set(entry.name, addRoutine(graph, entry, sessions, report));
  }
  linkWrittenOutSessions(graph, sessions, routines, report);
  report.sessionsWithoutRoutine = sessions.filter(
    (session) => session.discipline !== "Activités pour la maison" && ![...routines.values()].some((r) => graph.hasEdge("usesRoutine", session.id, r.id)),
  );
  return routines.size;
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
    palierWordings: new Map(), // "strand|Palier N" → Set of wordings
    weeksQuotingAPalier: new Set(),
    alignmentKinds: new Map(), // session id → Set of "quoted" | "inferred" | "palier" | "carried forward"
    objectivesWithoutSessions: [],
  };
}

// Walk one tome page by page and collect its sessions and special weeks.
function collectTome(pages, tomeNumber, report) {
  const weeksOfTome = readTableOfContents(pages);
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
    description: `Lecture CI (${edition.language}) – Guide de l’enseignant(e)`,
    normalizedType: "Course",
    position: 1,
    audience: "teacher",
    metadata: { gradeLevel: "CI", firstLanguage: edition.language, tomes: 2 },
  });
  const frameworkId = graph.node("framework", "StandardsFramework", {
    ...SOURCE_PROPS,
    description: "CBEB – Langue et Communication, étape 1, niveau 1 (CI)",
    jurisdiction: "Sénégal",
    adoptionStatus: "Adopted",
    metadata: { provenance: "named-by-guide", citedAs: "Guide du CBEB, étape 1, niveau 1" },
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
    `# CI reading (${edition.language} edition): conversion report`,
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
    "Some sessions write a routine's activity out again instead of referring back: at the start of " +
      "each period (weeks 9, 15 and 20, with that period's letters), and lists the comptine steps every " +
      "week of weeks 2–7. They are linked by their activity title. On every link " +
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
    ...(EDITION_PAGE_NOTES[editionName]
      ? [`### Misprints kept as printed (${EDITION_PAGE_NOTES[editionName].length})`, "", list(EDITION_PAGE_NOTES[editionName]), ""]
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
const tomes = [tome1Path, tome2Path].map((path, index) => ({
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
