# Fiche quality — getting scripted lesson sheets to teachers with nothing wrong in them

> **Status: Proposed (2026-12-14, revised 2026-12-15).** A plan for agreement, nothing built yet.
> The decisions below were confirmed with the project lead; the open questions at the end are not
> settled. Revised 2026-12-15: there is no separate graph audit any more — our team reads every
> fiche of the release weeks against its guide page (section 2), after checking each routine once
> and each day's list of séances (section 1); experts correct a sample (section 3); one review
> tool holds all of it ("The review tool").

## What we want

Teachers receive a **fully scripted fiche pédagogique** for each lesson through IDinsight's WhatsApp
chatbot. The fiches are produced with this server from the graphs we built out of the Ministry's
teacher's guides (CI reading, CP reading, CI maths — see `ci-reading-from-guide.md` and
`ci-maths-from-guide.md`).

The Ministry does not allow wrong content to reach teachers. So the question this note answers is:
**how do we know a fiche is right before a teacher sees it, and what do we do when one is not?**

## Decisions already made

| decision | what it means in practice |
|---|---|
| **Pre-approve only** | Fiches are generated ahead of time. The chatbot sends only fiches whose status is `approved`. Nothing is generated live for a teacher. |
| **The chatbot only sends fiches** | It answers no questions, so it never says anything nobody approved. |
| **Fiches go out as PDFs** | The approval is tied to a file's exact bytes (`file-status.md`), so the PDF released is the PDF the teacher gets. |
| **Rolling batches, in teaching order** | Early December, produce the fiches for January–February; early February, those for March–April; and so on. |
| **No recall mechanism for now** | A fiche found wrong after it was sent is corrected by hand (see "Correcting a fiche already sent"). |
| **Experts only where nothing else will do** | Experts are hard to bring together, so machines settle everything they can, and an expert is asked only where no machine can stand in. The full list is in "Where experts are still needed". |
| **A different model checks than the one that wrote** | The fiches are written by Claude; the judge and the audit run on Gemini (section 2). |

## The whole path, at a glance

```mermaid
flowchart TD
  A[Teacher's guide parsed into the graph<br/>done] --> R[1. Routines once + a check per day<br/>our team, against the guide's pages]
  R --> C[Generate the batch's fiches]
  C --> D[2a. Automatic checks + LLM judge<br/>run on EVERY fiche]
  D --> S[2b. Our team reviews EVERY fiche of the release weeks<br/>guide page beside the fiche, aspect by aspect]
  S -->|mistake| F
  S --> E[3. Experts correct a sample<br/>each correction given a level]
  E -->|mistake found| F[Trace it to its source,<br/>fix, regenerate what shares it]
  F --> D
  E -->|sample clean| G[Ministry signs off the batch]
  G --> H[Batch approved → chatbot sends PDFs]
```

Who does what, as the three stages run top to bottom:

| stage | machines | our team | Ministry experts |
|---|---|---|---|
| 1. What a fiche cannot show | mark every word of a routine that is not on its page | check each routine once, and each day's list of séances | — |
| 2. Is each fiche faithful to the guide? | automatic checks + LLM judge on every fiche; mark every word not on the page | review every fiche of the release weeks, beside its guide page | — |
| 3. Is the fiche good teaching? | turn corrections into rules | — | correct a sample, giving each correction a level |

**Why there is no separate graph audit.** A wrong graph gives a wrong fiche, so checking every
fiche against its guide page also checks the graph under it. Two things a fiche-by-fiche review
cannot see stay as stage 1: a séance missing from the graph, which gets no fiche at all (the four
Pulaar Lecture séances swallowed by the Langage séance before them were exactly that), and a
routine, which is printed in dozens of fiches and is quicker and steadier to check once than in
each of them. A comparison with a second automatic reading of the guide (pydelity) was tried on
2026-12-14 and dropped on 2026-12-15 for this review; what it found is under "History" in section 1.

Four pieces carry the quality, doing different jobs:

- **stage 1** makes the shared parts right once: every routine, and every day's list of séances;
- the **automatic checks and judge** run on *every* fiche, but only catch what they were told to
  look for;
- **our team's review of every fiche** of the weeks being released is the check that a person has
  read each fiche against its page — which is what the Ministry will ask;
- the **expert sample** finds the *kinds* of mistakes nobody told the checks about, and the
  meaning of first-language text that only a speaker can judge.

## The rhythm: one batch is one turn of the loop

| when | what happens | for which lessons |
|---|---|---|
| early December | audit the graph for those weeks, generate, check, sample, fix | January–February |
| late December | Ministry sign-off, batch approved, chatbot ready | January–February |
| early February | same again, with the checks batch 1 taught us | March–April |

Working in batches gives three things for free:

- **Experts' time is spread out** instead of one review of the whole year.
- **Mistakes found in batch 1 improve the checks before batch 2.** The number of *new kinds* of
  mistakes found per batch should fall. That trend is the evidence we show the Ministry.
- **A fiche goes out shortly before it is taught**, so a mistake found later has reached few
  classrooms.

Stage 1 follows the same rhythm: only the routines and days of the weeks the next batch covers are checked.

### Batch 1: January–February 2027, on a short clock

Decided on 2026-12-14, which leaves about two weeks before schools reopen in early January. These
things make that possible, all decided:

- **Three subjects, three languages** (decided): CI maths (the guide-built `senegal/ci/maths`, not
  `maths-paeem`), CI reading and CP reading, each in Wolof, Seereer and Pulaar — nine editions.
  **One fiche per séance** (decided). Counted in the graphs over 25 weeks, with January–February
  taken as about 8 school weeks:

  | subject | séances per week, one language | Jan–Feb, one language | three languages |
  |---|---|---|---|
  | CI reading | ~26 (about 650 in the year) | ~210 | ~630 |
  | CP reading | ~30 (about 740 in the year) | ~240 | ~710 |
  | CI maths | ~3.5 lessons (about 87 in the year) | ~28 | ~85 |
  | **total** | | ~480 | **~1,420** |

  The maths graph has no séance level: a lesson is the smallest unit it holds, so a maths fiche
  covers one lesson. Many reading séances share a routine, so their fiches are short and alike.

  The other editions start from batch 2 (March–April), with the checks batch 1 taught us.
- **The expert sample is per language, spread across the subjects** (decided): about 20 fiches
  per language, about 7 from each subject — 60 fiches for three expert readers, not 180. The
  structure, steps and letters of every fiche are already read by our team (section 2); what the
  experts look for — the meaning of first-language text — does not depend much on the subject.
- **Released week by week inside the batch** (decided). Teachers need January's first two weeks on the
  first day back, not all of January–February. The rest follows through January, a week or two
  ahead of when it is taught, through the same loop.
- **Every fiche of the release weeks is read by our team** (decided 2026-12-15), beside its guide
  page, after the routines and days of those weeks are checked (section 1). For January weeks
  1–2 that is about 50 reading séances per edition and 7 maths lessons.

| when | what |
|---|---|
| week of 14 December | converter fixes from the Pulaar comparison; record the PDF as the approved file; Gemini judge, first version |
| week of 21 December | review tool; check the routines and days of January weeks 1–2 in the nine editions; "every step traces to the graph" check; planted-mistakes test of the judge; generate January weeks 1–2; our team reviews every one of those fiches; open them on a cheap phone |
| by early January | expert sample and sign-off of those weeks' reconstructed standards; approver releases January weeks 1–2 |
| through January | the remaining weeks of January–February, a week or two ahead of use; watch the first fiches in real classrooms |

**Risk to say plainly:** the expert steps fall over Christmas and New Year. If a reader for one of the
three languages is not available then, that language's January weeks 1–2 cannot be released,
whatever the machines say.

## 1. Routines and days — what a fiche cannot show

**Why it comes first.** A fiche is the routine's script plus the séance's own words. A routine is
shared by dozens of séances, so a mistake in it is a mistake in all of their fiches; and a séance
the graph does not hold gets no fiche at all, so no review of fiches can find it. Both are
checked once, by our team, before the fiches of those weeks are generated.

**Routines, once each.** For every routine the release weeks use (21 for Pulaar weeks 12–13), a
person reads its steps beside the guide pages that print it and checks four things: its name,
every step, the wording of each step, their order. Words the guide's own text (pdftotext) does
not print on those pages are highlighted, so the person reads hardest there. The first batch
shows why: across 21 Pulaar routines, 90 words are highlighted, among them « Rôle des élèves »
where the guide prints « Rôle des LVs » — the converter wrote its own heading.

**Days, once each.** For every school day, a person checks the graph's list of séances — one fiche
each — against the day's pages: none missing, none merged, in the printed order. Ten clicks per
edition for two weeks.

A mistake found in either is fixed in the graph (or in the converter, then rebuilt) before the
fiches are generated, so it never reaches the fiche review.

**History: the comparison with a second reading, 2026-12-14.** Before this review, the graph was
compared séance by séance with pydelity, a second automatic reading of the guide. On CI reading
Pulaar tome 1 (386 séances) the words agreed, but 4 séances had been swallowed by the one before
them (an unbadged Lecture heading) and 8 activities had lost their duration (a wrapped title);
both were converter bugs, fixed on branch `fix/reading-converter-seance-headings`. The approach was
dropped on 2026-12-15 for a person reading every fiche, because the comparison only ever pointed
at disagreements, and a mistake both readings share stays invisible. The comparison scripts
remain under `backend/scripts/audit/` (`compare-*.py`).

**A second graph, from pydelity, 2026-12-15.** The risk review then found that our reader flattens
the guide's side-by-side tables (Je fais / Nous faisons / Tu fais read across, line by line) and
loses the ★ ▲ ● ♥ ■ the PDF draws as shapes — about a third of the séances, and our checks, which
compare bags of words, cannot see either. pydelity reads both correctly. So the converter gained a
`--pydelity` mode, and tome 1 of the Pulaar guide read by pydelity is a graph of its own,
`senegal/ci/reading-pydelity` (PR 338), built by the same rules as ours. It is not for teachers: it
is there so the review can see where the two readings disagree. Neither is right everywhere — on
weeks 12–13 pydelity has the symbols and the columns, and ours has the Pulaar hooked letters
pydelity drops (« baɗal » read as « badal »).

**The reconstructed standards.** The guides do not state every objective, so we wrote some
ourselves; they are marked `provenance: "inferred-from-guide"`. The Ministry did not write them, so
experts sign them off as a set, once, before the first batch.

**The guide's own mistakes.** The conversion reports already list misprints in the guides. The
graph copies the guide faithfully, so these reach the fiches. Decided 2026-12-16, after the first
review of CI reading weeks 1–2: a **content** error the guide itself makes visible is corrected in
the fiche and marked `[à vérifier : le guide imprime « … »]`. That covers the guide contradicting
itself within a séance, a syllable count against its own split, a difference with the pupil's book,
the wrong language named, and a word to find in a text that does not hold it. A **French** mistake
in the guide's own wording stays, and the judge no longer reports it. The graph itself is not
corrected; who may correct the Ministry's text there is still the open question below.

**What the guide does not say.** Also decided 2026-12-16: where the guide is silent and the séance
does not let you work the answer out, the fiche does not invent it. An addition (◊) is allowed only
when it follows from the séance: its own letters or words applied to a step the routine names, or a
classroom gesture with no new content. A choice the guide does not make (which letters go on the
labels, a situation, an answer the guide does not give, the steps of an activity with no routine)
is left out, and the fiche prints what the guide gives followed by `[le guide ne précise pas : …]`.
That mark is not a question for the experts: it is what the guide leaves to the teacher, so the
judge no longer asks whether to add such things, and reports a fiche that invents them.

**A séance with no method borrows the last one of its kind.** Decided 2026-12-16. The guide writes a
kind of séance out in full the first time (week 1's « L'organisation d'un livre » scripts « Je fais /
Nous faisons / Tu fais »), then often prints only its step names (week 2's « L'outil de classe »),
with no routine and no « E suit la démarche… ». In weeks 1–2 that is 13 séances per edition, all in
week 2. Such an activity now follows the latest earlier séance of the same kind that is written out:
the same activity where one matches, else that whole séance. The builder supplies it as `borrowed`,
and the fiche takes its **way** of teaching, with its opening and closing, never its exercise or its
content, and marks it « [démarche reprise de la Semaine N, Jour N : …] ». A sentence that only
points to another séance (« comme pour la Semaine 1, jour 2 ») is never borrowed itself; the search
goes on past it. A séance with no earlier one of its kind (the integration-week révision) keeps
« le guide ne précise pas ». From week 9 most reading séances are titled just « Lecture L1 » and
their activities carry the kind (« Révision », « Vocabulaire »), so those borrow activity by
activity, never a whole séance. Titles are compared without regard to capitals, which the guide
uses at random. Across weeks 3–23 this gives about 131 of the 148 séances per edition that lack a
method one to follow; the 17 left (« Développement de la fluidité », scripted nowhere, is most of
them) keep « le guide ne précise pas ».

**The pupil's book reaches every fiche.** A séance's input carries the book pages it cites, the other
pages of its lesson (the book prints the week and lesson on a lesson's first page only, and a
Graphisme séance names no page yet traces what the « main qui écrit » box shows), and the book's
cover, where its title is printed. A séance about the book itself also gets its opening pages and
its last page; the opening runs up to week 1, so it includes the two « Familiarisation avec le monde
de l'écrit » pages (p. 12, the sentence; p. 13, the text), which the book lays out like lessons. So "this page was not supplied" is no longer a question for a person.

## 2. Automatic checks and the LLM judge — run on every fiche

### Checks with no AI (they block a fiche)

| check | catches | exists? |
|---|---|---|
| **Consistency** (`lint_content`) | a routine's total time against the sum of its steps, a cited id that resolves to nothing, a page breaking its own layout rules | yes |
| **Lexicon** (the `terminologue` agent, the workspace lexicon) | a term translated differently from the agreed lexicon | yes |
| **Fonts in the PDF** (the measurement reads `pdffonts`) | a font not embedded, so ɓ, ɗ, ŋ or ë show as boxes on the teacher's phone | yes |
| **Every step traces to the graph** | a step, instruction or example in the fiche that comes from neither the session nor its routine — the model making something up | **new** |

The last one is the most important new piece. A fiche is the routine's script plus the session's
own words (the generator rule in `ci-reading-from-guide.md`). So every step of a fiche should point
back to a node in the graph; a step that points nowhere is invented. The renderer already writes
source anchors into the files it produces (that is how `sourceFreshness` tells a file is out of
date), so the check builds on something that exists.

### The LLM judge (flags, never approves)

The judge reads each fiche next to the graph content it came from and flags what the rules above
cannot express: a step that contradicts the guide's meaning, an answer that does not match its
question, content unsuitable for a CI classroom. It writes flags; **it never approves a fiche**. A
person does.

**A different model checks than the one that wrote.** The fiches are composed by Claude (the
authoring model driving this server). A judge from the same family tends to share its blind spots:
what Claude finds natural to invent, a Claude judge finds natural to accept. So **the judge runs on
Gemini**, through the API key the server already holds for translation (an environment variable on
the Cloud Run service). One exception follows from the same rule: the first-language text is
translated by Gemini, so a Gemini judge is not independent there — that text is checked by the
lexicon and by the experts, not by the judge.

Two limits to state plainly:

- **The local languages.** The judge is likely weak in Pulaar, Seereer, Sooninke and Mandinka. In
  those it checks the lexicon, not the meaning; the meaning of first-language text rests on the
  experts.
- **It needs its own test before we trust it.** Take a set of correct fiches, plant known mistakes
  (a wrong letter, a missing step, a wrong answer, an invented example), and count how many the
  judge finds. Repeat whenever its instructions change.

### Our team reviews every fiche of the release weeks

Before any expert sees a fiche, a person on our team reads **every** fiche of the weeks being
released, with the guide's page for that séance beside it. A wrong graph gives a wrong fiche, so
this one reading checks the graph and the generator together.

Each fiche is checked aspect by aspect, right or wrong, and anything wrong gets a level (blocker,
major, minor) and a note, and goes straight to the mistakes log:

| aspect | what the person checks |
|---|---|
| heading and place | discipline, séance number, day |
| activities and durations | every activity, its minutes |
| text | every step, word for word — words not on the guide's page are highlighted |
| language | first language and French where the guide puts them |
| routine | the one the guide names (« suit la démarche pour … » is shown) |

The highlighting is what makes reading every fiche feasible: the person reads hard where a word
is not on the page and skims the rest. It only works where the fiche quotes the guide word for
word, so the séance's text from the graph is shown too, to trace a mistake to the graph or to the
generator.

**The second use: measuring the LLM judge.** The judge reads the same fiches. Each fiche our team
checked is a fiche where we know the right answer, so the judge's agreement with our team is a
measured figure, next to its catch rate on planted mistakes.

**The limit.** Our team checks structure, steps, timing and the letters of every line. It cannot
judge whether a Pulaar, Seereer or Wolof line *means* what it should — that stays with the experts.

## 3. Expert sample review

**What experts review.** The PDF itself — the exact file the teacher gets, never the Word file it
came from — scored with the Ministry's own grids (Annexe 7, scored; Annexe 8, yes/no), which the
server already holds as rubrics (`evaluation-rubrics.md`, `evaluate_document`).

**Experts correct the fiche, not only score it.** A score says a fiche is weak; a correction says
what the right fiche is. So an expert edits the fiche the way they would want it to reach a
teacher, and gives **each correction a level** (blocker, major, minor — below). The corrections
do three jobs:

- each one is traced to its source and fixed there ("When an expert finds a mistake");
- each one goes into the error log with its level, which is what the per-batch trend is made of;
- each one becomes a **regression case for the generator**: the corrected fiche is kept beside
  the séance it came from, and every change to the generator's instructions is re-run on those
  séances to check the old mistake does not come back.

Bringing a corrected document back into the graph already has a path: the plugin's
`reprendre-corrections` skill, over `propose_from_document`. How experts send their corrections —
a Word file with tracked changes, an annotated PDF, or the review tool — is an open question,
since Ministry experts may have no Claude account.

**A judge's flag goes to a machine first.** A flagged fiche is regenerated with the flag as an
instruction and checked again. Only a flag that survives a second regeneration goes to an expert.

**Which fiches go into the sample.** Per language and per batch, drawn at random, and getting
smaller as the checks improve:

| batch | fiches per language | why |
|---|---|---|
| first | about 20 | the checks have learned nothing yet; this is where new kinds of mistakes are found |
| later, while a new kind of mistake still turns up | about 20 | the checks are still learning |
| later, once a batch finds no new kind | about 10 | the checks have caught up; the sample only watches for a new kind |

Per language rather than per edition: where two graphs share a language, one reader covers both.

**Three levels of mistake**, agreed with the Ministry up front:

| level | examples | what it does to the batch |
|---|---|---|
| blocker | wrong content (letter, number, answer), wrong language, anything offensive | stops the batch until its source is fixed |
| major | a step missing or out of order | fixed before release |
| minor | wording, punctuation | logged, fixed in the next version |

**Written examples of each level, instead of calibrating experts.** We write two or three real
examples of a blocker, a major and a minor, and the lead expert approves them once. Every reviewer
works from the same examples, so their verdicts mean the same thing without a calibration round.

**What a sample can and cannot prove.** A clean sample bounds the error rate; it never shows zero.
If *n* fiches are checked and none is wrong, the rate is, with 95% confidence, below about 3 / *n*:

| fiches checked, none wrong | error rate below about |
|---|---|
| 40 | 7.5% |
| 100 | 3% |
| 300 | 1% |

So the promise to the Ministry cannot be "we checked everything". It is: **every mistake we find is
traced to its source and fixed everywhere it appears, and the checks that run on every fiche learn
from it.**

With small samples, most of the evidence comes from the machines, not the experts. The judge's
**measured catch rate** — how many planted mistakes it finds (section 2) — needs no expert at all,
and it is the figure that says how much the checks that see every fiche can be trusted.

## When an expert finds a mistake

We do not re-review every lesson. A mistake almost always has a source, and the source says which
other fiches share it.

```mermaid
flowchart TD
  M[Expert finds a mistake] --> S{Where did it come from?}
  S -->|the graph: guide misread| G[Re-check sessions built from<br/>pages read the same way]
  S -->|a routine script| R[Re-check every session<br/>that uses the routine]
  S -->|translation: wrong term| T[Re-check every fiche<br/>using the term]
  S -->|the model made it up| X[No pattern: add a rule to the<br/>checks + judge, run on every fiche]
  G --> F[Fix the source, regenerate,<br/>re-run the checks]
  R --> F
  T --> F
  X --> F
  F --> N[Draw a fresh sample]
```

**Worked example.** Experts check 20 Wolof fiches and find two mistakes.

- *A fiche teaches the wrong letter.* Traced to the graph: the converter misread a page. Fix the
  converter, list every session built from pages laid out the same way (say 12), regenerate those
  fiches, and let the automatic checks re-check them. Twelve fiches, not the whole edition, and no
  expert needed for the re-check.
- *A fiche adds a step that is not in the guide.* The model made it up; there is no pattern. The
  "every step traces to the graph" check and the judge get a rule for it, run on every fiche of the
  batch, and only the ones they flag go to an expert.

Each mistake goes into an **error log** (batch, edition, fiche, level, source, fix). The log is
what produces the per-batch trend. It lives in
[`backend/scripts/audit/fiche/DEFECTS.md`](../../backend/scripts/audit/fiche/DEFECTS.md): one entry
per confirmed defect, with its cause, its fix and how to find the other fiches it touches
(`judge/recheck.mjs` reruns the free checks over fiches already written).

## Release, and correcting a fiche already sent

**Approval.** When a batch's sample is clean of blockers and majors, the Ministry signs off and an
approver records the batch's files as `approved` (`record_file_verdict` takes several files under
one confirmation). The chatbot reads only `approved` files (`list_documents` filters by status).

Say plainly to the Ministry what "approved" then means: **the batch passed its checks and its
sample**, not that a person read every fiche.

**Correcting a sent fiche.** No mechanism is built. When a fiche already sent turns out wrong — most
likely when a later batch fixes a shared routine script that an earlier batch used — the fiche is
regenerated, approved again, and the chatbot sends a message such as « utilisez la version corrigée
de la leçon 12 » to the teachers concerned. A fix to a shared source is the moment to check which
earlier batches it touches.

## The review tool

One private Claude artifact, **Fiche review**, holds every person-step of stages 1 and 2 and the
mistakes log. Page: `backend/scripts/audit/review-tool/index.html`; a batch is built by
`build-review-batch.py` (the weeks to release, from the graph and the guide PDFs) and added to the
artifact; checks and mistakes are saved in the artifact's database.

| screen | shows | the reviewer records |
|---|---|---|
| **1 · Routines** | each routine's steps beside the pages that print it, words not on the page highlighted | right / wrong for name, steps, wording, order |
| **2 · Days** | the day's pages beside the graph's list of séances | right / wrong, and what is missing or merged |
| **3 · Fiches** | the guide page beside the fiche, and the séance's text from the graph, highlighted | right / partly / wrong / can't tell for heading, durations, text, language, routine |
| **Corrections** | every aspect marked wrong, plus experts' corrections added by hand | source, fix, open / fixed |
| **Summary** | progress per screen, mistakes by aspect, level and source, open blockers | — (exported as CSV for the Ministry) |

**Where the two graphs disagree.** A batch built with `--compare-graph` compares every séance and
routine with the same one in the pydelity graph — words and symbols, not punctuation. An item where
one graph holds a word or symbol the other does not is marked ≠; the same words in another order,
⇅ (it matters where a table was read across). Each such item shows what only one graph holds and a
word-by-word **Differences** view. On weeks 12–13 of Pulaar: 15 séances differ, 13 are reordered,
37 agree.

**The fiches.** A fiche follows the Wolof pilot's model, the « fiche pédagogique universelle —
niveau CI »: a header band, an identity table (CB / Palier, OA, OS, contenu, matériel), then the
séance's steps as the guide cuts them, one row per step, named and ordered as the guide prints them,
with the minutes the guide gives (the model's five fixed phases — mise en train, JE FAIS, NOUS
FAISONS, TU FAIS, évaluation — were dropped on 2026-12-16: the guide, not the model, says what the
steps are, and the grid had the writer invent rows to fill it and the judge argue where a step
belonged), and orange marks for what experts must complete or confirm (◊ an addition,
« [à compléter …] », « (proposition à valider) », and « [le guide ne précise pas …] » where the guide
leaves a choice to the teacher). The writer's rules are
`backend/scripts/audit/fiche/FICHE_FORMAT.md` and the layout `fiche-render.json`; a séance's fiche is
written from its graph alone and laid out by the server's renderer (`render-fiches.mjs`). Where the
two graphs agree, one fiche serves both; where they disagree, each graph gets its own, and the
reading switch shows either beside the guide's page. Once the format is settled it becomes a
catalog formatter with a fiche document in each graph, so the chatbot's fiches are produced and
recorded through the server.

Batch files hold the Ministry's guide pages, so they are never committed. Until a séance's fiche
is generated, screen 3 shows what it will be built from; the check records which fiche (by md5)
it was made on.

Open: whether Ministry experts can use it. If they cannot sign in, their corrections are added
to the log from the files they send back.

## Before the first batch goes out

- **Open a few PDFs on a cheap phone.** An A4 page is hard to read on a 5-inch screen. If it is too
  small, a phone-sized page is a layout setting of the fiche's formatter, not new code.
- **Have a few teachers teach from the fiches.** Correct is not the same as usable: does a fiche fit
  the lesson time, and can a teacher follow it while teaching?
- **Sign off the reconstructed standards** (section 1).
- **Write the examples of each mistake level** (section 3) and **test the judge** (section 2).

## Where experts are still needed

Everything else in this plan is done by a machine, or by our own team: checking each routine and
each day, and reading every fiche of the release weeks beside its guide page — all of which
compare text and structure with a page, and need no expert. These are the
tasks no machine and no one on our team can stand in for, and why:

| task | how often | why a person |
|---|---|---|
| Sign off the reconstructed standards | once per subject | the Ministry did not write them; only an expert can accept them in its name |
| Approve the examples of each mistake level | once | the levels are a judgement the Ministry must recognise |
| Correct the fiche sample, about 10–20 per language, each correction with a level | per batch | the meaning of first-language text — no model reads Pulaar, Seereer, Sooninke or Mandinka well enough |
| Settle the judge's flags that survive two regenerations | per batch, usually few | a machine has already tried twice |
| Release the batch (`record_file_verdict`, approver) | per batch, one person | someone has to be accountable to the Ministry for what reaches teachers |

The per-batch load is a fiche sample per language plus a handful of flags. It falls as the checks
learn, because the sample shrinks once a batch finds no new kind of mistake.

## What exists and what has to be built

| piece | status |
|---|---|
| Graphs built from the guides, with conversion reports | exists |
| The review tool: routines, days, fiches, mistakes log, summary | **built 2026-12-15**: page `backend/scripts/audit/review-tool/index.html`, batches from `build-review-batch.py`; first batch CI reading Pulaar weeks 12–13 (21 routines, 10 days, 66 séances) |
| A fiche's own pages in a batch, and its words highlighted against the guide | **new** — the tool shows the graph's text until fiches are generated |
| Expert corrections kept as regression cases for the generator | **new** |
| Consistency, lexicon and font checks | exist |
| "Every step traces to the graph" check | **new** |
| LLM judge on Gemini, and its test with planted mistakes | **new** (the Gemini key exists) |
| Ministry grids as rubrics, `evaluate_document` | exist (attached to CE1 reading today; to attach to each fiche document) |
| Per-file approval tied to exact bytes, several files per call | exists |
| The PDF as the recorded, approved file | **new** — `render_document` produces a `.docx`; the PDF made while measuring it is thrown away |
| Chatbot reads only approved files | the status filter exists here; the chatbot side is outside this repo |
| Error log per batch | **new** (a shared sheet is enough) |

## Open questions

1. **Who may correct the Ministry's own text**, when the guide itself is wrong, and how is the
   correction recorded?
2. **How experts send their corrections** — a Word file with tracked changes, an annotated PDF, or
   the review tool. It turns on whether Ministry experts can sign in to a Claude artifact.
3. **Does reading every fiche fit our team's time?** About 500 fiches for January weeks 1–2 across
   the nine editions. The first edition's review measures minutes per fiche; the answer sets how
   many people the rest need.
4. **Are guide weeks 12–13 January weeks 1–2?** The first batch assumes so; confirm against the
   school calendar.
