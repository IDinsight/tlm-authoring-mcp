<!--
  ⚠️  SEED, NOT THE SOURCE OF TRUTH.

  This file is what a namespace's guide was FIRST CREATED FROM. The guide the
  server actually serves lives in that namespace's config cell in Firestore, and
  experts edit it there through `edit_profile`. The two drift apart the moment
  anyone edits the live one.

  To read what is actually in force:   get_graph_guide  (or get_profile)
  To change it:                        edit_profile, then publish_draft

  Editing THIS file changes nothing that is running. It is used only to seed a
  brand-new namespace, and it is not shipped in the production image.
-->


# CP Reading — graph guide

How the CP-reading knowledge graph is shaped, and how to author it. Guidance for
you (the LLM), not machine config: the server already parses the graph; read this
to know the conventions before you walk or edit it.

## The subject in one line

A **bilingual** (first language L1 / French L2) second-year reading and language
programme, organised by **week**, copied from the Ministry's teacher's guide (*Guide de
l'enseignant(e) CP*, tomes 1 and 2). It follows the CI year, whose reading graph is
`senegal/ci/reading`. The guide has one edition per first language, and
this graph holds three of them, **one `Course` per edition** over one shared set of
standards:

| Edition | Its course (`metadata.firstLanguage`) | Its fiche document | Code |
|---|---|---|---|
| Pulaar | « Lecture CP (Pulaar) – Guide de l'enseignant(e) » (`"Pulaar"`) | « Fiches de leçon – CP Pulaar » | `fuc` |
| Wolof | « Lecture CP (Wolof) – Guide de l'enseignant(e) » (`"Wolof"`) | « Fiches de leçon – CP Wolof » | `wo` |
| Seereer | « Lecture CP (Seereer) – Guide de l'enseignant(e) » (`"Seereer"`) | « Fiches de leçon – CP Seereer » | `srr` |

- **Find the edition first.** Every week, leçon, day and séance belongs to
  exactly one course, so start from the edition's course (`namespace_stats` lists the
  courses as roots) and walk down from it. All three editions have a « SEMAINE 3 »: `find_node`
  returns each match's `path`, which names its course. If the person has not said which
  edition, ask.
- **The text is French in every edition** (`inLanguage: "fr"`). The language an edition
  teaches is its course's `metadata.firstLanguage`; a séance's own `metadata.language`
  (`L1`/`L2`) says whether it works in that language or in French.
- **The letters, texts and dialogues differ between editions.** Never carry one
  edition's content into another by translating it, and never let a Wolof séance follow
  a Pulaar routine: each edition was read from its own guide.

## How it was built, and what that means for you

The guide's PDF was read by pydelity, then turned into this graph by a script
(`backend/scripts/pydelity-graph/build-graph.py`) and checked by an audit
(`audit-graph.py`). Each edition was built and audited on its own, then the editions were
merged into this graph (`merge-reading-editions.mjs`), which changes nothing but the ids of
the standards they share. **No model wrote any of its text.** Every node is one of four
things, said by `metadata.provenance`:

- `quoted-from-guide` — the guide's words, word for word, with
  `metadata.source` saying where: `tome`, `printedPages`, and the pointer into pydelity's
  reading (`tomePointer`). A guide typo stays a typo.
- `quoted-from-official-guide` — the official standards, from the MOHEBS *Guide
  pédagogique*.
- `inferred-from-guide` — implied by the guide but never printed as such (the Course,
  the CBEB framework, the strands); `metadata.inferredFrom` says how.
- `document` — the fiche document, its sections and its layout.

Where the build could not decide something — a refer-back to a démarche the guide never
prints in full, a sentence naming the wrong language, a day split in two by a misprinted
page tab — **it left the link out on purpose** and listed the case for the experts in
its build report. A missing link is not a gap for you to fill from a neighbouring
séance; filling gaps from neighbours is exactly how an earlier graph of this guide went
wrong. Ask.

No séance had to be moved by hand in CP: pydelity filed every one under its printed day.

**Many CP refer-backs are still open.** The CP guide often points back in free prose, and
about a hundred such sentences per edition name a démarche no rule can tie to one printing.
They are listed for the experts in each edition's build report; until they decide, those
séances follow no routine for that activity. Do not pick one for them.

## Five parts

- **The calendar (what a teacher delivers).** The `Course` —`hasPart`→ 25 week
  groupings (`groupName` « Semaine », titled as printed: « SEMAINE 1 ») —`hasPart`→ their `Leçon` groupings (`groupName`
  « Leçon ») —`hasPart`→ their day `Lesson`s (« Jour 1 »…« Jour 5 ») —`hasPart`→ that
  day's séance `Activity`s in printed order, then the day's *Activités pour la maison*
  `Activity`. Note the naming: the guide's *Leçon* is a `LessonGrouping`; its *Jour* is
  a `Lesson`. **A day whose page tab prints no « Leçon N » is an integration or
  evaluation day**: an `Assessment` under its week, with its séances as `Activity`s under
  it. In CP those are weeks 9, 14, 20 and 24 (integration) and 25 (evaluation), each
  holding one such day and no leçon. Each edition names them in its own
  language: « Tabitingol » and « Ɓeto tolno » (Pulaar), « Boole mooñ » and « Nattum
  tolluwaay » (Wolof), « A tokrand » and « A liiɓ o podel » (Seereer).
- **Routines (how a recurring activity is run).** See *Routines* below.
- **The standards**: the official ones, and the wordings the guide's planning boxes
  print. See *Standards* below.
- **The fiche document**, one section per séance. See *The fiche document* below.
- **The pupil's book**, one `Material` per printed page. See *The pupil's book* below.

## The séance node

Each séance is an `Activity` under its day:

- `description` — its subject as printed (« Langage L1 », « Lecture L2 : Travail sur les CGP »,
  « Poésie – Récitation L2 »…), empty when the guide prints none;
- `content` — everything the séance prints, in printed order (its « Contenus » table,
  its activities' paragraphs, tables, lists and board displays), one printed text per
  line;
- `timeRequired` — the sum of its activities' printed durations (`PT30M`);
- `metadata`:
  - `sessionKind` — `lesson`, `integration` (under an integration week's `Assessment`)
    or `homework` (the day's *Activités pour la maison*);
  - `discipline` (« Lecture L1 », « Langage L2 », « Graphisme »…), `language` (`L1`/`L2`
    when printed), `seance` and `badge` (« Séance 3 », « Révision »), `week`, `lesson`,
    `day`, `source`;
  - `activities` — one entry per printed activity, in order: `number`, `title`,
    `minutes`, `source`, `routines` (the names of the routines that activity follows,
    empty when none) and, when the guide says « en se référant au contenu de la Semaine
    X Jour Y », `contentFrom` (the pointer of the séance whose content it uses).

## The pupil's book

The pupils' own book, the *Outil de l'élève* (« outil de classe » in the guide), is in the
graph: **one `Material` per printed page**, under the edition's `Course` (`hasPart`).
A Material cannot hold another, so there is no book node: each page says where it sits.

- `name` / `description` — « Outil de l'élève, Tome 1, p. 19 »;
- `content` — what the page shows, top to bottom: each block under its drawing (« Sous
  le mouton : », « Sous le chat — d-D/e-E : », « Maison »…), each row with its symbol
  (★ ▲ ■ ● ♥ ☾) and its letters or words exactly as printed, then « Images : » and one
  sentence per picture;
- `metadata.pupilBook` — `tome`, `page`, `pageKind` (alphabet, lecon, revision, lecture,
  evaluation…), `week` and `lesson` from the page's header; `metadata.blocks` the same
  rows as data; `metadata.wordsMatchPdf` false on the rare page whose layout could not be
  checked against the PDF's own words (its `content` then gives the PDF text instead).

**A séance links to every book page its text cites** (« p.19 »), with `hasPart`: walk
one step down from the séance to reach them. A citation the guide makes of its own pages
(« voir p.87 », « en se référant au contenu de la semaine 2 jour 2 page 36 ») is not a
book page and is not linked. The guide often names the left page of a spread for
content printed on the facing page (the capitals of « p.10 » are on p.11): read both.

**In CP the French (L2) séances cite a French pupil's book** (« sac – salle – de – p.24 »),
which is not in the graph: their citations are not linked, and a « p.N » in an L2 séance never
means this book's page N.

**Where the guide and the book disagree, the séance says so** in `metadata.bookCheck`:
one entry per finding (`tome`, `page`, `kind`, `note` in French, `by`, `checkedOn`).
`kind` is `mots` (words the guide gives with a page that the page does not print —
often a list meant for the board), `symbole` (a row the guide marks with another symbol
than the book) or `dessin` (« sous le mouton » where the page has no sheep). The guide's
own words are never changed: the note sits beside them.

## Routines

The guide prints an activity in full the first time it appears — every step, what the
teacher says, what the pupils do — and afterwards writes « E suit la démarche pour la
leçon de Langage L1, Activité : Acquisition… » with only that day's content. Some
activities are printed in full again at the start of a period.

- **A routine is one full printing that some séance follows**: an `InstructionalRoutine`
  named « <discipline> – <activité> (Semaine N) », N being the week it is printed in.
  A re-printing is a routine of its own: « Langage L1 – Acquisition (Semaine 1) » and
  « … (Semaine 9) ». When the same activity is printed twice in one week and both
  printings are followed, the name adds the day: « … (Semaine 1, Jour 2) ». Each routine
  belongs to one edition, but it hangs under no course and its name does not say which:
  « Langage L1 – Acquisition (Semaine 1) » exists three times. Reach a routine from a
  séance of the right edition (along `usesRoutine`), never by its name alone.
- **A séance follows the latest printing before it, in its own discipline.** A Langage L1
  séance never follows a Langage L2 routine, even when the steps look alike.
- **Unless its sentence says where the démarche is printed.** « E suit la démarche de la
  semaine 1, jour 2 pour l'acquisition globale des mots » follows the printing on that
  day, even when the guide printed the same activity again later; when its words name a
  whole séance (« …pour la production d'écrits »), it follows every printing of that
  séance. The CP guide points back this way about eighty times per edition; the build
  report lists every such link for the experts to confirm.
- **Its steps are its children** (`InstructionalRoutine` under `hasPart`, in `position`
  order): one per table row and per printed step, every one of them; in a *Je fais /
  Nous faisons / Tu fais* table, one per cell. Each step's `description` starts with its
  printed label. `metadata.phase` is one of the five fiche phases (`1 Mise en train /
  Révision` … `5 Évaluation / Contrôle`), taken from that label by a fixed table; `null`
  when the label is unknown. `metadata.continues: true` marks a row printed under a
  merged step cell: it belongs with the step above it.
- **`metadata.exampleContent`** holds the dialogue, letters or text of the séance that
  printed the routine. It is an example only: **never** put it in another séance's fiche.
- **Links:** each séance —`usesRoutine`→ every routine its activities follow; the names
  in `metadata.activities[].routines` agree with those links. One activity can follow two
  routines (« Activités : Consolidation et Exploitation »).

## Standards

Two layers, told apart by `metadata.provenance`:

- `quoted-from-official-guide` — **the official tree**, word for word from the MOHEBS
  *Guide pédagogique* CP, held once for every edition;
- `quoted-from-guide` — **the page wordings**, what a planning box of the lesson guide
  prints: the sentence structures to use and the first-language text.

**The official tree.** The `StandardsFramework` —`hasChild`→ its strands (`strand`:
Communication orale, Production d'écrits, Lecture-écriture) —`hasChild`→ `Compétence de
base` (one per discipline: langage, récitation, lecture, production d'écrits)
—`hasChild`→ Paliers 5 to 8 (`substage`) —`hasChild`→ objectifs d'apprentissage
(`expectation`) —`hasChild`→ `Objectif spécifique`s. `metadata.discipline`,
`metadata.palierNumber` and, on a Palier, `metadata.weeks` say where a standard sits;
`metadata.order` is its rank in the guide. The official text says « langue nationale »
where a fiche names the edition's language. Never reword an official standard.

**The page wordings** are filed under the official tree: a page's Palier under the
official Palier, a page's OA under the official OA it words, its OS below it.
« Participer à la production d'un énoncé » (Paliers 6 to 8) and « Rédiger un énoncé
adapté… » (Paliers 7 and 8) hang directly under the Palier, whose official table does
not print them. An objective printed on a page by mistake
is filed only under its own Palier. On every page wording:

- `metadata.editions` lists the editions that hold it (`pulaar`, `wolof`, `sereer`);
- `metadata.sources` says where each edition's guide prints it (one entry per edition,
  with its `source` pointer, tome and pages);
- `metadata.firstLanguageText` holds each edition's own first-language wording, keyed by
  its code: `{ "fuc": { "label": …, "text": … }, "wo": { … } }`. Use the entry of the
  edition you are working in, never another's.

**What a séance is linked to** (`hasEducationalAlignment`):

- every official OS it works on, chosen by the rules of
  `backend/scripts/audit/fiche/choose-objectives.mjs` (its lesson's theme for langage,
  its activities for lecture);
- the page wordings its own planning box prints, on the leçons that print one.

This replaces the choice of 2026-12-15 to link a séance only to what its page prints. A
séance with no official link is one the experts still have to settle: the closest
objective is only a proposal, or it is a « remédiation ciblée », whose objective depends
on the difficulty found. Do not fill that gap yourself.

## The fiche document

- One document per edition, « Fiches de leçon – CP Pulaar » / « – CP Wolof » / « – CP
  Seereer » (`TeachingLearningMaterial`, for teachers), each of which `covers` its
  edition's Course.
- One section per **lesson** séance, in printed order, titled « SEMAINE N · Jour D ·
  <subject> · <badge> », which `covers` that séance. Homework and integration séances
  have no section, so no fiche, for now.
- Each document has its own copy of one layout, « Fiche pédagogique – niveau CP »
  (`Formatter`), so `find_node` returns three; a change to the layout is made to all
  three, unless the experts want the editions to differ. It has five parts
  (`FormatterSpec`): *Principe*, *D'où vient le texte*, *L'identité de la séance*, *Le
  déroulement*, *Forme à rendre*. It is the experts' model fiche, word for word, with one
  change the team decided: a fiche's steps are the steps of the routine each activity
  follows, in the routine's order, each labelled with its phase — not five fixed phases.

## Generating a fiche

A fiche is written from one section: its séance, the routines that séance follows, and
the objectives it is aligned to.

1. Read the section (`walk_document_section`) and its layout.
2. **Read the routines from the séance itself.** The server's section read looks for a
   routine on the section, the document and the séance's parents, never on the séance,
   so it finds none here. Walk out from the covered séance along `usesRoutine`
   (`walk_graph`) and take **every** routine it reaches, with its steps in order.
3. Write the steps of each activity's routine in order, under their phases, filled with
   **this séance's** content (its `content`, or the séance named by `contentFrom`), never
   with the routine's `exampleContent`. Where the séance says something for a step, its
   words win; do not thin the steps out.
4. An activity that follows no routine is written from the séance's own text only.
5. **Read the book pages the séance links to, and its `bookCheck` notes.** When the fiche
   sends pupils to a page, say what they will find there as the page prints it (the
   row's symbol, the drawing above it). Where a note says the page does not print what
   the guide gives, do not send pupils to look for it there: put it on the board.
6. Take every quoted text verbatim. Where the guide prints nothing (an objective, a
   duration), leave a visible placeholder (`[à compléter]`) rather than inventing one.
7. Write the first language at native quality, keeping every special letter: Pulaar ɓ,
   ɗ, ŋ, ñ, ƴ and the apostrophe of the glottal stop; Wolof à, é, ë, ó, ñ, ŋ; Seereer ɓ,
   ɗ, ƈ, ƭ, ƴ, ñ, ŋ and the glottal stop ꞌ.

## Authoring conventions

- **Correcting a misreading:** check the PDF first, then edit the node's text in place
  and keep it `quoted-from-guide`; the guide's own typos are kept.
- **Correct a routine step**, not the séances: every séance that follows the routine
  reads it.
- **Add a séance:** an `Activity` under its day `Lesson` (`hasPart`) at a `position`,
  `usesRoutine` to a routine of the same edition, and a section of that edition's fiche
  document that `covers` it (`add_section`).
- **Add an edition:** build its graph the same way, then merge it in
  (`backend/scripts/merge-reading-editions.mjs`); it arrives as a course of its own and
  shares the standards it words the same way.
- **Resolving an expert case** (a missing routine link, a split day, an objective) is
  the experts' decision: record what they decided, don't decide it yourself.
- **Numbering** is the node's `position` (week, leçon and day number, séance order
  within the day); membership is the edge, so repositioning never cascades.
- **Replacing an inferred node with official wording:** edit its text in place and set
  `metadata.provenance` to `quoted-from-guide` with its source. Its id stays, so nothing
  loses its links.

## Removing content

- **`delete_nodes` and `delete_edges` are bulk** (one atomic draft edit for many ids).
- **`delete_nodes` cascades along containment** (`hasPart`): deleting a `Leçon` takes
  its days and their séances; deleting a routine takes its steps. The dry-run lists
  everything that will vanish; read it before confirming.
- **To keep a subtree, detach first** (`delete_edges` the `hasPart` into it).
- Both are DRAFT edits — nothing is live until `publish_draft`.

## Coverage expectations

There are no automatic coverage warnings; `review_draft` checks these against the
draft:

- **No empty week, leçon or day** — every teaching week has `Leçon`s, every `Leçon`
  has days, every day has séances.
- **One parent per séance** — a séance `Activity` has exactly one `hasPart` parent.
- **One edition per séance** — a séance, its routines and its fiche section all belong to
  the same course.
- **One fiche section per lesson séance**, covering it, and none for homework.
- **Every « E suit la démarche… » séance reaches a routine** through `usesRoutine`,
  except the cases listed for the experts; and `metadata.activities[].routines` names
  exactly the routines it links.
- **Every quoted node keeps its `metadata.source`.**
