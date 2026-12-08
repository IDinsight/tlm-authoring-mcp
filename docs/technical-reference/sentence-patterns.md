# Sentence patterns

**What they are:** the frames the experts always use for one kind of recurring classroom
sentence, stored in the workspace lexicon beside the terms. The finished CI maths guide writes
« Écris le signe du panier vide. Réponse : le signe O. » about a hundred times, and nearly always
in the same Wolof shape: « Bindal màndarga pañe bi amul dara. Tontu li : màndarga O. » A term
list cannot carry that. A frame can:

```
fr: Écris le signe [de ce qui est demandé]. Réponse : le signe [X/O/–].
wo: Bindal màndarga [li ñu laaj]. Tontu li : màndarga [X/O/–].
```

The part in square brackets is a **slot**: what changes from one sentence to the next. What a
slot says inside its brackets is a hint for people and for the model. Matching ignores it.

## Where they live

A pattern is a lexicon entry (`LexiconEntry` in the workspace's `_glossary` namespace) with
`metadata.kind: "pattern"`. It is written, edited, narrowed to a subject or grade, published and
audited exactly like a term, with `add_terms` / `edit_term` / `remove_terms` and `kind:
"pattern"`. An entry without `kind` is a term, so nothing stored before patterns existed changed.

The write tools refuse a pattern that could never match: one with no French or no Wolof frame,
no `[slot]`, or fewer than six letters of fixed words (« [A] et [B] » would match almost every
sentence in the book). Put one real sentence that follows the pattern in `example`, written
`French → Wolof`. It shows the model how a slot is filled better than any instruction does.

## How a line is matched

A passage **uses** a pattern when every fixed piece of the frame appears in it, in order, as
whole words, ignoring accents, case and the shape of apostrophes (`src/glossary/pattern.ts`).
The frame above has three fixed pieces: « écris le signe », « réponse : le signe ». It matches
« Écris le signe de l'animal qui n'appartient pas à l'ensemble. Réponse : le signe X. » and does
not match « Écris le signe du panier vide. » (no « Réponse »). Either language's frame can match,
so a Wolof line going to French is matched on the Wolof frame.

## Who reads them

```mermaid
flowchart TB
  L[Lexicon: terms + patterns] --> T[Translator: translate tool, render_document translateInto]
  L --> C[Composer: walk_document_section → wolofPatterns]
  T --> F[Wolof lesson file]
  C --> F
```

- **The translator.** `server/glossary-read.ts::groundingFor` gives each line its terms (up to
  40) and the patterns it uses (up to 5). The `translate` tool, `render_document`'s
  `translateInto` and the Wolof test all ground through it, so the test measures what production
  does. Each result reports the `patterns` it was handed, as it reports `glossaryTerms`.
- **The composer.** When a document's merged formatter stack declares a `wo` language variant
  and the subject has patterns, the first page of `walk_document_section` carries
  `wolofPatterns`: every pattern of the subject, with a note telling the composing model to write
  the document's Wolof lines with them (`server/composer-patterns.ts`). They come with the
  formatters, so `include: []` leaves them out with everything else already held.

## Building and testing a set

Patterns are mined from finished lessons and checked against them before anyone publishes
them. The CI maths sets are in `backend/imports/senegal/_glossary/proposals/`:

| file | lessons | use |
|---|---|---|
| `2026-12-08-sentence-patterns-lessons-1-30.json` | 1–30 | the Wolof test. Built without the test lessons, so scoring it on 31–46 is fair. 26 patterns. |
| `2026-12-08-sentence-patterns-all-lessons.json` | 1–46 | to publish once the experts approve. Adds the frames only lessons 31–46 use. 30 patterns. |

Each change carries `evidence`: how many sentences use the French frame, how many of those the
experts wrote with the Wolof frame, and the pair the example came from. A frame the experts
followed less than about half the time was dropped (« Il y a autant de [X] que de [Y] », 1 of 3).

From lesson 31 the guide stops asking for a **sign** (« Écris le signe… X ») and asks for a
**letter** (« Écris la lettre… a », in Wolof « Bindal arafu… Tontu li : arafu a »). Lessons 1–30
never use the letter wording, so the lessons 1–30 set has no frame for it. A new kind of
exercise needs a new pattern: patterns only cover sentence shapes the experts have already
written.

**First score (2026-12-08, `gemini-4-hydrogen`):** the lessons 1–30 set took the 163 test
sentences it matches from 62.1 to 66.2 chrF, and the whole test from 59.7 to 62.6.

Score a set with the Wolof test, once with the patterns and once with `--no-patterns`. Both
runs match the same sentences, so their `patternChrf` compare (see [the Wolof test](wolof-test.md)).
