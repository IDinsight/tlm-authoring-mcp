# Build a CI reading knowledge graph from pydelity's reading of a teacher's guide

You are building the knowledge graph that fully scripted lesson plans (*fiches de leçon*) will be
generated from. A teacher reads a fiche and nothing else, so the graph must hold, for every séance of
the guide, exactly what the guide prints for it, and for every activity it refers back to, the full
script the guide printed for that activity most recently before it.

You do not write the graph by hand. You write **one script** that reads pydelity's files and writes
the graph, so it can be re-run on a new pydelity run, and every rule below is code someone can read.
Then you run the audit and fix the script until the audit passes.

## Inputs

| Input | What it is |
|---|---|
| `domain.json` | pydelity's projection of the guide into a schema. `value.lesson_days[]` → `sessions[]` (one per séance) → `activities[]` → `tables`, `steps`, `paragraphs`, `lists`, `board_displays`, `reading_texts`. **Quote the text from `value`**, the tree itself. `strings[]` gives each text's JSON `pointer` into `value` and its `citations[].pages`, but its `plain` field is empty for about a third of the guide's strings, so never read the text from there. |
| `document.json` | pydelity's page-level reading. Use it for page numbering (`assembly.inputs.profile.page_numbering`: printed page = page index + `offset`) and figure crops. The graph's text comes from `domain.json`. |
| the fiche template | The model fiche the experts provided (by default `backend/scripts/audit/fiche/FICHE_FORMAT.md`). |
| the target | `<workspace>/<grade>/<subject>`, the edition's first language (Pulaar, Wolof…), and the tome(s) read. |

Read these first, in this repo:

- `docs/reference/learning-commons/` (the canonical labels, edges and properties);
- `docs/design-notes/instructional-routines.md` and `docs/design-notes/graph-linked-documents.md`;
- `backend/imports/senegal/ci/reading-pydelity/knowledge_graph.json`, an earlier graph of the same
  guide. Copy its node conventions. Do not copy its routines: they were built by rules that borrowed
  a routine from another discipline, which is the mistake this prompt exists to prevent.

## Output

`knowledge_graph.json`, a `{ "nodes": [...], "relationships": [...] }` envelope that
`npm run import:kg-store` accepts, and `BUILD_REPORT.md`, which says what was built and lists every
place the script could not decide (see "What the script must not decide").

Ids are UUIDv5 from a fixed salt plus the node's source pointer, so a re-run gives the same ids. Every
node carries the attribution fields of the earlier graph (`author`, `attributionStatement`,
`license`, `provider`, `academicSubject`, `inLanguage`).

## The contract the audit checks

Every node carries `metadata.provenance`, one of:

- `quoted-from-guide`: the node's text is the guide's, word for word. The node also carries
  `metadata.source = { "pointer": "/lesson_days/12/sessions/3", "pages": [172] }`: the pydelity
  pointer it was built from and pydelity's page indices (not printed pages). Every line of its
  `content` and of its `description` must be made of texts found in `value` under that pointer,
  whitespace aside. A line may join several such texts with plain separators (" : ", " – ", "- "),
  and a table cell may be preceded by its column header ("Rôle de l'E : Prononce…"). The one
  exception is a routine's name (below).
- `inferred-from-guide`: the guide implies it but never prints it (a palier grouping, a strand). Say
  how in `metadata.inferredFrom`.
- `document`: the fiche document, its sections and its formatter.

Nothing else is allowed. In particular, no node holds text that the model wrote, summarised,
translated or corrected. A guide typo stays a typo.

## What to build

### The curriculum, as the earlier graph does

- One `Course` (`description` "Lecture CI (<langue>) – Guide de l’enseignant(e)",
  `metadata.firstLanguage`).
- The standards: `StandardsFramework`, then `StandardsFrameworkItem`s for the strands and paliers
  (`inferred-from-guide` when the guide never prints them as such) and for each objective a séance's
  planning box prints (`statementType` "Objectif spécifique", `quoted-from-guide`, `source` = that
  planning entry). An objective printed by several séances is one node.
- `LessonGrouping` "Semaine N" (`groupName` "Semaine") → `LessonGrouping` "Leçon N" (`groupName`
  "Leçon") → `Lesson` per day, joined by `hasPart`. A day is quoted: `source` `/lesson_days/N`,
  `description` the day as printed (`value.lesson_days[N].day`, "Jour 1"), `metadata.week/lesson/day`.
  An integration or evaluation day (a tab that prints no « Leçon N »: « Semaine 14 Tabitingol Intégration »,
  « SEMAINE 9 : Boole mooñ », « Semaine 25 ƁETO TOLNO Évaluation de niveau ») is an `Assessment` under its week; its séances are `Activity`
  nodes under it with `sessionKind` "integration", and get no fiche for now.
- One `Activity` per séance, under its day by `hasPart`, in printed order (`position`), with `source`
  `/lesson_days/N/sessions/M`. This is the node a fiche is written from:
  - `description`: the subject as printed ("Langage L1"), empty when pydelity read none;
  - `content`: everything the séance prints, in printed order (its contents table, its activities'
    paragraphs, tables, lists and board displays), one pydelity string per line;
  - `timeRequired`: the sum of its activities' printed durations, as ISO 8601 (`PT30M`);
  - `metadata`: `discipline` (the subject up to its L1/L2: "Lecture L1 : Révision" → "Lecture L1";
    with no L1/L2, the part before " : "), `language` (L1/L2 when printed), `seance` (the badge's number),
    `sessionKind` ("lesson", or "integration" on an integration day), `week`, `day`, `lesson`,
    `source`, and `activities`: exactly one entry per printed activity, in printed order,
    `{ number, title, minutes, source, routines }`, where `routines` is the list of names of the
    routines that activity follows (empty when none; two for "Activités : Consolidation et
    Exploitation").
  - `hasEducationalAlignment` to every objective its planning box prints.
- *Activités pour la maison*: one `Activity` per day that prints it, under the day, `sessionKind`
  "homework", `source` exactly `/lesson_days/N/home_activities`. It gets no fiche.

### Routines: the full script, from the latest time the guide printed it

The guide prints an activity in full the first time it appears: every step, the teacher's words, the
pupils' answers. Afterwards it writes "E suit la démarche pour la leçon de Langage L1, Activité :
Acquisition, en se référant au contenu ci-dessus" and prints only that day's content. A fiche puts the
two back together: the full steps, filled with the day's content.

Some activities are printed in full again later, typically at the start of a period (Langage L1
Acquisition is printed on p.6–8 and again on p.116–118, week 9). **A séance follows the latest full
printing before it** (decided 2026-12-15): weeks 2–8 follow p.6–8, weeks 9 onwards follow p.116–118.

- **A routine is one printing in full of an activity that some séance follows.** An activity is
  printed in full when it has steps or a steps table (*Étapes / Rôle de l'E / Activités des LVs*,
  *Je fais / Nous faisons / Tu fais*) **and does not itself refer back**: a refer-back may lay the
  day's content out as "Étape 1 : Découvrir le vocabulaire…", which is not a printing. An activity
  printed in full that no other séance refers back to stays in its séance's content and is not a
  routine.
- **Its identity.** `metadata.discipline` is the discipline of the séance that prints it;
  `metadata.activity` is the activity title as printed, without "Activité N :". Its `description`
  is exactly "<discipline> – <activity> (Semaine N)", N being the week it is printed in, so a
  re-printing gets its own name: "Langage L1 – Acquisition (Semaine 1)", "Langage L1 – Acquisition
  (Semaine 9)". When the same activity is printed twice in one week and both printings are followed,
  each name adds the day, then the page: "(Semaine 1, Jour 2)". `metadata.source` points at that
  printing; no two routines share one.
- **Its steps are its children** (`InstructionalRoutine` under `hasPart`, in `position` order): one per
  table row and one per printed step, every row and step of the printing, each `quoted-from-guide`
  with its own `source` (`…/tables/T/rows/R`, `…/steps/S`). A step's `description` starts with its
  printed label (the row's first cell, or the step's title), then its other cells, each on its own
  line. In a table whose columns are *Je fais / Nous faisons / Tu fais*, each cell is a step of its
  own (`source` `…/rows/R/cells/C`), and its column gives its phase.
- **Each step carries `metadata.phase`**, the template phase it belongs to, by its printed label:
  `1 Mise en train / Révision`, `2 Présentation / Découverte (Je fais)`,
  `3 Pratique guidée (Nous faisons)`, `4 Pratique autonome (Tu fais)`,
  `5 Évaluation / Contrôle`. The mapping from printed labels to phases is a table in the script, in
  one place, and is listed in the build report for the experts to check. A label the table does not
  know gets `phase: null` and goes in the report; never guess one.
- **The example content is kept apart from the steps.** The dialogue, letters, words or text of the
  séance that prints the routine go in the routine's `metadata.exampleContent`, as
  `{ "text": …, "source": { "pointer": "/lesson_days/N/sessions/M/contents" } }`, quoted from that
  pointer. A fiche fills the steps with *its* séance's content and never with this example.
- **Links.** The séance that prints the routine, and every later séance that refers back to it before
  the next full printing, get a `usesRoutine` edge to it, and the activity entry lists it in
  `routines`. The edges and the names must agree.
- **Same discipline only.** A refer-back that names a discipline ("la leçon de Langage L1") links only
  to a routine of that discipline; one that names none links only to a routine of the séance's own
  discipline. A Langage L1 séance never follows a Langage L2 telling, even when the steps look the
  same.
- **One démarche, one routine.** A refer-back names its démarche(s) in its sentence, after
  "Activité :" or "Activités :" (never read the names from the activity's heading). Link each named
  démarche to the latest printing before the séance, in that discipline, with that name. "Acquisition
  et Consolidation" links two routines when the guide has printed both in full for this discipline;
  when it has printed only one, link that one and list the other for the experts. Do not invent it.
- **Refer-backs in free prose** ("E suit la démarche pour la dictée à l'adulte") name the démarche in
  words, not after "Activité :". Resolve each one to a printing of the same discipline by a rule your
  script states, and list the ones it cannot resolve. The audit checks their discipline and that they
  follow the latest printing, not which activity they name: the team checks those on the sample.
- **A démarche the guide prints only later.** « E suit la démarche pour la récitation L2 » in week 2,
  when the guide first prints that démarche in week 9: when the discipline has printed nothing in full
  before the séance, and prints exactly one démarche after it, the séance follows the first printing
  after it (decided 2026-12-16). Each such link is listed in `BUILD_REPORT.md` for the experts to
  confirm.
- **A refer-back that says where its démarche is printed** ("E suit la démarche de la semaine 1,
  jour 2 pour l'acquisition globale des mots", "…du jour 5 de la semaine 1…") follows the printing on
  that day, in its discipline, whose name its remaining words give, even when the guide printed the
  same démarche again later: the guide's own pointer decides. When the words name a séance rather
  than an activity ("…pour la production d'écrits"), it follows every printing of that séance. When
  nothing on that day answers to the words, the other rules read it as before; when several do, it
  goes to the experts. Every such link is listed in `BUILD_REPORT.md` for the experts to confirm.
- **Content from another séance.** "…en se référant au contenu de la Semaine 13 Jour 2 à la page 189":
  set `metadata.contentFrom` on the activity entry to that séance's `source.pointer`.

### What the script must not decide

When a rule above has no answer, the script leaves the link out and lists the case under
"Needs an expert" in `BUILD_REPORT.md`, with the séance, its page and the sentence. Examples:

- a refer-back to a démarche the guide never prints in full for that discipline (in the Pulaar
  tome 1, the 16 Langage L1 séances that name "Acquisition et Consolidation": the guide prints the
  Langage L1 Consolidation in full nowhere);
- a séance with no subject whose sentence names no discipline either, or one whose subject joins two
  languages ("Production d'écrits L1/L2");
- a "contenu de la Semaine X Jour Y" that does not resolve to one séance;
- a step label with no phase;
- two printings on the same day that could each be the one a séance follows.

These go to the experts. Filling them from a neighbour is how the earlier graph went wrong.

### The fiche document

- One `TeachingLearningMaterial` "Fiches de leçon – CI <langue>" (`metadata.role`
  "teaching-learning-material", `audience` "teacher"), with a `covers` edge to the `Course`.
- One `DocumentSection` per lesson séance (not for homework), under the document by `hasPart`, in
  printed order, titled "<week> · <day> · <subject> · <badge>" as printed (the badge may be
  "Révision" or missing), with one `covers` edge to its séance `Activity`. The fiche is generated from
  that séance, the routines it uses, and the objectives it is aligned to.
- **A known gap in the server:** today a fiche section reads one routine, found on the section, the
  document or the covered node's ancestors, and never the routines linked on the covered séance
  itself (`resolveSectionRoutine`, `backend/src/curriculum/documents.ts`). Keep the links on the
  séance, which is where they belong; the server is to be changed to read them, all of them.
- One `Formatter` "Fiche pédagogique – niveau CI" under the document (`hasPart`), with one
  `FormatterSpec` per section of the template (identity, sources of the text, the steps, the output
  form). Their `content` is the template's text, verbatim, with one change the team decided on
  2026-12-15: **the steps of a fiche are the steps of the routine each activity follows, in the
  routine's order, each labelled with its template phase**, not five fixed phases.

## Done means

1. `python3 backend/scripts/pydelity-graph/audit-graph.py knowledge_graph.json domain.json AUDIT.md`
   reports no blocking failure.
2. Every warning it reports is either fixed or listed in `BUILD_REPORT.md` with the reason.
3. `BUILD_REPORT.md` gives the counts (séances, routines, links, cases for an expert) and the
   label-to-phase table.
4. Your routines agree with the audit's "What the guide holds" section, which lists, from
   `domain.json` alone, the printings that explicit refer-backs follow and every explicit refer-back
   to a démarche not printed in full before it for that discipline. Each of those refer-backs is in
   your "Needs an expert" list.

Then the graph is imported as a new namespace (see the `rollout` skill) and a sample of fiches goes to
the team in the review tool.
