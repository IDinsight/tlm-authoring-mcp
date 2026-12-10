#!/usr/bin/env node
/*
 * Build a CI maths graph from the Ministry's bilingual teacher's guide.
 *
 * The guide (Guide bilingue <langue>/Français en Mathématiques au CI, MOHEBS) holds the
 * whole year in one table — 25 weeks × 4 domains, one objective per cell — and, domain
 * by domain, the standards behind it, the integration and evaluation situations, the
 * teaching methods and model lesson plans. So the course is read off it:
 *
 *   Course → Semaine (LessonGrouping) → one Lesson per domain, aligned to its objectif spécifique
 *          → the model lesson plan, where the guide gives one (Activity, its script as `content`)
 *
 *   StandardsFramework → domain → Palier → objectif d'apprentissage → objectif spécifique
 *
 * plus the methods (« Démarches ») as InstructionalRoutines split into their phases,
 * used by the lessons they are written for, and the integration and evaluation
 * situations as Assessments in the weeks that hold them. See
 * docs/design-notes/ci-maths-from-guide.md.
 *
 * Every statement is printed twice, in the pupils' first language (in colour) and then in
 * French (in black). The graph's text is the French; the first-language wording rides
 * along in `metadata.firstLanguageText`, keyed by language code, so nothing the guide says
 * is lost and a merged standard can hold every edition's wording. The page text is
 * read through scripts/read-maths-guide.py (pdfplumber), which keeps each word's colour.
 *
 * The guide comes in one edition per first language (Pulaar, Wolof, Seereer), converted
 * one at a time; merge-reading-editions.mjs --namespace senegal/ci/maths then puts them
 * into one graph with one shared set of standards and one course per edition.
 *
 * Usage:
 *   node scripts/convert-maths-guide.mjs --edition <pulaar|wolof|sereer> <guide.pdf> <out.json> [report.md] [--pages <read.json>]
 *
 * `--pages` reuses a reading already done by read-maths-guide.py (it takes ~30 s a guide).
 * Ids are deterministic, so a re-run after a parser fix keeps every node's id. Anything the
 * script had to guess, or could not place, goes into the markdown report for the experts.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

function takeOption(list, flag) {
  const at = list.indexOf(flag);
  return at === -1 ? undefined : list.splice(at, 2)[1] ?? null;
}

// The three editions. `firstLanguageColours` are the colours the edition prints its first
// language in (white is the first language too, on a coloured table header); `weekWord` is
// "week" in that language, which labels the weekly table's rows beside "Semaine". The namespace
// only seeds the node ids: the editions are merged into one graph, senegal/ci/maths.
const EDITIONS = {
  pulaar: { language: "Pulaar", code: "fuc", firstLanguageColours: ["#ff0000"], weekWord: "Yontere", namespace: "senegal/ci/maths-pulaar" },
  wolof: { language: "Wolof", code: "wo", firstLanguageColours: ["#00b050"], weekWord: "Ayu bés", namespace: "senegal/ci/maths-wolof" },
  sereer: { language: "Seereer", code: "srr", firstLanguageColours: ["#ed7d31", "#c45911"], weekWord: "Hookom", namespace: "senegal/ci/maths-sereer" },
};

// The four domains, in the guide's order: its chapters V to VIII, and the weekly table's columns.
// `methods` says which of the domain's « Démarches » a lesson is taught by, from its wording:
// the first rule that fits, else the last. `method` names a domain's method when the guide
// gives its phases no title.
const always = () => true;
const DOMAINS = [
  {
    key: "numbers", chapter: 5, name: "Activités numériques", matches: /num[ée]riques/i,
    methods: [
      { when: (text) => /ensemble/i.test(text), name: /ensembles/i },
      { when: (text) => /addition|soustraction|op[ée]ration|retenue|emprunt|calcul/i.test(text), name: /op[ée]rations/i },
      { when: always, name: /nombres/i },
    ],
  },
  {
    key: "geometry", chapter: 6, name: "Activités géométriques", matches: /g[ée]om[ée]triques/i,
    methods: [
      { when: (text) => /solide|figure|ligne|cube|bo[iî]te/i.test(text), name: /objets/i },
      { when: always, name: /notions/i },
    ],
  },
  {
    key: "measure", chapter: 7, name: "Activités de mesure", matches: /mesure/i,
    method: "Démarche pour l’étude des grandeurs",
    methods: [{ when: always, name: /grandeurs/i }],
  },
  {
    key: "problems", chapter: 8, name: "Activités de résolution de problèmes", matches: /r[ée]solution|probl[èe]mes/i,
    methods: [{ when: always, name: /enseignement/i }],
  },
];

const args = process.argv.slice(2);
const editionName = takeOption(args, "--edition");
const cachedPagesPath = takeOption(args, "--pages");
const edition = EDITIONS[editionName];
if (args.length < 2 || !edition || cachedPagesPath === null) {
  console.error(
    `convert-maths-guide: expected \`--edition <${Object.keys(EDITIONS).join("|")}> <guide.pdf> <out.json> [report.md] [--pages <read.json>]\`.`,
  );
  process.exit(1);
}
const [guidePath, outPath, reportPath] = args;

const SOURCE_PROPS = {
  academicSubject: "Mathématiques",
  author: "Ministère de l’Éducation nationale",
  attributionStatement:
    "© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale. " +
    `Source: Guide bilingue en Mathématiques CI – ${edition.language}, MOHEBS.`,
  license: "All rights reserved (source PDF)",
  provider: "IDinsight | Learning Commons",
  inLanguage: "fr",
};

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

function isFirstLanguage(line) {
  return line.colour === "white" || edition.firstLanguageColours.includes(line.colour);
}

// Rejoin printed lines into one paragraph, undoing the layout's hyphenation ("sous-" / "ensembles").
function joinLines(texts) {
  let joined = "";
  for (const text of texts.map((t) => t.trim()).filter(Boolean)) {
    if (!joined) joined = text;
    else if (/\p{L}-$/u.test(joined) && /^\p{Ll}/u.test(text) && !/sous-$/i.test(joined)) joined = joined.slice(0, -1) + text;
    else joined += /-$/.test(joined) ? text : ` ${text}`;
  }
  // A full stop or slash left over from the line above ("/Palier 1", ". Utiliser…").
  return normalizeText(joined).replace(/^[.,;:/\s]+/, "");
}

// A cell's (or a run of lines') text in each language.
function bilingual(lines) {
  return {
    french: joinLines(lines.filter((line) => !isFirstLanguage(line)).map((line) => line.text)),
    firstLanguage: joinLines(lines.filter(isFirstLanguage).map((line) => line.text)),
  };
}

function cellText(cell) {
  return cell ? joinLines(cell.lines.map((line) => line.text)) : "";
}

// ─── First-language words printed in black ────────────────────────────────────

// The guides now and then print a first-language word in black, like the French
// ("Feɗondirde dente", "Méngale ay diir Comparer des durées"). Such a word shows itself by
// how the rest of the guide prints it: in the first language's colour far more often than
// in black. A black line that opens with such words is cut there and the opening recoloured.

function wordKey(word) {
  return word.toLowerCase().normalize("NFC").replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "");
}

function allPrintedLines(pages) {
  const lines = [];
  for (const page of Object.values(pages)) {
    lines.push(...page.lines);
    for (const table of page.tables) for (const row of table.rows) for (const cell of row) if (cell) lines.push(...cell.lines);
  }
  return lines;
}

function firstLanguageVocabulary(pages) {
  const inColour = new Map();
  const inBlack = new Map();
  for (const line of allPrintedLines(pages)) {
    const counts = isFirstLanguage(line) ? inColour : inBlack;
    for (const word of line.text.split(" ").map(wordKey).filter(Boolean)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  const vocabulary = new Set();
  for (const [word, count] of inColour) if (!/^\d+$/.test(word) && count > 2 * (inBlack.get(word) ?? 0)) vocabulary.add(word);
  return vocabulary;
}

// How many of a black line's opening words are first-language words. A lone short word
// ("A", "and") is too ambiguous to recolour.
function firstLanguageOpening(line, vocabulary) {
  const words = line.text.split(" ");
  let count = 0;
  while (count < words.length && (vocabulary.has(wordKey(words[count])) || /^[\d/:,.;-]*$/.test(words[count]))) count += 1;
  return words.slice(0, count).some((word) => vocabulary.has(wordKey(word)) && /\p{L}{4}/u.test(word)) ? count : 0;
}

function recolourMisprintedLines(pages, report, fromPage) {
  const vocabulary = firstLanguageVocabulary(pages);
  for (const [pageNumber, page] of Object.entries(pages)) {
    if (Number(pageNumber) < fromPage) continue;
    for (const table of page.tables) {
      for (const cell of table.rows.flat().filter(Boolean)) {
        cell.lines = cell.lines.flatMap((line) => {
          if (isFirstLanguage(line)) return [line];
          const count = firstLanguageOpening(line, vocabulary);
          if (!count) return [line];
          const words = line.text.split(" ");
          const phrase = words.slice(0, count).join(" ");
          if (!report.recoloured.has(phrase)) report.recoloured.set(phrase, []);
          report.recoloured.get(phrase).push(pageNumber);
          const opening = { ...line, colour: edition.firstLanguageColours[0], text: words.slice(0, count).join(" "), xs: line.xs?.slice(0, count) };
          if (count === words.length) return [opening];
          return [opening, { ...line, text: words.slice(count).join(" "), xs: line.xs?.slice(count) }];
        });
      }
    }
  }
}

// ─── Reading the guide ────────────────────────────────────────────────────────

const PAGE_READER = new URL("./read-maths-guide.py", import.meta.url).pathname;

function readGuide(pdfPath) {
  if (cachedPagesPath) return JSON.parse(readFileSync(cachedPagesPath, "utf8"));
  const json = execFileSync("python3", [PAGE_READER, pdfPath, "1", "999"], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  return JSON.parse(json);
}

// Where each part of the guide starts: "IV. TABLEAU DE PLANIFICATION…", "5.2. Situations…".
// The table of contents names them too, on lines with dot leaders; those are skipped.
const PART_HEADINGS = [
  { key: "weeklyPlan", heading: /^IV\.?\s+TABLEAU DE PLANIFICATION/i },
  ...DOMAINS.map((domain) => ({ key: `${domain.key}:chapter`, heading: new RegExp(`^${"V VI VII VIII".split(" ")[domain.chapter - 5]}\\.?\\s+ACTIVIT`, "i") })),
  ...DOMAINS.flatMap((domain) => [
    { key: `${domain.key}:planning`, heading: new RegExp(`^${domain.chapter}\\.1\\.?\\s+Planification`, "i") },
    { key: `${domain.key}:integration`, heading: new RegExp(`^${domain.chapter}\\.2\\.?\\s+Situations`, "i") },
    { key: `${domain.key}:evaluation`, heading: new RegExp(`^${domain.chapter}\\.3\\.?\\s+Situation`, "i") },
    { key: `${domain.key}:approaches`, heading: new RegExp(`^${domain.chapter}\\.4\\.?\\s+Approches`, "i") },
    { key: `${domain.key}:methods`, heading: new RegExp(`^${domain.chapter}\\.5\\.?\\s+D[ée]marches`, "i") },
    { key: `${domain.key}:models`, heading: new RegExp(`^${domain.chapter}\\.6\\.?\\s+Mod[èe]les`, "i") },
  ]),
  { key: "interdisciplinary", heading: /^IX\.?\s+SITUATIONS?\s+INTERDISCIPLINAIRES?/i },
  { key: "evaluationAndRemediation", heading: /^X\.?\s+[ÉE]VALUATION ET REM[ÉE]DIATION/i },
];

// Each part as { page, top } of its heading. Parts follow one another, so a part ends
// where the next one in the guide starts.
function locateParts(pages) {
  const found = new Map();
  for (const [pageNumber, page] of Object.entries(pages)) {
    // The table of contents names every part too. Its dot leaders can be printed in a colour of
    // their own, apart from the heading's words, so the whole page is skipped.
    if (page.lines.filter((line) => /\.{8,}/.test(line.text)).length >= 3) continue;
    for (const line of page.lines) {
      const part = PART_HEADINGS.find((p) => !found.has(p.key) && p.heading.test(line.text.trim()));
      if (part) found.set(part.key, { page: Number(pageNumber), top: line.top });
    }
  }
  return found;
}

// The parts in page order, each with where it ends.
function partSpans(parts) {
  const ordered = [...parts].sort(([, a], [, b]) => a.page - b.page || a.top - b.top);
  return new Map(
    ordered.map(([key, start], index) => [key, { start, end: ordered[index + 1]?.[1] ?? { page: Infinity, top: 0 } }]),
  );
}

function isWithin(span, page, top) {
  const afterStart = page > span.start.page || (page === span.start.page && top >= span.start.top);
  const beforeEnd = page < span.end.page || (page === span.end.page && top < span.end.top);
  return afterStart && beforeEnd;
}

// The tables and lines of one part, in reading order, each tagged with its page.
function contentOf(pages, span) {
  const blocks = [];
  for (let page = span.start.page; page <= Math.min(span.end.page, Object.keys(pages).length); page += 1) {
    const read = pages[String(page)];
    if (!read) continue;
    for (const line of read.lines) if (isWithin(span, page, line.top)) blocks.push({ kind: "line", page, top: line.top, line });
    for (const table of read.tables) if (isWithin(span, page, table.top)) blocks.push({ kind: "table", page, top: table.top, table });
  }
  return blocks.sort((a, b) => a.page - b.page || a.top - b.top);
}

// ─── The weekly plan ──────────────────────────────────────────────────────────

// "Semaine 3", "Ayu bés 3", "Yontere 3": a row of the weekly table. The number can be cut
// off by a page break ("Yontere" at the foot of one page, "10 Semaine 10" atop the next).
const WEEK_LABEL = new RegExp(`(?:Semaine|${edition.weekWord})\\s*(\\d{1,2})?`, "i");
const PALIER_LABEL = /Palier\s*(\d)/i;
const isPalierLabel = (text) => PALIER_LABEL.test(text) && text.length < 40;

// The domain a cell sits under: the header column its middle falls in.
function domainOfCell(cell, columns) {
  const middle = (cell.x0 + cell.x1) / 2;
  const column = columns.find((c) => middle >= c.x0 - 2 && middle <= c.x1 + 2);
  return column?.domain ?? null;
}

// A cell as wide as two domain columns or more (the interdisciplinary integration).
function spansDomains(cell, columns) {
  return columns.filter((c) => cell.x0 <= c.x0 + 2 && cell.x1 >= c.x1 - 2).length >= 2;
}

// A domain's column title repeated inside the table (Seereer p.72): "Activités numériques".
function isColumnTitle(cell) {
  const french = bilingual(cell.lines).french;
  return french.length < 45 && DOMAINS.some((domain) => domain.matches.test(french)) && /^Activit/i.test(french);
}

function headerColumns(cells) {
  const columns = [];
  for (const cell of cells) {
    const domain = DOMAINS.find((d) => d.matches.test(cellText(cell)));
    if (domain && !columns.some((c) => c.domain === domain)) columns.push({ domain, x0: cell.x0, x1: cell.x1 });
  }
  return columns.length === DOMAINS.length ? columns : null;
}

// A table's header can run over several rows ("Activités de résolution de" / "problèmes"),
// so its cells are pooled by column until every domain has its title and no title is left
// hanging on a "de". A table that opens a page without a header has none.
function tableHeader(rows) {
  const byColumn = new Map();
  let headerRows = 0;
  for (const row of rows) {
    const cells = row.filter((cell) => cell && cellText(cell));
    const complete = headerColumns([...byColumn.values()]);
    const finishesATitle = cells.length === 1 && [...byColumn.values()].some((c) => / (de|des|du|et)$/i.test(cellText(c)));
    if (complete && !finishesATitle) break;
    if (cells.some((cell) => isPalierLabel(cellText(cell)) || WEEK_LABEL.test(cellText(cell)))) break;
    if (!headerRows && !cells.some((cell) => DOMAINS.some((d) => d.matches.test(cellText(cell))) || /^Y[ëe]ngute|^Golle|^Yo.nax/i.test(cellText(cell)))) break;
    headerRows += 1;
    for (const cell of cells) {
      const pooled = byColumn.get(cell.x0) ?? { ...cell, lines: [] };
      pooled.lines = [...pooled.lines, ...cell.lines];
      byColumn.set(cell.x0, pooled);
    }
  }
  const columns = headerColumns([...byColumn.values()]);
  return { columns, headerRows: columns ? headerRows : 0 };
}

// What a row's label says: the week it opens ("Ayu bés 1 / Semaine 1"), or how long the Palier
// that starts there lasts ("Ayu bés 8 / 8 semaines" — that row states what the pupils
// integrate over the Palier). The label is the row's first cell, or is printed beside the
// table at the row's height (Wolof p.69, "Semaine 6").
function rowLabel(cells, pageLines, columns) {
  const labelCell = cells.find((cell) => cell.x1 <= columns[0].x0 + 4) ?? null;
  const top = Math.min(...cells.map((cell) => cell.top));
  const bottom = Math.max(...cells.map((cell) => cell.bottom));
  const beside = pageLines
    .filter((line) => line.x0 < columns[0].x0 - 4 && line.top >= top - 2 && line.top <= bottom)
    .map((line) => line.text)
    .join(" ");
  const text = labelCell ? cellText(labelCell) : beside;
  // "Ayu bés 8 / 8 semaines" is a length, not week 8: read the length first.
  const length = text.match(PALIER_LENGTH);
  if (length) return { kind: "palierLength", weeks: Number(length[1]), labelCell };
  // The French number wins where the two disagree (Wolof p.83: "Ayu bés 24 / Semaine 22").
  const week = text.match(/Semaine\s*(\d{1,2})/i) ?? text.match(WEEK_LABEL);
  if (week) return { kind: "week", number: week[1] ? Number(week[1]) : null, labelCell };
  return labelCell ? { kind: "unknown", labelCell } : null;
}

const PALIER_LENGTH = /(\d+)\s*semaines/i;
// The page number, printed in a little table of its own at the foot of the page.
const isPageNumber = (text) => /^\d{1,3}$/.test(text);
// "Intégration" (under its first-language name, which one edition prints in black:
// "Boole mooñaale Intégration") marks a domain's integration week; "Évaluation", the last week's.
const isIntegrationMark = (text) => text.length < 40 && /int[ée]gration\.?$/i.test(text);
const isEvaluationMark = (text) => text.length < 40 && /[ée]valuation\.?$/i.test(text);

/**
 * Read the weekly table. Returns
 *   weeks: [{ number, pages, paliers, objectives, integration, evaluation, interdisciplinary }]
 *   palierStatements: { <palier>: { <domain>: { french, firstLanguage } } }
 * `objectives[domain]` lists what the domain teaches that week ({ french, firstLanguage }), one or
 * two of them: a row that names no week continues the week above ("Découvrir les nombres 1 à 5."
 * then "Découvrir le nombre 0"). An integration week names no objective: `integration` lists its
 * domains, and what is integrated is the Palier's statement.
 */
function readWeeklyPlan(blocks, pages, report) {
  const weeks = new Map();
  const palierStatements = {};
  const paliers = {};
  let columns = null;
  let current = null; // the week being read, or the Palier whose statements are being read
  let lastRowPage = null;
  let lastWeekNumber = 0;
  for (const block of blocks) {
    if (block.kind !== "table") continue;
    const header = tableHeader(block.table.rows);
    columns = header.columns ?? columns;
    if (!columns) continue;
    for (const row of block.table.rows.slice(header.columns ? header.headerRows : 0)) {
      const cells = row.filter((cell) => cell && cellText(cell) && !isPageNumber(cellText(cell)) && !isColumnTitle(cell));
      // Every page repeats its Palier under the header; a new number opens the next period.
      for (const cell of cells.filter((c) => isPalierLabel(cellText(c)))) {
        const domain = domainOfCell(cell, columns);
        if (domain) paliers[domain.key] = Number(cellText(cell).match(PALIER_LABEL)[1]);
      }
      if (cells.every((cell) => isPalierLabel(cellText(cell)))) continue;
      const label = rowLabel(cells, pages[String(block.page)].lines, columns);
      // A week's row often runs on to the next page, where the first row then carries the
      // rest of each cell (under no label, or the same week's label again): those words
      // finish the objectives above rather than adding new ones.
      const opensPage = block.page !== lastRowPage;
      lastRowPage = block.page;
      const continues = opensPage && (!label || label.kind === "unknown" || (label.kind === "week" && (label.number ?? null) === current?.number));
      if (label?.kind === "week") {
        const number = label.number ?? lastWeekNumber + 1; // the label's number fell on the next page
        lastWeekNumber = number;
        current = weeks.get(number) ?? newWeek(number, paliers);
        weeks.set(number, current);
      } else if (label?.kind === "palierLength") {
        const statements = (palierStatements[Object.values(paliers)[0]] ??= {});
        if (current && !current.statementsOf) moveStrandedFirstLanguage(current, statements);
        current = { statementsOf: palierStatements, paliers };
      }
      for (const cell of cells) {
        if (cell === label?.labelCell) continue;
        placeCell(cell, { current, columns, page: block.page, continues }, report);
      }
    }
  }
  return { weeks: [...weeks.values()].sort((a, b) => a.number - b.number), palierStatements };
}

// The first-language half of a Palier's statements can sit at the foot of the page before
// its "8 semaines" row (Pulaar p.66, Seereer p.71), where it reads as the end of the week
// above. Those cells have no French: they open the Palier's statements instead.
function moveStrandedFirstLanguage(week, statements) {
  for (const [domainKey, objectives] of Object.entries(week.objectives)) {
    while (objectives.length && !objectives.at(-1).french) {
      statements[domainKey] = mergeWording(objectives.pop(), statements[domainKey] ?? { french: "", firstLanguage: "" });
    }
    if (!objectives.length) delete week.objectives[domainKey];
  }
}

function newWeek(number, paliers) {
  return {
    number,
    pages: [],
    paliers: { ...paliers },
    objectives: {},
    integration: [],
    evaluation: false,
    interdisciplinary: null,
  };
}

// Put one cell of the weekly table where it belongs in the week (or Palier) being read.
function placeCell(cell, { current, columns, page, continues }, report) {
  const text = cellText(cell);
  const wording = bilingual(cell.lines);
  const domain = domainOfCell(cell, columns);
  if (!current || isPalierLabel(text)) return; // the overview above Palier 1
  if (current.statementsOf) {
    if (!domain) return;
    const statements = (current.statementsOf[current.paliers[domain.key]] ??= {});
    statements[domain.key] = mergeWording(statements[domain.key], wording);
    return;
  }
  if (!current.pages.includes(page)) current.pages.push(page);
  if (spansDomains(cell, columns) || !domain) {
    if (/interdisciplinaire/i.test(text)) current.interdisciplinary = mergeWording(current.interdisciplinary, wording);
    else if (isEvaluationMark(text)) current.evaluation = true;
    else report.unplaced.push(`Semaine ${current.number}, p.${page}: no domain column under "${text.slice(0, 80)}".`);
    return;
  }
  if (isIntegrationMark(wording.french) || isIntegrationMark(text)) {
    if (!current.integration.includes(domain.key)) current.integration.push(domain.key);
    return;
  }
  const objectives = (current.objectives[domain.key] ??= []);
  // A cell with no French is the end of the first-language wording above it, printed in
  // the wrong colour or cut by a page break: it belongs to that objective. With no objective
  // above it, it opens one whose French follows at the top of the next page.
  if ((continues || !wording.french) && objectives.length) objectives.push(mergeWording(objectives.pop(), wording));
  else objectives.push(wording);
}

function mergeWording(first, second) {
  if (!first) return second;
  return {
    french: joinLines([first.french, second.french]),
    firstLanguage: joinLines([first.firstLanguage, second.firstLanguage]),
  };
}

// ─── The standards (« Planification des apprentissages ») ────────────────────

// The planning table's columns, by their French header.
const PLANNING_COLUMNS = [
  { key: "learningObjective", header: /apprentissage/i },
  { key: "specificObjective", header: /sp[ée]cifique/i },
  { key: "contents", header: /contenus?/i },
  { key: "duration", header: /dur[ée]e/i },
];

// A printed line's words with where each starts, so a row can be cut into columns.
function wordsOf(line) {
  return line.text.split(" ").map((text, index) => ({ text, x: line.xs?.[index] ?? 0, colour: line.colour }));
}

// Every word of a table row, in reading order, sorted into the columns. Below the header
// the guide draws no rule between the specific objective, its contents and its length, so
// one "cell" can hold all three: each word goes to the column whose header starts left of it.
function rowByColumn(row, columns) {
  const byColumn = Object.fromEntries(PLANNING_COLUMNS.map((column) => [column.key, []]));
  for (const cell of row.filter(Boolean)) {
    for (const line of cell.lines) {
      const linesHere = new Map(); // column → this printed line's words in it
      for (const word of wordsOf(line)) {
        // A column's words can start a little left of its title (the title cell is inset).
        const column = [...columns].reverse().find((c) => word.x >= c.x0 - 10) ?? columns[0];
        if (!linesHere.has(column.key)) linesHere.set(column.key, []);
        linesHere.get(column.key).push(word.text);
      }
      for (const [key, words] of linesHere) byColumn[key].push({ colour: line.colour, text: words.join(" ") });
    }
  }
  return byColumn;
}

// The planning table's header spreads its titles over several rows ("Nisaru jukki" /
// "Objectif" / "spécifique"): a row belongs to it while its French holds nothing but those
// title words. The titles are pooled by column, then named.
const HEADER_WORDS = /^(?:objectif|d.apprentissage|sp[ée]cifique|contenus?|dur[ée]e|\s)*$/i;

// One edition prints the first-language title in black beside the French ("Njofnax a cang
// Objectif d'apprentissage"), so a short cell naming a column counts as a title too.
function isHeaderCell(cell) {
  const text = cellText(cell);
  return HEADER_WORDS.test(bilingual(cell.lines).french) || (text.length < 60 && PLANNING_COLUMNS.some((c) => c.header.test(text)));
}

function planningHeader(rows) {
  const titleByColumn = new Map();
  let headerRows = 0;
  for (const row of rows) {
    const cells = row.filter((cell) => cell && cellText(cell));
    if (!cells.length || !cells.every(isHeaderCell)) break;
    headerRows += 1;
    for (const cell of cells) titleByColumn.set(cell.x0, joinLines([titleByColumn.get(cell.x0) ?? "", bilingual(cell.lines).french]));
  }
  const columns = [];
  for (const [x0, title] of [...titleByColumn].sort(([a], [b]) => a - b)) {
    const column = PLANNING_COLUMNS.find((c) => c.header.test(title) && !columns.some((found) => found.key === c.key));
    if (column) columns.push({ key: column.key, x0 });
  }
  if (!columns.some((c) => c.key === "specificObjective")) return null;
  return { columns, headerRows };
}

// A row atop a new page that finishes the row before the break: its wording opens in
// French or in lower case, where a new objective opens with its first-language name.
function finishesTheRowAbove(lines) {
  const first = lines.find((line) => line.text.trim());
  return Boolean(first) && (!isFirstLanguage(first) || /^[\p{Ll}\d(]/u.test(first.text.trim()));
}

// "2 leçons de 2 séances chacune" → 2.
function lessonCountOf(duration) {
  const count = duration.match(/(\d+)\s*le[çc]ons?/i);
  return count ? Number(count[1]) : null;
}

/**
 * Read one domain's planning tables into its standards: Paliers, each with its
 * objectifs d'apprentissage, each with its objectifs spécifiques ({ french, firstLanguage,
 * contents, duration, lessons, pages }). The tables of Palier 2 and 3 often sit further on,
 * after Palier 1's integration situations, so the whole chapter is read; a "Palier N :" line
 * says which Palier the tables under it belong to.
 */
function readStandards(domain, blocks, report) {
  const paliers = new Map(); // number → { number, learningObjectives: [] }
  let palier = null;
  let columns = null;
  let lastRowPage = null;
  let readingStatement = false;
  let situation = null; // after a Palier's table closes: its integration situation's blocks
  let learningObjective = null;
  let specificObjective = null;
  for (const block of blocks) {
    if (block.kind === "line") {
      // "Palier 2 :", or after its first-language name: "Digand 1 /Palier 1 :" — which one
      // edition prints whole in the first language's colour, so the colour is not checked.
      const heading = normalizeText(block.line.text).match(/^(?:.{0,20}\/\s*)?Palier\s*(\d)\s*:?\s*$/i);
      if (heading) {
        palier = paliers.get(Number(heading[1])) ?? { number: Number(heading[1]), learningObjectives: [], integrationWeeks: [], situationBlocks: [] };
        paliers.set(palier.number, palier);
        learningObjective = specificObjective = null;
        readingStatement = !palier.statement;
        if (readingStatement) palier.statement = { french: "", firstLanguage: "" };
        situation = null;
        continue;
      }
      // Once a Palier's objectives are read, the text that follows is its integration situation.
      if (!situation && !readingStatement && palier?.learningObjectives.length && !isFurnitureLine(block.line.text)) {
        situation = palier.situationBlocks;
        columns = null;
      }
      if (situation) situation.push(block);
      else if (readingStatement && !/^\W*(?:\/\s*)?Apprentissages ponctuels/i.test(block.line.text) && !isFurnitureLine(block.line.text)) {
        appendWording(palier.statement, [block.line]);
      } else readingStatement = false;
      continue;
    }
    readingStatement = false;
    if (situation && !planningHeader(block.table.rows)) {
      situation.push(block);
      continue;
    }
    const header = planningHeader(block.table.rows);
    if (header) columns = header.columns;
    // Without its header, a table only carries on the planning table that the page before ended on
    // (most editions repeat the header on every page); other tables here are integration situations.
    else if (!columns || block.page !== lastRowPage + 1 || block.top > 130 || block.table.rows.length < 2) continue;
    if (!palier) {
      report.unplaced.push(`${domain.name}, p.${block.page}: a planning table before any "Palier N :" line.`);
      continue;
    }
    for (const row of block.table.rows.slice(header?.headerRows ?? 0)) {
      if (!row.some((cell) => cell && cellText(cell) && !isPageNumber(cellText(cell)))) continue;
      const opensPage = block.page !== lastRowPage;
      lastRowPage = block.page;
      const cells = rowByColumn(row, columns);
      // A Palier's table closes on its integration weeks ("Intégration", "Première intégration
      // interdisciplinaire"); what follows on the page is an integration situation's grid.
      const rowFrench = joinLines(PLANNING_COLUMNS.map((c) => bilingual(cells[c.key]).french));
      if (/int[ée]gration/i.test(rowFrench) && !/le[çc]ons?/i.test(rowFrench)) {
        palier.integrationWeeks.push(rowFrench);
        columns = null;
        situation = palier.situationBlocks;
        break;
      }
      const continues = opensPage && (learningObjective || specificObjective);
      const learningWording = bilingual(cells.learningObjective);
      if (LAYOUT_NOTE.test(learningWording.french)) {
        report.guideNotes.push(`${domain.name}, Palier ${palier.number}, p.${block.page}: "${learningWording.french}" — read as the objective above.`);
      } else if (cells.learningObjective.length) {
        if (continues && finishesTheRowAbove(cells.learningObjective)) appendWording(learningObjective, cells.learningObjective);
        else learningObjective = learningObjectiveNamed(palier, learningWording, block.page);
      }
      if (!cells.specificObjective.length && !cells.contents.length && !cells.duration.length) continue;
      if (!learningObjective) {
        report.unplaced.push(`${domain.name}, Palier ${palier.number}, p.${block.page}: an objectif spécifique with no objectif d'apprentissage.`);
        continue;
      }
      if (continues && specificObjective && finishesTheRowAbove(cells.specificObjective.length ? cells.specificObjective : cells.contents)) {
        appendWording(specificObjective, cells.specificObjective);
        appendWording(specificObjective.contents, cells.contents);
        specificObjective.duration = joinLines([specificObjective.duration, bilingual(cells.duration).french]);
      } else {
        specificObjective = {
          ...bilingual(cells.specificObjective),
          contents: bilingual(cells.contents),
          duration: bilingual(cells.duration).french,
          pages: [block.page],
        };
        learningObjective.specificObjectives.push(specificObjective);
        if (!learningObjective.pages.includes(block.page)) learningObjective.pages.push(block.page);
      }
      if (!specificObjective.pages.includes(block.page)) specificObjective.pages.push(block.page);
    }
  }
  for (const p of paliers.values()) p.learningObjectives = mergeRepeatedObjectives(p.learningObjectives);
  for (const p of paliers.values()) {
    // A table with no French at all is an integration situation's grid that followed the planning table.
    p.learningObjectives = p.learningObjectives.filter((lo) => {
      if (lo.french || lo.specificObjectives.some((so) => so.french)) return true;
      report.skippedTables.push(`${domain.name}, Palier ${p.number}, p.${lo.pages.join(", ")}: "${lo.firstLanguage.slice(0, 60)}" (no French).`);
      return false;
    });
    for (const lo of p.learningObjectives) {
      for (const so of lo.specificObjectives) so.lessons = lessonCountOf(so.duration);
      lo.specificObjectives = mergeRepeatedSpecificObjectives(lo.specificObjectives);
    }
  }
  return [...paliers.values()].sort((a, b) => a.number - b.number);
}

// "A fusionner avec la colonne au-dessus": an editor's note left in one guide's table.
const LAYOUT_NOTE = /fusionner avec la colonn/i;

// The objectif d'apprentissage a row names. The guide prints it again on every page its
// objectives run over, so a wording the Palier already holds is that same objective.
function learningObjectiveNamed(palier, wording, page) {
  const key = (text) => matchingKey(text).replace(/[.\s]+$/, "");
  const found = wording.french && palier.learningObjectives.find((lo) => key(lo.french) === key(wording.french));
  if (found) return found;
  const learningObjective = { ...wording, specificObjectives: [], pages: [page] };
  palier.learningObjectives.push(learningObjective);
  return learningObjective;
}

// The guide repeats an objectif d'apprentissage's cell on each page its objectives run
// over, and a repeat can open in the first language with its French on the next page, so
// only once a Palier is read are the repeats known: same French, same objective. A cell
// with no French under an objective (one guide's "A fusionner avec la colonne au-dessus")
// belongs to the objective above it.
function mergeRepeatedObjectives(learningObjectives) {
  const kept = [];
  const key = (text) => matchingKey(text).replace(/[.\s]+$/, "");
  for (const lo of learningObjectives) {
    const same = lo.french ? kept.find((k) => key(k.french) === key(lo.french)) : kept.at(-1);
    if (!same) {
      kept.push(lo);
      continue;
    }
    same.specificObjectives.push(...lo.specificObjectives);
    for (const page of lo.pages) if (!same.pages.includes(page)) same.pages.push(page);
  }
  return kept;
}

// One objectif spécifique can take several rows, one per content it is taught through
// ("Comparer des durées": "plus long que", then "plus rapide que"), each its own lessons.
// The standard is the objective: its rows become its list of contents, and their lessons
// add up. A row with no French carries on the row above.
function mergeRepeatedSpecificObjectives(specificObjectives) {
  const kept = [];
  const key = (text) => matchingKey(text).replace(/[.\s]+$/, "");
  for (const so of specificObjectives) {
    so.french = withoutTrailingContents(so.french, so.contents.french);
    const row = { contents: so.contents, duration: so.duration, lessons: so.lessons, pages: so.pages };
    const same = so.french ? kept.find((k) => key(k.french) === key(so.french)) : kept.at(-1);
    if (!same) {
      kept.push({ french: so.french, firstLanguage: so.firstLanguage, rows: [row], pages: [...so.pages] });
      continue;
    }
    if (!so.french && !so.duration) {
      appendWording(same.rows.at(-1).contents, [{ colour: "black", text: so.contents.french }, { colour: edition.firstLanguageColours[0], text: so.contents.firstLanguage }]);
    } else same.rows.push(row);
    for (const page of so.pages) if (!same.pages.includes(page)) same.pages.push(page);
  }
  for (const so of kept) so.lessons = so.rows.reduce((total, row) => total + (row.lessons ?? 0), 0);
  return kept;
}

// One edition repeats the contents at the end of the objective's own cell ("Classifier des
// solides familiers : Cube, pavé droit" beside "Cube, pavé droit"): the objective is what comes before.
function withoutTrailingContents(objective, contents) {
  const objectiveWords = objectiveKey(objective).split(" ");
  const contentWords = objectiveKey(contents).split(" ").filter(Boolean);
  if (!contentWords.length || contentWords.length >= objectiveWords.length) return objective;
  const tail = objectiveWords.slice(-contentWords.length).join(" ");
  if (tail !== contentWords.join(" ")) return objective;
  // Cut the printed text where its last `contentWords.length` words begin.
  const printedWords = objective.trim().split(/\s+/);
  let kept = printedWords.length;
  let wordsSeen = 0;
  while (kept > 0 && wordsSeen < contentWords.length) {
    kept -= 1;
    if (objectiveKey(printedWords[kept])) wordsSeen += objectiveKey(printedWords[kept]).split(" ").length;
  }
  return printedWords.slice(0, kept).join(" ").replace(/[\s:;,.]+$/, "");
}

function appendWording(target, lines) {
  const more = bilingual(lines);
  target.french = joinLines([target.french, more.french]);
  target.firstLanguage = joinLines([target.firstLanguage, more.firstLanguage]);
}

// ─── Page furniture ───────────────────────────────────────────────────────────

// Every page ends on the guide's running title and a little table holding the page number.
function isFurnitureLine(text) {
  return /^MOHEBS\s*\//i.test(text) || /^\d{1,3}$/.test(text.trim());
}

function isPageNumberTable(table) {
  return table.rows.flat().filter(Boolean).every((cell) => /^\d{0,3}$/.test(cellText(cell)));
}

// A table as lines of text, one per row, its cells joined by " | ".
function tableRowsAsLines(table) {
  return table.rows
    .map((row) => row.filter(Boolean).map(cellText).filter(Boolean).join(" | "))
    .filter(Boolean);
}

// The text of a run of blocks, in reading order, both languages, page furniture left out.
function blocksText(blocks) {
  const lines = [];
  for (const block of blocks) {
    if (block.kind === "line") {
      if (!isFurnitureLine(block.line.text)) lines.push(normalizeText(block.line.text));
    } else if (!isPageNumberTable(block.table)) {
      lines.push(...tableRowsAsLines(block.table).map(normalizeText));
    }
  }
  return lines.filter(Boolean).join("\n");
}

function pagesOfBlocks(blocks) {
  return [...new Set(blocks.map((block) => block.page))];
}

// ─── The methods (« Démarches ») ──────────────────────────────────────────────

const ORDINAL_WORDS = ["premi[èe]re", "deuxi[èe]me", "troisi[èe]me", "quatri[èe]me", "cinqui[èe]me", "sixi[èe]me", "septi[èe]me", "huiti[èe]me"];
const PHASE = new RegExp(`^(${ORDINAL_WORDS.join("|")})\\s+phase\\b\\s*(?:\\(e\\))?\\s*:?\\s*(.*)$`, "i");
// "Étude des nombres", "Démarche pour l'étude des objets géométriques", "Démarche d'enseignement".
const METHOD_TITLE = /^(?:[ÉE]tude des\s|D[ée]marche (?:pour|d))/i;
const LISTS_ITS_PHASES = /phases suivantes\s*:?$/i;
const BULLET = /^\s*o\s+/;

// A guide's bullets ("", "❖", "•") are symbols or private-use glyphs; drop them.
function withoutBullet(text) {
  return normalizeText(text).replace(/^[^\p{L}\d(«"]+/u, "");
}

function sentenceCase(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/**
 * Read one domain's « Démarches » into methods, each { name, intro, steps: [{ title, text, pages }], pages }.
 * A method opens on its title; its steps are its numbered phases ("Première phase : mise en
 * situation"), or, where the guide lists them instead ("… les phases suivantes :" then
 * "o Situations agies"), that list. The guide sometimes gives the phases twice — a summary,
 * then each in detail — and the detailed list is the method: the summary joins its introduction.
 * A domain whose phases come with no title (measure) gets the domain's own method name.
 */
function readMethods(domain, blocks) {
  const methods = [];
  let method = null;
  let step = null;
  let listing = false;
  const open = (name, page) => {
    method = { name, intro: [], steps: [], pages: [page] };
    methods.push(method);
    step = null;
    listing = false;
  };
  for (const block of blocks) {
    const lines = block.kind === "line" ? [block.line.text] : isPageNumberTable(block.table) ? [] : tableRowsAsLines(block.table);
    for (const raw of lines) {
      const text = withoutBullet(raw);
      if (!text || isFurnitureLine(text) || new RegExp(`^${domain.chapter}\\.5\\.?\\s`).test(text)) continue;
      if (METHOD_TITLE.test(text) && text.length < 70) {
        open(sentenceCase(text.replace(/[\s.:]+$/, "")), block.page);
        continue;
      }
      if (!method) open(domain.method, block.page);
      if (!method.pages.includes(block.page)) method.pages.push(block.page);
      const phase = text.match(PHASE);
      if (phase) {
        const ordinal = ORDINAL_WORDS.findIndex((word) => new RegExp(`^${word}$`, "i").test(phase[1])) + 1;
        if (ordinal === 1 && method.steps.length) {
          method.intro.push(...method.steps.map((s) => [s.title, ...s.text].join("\n")));
          method.steps = [];
        }
        step = { title: sentenceCase(phase[2].replace(/[\s.]+$/, "")) || `${sentenceCase(phase[1])} phase`, text: [], pages: [block.page], ordinal };
        method.steps.push(step);
        listing = false;
        continue;
      }
      if (LISTS_ITS_PHASES.test(text) && !method.steps.length) {
        method.intro.push(text);
        listing = true;
        continue;
      }
      if (listing && BULLET.test(raw)) {
        step = { title: sentenceCase(text.replace(/^o\s+/, "")), text: [], pages: [block.page], listed: true };
        method.steps.push(step);
        continue;
      }
      if (listing && step?.listed && /^[\p{Ll}(]/u.test(text)) {
        step.title = joinLines([step.title, text]);
        continue;
      }
      listing = false;
      if (step && !step.listed) {
        step.text.push(text);
        if (!step.pages.includes(block.page)) step.pages.push(block.page);
      } else method.intro.push(text);
    }
  }
  return methods;
}

// ─── The model lesson sheets (« Modèles de fiches ») ──────────────────────────

const SHEET_FIELDS = [
  { key: "palier", label: /^Palier\s*\d?\s*:/i },
  { key: "learningObjective", label: /^Objectif d.apprentissage\s*:/i },
  { key: "specificObjective", label: /^Objectif sp[ée]cifique\s*:/i },
  { key: "contents", label: /^Contenus?\s*:/i },
  { key: "means", label: /^Moyens\s*:/i },
  { key: "documentation", label: /^Documentation\s*:?/i },
];
// The stage table's columns, left to right: Étapes | the teacher's part | the learners' part.
// Their titles vary ("Activités de l'enseignant(e)", "Rôle de l'enseignant") and wrap over
// rows, so the header is found by its first title and the columns are taken in order.
const SHEET_COLUMN_KEYS = ["stage", "teacher", "learners"];
const STAGE_TITLE = /^\/?\s*[ÉE]tapes?$/i;
const SHEET_TITLE_WORDS = /^(?:activit[ée]s|des|de|l.enseignant\(?e?\)?|enseignant\(?e?\)?|apprenant\(?e?\)?s?|[ée]l[èe]ves|r[ôo]le|\s)*$/i;

function sheetHeaderRow(rows) {
  return rows.findIndex((row) => row.some((cell) => cell && STAGE_TITLE.test(bilingual(cell.lines).french)));
}

function isSheetTitleRow(row) {
  return row.filter((cell) => cell && cellText(cell)).every((cell) => SHEET_TITLE_WORDS.test(bilingual(cell.lines).french));
}

/**
 * Read one domain's model lesson sheets. A sheet opens on its little header table ("N° :",
 * "Étape", "Niveau", "Date", "Durée"), states its Palier and objectives in labelled lines
 * ("Objectif spécifique : Découvrir le sens de l'addition"), then runs one table — Étapes |
 * Activités de l'enseignant(e) | Activités des apprenants — over several pages. A row with
 * an empty first cell carries on the stage above it (a page break, or a long stage).
 */
function readModelSheets(domain, blocks, report) {
  const sheets = [];
  let sheet = null;
  let columns = null;
  let field = null;
  const open = (page) => {
    sheet = { pages: [page], fields: {}, firstLanguageLines: [], stages: [] };
    sheets.push(sheet);
    columns = null;
    field = null;
  };
  for (const block of blocks) {
    if (block.kind === "line") {
      if (isFurnitureLine(block.line.text)) continue;
      const text = normalizeText(block.line.text);
      const found = !isFirstLanguage(block.line) && SHEET_FIELDS.find((f) => f.label.test(text));
      // Not every sheet opens on its header table; one that does not opens on its first
      // labelled line once the sheet before it has its stages.
      if (found && (!sheet || sheet.stages.length)) open(block.page);
      if (!sheet) continue;
      if (isFirstLanguage(block.line)) {
        sheet.firstLanguageLines.push(text);
        continue;
      }
      if (found) {
        field = found.key;
        sheet.fields[field] = text.replace(found.label, "").trim();
      } else if (field) sheet.fields[field] = joinLines([sheet.fields[field], text]);
      continue;
    }
    const table = block.table;
    if (isPageNumberTable(table)) continue;
    if (/N°|Niveau/.test(tableRowsAsLines(table).join(" ")) && sheetHeaderRow(table.rows) < 0) {
      if (!sheet || sheet.stages.length) open(block.page);
      continue;
    }
    if (!sheet) continue;
    field = null;
    // A planning table among the sheets (one guide follows a sheet with its mental
    // arithmetic programme) is not a stage of the lesson.
    if (planningHeader(table.rows)) {
      report.skippedTables.push(`${domain.name}, p.${block.page}: a planning table among the model sheets ("${tableRowsAsLines(table).slice(2, 3).join("").slice(0, 60)}…").`);
      columns = null;
      continue;
    }
    if (!sheet.pages.includes(block.page)) sheet.pages.push(block.page);
    const headerAt = sheetHeaderRow(table.rows);
    if (headerAt >= 0) {
      columns = table.rows[headerAt]
        .filter((cell) => cell && cellText(cell))
        .sort((a, b) => a.x0 - b.x0)
        .slice(0, SHEET_COLUMN_KEYS.length)
        .map((cell, index) => ({ key: SHEET_COLUMN_KEYS[index], x0: cell.x0 }));
    }
    if (!columns?.length) continue;
    for (const row of table.rows.slice(headerAt + 1)) {
      if (isSheetTitleRow(row)) continue;
      const byColumn = {};
      for (const cell of row.filter((c) => c && cellText(c))) {
        const column = [...columns].reverse().find((c) => cell.x0 >= c.x0 - 12) ?? columns[0];
        byColumn[column.key] = mergeWording(byColumn[column.key], bilingual(cell.lines));
      }
      if (!Object.keys(byColumn).length) continue;
      const empty = { french: "", firstLanguage: "" };
      // The guide prints a stage's name again atop each page it runs over.
      const repeatsStage = byColumn.stage && sheet.stages.length && matchingKey(byColumn.stage.french) === matchingKey(sheet.stages.at(-1).stage.french);
      if (repeatsStage) delete byColumn.stage;
      if (byColumn.stage || !sheet.stages.length) {
        sheet.stages.push({ stage: byColumn.stage ?? empty, teacher: byColumn.teacher ?? empty, learners: byColumn.learners ?? empty });
      } else {
        const last = sheet.stages.at(-1);
        last.teacher = mergeWording(last.teacher, byColumn.teacher ?? empty);
        last.learners = mergeWording(last.learners, byColumn.learners ?? empty);
      }
    }
  }
  return sheets.filter((s) => s.stages.length);
}

// "Au terme de la leçon, l'apprenant doit être capable de classifier …" → "Classifier …".
function objectiveOfSheet(text) {
  const stated = cleanTitle(text).replace(
    /^Au terme de la (?:le[çc]on|s[ée]ance),?\s*(?:l.|les\s+)(?:apprenant|[ée]l[èe]ve)\(?e?\)?s?\s+(?:doit|doivent|devra|devront|est|sont|sera|seront)\s+(?:[êe]tre\s+)?(?:capables?|[àa] mesure)\s+(?:de\s+|d['’])(?:de\s+|d['’])?/i,
    "",
  );
  return sentenceCase(stated);
}

// A sheet's script as text: one paragraph per stage, the French.
function sheetScript(sheet, language) {
  const wordingIn = (wording) => (language === "french" ? wording.french : wording.firstLanguage);
  return sheet.stages
    .map((s) => [
      `${wordingIn(s.stage) || "—"}`,
      wordingIn(s.teacher) && `Enseignant(e) : ${wordingIn(s.teacher)}`,
      wordingIn(s.learners) && `Apprenants : ${wordingIn(s.learners)}`,
    ].filter(Boolean).join("\n"))
    .join("\n\n");
}

// ─── Matching the weekly objectives to the standards ──────────────────────────

const LITTLE_WORDS = new Set("les des une sur dans par pour avec aux est son ses leur leurs que qui".split(" "));

function wordsOfObjective(text) {
  return new Set(matchingKey(text).split(/[^\p{L}\d]+/u).filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !LITTLE_WORDS.has(w)));
}

// How much of the shorter wording the longer one holds, from 0 to 1.
function overlap(a, b) {
  const wordsA = wordsOfObjective(a);
  const wordsB = wordsOfObjective(b);
  if (!wordsA.size || !wordsB.size) return 0;
  const shared = [...wordsA].filter((w) => wordsB.has(w)).length;
  return shared / Math.min(wordsA.size, wordsB.size);
}

/**
 * The objectifs spécifiques a week's objective teaches. The weekly table and the planning
 * tables word the same objective a little differently, and a week often joins two of them
 * ("Découvrir les nombres 8 et 9. Composer, décomposer les nombres 8 et 9"), so a
 * standard matches when most of its words are in the week's wording. Failing that, the
 * closest one, if it is close enough; failing that, none (the lesson aligns to its Palier).
 */
function matchSpecificObjectives(text, palier) {
  const candidates = palier?.learningObjectives.flatMap((lo) => lo.specificObjectives.map((so) => ({ so, lo, score: overlap(text, so.french) }))) ?? [];
  const strong = candidates.filter((c) => c.score >= 0.8);
  if (strong.length) return { matches: strong, kind: "matched" };
  const best = candidates.sort((a, b) => b.score - a.score)[0];
  if (best && best.score >= 0.5) return { matches: [best], kind: "closest" };
  return { matches: [], kind: "palier" };
}

// ─── The graph ────────────────────────────────────────────────────────────────

class GraphBuilder {
  constructor() {
    this.nodes = new Map();
    this.relationships = new Map();
  }

  node(key, label, properties) {
    const id = stableId(`${label}|${key}`);
    if (!this.nodes.has(id)) this.nodes.set(id, { id, labels: [label], properties: { identifier: id, ...properties } });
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

// The first-language wording, under the edition's language code so the merged graph can
// hold every edition's wording side by side.
function inFirstLanguage(text) {
  return text ? { [edition.code]: text } : undefined;
}

function withoutEmpty(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ""));
}

function cleanTitle(text) {
  return normalizeText(text).replace(/[\s.;:]+$/, "");
}

function buildGraph({ weeks, palierStatements, standards, methodsByDomain, sheetsByDomain, situations }, report) {
  const graph = new GraphBuilder();
  const courseId = graph.node("course", "Course", {
    ...SOURCE_PROPS,
    description: `Mathématiques CI (${edition.language}) – Guide de l’enseignant(e)`,
    normalizedType: "Course",
    position: 1,
    audience: "teacher",
    metadata: { gradeLevel: "CI" },
  });
  const frameworkId = graph.node("framework", "StandardsFramework", {
    ...SOURCE_PROPS,
    description: "CBEB – Mathématiques, étape 1, niveau 1 (CI)",
    jurisdiction: "Sénégal",
    adoptionStatus: "Adopted",
    metadata: { provenance: "named-by-guide", citedAs: "Guide du CBEB, étape 1, niveau 1" },
  });

  // Standards: domain → Palier → objectif d'apprentissage → objectif spécifique.
  const standard = (key, properties, metadata) =>
    graph.node(`sfi|${key}`, "StandardsFrameworkItem", { ...SOURCE_PROPS, ...properties, metadata: withoutEmpty(metadata) });
  const palierIds = new Map(); // "domain|N" → { id, palier }
  for (const domain of DOMAINS) {
    const strandId = standard(domain.key, { description: domain.name, statementType: "strand", normalizedStatementType: "Standard Grouping" }, {
      provenance: "quoted-from-guide",
      mergeKey: domain.key,
    });
    graph.edge("hasChild", frameworkId, strandId);
    for (const palier of standards[domain.key]) {
      const fromWeeklyTable = palierStatements[palier.number]?.[domain.key];
      const statement = cleanTitle(palier.statement?.french || fromWeeklyTable?.french || "");
      const palierId = standard(`${domain.key}|${palier.number}`, {
        description: statement ? `Palier ${palier.number} : ${statement}` : `Palier ${palier.number}`,
        statementType: "substage",
        normalizedStatementType: "Standard Grouping",
      }, {
        provenance: "quoted-from-guide",
        palierNumber: palier.number,
        mergeKey: `Palier ${palier.number}`,
        firstLanguageText: inFirstLanguage(cleanTitle(palier.statement?.firstLanguage || fromWeeklyTable?.firstLanguage || "")),
        integrationWeeks: palier.integrationWeeks.length ? palier.integrationWeeks : undefined,
      });
      graph.edge("hasChild", strandId, palierId);
      palierIds.set(`${domain.key}|${palier.number}`, { id: palierId, palier });
      palier.learningObjectives.forEach((lo, loIndex) => {
        const loTitle = cleanTitle(lo.french);
        lo.id = standard(`${domain.key}|${palier.number}|${matchingKey(loTitle)}`, {
          description: loTitle,
          statementType: "expectation",
          normalizedStatementType: "Standard",
        }, {
          provenance: "quoted-from-guide",
          pages: lo.pages,
          mergeKey: objectiveKey(loTitle),
          firstLanguageText: inFirstLanguage(cleanTitle(lo.firstLanguage)),
          orderInGuide: loIndex + 1,
        });
        graph.edge("hasChild", palierId, lo.id);
        lo.specificObjectives.forEach((so, soIndex) => {
          const soTitle = cleanTitle(so.french);
          if (!soTitle) {
            report.unplaced.push(`${domain.name}, Palier ${palier.number}, p.${so.pages.join(", ")}: an objectif spécifique with no French ("${cleanTitle(so.firstLanguage).slice(0, 60)}"), left out.`);
            return;
          }
          so.id = standard(`${lo.id}|${matchingKey(soTitle)}`, {
            description: soTitle,
            statementType: "Objectif spécifique",
            normalizedStatementType: "Standard",
          }, {
            provenance: "quoted-from-guide",
            pages: so.pages,
            mergeKey: objectiveKey(soTitle),
            firstLanguageText: inFirstLanguage(cleanTitle(so.firstLanguage)),
            contents: so.rows.map((row) => cleanTitle(row.contents.french)).filter(Boolean),
            firstLanguageContents: inFirstLanguage(so.rows.map((row) => cleanTitle(row.contents.firstLanguage)).filter(Boolean)),
            lessons: so.lessons || undefined,
            orderInGuide: soIndex + 1,
          });
          graph.edge("hasChild", lo.id, so.id);
        });
      });
    }
  }

  // Methods, each a routine with its phases as steps.
  const routineIds = new Map(); // domain → [{ id, name }]
  for (const domain of DOMAINS) {
    routineIds.set(domain.key, []);
    for (const method of methodsByDomain[domain.key]) {
      const routineId = graph.node(`routine|${domain.key}|${matchingKey(method.name)}`, "InstructionalRoutine", {
        ...SOURCE_PROPS,
        description: [method.name, method.intro.join("\n")].filter(Boolean).join("\n\n"),
        metadata: { provenance: "quoted-from-guide", domain: domain.name, pages: method.pages, steps: method.steps.length },
      });
      method.steps.forEach((step, index) => {
        const stepId = graph.node(`routine-step|${domain.key}|${matchingKey(method.name)}|${index + 1}`, "InstructionalRoutine", {
          ...SOURCE_PROPS,
          description: [step.title, step.text.join("\n")].filter(Boolean).join("\n\n"),
          position: index + 1,
          metadata: { provenance: "quoted-from-guide", pages: step.pages },
        });
        graph.edge("hasPart", routineId, stepId);
      });
      routineIds.get(domain.key).push({ id: routineId, name: method.name });
      report.routines.push({ domain: domain.name, name: method.name, steps: method.steps.length, pages: method.pages });
    }
  }

  // Weeks and their lessons.
  const integrationWeeks = weeks.filter((week) => week.integration.length || week.interdisciplinary).map((week) => week.number);
  const evaluationWeek = weeks.find((week) => week.evaluation)?.number ?? null;
  const weekIds = new Map();
  for (const week of weeks) {
    const teaching = Object.keys(week.objectives).length > 0;
    const kind = week.evaluation ? "evaluation" : teaching ? "teaching" : "integration";
    const weekId = graph.node(`week|${week.number}`, "LessonGrouping", {
      ...SOURCE_PROPS,
      description: `Semaine ${week.number}`,
      normalizedType: "Lesson Grouping",
      groupName: "Semaine",
      position: week.number,
      metadata: withoutEmpty({
        kind,
        pages: week.pages,
        paliers: week.paliers,
        integration: week.integration.length ? week.integration.map((key) => DOMAINS.find((d) => d.key === key).name) : undefined,
        interdisciplinary: week.interdisciplinary?.french ? cleanTitle(week.interdisciplinary.french) : undefined,
      }),
    });
    weekIds.set(week.number, weekId);
    graph.edge("hasPart", courseId, weekId);

    DOMAINS.forEach((domain, domainIndex) => {
      const objectives = week.objectives[domain.key];
      if (!objectives?.length) return;
      const french = cleanTitle(joinLines(objectives.map((o) => o.french)));
      const firstLanguage = cleanTitle(joinLines(objectives.map((o) => o.firstLanguage)));
      const palierNumber = week.paliers[domain.key];
      const lessonId = graph.node(`lesson|${week.number}|${domain.key}`, "Lesson", {
        ...SOURCE_PROPS,
        description: french || firstLanguage,
        normalizedType: "Lesson",
        position: domainIndex + 1,
        metadata: withoutEmpty({ week: week.number, domain: domain.name, palier: palierNumber, pages: week.pages, firstLanguageText: inFirstLanguage(firstLanguage) }),
      });
      graph.edge("hasPart", weekId, lessonId);

      const palierEntry = palierIds.get(`${domain.key}|${palierNumber}`);
      const { matches, kind: alignment } = matchSpecificObjectives(french, palierEntry?.palier);
      for (const { so } of matches) graph.edge("hasEducationalAlignment", lessonId, so.id);
      if (!matches.length && palierEntry) graph.edge("hasEducationalAlignment", lessonId, palierEntry.id);
      report.alignments.push({ week: week.number, domain: domain.name, text: french, alignment, standards: matches.map(({ so }) => so.french) });

      const routine = routineFor(domain, routineIds.get(domain.key), french, palierNumber);
      if (routine) graph.edge("usesRoutine", lessonId, routine.id);
      else report.lessonsWithoutRoutine.push(`Semaine ${week.number}, ${domain.name}: ${french}`);

      for (const { so } of matches) (so.lessonIds ??= []).push(lessonId);
    });
  }

  // Model sheets: an Activity under the lesson whose objective the sheet names.
  for (const domain of DOMAINS) {
    sheetsByDomain[domain.key].forEach((sheet, index) => {
      const objective = objectiveOfSheet(sheet.fields.specificObjective ?? "") || cleanTitle(sheet.fields.learningObjective ?? "");
      const lessonId = lessonForSheet(objective, standards[domain.key], report, domain, sheet);
      const sheetId = graph.node(`sheet|${domain.key}|${index + 1}`, "Activity", {
        ...SOURCE_PROPS,
        description: `Fiche modèle – ${objective || domain.name}`,
        normalizedType: "Activity",
        educationalUse: "Instruction",
        position: 1,
        content: sheetScript(sheet, "french"),
        metadata: withoutEmpty({
          kind: "model lesson sheet",
          domain: domain.name,
          pages: sheet.pages,
          learningObjective: sheet.fields.learningObjective && cleanTitle(sheet.fields.learningObjective),
          specificObjective: objective,
          contents: sheet.fields.contents && cleanTitle(sheet.fields.contents),
          means: sheet.fields.means && cleanTitle(sheet.fields.means),
          stages: sheet.stages.map((s) => cleanTitle(s.stage.french)).filter(Boolean),
          firstLanguageText: inFirstLanguage(sheetScript(sheet, "firstLanguage")),
          firstLanguageHeader: inFirstLanguage(sheet.firstLanguageLines.join("\n")),
        }),
      });
      if (lessonId) graph.edge("hasPart", lessonId, sheetId);
      else graph.edge("hasPart", courseId, sheetId);
    });
  }

  // Integration, evaluation and interdisciplinary situations, as Assessments in their weeks.
  const assessment = (key, weekNumber, description, blocks, kind, domain) => {
    const text = blocksText(blocks);
    if (!/\p{L}{3}/u.test(text)) return;
    const id = graph.node(`assessment|${key}`, "Assessment", {
      ...SOURCE_PROPS,
      description,
      normalizedType: "Assessment",
      educationalUse: "Assessment",
      position: 1,
      content: text,
      metadata: withoutEmpty({ kind, domain: domain?.name, pages: pagesOfBlocks(blocks) }),
    });
    const weekId = weekNumber ? weekIds.get(weekNumber) : null;
    graph.edge("hasPart", weekId ?? courseId, id);
    if (!weekId) report.unplaced.push(`${description}: no week to hold it.`);
  };
  for (const domain of DOMAINS) {
    for (const palier of standards[domain.key]) {
      assessment(`integration|${domain.key}|${palier.number}`, integrationWeeks[palier.number - 1],
        `Intégration – ${domain.name}, palier ${palier.number}`, palier.situationBlocks, "integration", domain);
    }
    assessment(`evaluation|${domain.key}`, evaluationWeek, `Évaluation – ${domain.name}`, situations.evaluation[domain.key], "evaluation", domain);
  }
  situations.interdisciplinary.forEach((blocks, index) => {
    assessment(`interdisciplinary|${index + 1}`, integrationWeeks[index], `Situation interdisciplinaire ${index + 1}`, blocks, "interdisciplinary");
  });

  return graph;
}

// A key two editions agree on when they print the same objective: its words and numbers
// only — no accents, no case, no punctuation ("… de 21 à 25. Composer" = "… de 21 à 25 Composer",
// "de 6 à 20/utiliser" = "de 6 à 20: utiliser").
function objectiveKey(text) {
  return matchingKey(text).replace(/[^\p{L}\d]+/gu, " ").trim();
}

// The lesson a model sheet goes under: the first one aligned to the objective it names.
function lessonForSheet(objective, paliers, report, domain, sheet) {
  let best = null;
  for (const palier of paliers) {
    for (const lo of palier.learningObjectives) {
      for (const so of lo.specificObjectives) {
        const score = overlap(objective, so.french);
        if (so.lessonIds?.length && (!best || score > best.score)) best = { score, lessonId: so.lessonIds[0] };
      }
    }
  }
  if (best && best.score >= 0.6) return best.lessonId;
  report.unplacedSheets.push(`${domain.name}, p.${sheet.pages[0]}: "${objective}" — kept under the course.`);
  return null;
}

// The method a lesson is taught by: the domain's rules, first match wins.
function routineFor(domain, routines, text, palierNumber) {
  const rule = domain.methods.find((m) => m.when(text, palierNumber)) ?? domain.methods.at(-1);
  return routines.find((r) => rule.name.test(r.name)) ?? (routines.length === 1 ? routines[0] : null);
}

// ─── Report ───────────────────────────────────────────────────────────────────

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

function bulletList(items, none = "None.") {
  return items.length ? items.map((item) => `- ${item}`) : [none];
}

// A teaching week the weekly table gives fewer than four objectives.
function weeksMissingADomain(report) {
  const domainsByWeek = new Map();
  for (const a of report.alignments) domainsByWeek.set(a.week, [...(domainsByWeek.get(a.week) ?? []), a.domain]);
  const missing = [...domainsByWeek]
    .filter(([, domains]) => domains.length < DOMAINS.length)
    .map(([week, domains]) => `Semaine ${week}: no ${DOMAINS.filter((d) => !domains.includes(d.name)).map((d) => d.name).join(", ")} objective in the weekly table.`);
  return missing.length ? ["Weeks with a domain missing:", "", ...bulletList(missing), ""] : [];
}

// The report the experts review: what was built, and everything the script guessed or left out.
function writeReport(envelope, counts, sheetsByDomain, report) {
  const byAlignment = countBy(report.alignments, (a) => a.alignment);
  const guessed = report.alignments.filter((a) => a.alignment !== "matched");
  return [
    `# CI maths (${edition.language} edition): conversion report`,
    "",
    `Source: the Ministry's bilingual teacher's guide, ${edition.language}/French. ${envelope.nodes.length} nodes, ${envelope.relationships.length} edges.`,
    "",
    "## What was built",
    "",
    "| Node | Count |",
    "|---|---|",
    ...[...counts].map(([label, count]) => `| ${label} | ${count} |`),
    "",
    "## How each lesson is aligned",
    "",
    "Each lesson is one week's objective in one domain, read off the weekly table (section IV). It is aligned to the objectifs spécifiques of the planning tables (sections x.1) whose words it holds.",
    "",
    `- Matched: ${byAlignment.get("matched") ?? 0}`,
    `- Closest match only (check these): ${byAlignment.get("closest") ?? 0}`,
    `- No match, aligned to the Palier: ${byAlignment.get("palier") ?? 0}`,
    "",
    ...weeksMissingADomain(report),
    ...(guessed.length ? ["| Week | Domain | Weekly table says | Aligned to |", "|---|---|---|---|", ...guessed.map((a) => `| ${a.week} | ${a.domain} | ${a.text} | ${a.standards.join(" ; ") || "the Palier"} |`)] : []),
    "",
    "## Methods (routines)",
    "",
    "| Domain | Method | Steps | Pages |",
    "|---|---|---|---|",
    ...report.routines.map((r) => `| ${r.domain} | ${r.name} | ${r.steps} | ${r.pages.join(", ")} |`),
    "",
    ...(report.lessonsWithoutRoutine.length ? ["Lessons no method was found for:", "", ...bulletList(report.lessonsWithoutRoutine), ""] : []),
    "## Model lesson sheets",
    "",
    ...DOMAINS.map((domain) => `- ${domain.name}: ${sheetsByDomain[domain.key].length}`),
    "",
    ...(report.unplacedSheets.length ? ["Sheets whose objective matches no lesson:", "", ...bulletList(report.unplacedSheets), ""] : []),
    "## First-language words printed in black",
    "",
    "Read as first language because the rest of the guide prints them in colour:",
    "",
    ...bulletList([...report.recoloured].map(([phrase, pages]) => `"${phrase}" (p.${[...new Set(pages)].join(", ")})`)),
    "",
    "## Notes left in the guide, and tables skipped",
    "",
    ...bulletList([...report.guideNotes, ...report.skippedTables]),
    "",
    "## Not placed",
    "",
    ...bulletList(report.unplaced),
    "",
  ].join("\n");
}

function newReport() {
  return {
    unplaced: [],
    guideNotes: [],
    skippedTables: [],
    recoloured: new Map(), // phrase → pages
    routines: [], // { domain, name, steps, pages }
    alignments: [], // { week, domain, text, alignment: matched | closest | palier, standards }
    lessonsWithoutRoutine: [],
    unplacedSheets: [],
  };
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const report = newReport();
const pages = readGuide(guidePath);
const spans = partSpans(locateParts(pages));
// The pages before the weekly plan (foreword, glossary) are not read for the graph.
recolourMisprintedLines(pages, report, spans.get("weeklyPlan").start.page);
const { weeks, palierStatements } = readWeeklyPlan(contentOf(pages, spans.get("weeklyPlan")), pages, report);
// From one part's heading to another's: a domain's standards run from its chapter heading to
// its « Situation d'évaluation »; Palier 2 and 3's tables sit among the integration situations.
function spanBetween(fromKey, toKey) {
  return { start: spans.get(fromKey).start, end: spans.get(toKey).start };
}
const blocksBetween = (fromKey, toKey) => contentOf(pages, spanBetween(fromKey, toKey));
const standards = Object.fromEntries(
  DOMAINS.map((domain) => [domain.key, readStandards(domain, blocksBetween(`${domain.key}:chapter`, `${domain.key}:evaluation`), report)]),
);
const methodsByDomain = Object.fromEntries(DOMAINS.map((domain) => [domain.key, readMethods(domain, contentOf(pages, spans.get(`${domain.key}:methods`)))]));
const sheetsByDomain = Object.fromEntries(DOMAINS.map((domain) => [domain.key, readModelSheets(domain, contentOf(pages, spans.get(`${domain.key}:models`)), report)]));
const situations = {
  evaluation: Object.fromEntries(DOMAINS.map((domain) => [domain.key, blocksBetween(`${domain.key}:evaluation`, `${domain.key}:approaches`)])),
  interdisciplinary: splitInterdisciplinary(contentOf(pages, spans.get("interdisciplinary"))),
};

// « IX. Situations interdisciplinaires » holds one situation per Palier, each under its own heading.
function splitInterdisciplinary(blocks) {
  const parts = [];
  for (const block of blocks) {
    const heading = block.kind === "line" && /^9\.\d\.?\s+Situation/i.test(normalizeText(block.line.text));
    if (heading) parts.push([]);
    else if (parts.length) parts.at(-1).push(block);
  }
  return parts.filter((part) => /\p{L}{3}/u.test(blocksText(part)));
}

const graph = buildGraph({ weeks, palierStatements, standards, methodsByDomain, sheetsByDomain, situations }, report);
const envelope = graph.envelope();
writeFileSync(outPath, `${JSON.stringify(envelope, null, 2)}\n`);
const counts = countBy(envelope.nodes, (node) => node.labels[0] + (node.properties.statementType ? ` (${node.properties.statementType})` : node.properties.groupName ? ` (${node.properties.groupName})` : ""));
console.error(`convert-maths-guide: ${edition.language} — ${envelope.nodes.length} nodes, ${envelope.relationships.length} edges → ${outPath}`);
for (const [label, count] of counts) console.error(`  ${label}: ${count}`);
if (reportPath) writeFileSync(reportPath, writeReport(envelope, counts, sheetsByDomain, report));
