/*
 * Colour the national-language words of a fiche as the teacher's guide does.
 *
 * read-guide-colours.py says which words a guide volume prints in colour. A fiche word is national
 * language when it stands beside the same neighbour as in the guide's coloured text (« e Maari ») and
 * never does so in its French. A word standing alone counts only when the guide never prints it as
 * French, since « a », « la » or « e » exist in both.
 */
const WORD = /\p{L}+(?:['’-]\p{L}+)*/gu;
const LIST_LETTER = /^\s*\p{L}\.\s/u; // « a. « Hol … » »: the letter numbers the line, it is no word
const LETTER_FRENCH_LACKS = /[ɓɗƴŋƭƈƥɠ]/u; // a word holding one needs no other proof
const MIN_WORDS_FRENCH_ALSO_HAS = 3; // « la lit » or « Yero a » may be French; « a lalit no saar » is not
const normalise = (word) => word.normalize("NFC").replaceAll("’", "'").toLowerCase();

/** The words of a text with their place in it. */
export function wordsIn(text) {
  const listLetterEnd = LIST_LETTER.exec(text)?.[0].length ?? 0;
  return [...text.matchAll(WORD)].filter((match) => match.index >= listLetterEnd).map((match) => ({
    word: normalise(match[0]), start: match.index, end: match.index + match[0].length,
  }));
}

/**
 * The guide's vocabulary (the output of read-guide-colours.py), ready to look words up in.
 *
 * The CP guides also colour the French words a French lesson studies (« rama », « mil »). A word two
 * editions both colour is one of those, so a French (L2) séance passes the grade's `otherEditions`
 * and those words stay black.
 */
export function vocabularyOf({ national, french }, otherEditions = []) {
  const frenchPairs = new Set([...french.pairs, ...otherEditions.flatMap((edition) => edition.national.pairs)]);
  const sharedWords = new Set(otherEditions.flatMap((edition) => edition.national.words));
  return {
    words: new Set(national.words.filter((word) => !sharedWords.has(word))),
    pairs: new Set(national.pairs.filter((pair) => !frenchPairs.has(pair))),
    french: new Set(french.words),
  };
}

const isNeverFrench = (word, vocabulary) =>
  (word.length > 2 && LETTER_FRENCH_LACKS.test(word)) || (vocabulary.words.has(word) && !vocabulary.french.has(word));

function markNationalWords(text, vocabulary) {
  const words = wordsIn(text);
  const national = words.map(({ word }) => isNeverFrench(word, vocabulary));
  for (let i = 1; i < words.length; i++) {
    if (vocabulary.pairs.has(`${words[i - 1].word} ${words[i].word}`)) national[i - 1] = national[i] = true;
  }
  // A name the guide shows only inside a picture (« Lekkol Gurel Seriñ ») continues the words before it.
  for (let i = 1; i < words.length; i++) {
    const follows = /^\s+$/u.test(text.slice(words[i - 1].end, words[i].start));
    if (national[i - 1] && follows && !vocabulary.french.has(words[i].word)) national[i] = true;
  }
  const marked = dropDoubtful(words.map((word, i) => ({ ...word, national: national[i] })), vocabulary);
  return completePhrases(text, marked, vocabulary);
}

/** A short group of words French has too is not enough proof, nor is a row of letters to read (« a ɓ C »). */
function dropDoubtful(words, vocabulary) {
  const result = words.map((word) => ({ ...word }));
  for (let from = 0; from < result.length; from++) {
    if (!result[from].national) continue;
    let to = from;
    while (result[to + 1]?.national) to += 1;
    const group = result.slice(from, to + 1);
    const isRowOfLetters = group.every(({ word }) => word.length === 1);
    const isMaybeFrench = group.length < MIN_WORDS_FRENCH_ALSO_HAS && group.every(({ word }) => vocabulary.french.has(word) && !LETTER_FRENCH_LACKS.test(word));
    if (isRowOfLetters || isMaybeFrench) group.forEach((word) => { word.national = false; });
    from = to;
  }
  return result;
}

// What a run's style becomes where its words are in the national language. Any other style (a mark for
// the experts, the banner) keeps its own look.
const FIRST_LANGUAGE_STYLE = { plain: "firstLanguage", spoken: "spokenFirstLanguage", partLabel: "partLabelFirstLanguage" };

/** The styles above, defined: each is its French counterpart in the guide's colour. */
export function firstLanguageStyles(blocks, textColour) {
  return Object.fromEntries(Object.entries(FIRST_LANGUAGE_STYLE).map(([style, inColour]) => [inColour, { ...blocks[style], textColour }]));
}

const PHRASE_END = /[.,;:!?()«»“”\n]|\s[–/]\s/u;
const READING_ROW = /[★▲■●♥☾]/u;

/**
 * A phrase mostly in the national language is all in it, and so is a row to read as soon as one word is.
 * So too a phrase with one certain word, and no word that only French has (« Xar we ndefna no nitaal ne »).
 * The French half of a bilingual heading is not (« Tëralub jukki bi / Mise en texte »).
 */
function completePhrases(text, words, vocabulary) {
  const phrases = [];
  words.forEach((word, i) => {
    const before = i === 0 ? text.slice(0, word.start) : text.slice(words[i - 1].end, word.start);
    const continuesRow = phrases.at(-1)?.isRow && !/[.;«»]/u.test(before);
    if (i === 0 || READING_ROW.test(before) || (PHRASE_END.test(before) && !continuesRow)) {
      phrases.push({ isRow: READING_ROW.test(before), isSecondHalf: /\s\/\s/u.test(before), words: [] });
    }
    phrases.at(-1).words.push(word);
  });
  return phrases.flatMap(({ isRow, isSecondHalf, words: phrase }) => {
    const known = phrase.filter(({ national }) => national).length;
    const isCertain = ({ word }) => isNeverFrench(word, vocabulary);
    const isFrenchOnly = ({ word }) => vocabulary.french.has(word) && !vocabulary.words.has(word);
    if (isSecondHalf && !phrase.some(isCertain)) return phrase.map((word) => ({ ...word, national: false }));
    const couldOnlyBeNational = phrase.some(isCertain) && !phrase.some(isFrenchOnly);
    const isNational = isRow ? known > 0 : known > phrase.length / 2 || couldOnlyBeNational;
    return isNational ? phrase.map((word) => ({ ...word, national: true })) : phrase;
  });
}

/** A run cut into French and national-language runs; what lies between two national words goes with them. */
export function splitRun(run, vocabulary) {
  const inColour = FIRST_LANGUAGE_STYLE[run.style ?? "plain"];
  if (!inColour || run.text === undefined) return [run];
  const words = markNationalWords(run.text, vocabulary);
  const spans = [];
  words.forEach((word, i) => {
    if (!word.national) return;
    if (words[i - 1]?.national) spans.at(-1).end = word.end;
    else spans.push({ start: word.start, end: word.end });
  });
  const pieces = [];
  let at = 0;
  for (const { start, end } of spans) {
    pieces.push({ ...run, text: run.text.slice(at, start) }, { ...run, text: run.text.slice(start, end), style: inColour });
    at = end;
  }
  pieces.push({ ...run, text: run.text.slice(at) });
  return pieces.filter((piece) => piece.text !== "");
}

/** The block tree with every plain run coloured; labels and marks are left alone. */
export function colourTree(node, vocabulary) {
  if (Array.isArray(node)) return node.map((item) => colourTree(item, vocabulary));
  if (node === null || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [
    key, key === "runs" ? value.flatMap((run) => splitRun(run, vocabulary)) : colourTree(value, vocabulary),
  ]));
}
