/*
 * What an InDesign template's styles say, read the way InDesign reads them: through `BasedOn`.
 *
 * A style sets only what differs from the style it is based on — « txt fr italique » sets the
 * face Italic and takes the family Andika from « txt fr ». So every question here (which
 * paragraph style a cell gives its text, whether a paragraph has tab stops, which font a line
 * prints in) walks the chain until a style answers.
 */
import type { FontFace } from "./font-names.js";

export type StyleKind = "ParagraphStyle" | "CharacterStyle" | "ObjectStyle" | "TableStyle" | "CellStyle";

/** One style element of Resources/Styles.xml: its opening tag, and what it encloses. */
type StyleElement = { openingTag: string; body: string };
export type StyleIndex = Map<string, StyleElement>;

// A style that comes with every InDesign document (`ParagraphStyle/$ID/[No paragraph style]`).
// Its font is InDesign's default, which no designer chose.
const isBuiltIn = (styleId: string) => styleId.includes("/$ID/");

const NO_PARAGRAPH_STYLE = "ParagraphStyle/$ID/[No paragraph style]";
// A cycle in BasedOn is not something InDesign writes, but reading one must still end.
const MAX_CHAIN = 32;

export function readStyleIndex(stylesXml: string): StyleIndex {
  const index: StyleIndex = new Map();
  const element = /<(ParagraphStyle|CharacterStyle|ObjectStyle|TableStyle|CellStyle) (Self="[^"]+"[^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  for (const m of stylesXml.matchAll(element)) {
    const self = m[2].match(/^Self="([^"]+)"/)![1];
    index.set(self, { openingTag: m[2], body: m[4] ?? "" });
  }
  return index;
}

/** The style it is based on, as a full id: InDesign writes a built-in one as a bare `$ID/…`. */
function basedOn(styleId: string, element: StyleElement): string | undefined {
  const value = element.body.match(/<BasedOn type="(?:string|object)">([^<]+)<\/BasedOn>/)?.[1];
  if (!value) return undefined;
  if (value.includes("/") && !value.startsWith("$ID/")) return value;
  return `${styleId.slice(0, styleId.indexOf("/"))}/${value}`;
}

/** The first answer up the chain, starting at the style itself. */
function inherited<T>(index: StyleIndex, styleId: string, read: (id: string, element: StyleElement) => T | undefined, stopAtBuiltIn = false): T | undefined {
  let id: string | undefined = styleId;
  for (let step = 0; id && step < MAX_CHAIN; step += 1) {
    if (stopAtBuiltIn && isBuiltIn(id)) return undefined;
    const element = index.get(id);
    if (!element) return undefined;
    const answer = read(id, element);
    if (answer !== undefined) return answer;
    id = basedOn(id, element);
  }
  return undefined;
}

const attribute = (element: StyleElement, name: string) => element.openingTag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

/**
 * The paragraph style a cell style gives the text typed into it — the banner's bold white —
 * or undefined when it gives none, and the text keeps the document's normal paragraph.
 */
export function cellParagraphStyle(index: StyleIndex, cellStyleId: string): string | undefined {
  const paragraph = inherited(index, cellStyleId, (_, element) => attribute(element, "AppliedParagraphStyle"));
  return paragraph && paragraph !== NO_PARAGRAPH_STYLE ? paragraph : undefined;
}

/** Whether a paragraph style sets tab stops (its own, or the ones it inherits). */
export function hasTabStops(index: StyleIndex, paragraphStyleId: string): boolean {
  return inherited(index, paragraphStyleId, (_, element) => {
    const tabList = element.body.match(/<TabList\b[^>]*?(\/>|>[\s\S]*?<\/TabList>)/)?.[0];
    return tabList === undefined ? undefined : tabList.includes("<ListItem");
  }) ?? false;
}

/*
 * The family and face a run prints in: the character style's, else the paragraph style's.
 * Built-in styles are not read — their font is InDesign's default, not the designer's — so a
 * run whose family only a built-in style names has none here, and is not checked.
 */
export function printedFace(index: StyleIndex, paragraphStyleId: string, characterStyleId: string): FontFace | undefined {
  const read = (name: "family" | "face") => (id: string, element: StyleElement) =>
    name === "family"
      ? element.body.match(/<AppliedFont type="string">([^<]+)<\/AppliedFont>/)?.[1]
      : attribute(element, "FontStyle");
  const family = inherited(index, characterStyleId, read("family"), true) ?? inherited(index, paragraphStyleId, read("family"), true);
  if (!family) return undefined;
  const face = inherited(index, characterStyleId, read("face"), true) ?? inherited(index, paragraphStyleId, read("face"), true) ?? "Regular";
  return { family, face };
}

/** « ParagraphStyle/AN%3abandeau-jour » → « AN:bandeau-jour », as a designer sees it. */
export const styleDisplayName = (styleId: string) => decodeURIComponent(styleId.slice(styleId.indexOf("/") + 1));

/** The space a paragraph style leaves after each paragraph, in points (0 when none is set). */
export function spaceAfterPt(index: StyleIndex, paragraphStyleId: string): number {
  return Number(inherited(index, paragraphStyleId, (_, element) => attribute(element, "SpaceAfter")) ?? 0);
}

/** A cell style's left and right text insets, in points, where it (or a style it is based on) sets them. */
export function cellSideInsetsPt(index: StyleIndex, cellStyleId: string): { left?: number; right?: number } {
  const read = (name: string) => inherited(index, cellStyleId, (_, element) => attribute(element, name));
  const left = read("LeftInset");
  const right = read("RightInset");
  return { left: left === undefined ? undefined : Number(left), right: right === undefined ? undefined : Number(right) };
}
