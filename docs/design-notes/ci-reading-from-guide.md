# CI reading, rebuilt from the teacher's guide

> **Status: Live (2026-12-09) as one graph, `senegal/ci/reading`, one course per edition;
> the three edition graphs it replaced are retired. Four more editions (Sooninke, Mandinka,
> Balant, Saafi-Saafi) are built, not yet imported — see the last section.**
> The four choices at the end are decided. Choice 2 was revised twice: one graph per
> edition (2026-12-08), then one graph holding every edition, one course each
> (2026-12-09 — see *One graph for every edition*).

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

Both PDFs have real text, not scanned images. `pdftotext` returns the text in reading
order, so a script can parse it. The one exception is a ruled table whose step names
wrap over several lines: the text layout interleaves those lines with the other
columns, so those tables are read from the PDF's ruling lines instead (pdfplumber).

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
    A -. usesRoutine .-> R[InstructionalRoutine<br/>full script] --> RS[InstructionalRoutine<br/>step]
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
| `InstructionalRoutine` | the full script of a recurring activity, told once by the guide, with one child per step | 24, with 104 steps | guide |
| `Assessment` | integration weeks 8, 14, 19, 24 and the week-25 evaluation | 5 | guide |
| `Material` | classroom material | few | rarely named |

Edges: `hasPart` inside the curriculum, `hasChild` inside the standards,
`hasEducationalAlignment` from a session to its objective and from a week to its Palier
(as in CE1), `supports` from a skill to its objective, `usesRoutine` from a session to
its routine, and `hasPart` from a routine to its steps. Documents (`TeachingLearningMaterial`, `DocumentSection`, `covers`) come
later, cloned from CE1.

**One naming oddity.** The guide's *Leçon* is a `LessonGrouping`, and its *Jour* is a
`Lesson`. CE1 already made the day the `Lesson`; keeping that lets CI share CE1's
profile, formatters and templates. The lesson grouping is the one level CE1 lacks.

## Full scripts, kept once as routines

The guide tells each recurring activity in full the first time it comes up: every
step, what the teacher says and does, what the pupils do. After that it writes only
what changes. The first word dictation, in week 9 (tome 1 p.129), gives its three
phases with the teacher's and pupils' lines in full. Week 10's says only "E suit la
démarche pour dicter les mots suivants : safe, saf, foso…". Later sessions, up to
week 23, refer back to that one telling. The exception is a session headed *Dictée avec
évaluation formative*, which uses the same phrase: its heading names the routine, so it
points to that one instead (see "Four fixes across all editions").

So each full script is stored once, as an `InstructionalRoutine`, split into its
steps the way CE1's routines are: the parent holds the routine's name and opening
text, and each step is a child routine (`hasPart`, with a `position`) holding the
step's name and script. A later session keeps only its own content and points to the
routine with `usesRoutine`. The session that told the script in full points to it too,
unless the routine is borrowed from it (Langage L1 – Consolidation, told by a Langage L2
session that already points to its own L2 routine).
A full lesson plan for any session is then the routine's steps with that session's
content filled in.

```mermaid
flowchart LR
  A2[Activity: week 9 dictation<br/>told in full] -. usesRoutine .-> R[InstructionalRoutine<br/>Dictée de mots]
  A10[Activity: week 10 dictation<br/>its own words only] -. usesRoutine .-> R
  R --> S1[Step 1<br/>Mise en situation]
  R --> S2[Step 2<br/>Expérience d'apprentissage]
  R --> S3[Step 3<br/>Objectivation]
```

The guide marks steps three ways, and the script reads all three: numbered lines
("Étape 2 : Lire l'image"), phase labels ("Mise en situation :", "Objectivation :"),
and ruled tables whose first column names the step beside the teacher's and the
pupils' roles. 352 of the 353 sessions that refer back reach a full script. The one
that does not points to "la production individuelle (voir fiche)", a sheet that is not
in the guide.

Some sessions write a routine's activity out again instead of referring back, 74
of them, for two reasons. Each period opens with a full re-telling: weeks 9, 15
and 20 follow the review-and-assessment weeks (8, 14, 19) and bring new letters, so
the guide tells letter learning, dictation, short texts and remediation again with
those letters. And the comptines are written out every week of weeks 2–7, because
the week's comptine is the content. These sessions are linked to their routine by
activity title (`metadata.matchedBy: "activity title"` on the edge). A generator
reads every link the same way: the session's own words win, the routine fills in the
steps they leave out. `writtenInFull` only estimates how much the session says (at
least half the length of the first telling).

Targeted remediation shows why the routine has to be the right telling. Weeks 2–7
only list three alphabet steps; week 9 tells the five-phase démarche that weeks 16–23
refer back to. The routine is therefore taken from week 9 on, as for systematic
remediation.

A third group never refers back and is never written out again: from week 2 to week
7 the guide prints only an activity's step titles and that week's letters ("Présentation
des nouvelles lettres: j – J, k – K; Étape 1 : Présentation et lecture…; Étape 2 :
Consolidation…"), and from week 3 a Graphisme session is a title alone ("Tracer des
courbes"). Each of these activities is told in full once, in week 1 (week 2 for the
tracing, week 9 or 15 for the formative review and fluency), so that telling becomes a
routine and the short sessions link to it the same way, by activity title. A session
with no activity heading is matched by its own title, unless it opens on a later step
("Étape 4 :"), which marks the rest of an activity cut off by a misprinted heading.

An alphabet remediation in weeks 2–7 runs three week 1 activities as steps, and links
to each (`matchedBy: "step title"`), with two cautions an independent review of this
change surfaced. The alphabet song is told twice in week 1, once to learn it (Jour 1)
and once to rework it (Jour 2); remediation and the Jour 2/4 sessions take the second.
And step 3 keeps the title "Identification des composantes sonores" every week while
teaching that week's skill: it links to the counting routine only when it counts
syllables, to "Repérer…" or "Manipuler des syllabes" when it says so, and to nothing
when it works on onset and rhyme or phonemes, which no routine tells.

With that, 529 of the 546 lesson sessions (homework left aside) reach a full script
through a routine, and 9 more are a full script on their own. The 8 left are short
with no telling anywhere in the guide (five "Familiarisation avec le monde de l'écrit"
mini-lessons of weeks 3–7 and "Copier son nom"), or pieces the conversion split off
the session before them; the report lists them, with the few sessions the matching
misses because of a misprinted or unnumbered heading.

`CONVERSION_REPORT.md` lists each routine, where it was told in full,
and two things for the experts: Langage L1 never tells Consolidation in full, so the
Langage L2 telling is used; and on tome 1 p.7 the guide prints the Langage step names
one row above the text they name. That table is quoted as printed.

## How we build it

1. **A conversion script** (`backend/scripts/convert-reading-guide.mjs`, new) reads both
   tomes' text and writes the canonical `{ nodes, relationships }` envelope: the
   course, weeks, lessons, days, sessions with their content, the routines, the
   assessments, and the Paliers the guide quotes. Anything it cannot place goes into a
   report for the experts, not into the graph.
2. **The reconstructed standards** are a separate, reviewable step: objectives and
   skills written from what the sessions make pupils do, each marked
   `metadata.provenance: "inferred-from-guide"` with the pages it came from, then
   aligned to their sessions.
3. **Import it** with `import:kg-store` as `senegal/ci/reading-<edition>`, register the
   profile (CE1's; the `Leçon` grouping needs no change), deploy, and check with
   `walk_graph` and `check_draft`.
4. **Experts review it in the curator loop**, one week per draft.
5. **Documents come last**, cloned from the CE1 reading formatters.

## The reconstructed standards

They live as data in `backend/seeds/senegal/ci/reading-<edition>/inferred-standards.mjs`, applied by
`convert-reading-guide.mjs --inferred`. Experts review that file, not code. The table below is the
Pulaar edition's; the Wolof one has the same Paliers and objectives, worded from its own letters
(see *The Wolof edition* below).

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

**2. Language: one graph per edition of the guide** (revised 2026-12-08; superseded
2026-12-09 by *One graph for every edition*, which keeps this reasoning about what
differs and changes only where the editions live). We first built
one `senegal/ci/reading` from the Pulaar guide, on the view that only the structure
mattered. But the guide has one edition per first language, and the first-language half
differs between them: each alphabet has its own letters (Pulaar's ɓ, ɗ, ƴ), so the
letters taught each week differ, and with them the sessions, the routines' examples, the
texts, the dialogues and the reconstructed reading objectives. Translating one edition
into another would teach the wrong letter sequence. A class also uses exactly one first
language, so each edition's teacher guide is its own document. So each edition is its own
graph, `senegal/ci/reading-<edition>` (`reading-pulaar` first), built by the same converter
(`--edition`) and read by the same profile. The cost is that the French half and the
Palier wording are copied into each graph; if that starts to hurt, the language-neutral
routines can move into the workspace catalog. The lexicon and translator stay out of scope.

**3. Standards: reconstruct them from the guide.** Quoted Paliers go in verbatim; the
reading objectives and skills are inferred and marked as such. If the official "Guide
du CBEB, étape 1, niveau 1" turns up, each standard's wording is edited in place: its
id stays, so no session loses its alignment.

**4. Full scripts: kept once, as routines.** A session that only refers back
("E suit la démarche…") keeps its own content and points to the routine; the routine
holds the full script, split into its steps. Copying the script into every session
instead would repeat each one dozens of times, and a correction would have to be made
in every copy.

## The Wolof edition

Built by the same converter (`--edition wolof`) from *Guide de l'enseignant(e) CI – Wolof*,
Tomes 1 and 2. It has the Pulaar edition's frame exactly: 25 weeks, 60 lessons, the same
integration weeks (8, 14, 19, 24) and evaluation (25), 649 sessions, the same 36 routines.
The Pulaar guide was adapted from this one, so the differences are in the words, not the
shape. The converter learned these Wolof words:

- week labels: *Boole mooñ* (integration), *Natt* / *Nattum tolluwaay* (evaluation);
- *Waxin*, the Wolof title of some Langage L1 sessions;
- the bilingual first line of a step table (*Pàcc / Étapes · Yëngute Muse bi / Rôle de l'E*)
  and of an activity (*Jotaayu njàng mu jëkk / Activité 1   Dal / Acquisition*);
- the Wolof field labels after a Palier (*Sumb*, *Nisaru njàng mi*, *Jumtukaay yi*,
  *Sukkandikukaay*), which end the Palier's text;
- *Mbindum mbooloo*, the Wolof title of the first *écriture interactive*.

Two printing habits of the Wolof guide also needed handling: a step table that repeats its
header at the top of the next page, and a Palier hyphenated at a line end ("intona- tif").
A step table can also start below the end of the previous activity's table on the
same page (T1 p.14), so a telling's table now starts only below the telling's own heading.

The routines linked by activity title were reviewed one by one (224 links): 193 right,
16 partly right, 15 wrong. Twelve of the wrong ones had the right routine with the wrong
steps (the page-14 table above) and are fixed. One week 7 step that manipulates phonemes
was linked to "Manipuler des syllabes" and no longer is; the Pulaar graph had the same
link and loses it too (its only change, 2,545 → 2,544 edges). The rest are the guide's own
misprints or loose fits, listed per routine in the Wolof conversion report for the experts.

The reconstructed reading Paliers follow Wolof's own letter order:

| Palier | Weeks | Letters taught |
|---|---|---|
| 2 | 9–13 | a/aa/à, l, s, e, r, f, b, t, i, k, o, m, p, ë, g |
| 3 | 15–18 | é, ó, u, c, x, q, d, w, n, j, ñ |
| 4 | 20–23 | y, mb, nd, ng, nj, ŋ, h, and the hyphen of compound words (gaynde-géej) |

## The Seereer edition

Built by the same converter (`--edition sereer`) from *Guide de l'enseignant(e) CI – Seereer*,
Tomes 1 and 2: the same 25 weeks, 60 lessons, integration and evaluation weeks, and 36
routines; 647 sessions against Wolof's 649. The converter learned these Seereer words:

- week labels: *A tokrand* (integration), *A liiƥ o podel* (evaluation);
- *A layooƭ*, the Seereer title of some Langage L1 sessions (once misprinted *A layoot*);
- the Seereer field labels around a Palier (*Digand*, *Njofnax*, *Cangnir*, *A kayit*,
  *Tamloor*, *Pofe*, *Ndamlooxand*), which end a quoted objective;
- *A pind no leng*, the week-20 re-telling of *écriture interactive*.

Four printing habits of the Seereer guide also needed handling, none of which changes the
Pulaar or Wolof graphs (both rebuild byte for byte):

- "Je fais - Nous faisons - Tu fais" with hyphens where the other guides use dashes;
- "Poésie - Récitation" with a hyphen in tome 1, which had folded every tome-1 recitation
  into the remediation session before it;
- a page header whose two overlaid layers read "Semaine10" above "9" (T1 p.141), which had
  split a listening session in two;
- a step table that pdfplumber reads with empty columns in front, under its activity
  heading (the comptine, T1 p.14).

The routines linked by activity title were reviewed one by one (224 links): 205 right,
18 partly right, 1 wrong. The verdicts needed no converter change: they are the guide's own
wording and misprints, listed per routine in the Seereer conversion report for the experts.
The same review surfaced the folded recitations above, fixed after it.

A second, fuller review then checked the routines' scripts against their pages (36), every
"E suit la démarche" link (449) and the structure and standards. Placement, the special
weeks and the letter order were clean. What it found is either the guide's own misprints,
now notes in the conversion report, or converter behaviour the Pulaar and Wolof graphs share
(a Récitation routine keeps its lesson's objective in its intro; the day-5 *dictée avec
évaluation formative* links to *Dictée de mots*; the Langage L2 session that tells the
Consolidation also points to the borrowed L1 copy; the weeks 6–7 "Lecture L1 : Révision" has
no Séance number and folds into the session above). Those four were fixed afterwards across
all editions at once (see below). One is
worth knowing here: where the Wolof guide sends the L1 writing sessions of weeks 16–18 and
21 to *écriture interactive*, the Seereer guide sends them to *dictée à l'adulte*, and the
links follow the guide.

The reconstructed reading Paliers follow Seereer's own letter order:

| Palier | Weeks | Letters taught |
|---|---|---|
| 2 | 9–13 | u/uu, n, t, o/oo, f, m, a/aa, l, e/ee, i/ii, x, k, d, y, r |
| 3 | 15–18 | s, w, g, p, j, b, nd, mb, ng, ñ, c, ƭ |
| 4 | 20–23 | the glottal stop (ʹ), q, ƥ, ƈ, nj, nq, ɓ, ƴ, ŋ, ɗ, h |

## Four fixes across all editions

The Seereer review found four converter behaviours that the Pulaar and Wolof graphs share.
They were fixed together, and all three graphs rebuilt:

- **A Récitation routine's intro keeps only the method.** Récitation is told by a whole
  session, which opens on that lesson's header: its Palier, its poem's objectif spécifique,
  the poem itself ("Contenu"), the book page and an "Activité : … 30 min" banner. A generator
  reading the routine would have carried one poem's objective into every other poem's
  lesson. When a routine's intro quotes a Palier, only the teaching methods and the
  materials are kept from it (*Moyens pédagogiques*, *Matériels*, and their Pulaar, Wolof
  and Seereer labels).
- **A heading wins over the phrase.** The day-5 sessions headed *Dictée avec évaluation
  formative* (nine per edition, weeks 10–13 and later) say "E suit la démarche pour dicter
  les mots suivants … E note ceux qui ont des lacunes". They now point to *Dictée avec
  évaluation formative*, not to *Dictée de mots*.
- **No self-link on a borrowed telling.** The Langage L2 session of week 1 Jour 2 tells
  the Consolidation that *Langage L1 – Consolidation* borrows. It no longer points to that
  L1 copy; it keeps its own *Langage L2 – Consolidation*.
- **"Lecture L1 : Révision" opens a session.** Weeks 6 and 7 Jour 5 print the review
  heading with a colon and no Séance number. It is now read as a session heading, so its
  three activities (singing the letters, recognising them, manipulating syllables) are
  their own Lecture L1 session instead of sitting inside the Production d'écrits L1 session
  above.

Per edition, the graph gains two sessions and their links, and loses one `usesRoutine`:

| Edition | Nodes | Edges | `usesRoutine` |
|---|---|---|---|
| Pulaar | 1,087 → 1,089 | 2,544 → 2,549 | 675 → 674 |
| Wolof | 1,088 → 1,090 | 2,527 → 2,532 | 656 → 655 |
| Seereer | 1,089 → 1,091 | 2,551 → 2,556 | 674 → 673 |

Session ids are derived from a session's place in its day, so on those two days the
Production d'écrits L2 session and the homework move to new ids. The live graphs need
`import-kg --replace-published` to take this in.

## One graph for every edition

> **Status: agreed 2026-12-09, not built.** The open questions at the end of this section
> are still to be decided.

The three editions move into one graph, `senegal/ci/reading`. It holds one set of
standards shared by every edition and one course per edition. A new edition adds a
course; it does not add a graph.

```mermaid
flowchart TB
  F[Shared standards<br/>CBEB framework, domains, Paliers] 
  P[Course: Pulaar] -. hasEducationalAlignment .-> F
  W[Course: Wolof] -. hasEducationalAlignment .-> F
  S[Course: Seereer] -. hasEducationalAlignment .-> F
  N[Course: a new edition<br/>added as a draft] -. hasEducationalAlignment .-> F
```

### What is shared, and what stays per course

Decision 2's reasoning still holds: an edition differs in its letters, so in its
sessions, texts and reading objectives. What changes is that the parts which do not
differ are written once. The three graphs were compared node by node on 2026-12-09:

- **Standards, partly shared.** A standard is one node when several editions word it
  the same under the same parents; the converter already makes the language name
  generic in the Paliers ("en langue nationale (L1) et en français (L2)"; each guide's
  own wording stays on the node). The merge gives 171 standards where the three graphs
  held 235: 26 held by all three editions, 12 by two, and 133 by one. Most of the
  one-edition standards are the reconstructed reading objectives: 24 of each edition's
  30 read the same, but they sit under the reading Paliers 2–4, which name the
  edition's own letters, so each edition keeps its own. Experts rewording those Paliers
  generically would let them merge; that is a content choice, not a merge rule.
  Each standard lists the editions that hold it (`metadata.editions`) and where each
  guide states it (`metadata.sources`).
- **Sessions, not shared.** Even the French (L2) sessions match word for word in only
  3 of 88 Langage L2 sessions: each cites its own guide's page numbers, and the wording
  drifts. The editions also hold 648, 651 and 649 sessions (Pulaar, Wolof, Seereer), because each guide prints a
  few sessions differently. Sharing sessions would mean reconciling 650 sessions by
  hand, so each course keeps its own weeks, lessons, days, sessions and routines.
- **Routines, per course.** Their scripts carry the edition's examples (the alphabet
  song is the edition's alphabet).
- **Documents, per course.** A teacher guide covers one course, so each edition's guide
  is still its own document.

### Where the language is written

The guide's text is French in every edition, so every node's `inLanguage` stays `fr`:
LC means the language the content is written in. The edition's first language is a
different fact, recorded once on its course as `metadata.firstLanguage` (a BCP 47 code
and a name: `fuc` Pulaar, `wo` Wolof, `srr` Seereer). Everything under a course belongs
to that edition, and a session's L1/L2 is already in its `discipline` ("Langage L1"), so
nothing below the course needs a language field. A reader tells two editions' "Semaine 3"
apart by the course in its path, which `find_node` returns.

This is not the language a document is produced in (`FR`/`WO`, a file's `variant`): a
Wolof-edition teacher guide can still be rendered in French.

### Ids

Every curriculum node keeps the id it has today, so the three graphs' courses, sessions,
routines and their edges move across unchanged. Every standard gets a new id, seeded from
its wording and its parents' wording, and the alignments that pointed to an edition's copy
are re-pointed to the merged node. No document, draft or
file record exists yet in any of the three namespaces (checked 2026-12-09), so nothing
outside the graph refers to the ids that go away. That stops being true once documents
are produced, which is why the merge comes first.

### What the server needs

Two code changes, both small:

1. **A new node copies its provenance from its own course.** `add_nodes` fills a new
   node's licence and attribution from the first node of the same label anywhere in the
   graph (`kg-recipes/lc.ts`). In a merged graph a session added to the Wolof course
   would cite the Pulaar guide. It should copy from a node under the same parent, then
   the same course, then anywhere.
2. **Adding an edition lands as a draft.** Today a new edition is a new namespace,
   imported whole. Once experts edit the merged graph, rebuilding it and importing with
   `--replace-published` would erase their edits. `scripts/stage-kg-additions.mjs` puts
   onto the draft only the nodes and edges the live graph does not hold, by id, and
   skips everything it does hold even where the prepared copy reads differently. It runs
   through the same two-phase, audited path as every edit (the `stageAdditions`
   mutation, `kg-store/additions.ts`), so the curator loop reviews and publishes it. One
   edition is about 3 MB and an audit record, which carries its edit's whole diff, is
   capped at 1 MiB by Firestore, so the additions go in as several draft edits of about
   500 KB each: nodes first, then the edges between them.

The parser needs nothing: it reads containment by id, so three courses with weeks 1–25
each do not collide. Checked 2026-12-09 by parsing the three current graphs together:
2,700 curriculum units and 790 roots, exactly the sum of the three parsed alone, and
75 weeks. A merge step (`scripts/merge-reading-editions.mjs`) reads the edition graphs and writes one
envelope: shared standards kept once, alignments re-pointed, one course per edition. A
standard's id comes from its wording and its parents' wording, so adding an edition later
never changes an id already in the graph.

### Adding an edition

1. Teach the converter the new guide's words, as for Wolof and Seereer (`EDITIONS`, week
   labels, field labels).
2. Run it for the new edition. Its standards that read the same as a shared one get that
   shared node's id; the rest are new.
3. Rebuild the merged graph with every edition (`merge-reading-editions.mjs`). If nobody has
   edited the live graph since its import (read its audit), replace it whole
   (`import:kg-store … --replace-published`): that also updates `metadata.editions` on the
   standards the new edition shares, which staging additions cannot. Otherwise stage what is
   new onto the draft (`npm run stage:kg-additions -- senegal ci reading
   imports/senegal/ci/reading/knowledge_graph.json --by <who>`, then `--apply`), review
   it like any other draft, publish.
4. Add its section to the graph guide (each edition's guide differs from the others by
   about a dozen lines: its letters and its words).

### Retiring the three old graphs

Once the merged graph is live and checked, the three edition graphs are retired
(decided 2026-12-09). Nothing in the server removes a namespace today, so without this
step they would stay listed beside `senegal/ci/reading`, and an expert could keep
editing a graph nobody reads.

**Retired means hidden, not deleted.** Every place that offers a graph (`set_context`,
`get_context`, the KG explorer) reads one list, built from the store's namespace
pointers (`activate.ts::refreshAvailableContexts`). A retired namespace has a record
`{ namespace, replacedBy, at, by }` in its own collection (`kg_retired`), and that list
skips it. The record is not a field on the pointer because publishing and discarding a
draft rewrite the pointer whole. A `set_context` that
names it is refused with the name of its replacement:

> `senegal/ci/reading-wolof` was retired on 2026-12-… and replaced by
> `senegal/ci/reading`: the Wolof edition is its course « Lecture CI (Wolof) ».

The nodes, edges, profile cell and audit trail stay where they are. Deleting them would
gain nothing worth the risk: the audit trail is the record of who changed what, and a
deletion cannot be taken back. Undoing a retirement removes the record.

**A script, like import and export.** `npm run retire:kg -- <workspace> <grade>
<subject> --replaced-by <subject> --by <who>` does a dry run by default and writes only
with `--apply`. It refuses a namespace with an open draft (someone's work in progress), or a
replacement that does not exist, and records a `retire` audit event, read back by `read_audit`.
`--undo` removes the record.

**A running server learns of it at restart.** The list is built at startup, and rebuilt
only when a `set_context` names a graph the list lacks (PR 327). A graph retired while the
server runs is still in its list, so nothing triggers that rebuild for it: the retirement
reaches the connector at the next deploy or restart.

**Order.** Import `senegal/ci/reading`, check it (`namespace_stats`, `check_draft`, a
walk of each course), retire the three, restart. The three profile registrations in
`src/adapters/index.ts` stay until the retirement has held for a while, so an undo
still finds an adapter; removing them is a later cleanup.

### Open questions

- **The graph guide.** One guide with a section per edition, written from the three
  current ones.
- **The profile.** `CI_READING_PROFILE` is registered under one key instead of three.

## Four more editions: Sooninke, Mandinka, Balant, Saafi-Saafi (2026-12-09)

Built by the same converter from the four guides' two tomes each, then merged with the first
three into `senegal/ci/reading`: seven courses over 359 standards, 40 of them shared by two
editions or more (7,439 nodes, 17,563 edges). Each new edition has the 25 weeks, 60 lessons, 100 days, 5 assessments and
the 36 routines (171–172 routine nodes with their steps), 646–650 sessions, every one aligned.
The first three editions still rebuild byte for byte, so no live id moves; the merge changes
38 live nodes, all of them standards gaining editions in `metadata.editions`, and the
framework's attribution.

The converter learned each guide's words:

| | Integration / evaluation weeks | Langage L1 title | Field labels ending a Palier | *Écriture interactive* told as |
|---|---|---|---|---|
| Sooninke | *Yeregende* / *Xencende* | *Sefe moxo* | *Xaranŋunde muurifo* | *Kafon safande* |
| Mandinka | *Kafuñoomoo* / *Tenbesumaŋo* | *Diyaamuñaa* | *Nikindiri bayindikuo* | *Jamaa safeeroo* (on the line under the title) |
| Balant | *Ginhótir*, *NƁuuru ma nhotirre*, *Ginɓuurur* (*Gimbuurur*) / *Ginliigi bjete* | *Fnsaante* | *Gifuuŋin…* | *Ginsafi fnbúŋ* |
| Saafi-Saafi | *Ɓekɗoh*, *Ambsoh* / *Ɓees teembin* | *Woyohaaɗ* | *Yuriɗkohaaɗi…* | *Minsin yakak* |

Printing habits that needed handling, none of which touches the first three editions:

- the Sooninke footer spells the language *Sooninke*, the Saafi-Saafi one *Saafi-saafi*, and
  the Balant tome 2 prints its footer over an older *CI - Wolof* one, split into fragments;
- the Balant pages carry a page-sized frame that the table reader took for a table holding
  every step table on the page; a table that only frames other tables is now skipped;
- the Sooninke week 20 Jour 1 prints its homework with no heading: a header that moves to
  the next day on a page opening that day's *Séance 1* is now trusted;
- one Sooninke step table is headed *Activités de l'E*, not *Rôle de l'E*;
- the new guides' Paliers name their language as *en Sooninke(L1)*, *en en …*, *(L2)* with
  no space, or wrongly *en wolof (L1)* (Balant, Saafi-Saafi): for these editions every such
  wording is read as the one CBEB statement. The first three keep their old pattern, since
  their Palier ids derive from it;
- a session whose activity heading is misprinted or missing is matched to its reconstructed
  objective by its opening line;
- a header naming an earlier day than the one running (Sooninke T1 p.82 "Jour 2" after Jour 3,
  or a hidden layer under the printed day, T2 p.127 and p.146) is a misprint: a day never goes
  back within a week. This rule holds for every edition, and the first three have no such page;
- two more heading shapes: Sooninke's week 1 "Golli fana / Activité 1 Xaran fanan kitayu /
  Acquisition" (no colon) and Mandinka's "Activité / Baaroo 1 : Acquisition / Dundaa".

Each edition was then reviewed against its pages, as Wolof and Seereer were: about 220 links
by title each (Sooninke 214 right, 8 partly, 1 wrong; Mandinka 208 / 8 / 2; Balant 211 / 9 / 1;
Saafi-Saafi 203 / 14 / 3), every routine's telling, and the structure. The converter errors it
found are fixed above; the rest are the guides' own misprints, now notes in each conversion
report. Two things it found were shared with every edition, and were fixed in a second
change (below).

The reconstructed reading Paliers follow each guide's own letter order, read off its
*Présenter …* steps (Balant's ŧ and ƃ are printed so):

| Edition | Palier 2 (weeks 9–13) | Palier 3 (15–18) | Palier 4 (20–23) |
|---|---|---|---|
| Sooninke | a/aa, f, r, e/ee, t/tt, s, o/oo, g/gg, i/ii, u/uu, d/dd, b/bb, n/nn, m/mm | k/kk, l/ll, x, c/cc, j/jj, p/pp, y, q/qq | ñ/ññ, ŋ/ŋŋ, h, w, nb, nd, nj, ng |
| Mandinka | o/oo, t, b, a/aa, f, e/ee, r, i/ii, s, d, k/kk, u/uu, n/nn | m, p/pp, g, w, c/cc, x, ñ | h, l/ll, ŋ, nb, j/jj, nd, ng, nj |
| Balant | i/ii, a/aa, l/ll, b, n/nn, e/ee, m/mm, u/uu, s, o/oo, g/gg, t, í/íi | f, r/rr, h, y, d, ú/úu, w, ŋ, nt, j, nd, ó/óo, ŧ, ñ, mb, é/ée | ƃ, ng, nh, nw, nf, nŧ, nŋ, nɓ, nr, nj, nñ |
| Saafi-Saafi | a, ɗ, i, k, o, h, s, aa, n, u | t, e, ŋ, ng, ee, w, ɓ, ii, m, oo, r, uu, y | l, g, nd, p, f, ñ, c, mb, nj, ŋŋ, the hyphen |

**Going live.** Nobody had edited the live graph since its import (its audit was empty on
2026-12-09), so the seven-edition graph replaces it whole with `--replace-published`
rather than staging additions: that keeps every id and also updates the shared standards'
edition lists. Check the audit again right before running it. The graph guide gains the
four editions (table, words, letter rules) through `edit_profile`, since the import keeps
the live guide.

## Two printing habits fixed in every edition (2026-12-09)

The reviews of the four new editions found two defects the first three shared, both from
text the plain-text layout cannot read right. A small reader (`scripts/read-guide-glyphs.py`)
finds them from the PDF's own characters, and the converter repairs the page text before
reading it:

- **Bullets drawn as a "y".** Some lists use a bullet that is the letter "y" in the
  Wingdings font, which the layout reads as a "y" ("y Qui parle dans ce texte ? y A qui
  parle-t-il ?"). A real "y" (the syllable tables' "y u yu") is in the text font, so the
  font tells them apart: 669 such bullets across the 14 tomes (two more sit off the page, unprinted), found by the word printed
  after each and turned into "•". The step tables, read from the same characters, get the
  same bullet, so each item now starts its own line.
- **A heading drawn over an older wording.** Tome 1 p.78 of the Wolof, Balant and
  Saafi-Saafi guides draws "Apprentissage (à l'oral) des connecteurs spatiaux et temporels"
  over "… spatio et temporels", a few points to the right; the layout interleaved the two
  over nine lines and the activity was titled ":Apprentissage". The copy drawn last is the
  one a reader sees, and it now heads the session (with its 30 minutes). Page headers and
  footers drawn over older layers are left alone: the converter already reads those.

Every node keeps its id and every link stays: the merged graph changes in 120 nodes, all
of them text (86 session texts, 34 titles or step descriptions, and the p.78 session's
activity and duration in three editions).

## CP reading: the second year, from the same converter (2026-12-09)

The CP guide (*Guide de l'enseignant(e) CP*, two tomes per edition) has the CI's shape, so the
same converter builds it: `scripts/convert-reading-guide.mjs --grade cp`. What differs between
the grades lives in one file per grade, `scripts/reading-guide/ci.mjs` and `cp.mjs` (headings,
footers, routine table, per-edition notes); the seven CI editions rebuild byte for byte. The
graph is `senegal/cp/reading`, one course per edition as for the CI: Pulaar first, then Wolof,
Seereer, Sooninke and Mandinka (see *The other four CP editions* below).

**The year.** 25 weeks: four periods of teaching (weeks 1–8, 10–13, 15–19, 21–23), integration
weeks 9, 14, 20 and 24, and an evaluation week 25. Three lessons a week as in the CI (60 in all),
100 days. The guide quotes Paliers 5 to 8 of the CBEB (étape 1, niveau 2) for Langage,
Récitation and Production d'écrits, one per period. Pupils first revisit their first
language's letters learnt at the CI, then learn to read French: letters carried over from the
first language (period 1), then French sounds and spellings — nasal vowels, *ch*, *oi*, then
*er*, *tr*, *tion*, then *eil*, *ouil* (periods 2–4) — while the first language moves to text
study and comprehension strategies.

**Routines told once per period.** The CI guide tells each method once. The CP guide tells
it again at the start of each period — weeks 1, 10, 15 and 21 — and the method changes (week
10's letter lesson presents groups of letters, week 1's carries letters over from Pulaar). So
each telling is its own routine, named after its week when a method has more than one
(« Apprentissage de lettres (semaine 10) »). A session follows the telling its sentence names
(« la démarche de la semaine 15, jour 2 »), else the telling of its own period; a session that
writes the method out again is linked by its title to its period's telling.

The guide's sentences are less regular than the CI's, and the converter reads them as follows:

- « E utilise la démarche » and « démarchepour » count like « E suit la démarche »;
- a sentence ends at its full stop, at the colon of « avec le contenu suivant : » (a poem or
  word list follows), or where the next sentence or activity starts;
- a sentence pointing to a week that tells no such method falls back to its period's telling,
  and is listed for the experts;
- **a session follows its own language's method**: some forty L2 sessions point to « la leçon
  de Langage L1 » or « la compréhension à l'audition L1 » (a copy-paste from the L1 session);
  they are read as L2 and listed;
- « pour la production d'écrits » over an activity headed *Dictée à l'adulte* or *Écriture
  interactive* means that method;
- the L1 and L2 weekly reviews are two methods (the L2 one reads groups of letters, syllables
  and words, then dictates).

One heading the guide misprints is corrected by page, where the guide's own structure settles
it (`MISPRINTED_TITLES` in `cp.mjs`): Pulaar T2 p.43 titles the French poem of week 15 Jour 4
« Poésie-Récitation L1 », and the later weeks point to it as the L2 Récitation.

**Reconstructed standards.** As in the CI, the reading and writing sessions quote nothing, so
`seeds/senegal/cp/reading-<edition>/inferred-standards.mjs` words one reading Palier per period
(5 to 8, `provenance: inferred-from-guide`) and its objectives. They name no edition — « langue
nationale (L1) » and French letters only — so the other editions can reuse them word for word
and the merge shares them.

**Reviewed.** An independent pass checked all 784 links of the first Pulaar build against the
pages: 39 converter errors (fixed above, mostly headings the layout reading missed — « Séance 2
| », a lowercase « séance », « Lecture L 2 : Acquisition globale de mots | 15 min » inside a
session) and 32 links that follow a misprint of the guide (now read by the rules above or listed
in the conversion report).

### The other four CP editions

Wolof, Seereer, Sooninke and Mandinka convert with the same rules. Their standards files
re-export the Pulaar one: from week 10 on, every edition teaches the same French letters on the
same days, and the Palier 5 statements list none, so the five editions share every
reconstructed standard (65 standards are shared by all five; the rest are the Langage,
Récitation and Production d'écrits objectives each guide quotes in its own words).

Reading them taught the converter a few more of the guide's habits, none of which changes a CI
edition:

- a table's « Activités de l'E » header printed across the activity heading below it, over two
  lines or one (« Activités de l’EActivité 1 | Acquisition | 30 min ») — Wolof, Seereer,
  Mandinka and Sooninke, week 1;
- the end of a paragraph printed on a session heading's line, far to its left or right before
  it (« absent.   Lecture L2  Séance 2 », « …l’expression. Langage L1 : Séance 2 »);
- headings misspelt (« nouvellse lettres », « Remédiation systematique »), and a heading with no
  colon whose next line is a form's label (« ÉTAPE : LANGAGE  Date : »);
- « la démarche pour la leçon de la semaine 15 » names no method: the session's own activity
  heading does.

**Reviewed.** Four reviewers checked 50 links per edition against the pages (weighted towards the
kinds the Pulaar review found wrong). They found two faults of the converter, common to all five
editions, Pulaar included, and none from a misprint of the guide:

- *Vocabulaire*, *Développement de la fluidité* and *Lecture et compréhension de petits textes*
  are told once in L1 and once in L2, a day apart, with each language's own words (the L2
  Vocabulaire teaches French suffixes, the L1 one the first language's). Read as one method, every
  French session followed the first-language telling. They are now one routine per language, as
  *Compréhension à l'audition* already was.
- A weekly review tells its own short vocabulary and dictation steps; they were also linked to
  the *Vocabulaire* and *Dictée de mots* lessons. They no longer are.

What the reviewers took for wrong links on sessions with two activities (Consolidation then
Exploitation, Vocabulaire then Acquisition globale) were one link per activity, which is right.
After the fixes, every flagged session links as the pages say. The CP build also drops a routine
no session follows (eight Langage L1 Consolidation and Révision tellings: Langage L1 runs those
the L2 way).

**Going live.** `senegal/cp/reading` was imported with the Pulaar edition alone; the five-edition
graph replaces it in place. All 738 Pulaar sessions keep their ids; 63 routine nodes give way
to their per-language versions (or go, unused), and the sessions' links move with them. No
document covered the graph yet, so nothing points to the ids that go.

