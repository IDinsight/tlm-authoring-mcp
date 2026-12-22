/*
 * Cut a fiche's « Contenu » into the parts the guide names, each with its own lines.
 *
 * The writer returns it as one paragraph (« … Vocabulaire : … Dialogue : Yero : … / Madam : … »). On
 * the page each part gets its name in one column and its text in the other, with a line per speaking
 * turn, verse, question or row of letters. No word is dropped: only the « / », « — »
 * and « ; » that stood for a line break go.
 */

// A bilingual guide puts the first-language name before the French one (« Kaaldigal / Dialogue : »).
const PART_NAMES = [
  "Phonétique (?:préventive|corrective)", "(?:Présentation de la )?[Ss]ituations? de (?:communication|production|réemploi dirigé)(?: et vérification de la compréhension)?",
  "(?:Présentation de l['’])?[Ii]ntention de communication", "Dialogue", "Structure(?: langagière)?", "(?:Mots de )?[Vv]ocabulaire",
  "Conjugaison dialoguée", "[Tt]exte(?: \\d| lu par E)?", "Histoire", "[Ll]ecture de l['’]image", "[Ii]mage(?: p\\. ?\\d+(?:-\\d+)?)?", "\\d(?:ère|re|e|ème) portion",
  "Consignes?", "Exemple", "Contexte", "Production autonome", "Sabab(?: \\d)?", "Ndigal", "Wonorde", "Yamiroore", "Difficulté diagnostiquée", "Objectif de la remédiation", "Stratégie", "Dictée",
  "[Qq]uestions(?: de compréhension)?", "Phrases", "Syllabes", "Mots", "Récitation", "Activité \\d+", "Étape \\d+",
].join("|");
const NAMED_PART = new RegExp(`^(?:[^.:;?!«»[\\]]{1,90} / )?(?:${PART_NAMES})(?: L[12])?(?: \\([^)]*\\))?(?: [★▲■●♥])? ?: `, "u");
// « Texte « Safe » de l'outil… », « Image de l'outil de l'élève, p. 61 »: parts named without a colon.
const UNMARKED_PART = /^(?:(?:[Tt]exte|Histoire|Récitation)(?= «)|(?:[Tt]exte|[Ii]mage|[Ll]ecture de l['’]image)(?= de l['’]outil)|(?:Image et titre|Phrases)(?= (?:de la )?p\.))/u;
// Any other short sentence opening (« Mots en pulaar : », « Sabab : »). In a story or a dialogue the
// same shape is someone speaking (« Sa maman répond : »), and under a vocabulary it is a word's own
// example (« Misaal : »), so it does not count there.
const OTHER_PART = /^\p{Lu}[^.:;?!«»()[\]]{1,45}(?: \([^)]*\))? ?: /u;
const NARRATIVE = /(?:[Tt]exte|Histoire|portion|[Ss]ituation|Contexte|Dialogue|[Ii]mage|Récitation|[Vv]ocabulaire)/u;

/** How many `open` signs are still open at each character of the text. */
function depths(text, open, close) {
  let depth = 0;
  return Array.from({ length: text.length }, (_, i) => {
    if (text[i] === close && depth > 0) depth -= 1;
    const here = depth;
    if (text[i] === open) depth += 1;
    return here;
  });
}

function partNameAt(text, at, currentName) {
  const rest = text.slice(at);
  const named = NAMED_PART.exec(rest) ?? UNMARKED_PART.exec(rest);
  if (named) return named[0];
  const afterSentence = at === 0 || /[.!?»)\]]\s+$/u.test(text.slice(0, at));
  return afterSentence && !NARRATIVE.test(currentName) ? OTHER_PART.exec(rest)?.[0] : undefined;
}

/** Cut before every match of `boundary` (its own text goes when `dropped`), outside quotations unless told. */
function cut(text, boundary, { inQuotes = false, dropped = false } = {}) {
  const quoted = depths(text, "«", "»");
  const pieces = [];
  let from = 0;
  for (const match of text.matchAll(boundary)) {
    if (!inQuotes && quoted[match.index] > 0) continue;
    pieces.push(text.slice(from, match.index));
    from = dropped ? match.index + match[0].length : match.index;
  }
  return [...pieces, text.slice(from)].map((piece) => piece.trim()).filter(Boolean);
}

const LINE_BREAK = /\s+\/\s+/gu;
const VERSE_BREAK = /\s+[/—]\s+|(?<=») : /gu;
const SPEAKER = /(?<=[.?!»)…])\s+(?=\p{Lu}[\p{L}\d'’./ ]{0,30} ?: )/gu;
const LISTED = /(?<=[.:;?!»])\s+(?=(?:- |\d{1,2}\. |[a-h]\. )\S)|(?<=«)\s+(?=- )|(?<=[.;])\s+(?=(?:rangée )?[★▲■●♥] )|(?<=\.)\s+(?=\[\p{Ll}[^\]:]{1,30}\] )/gu;

function linesOf(name, text, isPoem) {
  if (isPoem) return cut(text, VERSE_BREAK, { inQuotes: true, dropped: true });
  if (/Dialogue/u.test(name)) return cut(text, LINE_BREAK, { dropped: true }).flatMap((turn) => cut(turn, SPEAKER));
  const isVerse = /«[^«»]*\s\/\s[^«»]*\s\/\s[^«»]*»/u.test(text);
  const lines = isVerse ? cut(text, LINE_BREAK, { inQuotes: true, dropped: true }) : [text];
  return lines.flatMap((line) => cut(line, LISTED, { inQuotes: true }));
}

const capitalised = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/** [{ name, lines }]: `name` is empty for what comes before the first named part. */
export function contentParts(content, { isPoem = false } = {}) {
  const text = String(content ?? "").trim();
  const quoted = depths(text, "«", "»");
  const bracketed = depths(text, "(", ")");
  const starts = [0, ...[...text.matchAll(/(?<=[.!?»)\];:–—])\s+/gu)].map((match) => match.index + match[0].length)];
  const parts = [{ name: "", from: 0 }];
  for (const at of starts) {
    const current = parts.at(-1);
    if (at < current.from || quoted[at] > 0 || bracketed[at] > 0) continue;
    const name = partNameAt(text, at, current.name);
    if (!name) continue;
    current.to = at;
    parts.push({ name: capitalised(name.replace(/\s*:\s*$/u, "")), from: at + name.length });
  }
  return parts
    .map(({ name, from, to }) => ({
      name, lines: linesOf(name, text.slice(from, to), isPoem).map((line) => line.replace(/\s+[–—;]$/u, "")),
    }))
    .filter(({ name, lines }) => name || lines.length);
}
