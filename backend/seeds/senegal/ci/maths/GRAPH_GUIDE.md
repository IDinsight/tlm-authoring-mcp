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

# CI Maths — graph guide

How the CI-maths knowledge graph is shaped, and how to author it. Guidance for you (the
LLM), not machine config: the server already parses the graph; read this to know the
conventions before you walk or edit it.

## The subject in one line

A **bilingual** (first language / French) first-year mathematics programme, organised by
**week**, built from the Ministry's teacher's guide (*Guide bilingue en Mathématiques au
CI*, MOHEBS). The guide has one edition per first language, and this graph holds every
edition: **one `Course` per edition**, side by side, over one shared standards spine.
The French curriculum is the same in every edition; what differs is the first-language
wording, the integration situations and the model lesson sheets. There was no curriculum
file: everything here is read off the guide.

This is **not** the PAEEM planning graph, which lives at `senegal/ci/maths-paeem`.

## The editions

| Edition | Its course | `metadata.firstLanguage` |
|---|---|---|
| Pulaar | **Mathématiques CI (Pulaar) – Guide de l'enseignant(e)** | `fuc` |
| Wolof | **Mathématiques CI (Wolof) – Guide de l'enseignant(e)** | `wo` |
| Seereer | **Mathématiques CI (Seereer) – Guide de l'enseignant(e)** | `srr` |

- **Find the edition first.** Every week, lesson, model sheet, situation and routine
  belongs to exactly one course, so start from the edition's course and walk down from
  it. Three editions each have a « Semaine 3 »: `find_node` returns each match's `path`,
  which names its course.
- **The language of the text is French** in every edition (`inLanguage: "fr"`). The
  guide prints every statement twice, first-language then French; the graph's text is the
  French, and the first-language wording is kept beside it in
  `metadata.firstLanguageText`, keyed by language code (`{ "wo": "…" }`). A shared
  standard holds every edition's wording there (`{ "fuc": "…", "wo": "…", "srr": "…" }`).
- **Standards are shared where the editions agree.** An objective worded the same (words
  and numbers, punctuation and accents aside), under the same parents, in several
  editions is one node; `metadata.editions` lists the editions that hold it. Where one
  guide joins two objectives in one row that another splits, each keeps its own. Editing
  a shared standard changes it for every edition listed.

## Three layers

- **Content layer (what a teacher delivers).** Each edition's `Course` —`hasPart`→ 25
  `Semaine` groupings —`hasPart`→ one `Lesson` per domain that week, in the guide's order
  (`position` 1 Activités numériques, 2 géométriques, 3 de mesure, 4 de résolution de
  problèmes; `metadata.domain` names it). A lesson's text is that week's objective as the
  weekly table prints it. Where the guide gives a **model lesson sheet** for that
  objective, it hangs under the lesson as an `Activity` (`metadata.kind: "model lesson
  sheet"`): its `content` is the sheet's stages in order, each with the teacher's and the
  pupils' part.
- **Integration and evaluation.** Weeks 9, 17 and 25 close the three Paliers. Each holds
  the Paliers' integration situations as `Assessment`s (one per domain, `metadata.kind:
  "integration"`) and the interdisciplinary situation of that Palier where the guide
  writes one (`"interdisciplinary"`); week 25 also holds each domain's evaluation
  situation (`"evaluation"`). An Assessment's `content` is the situation as printed, in
  both languages.
- **Routines (how a lesson is run).** Each domain's « Démarches » is one
  `InstructionalRoutine` per method — *Étude des ensembles / des nombres / des
  opérations*; *Démarche pour l'étude des notions / des objets géométriques*; *… des
  grandeurs*; *Démarche d'enseignement* (problems) — whose steps are child
  `InstructionalRoutine`s (`hasPart`, in `position` order), one per phase.
- **Standards spine (what the lessons teach).** A `StandardsFramework` (CBEB, étape 1,
  niveau 1) —`hasChild`→ four domain SFIs (`statementType` `strand`) —`hasChild`→ three
  `Palier`s each (`substage`, *« Intégrer … »*) —`hasChild`→ objectifs d'apprentissage
  (`expectation`) —`hasChild`→ `Objectif spécifique`s. An objectif spécifique carries its
  `metadata.contents` (the « Contenus » column, one entry per row the guide gives it) and
  `metadata.lessons` (the lessons its « Durée » adds up to).

## How the layers connect

- Each `Lesson` `hasEducationalAlignment` → the `Objectif spécifique`(s) its wording
  holds. A week that joins two objectives (« Découvrir les nombres 8 et 9. Composer,
  décomposer … ») aligns to both. A lesson whose wording matches none aligns to its
  `Palier`.
- Each `Lesson` `usesRoutine` → its domain's method for that kind of objective (numbers:
  sets, numbers or operations; geometry: spatial notions or geometric objects).
- `metadata.week` and `metadata.palier` on a lesson repeat its week and Palier for reading.

## Where each node comes from

Every standard and routine carries `metadata.provenance: "quoted-from-guide"` and the
guide's `metadata.pages`. Lessons, model sheets and Assessments carry `metadata.pages`
too. Nothing is reconstructed. The conversion report of each edition
(`imports/senegal/ci/maths-<edition>/CONVERSION_REPORT.md`) lists what the converter could
not place: a week whose objective matches no standard, a sheet that matches no lesson,
first-language words printed in black.

## Authoring conventions

- **Stay inside one edition.** Add a node under a parent of the same course, and align
  it to a standard its edition holds (`metadata.editions`).
- **Add a lesson:** a `Lesson` under its `Semaine` (`hasPart`), at its domain's
  `position`, aligned to the objective it teaches and `usesRoutine` to its method.
- **Correct a routine step:** edit the step node, not the lessons; every lesson that
  uses the routine reads it.
- **First-language wording** goes in `metadata.firstLanguageText` under the edition's
  code, never in `description`.
- **Numbering** is the node's `position`; membership is the edge, so repositioning never
  cascades.

## Removing content

- **`delete_nodes` and `delete_edges` are bulk** (one atomic draft edit for many ids).
- **`delete_nodes` cascades along containment** (`hasPart`): deleting a `Semaine` takes
  its lessons and their sheets; deleting a routine takes its steps. The dry-run lists
  everything that will vanish; read it before confirming.
- **To keep a subtree, detach first** (`delete_edges` the `hasPart` into it).
- Both are DRAFT edits — nothing is live until `publish_draft`.

## Coverage expectations

There are no automatic coverage warnings; `review_draft` checks these against the draft:

- **Four lessons per teaching week** — one per domain (the guide itself leaves one out
  in some editions; the conversion report names it).
- **One parent per lesson** — a `Lesson` has exactly one `hasPart` parent.
- **Every lesson aligned** — to an `Objectif spécifique`, or to its `Palier`.
- **Every lesson reaches a routine** through `usesRoutine`.
- **Weeks 9, 17 and 25 hold their integration situations**, and week 25 the evaluations.

## Generating documents from the graph

No document exists yet for this subject. A teacher guide covers one edition's course.
When one is made, generate from the graph: walk week → lessons in `position` order. For
a lesson, the method is its routine's steps in order; where a model sheet hangs under
the lesson, its stages and words win, and the routine fills in what it leaves out. Take
standard wording verbatim from the tools; where an official statement is missing, insert
a visible placeholder (`[à compléter : libellé officiel]`) rather than inventing one.
Take first-language wording from `metadata.firstLanguageText`; never translate one
edition's text into another. Write the edition's first language at native quality,
keeping its letters exactly:

- **Pulaar:** every special letter (ɓ, ɗ, ŋ, ñ, ƴ) and the apostrophe of the glottal stop.
- **Wolof:** every accented and special letter (à, é, ë, ó, ñ, ŋ), the doubled letters of
  long vowels and geminate consonants (aa, ée, ll, mm…), and the hyphen of compound words.
- **Seereer:** every special letter (ɓ, ƥ, ɗ, ƈ, ƴ, ƭ, ñ, ŋ), the prenasalised consonants
  as written (mb, nd, nj, ng, nq), the doubled letters of long vowels, and the mark of the
  glottal stop (ʹ).
