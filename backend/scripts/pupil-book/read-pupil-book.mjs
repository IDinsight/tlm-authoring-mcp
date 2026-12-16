#!/usr/bin/env node
/*
 * Reads a pupil's book (« Outil de l'élève ») one page at a time into JSON the graph can hold.
 *
 *   node scripts/pupil-book/read-pupil-book.mjs <book.pdf> <out-dir> [--pages 10-23] [--jobs 6]
 *
 * The PDF's text layer has every letter and word exactly, but not the row symbols (★ ▲ ■ ● ♥ ☾),
 * the animal above each block, or the pictures: those are drawings. So each page goes to a
 * vision model with its own PDF text, and the model places the PDF's words into blocks and rows.
 * The PDF stays the authority on the words: an answer whose words differ from the PDF's is kept
 * but marked `wordsMatch: false`, and the graph step falls back to the PDF text for that page.
 *
 * One file per page (<out-dir>/p<NNN>.json); a page already read is skipped, so a stopped run
 * resumes. Uses the fiche pipeline's Anthropic provider (ANTHROPIC_API_KEY, ANTHROPIC_MODEL,
 * ANTHROPIC_EFFORT — set it to low here: this is transcription, not judgement).
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as provider from "../audit/fiche/judge/providers/anthropic.mjs";

const ROW_SYMBOLS = ["★", "▲", "■", "●", "♥", "☾", ""];

const SYSTEM = `You transcribe one page of a Senegalese pupil's reading book (« Outil de l'élève », grade CI or CP, in a national language).
You get the page image and the page's text exactly as the PDF stores it.

Rules:
- Every word and letter you write must be copied from the PDF text, character for character. Never correct, translate or add a word.
- Use every word of the PDF text exactly once, except the page number and the « SEMAINE N » / « Leçon N » header, which go in semaine and lecon.
- A block is a group of rows under one small drawing (an animal or an icon). Name that drawing in marker, in French, one or two words. The books reuse a few small grey icons: « mouton » (above review rows), « chat » (above the new letters), « coq » (above the alphabet), « maison » (work at home), « élève » (a child's face). Use those names when the drawing is one of them; otherwise say what it is. Leave it empty if there is none.
- A row starts with a symbol in a coloured strip: ★ ▲ ■ ● ♥ ☾. Put that symbol in symbol, or "" when the row has none. A symbol on the strip spanning several lines belongs to each of those lines.
- heading is a line printed in large colour type above the rows (e.g. « d-D/e-E »), or "".
- Text not in rows (sentences, a story, a title) goes in rows with symbol "", one printed line per row.
- pictures: one short French sentence per illustration, saying what it shows (people, animals, actions, place). No interpretation.
- pageKind: couverture, liminaire (préface, sommaire…), alphabet, lecon, revision, lecture (texts to read), evaluation, vierge, autre.`;

const SCHEMA = {
  type: "object",
  properties: {
    pageKind: { type: "string", enum: ["couverture", "liminaire", "alphabet", "lecon", "revision", "lecture", "evaluation", "vierge", "autre"] },
    semaine: { type: "integer", description: "Week number from the header, 0 if none" },
    lecon: { type: "integer", description: "Lesson number from the header, 0 if none" },
    titre: { type: "string", description: "Any other header word (e.g. a review page's name), or empty" },
    blocks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          marker: { type: "string" },
          heading: { type: "string" },
          rows: {
            type: "array",
            items: {
              type: "object",
              properties: { symbol: { type: "string", enum: ROW_SYMBOLS }, text: { type: "string" } },
              required: ["symbol", "text"],
            },
          },
        },
        required: ["marker", "heading", "rows"],
      },
    },
    pictures: { type: "array", items: { type: "string" } },
  },
  required: ["pageKind", "semaine", "lecon", "titre", "blocks", "pictures"],
};

function option(args, name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : fallback;
}

function pageCount(pdf) {
  const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" });
  return Number(info.match(/Pages:\s+(\d+)/)[1]);
}

function pageRange(spec, last) {
  if (!spec) return Array.from({ length: last }, (_, i) => i + 1);
  const [from, to] = spec.split("-").map(Number);
  return Array.from({ length: (to ?? from) - from + 1 }, (_, i) => from + i);
}

function pdfText(pdf, page) {
  return execFileSync("pdftotext", ["-layout", "-f", String(page), "-l", String(page), pdf, "-"], { encoding: "utf8" });
}

function pageImage(pdf, page) {
  const png = execFileSync("pdftoppm", ["-r", "100", "-png", "-f", String(page), "-l", String(page), "-singlefile", pdf], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return png.toString("base64");
}

// The words a page prints, minus its page number and week/lesson header: the set both sides must share.
function words(text) {
  return text
    .replace(/SEMAINE\s+\d+|Le[çc]on\s+\d+/gi, " ")
    .split(/\s+/)
    .filter((word) => word && !/^\d+$/.test(word))
    .sort();
}

function answerText(answer) {
  const lines = [answer.titre];
  for (const block of answer.blocks) {
    lines.push(block.heading);
    for (const row of block.rows) lines.push(row.text);
  }
  return lines.join(" ");
}

function sameWords(a, b) {
  return a.length === b.length && a.every((word, i) => word === b[i]);
}

async function readPage(pdf, page) {
  // A page with no text (blank, or a full-page picture) still gets one look, for its pictures.
  const text = pdfText(pdf, page);
  const { json, usage } = await provider.complete({
    system: SYSTEM,
    parts: [
      { image: { mimeType: "image/png", data: pageImage(pdf, page) } },
      { text: `Page ${page}. PDF text:\n${text}` },
    ],
    schema: SCHEMA,
  });
  const wordsMatch = sameWords(words(text), words(answerText(json)));
  return { page, ...json, wordsMatch, pdfText: text, usage };
}

async function main() {
  const args = process.argv.slice(2);
  const [pdf, outDir] = args;
  if (!pdf || !outDir) throw new Error("usage: read-pupil-book.mjs <book.pdf> <out-dir> [--pages 10-23] [--jobs 6]");
  mkdirSync(outDir, { recursive: true });
  const pages = pageRange(option(args, "--pages"), pageCount(pdf)).filter((page) => !existsSync(join(outDir, `p${String(page).padStart(3, "0")}.json`)));
  const jobs = Number(option(args, "--jobs", "6"));
  let dollars = 0;
  let mismatches = 0;
  let failures = 0;

  async function worker() {
    while (pages.length) {
      const page = pages.shift();
      try {
        const result = await readPage(pdf, page);
        writeFileSync(join(outDir, `p${String(page).padStart(3, "0")}.json`), JSON.stringify(result, null, 1));
        dollars += result.usage.dollars ?? 0;
        if (!result.wordsMatch) mismatches += 1;
      } catch (error) {
        failures += 1;
        console.error(`p${page}: ${provider.describeError(error)}`);
      }
    }
  }
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(`${pdf}: done; ${mismatches} page(s) whose words differ from the PDF, ${failures} failed, $${dollars.toFixed(2)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
