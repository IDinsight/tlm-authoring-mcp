/*
 * What the CI edition of the reading teacher's guide does its own way: which editions
 * exist, which routines the guide tells in full and where, and the notes the experts
 * read in the conversion report. The parser itself is shared with CP, in
 * scripts/convert-reading-guide.mjs.
 */

// The grade, as the guide and the CBEB name it.
export const GRADE = { label: "CI", cbebLevel: "étape 1, niveau 1" };

// The editions of the guide this converter knows. An edition sets the graph's
// namespace (every node id is derived from it) and the language its guide is in.
// The parser's patterns also carry each edition's own words — step names
// ("Golle jannginoowo"), week labels ("Tabitingol", "Ɓeto"; Wolof "Boole mooñ",
// "Natt"), field labels — so a new edition adds its words beside the others there.
export const EDITIONS = {
  pulaar: { language: "Pulaar", namespace: "senegal/ci/reading-pulaar" },
  wolof: { language: "Wolof", namespace: "senegal/ci/reading-wolof" },
  sereer: { language: "Seereer", namespace: "senegal/ci/reading-sereer" },
  // The guide spells it "Sooninke"; a few of its Paliers write "Soninké".
  soninke: { language: "Sooninke", otherSpellings: ["Soninké"], namespace: "senegal/ci/reading-soninke" },
  mandinka: { language: "Mandinka", namespace: "senegal/ci/reading-mandinka" },
  balant: { language: "Balant", namespace: "senegal/ci/reading-balant" },
  saafi: { language: "Saafi-Saafi", namespace: "senegal/ci/reading-saafi" },
};

// The first three editions keep an older, narrower wording match for a Palier's
// language pair (see LANGUAGE_PAIR in the converter): their graphs are live and a
// Palier's id derives from its wording.
export const FIRST_EDITIONS = new Set(["pulaar", "wolof", "sereer"]);

// The other ways the guide refers back, and where each routine is first told in
// full. The Wolof guide titles its first écriture interactive in Wolof ("Mbindum mbooloo"); the
// Seereer guide re-tells it in week 20 as "A pind no leng"; the later editions tell it under
// their own L1 title (Sooninke "Kafon safande", Mandinka "Jamaa safeeroo", Balant "Ginsafi
// fnbúŋ", Saafi-Saafi "Minsin yakak"). `refers` is matched against the words after "la démarche"; `toldIn`
// against the session title (`discipline`) and the activity title (`activity`;
// empty means the whole session is the telling).
export const ROUTINE_TABLE = [
  { refers: /^pour l'apprentissage de lettres/i, name: "Apprentissage de lettres", toldIn: { discipline: "^Lecture L1", activity: "apprentissage de nouvelles lettres" } },
  { refers: /^pour la leçon d'écriture/i, name: "Écriture", toldIn: { discipline: "^Écriture", activity: "^écriture$" } },
  { refers: /^pour dicter les mots/i, name: "Dictée de mots", toldIn: { discipline: "^Lecture L1", activity: "^dictée$" } },
  { refers: /^pour la construction et lecture de mots/i, name: "Construction et lecture de mots", toldIn: { discipline: "^Lecture L1", activity: "construction et lecture de mots?" } },
  { refers: /^pour la lecture de petits textes/i, name: "Lecture et compréhension de petits textes", toldIn: { discipline: "^Lecture L1", activity: "petits textes" } },
  { refers: /^pour la dictée à l'adulte/i, name: "Dictée à l'adulte", toldIn: { discipline: "^Production", activity: "dictée à l'adulte" } },
  // Weeks 1–7 remediate the alphabet; from week 9 on it is the combinatoire one that is referred back to.
  { refers: /^pour la remédiation systématique/i, name: "Remédiation systématique", toldIn: { discipline: "^Lecture L1", activity: "remédiation systématique", fromWeek: 9 } },
  // Same for targeted remediation: weeks 2–7 only list the alphabet steps; week 9 tells the five phases later weeks refer back to.
  { refers: /^pour la remédiation ciblée/i, name: "Remédiation ciblée", toldIn: { discipline: "^Lecture L1", activity: "remédiation ciblée", fromWeek: 9 } },
  { refers: /^pour la compréhension à l'audition \(L1\)/i, name: "Compréhension à l'audition (L1)", toldIn: { discipline: "", activity: "compréhension à l'audition \\(?L1" } },
  { refers: /^pour la compréhension à l'audition \(L2\)/i, name: "Compréhension à l'audition (L2)", toldIn: { discipline: "", activity: "compréhension à l'audition \\(?L2" } },
  { refers: /^pour (?:la leçon de |la )?récitation L1/i, name: "Récitation L1", toldIn: { discipline: "^Poésie – Récitation(?! L2)", activity: "" } },
  { refers: /^pour (?:la leçon de |la )?récitation L2/i, name: "Récitation L2", toldIn: { discipline: "^Poésie – Récitation L2", activity: "" } },
  { refers: /^pour l'Activité de chanter des comptines/i, name: "Chanter des comptines", toldIn: { discipline: "^Lecture L1", activity: "comptines" } },
  { refers: /^Je fais [–-] Nous faisons [–-] Tu fais, E fait repérer/i, name: "Repérer des syllabes identiques et différentes", toldIn: { discipline: "^Lecture L1", activity: "repérer des syllabes" }, stepOf: SOUND_STEP("E fait repérer") },
  { refers: /^Je fais [–-] Nous faisons [–-] Tu fais, E fait manipuler/i, name: "Manipuler des syllabes", toldIn: { discipline: "^Lecture L1", activity: "^manipuler des syllabes" }, stepOf: SOUND_STEP("E fait manipuler(?! des phonèmes)") },
  { refers: /écriture interactive/i, name: "Écriture interactive", toldIn: { discipline: "^Production", activity: "écriture interactive|mbindum mbooloo|^a pind no leng|^kafon safande|jamaa safeeroo|^ginsafi fnbúŋ|^minsin yakak" } },
  { refers: /production individuelle/i, name: "Production individuelle", toldIn: { discipline: "^Production", activity: "production individuelle" } },

  // Activities the guide never refers back to, but tells in full once and then
  // writes again as step titles and that week's letters or text only. `week`
  // pins the telling. `stepOf` also links a session that lists the routine as one
  // of its steps: weeks 2–7 remediate the alphabet as "Étape 1 : Chanson de
  // l'alphabet, Étape 2 : Identification de lettres avec des étiquettes, …".
  { refers: null, name: "Chanson de l'alphabet", toldIn: { discipline: "^Lecture L1", activity: "^chanson de l'alphabet", week: 1, days: [1, 3, 5] } },
  { refers: null, name: "Chanson de l'alphabet (remédiation)", toldIn: { discipline: "^Lecture L1", activity: "^chanson de l'alphabet", week: 1, days: [2, 4] }, stepOf: { activity: "^remédiation", toWeek: 8, step: "Chanson de l'alphabet" } },
  { refers: null, name: "Révision des lettres", toldIn: { discipline: "^Lecture L1", activity: "^révision des lettres", week: 1 } },
  { refers: null, name: "Identification de lettres dans son prénom", toldIn: { discipline: "^Lecture L1", activity: "^identification de lettres dans son prénom", week: 1 } },
  { refers: null, name: "Présentation des nouvelles lettres", toldIn: { discipline: "^Lecture L1", activity: "^présentation des nouvelles lettres", week: 1 } },
  { refers: null, name: "Identification de lettres avec des étiquettes", toldIn: { discipline: "^Lecture L1", activity: "^identification de lettres avec des étiquettes", week: 1 }, stepOf: { activity: "^remédiation", toWeek: 8, step: "Identification de lettres avec des étiquettes" } },
  { refers: null, name: "Identification des composantes sonores", toldIn: { discipline: "^Lecture L1", activity: "^identification des composantes sonores", week: 1 }, stepOf: SOUND_STEP(/compter (?:les|des) syllabes/) },
  { refers: null, name: "L'outil de classe", toldIn: { discipline: "^Lecture L1", activity: "^l'organisation d'un livre$|^l'outil de classe", week: 1, toWeek: 4 } },
  { refers: null, name: "Révision avec évaluation formative", toldIn: { discipline: "^Lecture L1", activity: "^révision avec évaluation formative", week: 9 } },
  // Later sessions under this heading say "E suit la démarche pour dicter les mots suivants…
  // E note ceux qui ont des lacunes": the evaluation dictation, not the plain one. The
  // heading names the routine, so it wins over the phrase (`takesOverFrom`).
  { refers: null, name: "Dictée avec évaluation formative", toldIn: { discipline: "^Lecture L1", activity: "^dictée avec évaluation formative", week: 9 }, takesOverFrom: "Dictée de mots" },
  { refers: null, name: "Développement de la fluidité", toldIn: { discipline: "^Lecture L1", activity: "^développement de la fluidité", week: 15 } },
  { refers: null, name: "Graphisme : tracer des formes", toldIn: { discipline: "^Graphisme", activity: "^tracer des ", week: 2 }, linkBy: { discipline: "^Graphisme", activity: "tracer" } },
];

// Step 3 of an alphabet remediation is always titled "Identification des composantes
// sonores" but teaches that week's skill, named in its first line: "E fait repérer…",
// "E fait manipuler…", "E fait (identifier et) compter des syllabes…". Each is linked to
// the routine for that skill; the skills no routine tells (attaque/rime, phonemes —
// Wolof week 7 says "E fait manipuler des phonèmes") are not.
function SOUND_STEP(says) {
  return { activity: "^remédiation", toWeek: 8, step: "Identification des composantes sonores", says };
}

// What the experts should know about a routine's telling, printed in the report.
// Some notes hold for one edition's printing only (the Wolof p.6 table is aligned).
export const EDITION_ROUTINE_NOTES = {
  // Written against the Pulaar guide's pages.
  pulaar: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (the cover, the back); weeks 2–4 take the class " +
      "book further page by page and list only their step titles. They are linked for the method, not the pages. " +
      "Weeks 5 and 6 sessions under the same heading teach something else and are not linked.",
    "Chanson de l'alphabet":
      "Told twice in week 1: learning the song (Jour 1, used for Jours 1, 3 and 5) and reworking it " +
      "(Jour 2, \"Chanson de l'alphabet (remédiation)\", used for Jours 2 and 4 and for step 1 of every " +
      "alphabet remediation in weeks 2–7). Both descriptions open on week 1's letters and page, which a " +
      "generator should replace with the session's own.",
    "Identification des composantes sonores":
      "Step 3 of an alphabet remediation keeps this title every week but teaches that week's skill. It is " +
      "linked here only when it counts syllables; to \"Repérer…\" or \"Manipuler des syllabes\" when it says " +
      "so; and to nothing when it segments onset and rhyme, blends or locates phonemes (weeks 5–7), " +
      "which no routine tells.",
    "Chanter des comptines":
      "Not linked: week 6 Jour 4 prints \"[Comptine du jour …]\" under a misprinted heading (\"Tracer des " +
      "combinaisons lignes fermées/ouvertes\"). Weeks 5 and 7 Jour 3 hold alphabet activities inside the " +
      "Langage L1 session (their \"Lecture L1\" heading has no Séance number), so they are not linked either.",
    "Graphisme : tracer des formes":
      "The name is ours. The guide tells the method once, as \"Tracer des ronds\" (week 2); every later " +
      "\"Tracer des …\" session is a title only.",
    "Développement de la fluidité":
      "Week 9 tells it too, but under no title; the week 15 telling is used.",
    "Langage L1 – Acquisition":
      "On p.7 the guide prints each step name one row above the text it names (the first row is headed " +
      "\"Daawe/ Étapes\" and holds the phonétique préventive; \"Explication des structures\" holds the " +
      "conjugation that the next row repeats). Quoted as printed, for the experts to realign.",
  },
  // From a review of every Wolof link made by title (2026-12-09).
  wolof: {
    "Apprentissage de lettres":
      "Told from the vowel lesson a–aa–à (T1 p.122), which has no syllable step; the consonant lessons " +
      "after it also build and read syllables (the l–ll \"(suite)\" on T1 p.123–124 tells that part). " +
      "T2 p.86–87 is headed \"Apprentissage de nouvelles lettres (suite)\" but builds and reads words with " +
      "y–yy, i.e. Construction et lecture de mots. In week 18, T2 p.65 (Construction et lecture de mots) " +
      "refers back to this routine by mistake.",
    "Chanson de l'alphabet (remédiation)":
      "Opens with \"Préparation : divers journaux…\", which belongs to \"Différents écrits de " +
      "l'environnement\" on T1 p.17.",
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\"; weeks 2–4 list their own steps (first and last " +
      "page, sentence, word) and are linked for the method only. T1 p.64 (week 4: counting the spaces and " +
      "the words of a sentence) teaches something else.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "two sessions (a path on the slate, T1 p.102; lines traced with a ruler, T1 p.105) fit it loosely. " +
      "Week 4's \"Tracer des ponts\" (T1 p.67) is not linked: no heading separates it from the listening " +
      "session after it, so its node holds both.",
    "Langage L2 – Consolidation":
      "Weeks 16, 22 and 23 (T2 p.41, 126, 139) print \"E suit la démarche pour la lecture de petits textes\" " +
      "under a Langage L2 Consolidation and Exploitation heading: a misprint. They are linked to this " +
      "routine by their heading, and wrongly to \"Lecture et compréhension de petits textes\" by the sentence.",
    "Remédiation ciblée":
      "In week 18, T2 p.75 refers back to \"remédiation systématique\" under a Remédiation ciblée heading; " +
      "the experts should say which is meant. T2 p.72 (Compréhension à l'audition L2) refers back to the " +
      "Langage L2 acquisition by mistake.",
  },
  // From a review of every Seereer link made by title (2026-12-09): 205 right, 18 partly, 1 wrong.
  sereer: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27); weeks 2–4 take the class book further " +
      "(first and last page, T1 p.39; cover, pages, pictures and text, p.45; first and last sentence, p.58; " +
      "first and last word, p.71) and are linked for the method only. T1 p.65 (week 4: counting the spaces " +
      "and the words of a sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the u–uu lesson (T1 p.122), which only presents and reads the letter; the lessons after it " +
      "also build and read syllables (the n \"(suite)\" on T1 p.123–124 tells that part). Four \"(suite)\" " +
      "sessions present a new letter but refer back to \"construction et lecture de mots\" (T2 p.37 j, p.50 mb, " +
      "p.62 c, p.111 nj), so they are not linked here; T2 p.63 (Construction et lecture de mots) refers back " +
      "to this routine by mistake.",
    "Dictée à l'adulte":
      "The L1 production sessions of weeks 16–18 and 21 refer back to \"la dictée à l'adulte\" (the Wolof " +
      "guide says écriture interactive there) and are linked as the guide says. T2 p.13–14 (week 15, \"Dictée " +
      "à l'adulte L1 et écriture interactive\") and T2 p.100–101 (week 20, L2) have the pupils write on the " +
      "board, which is the écriture interactive method, and so do T2 p.50, p.63 and p.111 (\"A pind ndokir\", " +
      "\"a pind mbokatoor\": the pupils write on the board); T2 p.37 has the teacher write, as the guide says. " +
      "T2 p.116 is headed \"Écriture interactive\" but has the pupils dictate to the teacher. T1 p.163 is headed " +
      "\"Dictée à l'adulte L1\" but refers back to \"production individuelle (voir fiche)\".",
    "Écriture interactive":
      "Told again in full in week 20 as \"A pind no leng\" (T2 p.86–88), and linked by that title.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "two sessions (a path on the slate, T1 p.102; ruled lines traced with a ruler, T1 p.105) fit it loosely. " +
      "Week 4's \"Tracer des ponts\" (T1 p.67) runs on into the listening session after it, whose heading is " +
      "missing, so its node holds both.",
    "Langage L2 – Consolidation":
      "Week 22, T2 p.126 prints \"E suit la démarche pour la lecture de petits textes\" under a Langage L2 " +
      "Consolidation and Exploitation heading: a misprint (its Exploitation is not linked). Week 20 Jour 4 (T2 p.104) prints the same two " +
      "activities with no session heading, so they sit inside the Lecture L1 session before them.",
    "Langage L1 – Acquisition":
      "Week 17, T2 p.48 prints a Langage L1 session's contents with no activity heading and no \"E suit la " +
      "démarche\", so it is not linked. T2 p.54 (\"A LAYOOƬ\", Langage L1 contents) refers back to Langage L2 " +
      "by mistake.",
    "Récitation L2":
      "T1 p.86 and p.112 head a session \"Récitation L1\", with a Seereer poem, and refer back to the Récitation " +
      "L2 démarche. The other way round, six sessions headed and referred back as Récitation L1 hold a French " +
      "poem (T1 p.166, p.192; T2 p.40, p.66, p.114, p.140): the weeks alternate Seereer and French poems.",
    // From a review of every Seereer routine against its pages (2026-12-09).
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): the pupils " +
      "are told to read sentences and letter grids. The second telling (T1 p.21) has the right step: go to " +
      "page 10, touch each letter and sing. Both descriptions open on week 1's letters and page, which a " +
      "generator should replace with the session's own.",
    "Manipuler des syllabes":
      "The activity's heading wraps onto a second line (\"…(ajouter/supprimer une syllabe dans un mot " +
      "donné)\"), whose end opens the intro. Its Je fais / Nous faisons / Tu fais grid (T1 p.44–45) is kept " +
      "as laid out, and where two columns touch a line runs across them: read the examples off the page.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.146–147), with the same two steps; the week 15 telling (T2 p.33) " +
      "is used.",
  },
  // From reviews of the four 2026-12-09 editions against their pages (each about 220
  // links by title: Sooninke 214 right / 8 partly / 1 wrong, Mandinka 208 / 8 / 2,
  // Balant 211 / 9 / 1, Saafi-Saafi 203 / 14 / 3).
  soninke: {
    "Langage L1 – Acquisition":
      "Told in week 1 (T1 p.6–8) under a heading with no colon (\"Golli fana / Activité 1 Xaran fanan kitayu / " +
      "Acquisition\"). In this edition its table also holds the consolidation (Fixation des notions, a second " +
      "Production de dialogues).",
    "Langage L1 – Consolidation":
      "The L1 sessions headed \"Acquisition et Consolidation\" (T2 p.6–8, p.81–83) hold the consolidation in their " +
      "own table; this routine only adds the French examples of the Langage L2 telling.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens on reading " +
      "sentences \"sous le mouton\" and ends on reading letters. The second telling (T1 p.21) has the right step: go " +
      "to page 10, touch each letter and sing. Both open on week 1's letters and page.",
    "Chanson de l'alphabet (remédiation)":
      "Opens with \"Préparation : Divers journaux…\", which belongs to \"Différents écrits de l'environnement\" on T1 p.17.",
    "Révision des lettres":
      "Its one step is printed \"Étape 1 : Oralisation de toute la chanson\" (T1 p.21) but has the pupils point at, " +
      "name and underline the letter.",
    "Récitation L1":
      "Step 3 (\"xaraŋŋe / Apprentissage\") is empty: on T1 p.30 its label sits halfway down the rows, so the reciting " +
      "rows went to step 2 (Compréhension). Read step 2's last six lines as step 3.",
    "Récitation L2":
      "T1 p.87 and p.113 head a session \"Récitation L1\", with a Sooninke poem, and refer back to Récitation L2; " +
      "T2 p.115 heads one \"Récitation L2\", with a French poem, and refers back to L1.",
    "Apprentissage de lettres":
      "Told from the vowel lesson a–aa (T1 p.122–123), which has no syllable step; the f \"(suite)\" on T1 p.124–125 " +
      "tells that part.",
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.59, p.72) and are linked for the method only. T1 p.66 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Graphisme : tracer des formes":
      "The name is ours: told once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two sessions (a path on the " +
      "slate, T1 p.103; ruled lines, T1 p.106) fit it loosely.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.147–148), with the same two steps; the week 15 telling (T2 p.33–34) is used.",
    "Remédiation ciblée":
      "T1 p.146 prints the same teacher's role for Entraînement/Renforcement and for Évaluation de l'effet.",
  },
  mandinka: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.59, p.72) and are linked for the method only. T1 p.66 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the vowel lesson o–oo (T1 p.123), which has no syllable step; the t \"(suite)\" on T1 p.124–125 tells " +
      "that part. T2 p.84–85 (week 20) is headed \"Apprentissage de nouvelles lettres (suite)\" but builds and reads " +
      "words with h, i.e. Construction et lecture de mots.",
    "Construction et lecture de mots":
      "T2 p.38, p.51 and p.64 refer back to \"l'apprentissage de lettres\", and T2 p.122 to the Langage L1 " +
      "Exploitation (week 22 Jour 1 prints no Exploitation session); linked as the guide says. T2 p.25–26 announces " +
      "« ó et óo » and models « paanoo » while it builds words with p – pp.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): the pupils are told " +
      "to read sentences under the sheep. The second telling (T1 p.21) has the right step: go to page 10, touch each " +
      "letter and sing. Both open on week 1's letters and page.",
    "Écriture":
      "Teaches o, oo and t (T1 p.134), but its objectivation says \"(Écrire a et l)\" and its last line \"E répète la " +
      "même procédure avec totoo\": both misprints.",
    "Écriture interactive":
      "Told in week 15 by the Production d'écrits L1 session \"MIIRAKUU SAFEE : jamaa safeeroo\" (T2 p.12–14); later " +
      "weeks refer back under \"Jamaa safeeroo\" or \"Kunkiliŋ safeeroo\" (individual writing, T2 p.85, p.109). In " +
      "step 6 the words to learn (koleyaa, sotoo, lopitaanoo, ñaato) are not in the dictated text (« N na, konkoo be " +
      "n na »), as printed (T2 p.14). T2 p.122 and p.135 still carry an editor's note, \"insérer la fiche allégée\".",
    "Dictée à l'adulte":
      "T2 p.26–27 (week 15, L2) is headed \"Production d'écrits : Écriture interactive\" but is a Dictée à l'adulte L2 " +
      "(the teacher writes), and is linked here. T1 p.163 is headed \"Dictée à l'adulte L1\" but refers back to " +
      "\"production individuelle (voir fiche)\".",
    "Récitation L1":
      "Weeks 15 and 20 tell a Mandinka poem in full under \"Poésie – Récitation\" (T2 p.21–22, p.92–93) with the " +
      "five-step L2 table; linked here by language. T1 p.87 and p.113 head a session \"Récitation L1\", with a " +
      "Mandinka poem, but refer back to the Récitation L2 démarche. T1 p.192 is headed and referred back as L1 but " +
      "holds the French poem « Mon école ».",
    "Récitation L2":
      "First told in week 9 (T1 p.135–136); weeks 2–7 refer back to it before that (T1 p.46, 73, 100). T1 p.153 is " +
      "headed \"Poésie – Récitation L2\" but runs Récitation L1 with a Mandinka poem; T2 p.41 and p.67 are headed " +
      "\"Poésie – Récitation L1\" but run Récitation L2 with a French poem.",
    "Langage L1 – Exploitation":
      "Week 9 writes it out again (T1 p.124) under a heading in Mandinka only, \"Baara 2 ŋo : Taamandiroo\", so that " +
      "session is not linked.",
    "Langage L1 – Acquisition":
      "Week 18, T2 p.62 prints a Langage L1 session's contents with no activity and no \"E suit la démarche\", so it " +
      "is not linked. T2 p.55 (\"DIYAAMUÑAA\", week 17) refers back to Langage L2 by mistake.",
    "Compréhension à l'audition (L2)":
      "T2 p.70 (week 18) refers back to the Langage L2 acquisition by mistake.",
    "Remédiation ciblée":
      "T2 p.73 (week 18) refers back to \"remédiation systématique\" under a Remédiation ciblée heading; T2 p.54 " +
      "(week 17) is headed Remédiation ciblée but runs a Remédiation systématique.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's " +
      "\"Tracer un chemin sur son ardoise\" (T1 p.103) fits it loosely; T1 p.106 and p.108 are not linked.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.146–147), under no activity heading; the week 15 telling (T2 p.34–35) is used.",
  },
  balant: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 list their own steps (T1 p.39, p.45, " +
      "p.58, p.71) and are linked for the method only. T1 p.64 (counting the spaces and the words of a sentence) " +
      "teaches something else.",
    "Apprentissage de lettres":
      "Told from the i–ii lesson (T1 p.122), which has no syllable step and says \"E pointe a et A\" for i; the b " +
      "lesson (T1 p.134–136) tells the syllable part. T2 p.65 (Construction et lecture de mots) refers back to this " +
      "routine by mistake.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens on reading " +
      "sentences \"sous le mouton\". The second telling (T1 p.21) has the right step. Both open on week 1's letters " +
      "and page.",
    "Langage L1 – Acquisition":
      "Words printed in colour inside the table cells come out of place: step 1 (T1 p.6) reads \"mots ng contenant " +
      "[ ] en position médiane anguunti reeng ( )…\" for \"[ng] en position médiane (anguunti), finale (reeng)…\", " +
      "and step 9 (T1 p.8) \"faire Wóyde utiliser « »\"; read them off the page. T1 p.188 (a Langage L2 session) " +
      "refers back to this routine by mistake; T2 p.63 prints Langage L1 contents with no activity heading and no " +
      "\"E suit la démarche\", so it is not linked.",
    "Dictée à l'adulte":
      "Step 5 (T1 p.32) has its coloured words out of place (\"Raani Fait montrer le mot ciblé (ex. )\"); read it off " +
      "the page.",
    "Langage L2 – Acquisition":
      "Three sessions refer back to it by mistake: T1 p.191 (headed Langage L1), T2 p.56 (headed \"Fnsaante\", " +
      "\"Acquisition et Consolidation\") and T2 p.72–73 (Compréhension à l'audition L2). The retellings on T2 p.17 " +
      "and p.90 say \"structures étudiées en wolof\".",
    "Langage L1 – Exploitation":
      "T2 p.102 (Langage L2, Activité 1 : Acquisition) refers back to this routine by mistake.",
    "Langage L2 – Consolidation":
      "Weeks 16, 22 and 23 (T2 p.41, 127, 140) print \"E suit la démarche pour la lecture de petits textes\" under a " +
      "Langage L2 Consolidation and Exploitation heading: a misprint. They are linked to this routine by their " +
      "heading, and wrongly to \"Lecture et compréhension de petits textes\" by the sentence.",
    "Remédiation ciblée":
      "T2 p.55 (week 17 Jour 2) is headed \"Remédiation ciblée\" but is the day's remédiation systématique; T2 p.75 " +
      "(week 18 Jour 4) is headed Remédiation ciblée and refers back to \"remédiation systématique\". Both are linked " +
      "to Remédiation systématique, as their sentence says.",
    "Récitation L2":
      "Told only in week 9 (T1 p.132–133); weeks 2–7 already refer back to it (T1 p.46, 72, 99). T1 p.112 is headed " +
      "Récitation L1 (Balant poem) but refers back to Récitation L2; T1 p.150 is headed Récitation L2 (Balant poem) " +
      "but refers back to Récitation L1.",
    "Récitation L1":
      "T2 p.69 (week 18) is headed and referred back as Récitation L1 but holds the French poem \"A toi ma sœur\" of " +
      "week 16. T2 p.24 (week 15) has a Wolof activity title, « Tëralinu njàng mi/doxalin », and opens on a Révision " +
      "step, as the L2 method does.",
    "Écriture interactive":
      "Told under \"Ginsafi fnbúŋ\" (T2 p.14–16). Its example words (gdímbaaya; armuwaar, mtaande, btuur, ordinatóor) " +
      "are not in the dictated text (\"Nna, ngí ngi gul\"). Weeks 20–21 (T2 p.88, 112) title the activity in Wolof, " +
      "« Mbindum mbooloo ».",
    "Écriture":
      "The first telling (T1 p.131) teaches i–ii but announces « a » et « l » and mimes \"la lettre a\"; Dictée de " +
      "mots (T1 p.127–128) likewise ends on \"Écrire la lettre a\". Left over from another edition.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two " +
      "sessions (T1 p.102, p.105) fit it loosely. Week 4's \"Tracer des ponts\" (T1 p.67) runs on into the listening " +
      "session after it, whose heading is missing, so its node holds both.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.143–144, under no activity heading), with the same two steps; the week 15 " +
      "telling (T2 p.35–36) is used.",
  },
  saafi: {
    "L'outil de classe":
      "Told in week 1 as \"L'organisation d'un livre\" (T1 p.27–28); weeks 2–4 take the class book further (T1 p.39, " +
      "p.45, p.58, p.71) and are linked for the method only. T1 p.64 (week 4: counting the spaces and the words of a " +
      "sentence) teaches something else.",
    "Apprentissage de lettres":
      "Told from the vowel lesson a (T1 p.122; its \"(suite)\" on p.123 only reads the letter), which has no syllable " +
      "step; the lessons after it build and read syllables (ɗ T1 p.134–135; t T2 p.10–11; e p.24–26; l–g p.83–84; " +
      "nd–p p.95–97). Two \"(suite)\" sessions linked here by title build and read words, i.e. Construction et " +
      "lecture de mots (T2 p.12–13 t; p.85–86 l–g). T2 p.64 (week 18) refers back to this routine by mistake.",
    "Chanson de l'alphabet":
      "Step 5 (\"Apprentissage de la chanson\") is printed wrong in this first telling (T1 p.9): it opens \"Nous allons " +
      "lire des phrases…\" and the pupils read letters. The second telling (T1 p.21) has the right step: go to page " +
      "10, touch each letter and sing.",
    "Développement de la fluidité":
      "First told in full in week 9 (T1 p.143–144), with the same two steps; the week 15 telling (T2 p.34–35) is used.",
    "Graphisme : tracer des formes":
      "The name is ours: the guide tells the method once, as \"Tracer des ronds\" (week 2, T1 p.36). Week 7's two " +
      "sessions (a path on the slate, T1 p.102; lines traced with a ruler, p.105) fit it loosely.",
    "Langage L2 – Acquisition":
      "The telling (T1 p.14, again p.127) has the pupils compare structures \"en wolof et en français\": the Wolof " +
      "guide's wording; read L1.",
    "Langage L1 – Acquisition":
      "Wrong back-references: T1 p.187 (a Langage L2 session → Langage L1), T1 p.190 (Langage L1 → Langage L2), T2 " +
      "p.55 (Langage L1 → Langage L2), T2 p.100 (Langage L2 Acquisition → \"Langage L1, Activité : Exploitation\"). " +
      "Week 18, T2 p.62 prints Langage L1 contents with no activity heading and no démarche, so it is not linked.",
    "Langage L2 – Consolidation":
      "Weeks 16 and 22 (T2 p.40, p.125) print \"E suit la démarche pour la lecture de petits textes\" under a Langage " +
      "L2 Consolidation and Exploitation heading: a misprint. They are linked here by the heading, and wrongly to " +
      "\"Lecture et compréhension de petits textes\" by the sentence. Week 15 Jour 4 (T2 p.29–33) prints no " +
      "Consolidation or Exploitation.",
    "Compréhension à l'audition (L2)":
      "T2 p.71 (week 18) refers back to the Langage L2 acquisition by mistake.",
    "Remédiation ciblée":
      "T2 p.74 (week 18) refers back to \"remédiation systématique\" under a Remédiation ciblée heading.",
    "Récitation L2":
      "Told only in week 9 (T1 p.132–133), but weeks 2, 4 and 6 (T1 p.46, 72, 99) already refer back to it. T1 p.112 " +
      "is headed Récitation L1, with a Saafi-Saafi poem, but refers back to the Récitation L2 démarche. T1 p.150 is " +
      "headed L2, with a Saafi-Saafi poem, and refers back to L1. T2 p.68 is headed and referred back as Récitation " +
      "L1 but holds a French poem (\"A toi ma sœur\", week 16's L2 poem).",
    "Écriture interactive":
      "Told under the Saafi-Saafi title \"minsin yakak\" (T2 p.13–15), the words Tome 1 uses for the dictée à " +
      "l'adulte. Step 6 targets words (holaaɗi, ros, nungi, neɓsuu) that are not in the dictated text (\"Yaay, ŋ " +
      "adkiɗ !\"). T2 p.38 (week 16) titles the session in Wolof (\"Mbindum mbooloo\").",
  },
};
// Misprints in an edition's pages that the converter keeps as printed (a wrong heading, a
// heading printed late or not at all), for the experts. Printed in the report only when an
// edition has some.
export const EDITION_PAGE_NOTES = {
  // From a review of the Seereer graph's structure against the guide (2026-12-09).
  sereer: [
    "T1 p.39 (week 2 Jour 2) prints a \"Graphisme Séance 2\" heading with nothing under it; no session is made for it.",
    "T1 p.81–82 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's " +
      "Compréhension à l'audition (L1); it is kept under its printed title.",
    "T1 p.117: the objectif spécifique's example is Wolof (\"Fan la … nekk ? Ana … ?\"), kept as printed.",
    "T2 p.28 (week 15 Jour 4) and p.64 (week 18 Jour 2) are headed \"Langage L1\" but hold a Langage L2 " +
      "session (Phonétique préventive L2, Vocabulaire L2, the Langage L2 démarche).",
    "T2 p.62–63 (week 18 Jour 1): the \"Lecture L1 Séance 3\" heading is printed after the presentation of " +
      "the letter c, so that activity sits inside the Langage L1 session above it and is not aligned to the " +
      "letter objective.",
  ],
  // From the 2026-12-09 reviews of the four new editions.
  soninke: [
    "T1 p.52 (week 3 Jour 2): the remediation's Chanson de l'alphabet prints week 2's letters (f g h i j).",
    "T1 p.93 (week 6 Jour 2): the remediation's \"Chanson de l'alphabet\" step prints \"[Comptine du jour…]\".",
    "T1 p.82–83 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's Compréhension " +
      "à l'audition (L1); it is kept under its printed title.",
    "T1 p.164 (week 11 Jour 1) is headed \"Dictée à l'adulte L1\" but refers back to \"production individuelle (voir fiche)\".",
    "T2 p.40 (week 16 Jour 2): the remediation is printed \"Activité Remédiation systématique…\" (no colon) under a " +
      "bare \"Lecture L1\" heading, so it is not linked; the Récitation L2 after it is headed \"Activité : Écriture\".",
    "T2 p.43 (week 16 Jour 4) prints a Langage L2 session's contents with no activity heading and no \"E suit la " +
      "démarche\", so it is not linked.",
    "T2 p.48–50 (week 17 Jour 1): the \"Lecture L1 Séance 2\" heading is missing, so the Révision and the j–jj " +
      "letter lesson sit inside the Compréhension à l'audition session.",
    "T2 p.54, p.121 and p.128 print the remediation activity with no Lecture L1 séance heading, so it sits inside " +
      "the Écriture session.",
    "T2 p.102 (week 20 Jour 4) opens on \"Langage L1/L2 … Exploitation\" referring to Langage L1, where the day's " +
      "Langage L2 Acquisition belongs; on p.104 the Langage L2 Consolidation and Exploitation have no session heading " +
      "and sit inside the Lecture L1 session.",
    "T2 p.13 and p.26 word Palier 3 differently (\"de deux phrases … en soninké et en français\" / \"d'une à deux phrases\").",
  ],
  mandinka: [
    "T1 p.82–83 (week 5 Jour 3) is headed \"Lecture L1 : Remédiation systématique\" but is the day's Compréhension " +
      "à l'audition (L1); it is kept under its printed title.",
    "T1 p.129 (week 9 Jour 2) prints the Contenus L1/L2 table above the \"Langage L2 Séance 1\" heading; the table " +
      "is kept as a session of its own, titled Langage L2.",
    "T2 p.49–50 (week 17 Jour 1): the \"Langage L1\" heading sits over the Compréhension à l'audition (L1), and the " +
      "Langage L1 Acquisition sits inside the \"Lecture L1 Séance 2\" session with the letter activities.",
    "T2 p.65 (week 18 Jour 2) is headed \"Langage L1\" but holds a Langage L2 session; the next session takes its " +
      "title from a stray line, \"Compréhension à l'audition (L2)\", but holds Révision, Dictée and Vocabulaire.",
    "T2 p.81 (week 20 Jour 1) prints no session heading over the Compréhension à l'audition (L1), so it sits inside " +
      "the Langage L1 session before it.",
    "T2 p.100–101 (week 20 Jour 4): the Langage L2 Consolidation and Exploitation are printed with no session " +
      "heading, inside the Lecture L1 session before them.",
    "T2 p.122 (week 22 Jour 1) prints no Langage L1 Exploitation session; its \"E suit la démarche\" line sits under " +
      "Construction et lecture de mots.",
    "The Production d'écrits Palier 3 is printed cut short on T2 p.12 (L1) and in full on T2 p.26 (L2): it is the same Palier.",
  ],
  balant: [
    "T1 p.146–147 (week 10 Jour 1) prints \"Activité 4 : Construction et lecture de mots\" with no Lecture L1 " +
      "heading, so it sits inside the Langage L1 Exploitation session above it and is not linked to its routine.",
    "T2 p.56 (week 17 Jour 3) and p.70 (week 18 Jour 3) head the Langage L1 session \"Fnsaante\" (the Balant name); " +
      "kept as printed.",
    "T2 p.66 (week 18 Jour 2) is headed \"Langage L1\" but holds the Langage L2 session; under the next heading a " +
      "stray \"Compréhension à l'audition (L2)\" line titles the Révision / Dictée / Vocabulaire session.",
    "Tome 2 is printed over the Wolof edition: the footer reads \"CI - Wolof\" under \"Balant\", and five Paliers " +
      "(T2 p.6, 23, 25, 95, 97) say \"en wolof (L1)\"; kept as printed.",
    "T2 p.14 prints Palier 3 of Production d'écrits cut short; T2 p.28 has the full wording.",
  ],
  saafi: [
    "T1 p.40, 48, 61 head the Langage L1 session \"woyohaaɗ\"; T2 p.55 and p.69 head it \"Waxin\" (the Wolof word). " +
      "Kept as printed.",
    "T1 p.67–68 (week 4 Jour 3): no heading separates \"Tracer des ponts\" from the Compréhension à l'audition (L1) " +
      "after it, so the Graphisme session holds the listening session.",
    "T1 p.117, 124 and 134 (week 9): the Palier 2 says \"en wolof et en français\", kept as printed.",
    "T1 p.147 (week 10 Jour 1): \"Activité 4 : Construction et lecture de mots\" has no Lecture L1 heading, so it " +
      "sits inside the Langage L1 session before it and is not linked to its routine.",
    "T1 p.197 (week 14, Intégration): the footer reads \"CI - Wolof\".",
    "T2 p.54 (week 17 Jour 2) is headed \"Lecture L1 : Remédiation ciblée\" but runs the Jour 2 remédiation " +
      "systématique sur la combinatoire.",
    "T2 p.65 (week 18 Jour 2) is headed \"Langage L1\" but holds a Langage L2 session; below it, a stray " +
      "\"Compréhension à l'audition (L2)\" line titles the session holding Révision, Dictée and Vocabulaire.",
    "T2 p.138 (week 23 Jour 2) prints the Consolidation and Exploitation headings with nothing under them; a " +
      "sentence hidden behind the heading band (\"E suit la démarche pour la lecture de petits textes\") is read " +
      "into the session's text, interleaved with the heading.",
    "Production d'écrits Palier 3 is printed in two wordings: shorter for L1 (T2 p.13), with \"relative à " +
      "l'expression de besoins, de goûts et de préférences\" for L2 (T2 p.27).",
  ],
};

// Notes that hold for every CI edition.
export const COMMON_ROUTINE_NOTES = {
  "Langage L1 – Consolidation":
    "The guide never tells it for Langage L1; the Langage L2 telling, which has the same steps, is used.",
  "Production individuelle":
    "The guide says \"(voir fiche)\": the script is on a separate sheet that is not in the guide.",
  "Dictée avec évaluation formative":
    "The later day-5 sessions under this heading say \"E suit la démarche pour dicter les mots suivants\" " +
    "and then \"E note ceux qui ont des lacunes\". They are linked to this routine by their heading, not to " +
    "Dictée de mots by the phrase.",
  "Récitation L1 and L2":
    "Each is told by a whole session, which opens on that lesson's header (Palier, objectives, the poem, the book " +
    "page). The routine keeps only the teaching methods and materials from it; each poem's objective stays " +
    "with its own session. Its steps still quote that first poem (its text, its picture, its questions) as " +
    "the worked example, which a generator should replace with the session's own poem.",
};

// How the report explains the sessions linked by title rather than by "E suit la démarche".
export const WRITTEN_OUT_AGAIN =
  "Some sessions write a routine's activity out again instead of referring back: at the start of " +
  "each period (weeks 9, 15 and 20, with that period's letters), and lists the comptine steps every " +
  "week of weeks 2–7.";
