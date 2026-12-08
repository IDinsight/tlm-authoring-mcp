/*
 * The teacher guide in its real InDesign template — Leçon 31, French — against what the
 * client-side finisher made of it.
 *
 * Until 2026-12-08 a server-rendered guide page needed `postguide.py` (kept beside the
 * template in test/fixtures/indesign/) to keep page 2, style the banners, style the lines by
 * variant and set each floated picture beside its lines. The renderer now does all four from
 * the formatter's `render.indesign`; this suite pins that it does them the way the finisher
 * did, on the page the finisher was measured on (two pages in InDesign).
 *
 * Where the two differ, the finisher was guessing: it took a line to be spoken when the
 * other language's file lacked it, which made ten gestures and answers bold. The tree says
 * what each line is, so those ten follow its variant here.
 *
 * The tree is compose_section's output for the section (draft of 2026-12-08); the pictures
 * are stand-ins of the same shape, since only their size reaches the .idml.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readIdmlTemplate, renderIdml, IdmlRefusal } from "../idml.js";
import { splitByVariant } from "../variants.js";
import { unzip } from "../zip.js";
import { png } from "../../__tests__/index.js";
import type { DocumentTree } from "../document.js";
import type { RenderSpec } from "../../kg-recipes/index.js";

const FIXTURES = join(process.cwd(), "test", "fixtures");
const template = readIdmlTemplate(readFileSync(join(FIXTURES, "indesign", "gabarit-guide-modele.idml")));
const composed = JSON.parse(readFileSync(join(FIXTURES, "senegal-guide-l31-tree.json"), "utf8")) as { blocks: DocumentTree["blocks"]; media: { name: string }[] };

const BANDEAUX = ["semaine", "lecon", "jour", "os", "materiel", "seance", "phase-bleu", "phase-vert", "phase-orange", "phase-grisbleu"];

// The guide's Word formatter (what the InDesign one is stacked on), then the InDesign one.
const SPEC: RenderSpec = {
  images: { maxHeightCm: { amorce: 2.2, notion: 1.8, bande: 2.3, scene: 2.2 }, maxWidthCm: 7.5, inlineHeightCm: { "picto-section": 0.42, "picto-materiel": 0.5 } },
  blocks: Object.fromEntries(BANDEAUX.map((name) => [`bandeau-${name}`, { keepWithNext: true }])),
  language: { strategy: "per-file", variants: [{ id: "N", lang: "fr", inAllFiles: true }, { id: "FR", lang: "fr", fileSuffix: "-FR" }, { id: "WO", lang: "wo", fileSuffix: "-WO" }] },
  indesign: {
    template: "assets/indesign/gabarit-guide-modele.idml",
    tabSeparator: " | ",
    variantCharacterStyles: { N: "txt fr italique", FR: "txt fr bold", WO: "txt LN bold" },
    spans: [
      { pattern: "^(RÉPONSE|Travail juste)\\b.*$", characterStyle: "txt fr" },
      { pattern: "\\sRÉPONSES?\\s*:.*$", characterStyle: { FR: "txt fr", WO: "txt LN", N: "txt fr" } },
    ],
    floatTable: { style: "item", advancePt: 5.2, leadingPt: 13, gutterPt: 6 },
  },
};

/** A stand-in picture of each one's shape, 1000 px tall. */
function standInMedia(): DocumentTree["media"] {
  const shapes = new Map<string, number>();
  const collect = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!value || typeof value !== "object") return;
    const image = (value as { image?: { media: string; aspectRatio: number } }).image;
    if (image) shapes.set(image.media, image.aspectRatio);
    Object.values(value).forEach(collect);
  };
  collect(composed.blocks);
  return composed.media.map(({ name }) => ({ name, data: png(Math.round(1000 * (shapes.get(name) ?? 1)), 1000) }));
}

const frenchTree = splitByVariant({ blocks: composed.blocks, media: standInMedia() }, SPEC).find((v) => v.id === "FR")!.tree;
const ANDIKA = ["Regular", "Bold", "Italic"].map((face) => ({ family: "Andika", face }));

function renderFrench(fonts = ANDIKA) {
  const parts = unzip(renderIdml(frenchTree, template, { spec: SPEC, styleGroup: "AN", lang: "fr", fonts }).idml);
  return { parts, body: parts.get("Stories/Story_ugcorps.xml")!.toString("utf8") };
}

// Paragraphs holding no paragraph of their own: lines, not the paragraphs a table sits in.
const paragraphs = (xml: string) => [...xml.matchAll(/<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle\/([^"]+)"[^>]*>((?:(?!<ParagraphStyleRange)[\s\S])*?)<\/ParagraphStyleRange>/g)];
// French composition: the space before « : » and « ? » does not break.
const fr = (s: string) => s.replace(/ ([?:])/g, "\u00a0$1");
const words = (xml: string) => [...xml.matchAll(/<Content>([^<]*)<\/Content>/g)].map((m) => m[1]).join("");

describe("the guide's Leçon 31 in its InDesign template", () => {
  const { parts, body } = renderFrench();

  it("keeps both pages of the template, séance 2 starting the second", () => {
    expect([...parts.keys()].filter((name) => name.startsWith("Spreads/"))).toEqual(["Spreads/Spread_ugs1.xml", "Spreads/Spread_ugs2.xml"]);
    expect(parts.get("designmap.xml")!.toString("utf8")).toMatch(/<Section [^>]*Length="2"/);
    const seance2 = body.indexOf("SÉANCE 2");
    expect(body.lastIndexOf(`StartParagraph="NextPage"`, seance2)).toBeGreaterThan(body.lastIndexOf("</Table>", seance2));
  });

  it("writes each banner's words in the banner's paragraph style, the duration after a tab, kept with what follows", () => {
    const banners = paragraphs(body).filter(([, style]) => style.startsWith("bandeau-"));
    expect(banners).toHaveLength(16);
    const phase = banners.find(([, , inner]) => words(inner).startsWith("RÉVISION"))!;
    expect(phase[1]).toBe("bandeau-phase-bleu");
    expect(words(phase[2])).toBe("RÉVISION\t4 min");
    // One table per banner row (the header's three cells share one): each kept with what follows.
    const bannerTables = body.match(/<Table [^>]*AppliedTableStyle="TableStyle\/\$ID\/\[Basic Table\]"/g)!;
    expect(bannerTables).toHaveLength(14);
    expect(body.match(/KeepWithNext="2"/g)).toHaveLength(14);
  });

  it("prints gestures in italic, spoken lines in bold, and answers in roman", () => {
    const styleOf = (start: string) => {
      const line = paragraphs(body).find(([, style, inner]) => style === "puce" && words(inner).startsWith(start))!;
      return [...line[2].matchAll(/AppliedCharacterStyle="CharacterStyle\/([^"]+)"><Content>([^<]*)/g)].map((m) => [m[1], m[2]]);
    };
    expect(styleOf("E. pose sur la table")).toEqual([["txt fr italique", "E. pose sur la table sept cauris, groupés en tas."]]);
    expect(styleOf("Combien y a-t-il")).toEqual([["txt fr bold", fr("Combien y a-t-il de cauris ? Comptons ensemble.")], ["txt fr", fr(" RÉPONSE : 7")]]);
    expect(styleOf(fr("RÉPONSE : 9."))).toEqual([["txt fr", fr("RÉPONSE : 9.")]]);
    expect(styleOf("Travail juste")[0][0]).toBe("txt fr");
  });

  it("sets the 11 floated pictures beside the same lines as the finisher did", () => {
    const rows = [...body.matchAll(/<Table [^>]*AppliedTableStyle="TableStyle\/item"[\s\S]*?<\/Table>/g)].map((m) => m[0]);
    const linesBeside = rows.map((row) => paragraphs(row.split(/<Cell /)[1]).length);
    expect(linesBeside).toEqual([3, 2, 3, 2, 2, 3, 2, 3, 2, 2, 2]);
    // The picture's column is the picture and 6 pt: the opening scene, 2.2 cm tall, is 111.7 pt wide.
    expect(rows[0]).toMatch(/SingleColumnWidth="117\.7\d*"/);
  });

  it("refuses the page while the italic face is not packed", () => {
    const withoutItalic = ANDIKA.filter((font) => font.face !== "Italic");
    expect(() => renderFrench(withoutItalic)).toThrow(IdmlRefusal);
    expect(() => renderFrench(withoutItalic)).toThrow(/« Andika Italic » \(style « txt fr italique »\)/);
  });
});
