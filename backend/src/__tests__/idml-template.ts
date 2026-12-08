/*
 * An INVENTED InDesign template, shared by the renderer's tests and render_document's.
 *
 * A few hand-written XML parts — the smallest an .idml can be and still carry what the renderer
 * reads: styles (some in a group `G1`), a master page with its own story, one sample page the
 * renderer must drop, and the model page with a `label` frame and the `corps` frame (optionally
 * continued onto a page of its own). No subject's vocabulary, so the renderer cannot come to
 * depend on one.
 */
import { zip } from "../render/index.js";

const story = (id: string, placeholder: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"><Story Self="${id}"><StoryPreference/>` +
  `<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/body"><CharacterStyleRange><Content>${placeholder}</Content></CharacterStyleRange></ParagraphStyleRange></Story></idPkg:Story>`;

const frame = (name: string, storyId: string, widthPt: number, thread = "", self = `f-${storyId}`) =>
  `<TextFrame Self="${self}" ParentStory="${storyId}"${thread} Name="${name}"><Properties><PathGeometry><GeometryPathType><PathPointArray>` +
  `<PathPointType Anchor="10 0"/><PathPointType Anchor="10 50"/><PathPointType Anchor="${10 + widthPt} 50"/><PathPointType Anchor="${10 + widthPt} 0"/>` +
  `</PathPointArray></GeometryPathType></PathGeometry></Properties></TextFrame>`;

const font = (family: string) => `<Properties><AppliedFont type="string">${family}</AppliedFont></Properties>`;
const basedOn = (style: string) => `<Properties><BasedOn type="object">${style}</BasedOn></Properties>`;
const RIGHT_TAB = `<Properties><TabList type="list"><ListItem type="record"><Alignment type="enumeration">RightAlign</Alignment></ListItem></TabList></Properties>`;

/*
 * Built-in styles name InDesign's default font (« Serif »), which no designer chose; the
 * designer's own styles print in « Sans ». `banner` sets a right tab stop and is what the
 * `banner` cell style gives its text; `item` is the table a picture sits beside its lines in.
 */
const STYLES =
  `<Styles>` +
  `<ParagraphStyle Self="ParagraphStyle/$ID/[No paragraph style]">${font("Serif")}</ParagraphStyle>` +
  `<ParagraphStyle Self="ParagraphStyle/$ID/NormalParagraphStyle"><Properties><BasedOn type="string">$ID/[No paragraph style]</BasedOn></Properties></ParagraphStyle>` +
  `<ParagraphStyle Self="ParagraphStyle/body" SpaceAfter="2">${font("Sans")}</ParagraphStyle><ParagraphStyle Self="ParagraphStyle/label"/><ParagraphStyle Self="ParagraphStyle/heading"/>` +
  `<ParagraphStyle Self="ParagraphStyle/G1%3aheading"/>` +
  `<ParagraphStyle Self="ParagraphStyle/banner" FontStyle="Bold">${font("Sans").replace("</Properties>", RIGHT_TAB.slice("<Properties>".length))}</ParagraphStyle>` +
  `<CharacterStyle Self="CharacterStyle/$ID/[No character style]"/>` +
  `<CharacterStyle Self="CharacterStyle/plain" FontStyle="Regular"/>` +
  `<CharacterStyle Self="CharacterStyle/said" FontStyle="Bold"/>` +
  `<CharacterStyle Self="CharacterStyle/gesture" FontStyle="Italic">${basedOn("CharacterStyle/plain")}</CharacterStyle>` +
  `<ObjectStyle Self="ObjectStyle/photo" EnableAnchoredObjectOptions="false"></ObjectStyle>` +
  `<ObjectStyle Self="ObjectStyle/icon" EnableAnchoredObjectOptions="true"><AnchoredObjectSetting AnchoredPosition="Anchored"/></ObjectStyle>` +
  `<TableStyle Self="TableStyle/grid"/><CellStyle Self="CellStyle/grid"/><CellStyle Self="CellStyle/G1%3aalert"/>` +
  `<CellStyle Self="CellStyle/banner" AppliedParagraphStyle="ParagraphStyle/banner"/>` +
  `<CellStyle Self="CellStyle/G1%3abanner" AppliedParagraphStyle="ParagraphStyle/banner"/>` +
  `<TableStyle Self="TableStyle/item"/><CellStyle Self="CellStyle/item" LeftInset="0" RightInset="0" AppliedParagraphStyle="ParagraphStyle/body"/>` +
  `</Styles>`;

/*
 * A template with one sample page (to be dropped) and the model page: a `label` frame and
 * `corps`. With `continued`, `corps` runs on into a frame on a page of its own after the
 * model page — the page the renderer must keep.
 */
export function inventedTemplate(options: { continued?: boolean } = {}): Buffer {
  const continued = options.continued === true;
  const bodyThread = continued ? ` PreviousTextFrame="n" NextTextFrame="f-next"` : "";
  return zip([
    { name: "mimetype", data: Buffer.from("application/vnd.adobe.indesign-idml-package"), store: true },
    {
      name: "designmap.xml",
      data: Buffer.from(
        `<Document StoryList="s-label s-body s-master s-sample">` +
        `<idPkg:Spread src="Spreads/Spread_sample.xml"/><idPkg:Spread src="Spreads/Spread_model.xml"/>` +
        (continued ? `<idPkg:Spread src="Spreads/Spread_next.xml"/>` : "") +
        `<idPkg:Story src="Stories/Story_s-label.xml"/><idPkg:Story src="Stories/Story_s-body.xml"/>` +
        `<idPkg:Story src="Stories/Story_s-master.xml"/><idPkg:Story src="Stories/Story_s-sample.xml"/>` +
        `<Section Self="sec" Length="${continued ? 3 : 2}" Name="" PageStart="p-sample" AlternateLayoutLength="${continued ? 3 : 2}"/></Document>`,
      ),
    },
    { name: "Resources/Styles.xml", data: Buffer.from(STYLES) },
    { name: "MasterSpreads/MasterSpread_m.xml", data: Buffer.from(`<MasterSpread>${frame("$ID/", "s-master", 100)}</MasterSpread>`) },
    { name: "Spreads/Spread_sample.xml", data: Buffer.from(`<Spread><Page Self="p-sample"/>${frame("note", "s-sample", 100)}</Spread>`) },
    { name: "Spreads/Spread_model.xml", data: Buffer.from(`<Spread><Page Self="p-model"/>${frame("label", "s-label", 100)}${frame("corps", "s-body", 400, bodyThread)}</Spread>`) },
    ...(continued
      ? [{ name: "Spreads/Spread_next.xml", data: Buffer.from(`<Spread><Page Self="p-next"/>${frame("$ID/", "s-body", 400, ` PreviousTextFrame="f-s-body" NextTextFrame="n"`, "f-next")}</Spread>`) }]
      : []),
    { name: "Stories/Story_s-label.xml", data: Buffer.from(story("s-label", "LABEL PLACEHOLDER")) },
    { name: "Stories/Story_s-body.xml", data: Buffer.from(story("s-body", "BODY PLACEHOLDER")) },
    { name: "Stories/Story_s-master.xml", data: Buffer.from(story("s-master", "footer")) },
    { name: "Stories/Story_s-sample.xml", data: Buffer.from(story("s-sample", "sample")) },
  ]);
}

/** A PNG header is all the renderer reads of a picture: its size. */
export function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}


/*
 * The smallest font file that names itself: a table directory with one `name` table holding
 * the family (id 1) and the face (id 2), in Windows English as fonts write them.
 */
export function fontFile(family: string, face: string): Buffer {
  const utf16 = (s: string) => Buffer.from(s, "utf16le").swap16();
  const strings = [utf16(family), utf16(face)];
  const recordCount = strings.length;
  const name = Buffer.alloc(6 + recordCount * 12);
  name.writeUInt16BE(0, 0);
  name.writeUInt16BE(recordCount, 2);
  name.writeUInt16BE(6 + recordCount * 12, 4);
  let offset = 0;
  strings.forEach((bytes, i) => {
    const record = 6 + i * 12;
    name.writeUInt16BE(3, record); // Windows
    name.writeUInt16BE(1, record + 2); // Unicode
    name.writeUInt16BE(0x409, record + 4); // English (US)
    name.writeUInt16BE(i + 1, record + 6); // 1 = family, 2 = face
    name.writeUInt16BE(bytes.length, record + 8);
    name.writeUInt16BE(offset, record + 10);
    offset += bytes.length;
  });
  const table = Buffer.concat([name, ...strings]);
  const directory = Buffer.alloc(12 + 16);
  directory.writeUInt32BE(0x00010000, 0);
  directory.writeUInt16BE(1, 4);
  directory.write("name", 12, "latin1");
  directory.writeUInt32BE(directory.length, 12 + 8);
  directory.writeUInt32BE(table.length, 12 + 12);
  return Buffer.concat([directory, table]);
}
