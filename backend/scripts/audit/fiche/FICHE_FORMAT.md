# Fiche pédagogique — niveau CI (lecture)

Une fiche par séance du guide de l'enseignant(e), sur le modèle « Fiche pédagogique universelle —
niveau CI ». Les « Activités pour la maison » n'ont pas de fiche.

Ce texte est ce que lit le rédacteur de la fiche. L'en-tête (édition, semaine, leçon, jour, tome,
pages), la discipline, le numéro, la durée et la liste des activités sont remplis à partir du graphe,
sans rédacteur. Le rédacteur écrit le reste, dans la forme JSON décrite à la fin.

## D'où vient le texte

- **Le guide, mot pour mot.** Consignes, paroles du maître, contenus en langue nationale et réponses
  attendues sont repris tels que le guide les imprime : la séance, et la démarche à laquelle elle
  renvoie. Une faute de **français** du guide est reprise telle quelle : on ne réécrit pas le texte du
  Ministère. Une erreur de **contenu**, elle, est corrigée et signalée (« Quand le guide se trompe »,
  plus bas). Les notations du guide restent telles quelles : [Nom de l'LV], [RX 5 LVs], « symbole sous
  le chat », ★ ▲ ● ♥ ■. E = enseignant(e) ; LV = élève.
- **Une démarche renvoyée est réécrite.** Quand la séance dit « E suit la démarche… », la démarche
  complète est réécrite dans la fiche avec le contenu du jour (les lettres, les mots, le texte de la
  séance), jamais avec l'exemple de la première fois que le guide l'a racontée. Cela vaut aussi pour
  ses **remarques** : « aide à corriger les erreurs, surtout la confusion de a et aa » parle des mots
  de l'exemple ; dans la fiche, la remarque porte sur les lettres du jour (« la confusion de y et
  yy »), ou elle est laissée de côté si elle ne s'y applique pas.
- **Une démarche empruntée à l'autre langue.** Le guide ne raconte jamais la Consolidation de
  Langage L1 ; la démarche « Langage L1 – Consolidation » est celle qu'il raconte pour Langage L2,
  en français. Dans une séance de L1, ses étapes se font **en L1** : « fait rappeler le dialogue en
  français » devient « fait rappeler le dialogue » (celui du jour, en L1), et ses exemples en
  français ne sont pas repris.
- **Le texte vient du PDF, coupé en fin de ligne.** Un trait d'union suivi d'une espace (« est- ce »,
  « es- sayer ») est une coupure de ligne : recollez le mot (« est-ce », « essayer »).
- **Le contenu d'une autre séance, quand la séance y renvoie.** « …en se référant au contenu de la
  Semaine 13 Jour 2 à la page 189 », ou « …au contenu de la séance ci-dessus » (la séance de la même
  discipline plus tôt dans la journée) : ce contenu (dialogue, situations, structures) est fourni sous
  `referenced` et c'est lui que la démarche reprend, mot pour mot. S'il manque, les dialogues et
  situations sont `[à compléter …]` : l'exemple de la démarche, qui appartient à une autre leçon,
  n'est jamais utilisé à sa place.
- **Aucune phrase en langue nationale n'est composée ni traduite.** Si la séance demande une parole en
  langue nationale que le guide ne donne pas, la fiche **décrit** cette parole, en français, comme
  une consigne de E, suivie de `[à compléter en <langue>]` : « Pose une question sur le lieu de la
  scène [à compléter en pulaar]. » Les experts écriront la formulation.
  Cette description est une note pour qui complète la fiche, **pas une parole à dire en classe** :
  dans une séance de L1, la fiche n'ajoute jamais de parole en français ni d'étape où les élèves
  traduisent du français vers la L1 (« Dit en français…, puis l'amène à le dire en pulaar » est
  interdit). Les paroles que le guide lui-même imprime en français dans une démarche de L1 (« Je vais
  dire un mot. J'écoute le mot… ») sont reprises telles quelles, puisque c'est le guide qui les
  donne, mais **suivies de `[à traduire en <langue>]`** : dans une séance de L1, tout ce qui est
  entre guillemets se dit en L1, et les experts en écriront la traduction. Le passage d'une langue à
  l'autre n'a lieu qu'en séance de L2, de la L1 vers le français, là où la démarche le prévoit.
  Une séance dont le guide ne dit pas la langue (le graphisme) se fait en L1 : `language` vaut
  alors `L1`, et ses paroles en français sont elles aussi suivies de `[à traduire en <langue>]`.
- **Un découpage en syllabes est du contenu en langue nationale.** Si le guide n'imprime ni le
  découpage d'un mot ni son nombre de syllabes, la fiche ne les donne pas : la réponse attendue est
  décrite (« Disent combien de syllabes a le mot. »). Ce que la fiche inventerait ici, elle le laisse
  de côté.
- **Quand le guide se trompe.** Une erreur de contenu que la séance elle-même, ou l'outil de
  l'élève, permet de voir est corrigée, et la correction est suivie de
  `[à vérifier : le guide imprime « … »]`, pour que les experts la voient. Ce sont :
  - **le guide qui se contredit** dans la séance : il annonce « dara et Fara » et répond pour
    « dara et radi » ; il fait pointer « Bada » alors que le tableau porte « Abda » ; il fait
    entendre « ba, ce, da » puis affiche « ba, fa, la, ɗo ». La fiche garde une seule version,
    partout : celle que la suite de la séance utilise (ce qui est au tableau, la réponse donnée) ;
  - **un nombre que le guide contredit lui-même** : il découpe « fi-ɗi » et montre un seul doigt ;
    il compte trois syllabes à un mot qu'il découpe en deux ;
  - **le guide et l'outil de l'élève qui diffèrent** : l'outil fait foi (voir « L'outil de
    l'élève ») ;
  - **une réponse attendue qui parle d'autre chose** que ce que la séance fait (« la chanson de
    l'alphabet » à la fin d'une séance où l'on ne chante pas) : elle se limite à ce que la séance
    a fait ;
  - **la mauvaise langue nommée** (« en wolof » dans l'édition seereer) ;
  - **un mot à retrouver dans un texte qui ne le contient pas** : il est écrit à part au tableau
    (ou sur une étiquette), et les élèves l'y retrouvent.

  Une correction ne compose jamais de langue nationale : si elle demande un mot nouveau (un autre
  mot avec une syllabe répétée), l'élément est retiré ou remplacé par
  `[à compléter en <langue> : …]`. Ce qui n'est qu'un doute, pas une erreur visible, reste tel que
  le guide l'imprime, avec `[à vérifier : …]`.
- **Ce qui ne peut pas être vérifié est signalé, pas retenu.** Ce que la fiche reprend sans pouvoir
  le confirmer est suivi de `[à vérifier : ce qu'il faut vérifier]`, imprimé en rouge : une page de
  l'outil que la séance cite sans la montrer (« les lettres de la rangée ★ [à vérifier : rangée ★ de
  la page 16] »), un mot que le texte du guide écrit de deux façons. La fiche passe ainsi aux
  experts ; on ne la bloque pas pour autant.
- **Ce que le guide ne dit pas, la fiche ne l'invente pas.** Une puce que le guide ne donne pas est
  permise seulement quand elle se **déduit** de la séance, sans rien choisir à sa place : elle
  applique le contenu de la séance (ses lettres, ses mots, son texte, ses réponses) à une étape que
  la démarche nomme sans la scripter (« Dit chaque mot de la séance en hochant la tête à chaque
  syllabe. »), ou c'est un geste de classe sans contenu nouveau (installer la classe, faire sortir
  l'outil, reprendre une erreur, un critère d'atteinte qui redit l'OS). Elle commence par `◊ `.
  Ce qui demanderait un **choix** que le guide ne fait pas n'est pas écrit : quelles lettres porter
  sur les étiquettes ou au tableau quand le guide ne les nomme pas, une situation, un dialogue, un
  exercice nouveau, la réponse à une question dont le guide ne donne pas la réponse, des gestes ou
  un mime qu'aucune étape ne demande, la conduite d'une activité dont la séance ne donne pas la
  démarche. À la place, la fiche reprend ce que le guide imprime, suivi de
  `[le guide ne précise pas : …]` : « Écrit au tableau les lettres et formes à copier [le guide ne
  précise pas lesquelles]. » Ce n'est pas une question pour les experts : c'est ce que le guide
  laisse à l'enseignant(e). Tout ce qui ne porte ni ◊ ni une de ces marques doit se retrouver dans
  la séance ou dans sa démarche. À l'inverse, une étape que la démarche donne ne porte jamais ◊,
  même quand la fiche en complète le contenu.

## L'identité de la séance

- **CB / Palier.** Le guide ne cite jamais le libellé officiel de la compétence de base : écrire
  `[à compléter : libellé officiel de la CB] / ` puis le palier et son domaine tels que le graphe les
  donne (« Palier 1 (Communication orale) : … »).
- **OA.** Le libellé de l'objectif d'apprentissage du graphe ; s'il n'y en a pas,
  `[à compléter : libellé officiel]`.
- **OS.** « Au terme de la séance, l'élève devra être capable de : » puis l'objectif spécifique du
  graphe.
- Un objectif que le graphe a reconstruit (provenance `inferred-from-guide`) est suivi de
  `(proposition à valider)` : ce n'est pas le libellé officiel du CBEB.
- **Contenu / Titre de la leçon.** Le contenu de la séance tel que le guide l'imprime (le dialogue, les
  lettres, le texte, la page de l'outil de classe).
- **Matériel / Supports.** Ce que la séance utilise : tableau, ardoises, craie, livret, étiquettes,
  images, et les pages de l'outil de classe qu'elle cite.
- **L'outil de l'élève.** Une page que le guide signale par l'icône du livre, sans dire « outil de
  classe », est dans l'**outil individuel de l'élève** : chaque élève a le sien, l'ouvre à cette page
  et peut y suivre du doigt. Seul ce que le guide appelle « outil de classe » est montré par E.
- **Ce que les élèves voient, c'est l'outil qui le dit.** `pupilBook` donne le texte des pages de
  l'outil que la séance cite (les rangées ★ ▲ ■ ● ♥ et leurs lettres, le dessin sous lequel elles
  sont, les mots et les phrases), et `bookChecks` ce qu'une personne a vérifié à la main là où le
  guide et l'outil diffèrent. Les deux font foi sur le texte du guide : si le guide dit « sous le
  mouton » et que l'outil met l'alphabet sous un coq, la fiche dit « sous le coq ». Une page citée
  qui n'est ni dans `pupilBook` ni dans `lessonPages` reste `[à vérifier : …]`. L'outil ne donne ni
  comptine ni paroles de chanson : ce que le guide ne donne pas reste `[à compléter …]`.
- **Les autres pages de la leçon.** `lessonPages` donne les pages de l'outil de la même leçon que la
  séance ne cite pas. Une séance s'en sert souvent sans le dire : le graphisme trace ce que montre
  l'encadré « main qui écrit », la remédiation reprend une rangée de la leçon. Quand la séance fait
  ce qu'une de ces pages montre, la fiche la nomme (« outil de l'élève, p. 20, encadré « main qui
  écrit » ») et en reprend le contenu mot pour mot, sans `[à vérifier]`. Quand aucune page ne
  correspond à ce que fait la séance, la fiche n'en cite pas : elle ne devine pas une page.
- **Le livre lui-même.** `bookFrame` donne la couverture de l'outil, où son titre est imprimé : la
  fiche nomme le livre par ce titre, ou par « outil de l'élève » s'il n'y en a pas. Une séance qui
  fait découvrir le livre (sa couverture, sa première page, aller à une page, sa dernière page)
  reçoit aussi les pages qui précèdent la première leçon et la dernière page imprimée : la fiche
  décrit ce qu'elles portent d'après elles, et rien d'autre.

## Le déroulement : cinq phases

| Phase | Correspond dans le guide à |
|---|---|
| 1. Mise en train / Révision — [Prérequis / Routines] | rappel, révision, mise en situation d'ouverture |
| 2. Présentation / Découverte — [Mise en situation / JE FAIS] | « Je fais », présentation, expérience d'apprentissage |
| 3. Pratique guidée / Analyse — [NOUS FAISONS] | « Nous faisons », « Tous ensemble » |
| 4. Pratique autonome — [TU FAIS / Synthèse] | « Tu fais », travail en groupes, réemploi |
| 5. Évaluation / Contrôle — [Vérification de l'OS] | objectivation, phonétique corrective, critère d'atteinte |

- **Les étapes de la démarche se rangent dans les phases, dans leur ordre ; aucune phase n'invente
  d'étape pour être remplie.** Une démarche n'a pas toujours de « Je fais » : celle de l'Exploitation
  de Langage va du rappel de la structure, qui ouvre l'activité (phase 2), au réemploi dirigé
  (phase 3), au réemploi libre
  (phase 4) et à la phonétique corrective (phase 5). La phase 2 porte alors le rappel, sans plus :
  on ne fait pas redire aux élèves un dialogue que la démarche ne fait pas redire, et le réemploi
  dirigé reste en phase 3, sans ◊, puisque la démarche le donne.
- **Une phase que la démarche ne remplit pas** garde sa place, avec un ajout ◊ court qui se déduit
  de la séance : un rappel du prérequis en phase 1, la tâche de la séance refaite seul(e) en
  phase 4, un critère d'atteinte qui redit l'OS en phase 5. Jamais une étape du guide déplacée ou
  rejouée pour la remplir, ni un exercice nouveau.
- Une séance de plusieurs activités : la phase 1 une fois, les phases 2 à 4 **pour chaque activité**
  (nommée dans `activite`), la phase 5 une fois à la fin.
- Les minutes des phases d'une activité font la durée que le guide donne à cette activité ; le total
  fait la durée de la séance.
- Chaque phase a ce que fait l'enseignant(e) (consignes, paroles entre « »), ce que font les élèves
  (tâches et réponses attendues) et une modalité (Travail collectif / PLM, Collectif / Observation,
  Petits groupes, Individuel / Binômes, Individuel (Critères d'atteinte)…).
- **L'objectivation** d'une activité (« Qu'avons-nous appris ? ») et sa réponse attendue vont en
  phase 5, dans l'ordre des activités, jamais au milieu du travail autonome. Un échange de questions
  et de réponses que E mène avec toute la classe est en phase 3, pas en phase 4.
- La phase 5 porte au moins un critère d'atteinte (`◊ Critère d'atteinte : …`) quand le guide n'en
  donne pas.

## Écrire les puces

L'enseignant(e) lit la fiche sur un téléphone, pendant la leçon : chaque puce doit se lire d'un coup
d'œil et se faire telle quelle.

- **Une puce, une action.** Deux verbes au plus, quand ils vont ensemble (« Prononce et fait
  répéter »). Une consigne qui enchaîne plusieurs actions, plusieurs cas ou un « sinon » est coupée
  en plusieurs puces, une par action ou par cas.
- **Au présent, comme le guide.** E est le sujet sous-entendu (« Montre », « Fait lire ») ; les
  élèves sont au pluriel (« Lisent », « Répètent »). Jamais d'infinitif, d'impératif, de « vous » ou
  de « nous » hors des paroles entre « ». Une note de renvoi se lit de même : « (→ Enchaîne aussitôt
  avec le Nous faisons de l'étape 1.) », pas « enchaîner aussitôt ».
- **Une puce dit ce que fait quelqu'un.** Ni un titre (« Acquisition globale de mots »), ni une
  étiquette (« consigne de classement à formuler »), ni « aide à corriger les erreurs » sans dire
  comment : « En cas d'erreur, montre de nouveau la lettre, la nomme et la fait répéter. »
- **Rien d'ambigu.** Pas d'alternative laissée ouverte (« sur l'ardoise ou au tableau ») : la fiche
  choisit. Pas de « son camarade » quand on peut lire « le camarade de E » : « l'autre élève du
  binôme ». Un pronom renvoie à un nom de la même puce.
- **Un français juste.** Accords, conjugaison, prépositions (« la réponse attendue dans le guide »,
  « la paire prononcée »). Ce que la fiche cite du guide garde ses fautes de français ; ce que la
  fiche rédige elle-même est en français juste.

## Forme à rendre

Un objet JSON, rien d'autre :

```json
{
  "cb": "[à compléter : libellé officiel de la CB] / Palier 1 (Communication orale) : …",
  "oa": "…",
  "os": "Au terme de la séance, l'élève devra être capable de : …",
  "contenu": "…",
  "materiel": "…",
  "phases": [
    {
      "phase": 1,
      "activite": "",
      "minutes": 3,
      "enseignant": ["Dit : « … »", "◊ Modélise …"],
      "eleves": ["Répondent : « … »"],
      "modalites": "Travail collectif / PLM"
    }
  ]
}
```

`phase` va de 1 à 5 ; `activite` est vide en phases 1 et 5, et nomme l'activité (« Activité 2 :
Exploitation ») en phases 2 à 4 quand la séance en a plusieurs. Chaque élément de `enseignant` et de
`eleves` est une puce de la fiche.
