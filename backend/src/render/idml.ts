/*
 * The InDesign renderer: a block tree, written into a designer's template, out comes an .idml.
 *
 * The Word renderer lays a page out from the formatter's geometry. This one lays out nothing:
 * the look — styles, colours, master pages, where each frame sits — is in the TEMPLATE, an
 * .idml the formatter points at (`render.indesign.template`). The renderer keeps the template's
 * resources unchanged, keeps its MODEL PAGE and the pages the model page's `corps` frame
 * continues onto, and fills the model page's named frames:
 *
 *   • a frame named like a block style (`numero-lecon`) takes the top-level lines of that style;
 *   • every other block flows, in order, into the frame named `corps`, as one story — a line
 *     becomes a paragraph in its style, a picture an inline frame, a table an InDesign table.
 *
 * InDesign does the layout when the file is opened, which is why one flowing story is enough:
 * a longer directive pushes the rest down, as in Word. What the renderer cannot do is say
 * whether the page fits — only InDesign composes an InDesign page.
 *
 * A style is looked up in the page's domain group first (`AN/repere`), then at the top level.
 * A name the template does not define is a REFUSAL: an unstyled page that opens looking
 * finished is the failure the Word renderer already refuses. So is a face the page prints in
 * that the formatter does not pack (`render.indesign.fonts`): InDesign substitutes it silently.
 *
 * What the formatter's `render.indesign` adds to the template, all of it data:
 *   • `variantCharacterStyles` and `spans` — the character style of a line's words, by its
 *     variant (a gesture in italic, a spoken line in bold), and of the parts a pattern matches;
 *   • `tabSeparator` — the « | » in « Séance 1 | 30 min » becomes a tab where the paragraph
 *     style sets tab stops;
 *   • `floatTable` — a floated picture sits beside its lines, as a two-column table row.
 *
 * Proven on 2026-10-27 by backend/scripts/indesign/spike-idml.mjs, lesson 1 of the CI maths
 * pupil book; see docs/design-notes/indesign-export/README.md, « Spike result ».
 */
import type { RenderSpec } from "../kg-recipes/index.js";
import type { Block, Cell, DocumentTree, ImageRun, Run } from "./document.js";
import type { FontFace } from "./font-names.js";
import { cellParagraphStyle, cellSideInsetsPt, hasTabStops, printedFace, spaceAfterPt, readStyleIndex, styleDisplayName, type StyleIndex, type StyleKind } from "./idml-styles.js";
import { imageSize, type ImageSize } from "./image-size.js";
import { unzip, zip, type ZipEntry } from "./zip.js";

const PT_PER_CM = 72 / 2.54;
// InDesign's default cell inset, 4 pt a side: what a picture in a cell must leave free.
const CELL_INSETS_PT = 8;
// The height a picture gets when the formatter names no size for its role.
const DEFAULT_PICTURE_HEIGHT_CM = 2;
// The one frame that is not filled by style name: where everything else flows.
const BODY_FRAME = "corps";
const NORMAL_PARAGRAPH = "ParagraphStyle/$ID/NormalParagraphStyle";
const NO_CHARACTER_STYLE = "CharacterStyle/$ID/[No character style]";
const NO_OBJECT_STYLE = "ObjectStyle/$ID/[None]";
// A banner's paragraph keeps with the next two lines, so it never ends a page above a lone
// line of what it announces.
const KEEP_WITH_NEXT_LINES = 2;
const NO_BREAK_SPACE = " ";

/** A render the template cannot carry, with every reason found — not just the first. */
export class IdmlRefusal extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join("; "));
  }
}

// ── The template ──────────────────────────────────────────────────────────────────────────────

export type IdmlTemplate = {
  parts: Map<string, Buffer>;
  stylesXml: string;
  styleIds: Set<string>;
  styles: StyleIndex;
  /** The spread holding the model page: the one with a frame named `corps`. */
  modelSpreadPath: string;
  pageId: string;
  /*
   * The spreads kept in the output, in the template's order: the model page's, and every one
   * holding a frame the `corps` text continues into — the guide's séance 2 flows onto page 2.
   */
  keptSpreadPaths: string[];
  /** How many pages those spreads hold: the length of the page-numbering section. */
  keptPageCount: number;
  /** Each named frame on the model page: its story, and its width in points. */
  frames: Map<string, { storyId: string; widthPt: number }>;
  /** Stories the master pages carry (the footer): kept whatever the page holds. */
  masterStoryIds: Set<string>;
};

const text = (part: Buffer | undefined) => (part ? part.toString("utf8") : "");

/** Read a template .idml, or refuse it naming what it lacks. */
export function readIdmlTemplate(bytes: Buffer): IdmlTemplate {
  let parts: Map<string, Buffer>;
  try {
    parts = unzip(bytes);
  } catch {
    throw new IdmlRefusal(["the InDesign template is not an .idml (it is not a zip)"]);
  }
  const stylesXml = text(parts.get("Resources/Styles.xml"));
  if (!stylesXml || !parts.has("designmap.xml")) {
    throw new IdmlRefusal(["the InDesign template has no designmap.xml or Resources/Styles.xml — export it from InDesign as InDesign Markup (IDML)"]);
  }

  const modelSpreadPath = [...parts.keys()].find((path) => path.startsWith("Spreads/") && text(parts.get(path)).includes(`Name="${BODY_FRAME}"`));
  if (!modelSpreadPath) {
    throw new IdmlRefusal([`the InDesign template has no model page: no frame is named « ${BODY_FRAME} »`]);
  }
  const spread = text(parts.get(modelSpreadPath));
  const pageIds = [...spread.matchAll(/<Page Self="([^"]+)"/g)].map((m) => m[1]);
  if (pageIds.length !== 1) {
    throw new IdmlRefusal([`the InDesign template's model page must be alone on its spread (found ${pageIds.length} pages there)`]);
  }

  const masterStoryIds = new Set<string>();
  for (const [path, part] of parts) {
    if (!path.startsWith("MasterSpreads/")) continue;
    for (const m of text(part).matchAll(/ParentStory="([^"]+)"/g)) masterStoryIds.add(m[1]);
  }

  const keptSpreadPaths = spreadsOnTheBodyThread(parts, modelSpreadPath);
  return {
    parts,
    stylesXml,
    styleIds: new Set([...stylesXml.matchAll(/Self="((?:ParagraphStyle|CharacterStyle|ObjectStyle|TableStyle|CellStyle)\/[^"]+)"/g)].map((m) => m[1])),
    styles: readStyleIndex(stylesXml),
    modelSpreadPath,
    pageId: pageIds[0],
    keptSpreadPaths,
    keptPageCount: keptSpreadPaths.reduce((n, path) => n + [...text(parts.get(path)).matchAll(/<Page Self="/g)].length, 0),
    frames: namedFrames(spread),
    masterStoryIds,
  };
}

/*
 * The spreads the `corps` story runs through, following the frames' threads both ways from
 * the model page. A spread the thread never reaches — a sample page — is left out.
 */
function spreadsOnTheBodyThread(parts: Map<string, Buffer>, modelSpreadPath: string): string[] {
  const spreadPaths = designmapSpreadOrder(parts);
  const frames = new Map<string, { spreadPath: string; previous?: string; next?: string }>();
  let bodyFrameId: string | undefined;
  for (const spreadPath of spreadPaths) {
    for (const m of text(parts.get(spreadPath)).matchAll(/<TextFrame ([^>]*)>/g)) {
      const read = (name: string) => m[1].match(new RegExp(`(?:^| )${name}="([^"]+)"`))?.[1];
      const self = read("Self");
      if (!self) continue;
      const link = (id: string | undefined) => (id && id !== "n" ? id : undefined);
      frames.set(self, { spreadPath, previous: link(read("PreviousTextFrame")), next: link(read("NextTextFrame")) });
      if (spreadPath === modelSpreadPath && read("Name") === BODY_FRAME) bodyFrameId = self;
    }
  }
  const onThread = new Set<string>([modelSpreadPath]);
  for (const direction of ["previous", "next"] as const) {
    const seen = new Set<string>();
    for (let id = bodyFrameId; id && !seen.has(id); id = frames.get(id)?.[direction]) {
      seen.add(id);
      const frame = frames.get(id);
      if (frame) onThread.add(frame.spreadPath);
    }
  }
  return spreadPaths.filter((path) => onThread.has(path));
}

/** The template's spreads in the order its designmap lists them, which is page order. */
function designmapSpreadOrder(parts: Map<string, Buffer>): string[] {
  const listed = [...text(parts.get("designmap.xml")).matchAll(/<idPkg:Spread src="([^"]+)"/g)].map((m) => m[1]);
  return listed.filter((path) => parts.has(path));
}

/** The model page's named text frames: which story each one shows, and how wide it is. */
function namedFrames(spread: string): Map<string, { storyId: string; widthPt: number }> {
  const frames = new Map<string, { storyId: string; widthPt: number }>();
  for (const m of spread.matchAll(/<TextFrame [^>]*>[\s\S]*?<\/TextFrame>/g)) {
    const element = m[0];
    const name = element.match(/ Name="([^"]+)"/)?.[1];
    const storyId = element.match(/ ParentStory="([^"]+)"/)?.[1];
    if (!name || !storyId || name.startsWith("$ID/")) continue;
    const xs = [...element.matchAll(/<PathPointType Anchor="([-\d.e]+) [-\d.e]+"/g)].map((p) => Number(p[1]));
    frames.set(name, { storyId, widthPt: xs.length ? Math.max(...xs) - Math.min(...xs) : 0 });
  }
  return frames;
}

// ── Rendering ─────────────────────────────────────────────────────────────────────────────────

export type IdmlOptions = {
  spec: RenderSpec;
  /** The domain group styles are looked up in first, e.g. "AN". */
  styleGroup?: string;
  /** The language this file is in; French gets its no-break spaces. */
  lang?: string;
  /*
   * The faces the package carries (read from `render.indesign.fonts`). When given, every face
   * the page prints in must be one of them; left out, fonts are not checked.
   */
  fonts?: FontFace[];
};

export type IdmlLink = { fileName: string; data: Buffer };
export type IdmlOutput = { idml: Buffer; links: IdmlLink[] };

/*
 * Everything one render needs to remember while it writes: fresh ids, the pictures it has
 * linked, and every style it could not find (collected, so the refusal names them all).
 */
type Writer = {
  template: IdmlTemplate;
  options: IdmlOptions;
  media: Map<string, Buffer>;
  links: Map<string, IdmlLink & { size: ImageSize; format: string }>;
  missing: Set<string>;
  nextId: number;
  /** Each (paragraph style, character style) pair some words were printed in. */
  printedWith: Set<string>;
};

export function renderIdml(tree: DocumentTree, template: IdmlTemplate, options: IdmlOptions): IdmlOutput {
  const writer: Writer = {
    template,
    options,
    media: new Map(tree.media.map((m) => [m.name, m.data])),
    links: new Map(),
    missing: new Set(),
    nextId: 0,
    printedWith: new Set(),
  };
  checkDeclaredStyles(writer);

  const blocks = pictogramsRideTheNextLine(writer, tree.blocks);
  const { byFrame, body } = routeBlocksToFrames(template, blocks);
  const stories = new Map<string, string>();
  for (const [frameName, frame] of template.frames) {
    const place = { widthPt: frame.widthPt, paragraphStyle: NORMAL_PARAGRAPH };
    const storyXml = frameName === BODY_FRAME
      ? itemsXml(writer, picturesBesideTheirLines(writer, body, frame.widthPt), place)
      : blocksXml(writer, byFrame.get(frameName) ?? [], place);
    stories.set(frame.storyId, storyXml);
  }
  checkFaces(writer);

  if (writer.missing.size > 0) {
    throw new IdmlRefusal([...writer.missing]);
  }
  return {
    idml: assembleIdml(template, stories),
    links: [...writer.links.values()].map(({ fileName, data }) => ({ fileName, data })),
  };
}

/*
 * A top-level line whose style names a frame on the model page goes to that frame — the lesson
 * number to `numero-lecon`, the title to `titre-lecon`. Everything else is the body.
 */
function routeBlocksToFrames(template: IdmlTemplate, blocks: Block[]): { byFrame: Map<string, Block[]>; body: Block[] } {
  const byFrame = new Map<string, Block[]>();
  const body: Block[] = [];
  for (const block of blocks) {
    const frameName = block.kind === "line" ? block.style : undefined;
    if (frameName && frameName !== BODY_FRAME && template.frames.has(frameName)) {
      byFrame.set(frameName, [...(byFrame.get(frameName) ?? []), block]);
    } else {
      body.push(block);
    }
  }
  return { byFrame, body };
}

// ── Styles ────────────────────────────────────────────────────────────────────────────────────

/** The domain group first, then the top level; a name in neither is recorded as missing. */
function styleRef(writer: Writer, kind: StyleKind, name: string): string {
  const group = writer.options.styleGroup;
  const grouped = group ? `${kind}/${group}%3a${name}` : undefined;
  if (grouped && writer.template.styleIds.has(grouped)) return grouped;
  const top = `${kind}/${name}`;
  if (writer.template.styleIds.has(top)) return top;
  writer.missing.add(`the InDesign template has no ${kind} named « ${name} »${group ? ` (looked in ${group}/ and at the top level)` : ""}`);
  return top;
}

/*
 * A picture role with no object style is not a refusal: an object style is optional in
 * InDesign, and the picture still sizes from the formatter. A paragraph or table style is.
 */
function objectStyleFor(writer: Writer, role: string): string {
  const group = writer.options.styleGroup;
  const candidates = [group ? `ObjectStyle/${group}%3a${role}` : undefined, `ObjectStyle/${role}`];
  return candidates.find((id) => id && writer.template.styleIds.has(id)) ?? NO_OBJECT_STYLE;
}

/*
 * Whether an object style places its frame itself — anchored at a custom position, like the
 * pictograms hung in the margin. Such a frame takes no inline setting of its own, which would
 * override the style, and takes no line of its own either.
 */
function styleAnchorsItsFrame(writer: Writer, objectStyle: string): boolean {
  const xml = writer.template.stylesXml;
  const start = xml.indexOf(`Self="${objectStyle}"`);
  if (start < 0) return false;
  const openingTag = xml.slice(start, xml.indexOf(">", start));
  const element = xml.slice(start, xml.indexOf("</ObjectStyle>", start));
  return /EnableAnchoredObjectOptions="true"/.test(openingTag) && /AnchoredPosition="Anchored"/.test(element);
}

/*
 * Every style `render.indesign` names must be in the template — checked whether or not this
 * page happens to use it, so a misspelt name is refused on the first page rendered.
 */
function checkDeclaredStyles(writer: Writer): void {
  const indesign = writer.options.spec.indesign;
  if (!indesign) return;
  const declaredVariants = new Set((writer.options.spec.language?.variants ?? []).map((v) => v.id));
  const checkVariant = (variant: string, key: string) => {
    if (declaredVariants.size > 0 && !declaredVariants.has(variant)) {
      writer.missing.add(`render.indesign.${key} names a variant « ${variant} » that language.variants does not declare`);
    }
  };
  for (const [variant, style] of Object.entries(indesign.variantCharacterStyles ?? {})) {
    checkVariant(variant, "variantCharacterStyles");
    styleRef(writer, "CharacterStyle", style);
  }
  for (const span of indesign.spans ?? []) {
    if (typeof span.characterStyle === "string") {
      styleRef(writer, "CharacterStyle", span.characterStyle);
      continue;
    }
    for (const [variant, style] of Object.entries(span.characterStyle)) {
      checkVariant(variant, "spans");
      styleRef(writer, "CharacterStyle", style);
    }
  }
  if (indesign.floatTable) {
    styleRef(writer, "TableStyle", indesign.floatTable.style);
    styleRef(writer, "CellStyle", indesign.floatTable.style);
  }
}

/*
 * Every face some words print in must be packed: opened on a machine without it, InDesign
 * substitutes another font and says so only in a dialog.
 */
function checkFaces(writer: Writer): void {
  const packed = writer.options.fonts;
  if (!packed) return;
  const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
  const packedNames = packed.map((f) => `${f.family} ${f.face}`).join(", ") || "none";
  for (const pair of writer.printedWith) {
    const [paragraphStyle, characterStyle] = pair.split("\n");
    const face = printedFace(writer.template.styles, paragraphStyle, characterStyle);
    if (!face || packed.some((f) => same(f.family, face.family) && same(f.face, face.face))) continue;
    const via = characterStyle === NO_CHARACTER_STYLE ? styleDisplayName(paragraphStyle) : styleDisplayName(characterStyle);
    writer.missing.add(`the page prints in « ${face.family} ${face.face} » (style « ${via} »), which render.indesign.fonts does not pack (it packs ${packedNames}) — add the font file, or InDesign substitutes it`);
  }
}

/** The character style a line's words take: its variant's, else none. */
function lineCharacterStyle(writer: Writer, line: LineBlock): string {
  const name = line.variant ? writer.options.spec.indesign?.variantCharacterStyles?.[line.variant] : undefined;
  return name ? styleRef(writer, "CharacterStyle", name) : NO_CHARACTER_STYLE;
}

/** A span rule's style for this line, or undefined when the rule names none for its variant. */
function spanCharacterStyle(writer: Writer, choice: string | Record<string, string>, variant: string | undefined): string | undefined {
  const name = typeof choice === "string" ? choice : variant ? choice[variant] : undefined;
  return name ? styleRef(writer, "CharacterStyle", name) : undefined;
}

// ── Blocks ────────────────────────────────────────────────────────────────────────────────────

const isAnchoredPicture = (writer: Writer, run: Run) =>
  "image" in run && styleAnchorsItsFrame(writer, objectStyleFor(writer, run.image.role));

/*
 * A line holding only pictures that their style places elsewhere (a pictogram in the margin)
 * would print as an empty line. Its pictures ride the next line instead — into a table's first
 * cell when a table comes next — and are placed beside it by their style.
 */
function pictogramsRideTheNextLine(writer: Writer, blocks: Block[]): Block[] {
  const out: Block[] = [];
  let carried: Run[] = [];
  for (const block of blocks) {
    if (block.kind === "line" && block.runs.length > 0 && block.runs.every((run) => isAnchoredPicture(writer, run))) {
      carried.push(...block.runs);
      continue;
    }
    let next = block;
    if (next.kind === "table") {
      next = { ...next, rows: next.rows.map((row) => row.map((cell) => ({ ...cell, blocks: pictogramsRideTheNextLine(writer, cell.blocks) }))) };
    }
    out.push(carried.length > 0 ? prependRuns(next, carried) : next);
    carried = [];
  }
  // Nothing followed: the pictures stay on a line of their own rather than vanish.
  if (carried.length > 0) out.push({ kind: "line", runs: carried });
  return out;
}

function prependRuns(block: Block, runs: Run[]): Block {
  if (block.kind === "line") return { ...block, runs: [...runs, ...block.runs] };
  if (block.kind !== "table" || block.rows.length === 0 || block.rows[0].length === 0) return block;
  const [[firstCell, ...otherCells], ...otherRows] = block.rows;
  const [firstBlock, ...rest] = firstCell.blocks;
  const cellBlocks = firstBlock ? [prependRuns(firstBlock, runs), ...rest] : [{ kind: "line" as const, runs }];
  return { ...block, rows: [[{ ...firstCell, blocks: cellBlocks }, ...otherCells], ...otherRows] };
}

type LineBlock = Extract<Block, { kind: "line" }>;
type TableBlock = Extract<Block, { kind: "table" }>;

/*
 * Where blocks are being written: how wide it is, and the paragraph style a line with no
 * style of its own takes there — the document's normal one, or the one a cell style names.
 */
type Place = { widthPt: number; paragraphStyle: string };

function blocksXml(writer: Writer, blocks: Block[], place: Place): string {
  return itemsXml(writer, blocks.map((block) => ({ block })), place);
}

function itemsXml(writer: Writer, items: BodyItem[], place: Place): string {
  // An empty frame still needs one paragraph, or InDesign keeps the template's placeholder.
  if (items.length === 0) return paragraphXml(NORMAL_PARAGRAPH, "", true);
  return items.map((item, i) => {
    const last = i === items.length - 1;
    return "row" in item ? pictureRowXml(writer, item.row, place, last) : blockXml(writer, item.block, place, last);
  }).join("");
}

function blockXml(writer: Writer, block: Block, place: Place, last: boolean): string {
  switch (block.kind) {
    case "line": {
      const paragraphStyle = block.style ? styleRef(writer, "ParagraphStyle", block.style) : place.paragraphStyle;
      return paragraphXml(paragraphStyle, lineRunsXml(writer, block, paragraphStyle, place.widthPt), last, { pageBreak: block.pageBreak });
    }
    case "table":
      return paragraphXml(NORMAL_PARAGRAPH, characterRange(tableXml(writer, block, place.widthPt)), last, {
        pageBreak: block.pageBreak,
        keepWithNext: tableKeepsWithNext(writer, block),
      });
    // Spacing is the paragraph styles' job in InDesign; a `clear` has nothing to end, since
    // nothing floats — pictures are inline, placed by their style, or set beside their lines.
    case "spacer":
    case "clear":
      return "";
  }
}

/*
 * A banner never ends a page above what it announces: when the formatter says so of its
 * style (`blocks.<style>.keepWithNext`, the rule the Word renderer already follows), the
 * paragraph the table sits in keeps with the next lines. A banner's style is the table's or,
 * as the teacher sheet writes it, its cells'.
 */
function tableKeepsWithNext(writer: Writer, table: TableBlock): boolean {
  const styles = [table.style, ...table.rows.flat().map((cell) => cell.style)];
  return styles.some((style) => style !== undefined && writer.options.spec.blocks?.[style]?.keepWithNext === true);
}

const characterRange = (inner: string, characterStyle = NO_CHARACTER_STYLE) =>
  `<CharacterStyleRange AppliedCharacterStyle="${characterStyle}">${inner}</CharacterStyleRange>`;

type ParagraphSettings = { pageBreak?: "before"; keepWithNext?: boolean; overrides?: string };

/** One paragraph; the last one in a story or cell has no closing break, as InDesign writes it. */
function paragraphXml(styleId: string, inner: string, last: boolean, settings: ParagraphSettings = {}): string {
  const startsPage = settings.pageBreak === "before" ? ` StartParagraph="NextPage"` : "";
  const keeps = settings.keepWithNext ? ` KeepWithNext="${KEEP_WITH_NEXT_LINES}"` : "";
  return `<ParagraphStyleRange AppliedParagraphStyle="${styleId}"${startsPage}${keeps}${settings.overrides ?? ""}>${inner}${last ? "" : characterRange("<Br/>")}</ParagraphStyleRange>\n`;
}

/*
 * A line's runs. Its words take the line's character style — by variant — except where a
 * `spans` pattern restyles part of them; a picture takes none. Patterns match the words as
 * composed, across runs, and the later rule wins where two overlap.
 */
function lineRunsXml(writer: Writer, line: LineBlock, paragraphStyle: string, widthPt: number): string {
  const base = lineCharacterStyle(writer, line);
  const words = line.runs.map((run) => ("text" in run ? run.text : "")).join("");
  const styleAt = characterStylesByPosition(writer, line, words, base);
  const separator = writer.options.spec.indesign?.tabSeparator;
  const tabbed = separator !== undefined && hasTabStops(writer.template.styles, paragraphStyle);

  let offset = 0;
  return line.runs.map((run) => {
    if ("image" in run) return characterRange(pictureXml(writer, run.image, widthPt));
    // Typesetting replaces one character with one, so positions in the words still hold.
    const typeset = typesetFor(writer, run.text);
    const pieces = piecesByStyle(typeset, styleAt.slice(offset, offset + run.text.length), base);
    offset += run.text.length;
    return pieces.map(({ words: piece, style }) => {
      writer.printedWith.add(`${paragraphStyle}\n${style}`);
      const content = tabbed ? piece.split(separator).join("\t") : piece;
      return characterRange(`<Content>${escapeText(content)}</Content>`, style);
    }).join("");
  }).join("");
}

/** The character style of each position in a line's words: the base, then each span rule over it. */
function characterStylesByPosition(writer: Writer, line: LineBlock, words: string, base: string): string[] {
  const styleAt = Array<string>(words.length).fill(base);
  for (const span of writer.options.spec.indesign?.spans ?? []) {
    const style = spanCharacterStyle(writer, span.characterStyle, line.variant);
    const match = style ? new RegExp(span.pattern, "u").exec(words) : null;
    if (!style || !match) continue;
    styleAt.fill(style, match.index, match.index + match[0].length);
  }
  return styleAt;
}

/** A run's words cut where their character style changes; an empty run stays one piece. */
function piecesByStyle(words: string, styleAt: string[], base: string): { words: string; style: string }[] {
  if (words.length === 0) return [{ words, style: base }];
  const pieces: { words: string; style: string }[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const current = pieces[pieces.length - 1];
    if (current && current.style === styleAt[i]) current.words += words[i];
    else pieces.push({ words: words[i], style: styleAt[i] });
  }
  return pieces;
}

/*
 * French typography: the space before ? ! : ; » and after « does not break, so a closing
 * guillemet never starts a line alone. Compositions are typed with ordinary spaces.
 */
function typesetFor(writer: Writer, words: string): string {
  if (!writer.options.lang?.toLowerCase().startsWith("fr")) return words;
  return words.replace(/ ([?!:;»])/g, `${NO_BREAK_SPACE}$1`).replace(/« /g, `«${NO_BREAK_SPACE}`);
}

function tableXml(writer: Writer, table: TableBlock, widthPt: number): string {
  const columnCount = Math.max(...table.rows.map((row) => row.reduce((n, cell) => n + (cell.span ?? 1), 0)));
  const columnWidths = table.columnsCm
    ? table.columnsCm.map((cm) => cm * PT_PER_CM)
    : Array<number>(columnCount).fill(widthPt / columnCount);
  const id = newId(writer, "t");
  const tableStyle = table.style ? styleRef(writer, "TableStyle", table.style) : "TableStyle/$ID/[Basic Table]";

  const cells = table.rows.flatMap((row, r) => {
    let column = 0;
    return row.map((cell) => {
      // A cell names its own style when it differs from the table's — the evaluation box in a grid.
      const style = cell.style ?? table.style;
      const cellStyle = style ? styleRef(writer, "CellStyle", style) : "CellStyle/$ID/[None]";
      const place = { widthPt: spannedWidth(columnWidths, column, cell.span ?? 1) - CELL_INSETS_PT, paragraphStyle: paragraphStyleOfCell(writer, cellStyle) };
      const xml = cellXml(`${id}i${column}i${r}`, `${column}:${r}`, cell.span ?? 1, cellStyle, blocksXml(writer, cell.blocks, place));
      column += cell.span ?? 1;
      return xml;
    });
  }).join("\n");
  return tableShellXml(id, table.rows.length, columnWidths, tableStyle, cells);
}

function tableShellXml(id: string, rowCount: number, columnWidths: number[], tableStyle: string, cells: string): string {
  const rows = Array.from({ length: rowCount }, (_, r) => `<Row Self="${id}Row${r}" Name="${r}" AutoGrow="true" MinimumHeight="3"/>`).join("");
  const columns = columnWidths.map((w, c) => `<Column Self="${id}Column${c}" Name="${c}" SingleColumnWidth="${w}"/>`).join("");
  return `<Table Self="${id}" HeaderRowCount="0" FooterRowCount="0" BodyRowCount="${rowCount}" ColumnCount="${columnWidths.length}" AppliedTableStyle="${tableStyle}" TableDirection="LeftToRightDirection">${rows}${columns}\n${cells}</Table>`;
}

const spannedWidth = (widths: number[], from: number, span: number) =>
  widths.slice(from, from + span).reduce((sum, w) => sum + w, 0);

function cellXml(self: string, name: string, span: number, cellStyle: string, content: string): string {
  return `<Cell Self="${self}" Name="${name}" RowSpan="1" ColumnSpan="${span}" AppliedCellStyle="${cellStyle}" AppliedCellStylePriority="0">\n${content}</Cell>`;
}

/*
 * A line typed into a cell with no style of its own takes the paragraph style the template's
 * cell style names — the banner's bold white with its tab stop. Writing the normal paragraph
 * there instead would override the cell style, which is how the banners lost their look.
 */
function paragraphStyleOfCell(writer: Writer, cellStyle: string): string {
  return cellParagraphStyle(writer.template.styles, cellStyle) ?? NORMAL_PARAGRAPH;
}

// ── Pictures beside their lines ───────────────────────────────────────────────────────────────

type PictureRow = { picture: ImageRun; lines: LineBlock[]; pageBreak?: "before"; leftPt: number; rightPt: number };
type BodyItem = { block: Block } | { row: PictureRow };

const floatedPicture = (block: Block): ImageRun | undefined =>
  block.kind === "line" ? block.runs.find((run): run is { image: ImageRun } => "image" in run && run.image.float === true)?.image : undefined;

/*
 * With `render.indesign.floatTable`, a floated picture and the lines after it become one
 * table row: the lines on the left, the picture on the right. An anchored frame with text
 * wrap would do it in principle, but InDesign does not push anchored frames apart, so two
 * pictures close together overlap; a table row is as tall as its taller column.
 *
 * Only as many lines join as fit beside the picture — estimated, since only InDesign sets
 * type; the rest run full width after it. The group ends early at a banner, a page break,
 * or the next floated picture. Without `floatTable`, a floated picture stays inline.
 */
function picturesBesideTheirLines(writer: Writer, blocks: Block[], widthPt: number): BodyItem[] {
  const rule = writer.options.spec.indesign?.floatTable;
  if (!rule) return blocks.map((block) => ({ block }));
  const cellStyle = styleRef(writer, "CellStyle", rule.style);
  const items: BodyItem[] = [];
  for (let i = 0; i < blocks.length; ) {
    const block = blocks[i];
    const picture = floatedPicture(block);
    const size = picture && block.kind === "line" ? linkedPictureSize(writer, picture, widthPt) : undefined;
    if (!picture || !size || block.kind !== "line") {
      items.push({ block });
      i += 1;
      continue;
    }
    const rightPt = size.width + rule.gutterPt;
    const leftPt = widthPt - rightPt;
    const heightOf = lineHeightEstimate(writer, cellStyle, leftPt);
    // The picture's own line, without the picture; its page break moves to the row.
    const ownLine: LineBlock = { ...block, runs: block.runs.filter((run) => !("image" in run && run.image === picture)), pageBreak: undefined };
    const lines: LineBlock[] = ownLine.runs.length > 0 ? [ownLine] : [];
    let usedPt = lines.reduce((sum, line) => sum + heightOf(line), 0);
    i += 1;
    while (usedPt < size.height && i < blocks.length && joinsThePicture(blocks[i])) {
      const next = blocks[i] as LineBlock;
      lines.push(next);
      usedPt += heightOf(next);
      i += 1;
    }
    items.push({ row: { picture, lines, pageBreak: block.pageBreak, leftPt, rightPt } });
  }
  return items;
}

const joinsThePicture = (block: Block) => block.kind === "line" && !block.pageBreak && !floatedPicture(block);

/*
 * How tall a line will set in the row's left column: lines × leading, a line holding as many
 * characters as fit at the measured advance, plus the space its paragraph style leaves after
 * it. The column's text width is its width less the cell style's insets — both read from the
 * template, so the estimate follows the designer's settings.
 */
function lineHeightEstimate(writer: Writer, cellStyle: string, columnPt: number): (line: LineBlock) => number {
  const rule = writer.options.spec.indesign!.floatTable!;
  const styles = writer.template.styles;
  const insets = cellSideInsetsPt(styles, cellStyle);
  const textWidthPt = columnPt - (insets.left ?? CELL_INSETS_PT / 2) - (insets.right ?? CELL_INSETS_PT / 2);
  const cellParagraph = paragraphStyleOfCell(writer, cellStyle);
  return (line) => {
    const characters = line.runs.reduce((n, run) => n + ("text" in run ? run.text.length : 0), 0);
    const lineCount = Math.ceil((Math.max(1, characters) * rule.advancePt) / textWidthPt);
    const paragraphStyle = line.style ? styleRef(writer, "ParagraphStyle", line.style) : cellParagraph;
    return lineCount * rule.leadingPt + spaceAfterPt(styles, paragraphStyle);
  };
}

function linkedPictureSize(writer: Writer, image: ImageRun, roomPt: number): { width: number; height: number } | undefined {
  const link = linkFor(writer, image.media);
  return link ? pictureSizePt(writer.options.spec, image, link.size, roomPt) : undefined;
}

/** The row in the template's table and cell style; the picture's cell aligns it right. */
function pictureRowXml(writer: Writer, row: PictureRow, place: Place, last: boolean): string {
  const styleName = writer.options.spec.indesign!.floatTable!.style;
  const id = newId(writer, "t");
  const tableStyle = styleRef(writer, "TableStyle", styleName);
  const cellStyle = styleRef(writer, "CellStyle", styleName);
  const cellParagraph = paragraphStyleOfCell(writer, cellStyle);

  const lines = blocksXml(writer, row.lines, { widthPt: row.leftPt - CELL_INSETS_PT, paragraphStyle: cellParagraph });
  // Sized against the whole frame, as when it was measured: its column was cut to fit it.
  const picture = paragraphXml(cellParagraph, characterRange(pictureXml(writer, row.picture, place.widthPt)), true, {
    overrides: ` Justification="RightAlign" LeftIndent="0"`,
  });
  const cells = [cellXml(`${id}i0i0`, "0:0", 1, cellStyle, lines), cellXml(`${id}i1i0`, "1:0", 1, cellStyle, picture)].join("\n");
  const table = tableShellXml(id, 1, [row.leftPt, row.rightPt], tableStyle, cells);
  return paragraphXml(NORMAL_PARAGRAPH, characterRange(table), last, { pageBreak: row.pageBreak });
}

// ── Pictures ──────────────────────────────────────────────────────────────────────────────────

/*
 * A picture as InDesign links it: a file in the package's Links/ folder, named relative to the
 * .idml, so the package opens wherever it is unzipped (checked in InDesign, 2026-10-27).
 */
function linkFor(writer: Writer, mediaName: string) {
  const existing = writer.links.get(mediaName);
  if (existing) return existing;
  const data = writer.media.get(mediaName);
  if (!data) {
    writer.missing.add(`the tree names a picture « ${mediaName} » that its media list does not hold`);
    return null;
  }
  const format = pictureFormat(data);
  const size = imageSize(data);
  if (!format || !size) {
    writer.missing.add(`picture « ${mediaName} » is neither PNG nor JPEG (a vector picture is rasterized before this point)`);
    return null;
  }
  const link = { fileName: uniqueFileName(writer, mediaName, format.extension), data, size, format: format.label };
  writer.links.set(mediaName, link);
  return link;
}

function pictureFormat(data: Buffer): { extension: string; label: string } | null {
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { extension: "png", label: "$ID/Portable Network Graphics (PNG)" };
  if (data[0] === 0xff && data[1] === 0xd8) return { extension: "jpg", label: "$ID/JPEG" };
  return null;
}

/** An ASCII file name (the zip writer names entries in ASCII), unique within the package. */
function uniqueFileName(writer: Writer, mediaName: string, extension: string): string {
  const stem = mediaName.replace(/\.(png|jpe?g|svg)$/i, "").normalize("NFD").replace(/[^A-Za-z0-9._-]+/g, "-") || "picture";
  const taken = new Set([...writer.links.values()].map((link) => link.fileName));
  let fileName = `${stem}.${extension}`;
  for (let n = 2; taken.has(fileName); n += 1) fileName = `${stem}-${n}.${extension}`;
  return fileName;
}

/*
 * The size comes from the same knobs the Word renderer reads — the role's height, then the
 * formatter's width ceiling — and is capped by the frame or cell the picture sits in, keeping
 * its shape. The shape is the file's own, not the tree's rounded ratio.
 */
function pictureSizePt(spec: RenderSpec, image: ImageRun, pixels: ImageSize, roomPt: number): { width: number; height: number } {
  const aspect = pixels.width / pixels.height;
  const heightCm = spec.images?.inlineHeightCm?.[image.role] ?? spec.images?.maxHeightCm?.[image.role] ?? DEFAULT_PICTURE_HEIGHT_CM;
  let width = heightCm * aspect * PT_PER_CM;
  if (spec.images?.maxWidthCm !== undefined) width = Math.min(width, spec.images.maxWidthCm * PT_PER_CM);
  width = Math.min(width, roomPt);
  return { width, height: width / aspect };
}

function pictureXml(writer: Writer, image: ImageRun, roomPt: number): string {
  const link = linkFor(writer, image.media);
  if (!link) return "";
  const { width, height } = pictureSizePt(writer.options.spec, image, link.size, roomPt);
  const objectStyle = objectStyleFor(writer, image.role);
  const inline = styleAnchorsItsFrame(writer, objectStyle) ? "" : `<AnchoredObjectSetting AnchoredPosition="InlinePosition" AnchorYoffset="0"/>`;
  const scale = width / link.size.width;
  const corner = (x: number, y: number) => `<PathPointType Anchor="${x} ${y}" LeftDirection="${x} ${y}" RightDirection="${x} ${y}"/>`;
  return `<Rectangle Self="${newId(writer, "r")}" ContentType="GraphicType" AppliedObjectStyle="${objectStyle}" ItemTransform="1 0 0 1 0 0" StrokeWeight="0" StrokeColor="Swatch/None" FillColor="Swatch/None">` +
    `<Properties><PathGeometry><GeometryPathType PathOpen="false"><PathPointArray>${corner(0, 0)}${corner(0, height)}${corner(width, height)}${corner(width, 0)}</PathPointArray></GeometryPathType></PathGeometry></Properties>` +
    inline +
    `<Image Self="${newId(writer, "i")}" ItemTransform="${scale} 0 0 ${scale} 0 0">` +
    `<Properties><Profile type="string">$ID/None</Profile><GraphicBounds Left="0" Top="0" Right="${link.size.width}" Bottom="${link.size.height}"/></Properties>` +
    `<Link Self="${newId(writer, "l")}" LinkResourceURI="file:Links/${escapeAttribute(link.fileName)}" LinkResourceFormat="${link.format}" StoredState="Normal" LinkClassID="35906" LinkClientID="257" ShowInUI="true" CanEmbed="true" CanUnembed="true" CanPackage="true" ImportPolicy="NoAutoImport" ExportPolicy="NoAutoExport"/>` +
    `</Image></Rectangle>`;
}

// ── Assembly ──────────────────────────────────────────────────────────────────────────────────

// Ids the template never uses: InDesign's own are "u" + hex.
const newId = (writer: Writer, kind: string) => `zz${kind}${(writer.nextId += 1).toString(16)}`;

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (s: string) => escapeText(s).replace(/"/g, "&quot;");

/*
 * The new .idml: the template's resources and masters as they are, the model page's spread and
 * the spreads its body text continues onto, the filled stories, and a designmap that lists
 * only what is kept.
 */
function assembleIdml(template: IdmlTemplate, filled: Map<string, string>): Buffer {
  const keptStories = new Set([...template.masterStoryIds, ...filled.keys()]);
  const entries: ZipEntry[] = [{ name: "mimetype", data: template.parts.get("mimetype") ?? Buffer.from("application/vnd.adobe.indesign-idml-package"), store: true }];

  for (const [path, data] of template.parts) {
    if (path === "mimetype" || path === "designmap.xml" || path.endsWith("/")) continue;
    if (path.startsWith("Spreads/") && !template.keptSpreadPaths.includes(path)) continue;
    const storyId = path.match(/^Stories\/Story_(.+)\.xml$/)?.[1];
    if (storyId !== undefined && !keptStories.has(storyId)) continue;
    const content = storyId !== undefined && filled.has(storyId) ? Buffer.from(withParagraphs(text(data), filled.get(storyId)!)) : data;
    entries.push({ name: path, data: content });
  }
  entries.push({ name: "designmap.xml", data: Buffer.from(designmapFor(template, keptStories)) });
  return zip(entries);
}

/** A frame's story: the template's own wrapper, its paragraphs replaced. */
function withParagraphs(storyXml: string, paragraphs: string): string {
  const start = storyXml.indexOf("<ParagraphStyleRange");
  const end = storyXml.lastIndexOf("</Story>");
  const head = start >= 0 ? storyXml.slice(0, start) : storyXml.slice(0, end);
  return head + paragraphs + storyXml.slice(end);
}

function designmapFor(template: IdmlTemplate, keptStories: Set<string>): string {
  const pages = template.keptPageCount;
  return text(template.parts.get("designmap.xml"))
    .replace(/\s*<idPkg:Spread src="(Spreads\/[^"]+)"\s*\/>/g, (line, path) => (template.keptSpreadPaths.includes(path) ? line : ""))
    .replace(/\s*<idPkg:Story src="Stories\/Story_([^"]+)\.xml"\s*\/>/g, (line, id) => (keptStories.has(id) ? line : ""))
    .replace(/StoryList="[^"]*"/, `StoryList="${[...keptStories].join(" ")}"`)
    // The page numbering section starts on the model page and spans the pages kept.
    .replace(/<Section ([^>]*?)Length="\d+"/, `<Section $1Length="${pages}"`)
    .replace(/(<Section [^>]*?)PageStart="[^"]+"/, `$1PageStart="${template.pageId}"`)
    .replace(/(<Section [^>]*?)AlternateLayoutLength="\d+"/, `$1AlternateLayoutLength="${pages}"`);
}

/*
 * What a person opens: the .idml, its pictures in Links/, and the fonts in « Document fonts »,
 * the folder InDesign activates fonts from — without it, InDesign silently substitutes them.
 */
export function packageIdml(idmlName: string, output: IdmlOutput, fonts: { fileName: string; data: Buffer }[]): Buffer {
  return zip([
    { name: idmlName, data: output.idml },
    ...output.links.map((link) => ({ name: `Links/${link.fileName}`, data: link.data })),
    ...fonts.map((font) => ({ name: `Document fonts/${font.fileName}`, data: font.data })),
  ]);
}
