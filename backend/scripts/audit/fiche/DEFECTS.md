# Fiche defects — what went wrong, why, and how we fixed it

This is the **error log** the fiche-quality plan asks for (`docs/design-notes/fiche-quality.md`,
« When an expert finds a mistake »). Every confirmed defect gets one entry, so a fault fixed once is
fixed the same way the next time it turns up, in this edition, the next grade or the next subject.

A defect is **confirmed** only once a person (or an agent working from the printed page) has
checked it against the guide. A judge's flag is not enough: on 2026-12-17, of 24 Gemini blocks
checked against the page, 9 were real, 8 were real but minor and 7 were wrong.

## How to use it

When a fiche is wrong:

1. **Check it against the printed page**, not against the extracted text, which can be wrong too.
2. **Find the cause, not the fiche.** Most defects come from what the writer was given, not from
   the writer. Ask, in this order:
   - *The graph* (the séance's text is missing or misread): fix the graph or the converter.
   - *The builder* (`prepare-fiche-inputs.py`: a refer-back, a borrowed method, a book page that
     the writer never received): fix the builder.
   - *A writing rule* (the writer did what the format allows): add or sharpen a rule in
     `FICHE_FORMAT.md`.
   - *A pattern a script can see*: add a free check in `judge/fiche-checks.mjs`. Free checks cost
     nothing, run on every draft, and hold a fiche the writer cannot clear.
   - *No pattern* (the model made it up once): leave it to the judge.
3. **Find every other fiche it touches**, with the entry's detector (below). For a builder fix,
   rebuild the inputs and compare; for a new check, run
   `node scripts/audit/fiche/judge/recheck.mjs --work <batch dir> … [--inputs <rebuilt dir>]`.
4. **Redo only those**: `write-and-judge.mjs --work <dir> --pages <pages> --fiches <list> --force`.
5. **Add the entry here.**

## Entries

Each entry: what a teacher would see, the cause, the fix, how to find the others, and what was
redone.

### D1 · A refer-back sends the teacher to the wrong week — fixed 2026-12-17

- **Seen:** Seereer week 21 day 2, Langage L2: the fiche used week 7's dialogue (« Bien, je
  retourne à la maison ») instead of week 21's (« Prête-moi un stylo »).
- **Cause:** builder. « …en se référant au contenu de la Semaine 21 Jour 2 à la page 111 » was
  looked up by page number alone, and tome 1's page 111 (week 7) answered first. Each tome numbers
  its pages from 1. About 12 of the 16 such links in weeks 4–23 pointed to the wrong week.
- **Fix:** `referenced_seances` looks the page up in the séance's own tome (224d44a).
- **Others:** rebuild the inputs and compare each fiche's `referenced`.
- **Redone:** weeks 13–21 (part of 159 fiches); the other weeks are on the redo list.

### D2 · A misprinted page leaves the fiche empty — fixed 2026-12-17

- **Seen:** Seereer week 12 day 1, Langage L1 séance 2: every step was « [à compléter] ».
- **Cause:** builder, from a guide misprint. « Semaine 12, jour 1, page 175 » names the séance's
  own page; the content is on p. 174. No séance of the same kind was found on p. 175, so nothing
  was passed to the writer.
- **Fix:** when the page holds no séance of the same kind, use the week and day the guide names,
  and say in the entry's `note` which one was overruled; the fiche cites the real page with
  `[à vérifier : …]` (224d44a).
- **Others:** as D1.

### D3 · Refer-back phrasings the builder did not read — fixed 2026-12-17

- **Seen:** fiches with « [à compléter en pulaar : situation employant la structure de la première
  séance] ».
- **Cause:** builder. Only « contenu de la séance ci-dessus » and « contenu de la Semaine N … page
  N » were read. Missed: « …de la première séance » (28 séances), « …de la séance précédente »
  (25), « contenu en langage de la Semaine… » (8), and « Semaine » left out.
- **Fix:** `CONTENT_ABOVE`, `CONTENT_FIRST` and a wider `CONTENT_ELSEWHERE` (224d44a). A Langage L2
  séance may take the Langage L1 séance on the page it names (Seereer week 18 day 2).
- **Others:** list the « en se référant au … » phrasings of every séance with no `referenced` and
  no `borrowed`; a new phrasing shows up there.

### D4 · A fiche that is only placeholders counted as ready — fixed 2026-12-17

- **Seen:** 93 ready fiches had most of their steps as « [à compléter : étapes …] ».
- **Cause:** the loop. The judge does not flag a mark the format allows, so a shell passed.
- **Fix:** free check `AUTO-etape-vide` (a step whose teacher lines are all placeholders), and a
  free check still failing after the last rewrite now holds the fiche (224d44a). These go to a
  person: the guide may really give nothing.
- **Others:** `recheck.mjs --check AUTO-etape-vide`.

### D5 · A national-language letter changed — fixed 2026-12-17

- **Seen:** « ɓor » for « ƥor » (Seereer week 4), « ñeɗɗe » for « ñedde » (Pulaar week 7).
- **Cause:** writer.
- **Fix:** free check `AUTO-graphie`: a word that differs from one the séance prints only by a
  hooked letter (ɓ ɗ ƴ ƥ ƈ ŋ ñ) goes back to the writer (224d44a). Apostrophe shapes count as the
  same letter. Caution: the extracted text can itself be wrong (the page prints « duɗal », the
  text « dudal »); the check only compares with what the input holds.
- **Others:** `recheck.mjs --check AUTO-graphie` (5 fiches in weeks 4–23 on 2026-12-17).

### D6 · A row of the pupil's page skipped, or one letter picked instead of the row — rule 2026-12-17

- **Seen:** Seereer week 4: the ★ row « k L M N a h » was never read; elsewhere E names one letter
  where the method has the pupil put a finger on a row symbol.
- **Cause:** writing rule missing.
- **Fix:** `FICHE_FORMAT.md`, « Une rangée se lit en entier » (224d44a).
- **Others:** no script; the judge reads the page. Gemini flagged 46 fiches on this theme, not all
  real.

### D7 · Home work read in class — rule 2026-12-17

- **Seen:** Wolof week 15: the text under the « Activités pour la maison » banner (outil p. 19) was
  read in class.
- **Fix:** `FICHE_FORMAT.md`, « Ce qui se fait à la maison reste à la maison » (224d44a).

### D8 · The guide's « etc. » dictated to pupils — rule 2026-12-17

- **Seen:** Pulaar week 9: pupils write « ekn » (the guide's Pulaar for « etc. ») in a dictation.
- **Fix:** `FICHE_FORMAT.md`, « Les abréviations du guide ne sont pas du contenu » (224d44a).
- **Note:** the judge may still ask to KEEP « ekn. » at the end of a list of explanations: that is
  not a dictation, and is fine.

### D9 · The guide offers a choice and the fiche picks one — decided 2026-12-17

- **Seen:** remédiation séances: the guide says « sur des étiquettes ou dans le livre », the fiche
  kept only the étiquettes, and the judge held it.
- **Cause:** two rules contradicted each other (« la fiche choisit » against « ne pas trancher ce
  que le guide laisse ouvert »).
- **Decision (Karimou, 2026-12-17):** keep both options in one line; the teacher chooses. A choice
  the fiche would invent (« ardoise ou tableau ») is still settled by the fiche.
- **Fix:** `FICHE_FORMAT.md`, « Rien d'ambigu » (224d44a and after).
- **Redone:** the 5 such fiches of weeks 13–21, all ready.

### D10 · The marks are the teacher's to complete — decided 2026-12-17

- **Decision (Karimou):** « [à compléter en <langue>] », « [à compléter : libellé officiel] »,
  « [le guide ne précise pas] » and « [à vérifier] » are left to the teacher, as a little
  preparation. No expert fills them before a fiche goes to the chatbot. Stated in the Ministry
  deck and review grid.

### D11 · The séance's text is nearly empty in the graph — open

- **Seen:** Seereer week 20 day 4, Langage L2 consolidation: the graph holds only « Activité 2 :
  Consolidation – 15 min »; the printed page also says « E suit la démarche … en se référant au
  contenu de la séance précédente ».
- **Cause:** the graph (the reading of the guide). 32 séances have under 60 characters of text.
- **Fix:** not yet. Check each against the PDF and correct the graph (a live graph edit: ask
  first). Until then the fiche ends held (D4).

### D12 · A judge reports the guide's own wording as the fiche's error — not a fiche defect

- **Seen:** Gemini called m, f and « ŋ - ŋŋ » « mots » an error when the guide calls them that;
  trusted an extraction (« dudal ») over the printed page (« duɗal »).
- **What to do:** nothing in the fiche. Count it when weighing a judge; always confirm against the
  page before redoing.

### D13 · The judge asks again for what a reviewer removed — open

- **Seen:** after the 2026-12-17 redo, 5 fiches are held because the judge wants the model
  lesson's question « à qui peut-on dire Monsieur en dehors de l'école ? » kept (Pulaar w01–02
  s025, w06 s009; Seereer w01–02 s025, w03 s025, w06 s025). The reviewer's note of 2026-12-17
  says to remove it: the fixation works on the séance's own content.
- **Cause:** the judge never sees a reviewer's decision; it reads the guide alone.
- **Fix:** not yet. Either give the judge the reviewer's decisions, or release these by hand. Until
  then they stay held, and the fiche, not the judge, follows the decision.

### D14 · Words missing from a dictation get an invented board routine — open

- **Seen:** Pulaar w09 s006, Seereer w07 s029, Wolof w04 s028 and w09 s006 write the list's words
  that the dictated text lacks « à part au tableau » and have pupils find them.
- **Cause:** writing rule. The reviewer's decision (no invented procedure, put the mark) exists as
  a note on three fiches only, so the writer reinvents a procedure elsewhere.
- **Fix:** to do: a `FICHE_FORMAT.md` rule from that decision, then redo the fiches it touches.

### Earlier checks, for the record

These were added before this log existed and work the same way:

- `AUTO-exemple`: a word of a method's example that this séance does not have.
- `AUTO-sigle`: an abbreviation no source prints.
- `AUTO-procede`: a classroom procedure (procédé La Martinière) the séance does not ask for.
- `AUTO-majuscules`: capitals placed on a pupil's page that prints none.

### Known render defect — open

- A double bullet « • • » in the pupils' column of the PDF. Fix in `render-fiches.mjs` before any
  upload.
