/*
 * The family and face a font file declares — « Andika », « Italic » — read from its name table.
 *
 * A formatter lists its fonts as FILE PATHS (`render.indesign.fonts`), while an InDesign style
 * names a family and a face. Comparing the two needs the names inside each file: a file name
 * says nothing reliable (« Andika-R.ttf » is the Regular face of « Andika »).
 */

export type FontFace = { family: string; face: string };

// The name-table entries that carry the family and the face. The "typographic" pair (16/17)
// groups a family's many weights under one name; older fonts only carry the basic pair (1/2).
const TYPOGRAPHIC_FAMILY = 16;
const TYPOGRAPHIC_FACE = 17;
const FAMILY = 1;
const FACE = 2;

const WINDOWS_PLATFORM = 3;
const MAC_PLATFORM = 1;
const ENGLISH_US_WINDOWS = 0x409;

/** The family and face a .ttf or .otf declares, or null when the bytes are not such a font. */
export function readFontFace(bytes: Buffer): FontFace | null {
  const names = nameTable(bytes);
  if (!names) return null;
  const family = names.get(TYPOGRAPHIC_FAMILY) ?? names.get(FAMILY);
  const face = names.get(TYPOGRAPHIC_FACE) ?? names.get(FACE);
  return family && face ? { family, face } : null;
}

/** Each name id → its English string, Windows entries preferred over Mac ones. */
function nameTable(bytes: Buffer): Map<number, string> | null {
  try {
    const tableOffset = findTable(bytes, "name");
    if (tableOffset === null) return null;
    const count = bytes.readUInt16BE(tableOffset + 2);
    const stringsStart = tableOffset + bytes.readUInt16BE(tableOffset + 4);
    const names = new Map<number, string>();
    const fromMac = new Set<number>();
    for (let i = 0; i < count; i += 1) {
      const record = tableOffset + 6 + i * 12;
      const platform = bytes.readUInt16BE(record);
      const language = bytes.readUInt16BE(record + 4);
      const nameId = bytes.readUInt16BE(record + 6);
      const length = bytes.readUInt16BE(record + 8);
      const start = stringsStart + bytes.readUInt16BE(record + 10);
      const raw = bytes.subarray(start, start + length);
      if (platform === WINDOWS_PLATFORM && language === ENGLISH_US_WINDOWS) {
        names.set(nameId, utf16be(raw));
        fromMac.delete(nameId);
      } else if (platform === MAC_PLATFORM && language === 0 && (!names.has(nameId) || fromMac.has(nameId))) {
        names.set(nameId, raw.toString("latin1"));
        fromMac.add(nameId);
      }
    }
    return names;
  } catch {
    // A truncated or foreign file reads past its end: it is not a font this can name.
    return null;
  }
}

/** Where a table starts, from the font's table directory. */
function findTable(bytes: Buffer, tag: string): number | null {
  const tableCount = bytes.readUInt16BE(4);
  for (let i = 0; i < tableCount; i += 1) {
    const record = 12 + i * 16;
    if (bytes.toString("latin1", record, record + 4) === tag) return bytes.readUInt32BE(record + 8);
  }
  return null;
}

function utf16be(raw: Buffer): string {
  let out = "";
  for (let i = 0; i + 1 < raw.length; i += 2) out += String.fromCharCode(raw.readUInt16BE(i));
  return out;
}
