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

### The pupil tool's pairs

The pupil tool (« Pilote Maths OE », 50 lessons) is printed in Wolof only. Its sentences
are what a pupil reads, so they get a test of their own:
`backend/test/fixtures/wolof/ci-maths-pilote-eleve.jsonl` (274 pairs, 77 of them `test`,
same split by lesson).

The French does **not** come from the graph. The experts reworded the French while finishing
the books, so the graph's directive for a question often says something else. For example,
in lesson 1 the guide prints « Quel objet n'appartient pas à l'ensemble des fruits ? », while
the graph still has « Écris le signe du petit panier… ». The French comes from the teacher
guide instead. A pupil sentence is paired only when the guide of the same lesson prints the
**same** Wolof (case and punctuation aside), with French beside it that lines up sentence for
sentence. A differently worded sentence is never paired: one word can change the meaning
(« ñaari buum », two ropes, in the pupil tool; « ñaari bant », two sticks, in the guide).

```bash
node scripts/extract-pupil-pairs.mjs test/fixtures/wolof/ci-maths-pilote-eleve.jsonl \
  --guide "<guide>.pdf" "<pupil>.pdf" "<more pupil pages>.pdf" --test-from 31
```

It writes two more files beside the pairs:

| file | holds | count |
|---|---|---|
| `….review.jsonl` | sentences a person should look at: the guide words them differently (150), prints the same Wolof with no French beside it (67), or has French that does not line up sentence for sentence (35). Each carries the guide's closest wording and its French when there is one. | 252 |
| `….wolof-only.jsonl` | sentences with no French anywhere: lessons 47–50, which the guide does not cover (55), and sentences with nothing close in the guide (56). Useful for the lexicon, not for scoring. | 111 |

Score it with `--pairs test/fixtures/wolof/ci-maths-pilote-eleve.jsonl`. It is mostly the
same material cut finer: 267 of its 274 pairs are sentences the guide's pairs already hold,
inside longer pairs. What it adds is a score on pupil sentences one at a time. Keep that score
apart from the guide's; mixing the two files would move the guide's baseline.

The two side files are the genuinely new part. The review list is also a list of places where
the two delivered books disagree on the Wolof: « Danuy » against « Dañuy », « Bindal » (to one
pupil) against « Bindleen » (to the class), « buum » against « bant ». Those are questions for
the experts, and the answers belong in the lexicon.

## Running it

From `backend/`, with `GEMINI_API_KEY` and the store's credentials (as for `import-kg`) set:

```bash
npm run eval:wolof -- --out wolof-eval-before.json
```

Options: `--split test|bank|all`, `--limit N` (a cheap smoke run), `--no-glossary` (measure
what the lexicon adds), `--lexicon <terms.json>` (terms from a file, `[{"fr":…,"wo":…}]`,
instead of the live store), `--lexicon-patch <changes.json>` (a short list of proposed changes applied on top of the lexicon: run once without it and once with it, and the reports differ by exactly the proposal; a change `{ "action": "add", "kind": "pattern", … }` adds a [sentence pattern](sentence-patterns.md)), `--no-patterns` (match the patterns but do not hand them to the translator: the baseline for a pattern change), `--pairs <file>`, and `<workspace> <grade> <subject>` (default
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
- **`patterns`**: for each sentence pattern the French follows, how many sentences and their
  chrF. **`patternChrf`** scores only the sentences some pattern matches. A pattern change moves
  only those, so compare `patternChrf` between a run with the patterns and one with
  `--no-patterns`: the corpus score dilutes it.
- **`worst`**: the 15 lowest-scoring pairs, for a person to read.
- **`items`**: every pair with both Wolof versions.

For scale: a translator that hands back the French unchanged scores **13.6**. That is the floor.

## Results so far

All on the 275 test pairs, `gemini-3.6-flash` unless the row says otherwise. The translator's default has been `gemini-4-hydrogen` since 2026-12-08 (a `GEMINI_MODEL` set on the server still wins), so score new changes with it. Two identical runs differ by about 0.2, so a
change smaller than about 0.5 is noise.

| date | translator | chrF |
|---|---|---|
| 2026-12-07 | live lexicon (two runs) | 51.1, 50.9 |
| 2026-12-07 | no lexicon | 47.4 |
| 2026-12-07 | live lexicon, terms matched as words (`glossary/match.ts`) | 51.4 |
| 2026-12-07 | + lexicon proposal, first draft (`--lexicon-patch`; 271 of 275 scored) | 52.8 |
| 2026-12-07 | `gemini-4-hydrogen`, live lexicon, no proposal | 56.3 |
| 2026-12-07 | `gemini-4-hydrogen` + lexicon proposal (revised: « Sur » reworked, « en tout », « groupe » added) | **60.2** |
| 2026-12-08 | `gemini-4-hydrogen`, live lexicon, sentence patterns matched but not sent (`--no-patterns`) | 59.7 (62.1 on the 163 pattern sentences) |
| 2026-12-08 | `gemini-4-hydrogen` + 26 [sentence patterns](sentence-patterns.md) from lessons 1–30 | **62.6** (**66.2** on the same 163) |

The patterns moved the score on every frame that came up more than twice. The biggest gains
were on whole-sentence frames: « Qu'est-ce qu'on a appris aujourd'hui ? » went from 51.8 to 69
(9 sentences), and « Écrivez le nombre … » from 62.9 to 76.7 (5). « Réponse : » alone, on 121
sentences, went from 63.3 to 66.2. Of the 163 pattern sentences, 55 improved by more than 5 points
and 17 got worse by as much. The worse ones are mostly run-to-run variation in names (« Faatu »
against « Fatou ») and the letter answers (« Tontu li : arafu a »), which lessons 1–30 never use
and so no pattern in this set covers.

The row « terms matched as words » fixed a real defect. The term bank used to match runs of letters, so « jour »
was found inside « aujourd'hui » (29 sentences), « mag » inside « image », and « angle »
inside « triangle ». About 170 wrong term hand-offs went away. The score barely moved,
because the translator mostly ignored those terms anyway. What moves the score is the lexicon
itself. It has no entry for words the experts use in every lesson (« Tey », « Tontu li »,
« araf »). It also has conflicting entries for one French word: « Batonnet → Mbant », where
the experts write « bant ».

### Pupil sentences

On the 77 pupil test pairs (`ci-maths-pilote-eleve.jsonl`, same model, live lexicon):
**53.7** (2026-12-07). With `gemini-4-hydrogen` and the revised lexicon proposal: **59.4**. Do not compare that number with the guide's: the sentences are shorter
and fewer.

The pupil sentences show what holds the score back. Three lexicon entries give one Wolof word
for a French word with several meanings. The translator follows them every time, and the
experts never do:

| French | lexicon | experts | translator | what the experts write instead |
|---|---|---|---|---|
| sur | Ci kaw / kow | 0 of 8 | 8 of 8 | « Ci kërale gi » (« sur le cadre »): « ci kaw » means on top of |
| après | Ci ginnaaw / gannaaw | 0 of 5 | 5 of 5 | « lim bi topp ci 8 » (« le nombre qui vient après 8 »): « ci ginnaaw » means behind |
| juste | Jub | 0 of 4 | 4 of 4 | nothing: in « juste après » the word is not translated; « jub » means straight, correct |

« Plus → Gёn a » shows 0 of 6 for both, yet both write « gën a » five times. The lexicon
spells it with a Cyrillic « ё », so the check never finds it. And « Autant → (limu)…tollu ni
(limu)… » can never be found, because of the « … » inside the rendering.

The first proposal built that way is
`backend/imports/senegal/_glossary/proposals/2026-12-07-expert-sentences.json`. Every change
in it rests on lessons 1–30 only, so the test lessons stay a fair check. It replaces the
Cyrillic « ё » in 14 entries (« Gёn a », « Kёrale »…), adds a meaning to « Sur », « Après » and
« Juste », and adds « vient après → Topp ci », « vient avant → Jiitu », « aujourd'hui → Tey »
and « réponse → Tontu l- ». It also rewrites « autant » the way the experts write it.

**Published 2026-12-07, for CI maths only.** Six of the entries it changes were shared by
every subject, so each went live as a new maths entry. The original was narrowed to reading,
which means CE1 reading still reads exactly what it did. The French of « Sur » became
« Au-dessus de / sur le dessus de »: a gloss in brackets did not stop the translator using the
word. « En tout → Lépp » and « Groupe (d'objets) → Mboole » were added in the same round. The
Cyrillic « ё » was fixed in all 26 entries that had it, in both subjects. Since the proposal is
now live, do not pass it to `--lexicon-patch` any more. Its edits look for entries by their
old wording, and the run stops when one is not found.

It is not part of `npm test`. It calls a paid model whose output is not repeatable to the
decimal, and it reads the live lexicon. The scoring itself (`src/translation/score.ts`) is
unit-tested.
