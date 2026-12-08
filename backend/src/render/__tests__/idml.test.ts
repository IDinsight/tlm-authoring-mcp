/*
 * The InDesign renderer, against an INVENTED template.
 *
 * Nothing here is any subject's vocabulary — no lesson, no domain colour, no pictogram name —
 * so the renderer stays generic: it knows named frames, style names and groups, never a page
 * of the pupil book. The template is a few hand-written XML parts, the smallest an .idml can be
 * and still carry what the renderer reads.
 */
import { describe, it, expect } from "vitest";
import { readIdmlTemplate, renderIdml, packageIdml, IdmlRefusal } from "../idml.js";
import { unzip, zip } from "../zip.js";
import { inventedTemplate, png } from "../../__tests__/index.js";
import type { Block, Cell, DocumentTree } from "../document.js";
import type { RenderSpec } from "../../kg-recipes/index.js";

const SPEC: RenderSpec = { images: { maxHeightCm: { photo: 2 }, inlineHeightCm: { icon: 1 } } };
const tree = (blocks: DocumentTree["blocks"], media: DocumentTree["media"] = []): DocumentTree => ({ blocks, media });

function render(t: DocumentTree, options: Partial<Parameters<typeof renderIdml>[2]> = {}, template = inventedTemplate()) {
  const output = renderIdml(t, readIdmlTemplate(template), { spec: SPEC, ...options });
  const parts = unzip(output.idml);
  const part = (name: string) => parts.get(name)?.toString("utf8") ?? "";
  return { output, parts, part, label: part("Stories/Story_s-label.xml"), body: part("Stories/Story_s-body.xml") };
}

describe("readIdmlTemplate", () => {
  it("finds the model page by its `corps` frame, and each named frame's story and width", () => {
    const template = readIdmlTemplate(inventedTemplate());
    expect(template.modelSpreadPath).toBe("Spreads/Spread_model.xml");
    expect(template.pageId).toBe("p-model");
    expect(template.frames.get("corps")).toEqual({ storyId: "s-body", widthPt: 400 });
    expect(template.frames.get("label")?.storyId).toBe("s-label");
    expect(template.masterStoryIds).toEqual(new Set(["s-master"]));
  });

  it("refuses a template with no model page, saying what is missing", () => {
    const parts = unzip(inventedTemplate());
    parts.set("Spreads/Spread_model.xml", Buffer.from(`<Spread><Page Self="p-model"/></Spread>`));
    const broken = zip([...parts].map(([name, data]) => ({ name, data, store: name === "mimetype" })));
    expect(() => readIdmlTemplate(broken)).toThrow(/no frame is named « corps »/);
  });
});

describe("renderIdml — frames, styles, assembly", () => {
  it("sends a line styled like a frame's name to that frame, and everything else into corps", () => {
    const { label, body } = render(tree([
      { kind: "line", style: "label", runs: [{ text: "Unit 3" }] },
      { kind: "line", style: "body", runs: [{ text: "First line" }] },
      { kind: "line", style: "body", runs: [{ text: "Second line" }] },
    ]));
    expect(label).toContain("<Content>Unit 3</Content>");
    expect(label).not.toContain("PLACEHOLDER");
    expect(body).toContain("<Content>First line</Content>");
    expect(body).toContain("<Content>Second line</Content>");
    expect(body).not.toContain("Unit 3");
    // Two paragraphs: one break between them, none after the last.
    expect(body.match(/<Br\/>/g)).toHaveLength(1);
  });

  it("keeps only the model page, the filled stories and the masters' stories, and says so in the designmap", () => {
    const { parts, part } = render(tree([{ kind: "line", style: "body", runs: [{ text: "x" }] }]));
    expect(parts.has("Spreads/Spread_sample.xml")).toBe(false);
    expect(parts.has("Stories/Story_s-sample.xml")).toBe(false);
    expect(parts.has("Stories/Story_s-master.xml")).toBe(true);
    const designmap = part("designmap.xml");
    expect(designmap).not.toContain("Spread_sample");
    expect(designmap).not.toContain("Story_s-sample");
    expect(designmap).toMatch(/<Section [^>]*Length="1"[^>]*PageStart="p-model"[^>]*AlternateLayoutLength="1"/);
  });

  it("writes `mimetype` first and uncompressed, as InDesign requires", () => {
    const { output } = render(tree([]));
    expect(output.idml.readUInt16LE(8)).toBe(0); // method of the first entry: stored
    expect(output.idml.subarray(30, 38).toString("ascii")).toBe("mimetype");
  });

  it("looks a style up in the page's group first, then at the top level", () => {
    const grouped = render(tree([{ kind: "line", style: "heading", runs: [{ text: "x" }] }]), { styleGroup: "G1" }).body;
    expect(grouped).toContain(`AppliedParagraphStyle="ParagraphStyle/G1%3aheading"`);
    const topLevel = render(tree([{ kind: "line", style: "heading", runs: [{ text: "x" }] }]), { styleGroup: "G2" }).body;
    expect(topLevel).toContain(`AppliedParagraphStyle="ParagraphStyle/heading"`);
  });

  it("refuses a page whose styles the template does not define, naming every one", () => {
    const attempt = () => render(tree([
      { kind: "line", style: "shout", runs: [{ text: "x" }] },
      { kind: "table", style: "boxed", rows: [[{ blocks: [] }]] },
    ]));
    expect(attempt).toThrow(IdmlRefusal);
    try { attempt(); } catch (error) {
      expect((error as IdmlRefusal).problems.join(" ")).toMatch(/ParagraphStyle named « shout »/);
      expect((error as IdmlRefusal).problems.join(" ")).toMatch(/TableStyle named « boxed »/);
    }
  });

  it("starts a paragraph on the next page for a block that breaks before itself", () => {
    const { body } = render(tree([{ kind: "line", style: "body", pageBreak: "before", runs: [{ text: "x" }] }]));
    expect(body).toContain(`StartParagraph="NextPage"`);
  });

  it("gives French its no-break spaces, and leaves other languages alone", () => {
    const line = tree([{ kind: "line", style: "body", runs: [{ text: "« Quoi ? » Voilà : fini" }] }]);
    expect(render(line, { lang: "fr" }).body).toContain("« Quoi ? » Voilà : fini");
    expect(render(line, { lang: "wo" }).body).toContain("« Quoi ? » Voilà : fini");
  });
});

describe("renderIdml — pictures", () => {
  it("links a picture from Links/, relative to the file, sized by its role and capped by the room it has", () => {
    // A 10:1 band at the role's 2 cm height would be 20 cm wide; the 400 pt frame holds 14.1 cm.
    const { output, body } = render(tree(
      [{ kind: "line", runs: [{ image: { media: "band one", role: "photo", aspectRatio: 10 } }] }],
      [{ name: "band one", data: png(1000, 100) }],
    ));
    expect(body).toContain(`LinkResourceURI="file:Links/band-one.png"`);
    expect(body).toContain(`<AnchoredObjectSetting AnchoredPosition="InlinePosition"`);
    expect(body).toMatch(/<PathPointType Anchor="400 40"/); // width capped at 400 pt, shape kept
    expect(output.links).toEqual([{ fileName: "band-one.png", data: expect.any(Buffer) }]);
  });

  it("lets a picture whose style anchors it ride the next line, with no inline setting of its own", () => {
    const { body } = render(tree(
      [
        { kind: "line", runs: [{ image: { media: "mark", role: "icon", aspectRatio: 1 } }] },
        { kind: "line", style: "body", runs: [{ text: "Beside the mark" }] },
      ],
      [{ name: "mark", data: png(100, 100) }],
    ));
    // One paragraph, not two: the icon sits in the text's paragraph.
    expect(body.match(/<ParagraphStyleRange/g)).toHaveLength(1);
    expect(body.indexOf("ObjectStyle/icon")).toBeLessThan(body.indexOf("Beside the mark"));
    expect(body).not.toContain("InlinePosition");
  });

  it("refuses a picture the media list does not hold", () => {
    expect(() => render(tree([{ kind: "line", runs: [{ image: { media: "ghost", role: "photo", aspectRatio: 1 } }] }]))).toThrow(/« ghost »/);
  });
});

describe("renderIdml — tables", () => {
  it("writes column widths from the tree, and lets a cell name its own style over the table's", () => {
    const { body } = render(tree([{
      kind: "table",
      style: "grid",
      columnsCm: [5, 10],
      rows: [[
        { style: "alert", blocks: [{ kind: "line", style: "body", runs: [{ text: "Left" }] }] },
        { blocks: [{ kind: "line", style: "body", runs: [{ text: "Right" }] }] },
      ]],
    }]), { styleGroup: "G1" });
    expect(body).toContain(`AppliedTableStyle="TableStyle/grid"`);
    expect(body).toMatch(/SingleColumnWidth="141\.7/);
    expect(body).toMatch(/Name="0:0"[^>]*AppliedCellStyle="CellStyle\/G1%3aalert"/);
    expect(body).toMatch(/Name="1:0"[^>]*AppliedCellStyle="CellStyle\/grid"/);
  });
});

describe("renderIdml — the pages the body text runs onto", () => {
  it("keeps a page the `corps` frame continues onto, and numbers both pages, still dropping the sample", () => {
    const { parts, part } = render(tree([{ kind: "line", style: "body", runs: [{ text: "x" }] }]), {}, inventedTemplate({ continued: true }));
    expect(parts.has("Spreads/Spread_next.xml")).toBe(true);
    expect(parts.has("Spreads/Spread_sample.xml")).toBe(false);
    const designmap = part("designmap.xml");
    expect(designmap).toContain(`<idPkg:Spread src="Spreads/Spread_next.xml"/>`);
    expect(designmap).toMatch(/<Section [^>]*Length="2"[^>]*PageStart="p-model"[^>]*AlternateLayoutLength="2"/);
  });
});

/*
 * What a teacher-sheet formatter declares on top of the template, in invented names: lines
 * of variant G are gestures, S are spoken; an answer goes back to plain.
 */
const SHEET_SPEC: RenderSpec = {
  images: { maxHeightCm: { photo: 2 } },
  blocks: { banner: { keepWithNext: true } },
  language: { strategy: "per-file", variants: [{ id: "G", lang: "fr", inAllFiles: true }, { id: "S", lang: "fr" }] },
  indesign: {
    template: "t.idml",
    tabSeparator: " | ",
    variantCharacterStyles: { G: "gesture", S: "said" },
    spans: [
      { pattern: "^ANSWER\\b.*$", characterStyle: "plain" },
      { pattern: "\\sANSWER\\s*:.*$", characterStyle: { S: "plain" } },
    ],
  },
};
const sheet = (t: DocumentTree, options: Partial<Parameters<typeof renderIdml>[2]> = {}) => render(t, { spec: SHEET_SPEC, ...options });
const banner = (words: string, extra: Partial<Cell> = {}): Block => ({ kind: "table", rows: [[{ style: "banner", blocks: [{ kind: "line", runs: [{ text: words }] }], ...extra }]] });

describe("renderIdml — banners", () => {
  it("gives a cell's unstyled line the paragraph style its cell style names, its separator a tab", () => {
    const { body } = sheet(tree([banner("Part 1 | 4 min")]), { styleGroup: "G1" });
    expect(body).toMatch(/AppliedCellStyle="CellStyle\/G1%3abanner"[^>]*>\n<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle\/banner">/);
    expect(body).toContain("<Content>Part 1\t4 min</Content>");
  });

  it("keeps the normal paragraph in a cell whose style names none, and the separator where no tab stop is set", () => {
    const { body } = sheet(tree([{ kind: "table", style: "grid", rows: [[{ blocks: [{ kind: "line", runs: [{ text: "a | b" }] }] }]] }]));
    expect(body).toMatch(/AppliedCellStyle="CellStyle\/grid"[^>]*>\n<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle\/\$ID\/NormalParagraphStyle">/);
    expect(body).toContain("<Content>a | b</Content>");
  });

  it("keeps a banner with what follows when the formatter says so of its style, and nothing else", () => {
    const { body } = sheet(tree([banner("Part 1"), { kind: "table", style: "grid", rows: [[{ blocks: [] }]] }]));
    const anchors = body.match(/<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle\/\$ID\/NormalParagraphStyle"[^>]*>/g)!;
    expect(anchors[0]).toContain(`KeepWithNext="2"`);
    expect(body.match(/KeepWithNext=/g)).toHaveLength(1);
  });
});

describe("renderIdml — character styles by variant and by pattern", () => {
  const characterStyles = (xml: string) => [...xml.matchAll(/AppliedCharacterStyle="CharacterStyle\/([^"]+)"><Content>([^<]*)</g)].map((m) => [m[1], m[2]]);

  it("prints a gesture in its style and a spoken line in its own, and a line with no variant in none", () => {
    const { body } = sheet(tree([
      { kind: "line", style: "body", variant: "G", runs: [{ text: "Points at the board." }] },
      { kind: "line", style: "body", variant: "S", runs: [{ text: "How many?" }] },
      { kind: "line", style: "body", runs: [{ text: "Plain." }] },
    ]));
    expect(characterStyles(body)).toEqual([["gesture", "Points at the board."], ["said", "How many?"], ["$ID/[No character style]", "Plain."]]);
  });

  it("restyles what a pattern matches, across runs, and only for the variants a rule names", () => {
    const { body } = sheet(tree([
      { kind: "line", style: "body", variant: "S", runs: [{ text: "How many? AN" }, { text: "SWER : 8" }] },
      { kind: "line", style: "body", variant: "G", runs: [{ text: "Counts. ANSWER : 8" }] },
      { kind: "line", style: "body", variant: "G", runs: [{ text: "ANSWER 8, then counts." }] },
    ]));
    expect(characterStyles(body)).toEqual([
      ["said", "How many?"], ["plain", " AN"], ["plain", "SWER : 8"],
      ["gesture", "Counts. ANSWER : 8"],
      ["plain", "ANSWER 8, then counts."],
    ]);
  });

  it("refuses, naming each, a declared style the template lacks and a variant the formatter does not declare", () => {
    const spec: RenderSpec = { ...SHEET_SPEC, indesign: { ...SHEET_SPEC.indesign!, variantCharacterStyles: { G: "shrug", X: "said" } } };
    try {
      render(tree([]), { spec });
      expect.unreachable();
    } catch (error) {
      const problems = (error as IdmlRefusal).problems.join(" ");
      expect(problems).toMatch(/CharacterStyle named « shrug »/);
      expect(problems).toMatch(/variant « X » that language\.variants does not declare/);
    }
  });
});

describe("renderIdml — fonts", () => {
  const SANS = [{ family: "Sans", face: "Regular" }, { family: "Sans", face: "Bold" }];

  it("accepts a page whose every face is packed, and ignores the built-in styles' default font", () => {
    // A table's paragraph is the normal one, whose font comes from a built-in style (« Serif »).
    expect(() => sheet(tree([banner("Part 1"), { kind: "line", style: "body", variant: "S", runs: [{ text: "x" }] }]), { fonts: SANS })).not.toThrow();
  });

  it("refuses a face the page prints in that is not packed, reading the family through BasedOn", () => {
    const attempt = () => sheet(tree([{ kind: "line", style: "body", variant: "G", runs: [{ text: "x" }] }]), { fonts: SANS });
    expect(attempt).toThrow(/prints in « Sans Italic » \(style « gesture »\)/);
  });

  it("checks nothing when it is not told what is packed", () => {
    expect(() => sheet(tree([{ kind: "line", style: "body", variant: "G", runs: [{ text: "x" }] }]))).not.toThrow();
  });
});

describe("renderIdml — a floated picture beside its lines", () => {
  // At 10 pt a character over a 300 pt column, 30 characters make a line: 10 pt + 2 pt after.
  const FLOAT: RenderSpec = { ...SHEET_SPEC, indesign: { ...SHEET_SPEC.indesign!, floatTable: { style: "item", advancePt: 10, leadingPt: 10, gutterPt: 6 } } };
  const line = (words: string, extra: Partial<Extract<Block, { kind: "line" }>> = {}): Block => ({ kind: "line", style: "body", variant: "G", runs: [{ text: words }], ...extra });
  const floated = (media: string, words: string): Block => ({ kind: "line", style: "body", variant: "G", runs: [{ image: { media, role: "photo", aspectRatio: 2 / 1, float: true } }, { text: words }] });
  // A 2 cm tall photo of shape 2:1 is 113.4 × 56.7 pt. A line joins while those before it are
  // shorter than the picture: at 12 pt a line, the fifth is the last to join.
  const MEDIA = [{ name: "p1", data: png(200, 100) }, { name: "p2", data: png(200, 100) }];
  const rows = (body: string) => [...body.matchAll(/<Table [^>]*AppliedTableStyle="TableStyle\/item"[\s\S]*?<\/Table>/g)].map((m) => m[0]);
  const linesIn = (cell: string) => [...cell.matchAll(/<Content>([^<]*)</g)].map((m) => m[1]);

  it("sets the picture right of its lines in the template's table style, as many lines as fit beside it", () => {
    const { body } = render(tree([floated("p1", "own"), line("one"), line("two"), line("three"), line("four"), line("five")], MEDIA), { spec: FLOAT });
    const [row] = rows(body);
    const [left, right] = row.split(/<Cell /).slice(1);
    expect(linesIn(left)).toEqual(["own", "one", "two", "three", "four"]);
    expect(right).toContain(`Justification="RightAlign" LeftIndent="0"`);
    expect(right).toContain("LinkResourceURI=\"file:Links/p1.png\"");
    // The picture's column is the picture and its gutter; the lines' column, the rest of the frame.
    expect(row).toMatch(/SingleColumnWidth="(280\.6\d*)"[^>]*\/><Column [^>]*SingleColumnWidth="(119\.3\d*)"/);
    expect(left).toContain(`AppliedCellStyle="CellStyle/item"`);
    // The rest runs full width after the row.
    expect(body.slice(body.indexOf("</Table>"))).toContain("<Content>five</Content>");
  });

  it("ends the group at a banner and at the next floated picture", () => {
    const { body } = render(tree([floated("p1", "own"), line("one"), banner("Part 2"), line("after"), floated("p2", "second"), line("two")], MEDIA), { spec: FLOAT });
    const [first, second] = rows(body);
    expect(linesIn(first)).toEqual(["own", "one"]);
    expect(linesIn(second)).toEqual(["second", "two"]);
    expect(rows(body)).toHaveLength(2);
  });

  it("counts a long line as several, by the measured advance", () => {
    const long = "x".repeat(130); // 1300 pt at 10 pt a character: five lines in a 280 pt column
    const { body } = render(tree([floated("p1", long), line("one"), line("two")], MEDIA), { spec: FLOAT });
    expect(linesIn(rows(body)[0])).toEqual([long, "one"]);
  });

  it("leaves a floated picture inline when the formatter declares no float table", () => {
    const { body } = render(tree([floated("p1", "own"), line("one")], MEDIA), { spec: SHEET_SPEC });
    expect(rows(body)).toHaveLength(0);
    expect(body).toContain("InlinePosition");
  });
});

describe("packageIdml", () => {
  it("puts the .idml, its pictures in Links/ and the fonts in « Document fonts » side by side", () => {
    const { output } = render(tree(
      [{ kind: "line", runs: [{ image: { media: "p", role: "photo", aspectRatio: 1 } }] }],
      [{ name: "p", data: png(10, 10) }],
    ));
    const names = [...unzip(packageIdml("page.idml", output, [{ fileName: "Face.ttf", data: Buffer.from("font") }])).keys()];
    expect(names).toEqual(["page.idml", "Links/p.png", "Document fonts/Face.ttf"]);
  });
});
