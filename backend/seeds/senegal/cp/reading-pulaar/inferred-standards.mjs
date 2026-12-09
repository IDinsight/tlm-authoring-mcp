/*
 * SEED — CP reading standards reconstructed from the teacher's guide.
 *
 * The guide (Guide de l'enseignant(e) CP – Pulaar, MEN) quotes the CBEB for its
 * Langage, Récitation and Production d'écrits sessions, never for its reading and
 * writing sessions. These are our reconstruction of the missing ones: written from
 * what the sessions make pupils do, for experts to confirm or reword. Every node
 * built from this file carries `metadata.provenance: "inferred-from-guide"`. If the
 * official "Guide du CBEB, étape 1, niveau 2" turns up, reword in place: ids derive
 * from `key`, so every session keeps its alignment.
 *
 * Why one Palier per period: the quoted Paliers (5 to 8, continuing the CI's 1 to 4)
 * change at weeks 1, 10, 15 and 21, the weeks right after each integration week
 * (9, 14, 20, 24). The guide tells its reading methods in full again at those same
 * weeks, so Palier N here is period N − 4.
 *
 * The statements name no edition: they say "langue nationale (L1)" and list only
 * French letters, so the other CP editions can reuse them word for word and share
 * the standard when their graphs are merged.
 *
 * `sessions` says which sessions teach an objective: `discipline` is matched
 * against the session's title, `activity` against its activity titles. A session
 * may teach several objectives. Used by scripts/convert-reading-guide.mjs --inferred.
 * See docs/design-notes/ci-reading-from-guide.md.
 */

const L1 = "^Lecture L1(?!\\s*/)";
const L2 = "^Lecture L2";
const READING = "^Lecture L[12]";
const WRITING = "^[ÉE]criture";

// "Apprentissage de nouvelles lettres", as the editions also misprint it: "nouvellse
// lettres", "nouvelle lettre", "Apprentissage de lettres ou groupes de lettres".
const LEARNING_NEW_LETTERS = "nouvel\\w* lettres?|apprentissage de (lettres|groupes)";

const listeningObjective = (period) => ({
  key: `cp-p${period}-listening`,
  statement:
    "Comprendre un texte lu par l'enseignant, en langue nationale (L1) et en français (L2) : découvrir le vocabulaire, lire l'image, répondre à des questions et reformuler.",
  sessions: { discipline: READING, activity: "compréhension [àa] l.audition" },
});

const fluencyObjective = (period) => ({
  key: `cp-p${period}-fluency`,
  statement: "Lire un petit texte à haute voix avec fluidité et expressivité, en respectant la ponctuation.",
  sessions: { discipline: READING, activity: "fluidité" },
});

const handwritingObjective = (period, what) => ({
  key: `cp-p${period}-handwriting`,
  statement: `Écrire en cursive ${what}, puis des mots et une phrase courte qui les contiennent.`,
  sessions: { discipline: WRITING, activity: "" },
});

// From week 10 on, every period works the same way on a new set of French letters:
// a text studied in L1, letters and groups of letters learnt in French (L2).
const textStudyObjectives = (period, frenchLetters) => [
  {
    key: `cp-p${period}-l1-text-study`,
    statement:
      "Étudier un texte en langue nationale (L1) : définir et employer ses mots nouveaux, émettre des hypothèses à partir du titre et de l'image, le lire et répondre à des questions de compréhension.",
    sessions: { discipline: L1, activity: "[ée]tude (de )?texte" },
  },
  {
    key: `cp-p${period}-l1-strategy`,
    statement:
      "Reconnaître et employer une stratégie de lecture (se donner une intention de lecture, activer ses connaissances sur le thème, faire des prédictions) pour comprendre un texte.",
    sessions: { discipline: L1, activity: "consolidation de la strat" },
  },
  {
    key: `cp-p${period}-l1-vocabulary`,
    statement:
      "Découvrir une notion de vocabulaire en langue nationale (L1), comme les mots d'une même catégorie, et l'employer dans des phrases.",
    sessions: { discipline: "^Lecture L1", activity: "voc\\w*bulaire" },
  },
  {
    key: `cp-p${period}-l1-dictation`,
    statement: "Écrire sous dictée des phrases en langue nationale (L1).",
    sessions: { discipline: L1, activity: "dict[ée]" },
  },
  {
    key: `cp-p${period}-l2-letters`,
    statement: `Identifier, lire et écrire les lettres et groupes de lettres du français ${frenchLetters}, associer chacun au son qu'il transcrit et construire avec eux des syllabes et des mots.`,
    sessions: { discipline: L2, activity: LEARNING_NEW_LETTERS },
  },
  {
    key: `cp-p${period}-l2-vocabulary`,
    statement: "Lire des mots nouveaux en français (L2), en donner le sens et les employer dans une phrase.",
    sessions: { discipline: L2, activity: "voc\\w*bulaire" },
  },
  {
    key: `cp-p${period}-l2-dictation`,
    statement: "Écrire sous dictée des syllabes, des mots et des phrases en français (L2) formés avec les lettres apprises.",
    sessions: { discipline: L2, activity: "dict[ée]" },
  },
  {
    key: `cp-p${period}-l2-texts`,
    statement:
      "Lire à haute voix un petit texte en français (L2), vérifier ses hypothèses et répondre à des questions de compréhension.",
    sessions: { discipline: L2, activity: "petits? textes?|[ée]tude (de )?texte" },
  },
  fluencyObjective(period),
  handwritingObjective(period, `les lettres et groupes de lettres ${frenchLetters}`),
  listeningObjective(period),
];

export default {
  strand: "Communication écrite – Lecture-écriture",

  paliers: [
    {
      number: 5,
      weeks: [1, 8],
      statement:
        "Intégrer les correspondances entre lettres et sons apprises au CI, la combinatoire et la lecture de petits textes en langue nationale (L1), et les transférer au français (L2) dans des situations de lecture et d'écriture de syllabes, de mots et de phrases simples.",
      objectives: [
        {
          key: "cp-p5-l1-letters",
          statement:
            "Revoir les lettres de la langue nationale (L1) apprises au CI : les identifier, les nommer, associer chacune au son qu'elle transcrit et les combiner en syllabes et en mots.",
          sessions: { discipline: L1, activity: "réapprentissage|révision des lettres|^révision\\.?$" },
        },
        {
          key: "cp-p5-l1-texts",
          statement:
            "Lire à haute voix un petit texte décodable en langue nationale (L1), vérifier ses prédictions et répondre à des questions de compréhension.",
          sessions: { discipline: L1, activity: "petits? textes?" },
        },
        {
          key: "cp-p5-l1-dictation",
          statement: "Écrire sous dictée des mots et des phrases en langue nationale (L1) formés avec les lettres revues.",
          sessions: { discipline: L1, activity: "dict[ée]" },
        },
        {
          key: "cp-p5-l2-alphabet",
          statement: "Reconnaître, nommer et chanter les lettres de l'alphabet français.",
          sessions: { discipline: L2, activity: "alphabet" },
        },
        {
          key: "cp-p5-l2-phonology",
          statement: "Dénombrer, localiser et remplacer les syllabes et les sons d'un mot entendu en français (L2).",
          sessions: { discipline: L2, activity: "conscience phonologique|localiser un son" },
        },
        {
          key: "cp-p5-l2-sight-words",
          statement: "Reconnaître globalement des mots fréquents du français (L2), les lire et les employer dans une phrase.",
          sessions: { discipline: L2, activity: "acquisition globale" },
        },
        {
          key: "cp-p5-l2-letters",
          statement:
            "Transférer au français (L2) les lettres déjà apprises en langue nationale : les identifier, les nommer, associer chacune au son qu'elle transcrit en français et construire avec elles des syllabes et des mots.",
          sessions: { discipline: L2, activity: `${LEARNING_NEW_LETTERS}|^révision des lettres` },
        },
        {
          key: "cp-p5-l2-dictation",
          statement: "Écrire sous dictée des lettres, des syllabes et des mots français (L2) formés avec les lettres apprises.",
          sessions: { discipline: L2, activity: "dict[ée]" },
        },
        {
          key: "cp-p5-l2-texts",
          statement:
            "Lire à haute voix un petit texte décodable en français (L2), vérifier ses prédictions et répondre à des questions de compréhension.",
          sessions: { discipline: L2, activity: "petits? textes?" },
        },
        fluencyObjective(5),
        handwritingObjective(5, "les lettres du français apprises"),
        listeningObjective(5),
      ],
    },
    {
      number: 6,
      weeks: [10, 13],
      statement:
        "Intégrer des stratégies de compréhension de textes en langue nationale (L1) et les correspondances entre sons et graphies du français (voyelles nasales, groupes de lettres) dans des situations de lecture et d'écriture de mots, de phrases et de petits textes.",
      objectives: textStudyObjectives(6, "g, an/am, en/em, v, on/om, c/ç, oi, ch, in/im, ien, ain/ein, eu, eur/euse, ieu/ieur"),
    },
    {
      number: 7,
      weeks: [15, 19],
      statement:
        "Intégrer des stratégies de compréhension de textes en langue nationale (L1) et les correspondances entre sons et graphies du français (finales, doubles consonnes, consonnes groupées) dans des situations de lecture et d'écriture de phrases et de petits textes.",
      objectives: textStudyObjectives(
        7,
        "z, er, es, ez, elle, ette, esse, erre, br, pr, gr, tr, cr, fr, vr, dr, st, sc, sp, onne, omme, tion, oin, ph, th, ier, iez, gl, oy, ay, uy",
      ),
    },
    {
      number: 8,
      weeks: [21, 23],
      statement:
        "Intégrer des stratégies de compréhension de textes en langue nationale (L1) et les graphies complexes du français dans des situations de lecture fluide et de compréhension de petits textes.",
      objectives: textStudyObjectives(8, "eil/eille, aï, oï, ille, enne, ail/aille, œu, ouil/ouille, euil/euille"),
    },
  ],

  // Sessions that work on the whole period rather than one objective (weekly review
  // with formative assessment, remediation, homework) align to its Palier.
  alignToPalier: [
    { discipline: READING, activity: "révision hebdomadaire|évaluation formative|rem[ée]diation" },
    { discipline: "^Activités pour la maison", activity: "" },
  ],

  // Langage, Récitation and Production d'écrits do have quoted standards, but only
  // on the lesson that opens a new objective; the lessons that follow align to the
  // last quoted learning objective of their kind within the period.
  carryForward: ["Langage", "Poésie", "Production d'écrits"],
};
