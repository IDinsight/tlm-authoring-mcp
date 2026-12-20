# Fiche judge

A model reads each fiche pédagogique against the teacher's guide and **flags** what is wrong, on
four aspects: the routine, faithfulness to the guide, the French, the bilingual design. It never
approves: the chatbot serves only fiches an expert approved.

## Two uses

```mermaid
flowchart TD
  W[Writer · Claude] --> J[Judge · Claude]
  J -->|flag on the fiche, max 3 rounds| W
  J -->|nothing left for the writer| E[Expert approves]
  J -->|still flagged after 3 rounds| H[Held for a person]
  E --> I[Impartial judge · Gemini or OpenAI]
  I --> C[Where the two judges disagree → expert]
```

1. **While fiches are written** — `write-and-judge.mjs`. Claude writes the fiche from its séance
   (`write-fiche.mjs`, which reads only `../FICHE_FORMAT.md` and the séance), Claude judges it, and
   the fiche is rewritten with the judge's flags until nothing is left that the judge lays on the
   fiche itself, at most three rounds. The fiche keeps the guide's words, French mistakes included,
   and the judge does not report those. A content error the guide itself makes visible (it
   contradicts itself, miscounts a word it splits, differs from the pupil's book) is corrected and
   marked `[à vérifier : le guide imprime « … »]` when the correction changes what the pupils say,
   read, write or answer; a plain typo with an obvious reading is corrected without a mark. A
   red « à vérifier » is a question for the teacher, so it is only written when there is one
   (see `FICHE_FORMAT.md`, and D22 in `../DEFECTS.md`). Writer and judge both read the séance's pupil's-book pages
   (`pupilBook`) and the hand-checked notes on them (`bookChecks`). The judge's `non_verifie` holds
   only what a person must decide: never the wording of the national language, which speakers
   read. The judge never sees the writer's notes.
   A person then reads the judge's report and decides, fiche by fiche, on the review screen. Their
   decisions go back into the loop with `--review <notes.json>` (`{ "<fiche>": ["note", …] }`): each
   fiche named there starts again from its last draft, rewritten with those notes, and the notes
   rank above the judge's flags in every later round.
2. **Afterwards, as an impartial judge** — `judge-fiches.mjs --provider gemini|openai` on the
   loop's output, then `compare-judges.mjs` lists the lines one judge flags and the other passes.
   With `--experts` it also scores each judge against experts' verdicts, once there are some.

## Files

| file | what it does |
|---|---|
| `judge-core.mjs` | what each aspect reads, the answer schema, judging one fiche, batch helpers |
| `prompts/` | the judge's instructions: `commun.md` + one per aspect |
| `providers/` | Anthropic, Gemini, OpenAI behind one `complete({system, parts, schema})` |
| `write-fiche.mjs` | the writer: one call, a first draft or a rewrite with flags |
| `write-and-judge.mjs` | the loop; its output is a work directory the impartial judge can read |
| `fiche-checks.mjs` | free checks after each draft, no model: a word of another lesson's example, a sigle or a procedure no source gives, capitals on a page that prints none. What they find goes back to the writer once before the judge reads the draft |
| `judge-fiches.mjs` | judge a batch through an API, or through an agent (`--requests` / `--collect`) |
| `compare-judges.mjs` | two judges (and experts) side by side |
| `report.mjs`, `fiche-source.mjs` | the page a person reads; the fiche as labelled lines |

## Credentials

- Anthropic: `ant auth login`, or `ANTHROPIC_API_KEY`. `ANTHROPIC_MODEL` (default
  `claude-opus-5-5`), `ANTHROPIC_EFFORT` (default `high`). A request declined for safety is re-run
  server-side on a model the API picks (`fallbacks: "default"`).
- Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL` (the server's own config; run `npm run build` first).
- OpenAI: `OPENAI_API_KEY` and `OPENAI_MODEL` — no default model on purpose.

## Run

From `backend/`:

```bash
node scripts/audit/fiche/judge/write-and-judge.mjs --work <dir> --pages <batch>/pages --limit 5
```

```bash
node scripts/audit/fiche/judge/judge-fiches.mjs --work <dir>/loop --pages <batch>/pages --provider gemini --out <dir>/impartial
```

```bash
node scripts/audit/fiche/judge/compare-judges.mjs --a <dir>/loop/judge --b <dir>/impartial
```

```bash
node scripts/audit/fiche/judge/write-and-judge.mjs --work <dir> --pages <batch>/pages --review <notes.json>
```

`<dir>` holds `fiches.json` and `inputs/` (one séance per fiche). The loop's `loop.json` gives
each fiche's state (`ready`, `held`, `incomplete`), its rounds, and what it cost.
