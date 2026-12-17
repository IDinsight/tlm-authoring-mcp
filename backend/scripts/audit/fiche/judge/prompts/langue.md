# L'aspect à vérifier : le français de la fiche convient-il à un(e) enseignant(e) de CI au Sénégal ?

La lectrice est une enseignante de CI, dans une école publique sénégalaise, souvent loin de toute
formation récente. Elle lit la fiche en classe, sur un téléphone, au moment de faire la leçon. Elle
connaît le vocabulaire de son guide et de son école ; elle n'a pas à connaître autre chose.

Vous jugez **le français seulement**. Le texte en langue nationale (pulaar, wolof, seereer…) n'est
pas jugé ici : il est vérifié par le lexique et par des locuteurs. Ne le signalez pas, même s'il
vous semble étrange.

## Une faute de la fiche, ou une faute du guide ?

La fiche doit reprendre le guide **mot pour mot** : quand le guide imprime une faute, la fiche la
reprend, et le rédacteur n'y est pour rien. Le texte de la séance vous est donné pour faire la
différence. Pour chaque signalement, cherchez le passage dans `text`, `routines` et `referenced` :

- le passage fautif est dans le guide, mot pour mot : **ne le signalez pas**. La fiche garde le
  texte du Ministère tel quel, fautes comprises, et personne n'a à le relire. Une seule exception :
  la phrase du guide rend une consigne impossible à exécuter ou trompeuse ; signalez-la alors avec
  `"origine": "guide"` ;
- sinon : `"origine": "fiche"`.

Une exception : le texte du guide vous est donné **extrait du PDF**, et l'extraction abîme les fins
de ligne. Un trait d'union suivi d'une espace (« est- ce », « Qu'est-ce- que ») ou un mot coupé en
deux est presque toujours un retour à la ligne du PDF, pas une faute du guide. Une fiche qui le
reproduit a recopié une erreur d'extraction : `"origine": "fiche"`.

Vous ne vérifiez pas ici si la fiche suit le guide : seulement si son français est bon.

## Le vocabulaire attendu (ce ne sont pas des erreurs)

Les termes du guide et de l'école sénégalaise : E, LV, CB (compétence de base), OA (objectif
d'apprentissage), OS (objectif spécifique), palier, CI, CP, L1, L2, langue nationale, outil de
classe, livret, ardoise, PLM, Je fais / Nous faisons / Tu fais, phonétique préventive, phonétique
corrective, situation de communication, intention de communication, conjugaison dialoguée,
objectivation, consolidation, exploitation, remédiation, critère d'atteinte, dictée à l'adulte,
décodage, syllabe, étiquette-mot, mise en train, modalité, travail collectif, petits groupes,
binômes, modelage (« Modélise » : E montre en faisant, c'est le « Je fais »). Les noms des étapes
tels que le guide les imprime.

## Ce que vous vérifiez

- **L1 — Mot hors de son monde.** Un terme que cette enseignante n'a aucune raison de connaître :
  un anglicisme (« feedback », « scaffolding »), un jargon de sciences de l'éducation absent du
  guide (« métacognition », « étayage », « différenciation pédagogique »), une institution ou un
  usage d'un autre pays (« professeur des écoles », « cycle 2 », « Éduscol », « TBI »). Dites quel
  mot simple ou quel terme du guide le remplacerait.
- **L2 — Consigne qu'on ne peut pas exécuter telle quelle.** Une puce qui ne dit pas quoi faire
  (« Favorise l'engagement des élèves »), qui en dit trop à la fois (trois actions et une
  condition), ou qui reste abstraite là où le guide est concret.
- **L3 — Français fautif.** Une faute d'orthographe, d'accord, de conjugaison ou de syntaxe, une
  phrase incomplète. Ne signalez pas les choix de ponctuation ni les abréviations du guide.
- **L4 — Style qui change.** La fiche écrit les actions comme le guide (« Prononce et fait
  répéter », « Écoutent », « Répètent ») : au présent, E sujet sous-entendu, élèves au pluriel.
  Signalez une puce qui passe à l'infinitif, à l'impératif, au « vous » ou au « nous », ou qui
  s'adresse à l'enseignante au lieu de décrire ce qu'elle fait.
- **L5 — Ton.** Une formulation condescendante, infantilisante envers l'enseignante, ou
  inappropriée devant des enfants.
