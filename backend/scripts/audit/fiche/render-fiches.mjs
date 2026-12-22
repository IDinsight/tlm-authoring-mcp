#!/usr/bin/env node
/*
 * Lay out the fiches of a review batch: what each writer returned → a Word file → a PDF → page images.
 *
 * The writer returns the fiche's content as JSON (FICHE_FORMAT.md, "Forme à rendre"). This script
 * fills the parts the graph decides on its own — the header band, the discipline, the number, the
 * duration, the activities — builds the block tree render_document takes, and lays it out with the
 * server's own renderer (dist/render) and the fiche's layout settings (fiche-render.json). So a
 * fiche here comes out the way the server would produce it.
 *
 * Then LibreOffice turns each .docx into a PDF and pdftoppm each PDF page into a JPEG, and the
 * batch's séances get their fiche, one per graph: its page images, the PDF itself and its md5 —
 * an approval is of that exact file — the writer's content, which the review tool shows as text,
 * and the other pages it borrows from (a séance the guide refers to by page).
 *
 * Usage (from backend/, after `npm run build`):
 *   node scripts/audit/fiche/render-fiches.mjs --work <dir> --batch-dir <review-tool/batches/<id>> [--guide-colours <dir>] [--no-layout]
 * --guide-colours prints the national language in its guide's colour. <dir> holds one file per guide,
 * <GRADE>_<Edition>.json (CI_Pulaar.json), written by read-guide-colours.py.
 * The layout is the graph's: `fiche-formatter.mjs pull` first if experts changed it there.
 * --no-layout stamps the batch from the PDFs already in <dir>/pdf without laying them out again: a
 * new layout is a new file (LibreOffice dates every PDF), so it would void approvals of the old one.
 * <dir> holds fiches.json, inputs/<fiche>.json and content/<fiche>.json (prepare-fiche-inputs.py and
 * the writers). Writes <dir>/docx, <dir>/pdf, the page images under <batch-dir>/fiches/, and updates
 * <batch-dir>/batch.json.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { documentSchema, renderDocx } from "../../../dist/render/index.js";
import { contentParts } from "./fiche-content.mjs";
import { colourTree, firstLanguageStyles, vocabularyOf } from "./first-language.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const spec = JSON.parse(readFileSync(join(here, "fiche-render.json"), "utf8"));
const COLOURS = JSON.parse(readFileSync(join(here, "fiche-colours.json"), "utf8")); // by grade, then edition

const PHASES = {
  1: ["1. Mise en train / Révision", "[Prérequis / Routines]"],
  2: ["2. Présentation / Découverte", "[Mise en situation / JE FAIS]"],
  3: ["3. Pratique guidée / Analyse", "[NOUS FAISONS]"],
  4: ["4. Pratique autonome", "[TU FAIS / Synthèse]"],
  5: ["5. Évaluation / Contrôle", "[Vérification de l'OS]"],
};
const PHASE_COLUMNS_CM = [3.3, 6.2, 5.1, 3.6];
const IDENTITY_COLUMNS_CM = [10.6, 7.6];
const FULL_WIDTH_CM = 18.2;

// Teachers print the fiche and complete it by hand, so a line the guide leaves to them gets dotted
// lines to write on, below it in the same column: two where they write something of their own
// (what to complete, how to conduct a step, a translation), one where they confirm or correct.
const WRITING_LINES = [
  [/\[à compléter/u, 2], [/\[à traduire/u, 2], [/\[le guide ne précise pas/u, 2],
  [/\[à vérifier/u, 1], [/\(proposition à valider\)/u, 1], [/\[proposition :/u, 1],
];
const MAX_WRITING_LINES = 3;
const DOT_WIDTH_CM = 0.0883; // an Arial full stop at 9 pt
const CELL_MARGINS_CM = 0.2;

function writingLinesFor(text) {
  const wanted = WRITING_LINES.reduce((sum, [mark, lines]) => sum + (mark.test(text ?? "") ? lines : 0), 0);
  return Math.min(wanted, MAX_WRITING_LINES);
}

// A dotted line as wide as its column, with room above it for handwriting (about 7 mm a line).
function writingLines(count, columnCm) {
  const dots = ".".repeat(Math.floor(((columnCm - CELL_MARGINS_CM) / DOT_WIDTH_CM) * 0.92));
  return Array.from({ length: count }, () => [{ kind: "spacer", sizePt: 9, leadingPt: 10 }, line(dots, "writing")]).flat();
}

// The line itself, then its writing space when it leaves something to the teacher.
const withWritingSpace = (block, text, columnCm) => [block, ...writingLines(writingLinesFor(text), columnCm)];

// What the experts must complete or confirm prints in purple (the guides use
// orange, green and amber for the national language): the ◊ of an addition, an
// "[à compléter …]", an "[à traduire …]" and a "(proposition à valider)". So does "[le guide ne
// précise pas …]": nothing to complete, but the reader should see where the guide leaves the
// choice to the teacher. What the fiche could not confirm, "[à vérifier …]", prints in red: the
// experts asked to see it rather than have it held.
// A mark may quote the guide's own brackets ("[à vérifier : notation « [RX …] »]"), so one level of
// brackets inside it is part of the mark.
const FOR_EXPERTS =
  /(◊|\[(?:à (?:compléter|traduire|vérifier)|le guide ne précise pas|démarche reprise de|proposition :)(?:[^[\]]|\[[^\]]*\])*\]|\(proposition à valider\))/u;
const markStyle = (mark) => (mark.startsWith("[à vérifier") ? "check" : "todo");

function option(args, name) {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
}

// French sets a space inside « » and before ? ! : ;, which must not let the sign start a line alone.
const withFixedSpaces = (text) => text.replace(/« /gu, "«\u00a0").replace(/ (?=[»?!:;])/gu, "\u00a0");

function runs(text, style) {
  return String(text ?? "")
    .split(FOR_EXPERTS)
    .filter((piece) => piece !== "")
    .map(withFixedSpaces)
    .map((piece) => (FOR_EXPERTS.test(piece) ? { text: piece, style: markStyle(piece) } : style ? { text: piece, style } : { text: piece }));
}

// A bullet of an L1 séance: what is said, between « », in italic. Quotations nest (« … « a » … »).
function spokenRuns(text) {
  let depth = 0;
  return runs(text).flatMap((run) => {
    if (run.style) return [run];
    return run.text.split(/(?=«)|(?<=»)/u).map((piece) => {
      const opens = piece.startsWith("«");
      if (opens) depth += 1;
      const isSpoken = depth > 0;
      if (piece.endsWith("»") && depth > 0) depth -= 1;
      return isSpoken ? { text: piece, style: "spoken" } : { text: piece };
    });
  });
}

const line = (text, style) => ({ kind: "line", runs: runs(text), ...(style ? { style } : {}) });
const cell = (blocks, extra = {}) => ({ blocks, ...extra });
const labelled = (label, text) => ({ kind: "line", runs: [{ text: `${label} : `, style: "label" }, ...runs(text)] });

// CI and CP are the two years of the curriculum's first stage; the course name says which one
// (« Lecture CP (Wolof) – Guide de l’enseignant(e) »).
const GRADE_NAMES = { CI: "Cours d'Initiation", CP: "Cours Préparatoire" };

function gradeOf(input) {
  const found = /\b(CI|CP)\b/.exec(input.header.course);
  return found ? found[1] : "CI";
}

function headerBand(input) {
  const { course, week, lesson, day, tome, pages } = input.header;
  const edition = course.split(" – ")[0];
  const grade = gradeOf(input);
  const pageText = pages.length > 1 ? `p. ${pages[0]}-${pages.at(-1)}` : `p. ${pages[0] ?? "?"}`;
  return {
    kind: "table",
    style: "banner",
    // The fill is the CELL's: a table style carries borders, not shading.
    rows: [[cell([
      line(`FICHE PÉDAGOGIQUE — NIVEAU ${grade}`, "banner"),
      line(`Étape 1 • ${GRADE_NAMES[grade]} • ${edition} • Semaine ${week} – Leçon ${lesson} – Jour ${day} • Guide de l'enseignant(e), tome ${tome}, ${pageText}`, "bannerSub"),
    ], { style: "banner" })]],
  };
}

// The guide's titles come three ways: numbered (« Activité 2 : Exploitation », also inside a bilingual
// title « Gollal / Activité 1 | … »), with a bare « Activité : Écriture », or with no « Activité » at
// all. The number is printed once: prefixing every title printed « Activité 1 : Activité 2 : … ».
const NUMBERED_BY_GUIDE = /Activité\s*\d/u;
const BARE_ACTIVITY = /^Activité(?:\s+L[12])?\s*:\s*/u;

function activityLabel({ number, title }) {
  if (number == null || NUMBERED_BY_GUIDE.test(title)) return title;
  return `Activité ${number} : ${title.replace(BARE_ACTIVITY, "")}`;
}

// The writer names a step's activity with the activity's own minutes (« Activité 2 : Consolidation –
// 15 min »). Printed on each of five steps, they read as 75 minutes. So when an activity spans several
// steps, the fiche prints every activity's minutes once, beside its name in the identity table.
const NOT_IN_A_MARK = "(?![^\\[]*\\])";
const ACTIVITY_MINUTES = new RegExp(`\\s*[–—-]\\s*(\\d+)\\s*(?:min|mn)\\b${NOT_IN_A_MARK}`, "u");

function minutesOf(stepActivity) {
  const found = ACTIVITY_MINUTES.exec(stepActivity ?? "");
  return found ? Number(found[1]) : null;
}

function repeatsActivityMinutes(phases) {
  const timed = phases.map(({ activite }) => activite).filter((name) => minutesOf(name) != null);
  return new Set(timed).size < timed.length;
}

// Each step's activity as it is printed. Minutes the identity table cannot show, because the graph
// gives that activity none, stay on the activity's first step.
function printedStepActivities(input, phases) {
  const names = phases.map(({ activite }) => activite);
  if (!repeatsActivityMinutes(phases)) return names;
  const shownAbove = new Set(input.activities.map(({ minutes }) => minutes));
  return names.map((name, index) => {
    const isFirstStep = names.indexOf(name) === index;
    const mustStay = isFirstStep && !shownAbove.has(minutesOf(name));
    return name && !mustStay ? name.replace(ACTIVITY_MINUTES, "") : name;
  });
}

function activityText(input, phases) {
  const showsMinutes = repeatsActivityMinutes(phases);
  const named = (activity) => {
    const label = activityLabel(activity);
    return showsMinutes && activity.minutes != null ? `${label} (${activity.minutes} min)` : label;
  };
  // The guide numbers activities across the day's séances ("Activité 3"), so the number is the guide's, never a count.
  const titled = input.activities.map(named).join(" ; ");
  const heading = input.title.includes(":") ? input.title.split(":").slice(1).join(":").trim() : "";
  // « Remédiation ciblée — Activité 1 : Remédiation ciblée » said it twice.
  const repeats = heading && titled.toLowerCase().includes(heading.toLowerCase());
  return [repeats ? "" : heading, titled].filter(Boolean).join(" — ") || input.title;
}

const CONTENT_COLUMNS_CM = [4.1, 13.7];

// « Contenu »: a single line when it has one part, else a two-column table, one row per part.
function contentBlocks(input, content) {
  const label = "Contenu / Titre de la leçon";
  const isPoem = /Poésie|Récitation/u.test(input.discipline);
  const [first, ...others] = contentParts(content.contenu, { isPoem });
  const isOneLine = !others.length && (first?.lines.length ?? 0) <= 1;
  if (isOneLine) return [labelled(label, content.contenu)];

  const heading = first.name ? { kind: "line", runs: [{ text: `${label} :`, style: "label" }] } : labelled(label, first.lines[0]);
  const rows = first.name ? [first, ...others] : [{ name: "", lines: first.lines.slice(1) }, ...others];
  const partRow = ({ name, lines }) => [
    cell([{ kind: "line", runs: [{ text: name, style: "partLabel" }] }]),
    cell([...lines.map((text) => line(text)), { kind: "spacer", sizePt: 2, leadingPt: 4 }]),
  ];
  return [
    heading,
    { kind: "spacer", sizePt: 2, leadingPt: 4 },
    { kind: "table", style: "contentParts", columnsCm: CONTENT_COLUMNS_CM, rows: rows.filter(({ name, lines }) => name || lines.length).map(partRow) },
    { kind: "spacer", sizePt: 1, leadingPt: 1 }, // Word wants a paragraph after a table that ends a cell
  ];
}

function identityTable(input, content) {
  const full = (label, text) => [cell(withWritingSpace(labelled(label, text), text, FULL_WIDTH_CM), { span: 2 })];
  // Several objectives come one to a line; the first line is « … capable de : », or empty for the OA.
  const objectiveRow = (label, text) => {
    const [first, ...objectives] = String(text ?? "").split("\n");
    if (!objectives.length) return full(label, text);
    return [cell([labelled(label, first), ...objectives.map((objective) => line(objective, "bullet"))], { span: 2 })];
  };
  return {
    kind: "table",
    style: "identity",
    columnsCm: IDENTITY_COLUMNS_CM,
    rows: [
      [cell([labelled("Étape / Niveau", `Étape 1 — ${gradeOf(input)}`)]), cell([labelled("Date", "____ / ____ / 20____")])],
      [cell([labelled("Activité (discipline)", input.discipline || input.title)]),
        cell([labelled("Fiche N°", `${input.number}   |   Durée : ${input.minutes ?? "?"} min`)])],
      [cell([labelled("Activités d'apprentissage", activityText(input, content.phases))]), cell([labelled("Effectif", "____ (G : ___  |  F : ___)")])],
      // Once the official wording is known the palier has its own row; until then both blanks share one.
      ...(content.palier
        ? [full("Compétence de Base (CB)", content.cb), full(`Palier ${content.palier.number}`, content.palier.text)]
        : [full("Compétence de Base (CB) / Palier", content.cb)]),
      objectiveRow("Objectif d'Apprentissage (OA)", content.oa),
      objectiveRow("Objectif Spécifique (OS)", content.os),
      [cell([...contentBlocks(input, content), ...writingLines(writingLinesFor(content.contenu), FULL_WIDTH_CM)], { span: 2 })],
      full("Matériel / Supports", content.materiel),
    ],
  };
}

// The writer sometimes keeps the guide's own bullet at the start of a line (« • Tu vas bien. »,
// « ● « Soose alaa seese. » »), and the bullet style adds another: the PDF showed « • • ». A ● is
// also a row symbol (« ● : a b c »), so it goes only when a quotation follows it.
const OWN_BULLET = /^\s*(?:[•·▪]\s+|●\s+(?=«))/u;
const withoutOwnBullet = (text) => text.replace(OWN_BULLET, "");

// A row is one step of the guide, named as the guide names it. An older fiche on the five fixed
// phases still lays out with their names.
function phaseRow(phase, activityName, isFirstLanguage) {
  // The guide's own name, unnumbered: it often carries its number already (« Étape 1 : … »).
  const [name, note] = phase.etape != null ? [phase.etape, ""] : (PHASES[phase.phase] ?? [`${phase.phase}.`, ""]);
  const left = [line(name, "phaseName")];
  if (activityName) left.push(line(activityName, "phaseActivity"));
  if (phase.minutes != null) left.push(line(`(${phase.minutes} min)`, "phaseNote"));
  if (note) left.push(line(note, "phaseNote"));
  const bullet = (text) => (isFirstLanguage ? { kind: "line", style: "bullet", runs: spokenRuns(text) } : line(text, "bullet"));
  const bullets = (items, columnCm) => (items?.length
    ? items.flatMap((item) => withWritingSpace(bullet(withoutOwnBullet(item)), item, columnCm))
    : [line("")]);
  return [
    cell(left, { style: "phaseCell" }),
    cell(bullets(phase.enseignant, PHASE_COLUMNS_CM[1])),
    cell(bullets(phase.eleves, PHASE_COLUMNS_CM[2])),
    cell(withWritingSpace(line(phase.modalites ?? ""), phase.modalites, PHASE_COLUMNS_CM[3])),
  ];
}

function phasesTable(input, content) {
  const head = ["Étapes / Phases (Durée)", "Activités de l'enseignant(e) (Consignes & Stratégies)",
    "Activités des élèves (Tâches & Réponses attendues)", "Modalités / Évaluation"];
  // The observations box is the table's last row, so it follows the last phase instead of
  // starting a page of its own the way a separate box did in the pilot.
  const observations = [cell([
    line("Observations / Auto-évaluation de l'enseignant(e) (Réussites, difficultés, remédiations) :", "label"),
    ...writingLines(4, FULL_WIDTH_CM),
  ], { span: 4, style: "observations" })];
  const activityNames = printedStepActivities(input, content.phases);
  const steps = content.phases.map((phase, index) => phaseRow(phase, activityNames[index], input.language === "L1"));
  return {
    kind: "table",
    style: "phases",
    columnsCm: PHASE_COLUMNS_CM,
    rows: [head.map((text) => cell([line(text)], { style: "phaseHead" })), ...steps, observations],
  };
}

// In a first-language (L1) séance everything between « » is said in that language, even where the
// guide prints it in French. The fiche says so once, above the steps, instead of tagging every line
// « [à traduire en …] » (Karimou, 2026-12-19; FICHE_FORMAT.md). An L2 séance is in French: no line.
function spokenLanguageLines(input) {
  if (input.language !== "L1") {
    return [];
  }
  const languageName = input.header.edition.toLowerCase();
  return [line(`Les paroles entre guillemets, en italique, se disent en ${languageName}.`)];
}

export function ficheTree(input, content) {
  return {
    blocks: [
      headerBand(input),
      { kind: "spacer", sizePt: 4, leadingPt: 6 },
      identityTable(input, content),
      { kind: "spacer", sizePt: 4, leadingPt: 8 },
      line("DÉROULEMENT DE LA SÉANCE", "section"),
      ...spokenLanguageLines(input),
      phasesTable(input, content),
    ],
    media: [], // a fiche has no pictures
  };
}

// The fiche with its national language in its guide's colour.
export function colouredFiche(input, tree, guideColoursDir) {
  const grade = gradeOf(input);
  const { edition } = input.header;
  const guide = (name) => JSON.parse(readFileSync(join(guideColoursDir, `${grade}_${name}.json`), "utf8"));
  const otherEditions = Object.keys(COLOURS[grade]).filter((name) => name !== edition);
  const vocabulary = vocabularyOf(guide(edition), input.language === "L2" ? otherEditions.map(guide) : []);
  return {
    tree: colourTree(tree, vocabulary),
    spec: { ...spec, blocks: { ...spec.blocks, ...firstLanguageStyles(spec.blocks, COLOURS[grade][edition]) } },
  };
}

const pageKey = (tome, page) => `t${tome}-${String(page).padStart(3, "0")}`;

// The pages a fiche borrows from beyond its own séance's: the séance the guide sends the teacher to
// (« en se référant au contenu de la Semaine 12 Jour 1 page 173 »), with prepare-fiche-inputs'
// note when the guide's week or day misnames that page, and the earlier séance whose method an
// activity with none of its own follows.
function borrowedFrom(input) {
  const referenced = (input.referenced ?? []).map((ref) => ({
    title: ref.title, week: ref.week, day: ref.day,
    pages: ref.pages.map((page) => pageKey(input.header.tome, page)),
    ...(ref.note ? { note: ref.note } : {}),
  }));
  const methods = (input.borrowed ?? []).map((source) => ({
    title: source.title, week: source.week, day: source.day,
    pages: source.pages.map((page) => pageKey(input.header.tome, page)),
    note: `démarche reprise pour « ${source.for} »`,
  }));
  return [...referenced, ...methods];
}

function main() {
  const args = process.argv.slice(2);
  const layOut = !args.includes("--no-layout");
  const work = resolve(option(args, "--work"));
  const guideColoursDir = option(args, "--guide-colours");
  const batchDir = resolve(option(args, "--batch-dir"));
  for (const folder of ["docx", "pdf"]) mkdirSync(join(work, folder), { recursive: true });
  mkdirSync(join(batchDir, "fiches"), { recursive: true });

  const fiches = JSON.parse(readFileSync(join(work, "fiches.json"), "utf8"));
  const written = fiches.filter((f) => existsSync(join(work, "content", `${f.fiche}.json`)));
  const readJson = (folder, fiche) => JSON.parse(readFileSync(join(work, folder, `${fiche.fiche}.json`), "utf8"));
  if (layOut) {
    for (const fiche of written) {
      const input = readJson("inputs", fiche);
      const plain = { tree: ficheTree(input, readJson("content", fiche)), spec };
      const printed = guideColoursDir ? colouredFiche(input, plain.tree, resolve(guideColoursDir)) : plain;
      writeFileSync(join(work, "docx", `${fiche.fiche}.docx`), renderDocx(documentSchema.parse(printed.tree), printed.spec));
    }
    // One LibreOffice start for every file: it takes seconds to start and milliseconds per page.
    const docxFiles = written.map((f) => join(work, "docx", `${f.fiche}.docx`));
    if (docxFiles.length) execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", join(work, "pdf"), ...docxFiles], { stdio: "ignore" });
  }

  const batchPath = join(batchDir, "batch.json");
  const batch = JSON.parse(readFileSync(batchPath, "utf8"));
  const seances = new Map(batch.seances.map((s) => [s.id, s]));
  for (const fiche of written) {
    const pdf = join(work, "pdf", `${fiche.fiche}.pdf`);
    if (layOut) execFileSync("pdftoppm", ["-r", "110", "-jpeg", "-jpegopt", "quality=75", pdf, join(batchDir, "fiches", fiche.fiche)]);
    copyFileSync(pdf, join(batchDir, "fiches", `${fiche.fiche}.pdf`));
    const pages = readdirSync(join(batchDir, "fiches")).filter((name) => name.startsWith(`${fiche.fiche}-`) && name.endsWith(".jpg")).sort();
    const seance = seances.get(fiche.seance);
    seance.fiches = {
      ...(seance.fiches ?? {}),
      [fiche.graph]: {
        pages: pages.map((name) => `fiches/${name}`),
        pdf: `fiches/${fiche.fiche}.pdf`,
        md5: createHash("md5").update(readFileSync(pdf)).digest("hex"),
        content: readJson("content", fiche),
        borrowedFrom: borrowedFrom(readJson("inputs", fiche)),
      },
    };
  }
  writeFileSync(batchPath, JSON.stringify(batch, null, 1));
  console.log(`${written.length} of ${fiches.length} fiches ${layOut ? "laid out" : "stamped from their PDFs"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
