# Fiche pédagogique — niveau CI (lecture)

Une fiche par séance du guide de l'enseignant(e), sur le modèle « Fiche pédagogique universelle —
niveau CI », dont elle garde l'en-tête et le tableau d'identité ; son déroulement suit les étapes
du guide, pas les cinq phases du modèle. Les « Activités pour la maison » n'ont pas de fiche.

Ce texte est ce que lit le rédacteur de la fiche. L'en-tête (édition, semaine, leçon, jour, tome,
pages), la discipline, le numéro, la durée et la liste des activités sont remplis à partir du graphe,
sans rédacteur. La ligne « Place dans la leçon » d'une séance de langage est ajoutée après la
rédaction, elle aussi sans rédacteur : elle dit quelle séance de la leçon c'est et où sont les autres,
et une séance ne rejoint que la leçon que le guide lui désigne (« contenu de la Semaine X Jour Y »,
« ci-dessus »). Le rédacteur écrit le reste, dans la forme
JSON décrite à la fin.

## D'où vient le texte

- **Le guide, mot pour mot.** Consignes, paroles du maître, contenus en langue nationale et réponses
  attendues sont repris tels que le guide les imprime : la séance, et la démarche à laquelle elle
  renvoie. Une faute d'**orthographe** du français (« maitre », « dedemander ») est
  corrigée sans marque ; le reste de la phrase ne change pas : on ne réécrit pas le texte du Ministère. Une erreur de **contenu**, elle, est corrigée et signalée (« Quand le guide se trompe »,
  plus bas). Les notations du guide restent telles quelles : [Nom de l'LV], [RX 5 LVs], « symbole sous
  le chat », ★ ▲ ● ♥ ■. E = enseignant(e) ; LV = élève.
- **Ce que l'inspecteur a fixé est repris tel quel.** Les formulations que l'inspecteur a validées
  lors de ses relectures, et celles de la boîte à outils de remédiation de la DEE, sont données plus
  bas (le déroulement, « Les choix laissés à l'enseignant(e) », « Les séances de remédiation ») :
  elles sont reprises mot pour mot, sans ◊ (sauf « lire dans sa tête », marquée ◊), comme le texte du guide, même quand une puce y porte
  plusieurs actions.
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
  `referenced` et c'est lui que la démarche reprend, mot pour mot. Le guide écrit aussi « …de la
  séance précédente » et « …de la première séance ». Quand le guide se trompe de page ou de semaine,
  l'entrée porte une `note` qui dit laquelle des deux a été suivie : la fiche cite la page où le
  contenu est réellement imprimé. S'il manque, les dialogues et situations sont `[à compléter …]` :
  l'exemple de la démarche, qui appartient à une autre leçon, n'est jamais utilisé à sa place.
- **Aucune phrase en langue nationale n'est composée ni traduite.** Si la séance demande une parole en
  langue nationale que le guide ne donne pas, la fiche **décrit** cette parole, en français, comme
  une consigne de E, suivie de `[à compléter en <langue>]` : « Pose une question sur le lieu de la
  scène [à compléter en pulaar]. » Les experts écriront la formulation.
  Cette description est une note pour qui complète la fiche, **pas une parole à dire en classe** :
  dans une séance de L1, la fiche n'ajoute jamais de parole en français ni d'étape où les élèves
  traduisent du français vers la L1 (« Dit en français…, puis l'amène à le dire en pulaar » est
  interdit). Les paroles que le guide lui-même imprime en français dans une démarche de L1 (« Je vais
  dire un mot. J'écoute le mot… ») sont reprises telles quelles, puisque c'est le guide qui les
  donne, **sans marque** : dans une séance de L1, tout ce qui est entre guillemets se dit en L1, et
  la fiche imprimée le dit une fois, en tête du déroulement (« Les paroles entre guillemets se
  disent en pulaar. »). N'ajoutez pas `[à traduire …]` après chaque parole. Le passage d'une langue
  à l'autre n'a lieu qu'en séance de L2, de la L1 vers le français, là où la démarche le prévoit.
  Une séance dont le guide ne dit pas la langue (le graphisme) se fait en L1 : `language` vaut
  alors `L1`, et ses paroles en français se disent elles aussi en L1.
- **Un découpage en syllabes est du contenu en langue nationale.** Si le guide n'imprime ni le
  découpage d'un mot ni son nombre de syllabes, la fiche ne les donne pas : la réponse attendue est
  décrite (« Disent combien de syllabes a le mot. »). Ce que la fiche inventerait ici, elle le laisse
  de côté.
- **Quand le guide se trompe.** Une erreur de contenu que la séance elle-même, ou l'outil de
  l'élève, permet de voir est corrigée. Une **simple coquille** dont la bonne lecture ne fait aucun
  doute (une lettre tombée, un mot doublé, une espace en trop dans un mot, « p. xx », la mauvaise
  langue ou la mauvaise édition nommée) est corrigée **sans marque** : il n'y a rien à vérifier.
  Une correction qui change ce que les élèves disent, lisent, écrivent ou répondent est suivie de
  `[à vérifier : le guide imprime « … »]`, pour que l'enseignant(e) et les experts la voient. Ce
  sont :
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
  - **un mot à retrouver dans un texte qui ne le contient pas** : voir « Un mot à retrouver qui
    n'est pas dans le texte » (la fiche met la marque, elle n'invente pas où l'écrire).

  Une correction ne compose jamais de langue nationale : si elle demande un mot nouveau (un autre
  mot avec une syllabe répétée), l'élément est retiré ou remplacé par
  `[à compléter en <langue> : …]`. Ce qui n'est qu'un doute, pas une erreur visible, reste tel que
  le guide l'imprime, avec `[à vérifier : …]` si l'enseignant(e) doit trancher (règle suivante).
- **`[à vérifier : …]` est une question pour l'enseignant(e), et seulement quand il y en a une.**
  Elle est imprimée en rouge : qui tient la fiche doit s'arrêter et vérifier avant la classe. Le
  test : **l'enseignant(e) qui tient cette fiche, l'outil de l'élève en main, a-t-il quelque chose à
  vérifier ou à trancher ?** La marque est mise seulement quand :
  - deux lectures sont possibles et la fiche a dû en choisir une (un mot que le guide écrit de deux
    façons dans ce que disent les élèves, une page de révision qui porte aussi les lettres nouvelles) ;
  - le guide et l'outil de l'élève, ou deux passages du guide, ne disent pas la même chose, et ce que
    les élèves disent, lisent, écrivent ou répondent en dépend ;
  - une étape, une liste de mots, une question ou une réponse peut ne pas convenir à cette leçon
    (prise d'une autre semaine et peut-être fausse ici) ;
  - seuls le livre imprimé, un locuteur ou l'inspecteur peuvent trancher.

  La marque n'est **jamais** mise pour :
  - une page, une rangée ou une image de l'outil que la séance cite et que la fiche n'a pas vue :
    l'enseignant(e) l'a en main. La fiche la nomme telle que le guide la donne (« les lettres de la
    rangée ★ (outil de l'élève, p. 16) »), sans marque ;
  - dire que les paroles en langue nationale n'ont pas été relues par un locuteur : des locuteurs
    relisent toute la langue nationale de toutes les fiches ;
  - dire d'où vient une démarche ou une question (une autre semaine, une autre démarche) quand cela
    ne change rien à ce qui se dit, se lit, s'écrit ou se répond en classe ;
  - redire ce que la fiche dit déjà sans doute, ou une coquille déjà corrigée (règle précédente).

  Dans le doute entre ces deux listes, la marque reste. La fiche passe ainsi aux experts ; on ne la
  bloque pas pour autant.
- **Ce que le guide ne dit pas, la fiche ne l'invente pas.** Une puce que le guide ne donne pas est
  permise seulement quand elle se **déduit** de la séance, sans rien choisir à sa place : elle
  applique le contenu de la séance (ses lettres, ses mots, son texte, ses réponses) à une étape que
  la démarche nomme sans la scripter (« Dit chaque mot de la séance en hochant la tête à chaque
  syllabe. »), ou c'est un geste de classe sans contenu nouveau (installer la classe, faire sortir
  l'outil, reprendre une erreur). Elle commence par `◊ `.
  Ce qui demanderait un **choix** que le guide ne fait pas n'est pas écrit : quelles lettres porter
  sur les étiquettes ou au tableau quand le guide ne les nomme pas, une situation, un dialogue, un
  exercice nouveau, la réponse à une question dont le guide ne donne pas la réponse, des gestes ou
  un mime qu'aucune étape ne demande, la conduite d'une activité dont la séance ne donne pas la
  démarche. À la place, la fiche reprend ce que le guide imprime, suivi de
  `[le guide ne précise pas : …]` : « Écrit au tableau les lettres et formes à copier [le guide ne
  précise pas lesquelles]. » Ce n'est pas une question pour les experts : c'est ce que le guide
  laisse à l'enseignant(e). Quand ce qui manque est un **choix de l'enseignant(e)** (des mots, des
  images, des objets, une situation, des questions), la marque est celle de « Les choix laissés à
  l'enseignant(e) », plus bas. Trois manques ne portent **pas** cette marque, parce que l'enseignant(e)
  les voit sans elle : une **réponse attendue** que le guide ne donne pas (la colonne des élèves dit
  ce qu'ils font : « Répondent à la question. »), une **modalité** que l'étape ne donne pas (la case
  reste vide) et un **matériel** que la séance ne nomme pas (il n'est pas listé). Tout ce qui ne
  porte ni ◊ ni une de ces marques doit se retrouver dans la séance ou dans sa démarche, ou dans ce que
  l'inspecteur a fixé (plus haut). À l'inverse, une étape que la démarche donne ne porte jamais ◊,
  même quand la fiche en complète le contenu.
- **Les mots de l'exemple (`exampleOnly`).** Ce sont les mots que seuls les exemples des démarches
  de la séance impriment (`routines`, `borrowed`) : « Exemple : … », « Situation 1 : … », la réponse
  que E montre (« Je dis : dans les mots dara et radi… »). L'exemple appartient à une autre leçon :
  la fiche n'emploie aucun de ces mots. Elle met à la place le contenu de cette séance, ou
  `[à compléter …]` quand la séance ne le donne pas. Un contrôle automatique renvoie au rédacteur
  une fiche qui en emploie un.
- **Ce que porte une page (`pageFacts`).** Pour chaque page de l'outil de l'élève fournie : combien
  de rangées de lettres elle imprime, et si l'une d'elles porte une majuscule. Une page sans
  majuscule (`capitals: false`) n'est jamais citée pour des majuscules. Celles que la séance fait
  chanter ou lire viennent du tableau ou d'une autre page, et la fiche dit d'où.
- **Un procédé que la séance ne nomme pas n'est pas ajouté.** Le procédé La Martinière (PLM, sur
  ardoise) n'apparaît que là où la séance ou sa démarche le demandent ; une étape orale reste orale.

## L'identité de la séance

- **CB, palier, OA, OS : le libellé officiel, mot pour mot.** Il vient des guides pédagogiques du
  MOHEBS, relevés dans `official-wording.json`. `cb` porte la compétence de base seule ;
  `palier: {"number": 1, "text": "Intégrer …"}` donne le palier, imprimé sur sa propre ligne. Le
  numéro du palier suit la semaine de la séance.
- **OA et OS.** Choisir dans le tableau du palier et de la discipline l'objectif que la séance
  travaille réellement, jamais tous ceux du palier. Plusieurs objectifs vont un par ligne (`\n`) ;
  les OS suivent « Au terme de la séance, l'élève devra être capable de : ».
- Un objectif emprunté à un autre palier, ou seulement proche de la séance, est suivi de
  `(proposition à valider)`.
- Une remédiation ciblée a son OA et son OS propres ; une systématique garde les siens : voir « Les
  séances de remédiation ».
- Un objectif que le graphe a reconstruit (provenance `inferred-from-guide`) est suivi de
  `(proposition à valider)` : ce n'est pas le libellé officiel du CBEB.
- **Contenu / Titre de la leçon.** Le contenu de la séance tel que le guide l'imprime (le dialogue, les
  lettres, le texte, la page de l'outil de classe).
  Chaque partie commence par son nom suivi de « : » (« Vocabulaire : … », « Dialogue : … »,
  « 1ère portion : … ») : la mise en page lui donne sa propre ligne. Les répliques et les vers sont
  séparés par « / ».
- **Matériel / Supports.** Ce que la séance utilise : tableau, ardoises, craie, livret, étiquettes,
  images, et les pages de l'outil de classe qu'elle cite. Ce que la séance ne nomme pas n'est ni
  listé ni marqué.
- **L'outil de l'élève.** Une page que le guide signale par l'icône du livre, sans dire « outil de
  classe », est dans l'**outil individuel de l'élève** : chaque élève a le sien, l'ouvre à cette page
  et peut y suivre du doigt. Seul ce que le guide appelle « outil de classe » est montré par E.
- **Ce que les élèves voient, c'est l'outil qui le dit.** `pupilBook` donne le texte des pages de
  l'outil que la séance cite (les rangées ★ ▲ ■ ● ♥ et leurs lettres, le dessin sous lequel elles
  sont, les mots et les phrases), et `bookChecks` ce qu'une personne a vérifié à la main là où le
  guide et l'outil diffèrent. Les deux font foi sur le texte du guide : si le guide dit « sous le
  mouton » et que l'outil met l'alphabet sous un coq, la fiche dit « sous le coq ». Une page citée
  qui n'est ni dans `pupilBook` ni dans `lessonPages` est nommée telle que le guide la donne, sans
  marque : l'enseignant(e) a l'outil en main. L'outil ne donne ni comptine ni paroles de chanson :
  ce que le guide ne donne pas reste `[à compléter …]`.
- **Une rangée se lit en entier.** Quand la démarche fait poser le doigt sur un symbole (★ ▲ ■ ● ♥),
  c'est la rangée entière qui se lit : la fiche nomme le symbole et fait lire chaque lettre de cette
  rangée. Elle reprend chaque rangée que la démarche fait lire, sans en sauter, et ne la remplace pas
  par une lettre que E choisit et nomme lui-même.
- **Ce qui se fait à la maison reste à la maison.** Ce que l'outil imprime sous le bandeau
  « Activités pour la maison » n'est ni lu ni travaillé en classe, sauf quand la séance elle-même
  y envoie la classe : si le guide fait lire « p. 78 » et que le seul texte à lire de cette page est
  sous ce bandeau, la page que le guide nomme l'emporte, et la fiche le lit en classe.
- **Les abréviations du guide ne sont pas du contenu.** « etc. », « ekn. » et leurs pareils
  ferment une liste : on ne les dicte pas, on ne les fait ni lire ni écrire.
- **Un mot à retrouver qui n'est pas dans le texte.** L'acquisition globale fait d'abord retrouver
  un mot dans le texte que E vient de lire en pointant chaque mot, puis le fait lire, mémoriser,
  « dessiner », afficher, et reconnaître par un jeu. Pour un mot de la liste que ce texte ne contient
  pas, seule la première étape est impossible : à sa place, la fiche écrit
  `[le guide ne précise pas : où montrer « … », absent du texte]`, sans inventer où l'écrire (ni
  « à part au tableau », ni une étiquette qu'elle choisirait). Les étapes suivantes de la démarche
  restent, pour ce mot comme pour les autres, avec ce mot.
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

## Le déroulement : les étapes du guide

La fiche déroule la séance **comme le guide la découpe**, une ligne par étape, dans l'ordre du
guide. Il n'y a pas de grille de phases à remplir : les lignes viennent du guide, et de lui seul.

- **Une ligne par étape du guide.** L'étape est celle que la séance ou sa démarche nomme
  (« Étape 1 : Chanson de l'alphabet », « Rappel de la structure », « Réemploi dirigé »,
  « Phonétique corrective », « Objectivation »). `etape` reprend ce nom tel que le guide
  l'imprime. Une démarche raconte la façon de conduire avec le contenu d'une autre leçon : ses
  étapes donnent les lignes, la séance donne le contenu. Quand la séance imprime elle-même ses
  étapes, ce sont les siennes.
- **Rien n'est ajouté pour remplir.** Pas de mise en train, de travail autonome, d'évaluation ni de
  critère d'atteinte que le guide ne donne pas, sauf ce que fixent les règles plus bas (les trois
  moments, lire dans sa tête, acquérir globalement des mots, le concours chronométré, « Les séances de
  remédiation »). Ce qui se déduit d'une étape (◊) va dans la ligne de
  cette étape, jamais dans une ligne à part (sauf « lire dans sa tête », plus bas).
- **L'ordre est celui du guide**, même quand un temps mené avec toute la classe vient après un
  travail en groupes : la fiche ne déplace aucune étape. L'objectivation est là où le guide la met.
- **Une activité dont la séance ne donne pas la conduite suit la dernière séance du même genre qui
  la donne** — la même activité, écrite en entier ; une séance plus ancienne n'est reprise en entier
  pour une autre activité que sur décision du relecteur. Le guide écrit un genre de séance en
  entier la première fois (« Je fais / Nous faisons / Tu fais »), puis n'imprime souvent plus que les noms de ses étapes. Cette séance plus ancienne est
  fournie sous `borrowed`, une entrée par activité (`for` : l'activité de cette séance ; `activity` :
  l'activité reprise, ou rien quand c'est la séance entière). La fiche en suit la conduite, étape par
  étape, avec le contenu de **cette** séance (ses lettres, ses mots, ses pages, ses noms d'étapes) et
  jamais celui de l'ancienne. La première ligne de l'activité se termine par le renvoi
  « (démarche : voir le guide, semaine 1, jour 3, p. 36) » (la semaine, le jour et la page du guide de
  l'entrée) : c'est un renvoi, pas un manque, et il vaut pour toutes les lignes de l'activité. Une
  démarche que le guide imprime un autre jour ne porte jamais « le guide ne précise pas : la
  conduite… » : la fiche y renvoie de la même façon. Quand la séance reprise fait
  **la même activité** (`activity` nommé), l'entrée et la sortie de sa conduite (sa mise en
  situation, son « Expérience d'apprentissage », son objectivation) viennent avec elle, à la place
  qu'elles y ont, appliquées à cette séance. Quand c'est une **autre activité** reprise en entier
  (`activity` vide), sa mise en situation et son « Expérience d'apprentissage » parlent de son
  exercice à elle (« trois élèves racontent ce qu'ils ont fait depuis ce matin ») : elles ne sont
  pas reprises ; seule l'objectivation l'est (« Qu'est-ce qu'on a appris aujourd'hui ? »). Quand l'ancienne séance a
  d'autres étapes que celle-ci, les étapes et leur ordre restent ceux de cette séance ; seule la
  **façon** de conduire est reprise (E montre, tous ensemble, puis un LV à la fois), jamais
  l'**exercice** de l'ancienne : « Aller à une page » fait chercher une page aux élèves, même si la
  séance reprise leur faisait ouvrir et fermer le livre. Une ligne reprise qui n'a de sens qu'avec
  l'exercice de l'ancienne (« Essaie avec deux à trois LVs » sans rien à essayer) n'est pas gardée
  vide : elle est retirée. Une étape que rien ne permet de conduire garde
  `[le guide ne précise pas : la conduite de l'étape]`, sauf quand `text` porte une décision du
  relecteur qui permet d'en proposer une : l'étape se conduit alors comme la fiche le propose, sous
  la marque `[proposition : le guide ne donne pas la conduite de cette étape]` en tête de l'étape
  (elle vaut pour toutes ses lignes). Sans cette décision, on ne propose rien.
- Une activité dont la séance ne donne ni démarche ni étapes et qu'aucune entrée de `borrowed` ne
  couvre : une seule ligne, nommée comme l'activité, qui porte ce que le guide imprime, suivi de
  `[le guide ne précise pas : la conduite de l'activité]`.
- Une séance de plusieurs activités : les lignes de chaque activité, dans l'ordre des activités ;
  `activite` nomme l'activité de la ligne (« Activité 2 : Exploitation – 15 min », avec la durée
  que le guide lui donne).
- **Les minutes** sont celles que le guide donne à l'étape (« Étape 1 : Chanson de l'alphabet –
  10 min »), et rien d'autre : la durée d'une activité ne se répartit pas entre ses étapes ; la mise en page
  l'imprime une seule fois, en tête de fiche, quand l'activité compte plusieurs étapes. Une
  étape sans minutes imprimées a `minutes: null`.
- Chaque ligne a ce que fait l'enseignant(e) (consignes, paroles entre « »), ce que font les élèves
  (tâches et réponses attendues) et une modalité, telle que l'étape la donne ou la laisse déduire
  (Collectif, Petits groupes, Individuel, Binômes, PLM…). Une modalité que l'étape ne donne pas et
  ne laisse pas déduire reste vide (`"modalites": ""`), sans marque. Une réponse que le guide ne
  donne pas n'est ni inventée ni marquée : la colonne des élèves dit ce qu'ils font.
- **Les trois moments, une ligne chacun.** Une étape que le guide conduit en trois temps — E montre,
  puis « Tous ensemble », puis « [Nom de l'LV] » ou « Mettez-vous en groupes » — a une ligne par
  moment : `etape` reprend le nom de l'étape suivi de « — Je fais », « — Nous faisons » ou « — Tu
  fais ». Les lignes des élèves vont avec leur moment, les minutes de l'étape sur la première ligne
  seulement, et la modalité de chaque moment vient de celle de l'étape (« Collectif » pour Nous
  faisons, « Individuel (un LV à la fois) » ou « Petits groupes (2 ou 3) » pour Tu fais). Une étape
  que les élèves font seuls (« Individuel (Tu fais) ») s'appelle « … — Tu fais ». Seuls ces repères
  du guide découpent une étape : une étape de compréhension ou de vocabulaire où E « demande aux LVs
  de … » reste une ligne.
- **Lire dans sa tête, après avoir construit à voix haute (CI).** Quand E construit une syllabe
  lettre à lettre (« d » – « o », puis « do ») ou un mot syllabe par syllabe, le guide du CP fait
  ensuite lire sans dire les sons ; celui du CI ne l'imprime pas. La fiche du CI ajoute cette suite,
  marquée ◊, après le dernier Tu fais de la construction, dans les mots du guide du CP (CP Pulaar,
  semaine 1, jour 1) : Je fais : « Maintenant, nous allons lire les syllabes. Je vais dire les sons
  dans ma tête et après, je vais lire la syllabe. » (pointe chaque lettre en silence, puis glisse le
  doigt sous la syllabe et la dit) ; Nous faisons : « Tous ensemble. … Nous allons dire les sons dans
  notre tête… » ; Tu fais : « [Nom de l'LV], dis les sons dans ta tête puis glisse ton doigt et lis
  directement les syllabes. » [RX3 LVs]. Pour un mot : « je vais dire les syllabes dans ma tête puis,
  je vais lire le mot ». Les élèves : « ◊ Disent avec E les sons dans leur tête, puis lisent chaque
  syllabe. », puis « Un LV à la fois pointe chaque lettre en silence, puis glisse son doigt sous la
  syllabe et la lit. » (pour un mot : les syllabes dans leur tête, puis chaque mot d'un trait). Le ◊
  est sur la première ligne de E et la première ligne des élèves ; il vaut pour la suite. Dans une
  séance de L1, comme les autres paroles d'une démarche, ces paroles se disent en L1. Quand les moments de l'étape sont des
  lignes à part (« … — Tu fais »), la suite est une ligne à part elle aussi, juste après le dernier
  Tu fais de l'étape : `etape` « <nom de l'étape> — lire dans sa tête », modalité « Collectif, puis
  individuel » ; c'est la seule ligne qu'une étape déduite reçoit à part. Une seule suite par étape,
  pour toutes les syllabes ou tous les mots construits. Une séance qui le fait déjà (« dans ma tête »)
  ne la reçoit pas deux fois.
- **Acquérir globalement des mots (CI).** Quand le guide ne redonne pas la conduite :
  « Pour chaque mot : fait montrer le mot dans le texte en s'aidant de l'ordre séquentiel des mots,
  le fait lire, demande aux élèves de bien le regarder et de le garder en mémoire, le fait
  « dessiner », puis l'affiche dans la classe. », puis « Fait jouer à la reconnaissance des mots
  [à compléter par l'enseignant(e) : jeu au choix] et les fait lire régulièrement, pour
  renforcement. », avec le renvoi « (démarche : voir le guide, semaine 1, jour 5, p. 32) » (p. 33 en
  seereer et en wolof). Les élèves : « Pour chaque mot : le montrent dans le texte, le lisent, le
  regardent bien et essaient de le garder en mémoire, puis le « dessinent ». » et « Jouent à
  reconnaître les mots. »
- **Le concours de lecture chronométré (CP)** se conduit ainsi, comme l'inspecteur l'a décrit : « Organise un
  concours de lecture à haute voix chronométré entre 3 LVs : montre à chaque LV un texte court avec
  des mots familiers (par exemple le texte du jour). » ; « Pendant 60 secondes, chaque LV lit le texte
  à haute voix ; compte les mots correctement lus. » ; « Niveau de réussite : % de mots correctement
  lus dans les 60 secondes. » ; « Seuil de performance au CP : 25 mots correctement lus par minute. »
  Le jour 5, qui relit les textes de la semaine, la parenthèse « (par exemple le texte du jour) »
  n'est pas mise. Les élèves : « Trois LVs, l'un après l'autre, lisent le texte à haute voix pendant
  60 secondes. » Au matériel, ce qui sert à chronométrer est suivi de « (la plupart des enseignants
  utilisent leur téléphone) », à la place de `[le guide ne précise pas : lequel]`.
- **Un mot à pointer que le guide ne situe pas (CP)** : c'est le mot cité dans les contenus de la
  séance ; la marque `[le guide ne précise pas : où le mot est montré …]` devient « (mot cité dans les
  contenus de la séance ; outil de l'élève, p. 28) », la page quand elle est connue.

## Les choix laissés à l'enseignant(e)

Relectures de l'inspecteur, décembre 2026 : là où le guide ne nomme pas ce qu'il faut prendre, c'est
l'enseignant(e) qui choisit, selon sa classe. La fiche le dit, et garde des lignes pour l'écrire : ce
n'est ni un manque de la fiche ni une question pour les experts.

- **Des mots, des images, des objets, une démonstration, une chanson ou une comptine, une situation,
  des questions** que le guide laisse au choix (il ne les nomme pas, et ce n'est pas le contenu d'une
  autre séance à laquelle il renvoie, qui suit « Le contenu d'une autre séance ») : `[à compléter par l'enseignant(e) : au choix, selon le niveau de la classe et les
  réalités locales]`, à la place de `[le guide ne précise pas : lesquels]`. Ce qui appartient à la
  leçon n'est pas un choix : les lettres à copier, les mots décodables, une page ou un support que la
  séance nomme.
- **Le sens de certains mots** d'un texte, quand le guide ne dit pas lesquels : `[à compléter par
  l'enseignant(e) : les mots qui peuvent gêner la compréhension du texte]`.
- **Dans une récitation, les questions de compréhension** que le guide n'imprime pas :
  `[à compléter par l'enseignant(e), en <langue de la séance> : au choix, selon le niveau de la classe
  et les réalités locales]` (« en français » dans une récitation de L2). Ailleurs, une parole en
  langue nationale que le guide ne donne pas suit « Aucune phrase en langue nationale n'est composée
  ni traduite ». Les questions et réponses que le guide imprime restent ; une ligne qui ne pose
  pas de question (« dire ce qu'ils voient dans l'image ») garde sa marque.
- **Une récitation : les mots connus et inconnus.** « Demande aux élèves de dire les mots du poème
  qu'ils connaissent. », puis « Demande aux élèves de dire les mots qu'ils ne connaissent pas, puis
  explique ceux qu'il/elle juge utiles, selon le niveau des élèves et le contexte local. » ; les
  élèves : « Disent les mots du poème qu'ils connaissent. », « Disent les mots qu'ils ne connaissent
  pas et écoutent l'explication de E. » Le nom du poète n'est pas un vers : au contenu,
  « (auteur : X) » après le poème ; dans le déroulement, « Auteur : X. » sur sa propre ligne.
- **Une récitation de L1 dont le guide donne un poème en français** (une erreur du guide) : le
  contenu est « Récitation L1 : [à compléter par l'enseignant(e) : poème en <langue> de son choix]
  (le guide donne ici un poème en français). », le matériel « Texte du poème en <langue> choisi par
  l'enseignant(e). », et les vers français ne sont pas imprimés.
- **Un texte à lire que le guide ne nomme pas** (familiarisation avec le monde de l'écrit) : au
  matériel, « L'enseignant(e) choisit un texte (outil de l'élève ou autre support de la classe). »
  Jamais à côté d'un texte que le guide nomme.
- **Décrire une lettre (écriture)** : « Décrit la lettre décomposée en montrant ses parties, au
  besoin à l'aide du ductus du cahier d'écriture. » La description n'est pas à compléter.

## Les séances de remédiation

Relectures de l'inspecteur, et la boîte à outils qu'il a transmise : « Boîte à outils pour la
remédiation en lecture et en mathématiques » (Direction de l'Enseignement Élémentaire,
version révisée de juillet 2019). Elle est en français : aucun de ses exercices n'est recopié dans une
fiche en langue nationale ; la fiche renvoie à ses pages.

- **Elles se reconnaissent à leur activité** (« Remédiation systématique », « Remédiation
  ciblée »), pas au titre de la séance : une séance « Lecture L1 » dont l'activité est une remédiation
  en est une. Il y en a deux sortes : la remédiation systématique et la remédiation ciblée.
- **OA et OS.** Une remédiation ciblée, dont la difficulté se décide en classe, a pour OA
  « L'enseignant(e) situe les difficultés des élèves parmi les OA du palier N : « … » ; « … ». » (les
  OA officiels de lecture du palier, sans « Écouter et comprendre ») et pour OS « Au terme de la
  séance, l'élève devra être capable de : [à compléter par l'enseignant(e), selon les difficultés
  repérées chez les élèves] ». Une remédiation systématique garde les objectifs de ce qu'elle
  travaille, choisis comme pour toute séance.
- **Ce qu'on travaille** (les lettres, les mots, les phrases, la page, la difficulté, les exercices)
  est choisi par l'enseignant(e) : `[à compléter par l'enseignant(e), selon les difficultés repérées
  chez les élèves]`, une fois par phrase. Les exemples du guide restent comme exemples (« ; par
  exemple : … »). Une marque sur la **façon** de faire (la conduite, le temps, les modalités) reste.
- **Le contenu se termine par la façon de choisir.** Systématique : « L'enseignant(e) choisit les
  lettres, les mots et les phrases à travailler, selon les difficultés de lecture repérées dans la
  classe, et prépare les étiquettes avec ces mots. » Ciblée : « L'enseignant(e) identifie les
  difficultés, constitue les groupes de besoin et le groupe de renforcement, et s'appuie sur la boîte
  à outils de remédiation de la DEE (juillet 2019) pour les types d'exercices et leur mise en œuvre
  dans la classe : organisation de la séance en groupe de besoin et groupe de renforcement, p. 7-14 ;
  <les pages de la composante>. », les pages écrites « composantes sonores du langage : fiches
  illustratives p. 20-23, exercices p. 108-109 », une composante après l'autre, séparées par « ; ».
- **Les pages de la boîte à outils** par composante de la lecture (fiches illustratives, puis
  exercices) : familiarisation avec le monde de l'écrit p. 17-19, exercices p. 107 ; composantes
  sonores du langage p. 20-23, p. 108-109 ; correspondances graphophonologiques p. 24-28,
  p. 110-113 ; vocabulaire p. 29-30, p. 115-122 ; identification de mots p. 31-34, p. 113-114 ;
  graphisme et écriture p. 35-38, p. 123-124 ; compréhension p. 39-45, p. 125-128 ; fluidité
  p. 46-58, p. 129. Quand c'est l'enseignant(e) qui choisit la difficulté : « fiches illustratives
  par composante de la lecture, p. 17-58 ; banque d'exercices de lecture-écriture, p. 107-129 ». Une
  marque sur les exercices dit la page : `[à compléter par l'enseignant(e), à l'aide de la boîte à
  outils de remédiation de la DEE, exemples d'exercices p. 110-113]` ; sur le temps et les
  modalités, p. 7-14.
- **Au matériel**, le titre entier de la boîte à outils, une fois.
- **Les deux groupes (remédiation ciblée en cinq étapes : Partage de l'objectif → Mise en situation →
  Correction → Entraînement/Renforcement → Évaluation).** E travaille avec le groupe de besoin ;
  le groupe de renforcement travaille en autonomie. Partage de l'objectif : « Forme le groupe de
  besoin et le groupe de renforcement (boîte à outils de remédiation de la DEE, p. 7-14). L'objectif
  est partagé avec toute la classe ; ensuite, sauf mention « groupe de renforcement », les lignes de
  cette fiche concernent le groupe de besoin. », puis « Auprès du groupe de renforcement : donne les
  consignes d'un travail en autonomie (exercices au tableau, dans l'outil de l'élève ou sur des
  fiches). » ; élèves : « Élèves du groupe de renforcement : écoutent les consignes du travail en
  autonomie. » Mise en situation : « Auprès du groupe de renforcement : contrôle le travail en
  autonomie et aide au besoin. » ; « Élèves du groupe de renforcement : travaillent en autonomie. »
  Entraînement : après « Propose un exercice… », « Auprès du groupe de renforcement : propose un
  autre exercice. » ; « Élèves du groupe de renforcement : font l'exercice proposé. » Évaluation :
  « Auprès du groupe de renforcement : contrôle le travail, puis fait l'évaluation finale du travail
  en autonomie. », avant le retour avec toute la classe : « Évalue globalement la séance avec le
  groupe classe : fait dire les tâches exécutées, les difficultés et les stratégies utilisées ;
  valorise le travail et les progrès ; négocie les activités à venir. »

## Mise en page

Retours de l'inspecteur des 21 et 23 décembre 2026. La mise en page applique ces règles seule : le
rédacteur n'ajoute ni couleur, ni italique, ni balise.

- **Le vocabulaire du curriculum.** « Activité (discipline) » (Lecture, Langage…), puis les
  « Activités d'apprentissage » (activité 1, activité 2…). Le palier est numéroté.
- **La langue nationale est en couleur**, partout dans la fiche, dans la couleur du guide de
  l'enseignant(e) de la même langue et du même niveau. Le français reste en noir.
- **Les paroles sont en italique.** Dans une séance de L1, ce qui est entre « » dans le déroulement se
  dit en langue nationale ; une ligne au-dessus du tableau le rappelle.
- **Le contenu est un tableau** : le nom de chaque partie à gauche, son texte à droite, une ligne par
  réplique, par vers, par question et par rangée de lettres.
- **Chaque activité s'ouvre sur un bandeau** de la largeur du tableau ; « Expérience
  d'apprentissage » est un bandeau au-dessus de ses moments.
- **Le nom d'un moment** (JE FAIS, NOUS FAISONS, TU FAIS) s'imprime en capitales grasses, une fois par
  suite de lignes du même moment, que la ligne l'écrive « Je fais : », « (Je fais) », « Je fais — »
  ou « ◊ Je fais — ».
- **Les marques** pour les experts sont en violet, « [à vérifier …] » en rouge.
- **L'observation / auto-évaluation de l'enseignant(e)** termine chaque fiche.

## Écrire les puces

L'enseignant(e) lit la fiche sur un téléphone, pendant la leçon : chaque puce doit se lire d'un coup
d'œil et se faire telle quelle.

- **Une puce, une action.** Deux verbes au plus, quand ils vont ensemble (« Prononce et fait
  répéter »). Une consigne qui enchaîne plusieurs actions, plusieurs cas ou un « sinon » est coupée
  en plusieurs puces, une par action ou par cas.
- **Au présent, comme le guide.** E est le sujet sous-entendu (« Montre », « Fait lire ») ; les
  élèves sont au pluriel (« Lisent », « Répètent »). Jamais d'infinitif, d'impératif, de « vous » ou
  de « nous » hors des paroles entre « ». Une note de renvoi se lit de même : « (→ Enchaîne aussitôt
  avec l'étape 2.) », pas « enchaîner aussitôt ».
- **Une puce dit ce que fait quelqu'un.** Ni un titre (« Acquisition globale de mots »), ni une
  étiquette (« consigne de classement à formuler »), ni « aide à corriger les erreurs » sans dire
  comment : « En cas d'erreur, montre de nouveau la lettre, la nomme et la fait répéter. »
- **Rien d'ambigu.** La fiche n'ouvre pas d'alternative d'elle-même (« sur l'ardoise ou au
  tableau »). Elle ne tranche pas non plus à la place du guide : quand le guide ne dit pas où ni
  comment, elle écrit ce qu'il dit, suivi de `[le guide ne précise pas : …]`. Quand c'est **le
  guide** qui laisse le choix (« sur des étiquettes ou dans le livre »), la fiche garde les deux,
  dans une seule puce, et le choix revient à l'enseignant(e) : « Fait lire les mots sur les
  étiquettes ou dans l'outil de l'élève, p. 46. » La suite de la séance reste valable pour les deux.
- **Qui fait quoi se lit sans hésiter.** Pas de « son camarade » quand on peut lire « le camarade
  de E » : « l'autre élève du binôme ». Un pronom renvoie à un nom de la même puce.
- **Un français juste.** Accords, conjugaison, prépositions (« la réponse attendue dans le guide »,
  « la paire prononcée »). Ce que la fiche cite du guide garde ses fautes de français ; ce que la
  fiche rédige elle-même est en français juste.

## Forme à rendre

Un objet JSON, rien d'autre :

```json
{
  "cb": "Intégrer …",
  "palier": {"number": 1, "text": "Intégrer …"},
  "oa": "…",
  "os": "Au terme de la séance, l'élève devra être capable de : …",
  "contenu": "…",
  "materiel": "…",
  "phases": [
    {
      "etape": "Étape 1 : Chanson de l'alphabet",
      "activite": "",
      "minutes": 10,
      "enseignant": ["Chante : « … »", "◊ Montre chaque lettre de la rangée ▲ en la chantant."],
      "eleves": ["Chantent avec E : « … »"],
      "modalites": "Collectif"
    }
  ]
}
```

Une puce ne commence pas par un signe de liste (« • », « - ») : la mise en page ajoute le sien.
`phases` a une entrée par étape du guide, dans son ordre. `etape` est le nom de l'étape tel que le
guide l'imprime ; `minutes`, celles que le guide lui donne, sinon `null` ; `activite` nomme
l'activité quand la séance en a plusieurs, sinon vide. Chaque élément de `enseignant` et de
`eleves` est une puce de la fiche.
