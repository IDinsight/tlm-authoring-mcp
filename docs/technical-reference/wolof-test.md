# The Wolof test

**What it answers:** how close is the Wolof our `translate` tool writes to the Wolof the
experts wrote for the same French sentence? Run it before and after any change to the
translator (its prompt, the model, the lexicon, examples given to it) and compare the two
reports. A score on its own says little; the comparison is the point.

## The sentence pairs

`backend/test/fixtures/wolof/ci-maths-pilote.jsonl` holds 783 sentence pairs from the
finished CI maths teacher guide (« Pilote Maths GE », 46 lessons, delivered December 2026).
In that guide the experts write each spoken line in Wolof with its French beside it:

```
Tey, lan lanu jàng ? / Qu'est-ce qu'on a appris aujourd'hui ?
```

`backend/scripts/extract-wolof-pairs.mjs` pulls them out of the PDF. The layout is irregular,
so it keeps a pair only when both sides have the same number of sentences, each reads as its
own language, and their lengths are plausible. It drops a doubtful pair rather than guess.
Re-run it when a new batch of finished lessons arrives:

```bash
node scripts/extract-wolof-pairs.mjs "<guide>.pdf" test/fixtures/wolof/<name>.jsonl --test-from 31
```

Each pair carries a `split`:

| split | lessons | use |
|---|---|---|
| `test` | 31–46 (275 pairs) | scored by the test. **Never** show these to the translator as examples, or the score stops meaning anything. |
| `bank` | 1–30 (508 pairs) | free to mine for new lexicon terms and for example sentences to give the translator. |

## Running it

From `backend/`, with `GEMINI_API_KEY` and the store's credentials (as for `import-kg`) set:

```bash
npm run eval:wolof -- --out wolof-eval-before.json
```

Options: `--split test|bank|all`, `--limit N` (a cheap smoke run), `--no-glossary` (measure
what the lexicon adds), `--lexicon <terms.json>` (terms from a file, `[{"fr":…,"wo":…}]`,
instead of the live store: score a proposed lexicon change before publishing it), `--pairs <file>`, and `<workspace> <grade> <subject>` (default
`senegal ci maths`). It translates each French sentence exactly as the `translate` tool does —
same model, same prompt, same term bank from the live lexicon — so the score is the tool's
score, not a lookalike's.

## Reading the report

- **`chrf`** (0–100) compares the two texts letter by letter, not word by word. Wolof stacks
  suffixes onto words (« mboole », « mboolem »), so a near miss still earns most of the credit.
  Corpus-wide, then `byLesson`.
- **`terms`**: for each lexicon term the French triggers, how many of those sentences the
  **expert** wrote with the lexicon's Wolof word, and how many the **translator** did. A term
  the experts rarely follow is a lexicon entry to check with them. A term the experts follow
  and the translator does not is a grounding problem.
- **`worst`**: the 15 lowest-scoring pairs, for a person to read.
- **`items`**: every pair with both Wolof versions.

For scale: a translator that hands back the French unchanged scores **13.6**. That is the floor.

## Results so far

All on the 275 test pairs, `gemini-3.6-flash`. Two identical runs differ by about 0.2, so a
change smaller than about 0.5 is noise.

| date | translator | chrF |
|---|---|---|
| 2026-12-07 | live lexicon (two runs) | 51.1, 50.9 |
| 2026-12-07 | no lexicon | 47.4 |
| 2026-12-07 | live lexicon, terms matched as words (`glossary/match.ts`) | 51.4 |

The last row fixed a real defect. The term bank used to match runs of letters, so « jour »
was found inside « aujourd'hui » (29 sentences), « mag » inside « image », and « angle »
inside « triangle ». About 170 wrong term hand-offs went away. The score barely moved,
because the translator mostly ignored those terms anyway. What moves the score is the lexicon
itself. It has no entry for words the experts use in every lesson (« Tey », « Tontu li »,
« araf »). It also has conflicting entries for one French word: « Batonnet → Mbant », where
the experts write « bant ».

It is not part of `npm test`. It calls a paid model whose output is not repeatable to the
decimal, and it reads the live lexicon. The scoring itself (`src/translation/score.ts`) is
unit-tested.
