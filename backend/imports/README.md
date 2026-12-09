# imports/ — converted KGs staged for live import

Canonical Learning-Commons graphs (`{ nodes, relationships }`) ready to load into
the Firestore KG store with `npm run import:kg-store`. Each was produced from a
raw EIDU/CASE JSONL export by `scripts/convert-eidu-jsonl.mjs`.

These are **import inputs, not test fixtures** — they live here (not under
`test/fixtures/`) precisely so `fixtureContexts()` does NOT scan them into the test
matrix. Their subject profiles are still validated at module load, and
`import-kg.mjs --dry-run` exercises their parse.

Layout mirrors the namespace: `imports/<workspace>/<grade>/<subject>/knowledge_graph.json`.

| Workspace | Grade | Subject | Nodes / Edges |
|-----------|-------|---------|---------------|
| cbse   | class-9-10 | science | 1558 / 1797 |
| ghana  | basic-1-3  | english | 662 / 697 |
| ghana  | basic-4-6  | maths   | 548 / 585 |
| madhi  | class-1-5  | maths   | 686 / 713 |
| rwanda | primary-1-3 | maths  | 1391 / 1489 |

Nigeria's corrected maths graph lives under `test/fixtures/nigeria/…` instead — it
is a pre-existing test context whose data was replaced.

## CI reading, built from the teacher's guide (`senegal/ci/reading-<edition>/`)

There is no curriculum file for CI reading, so each graph is built from the Ministry's
teacher's guide (two PDFs per edition, not in the repo) by `scripts/convert-reading-guide.mjs`.
The guide has one edition per first language, and each edition is its own graph, since the
letters, texts and dialogues differ. Seven editions exist: Pulaar
(`reading-pulaar/`, 1,089 nodes / 2,549 edges), Wolof (`reading-wolof/`, 1,090 nodes /
2,532 edges), Seereer (`reading-sereer/`, 1,091 nodes / 2,556 edges), and, added on
2026-12-09, Sooninke (`reading-soninke/`), Mandinka (`reading-mandinka/`), Balant
(`reading-balant/`) and Saafi-Saafi (`reading-saafi/`), about 1,090 nodes each.
Only the merged graph below is imported; the edition graphs are what it is built from. Once imported, the live graph is edited
through the curator loop, so this file is what it started from, not a mirror of it.

The reading standards the guide never quotes are reconstructed from
`seeds/senegal/ci/reading-<edition>/inferred-standards.mjs`. Every
reconstructed standard is marked `provenance: "inferred-from-guide"`. Each activity the
guide tells in full once is kept once, as a routine split into its steps, which later
sessions point to. `CONVERSION_REPORT.md` beside it lists what the converter corrected or
guessed, for the experts. Rebuilding needs `pdftotext` and python3 with `pdfplumber`
(`scripts/read-guide-tables.py` reads the step tables):

```bash
node scripts/convert-reading-guide.mjs --edition pulaar <tome1.pdf> <tome2.pdf> \
  imports/senegal/ci/reading-pulaar/knowledge_graph.json imports/senegal/ci/reading-pulaar/CONVERSION_REPORT.md \
  --inferred seeds/senegal/ci/reading-pulaar/inferred-standards.mjs
```

The other editions are the same command with `wolof`, `sereer`, `soninke`, `mandinka`,
`balant` or `saafi` in place of `pulaar`.

**The merged graph (`reading/`, 7,439 nodes / 17,563 edges)** holds every edition in one
namespace, `senegal/ci/reading`: one course per edition, each marked with the language it
teaches (`metadata.firstLanguage`), and one set of standards. A standard worded the same,
under the same parents, in several editions is one node (40 of the 359 are shared); every
other node keeps its edition graph's id. It is built from the edition graphs, not from the
PDFs:

```bash
node scripts/merge-reading-editions.mjs imports/senegal/ci/reading/knowledge_graph.json \
  pulaar=imports/senegal/ci/reading-pulaar/knowledge_graph.json \
  wolof=imports/senegal/ci/reading-wolof/knowledge_graph.json \
  sereer=imports/senegal/ci/reading-sereer/knowledge_graph.json \
  soninke=imports/senegal/ci/reading-soninke/knowledge_graph.json \
  mandinka=imports/senegal/ci/reading-mandinka/knowledge_graph.json \
  balant=imports/senegal/ci/reading-balant/knowledge_graph.json \
  saafi=imports/senegal/ci/reading-saafi/knowledge_graph.json
```

Keep the first three in that order: a shared standard takes its wording from the first
edition that holds it, so the order decides what the live nodes say.

See `docs/design-notes/ci-reading-from-guide.md`.

## CP reading, built from the teacher's guide (`senegal/cp/reading-<edition>/`)

Built like CI reading, by the same converter with `--grade cp` (its CP rules are in
`scripts/reading-guide/cp.mjs`). Five editions, one folder each: Pulaar (`reading-pulaar/`,
1,407 nodes / 2,981 edges), Wolof (1,413 / 2,994), Seereer (1,409 / 2,986), Sooninke
(1,419 / 3,002) and Mandinka (1,412 / 2,992). Their reading standards are reconstructed in
`seeds/senegal/cp/reading-pulaar/inferred-standards.mjs`, which the other four editions'
files re-export word for word (so the merge shares them). One edition:

```bash
node scripts/convert-reading-guide.mjs --grade cp --edition pulaar <tome1.pdf> <tome2.pdf> \
  imports/senegal/cp/reading-pulaar/knowledge_graph.json imports/senegal/cp/reading-pulaar/CONVERSION_REPORT.md \
  --inferred seeds/senegal/cp/reading-pulaar/inferred-standards.mjs
```

**The merged graph (`reading/`, 6,738 nodes / 14,637 edges, five courses)** is the one imported, `senegal/cp/reading`:

```bash
node scripts/merge-reading-editions.mjs --namespace senegal/cp/reading imports/senegal/cp/reading/knowledge_graph.json \
  pulaar=imports/senegal/cp/reading-pulaar/knowledge_graph.json wolof=imports/senegal/cp/reading-wolof/knowledge_graph.json \
  sereer=imports/senegal/cp/reading-sereer/knowledge_graph.json soninke=imports/senegal/cp/reading-soninke/knowledge_graph.json \
  mandinka=imports/senegal/cp/reading-mandinka/knowledge_graph.json
```

The namespace is live, so a rebuilt graph replaces it in place
(`npm run import:kg-store -- senegal cp reading imports/senegal/cp/reading/knowledge_graph.json --replace-published`),
after reading the import's dry run: it lists what the live graph loses.

See "CP reading" in `docs/design-notes/ci-reading-from-guide.md`.

## CI maths, built from the teacher's guide (`senegal/ci/maths-<edition>/`)

Built from the Ministry's bilingual CI maths guide (one PDF per edition, not in the repo) by
`scripts/convert-maths-guide.mjs`, which reads each page with `scripts/read-maths-guide.py`
(pdfplumber, keeping each word's colour: the guide prints the first language in colour and the
French in black). Three editions, one folder each, kept as the merge's inputs: Pulaar
(`maths-pulaar/`, 315 nodes / 532 edges), Wolof (`maths-wolof/`, 311 / 526) and Seereer
(`maths-sereer/`, 317 / 532), each with its `CONVERSION_REPORT.md`. One edition:

```bash
node scripts/convert-maths-guide.mjs --edition wolof <guide.pdf> \
  imports/senegal/ci/maths-wolof/knowledge_graph.json imports/senegal/ci/maths-wolof/CONVERSION_REPORT.md
```

**The merged graph (`maths/`, 742 nodes / 1,391 edges, three courses)** is the one imported,
`senegal/ci/maths` (the name the PAEEM graph held before it moved to `maths-paeem`):

```bash
node scripts/merge-reading-editions.mjs --namespace senegal/ci/maths imports/senegal/ci/maths/knowledge_graph.json \
  pulaar=imports/senegal/ci/maths-pulaar/knowledge_graph.json wolof=imports/senegal/ci/maths-wolof/knowledge_graph.json \
  sereer=imports/senegal/ci/maths-sereer/knowledge_graph.json
```

See `docs/design-notes/ci-maths-from-guide.md`.

## Subject-graph backup (`senegal/ci/maths-paeem/`)

`imports/senegal/ci/maths-paeem/knowledge_graph.json` is a **dated backup point, not a live mirror**:
the ci/maths-paeem content layer (sections, assembly guides, activities, pictures) is authored live
through the curator loop and exists nowhere else in the repo — the fixture copy under
`test/fixtures/` is ignored by git. Taken 2026-09-15 (2682 nodes / 4213 edges, published state after
the group K guide rewrites). It goes stale with every publish; refresh it on purpose, and restore
it with a normal import (it is a curriculum graph, so no `--raw`, and pass `--profile` because the
live profile cell differs from the repo literal):

```bash
npm run export:kg-store -- senegal ci maths-paeem imports/senegal/ci/maths-paeem/knowledge_graph.json
```

## Catalog backups (`<ws>/_catalog/routines/`)

`_catalog` namespaces are **backups**, not new imports. They hold the reusable-spec
libraries — instructional routines, formatters and evaluation rubrics — whose entries
are authored **live** through `add_to_catalog`, so unlike a subject graph they exist
nowhere else in this repo. On 2026-08-22 a `seed:catalog` run deleted 19 senegal
entries; they were only recoverable because copies happened to survive in the subject
graph. A routine that is catalogued but attached to nothing would have been lost.

| Namespace | Entries | Nodes / Edges |
|-----------|---------|---------------|
| `senegal/_catalog/routines` | 28 | 168 / 166 |
| `_shared/_catalog/routines` | 5  | 47 / 46 |
| `senegal/_glossary/terms` | 1468 terms | 1468 / 0 |

Refresh a snapshot after authoring catalog entries:

```bash
npm run export:kg-store -- senegal _catalog routines imports/senegal/_catalog/routines/knowledge_graph.json
```

Restore one with **`--raw`**. A catalog is not a curriculum: it has no subject adapter
to parse it and no profile cell, so a normal import cannot read it. `--raw` writes the
envelope's nodes and edges verbatim (`fromRawEnvelope`, the exact inverse of the
`toBackupEnvelope` that export-kg uses for these namespaces). A node whose store record
holds more than its LC fields carries it in a `stored` block — a lexicon entry's French,
Wolof and example live there (`stored.properties.metadata`).

```bash
npm run import:kg-store -- senegal _catalog routines imports/senegal/_catalog/routines/knowledge_graph.json --raw --replace-published
```

The same applies to the `_glossary` partition, for the same reason — the workspace's
FR/Wolof lexicon is authored live too (`add_terms`), so `imports/senegal/_glossary/terms/`
holds its snapshot, refreshed and restored the same way (`senegal _glossary terms`).

Catalog snapshots last refreshed from live on 2026-09-15. The lexicon snapshot was
refreshed on 2026-12-07: the one committed in #299 was exported before `toBackupEnvelope`
existed and held 1,468 entries with `properties: {}` — no French, no Wolof. After a refresh,
check that the entries carry renderings (expect every entry):

```bash
node -e 'const g=require("./imports/senegal/_glossary/terms/knowledge_graph.json"); const n=g.nodes.filter(x=>Object.keys(x.stored?.properties?.metadata?.renderings??{}).length>0).length; console.log(n+" of "+g.nodes.length+" entries have renderings")'
```
