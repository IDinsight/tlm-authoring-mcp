# CI reading, rebuilt from the teacher's guide

> **Status: Agreed (2026-12-08), being built.** The three choices at the end are
> decided. The conversion script is the first piece.

## What we want

A CI reading subject in the `senegal` workspace, built from the Ministry's teacher's
guide instead of from a curriculum file, because we do not have the curriculum file.
The sources read for this note are *Guide de l'enseignant(e) CI – Pulaar*, Tome 1
(204 pages) and Tome 2 (156 pages), MEN 2023.

## What the guide gives us

**The structure of the whole year.** The two tomes together hold 25 weeks:

| | Tome 1 | Tome 2 |
|---|---|---|
| Weeks | 1–14 | 15–25 |
| Lessons | Leçons 1–36 | Leçons 37–60 |
| Integration weeks (*Tabitingol*) | 8, 14 | 19, 24 |
| End-of-level evaluation (*Ɓeto tolno*) | — | 25 |

Every page is headed `Semaine N · Jour N · Leçon N`. Every teaching week has 5 days and
3 lessons, in the same rhythm:

| Day | Lesson | Sessions, tome 1 (weeks 1–13) | Sessions, tome 2 (weeks 15–23) |
|---|---|---|---|
| Jour 1 | Leçon *a*, part 1 | Langage L1 (2 séances) · Lecture L1: letters of the alphabet · Graphisme | Langage L1 · Lecture L1: review, new letters, building and reading words · Production d'écrits L1 |
| Jour 2 | Leçon *a*, part 2 | Langage L2 (2 séances) · Lecture L1: sounds of speech · Familiarisation avec l'écrit · Remédiation systématique | Langage L2 · Lecture L1: dictation, vocabulary, reading short texts · Écriture L1 · Remédiation systématique |
| Jour 3 | Leçon *b*, part 1 | as Jour 1, plus Compréhension à l'audition L1 (and L2 from week 3) | as Jour 1, with Production d'écrits L2 |
| Jour 4 | Leçon *b*, part 2 | as Jour 2, ending with Remédiation ciblée | as Jour 2, plus Compréhension à l'audition L2, ending with Remédiation ciblée |
| Jour 5 | Leçon *c* | review: letters, alphabet, phonological games | review and dictation with formative evaluation |

So the year moves from recognising letters and sounds (tome 1) to decoding words and
short texts and writing them (tome 2), on the same weekly frame. Each session holds
numbered activities with a duration. Each activity runs as steps in the same three
moves, *Je fais / Nous faisons / Tu fais*, and every day ends with *Activités pour la
maison*.

**Some of the standards, verbatim.** A Langage lesson opens with its curriculum
reference: the Palier (in Pulaar and French), a learning objective and a specific
objective. It cites "Guide du CBEB, étape 1, niveau 1". That is the same framework the
CE1 reading graph already holds: sub-domain → core competency → Palier → specific
objective. The two tomes quote Paliers 1 to 4, for oral production and for written
production (pupils compose a sentence for the teacher to write down). That makes about
8 distinct statements. For example:

> Palier 1 : Intégrer le vocabulaire, les comportements non verbaux et le schéma
> intonatif adéquats … relatifs à la prise de contact et à la prise de congé …
>
> Palier 4 : … production d'énoncés oraux relatifs à la demande de permission et de
> services en pulaar et en français.

**What it does not give us.**

- **Standards for the reading sessions.** The letters, sounds, words, dictation and
  short-text sessions never quote a Palier, in either tome. Those are the core of a
  reading course.
- **A header on most lessons.** Only 14 of the 60 lessons restate their objective
  (6 in tome 1, 8 in tome 2). The rest say "E suit la démarche…".
- **Clean language.** Three times the Pulaar guide says "en wolof et en français"
  (twice in tome 1, including Leçon 22, and once in tome 2). It was adapted from a
  Wolof edition, which probably exists.
- **Consistent standards.** Palier 4 (oral) appears with two different wordings: once
  about "demande de permission et de services", once reusing Palier 2's "recherche
  d'informations". Only the official CBEB text can settle which is right.

Both PDFs have real text, not scanned images. `pdftotext` returns the tables in reading
order, so a script can parse them.

## The data model

Three layers, all in node types the CE1 reading graph already uses. Inside a layer,
nodes contain each other. Between layers, they point at each other.

```mermaid
flowchart LR
  subgraph S[Standards]
    F[StandardsFramework<br/>CBEB étape 1 niveau 1] --> DOM[SFI: domain] --> P[SFI: Palier 1–4] --> OS[SFI: Objectif spécifique]
    LC[LearningComponent<br/>skill] -. supports .-> OS
  end
  subgraph C[Curriculum]
    CO[Course] --> W[LessonGrouping: Semaine] --> L[LessonGrouping: Leçon] --> D[Lesson: Jour] --> A[Activity: séance]
    A -. usesRoutine .-> R[InstructionalRoutine]
  end
  A -. hasEducationalAlignment .-> OS
  W -. hasEducationalAlignment .-> P
```

| Node | In the guide | About how many | Source |
|---|---|---|---|
| `StandardsFramework` | CBEB, étape 1, niveau 1 | 1 | named by the guide |
| `StandardsFrameworkItem`, domain | communication orale / écrite | a few | named by the guide |
| `StandardsFrameworkItem`, Palier | Palier 1–4 | ~8 | quoted verbatim |
| `StandardsFrameworkItem`, Objectif spécifique | what one session teaches | to be found | 14 lessons state one; the rest inferred |
| `LearningComponent` | a finer skill under an objective | to be found | inferred |
| `Course` | the CI reading year | 1 | guide |
| `LessonGrouping` (`groupName: "Semaine"`) | a week | 25 | guide |
| `LessonGrouping` (`groupName: "Leçon"`) | a lesson | 60 | guide |
| `Lesson` (`description: "Jour N"`) | a day | ~125 | guide |
| `Activity` | a session; its numbered activities, steps and durations are its `content` | hundreds | guide |
| `InstructionalRoutine` | the *Je fais / Nous faisons / Tu fais* pattern of a session type | a dozen or so | guide |
| `Assessment` | integration weeks 8, 14, 19, 24 and the week-25 evaluation | 5 | guide |
| `Material` | classroom material | few | rarely named |

Edges: `hasPart` inside the curriculum, `hasChild` inside the standards,
`hasEducationalAlignment` from a session to its objective and from a week to its Palier
(as in CE1), `supports` from a skill to its objective, `usesRoutine` from a session to
its routine. Documents (`TeachingLearningMaterial`, `DocumentSection`, `covers`) come
later, cloned from CE1.

**One naming oddity.** The guide's *Leçon* is a `LessonGrouping`, and its *Jour* is a
`Lesson`. CE1 already made the day the `Lesson`; keeping that lets CI share CE1's
profile, formatters and templates. The lesson grouping is the one level CE1 lacks.

## How we build it

1. **A conversion script** (`backend/scripts/convert-ci-guide.mjs`, new) reads both
   tomes' text and writes the canonical `{ nodes, relationships }` envelope: the
   course, weeks, lessons, days, sessions with their content, the routines, the
   assessments, and the Paliers the guide quotes. Anything it cannot place goes into a
   report for the experts, not into the graph.
2. **The reconstructed standards** are a separate, reviewable step: objectives and
   skills written from what the sessions make pupils do, each marked
   `metadata.provenance: "inferred-from-guide"` with the pages it came from, then
   aligned to their sessions.
3. **Import it** with `import:kg-store` as `senegal/ci/reading`, register the profile
   (CE1's, plus the `Leçon` grouping), deploy, and check with `walk_graph` and
   `check_draft`.
4. **Experts review it in the curator loop**, one week per draft.
5. **Documents come last**, cloned from the CE1 reading formatters.

## The reconstructed standards

They live as data in `backend/seeds/senegal/ci/reading/inferred-standards.mjs`, applied by
`convert-ci-guide.mjs --inferred`. Experts review that file, not code.

**One reading Palier per period.** The quoted Paliers change at weeks 1, 9, 15 and 20, right
after each integration week, and the reading sessions change at the same weeks. So the
reading strand (*Communication écrite – Lecture-écriture*) gets Paliers 1–4, one per period,
each worded from what that period teaches:

| Palier | Weeks | What pupils learn to read and write |
|---|---|---|
| 1 | 1–7 | the alphabet as a whole, syllables heard and counted, the class book, pen control |
| 2 | 9–13 | letter–sound: short and long vowels, first consonants (s, r, w, h, y, t, d, l, b), syllables, words, short sentences |
| 3 | 15–18 | m, k, ɓ, ɗ, g, c, p, j; words, sentences, short texts |
| 4 | 20–23 | ñ, ŋ, ƴ, mb, nd, nj, ng, ’; fluent reading and comprehension of short texts |

**Objectives by kind of session.** Under each Palier, one objectif spécifique per kind of
reading work the period holds: new letters, building words, dictation, vocabulary, short
texts, fluency, handwriting, listening comprehension (weeks 1–7: alphabet, letters in names,
syllables, the class book, graphism). 30 in all. A session aligns to each objective it works
on, so a Lecture L1 session with révision, dictée and vocabulaire aligns to all three.

**What aligns where.**

- Review, targeted remediation and homework work on the whole period, so they align to the
  period's Palier.
- Langage, Récitation and Production d'écrits quote their standard only on the lesson that
  opens a new objective. The lessons after it align to that quote's objectif d'apprentissage,
  within the same period (*carried forward*).

Every node and edge built this way carries `provenance: "inferred-from-guide"` (or
`"carried-forward"` on the edge), so experts can tell it from a quote. The conversion report
gives the coverage table: all 646 sessions are aligned.

## Decisions (2026-12-08)

**1. The lesson model: week → lesson → day → session.** The guide's *Leçon* spans two
days (*a* on Jours 1–2, *b* on Jours 3–4, *c* on Jour 5). Storing days only, as CE1
does, would leave a lesson's objective nowhere to live and make every lesson edit touch
two nodes. Storing lessons only would lose the day, which is how a teacher plans and
how CE1's templates are cut. Keeping both costs one level and ~60 nodes.

**2. Language: it does not matter.** What we are after is the structure: standards,
course, sessions and activities. We build `senegal/ci/reading` from the Pulaar guide as
it is, and leave the lexicon and translator out of scope.

**3. Standards: reconstruct them from the guide.** Quoted Paliers go in verbatim; the
reading objectives and skills are inferred and marked as such. If the official "Guide
du CBEB, étape 1, niveau 1" turns up, each standard's wording is edited in place: its
id stays, so no session loses its alignment.
