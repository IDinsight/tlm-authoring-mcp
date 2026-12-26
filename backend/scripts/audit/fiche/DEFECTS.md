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

### D14 · Words missing from a dictation get an invented board routine — rule 2026-12-17

- **Seen:** Pulaar w09 s006, Seereer w07 s029, Wolof w04 s028 and w09 s006 write the list's words
  that the dictated text lacks « à part au tableau » and have pupils find them.
- **Cause:** writing rule. `FICHE_FORMAT.md`'s list of guide errors to correct said the missing word
  « est écrit à part au tableau … et les élèves l'y retrouvent »: the writer was following it. The
  reviewer's contrary decision existed only as a note on three fiches.
- **Fix:** `FICHE_FORMAT.md`, « Un mot à retrouver qui n'est pas dans le texte », and the guide-errors
  line now points to it (2026-12-17).
- **Others:** a text search of every fiche for a word written « à part au tableau » or « absent du
  texte dicté », read by hand: 18 fiches (14 ready, 4 held), mostly the Acquisition globale séance
  (s029) of weeks 1–9 in all three editions. Redone 2026-12-17.
- **Correction, 2026-12-17:** the first version of the rule dropped the whole method for the missing
  word (read, memorise, « draw », display, game), and the judge held 8 redone fiches for it. Karimou
  decided: only « find it in the text » gets the mark; the other steps stay.
- **Result:** the 18 fiches redone with the corrected rule: 14 ready, 4 held (the judge now asks
  whether the recognition game's word list is the guide's or the fiche's), for $9.

### D15 · The judge asks for the borrowed séance's other steps — judge fixed 2026-12-17

- **Seen:** Pulaar w06 s024, w07 s010, w07 s024 and the Seereer w07 s024: the séance names its own
  steps (« De l'oral à l'écrit », « De l'écrit à l'oral ») and borrows week 5's way of conducting.
  The fiche keeps this séance's steps, as `FICHE_FORMAT.md` says; the judge flagged the week-5
  steps it left out (« Lecture du texte », « Identification des connecteurs ») as missing (R1).
- **Cause:** judge rule. Its prompt told it the borrowed séance gives the conduct, but not the
  writing rule's second half: only the manner is borrowed, never the other séance's steps.
- **Fix:** `judge/prompts/commun.md`, the paragraph on `[démarche reprise …]`.
- **Others:** a fiche held on R1 with a `[démarche reprise …]` mark; the redo of 2026-12-17 reruns them.

### D16 · A borrowed séance of another activity brings its old exercise — rule 2026-12-17

- **Seen:** Seereer w07 s024 opens on « à quoi servent ces mots quand on raconte une histoire »,
  week 5's lesson on time words; Pulaar w07 s010 keeps « Essaie avec deux à trois LVs » with nothing
  to try.
- **Cause:** writing rule. One line said a borrowed séance's opening comes with it; another said its
  exercise never does. When the borrowed séance is another activity, its opening *is* its exercise.
- **Fix:** `FICHE_FORMAT.md`: the opening comes only when the borrowed séance is the same activity;
  a line that only made sense with the old exercise is dropped, not left empty.

### D17 · The judge did not know four writing rules — judge fixed 2026-12-17

- **Seen:** Pulaar w17 s009 flagged for leaving out « ekn. », which the writing rules require; the
  judge asking to « correct » a word missing from a dictated text (which led to D14's board routine).
- **Cause:** the judge reads its own prompts, not `FICHE_FORMAT.md`; rules added to one were not
  added to the other.
- **Fix:** `judge/prompts/commun.md` now states: the « absent du texte » mark, keeping both options
  the guide offers, « etc./ekn. » and home work, and the modality mark. **When adding a writing
  rule, check whether the judge needs to know it.**
- Also: « the fiche chooses » (Rien d'ambigu) contradicted « never write a choice the guide does not
  make »; the fiche now marks instead of choosing, its modality included.

### D18 · A correction note can itself add an invention — 2026-12-17

- **Seen:** the D14 note told the writer to play the recognition game « avec la liste de mots du
  guide »; the guide says only « Fait jouer à la reconnaissance du mot ». Five fiches then named a
  word list the guide never gives (Seereer w01–02 s061, w06 s029, w07 s029; Wolof w01–02 s061,
  w04 s028), and the judge rightly flagged it.
- **Cause:** a note written from memory of the method, not from the page.
- **Fix:** notes quote the guide's own words for the step they correct. Redone 2026-12-17: all 5 ready.

### D19 · Stacked activity banners share one sentence — patched by hand, builder fix open

- **Seen:** Seereer w20 s025. Guide p. 104 prints a Consolidation/Exploitation block with no subject
  banner; it is the day's French (L2) part, but the graph tags it L1, and its input came with no
  method and no « séance précédente » content (its sibling s026 got both). The fiche invents a
  role-play and a substitution exercise.
- **Cause, on the page:** p. 104 stacks the « Activité 2 : Consolidation » and « Activité 3 :
  Exploitation » banners over ONE shared sentence; the builder gave that sentence, the methods and
  the referenced content to Activité 3 only. It also took the séance just above (Activité 2, empty)
  as Activité 3's « séance précédente », where the guide means the Langage L1/L2 contents of p. 102.
- **Fix so far (Karimou, 2026-12-17):** s025's input patched by hand with the printed sentence, the
  Langage L2 – Consolidation method and the p. 102 contents; redone: ready ($0.40).
- **Still to do,** in `prepare-fiche-inputs.py`: give a shared sentence to every banner stacked above
  it, and resolve « séance précédente » to the last Langage séance, not the block just above. Fix
  s026's reference with it (it passed the judge on the wrong reference).

### D20 · Langage L1 Séance 1 borrowed the Séance 2 method — decision 2026-12-17

- **Seen:** Pulaar w17 and w18, Seereer w18, Wolof w18, Séance 1 (day 1): the guide prints only the
  content (sounds, situation, dialogue, vocabulary, conjugation). The builder borrowed week 15's
  method, which is Séance 2's Exploitation, so the fiche opened with « recall the dialogue » on the
  day the dialogue is first taught.
- **Fix:** `conduct-decisions.json`, `langage l1` → `none` (Karimou): one line per printed rubric,
  marked « [le guide ne précise pas : la conduite de l'étape] ». The 4 fiches redone: all ready.

### D21 · Two page decisions, 2026-12-17

- **The page the guide names beats the home-work rule** when that page's only reading text sits
  under « Activités pour la maison » (Wolof w21 s013, p. 78). In `FICHE_FORMAT.md` and the judge.
- **Letters the guide lists but no row prints** (Seereer w04 s030: j-J k-K l-L m-M against the grid
  of p. 33): read them as the guide prints them, with « [à vérifier : …] ». Both fiches redone: ready.

### D22 · Too many marks for the teacher to read — rules changed 2026-12-20

- **Seen:** Karimou, on a CI Pulaar fiche: « [à vérifier : sens des répliques en pulaar, non contrôlé
  par un locuteur] » on lines that need no check. A survey of all 3,511 fiches found 5,906
  « à vérifier » and thousands more « à traduire » and « le guide ne précise pas »; many asked
  the teacher nothing.
- **Cause:** `FICHE_FORMAT.md` asked for a mark after every French line in an L1 séance, on every
  pupil's-book page the writer had not seen, and on every missing modality, answer or material; the
  writer added blanket « not read by a speaker » notes on its own.
- **Fix (Karimou, 2026-12-19, « Approve as proposed »):** the marks were taken out of the fiche
  content (decisions per mark, with reasons: `backend/imports/senegal/marks-sort-all-2026-12-19.csv`),
  and the rules now say: « à vérifier » only when the teacher must check or decide something; a
  plain typo is corrected without a mark; no mark on a missing modality, answer or material; no
  « à traduire », the printed L1 fiche says once that the quoted words are said in L1. Same in the
  judge prompts and `judge/verify-flags.mjs`. **Still to do before the next reprint:** that line
  in `render-fiches.mjs`.

### D23 · Blanks the guide fills on another page — fixed 2026-12-22

- **Seen:** the reviewer, on CI Pulaar s032 (week 11, day 5): structures left blank although the guide
  teaches them, « maitre » without its accent, « dedemander ».
- **Cause:** the guide prints a step's conduct once, on the first lesson that uses it, and later
  lessons name the step without sending the teacher back. The writer saw only the séance's own page,
  so it wrote « le guide ne précise pas ». On review days it did not see the week's dialogues either.
- **Fix:** 834 fiches (399 CI, 435 CP) corrected by rule, with no model: the conduct of the same edition's
  earlier lesson, the week's own dialogues and structures, and French spelling. Marks fell from
  11,989 to 10,571. A borrowed conduct names its week and day, and is used only when that page
  prints it. Scripts, log and the replaced files:
  `backend/imports/senegal/ci/inspecteur-2026-12-22/{corrections-guides,avant-corrections-guides}/`.
- **Still blank on purpose:** questions in Pulaar, Wolof or Seereer that no guide words, and real choices
  left to the teacher.
- **To do before a new run:** give the writer those pages in `prepare-fiche-inputs.py`; until then a new
  run brings the blanks back.

### D24 · The activity's minutes printed on every step — fixed 2026-12-22

- **Seen:** the reviewer, on CI Pulaar s025 (week 13, day 4): « 120 min au total » for a 30-minute
  séance. Each of its 8 steps printed its activity with the activity's 15 minutes.
- **Cause:** `render-fiches.mjs` printed the activity's title, minutes included, under every step.
- **Fix (Karimou, « Fix the minutes »):** when an activity spans several steps, its minutes print once,
  beside its name in « Activités d'apprentissage ». Layout only: 1,058 fiches reprinted. In 1,053 the
  minutes shown now add up to the séance's length.
- **Left as the guide has them:** five CP « Production d'écrits » séances (S16, S17, S19 Pulaar, S21 Seereer, S18
  Wolof; all J3, s020), whose activity times do not match the séance's. They print on the first step.

### D25 · A fluency séance that does not say which text it rereads — fixed 2026-12-23

- **Seen:** the inspector, on CI Pulaar s031 (week 17, day 5): « Le texte à relire » with no text. The
  text is the one read in that week's « Lecture et compréhension de petits textes » (« Caali maama am »,
  day 4).
- **Cause:** the guide's fluency séance says « E fait relire le texte » without naming it, and the
  writer saw only the séance's own page.
- **Fix (Karimou, « fix fluency »):** `fill-fluency-text.py`, no model. Of 184 fiches with a fluency
  step, 29 named no text (2 CI, 27 CP). They now print the earlier lesson's title and text in
  « Contenu » and « Matériel », taken from the guide. The « which text? » marks went with it. All 29 are
  still one page. Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-fluidite/`.
- **Left alone on purpose:** fiches that already print or name a text, or cite a page (155). From
  week 17, the CI day 5 pupil pages carry their own fluency text, e.g. « Gaynaako oo », p. 111.
- **To do before a new run:** give the writer the week's reading lesson in `prepare-fiche-inputs.py`,
  like D23; until then a new run brings the blank back.

### D26 · The inspector's second round: layout, silent reading, the text, the method, the lesson — fixed 2026-12-23

- **Seen:** the inspector's reviews n°11–17 (all CI Seereer). The moments Je fais / Nous faisons /
  Tu fais ran together inside a step (n°14, n°17); a séance of three activities read as one list
  (n°11, n°13); « Expérience d'apprentissage » did not head its three moments (n°12); « Familiarisation
  avec le monde de l'écrit » named no text (n°15); « [démarche reprise de la Semaine 2, Jour 1 : le
  guide ne la redonne pas ici] » read as a gap (n°12); a langage fiche did not say it was the second
  half of a lesson (n°8, n°16); toucher-combiner jumped straight to reading (n°17).
- **Cause:** the layout printed a step per row with the activity in small grey type and the moments
  as ordinary bullets. The CI guide has no silent-reading step; the CP guide does (CP Pulaar, week 1,
  day 1: « Je vais dire les sons dans ma tête et après, je vais lire la syllabe »). The other three are
  how the fiche reported what the guide leaves out.
- **Fix (Karimou, « go ahead with the layout and rule fixes »):**
  - `render-fiches.mjs`: each activity opens with a full-width band, « Expérience d'apprentissage » is
    a band over its moments, and a line starting « Je fais : » or « (Je fais) », or a step named
    « … — Tu fais », prints the moment in bold capitals. Every fiche.
  - `apply-review-rules.py`, no model: the silent-reading step in the CP guide's words, marked ◊, after
    each syllable or word built aloud in a CI fiche (126 fiches); « L'enseignant(e) choisit un texte
    (outil de l'élève ou autre support de la classe) » in the 42 familiarisation fiches; each borrowed
    method's mark becomes « (démarche : voir le guide, semaine 2, jour 1, p. 36) » (1,378 fiches); and
    a « Place dans la leçon » row on 856 langage fiches (« Séance 2 sur 2 de la leçon (consolidation et
    exploitation). Séance 1 (acquisition) : semaine 12, jour 2 (fiche s008). »).
  - Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-relecture-2/`.
- **Waiting on the inspector:** the inspector asked to merge the séances of a langage lesson (n°8, n°16) and to
  split a séance of three activities (n°13). Not done yet: a teacher asks for a week and a day and
  gets that day's fiches in timetable order, so a merged fiche could sit on a day the teacher does not
  ask for. The sheet puts that constraint to the inspector and offers to do it their way; until they answer, the
  « Place dans la leçon » row links the séances. For n°12 the reference is provisionally week 2, day 1,
  p. 36 (« Tracer des ronds », the first tracing lesson); the inspector cited p. 12 (« Familiarisation avec les
  outils pour écrire »), and the sheet asks which to keep.
- **To do before a new run:** the writer should never print the borrowed-method mark again
  (`FICHE_FORMAT.md`), and the silent-reading step belongs in the CI writer's inputs; until then rerun
  `apply-review-rules.py` after any new writing.

### D27 · The inspector's third round: the teacher's choice, remediation, an L1 poem, writing — fixed 2026-12-24

- **Seen:** the inspector's reviews n°19–30 (CI Seereer and Wolof). Notes such as « Explique les mots
  inconnus [le guide ne précise pas lesquels] » asked a question the inspector answers the same way each
  time: the teacher chooses, by the class's level and local realities (n°21, n°24, n°28). A remediation
  fiche left the difficulty, the OS and the supports open (n°25). An L1 recitation printed a French poem,
  the guide's own mistake (n°26). A writing fiche asked for a description of the letter the guide does not
  give (n°27).
- **Cause:** the fiche marked as a gap what the guide deliberately leaves to the teacher.
- **Fix (Karimou, « Yes, apply all »):** `apply-review-rules-3.py`, no model, 738 fiches:
  - the teacher-choice note in place of the question (645 fiches);
  - remediation: the OA lists the palier's reading OAs, among which the teacher places the difficulties;
    the OS is the teacher's to write; the support is the DEE toolbox (116 fiches);
  - an L1 recitation asks for an L1 poem the teacher chooses and drops the French verses (15 fiches);
  - writing: « show the parts of the letter » is enough, pointing at the writing book's ductus (17 fiches);
  - one-off corrections on n°20, 22, 24 and 29.
  - Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-relecture-3/`.

### D28 · The inspector's fourth round: the three moments, remediation toolbox, situations — fixed 2026-12-25

- **Seen:** the inspector's reviews n°31–40 (CP Pulaar). A step ran Je fais → Nous faisons → Tu fais in one
  row without naming them (n°33, major); revision steps the pupils do alone did not say TU FAIS (n°34);
  remediation exercises and supports were left open (n°31); situations and questions the guide does not
  give were asked as questions (n°38, n°39); « certains mots » to explain had no rule (n°37).
- **Cause:** the guide marks the moments only by its own cues (« Tous ensemble », « [Nom de l'LV] »,
  « Mettez-vous en groupes ») and the writer kept them in one step.
- **Fix (Karimou, « Yes, apply all »):** `apply-review-rules-4.py`, no model, 824 fiches:
  - a step with both « Tous ensemble » and « [Nom de l'LV] » or « Mettez-vous en groupes » is split into
    one row per moment, the pupils' lines placed with their moment and the modalités kept from the step
    (112 fiches); an individual step gets « — Tu fais » (118). The split is gated on those cues on purpose:
    looser signals also split comprehension and vocabulary steps (558 fiches), which nobody asked for;
  - remediation exercises, supports and modalities point at the DEE remediation toolbox (70 fiches);
  - situations and questions the guide does not give are the teacher's choice, with lines to write them
    (519 fiches); the words to explain are « les mots qui peuvent gêner la compréhension du texte » (6);
  - one-off corrections on n°32, 35, 36, 37 and 38; 13 fiches gained a page.
  - Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-relecture-4/`.
- **To do before a new run:** both scripts run after `apply-review-rules.py`, in order, on its output;
  each round's rules belong in `FICHE_FORMAT.md` so a fresh writing run does not bring the old notes back.

### D29 · The inspector's fifth round, and an audit of rounds 1–4 — fixed 2026-12-25

- **Seen:** the inspector's reviews n°41–60 (CP Seereer, CP Wolof), the last of the 60. Remediation left
  its content (letters, words, labels) as a question the inspector answers « the teacher's choice, by the
  difficulties found » (n°46, n°53, n°55); 134 more « le guide ne précise pas » notes asked the same kind of
  question (n°45); a poem's known and unknown words had no wording (n°47); a timed reading contest did not
  follow his steps (n°41). An audit of rounds 1–4 found: the silent-reading block placed after group work or
  twice in one step (n°17); 13 CI langage séances that taught week 16's lesson because the guide's « Semaine 16
  Jour 1 à la page 33 » points at week 17's own page (n°8); place-in-lesson lines chaining unrelated séances.
- **Cause:** remediation séances not titled « remédiation » (« Lecture L1/L2 ») escaped round 3's rule; the
  guide's page pointers use a second page numbering; earlier rules matched the moment markers too loosely.
- **Fix (Karimou, « Yes, all of it »):** `apply-review-rules-5.py` then `apply-langage-5b.py` (with
  `n8_lessons.py`, `place-lines.py`), no model, 1,318 fiches; `render-fiches.mjs` prints a moment's heading
  once per run and after a « ◊ ». Two independent reviews (no-go, then go) before shipping. The 7 fiches the
  inspector approved as they were are left byte-identical. The French-poem restore is written but not run:
  the inspector's n°26 keeps « un poème en pulaar/seereer de son choix » (Karimou, 2026-12-25).
  - Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-relecture-5/`.
- **On the review sheet:** the inspector writes « Correction validée » in column O; a fiche changed after his
  validation gets one dated line in our reply, never a rewrite, and column O is never written.

### D30 · Remediation fiches point at the DEE toolbox's pages — fixed 2026-12-25

- **Seen:** the inspector shared the toolbox the remediation fiches cited (« Boîte à outils pour la
  remédiation en lecture et en mathématiques », DEE, version révisée de juillet 2019). The fiches named it
  without a page, and the guide's five-step remediation frame says nothing of the groupe de renforcement the
  toolbox runs alongside the groupe de besoin.
- **Fix (Karimou, option A):** `apply-toolbox-6.py`, no model, 120 fiches: the toolbox's title and the pages
  for the fiche's reading skill (organisation p. 7-14, lessons p. 17-58, exercises p. 107-129, or one skill's
  pages); on the 98 framed fiches, what the teacher does with the groupe de renforcement at each step and the
  whole-class review, from the toolbox's timetable (p. 8-12). The toolbox is in French: no exercise is copied
  into a Pulaar, Wolof or Seereer fiche. Two independent reviews (no-go, then go).
  - Replaced files: `backend/imports/senegal/ci/inspecteur-2026-12-22/avant-boite-a-outils/`.
- **To do before a new run:** the three scripts run after `apply-review-rules-4.py`, in order, each on the
  previous one's output.

### D31 · The inspector's rounds were applied to the fiches but not to the format — fixed 2026-12-26

- **Seen:** rounds 2 to 6 (D26–D30) changed the 3,511 fiches by script, but `FICHE_FORMAT.md` and the
  graph's fiche formatters still said the old way (« [démarche reprise … : le guide ne la redonne pas
  ici] », a remediation OA « [à compléter …] », no moments, no toolbox). A fresh writing run, or the
  judge, which reads the same file, would have brought the old notes back.
- **Fix (Karimou, « Stage the rules »):** `FICHE_FORMAT.md` now carries every general rule of those
  rounds: the three moments as rows, lire dans sa tête, the word-learning method and the timed contest
  as the inspector described them, the borrowed method as a reference, a new section « Les choix laissés
  à l'enseignant(e) » and a new section « Les séances de remédiation » (OA/OS of a ciblée, the toolbox's
  pages, the two groups). One-off corrections to a single fiche are not in it. Round 2's layout styles
  (`fiche-render.json`), never pushed, went with it. Two independent reviews (no-go, then go). Staged
  on the drafts of senegal/ci/reading and senegal/cp/reading with `fiche-formatter.mjs push`; not
  published.
- **Left in the data, then fixed (2026-12-26, Karimou, « Fix the 4 remediation fiches too »):** 4
  ciblée fiches (CI Pulaar, Seereer and Wolof S01-J4-s026; CP Pulaar S11-J4-s029) carried the
  séance's own OA, so round 3, which found remediations by their OA's « objectif de la remédiation »
  note, passed them by. `apply-cible-oa-7.py` gives them the remediation OA and OS; only the
  objectives block changes (their materials already cite the toolbox's full title, from rounds 4–6). Reviewed (go); bucket replaced and audited, Drive copies md5-checked;
  none is in the 60-fiche sample. The three CI bodies keep the letters and words the guide prints
  (Karimou's decision), so they name what is worked on while the OS leaves it to the teacher.

### Released by a person, 2026-12-17

A held fiche can be released by hand; its record in `loop.json` then carries `released` (who,
when, why), and the next `--force` run judges it afresh. Released on Karimou's decisions:
- the 10 « Remédiation ciblée » séances (weeks 10–13), whose guide page prints only the five phase
  titles: the fiche goes out with its marks, and the teacher builds the remediation from the week's
  gaps; and two other séances whose guide names a step without its conduct (Seereer w16 s012,
  Wolof w06 s010);
- Seereer w01–02 s025 and s062, and Pulaar w01–02 s025, which follow the reviewer's notes the judge
  cannot see (D13);
- Pulaar w07 s012, whose spelling check read the misextracted « ñedde » where the page prints
  « ñeɗɗe » (D5); Wolof w18 s028, whose ◊ correction gesture the judge did not know was allowed
  (judge fixed, D17);
- 7 fiches whose every remaining flag the page check found false (record carries the verdicts);
- Seereer w01–02 s056: it borrows week 1's manner (walk the rows, check each pupil) on this
  séance's content (turning pages), as the borrowing rule says; the judge wanted week 1's exercise.

### Earlier checks, for the record

These were added before this log existed and work the same way:

- `AUTO-exemple`: a word of a method's example that this séance does not have.
- `AUTO-sigle`: an abbreviation no source prints.
- `AUTO-procede`: a classroom procedure (procédé La Martinière) the séance does not ask for.
- `AUTO-majuscules`: capitals placed on a pupil's page that prints none.

### Render defect · double bullet « • • » — fixed 2026-12-17

- **Cause:** the writer kept the guide's own bullet at the start of a line (« • Tu vas bien. »,
  237 lines; « ● « … » », 24), and the layout added its own.
- **Fix:** `render-fiches.mjs` strips a leading « • · ▪ », and a « ● » followed by a quotation (a
  bare « ● » is a row symbol); `FICHE_FORMAT.md` tells the writer not to add one.
