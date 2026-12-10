# CI maths, built from the teacher's guide

> **Status: Live (2026-12-10).** One graph, `senegal/ci/maths`, one
> course per edition (Pulaar, Wolof, Seereer) over shared standards. The name was freed by
> moving the PAEEM planning graph to `senegal/ci/maths-paeem` (PR 334). Go-live steps are
> in the last section.

## What we want

A CI maths subject in the `senegal` workspace built from the Ministry's bilingual
teacher's guide (*Guide bilingue <langue>/Français en Mathématiques au CI*, MOHEBS), the
way CI reading was built from its guide (`ci-reading-from-guide.md`). The choices below
were confirmed with the project lead before the converter was written:

1. **One lesson per week and domain.** The guide plans the year in one table — 25 weeks ×
   4 domains, one objective per cell — so that table is the course.
2. **Both maths graphs keep their own word lists.** The lexicon narrowing that applies a
   `maths` term to `maths-paeem` applies it to this graph too; nothing to change.
3. **The pupil-tool guide is left out.** Only the teacher's guide is read.
4. **All three editions in one PR**, merged into one graph like CI reading.

## What the guide gives us

Each edition is one PDF of about 300 pages, with the same numbered sections:

| Section | What it holds | Becomes |
|---|---|---|
| IV. Tableau de planification | 25 weeks × 4 domains; weeks 9, 17, 25 integration, 25 also evaluation; "N semaines" rows holding the Palier statements | `Semaine` groupings, one `Lesson` per domain |
| V–VIII, x.1 Planification | per Palier: objectif d'apprentissage → objectifs spécifiques, with contents and length | the standards spine |
| x.2 Situations d'intégration | one situation per Palier, mostly in the first language | `Assessment` in week 9, 17 or 25 |
| x.3 Situation d'évaluation | one per domain, with its criteria grid | `Assessment` in week 25 |
| x.4 Approches didactiques | prose | not read |
| x.5 Démarches | the methods, in numbered phases | `InstructionalRoutine`s, one step per phase |
| x.6 Modèles de fiches | about 20 model lesson sheets: header, then Étapes × teacher × pupils | `Activity` under the lesson it models |
| IX. Situations interdisciplinaires | one per Palier (empty in the Wolof edition) | `Assessment` in week 9, 17 or 25 |

**Every statement is printed twice**: the first language in colour, then the French in
black. The colour is how the two are told apart, so the page reader
(`scripts/read-maths-guide.py`, pdfplumber) keeps each word's colour, and the converter
knows each edition's colours (Pulaar red, Wolof green, Seereer orange; white on coloured
table headers). The graph's text is the French; the first-language wording goes in
`metadata.firstLanguageText`, keyed by language code, so a merged standard holds all three.

## What made the reading hard

Each fix is general, not a page number:

- **First-language words printed in black.** Some cells print part of the first-language
  wording in black ("Feɗondirde dente", "Méngale ay diir Comparer des durées"). A word the
  rest of the guide prints in colour far more often than in black is a first-language
  word; a black line that opens with such words is cut there. The report lists every one.
- **Slanted letters.** The Pulaar edition fakes italics by slanting letters, which
  widens each letter's box by ~4 pt, so words ran together ("nombresde0à5"). The reader
  subtracts the slant (the text matrix's shear × the letter's height).
- **Tables without inner rules.** Below the header, a planning table draws no rule between
  the objectif spécifique, the contents and the length, so one cell holds all three. Each
  word goes to the column whose header starts left of it, which is why the reader records
  where every word starts (`xs`).
- **Headers over several rows, repeated on each page, sometimes bilingual in black.**
  Header rows are pooled until a data row; a header repeated mid-table is skipped.
- **Rows split by a page break.** A row atop a page that opens in French or in lower case
  finishes the row above.
- **An objectif d'apprentissage printed once per page**, sometimes first-language first
  and French on the next page: repeats are merged once the Palier is read, by their
  French. An objectif spécifique taught through several contents (one row each) is one
  standard with a list of contents and the lessons added up.
- **Where a Palier's table ends.** After its last objective, what follows is that
  Palier's integration situation.

## How lessons find their standards

The weekly table and the planning tables word the same objective slightly differently,
and a week often joins two ("Découvrir les nombres 8 et 9. Composer, décomposer les
nombres 8 et 9"). A lesson aligns to every objectif spécifique of its domain and Palier
most of whose words (and numbers) it holds; failing that, to the closest if close enough;
failing that, to its Palier. In all three editions 87 of 87 or 88 lessons match an
objective; the one exception is a misprint (Wolof week 11 prints the measure objective in
the problems column), which aligns to its Palier and is in the report.

Each lesson uses its domain's method, chosen from its wording (numbers: sets, numbers or
operations; geometry: spatial notions or geometric objects; measure and problems: one
method each). Where the guide lists a method's phases twice — a summary, then each in
detail (problems) — the detailed list is the routine and the summary its introduction.

## One graph for every edition

Merged with `scripts/merge-reading-editions.mjs --namespace senegal/ci/maths`, the CI
reading merge, which gained three things for maths:

- a standard may name its own matching key (`metadata.mergeKey`): a Palier is matched by
  its number, an objective by its words and numbers only, so "… de 21 à 25. Composer" and
  "… de 21 à 25 Composer" are one standard;
- first-language wordings are pooled across editions (`firstLanguageText`,
  `firstLanguageContents`);
- the maths attribution line is recognised.

Of 137 standards, 91 are shared by all three editions. The rest differ because one guide
joins in one row two objectives another splits (Wolof "Comparer des durées Se repérer dans
la journée et dans la semaine" against two objectives elsewhere), or splits one objective
over two rows ("Découvrir le nombre 20" / "Composer et décomposer le nombre 20"). Each
edition's lessons align to its own.

## Going live

The PAEEM graph was copied to `maths-paeem` and `senegal/ci/maths` retired (audit
16a944f6). In order, after this PR merges and deploys (the registry now maps
`senegal/ci/maths` to `CI_MATHS_GUIDE_PROFILE`):

1. Clear the old copy: `npm run rename:namespace -- senegal ci maths maths-paeem --clear-source --apply`.
2. Undo the retirement of `senegal/ci/maths`: `npm run retire:kg -- senegal ci maths --undo --by <you> --apply`.
3. Import with `--profile`: without it the import keeps the guide already on the live cell, which was the PAEEM
   one. The file holds the registry's profile and the seed guide, built after `npm run build` with:
   `node --input-type=module -e 'const a = await import("./dist/adapters/index.js"); (await import("node:fs")).writeFileSync("imports/senegal/ci/maths/profile.json", JSON.stringify({ core: a.getRegisteredProfile("senegal","ci","maths"), guide: a.getRegisteredGuide("senegal","ci","maths") }))'`
   (`*.json` is ignored, so it is not in the repo). Then:
   `npm run import:kg-store -- senegal ci maths imports/senegal/ci/maths/knowledge_graph.json --replace-published --profile imports/senegal/ci/maths/profile.json`.
4. Restart the server (a redeploy), which the undo in step 2 needs, then verify: `set_context senegal ci maths`,
   `namespace_stats` (742 nodes), `get_graph_guide`.

Done on 2026-12-10. The clear-up in step 1 first refused 10 files that had been re-rendered under `maths-paeem`
after the copy; PR 336 lets it accept a newer copy under the new name.
