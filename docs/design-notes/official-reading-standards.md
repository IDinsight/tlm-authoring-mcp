# Official standards in the CI and CP reading graphs

**Status:** live since 2026-12-22 in `senegal/ci/reading` and `senegal/cp/reading`.

## Why

The reading graphs were built from the lesson guides, so their standards were what each
lesson page prints: the same Palier once per language and wording, no *compétence de base*,
and nothing at all for lecture. The MOHEBS *Guides pédagogiques* give the official list.

## What we decided

- **One official tree for every language**: framework → strand → *compétence de base* →
  Palier → OA → OS. The text comes from `scripts/audit/fiche/official-wording.json`; where
  it names the edition's language, the graph says « langue nationale ».
- **The page wordings stay**, filed under the official objective they word. They carry the
  sentence structures and the first-language text, which the official list does not.
- **A séance is linked to its official OS only when that is settled.** A closest-match
  proposal, or a « remédiation ciblée », gets no link until the experts decide.

Example: the Wolof page « Décrire un objet, un lieu. » now sits under Palier 7 → « Décrire un
objet ou un lieu ». The guide also printed it once in Palier 8, by mistake; that place is
dropped.

## Running it

`backend/scripts/audit/fiche/official-standards.mjs` prints what it would do, and stages it
with `--apply`. It refuses a graph that already has an open draft. It changes no existing
node: only the `hasChild` edges above the page Paliers and page OAs move. Ids come from a
standard's place in the guide, so a rebuild gives the same ones.
