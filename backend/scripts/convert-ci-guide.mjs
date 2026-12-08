#!/usr/bin/env node
/*
 * Build the CI reading graph from the Ministry's teacher's guide.
 *
 * We have no curriculum file for CI reading, only the two tomes of the teacher's
 * guide (Guide de l'enseignant(e) CI – Pulaar, MEN 2023). They hold the whole year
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
 * With `--inferred <file>` it also applies the reading standards we reconstructed
 * (seeds/senegal/ci/reading/inferred-standards.mjs): those nodes and alignments
 * carry `provenance: "inferred-from-guide"` so experts can tell them from quotes.
 *
 * Usage:
 *   node scripts/convert-ci-guide.mjs <tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]
 *
 * Needs `pdftotext` (poppler) on PATH. Ids are deterministic, so a re-run after a
 * parser fix keeps every node's id.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const inferredFlag = args.indexOf("--inferred");
const inferredPath = inferredFlag === -1 ? null : args.splice(inferredFlag, 2)[1];
if (args.length < 3 || (inferredFlag !== -1 && !inferredPath)) {
  console.error("convert-ci-guide: expected `<tome1.pdf> <tome2.pdf> <out.json> [report.md] [--inferred <file>]`.");
  process.exit(1);
}
const [tome1Path, tome2Path, outPath, reportPath] = args;

// ─── Shared properties ────────────────────────────────────────────────────────

const SOURCE_PROPS = {
  academicSubject: "Langue et Communication",
  author: "Ministère de l’Éducation nationale",
  attributionStatement:
    "© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale, 2023. " +
    "Source: Guide de l’enseignant(e) CI – Pulaar, Tomes 1 et 2.",
  license: "All rights reserved (source PDF)",
  provider: "IDinsight | Learning Commons",
  inLanguage: "fr",
};

// Which lesson of the week a day belongs to: lesson a on days 1–2, b on 3–4, c on 5.
const LESSON_INDEX_BY_DAY = { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2 };

// Session titles as the guide spells them, longest first so "Langage L1/L2" wins
// over "Langage L1". "Kaalgol" is Pulaar for Langage.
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
const DISCIPLINE_ALIASES = { kaalgol: "Langage L1" };

// The standards strand a quoted Palier belongs to, by the session that quotes it.
function strandOfDiscipline(discipline) {
  if (discipline.startsWith("Production d'écrits")) return "Communication écrite – Production d'écrits";
  if (discipline.startsWith("Langage") || discipline.startsWith("Poésie")) return "Communication orale";
  return "Communication écrite – Lecture-écriture";
}

// ─── Small helpers ────────────────────────────────────────────────────────────

// A UUID derived from a stable key (UUIDv5-shaped), so re-runs keep ids.
function stableId(key) {
  const bytes = createHash("sha1").update(`senegal/ci/reading|${key}`).digest().subarray(0, 16);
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
  return text.split("\f");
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
      kind: lessons ? "teaching" : /valuation|Ɓeto/i.test(label) ? "evaluation" : "integration",
      firstLesson: lessons ? Number(lessons[1]) : null,
    });
  }
  return weeks;
}

// Header lines carry only these words and numbers: "Semaine 3  Jour 1  Leçon 7",
// "Semaine 8  Tabitingol  Intégration", or a stray "12" from an overlaid layer.
// \b only knows ASCII letters, so the boundaries are spelled out for "Évaluation" and "ƁETO".
const HEADER_WORDS =
  /(?<![\p{L}\d])(semaine|jour|leçon|tabitingol|int[ée]gration|ɓeto|tolno|évaluation|de|niveau|\d+)(?![\p{L}\d])/giu;

function isHeaderLine(line) {
  return line.trim() !== "" && line.replace(HEADER_WORDS, "").trim() === "";
}

function isFooterLine(line) {
  return /Guide de l.enseignant\(e\) CI\s*-\s*Pulaar/.test(line) || /^\s*\d{1,3}\s*$/.test(line);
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
      isSpecialWeek: /Tabitingol|Int[ée]gration|ƁETO|Évaluation de niveau/i.test(headerText),
    },
    bodyLines: firstBodyLine === -1 ? [] : lines.slice(firstBodyLine).filter((line) => !isFooterLine(line)),
  };
}

// ─── Placing each page in the year ────────────────────────────────────────────

// Decide which week and day a page belongs to. Pages run in order, so a header
// that would move us backwards, or to a week this tome does not hold, is a typo:
// we keep the running position and report it.
function placePage(header, previous, weeksOfTome, pageRef, report, pageOpensSession) {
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
    : correctedDay(header.day, previous, pageOpensSession, `${pageRef} (Semaine ${week})`, report);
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
// day whose homework is done, is a typo (week 22 has one).
function correctedDay(headerDay, previous, pageOpensSession, pageRef, report) {
  if (previous.day === null) return headerDay ?? 1;
  const day = headerDay ?? previous.day;
  if (day === previous.day && previous.dayClosed && pageOpensSession) {
    report.headerFixes.push(`${pageRef}: Jour ${day} already ended with its homework; this page is Jour ${day + 1}.`);
    return day + 1;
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
const ACTIVITY_LINE = /^\s*Activités?\s*(\d+)?\s*:\s*(.+?)(?:\s{2,}(\d+)\s*min\b.*)?\s*$/iu;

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

// A session opens with "<title>   Séance N", or, on review days, "<discipline>   Révision".
function readSessionHeader(line, report, pageRef) {
  const found = line.match(SESSION_HEADER);
  if (found) {
    const title = normalizeText(found[1].replace(/\(suite\)/i, ""));
    return { title, discipline: disciplineOf(title, report, pageRef), seance: Number(found[2]) };
  }
  const bareTitle = normalizeText(line);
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
        title: normalizeText(found[2]),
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
// A field runs on until a blank line or the next label (French or Pulaar).
const FIELD_STOP =
  /^\s*(Rogere|Faandaare|Kaɓirɗe|Moyens|Duttorɗe|Documentation|Contenus|Palier|Objectif|Activité|Hito|Ngonka|Kaaldigal|Mbildi|Kelmeendi)/i;

// The guide was adapted from a Wolof edition, so a Palier names "pulaar",
// "wolof" or "langue nationale (L1)" for the same CBEB statement. The CBEB wording
// is the generic one; the guide's own wordings are kept on the node.
const LANGUAGE_PAIR = /en (?:pulaar|wolof|langue nationale(?: \(L1\))?) et en français(?: \(L2\))?/i;

function canonicalPalierWording(text) {
  return text.replace(LANGUAGE_PAIR, "en langue nationale (L1) et en français (L2)").replace(/\.$/, "");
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
  const textOf = (field) => (field ? normalizeText(field.parts.join(" ")) : null);
  return {
    palierNumber: fields.palier.palierNumber,
    palier: textOf(fields.palier),
    learningObjective: textOf(fields.learningObjective),
    specificObjective: textOf(fields.specificObjective),
  };
}

// ─── Routines ─────────────────────────────────────────────────────────────────

// "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition, …"
const LESSON_ROUTINE_REFERENCE =
  /E suit (?:la|les) démarches? (?:pour|de) (?:la|les) leçons? de (.+?),\s*Activités?\s*:\s*(.+?)(?:,|\.|\s+en se r|\s+avec|$)/gi;
// "E suit la démarche pour la dictée à l'adulte …", "… la démarche Je fais – Nous faisons – Tu fais"
const OTHER_ROUTINE_REFERENCE =
  /(?:E suit|En suivant) la démarche (?:pour |de )?(?:la |le |les |l')?(.+?)(?:,|\.|\s+avec|\s+en se r|$)/gi;

function routineReferencesIn(sessionText) {
  const text = normalizeText(sessionText);
  const references = [];
  for (const found of text.matchAll(LESSON_ROUTINE_REFERENCE)) {
    for (const activity of found[2].split(/\s+et\s+/)) {
      references.push({ discipline: normalizeText(found[1]), activity: normalizeText(activity) });
    }
  }
  if (references.length) return references;
  for (const found of text.matchAll(OTHER_ROUTINE_REFERENCE)) {
    references.push({ discipline: null, activity: normalizeText(found[1]) });
  }
  return references;
}

// The free-form references run on into the example that follows them
// ("…dictée à l'adulte Structure Avoir mal…"); keep only the routine's name.
const ROUTINE_NAME_END = /\s*(?::|\bStructure\b|\bContexte\b|\bcomme pour\b|\(voir).*/i;
const ROUTINE_SYNONYMS = [
  [/^dict[ée]e à l'adulte/i, "Dictée à l'adulte"],
  [/^dicter les mots/i, "Dictée de mots"],
  [/comptines/i, "Chanter des comptines"],
  [/^(?:leçon de )?r[ée]citation (L[12])/i, "Récitation $1"],
  [/^leçon d'[ée]criture/i, "Écriture"],
  [/^Je fais/i, "Je fais – Nous faisons – Tu fais"],
];

// A routine is named "<discipline> – <activity>" when the guide says which lesson
// it comes from, and by the activity alone otherwise. Returns what the routine is
// called and what to look for when finding its first full telling.
function resolveRoutine(reference) {
  const lessonForm = reference.activity.match(/^leçon de (.+?) : (.+)$/i);
  const discipline = reference.discipline ?? (lessonForm ? normalizeText(lessonForm[1]) : null);
  const activity = discipline ? (lessonForm ? normalizeText(lessonForm[2]) : reference.activity) : routineName(reference);
  return { name: discipline ? `${discipline} – ${activity}` : activity, discipline, activity };
}

function routineName(reference) {
  const name = reference.activity.replace(ROUTINE_NAME_END, "").replace(/^(?:la |le |l')/i, "");
  for (const [pattern, canonical] of ROUTINE_SYNONYMS) {
    const found = name.match(pattern);
    if (found) return canonical.replace("$1", found[1] ?? "");
  }
  return name.charAt(0).toUpperCase() + name.slice(1);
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
    wolofSlips: [],
    routinesWithoutSource: [],
    sessionsWithoutRoutineReference: 0,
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
    const place = placePage(header, position, weeksOfTome, pageRef, report, looksLikeSessionStart(firstLine));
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
  const namedLesson = routineReferencesIn(linesToContent(session.lines)).find((ref) => ref.discipline);
  if (!namedLesson || !startsWithDiscipline(namedLesson.discipline)) return;
  report.headerFixes.push(
    `Tome ${session.tome} p.${pagesOf(session.lines)[0]}: session titled "${session.title}" quotes a Palier and ` +
      `follows the ${namedLesson.discipline} lesson; retitled "${namedLesson.discipline}".`,
  );
  session.title = namedLesson.discipline;
  session.discipline = namedLesson.discipline;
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
  if (/en wolof/i.test(reference.palier)) report.wolofSlips.push(`${session.tome === 1 ? "Tome 1" : "Tome 2"} p.${pagesOf(session.lines)[0]}: Palier ${reference.palierNumber} says "en wolof".`);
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
// (`activity`); an empty pattern matches every session.
function matchesRule(session, rule) {
  const titles = [session.title, ...session.activities.map((activity) => activity.title)];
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

// A routine's text is the first place the guide tells the activity in full:
// the earliest session of that discipline whose activity of that name does not
// itself just say "E suit la démarche".
function findRoutineSource(sessions, routine) {
  const discipline = matchingKey(routine.discipline ?? "");
  const activity = matchingKey(routine.activity);
  for (const session of sessions) {
    if (routine.discipline && !matchingKey(session.discipline).startsWith(discipline)) continue;
    for (const block of session.activities) {
      if (!matchingKey(block.title).startsWith(activity)) continue;
      const text = linesToContent(block.lines);
      if (text && !/E suit (?:la|les) démarche/.test(text)) return { session, text };
    }
  }
  return null;
}

function addRoutines(graph, sessions, report) {
  const routineIds = new Map();
  for (const session of sessions) {
    const references = routineReferencesIn(session.content);
    if (!references.length && session.kind === "lesson") report.sessionsWithoutRoutineReference += 1;
    for (const reference of references) {
      const routine = resolveRoutine(reference);
      const name = routine.name;
      if (!routineIds.has(name)) {
        const source = findRoutineSource(sessions, routine);
        if (!source) report.routinesWithoutSource.push(name);
        const routineId = graph.node(`routine|${matchingKey(name)}`, "InstructionalRoutine", {
          ...SOURCE_PROPS,
          description: name,
          ...(source ? { content: source.text } : {}),
          metadata: source
            ? { provenance: "quoted-from-guide", tome: source.session.tome, pages: pagesOf(source.session.lines) }
            : { provenance: "named-by-guide" },
        });
        if (source) graph.edge("usesRoutine", source.session.id, routineId);
        routineIds.set(name, routineId);
      }
      graph.edge("usesRoutine", session.id, routineIds.get(name));
    }
  }
  return routineIds.size;
}

function minutesOf(activities) {
  return activities.reduce((sum, activity) => sum + (activity.minutes ?? 0), 0);
}

function buildGraph(tomes, report, inferred) {
  const graph = new GraphBuilder();
  const courseId = graph.node("course", "Course", {
    ...SOURCE_PROPS,
    description: "Lecture CI – Guide de l’enseignant(e)",
    normalizedType: "Course",
    position: 1,
    audience: "teacher",
    metadata: { gradeLevel: "CI", firstLanguage: "Pulaar", tomes: 2 },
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
    "# CI reading: conversion report",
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
    `Routines: ${routineCount}. Lesson sessions that name no routine: ${report.sessionsWithoutRoutineReference}.`,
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
    `### One Palier number, several wordings (${palierConflicts.length})`,
    "",
    ...palierConflicts.flatMap(([key, wordings]) => [`- **${key}**`, ...[...wordings].map((w) => `  - ${w}`)]),
    "",
    `### Paliers that say "en wolof" in a Pulaar guide (${report.wolofSlips.length})`,
    "",
    list(report.wolofSlips),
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
