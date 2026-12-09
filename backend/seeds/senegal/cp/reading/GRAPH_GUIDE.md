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
programme, organised by **week**, built from the Ministry's teacher's guide (*Guide de
l'enseignant(e) CP*, two tomes). It follows the CI year: pupils first revisit the
letters of their first language learnt at the CI, then learn to read French. The guide
has one edition per first language, and this graph holds every edition: **one `Course`
per edition**, side by side, over one shared standards spine. The texts, the dialogues
and the L1 words differ between editions, so never carry one edition's content into
another by translating it. There was no curriculum file: the courses, the sessions and
the routines are the guide's own; part of the standards are reconstructed (see *Where
each node comes from*).

## The editions

| Edition | Its course | `metadata.firstLanguage` |
|---|---|---|
| Pulaar | **Lecture CP (Pulaar) – Guide de l'enseignant(e)** | `fuc` |
| Wolof | **Lecture CP (Wolof) – Guide de l'enseignant(e)** | `wo` |
| Seereer | **Lecture CP (Seereer) – Guide de l'enseignant(e)** | `srr` |
| Sooninke | **Lecture CP (Sooninke) – Guide de l'enseignant(e)** | `snk` |
| Mandinka | **Lecture CP (Mandinka) – Guide de l'enseignant(e)** | `mnk` |

- **Find the edition first.** Every week, lesson, day, session and routine belongs to
  exactly one course, so start from the edition's course (`namespace_stats` lists the
  courses as roots) and walk down from it. Two editions both have a « Semaine 3 »:
  `find_node` returns each match's `path`, which names its course.
- **The language of the text is French** in every edition (`inLanguage: "fr"`). The
  language an edition teaches is its course's `metadata.firstLanguage`; a session's own
  `metadata.language` (`L1`/`L2`) says whether it works in that language or in French.
- **Standards are shared where the editions agree.** A standard worded the same, under
  the same parents, in several editions is one node; `metadata.editions` lists the
  editions that hold it and `metadata.sources` where each guide states it. The
  reconstructed reading standards name no edition (they say « langue nationale (L1) »
  and list only French letters), so editions can share them. Editing a shared standard
  changes it for every edition listed.
- **Each edition's own words.** The graph titles the integration and evaluation weeks in
  French in every edition (« Semaine 9 – Intégration », « Semaine 25 – Évaluation »);
  their pages also print the first language's word: Pulaar *Tabitingol* / *Ɓeto tolno*,
  Wolof *Boole mooñ* / *Nattum tolluwaay*, Seereer *A tokrand* / *A liiƥ o podel*,
  Sooninke *Yeregende* / *Sigiran xencende*, Mandinka *Kafuñoomoo* / *Tenbesumaŋo*. A few
  Langage L1 sessions are titled in the first language (Pulaar *Kaalgol*, Wolof *Waxin*,
  Seereer *A layooƭ*, Sooninke *Sefemoxo*, Mandinka *Diyaamuñaa*).

## Three layers

- **Content layer (what a teacher delivers).** Each edition's `Course` root —`hasPart`→
  25 `Semaine` groupings —`hasPart`→ their `Leçon` groupings —`hasPart`→ their day
  `Lesson`s (`Jour 1`…`Jour 5`) —`hasPart`→ that day's session `Activity`s. A lesson spans
  two days (Jours 1–2, then 3–4), and Jour 5 is a lesson of its own: three lessons a
  week, 60 in the year. Note the naming: the guide's *Leçon* is a `LessonGrouping`; its
  *Jour* is a `Lesson`.
- **Routines (how a recurring activity is run).** The guide tells each recurring
  activity in full, then writes only "E suit la démarche… avec le contenu suivant" with
  the new content. **The CP guide tells its methods in full again at the start of each
  period — weeks 1, 10, 15 and 21 — and the method changes between periods** (the
  letter lessons of week 10 are not those of week 1). So each telling is its own
  `InstructionalRoutine`, named after its week when a method has more than one
  (« Apprentissage de lettres (semaine 10) »); its steps are child
  `InstructionalRoutine`s (`hasPart`, in `position` order). A session `usesRoutine` the
  telling its sentence names (« la démarche de la semaine 15, jour 2 »), or, when it names
  none, the telling of its own period. Sessions that write an activity out again are
  linked by their title to their period's telling; such a link carries
  `metadata.matchedBy: "activity title"` and `writtenInFull` (true when the session is at
  least half as long as the telling).
- **Standards spine (what the sessions teach).** A `StandardsFramework` (CBEB, étape 1,
  niveau 2) —`hasChild`→ three domain SFIs (`statementType` `strand`: Communication
  orale; Communication écrite – Production d'écrits; Communication écrite –
  Lecture-écriture) —`hasChild`→ `Palier`s 5 to 8 (`substage`, continuing the CI's 1 to 4)
  —`hasChild`→ objectifs d'apprentissage (`expectation`) —`hasChild`→ `Objectif
  spécifique`s.

## How the layers connect

- Each session `Activity` `hasEducationalAlignment` → what it teaches: the `Objectif
  spécifique` it quotes or that we reconstructed for it. A Langage, Récitation or
  Production d'écrits session that quotes nothing aligns to the last *objectif
  d'apprentissage* (`expectation`) the guide quoted for its kind in that period. A weekly
  review, remediation or homework session aligns to its period's `Palier`.
- Each teaching `Semaine` `hasEducationalAlignment` → the Paliers in force that week.
- Weeks 9, 14, 20 and 24 (integration) and 25 (evaluation) of each course hold one
  `Assessment` each instead of lessons.

## Where each node comes from

Every standard and routine carries `metadata.provenance`, and so does every alignment
we reconstructed or carried forward. Sessions, days, lessons, weeks, the Assessments and
the alignments a session quotes carry none: they are always copied from the guide, and a
session or Assessment says where with `metadata.tome` and `metadata.pages`.

- `quoted-from-guide` — copied from the guide, with `metadata.tome` and
  `metadata.pages`. The Langage, Récitation and Production d'écrits standards, and every
  routine.
- `inferred-from-guide` — reconstructed. The guide quotes no standard for its reading
  and writing sessions, so one reading Palier per period (weeks 1–8, 10–13, 15–19,
  21–23) and its objectives were worded from what those sessions make pupils do. **These
  are proposals for the experts, not official text** — never present them as the CBEB's
  wording.
- An alignment marked `carried-forward` repeats the last objective the guide quoted for
  that kind of session in the same period.

## The session node

A session `Activity` carries:

- `description` — its title as the guide prints it (`Langage L1`, `Lecture L2 : Travail
  sur les CGP`, `Production d'écrits L2`, `Poésie – Récitation L1`…);
- `content` — the session's own text, as printed: its numbered activities, the
  content specific to this session (letters, words, the dialogue, the text);
- `timeRequired` — its duration;
- `metadata` — `discipline`, `language` (`L1`/`L2`), `seance`, and `activities` (each
  numbered activity with its title and minutes).

A session that says "E suit la démarche…" holds only its own content; its full script
is the routine it `usesRoutine`. A session that writes the activity out keeps its own
script too; the routine still gives its steps.

## Authoring conventions

- **Stay inside one edition.** Add a node under a parent of the same course, and align
  it to a standard its edition holds (`metadata.editions`).
- **Add a session:** an `Activity` under its day `Lesson` (`hasPart`), with a
  `position`, aligned to the objective it teaches (`hasEducationalAlignment`), and
  `usesRoutine` to the routine of its period when it follows one.
- **Add a day:** a `Lesson` under its `Leçon` (`hasPart`), at a `position`.
- **Correct a routine step:** edit the step node, not the sessions; every session that
  uses the routine reads it. A method told in several periods has one routine per
  period: correct the one the sessions you mean use.
- **Numbering** is the node's `position` (week, lesson and day number, session order
  within the day); membership is the edge, so repositioning never cascades.
- **Replacing an inferred standard with official wording:** edit that node's text in
  place and set its `metadata.provenance` to `quoted-from-guide` (or name the source).
  Its id stays, so no session loses its alignment.

## Removing content

- **`delete_nodes` and `delete_edges` are bulk** (one atomic draft edit for many ids).
- **`delete_nodes` cascades along containment** (`hasPart`): deleting a `Leçon` takes
  its days and their sessions; deleting a routine takes its steps. The dry-run lists
  everything that will vanish; read it before confirming.
- **To keep a subtree, detach first** (`delete_edges` the `hasPart` into it).
- Both are DRAFT edits — nothing is live until `publish_draft`.

## Coverage expectations

There are no automatic coverage warnings; `review_draft` checks these against the
draft:

- **No empty week, lesson or day** — every teaching `Semaine` has `Leçon`s, every
  `Leçon` has days, every day has sessions, and every day ends with its *Activités pour
  la maison*.
- **One parent per session** — a session `Activity` has exactly one `hasPart` parent.
- **Every session aligned** — to an `Objectif spécifique`, to the last quoted *objectif
  d'apprentissage* of its kind (Langage, Récitation, Production d'écrits), or to its
  period's `Palier` for review, remediation and homework.
- **Every "E suit la démarche…" session reaches a routine** through `usesRoutine`.

## Generating documents from the graph

No document exists yet for this subject. A teacher guide covers one edition's course.
When one is made, generate from the graph:
walk week → lessons → days → sessions in `position` order, and produce exactly the
sessions the graph returns. For a session that follows a routine, the full script is
the routine's steps in order: where the session says something for a step, its words
win; where it says nothing, the routine's script fills in — do not thin the steps
out. Take standard wording verbatim from the tools; where an official
statement is missing, insert a visible placeholder
(`[à compléter : libellé officiel]`) rather than inventing one. Write the edition's
first language at native quality, keeping its letters exactly:

- **Pulaar:** every special letter (ɓ, ɗ, ŋ, ñ, ƴ) and the apostrophe of the glottal stop.
- **Wolof:** every accented and special letter (à, é, ë, ó, ñ, ŋ), the doubled letters of
  long vowels and geminate consonants (aa, ée, ll, mm…), and the hyphen of compound words
  (gaynde-géej).
- **Seereer:** every special letter (ɓ, ƥ, ɗ, ƈ, ƴ, ƭ, ñ, ŋ), the prenasalised consonants
  as written (mb, nd, nj, ng, nq), the doubled letters of long vowels (aa, ee, ii, oo,
  uu), and the mark of the glottal stop (ʹ, as in yuʹ).
- **Sooninke:** every special letter (x, q, ñ, ŋ), the doubled letters of long vowels and
  geminate consonants (aa, ee, oo, uu; tt, gg, bb, kk, ll…), and the prenasalised consonants
  as the guide writes them (nb, nd, nj, ng).
- **Mandinka:** every special letter (c, x, ñ, ŋ), the doubled letters of long vowels and
  geminate consonants (aa, ee, ii, oo, uu; kk, pp, ll, jj), and the prenasalised consonants
  as the guide writes them (nb, nd, ng, nj).
