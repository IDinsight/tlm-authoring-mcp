/*
 * SEED — CI reading standards reconstructed from the teacher's guide.
 *
 * The guide (Guide de l'enseignant(e) CI – Balant, MEN 2023) quotes the CBEB for
 * its Langage, Récitation and Production d'écrits sessions, never for its reading
 * and writing sessions. These are our reconstruction of the missing ones: written
 * from what the sessions make pupils do, for experts to confirm or reword. Every
 * node built from this file carries `metadata.provenance: "inferred-from-guide"`.
 * If the official "Guide du CBEB, étape 1, niveau 1" turns up, reword in place:
 * ids derive from `key`, so every session keeps its alignment.
 *
 * Same shape as the Wolof edition's file; what differs is the letters each
 * period teaches (Balant's own alphabet and order, read off the guide's "Présenter …"
 * steps), so Paliers 2–4 are worded anew. The letters are as printed, ŧ and ƃ included.
 *
 * Why one Palier per period: the quoted Paliers change at weeks 1, 9, 15 and 20,
 * the weeks right after each integration week (8, 14, 19, 24). The reading
 * sessions change at the same weeks, so Palier N here is period N.
 *
 * `sessions` says which sessions teach an objective: `discipline` is matched
 * against the session's title, `activity` against its activity titles. A session
 * may teach several objectives (a Lecture L1 session often has révision, dictée
 * and vocabulaire). Used by scripts/convert-reading-guide.mjs --inferred.
 * See docs/design-notes/ci-reading-from-guide.md.
 */

const READING = "^Lecture L[12]|^Compréhension";

// The four kinds of reading work that recur from week 9 on, worded per period
// below through `letters`.
const decodingObjectives = (period, letters) => [
  {
    key: `p${period}-letters`,
    statement: `Identifier, lire et écrire les lettres ${letters} et associer chacune au son qu'elle transcrit.`,
    sessions: { discipline: READING, activity: "nouvelles lettres|tableaux de lettres" },
  },
  {
    key: `p${period}-combine`,
    statement: "Combiner les lettres apprises pour construire et lire des syllabes et des mots décodables.",
    sessions: { discipline: READING, activity: "construction et lecture de mots?|remédiation systématique" },
  },
  {
    key: `p${period}-dictation`,
    statement: "Écrire sous dictée des lettres, des syllabes et des mots formés avec les lettres apprises.",
    sessions: { discipline: READING, activity: "dictée" },
  },
  {
    key: `p${period}-vocabulary`,
    statement: "Lire des mots nouveaux, en donner le sens et les employer dans une phrase.",
    sessions: { discipline: READING, activity: "vocabulaire" },
  },
  {
    key: `p${period}-texts`,
    statement: "Lire à haute voix un petit texte décodable, vérifier ses prédictions et répondre à des questions de compréhension.",
    sessions: { discipline: READING, activity: "petits textes|^lecture$" },
  },
  {
    key: `p${period}-fluency`,
    statement: "Lire un petit texte à haute voix avec fluidité et expressivité, en respectant la ponctuation.",
    sessions: { discipline: READING, activity: "fluidité" },
  },
  {
    key: `p${period}-handwriting`,
    statement: `Écrire en cursive les lettres ${letters}, puis des mots et une phrase courte qui les contiennent.`,
    sessions: { discipline: "^Écriture", activity: "" },
  },
];

const listeningObjective = (period) => ({
  key: `p${period}-listening`,
  statement:
    "Comprendre un texte lu par l'enseignant, en langue nationale (L1) et en français (L2) : découvrir le vocabulaire, lire l'image, répondre à des questions et reformuler.",
  sessions: { discipline: "", activity: "compréhension à l'audition" },
});

export default {
  strand: "Communication écrite – Lecture-écriture",

  paliers: [
    {
      number: 1,
      weeks: [1, 7],
      statement:
        "Intégrer la connaissance des lettres de l'alphabet, la conscience des sons du langage et les gestes de base de l'écriture dans des situations d'entrée dans l'écrit en langue nationale (L1).",
      objectives: [
        {
          key: "p1-alphabet",
          statement: "Reconnaître, nommer et chanter les lettres de l'alphabet, en minuscule et en majuscule.",
          sessions: {
            discipline: READING,
            // Remédiation systématique in weeks 1–7 reworks the alphabet and the syllables.
            activity: "alphabet|nouvelles lettres|révision des lettres|chanter des lettres|remédiation systématique",
          },
        },
        {
          key: "p1-letters-in-names",
          statement: "Retrouver les lettres apprises dans son prénom et dans des mots familiers.",
          sessions: { discipline: READING, activity: "identification de lettres" },
        },
        {
          key: "p1-phonology",
          statement:
            "Repérer, compter, comparer et supprimer les syllabes d'un mot entendu, et chanter des comptines pour jouer avec les sons.",
          sessions: {
            discipline: READING,
            activity: "syllabes|phonologiques|comptines|composantes sonores|remédiation systématique",
          },
        },
        {
          key: "p1-class-book",
          statement: "Se repérer dans l'outil de classe : première et dernière page, aller à une page donnée.",
          sessions: { discipline: READING, activity: "outil de classe|monde de l'écrit" },
        },
        {
          key: "p1-graphism",
          statement:
            "Tenir correctement l'outil scripteur, tracer les lignes et formes de base (points, ronds, droites, obliques, courbes, boucles, cannes, ponts) et copier son prénom.",
          sessions: { discipline: "^Graphisme", activity: "" },
        },
        listeningObjective(1),
      ],
    },
    {
      number: 2,
      weeks: [9, 13],
      statement:
        "Intégrer les correspondances entre lettres et sons des voyelles brèves et longues (dont í) et de premières consonnes simples et géminées, et la combinatoire, dans des situations de lecture et d'écriture de syllabes, de mots et de phrases simples en langue nationale (L1).",
      objectives: [...decodingObjectives(2, "i/ii, a/aa, l/ll, b, n/nn, e/ee, m/mm, u/uu, s, o/oo, g/gg, t et í/íi"), listeningObjective(2)],
    },
    {
      number: 3,
      weeks: [15, 18],
      statement:
        "Intégrer les correspondances entre lettres et sons des voyelles ú, ó et é, de nouvelles consonnes, dont ŧ et ŋ, et des consonnes prénasalisées nt, nd et mb, et la combinatoire, dans des situations de lecture et d'écriture de mots, de phrases et de petits textes en langue nationale (L1).",
      objectives: [...decodingObjectives(3, "f, r/rr, h, y, d, ú/úu, w, ŋ, nt, j, nd, ó/óo, ŧ, ñ, mb et é/ée"), listeningObjective(3)],
    },
    {
      number: 4,
      weeks: [20, 23],
      statement:
        "Intégrer les correspondances entre lettres et sons de ƃ et des consonnes prénasalisées (ng, nh, nw, nf, nŧ, nŋ, nɓ, nr, nj, nñ), dans des situations de lecture fluide et de compréhension de petits textes en langue nationale (L1).",
      objectives: [...decodingObjectives(4, "ƃ, ng, nh, nw, nf, nŧ, nŋ, nɓ, nr, nj et nñ"), listeningObjective(4)],
    },
  ],

  // Sessions that work on the whole period rather than one objective (review with
  // formative assessment, targeted remediation, homework) align to its Palier.
  alignToPalier: [
    { discipline: READING, activity: "^révision|remédiation ciblée" },
    { discipline: "^Activités pour la maison", activity: "" },
  ],

  // Langage, Récitation and Production d'écrits do have quoted standards, but only
  // on the lesson that opens a new objective. The lessons that follow work on the
  // same objective, so they align to the last quoted learning objective of their
  // kind within the period.
  carryForward: ["Langage", "Poésie", "Production d'écrits"],
};
