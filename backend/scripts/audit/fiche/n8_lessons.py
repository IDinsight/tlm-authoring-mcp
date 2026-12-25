"""
The 13 CI langage séances that re-taught week 16's lesson (audit of n°8), rebuilt on their own.

Each guide séance says « en se référant au contenu de la Semaine 16 Jour N à la page P ». The page is the
week's own lesson in the guide's other page numbering (week 17 J1 → « p. 33 » for p. 49), so the séance
exploits its own week's dialogue. Round 1 followed the « Semaine 16 » and printed week 16's dialogue,
structure and OA/OS (CI Pulaar S17 J1 s004 taught « Mi sellaani », not « miɗo yiɗi robbo oo »).

Each entry below is copied from the lesson's own opener, as the guide prints it (the opener key is the
séance the lesson starts on). Only the substitution and conjugation lines are written here, from the
structure and the verb the guide names.
"""

CHOICE = "[à compléter par l'enseignant(e) : au choix, selon le niveau de la classe et les réalités locales]"

L1_LESSONS = {
    "CI Pulaar-S17-J1-s004": {
        "opener": "CI Pulaar-S17-J1-s001", "week": 17, "day": 1, "page": 49, "language": "pulaar",
        "phonetics": ("Laɓi - wooɓ - ɓota", "ɓ"),
        "situation": "Ngam heblanaade juulde koorka, Baaba Umar yahdi e sukaaɓe ɓee jehre ngam soodande ɓe comci. Moni kala e maɓɓe ina suɓoo comci ɗi yiɗi ɗii. Yero ko simis boɗeejo oo suɓii.",
        "dialogue": ["Baaba Umar : Jooni noon, moni kala yo suɓo comcol gootol.",
                     "Maari : Baaba, miin miɗo yiɗi robbo oo.",
                     "Yero : Baaba, miin ko simis boɗeejo oo njiɗ-mi."],
        "structure": "Miɗo + baɗal yiɗde + timmoode",
        "vocabulary": "Suɓo ; comcol",
        "conjugation": "Suɓaade (yimɓe tato teelal ɓee) e sahaa gonaaɗo",
    },
    "CI Pulaar-S18-J1-s004": {
        "opener": "CI Pulaar-S18-J1-s001", "week": 18, "day": 1, "page": 62, "language": "pulaar",
        "phonetics": ("lajal - jawo", "j"),
        "situation": "Jeynaba ko elew. Kanko e Maari ndenndi kalaas. Ɗee ɗoo balɗe fof o sellaani, omo tampi no feewi. Hannde, e yamiroore madam Jallo, Maari e giƴiraaɓe mum pottitii e kalaas hee ngam yeewtidde e paawngal Jeynaba ngal. Ɓe ngoni ko e ƴeewde ko ɓe poti waɗde. Moni kala ina foti rokkude heen miijo mum.",
        "dialogue": ["Madam Jallo : Ɗee ɗoo balɗe fof Jeynaba sellaani. Hol ko miiji-ɗon heen ?",
                     "Maari : Miijo am ko ndenndinen kaalis mballiten jinnaaɓe makko.",
                     "Yero : Mi jaɓii sabu jinnaaɓe makko ngalaa doole.",
                     "Jaari : Mi jaɓii, kono nawen mo to safrordu too."],
        "structure": "Baɗo + baɗal + sabu",
        "vocabulary": "Jinnaaɓe ; safrordu ; ngalaa doole",
        "conjugation": "Jaɓde (yimɓe tato teelal ɓee) e sahaa gonaaɗo",
    },
    "CI Seereer-S18-J1-s004": {
        "opener": "CI Seereer-S18-J1-s001", "week": 18, "day": 1, "page": 61, "language": "seereer",
        "phonetics": ("jangu - lang - Ngaari", "ng"),
        "situation": "Soxna, o elew a refu, a jangtaa kalaas Mariyiin. Kaa jir ñaal keeke, a xij lool. Xaye, no simit madam Jalo, Mari fo xa elew xa kendum, kaa nqet no kalaas ne, ndax a mbaxtaanit mbir Soxna, a ƭeet ke da mbi’kaa. Oxuu refna a war o cooxit yiifum.",
        "dialogue": ["Madam Jalo : Ñaal key, Soxna kaa jir. Xar nuu andu teen ?",
                     "Mari : Um waag'angaan, i mbokat xaaliss fa siwu, ndimle’o we ndimuuna na baadin ale.",
                     "Wiktoor : Jaɓaam yaam we ndimuuna sax kaa neew doole lool.",
                     "Menge : Jaɓaam, ndaa fat da ƥisin na lopitaal."],
        "structure": "Jaɓaam + yaam… ; foogaam ee… ; damaam ee… ; Ne ga’tuuma ten refu ee… ; Um waag’angaan",
        "vocabulary": "jaɓ ; yaakaar ee ; wargal, xalaat, ga’- ga’",
        "conjugation": "Yaakaar ee (no qaaxaye fo ngeenin kiihiin bootu)",
    },
    "CI Wolof-S18-J1-s003": {
        "opener": "CI Wolof-S18-J1-s001", "week": 18, "day": 1, "page": 63, "language": "wolof",
        "phonetics": ("nangu - lang - Ngaala", "ng"),
        "situation": "Nabu elew la, di jàngee kalaasu ñoom Mari. Ay fan a ngi nii mu feebar, sonn lool. Tey, ci càkkuteefu Madam Jàllo, Mari ak ay moroomi elewam dañu daje ci kalaas bi ngir waxtaane mbiru Nabu, xool lu ñuy def. Ku nekk war cee joxe sa xalaat.",
        "dialogue": ["Madam Jàllo : Nabu dafa feebar ay fan a ngi nii. Lu ngeen ci xalaat ?",
                     "Mari : Su ma sañoon ñu dajale xaalis bu takku, dimbali ay wayjuram ci paj mi.",
                     "Wiktoor : Nangu naa ndax ay wayjuram dañu néew doole lool sax.",
                     "Faana : Nangu naa, waaye nanu ko yóbbu lopitaal."],
        "structure": "Nangu naa + ndax… ; Yaakaar naa ni… ; Sama xalaat mooy… ; Sama gis-gis mooy… ; Su ma sañoon",
        "vocabulary": "nangu ; yaakaar ni ; sañ-sañ, xalaat, gis-gis",
        "conjugation": "Yaakaar ni (3 kuutlaayi bennal) ci jamono teew",
    },
}

# The French lessons that two Pulaar/Wolof pairs share: same dialogue, other names.
_AGREE = {
    "structure": "Être d’accord + parce que ; Je pense que… ; Je crois que… ; Mon point de vue est…",
    "substitution": "Par substitution, fait remplacer « Je pense que » par « Je crois que », puis par « Mon point de vue est ».",
    "verb": "penser",
    "persons": ["Je pense que…", "Tu penses que…", "Il (Elle) pense que…"],
    "vocabulary": "penser, se cotiser, être d’accord",
    "conjugation": "penser (3 personnes du singulier) au présent de l’indicatif",
    "phonetics": ("ajoute – cage – jeter", "j"),
}
_DISAGREE = {
    "structure": "Ne pas être d’accord + parce que ; Je pense que…",
    "substitution": "Par substitution, fait remplacer « Je ne suis pas d’accord parce que… » par « Je pense que… ».",
    "verb": "ne pas être d’accord (forme négative)",
    "persons": ["Je ne suis pas d’accord.", "Tu n’es pas d’accord.", "Il (Elle) n’est pas d’accord."],
    "vocabulary": "ne pas être d’accord, penser, croire, avis",
    "conjugation": "Ne pas être d’accord (3 personnes du singulier, forme négative) au présent de l’indicatif",
    "phonetics": ("D’accord - bac - car", "c"),
}

L2_LESSONS = {
    "CI Pulaar-S17-J2-s010": {
        "opener": "CI Pulaar-S17-J2-s008", "week": 17, "day": 2, "page": 52,
        "dialogue": ["Père Oumar : Allez les enfants ! Que chacun choisisse une tenue.",
                     "Marie : Papa, moi je préfère cette robe.",
                     "Yéro : Moi, je choisis cette chemise rouge, papa."],
        "structure": "Sujet + verbe de préférence au présent + complément (forme affirmative)",
        "substitution": "Par substitution, fait remplacer « je préfère » par « je choisis », puis « cette robe » par « cette chemise rouge ».",
        "example": "Papa, moi je préfère cette robe.",
        "verb": "préférer",
        "persons": ["Je préfère cette robe.", "Tu préfères cette robe.", "Il (Elle) préfère cette robe."],
        "vocabulary": "choisir, tenue, préférer",
        "conjugation": "préférer (3 personnes du singulier) au présent de l’indicatif",
        "phonetics": ("cache – achète – chemise", "ch"),
    },
    "CI Pulaar-S17-J4-s025": {
        "opener": "CI Pulaar-S17-J4-s022", "week": 17, "day": 4, "page": 57,
        "dialogue": ["Baba Oumar : Je veux manger du yassa. Et vous ?",
                     "Yéro : Moi, je préfère le mafé.",
                     "Marie : Moi, je choisis le riz au poisson."],
        "structure": "Sujet + verbe de préférence au présent + complément (forme négative)",
        "substitution": "Par substitution, fait remplacer « je préfère » par « je choisis ; je veux », puis le complément par « le yassa », « le mafé », « le riz au poisson ».",
        "example": "Moi, je préfère le mafé.",
        # The guide's structure asks for the negative form; its French dialogue has none.
        "negative": "Emploient aussi la structure à la forme négative, par exemple : « Moi, je n’aime pas le mafé. » [proposition à valider]",
        "verb": "préférer",
        "persons": ["Je préfère le mafé.", "Tu préfères le mafé.", "Il (Elle) préfère le mafé."],
        "vocabulary": "préférer (choisir, vouloir), yassa, mafé, riz au poisson",
        "conjugation": "préférer (3 personnes du singulier) au présent de l’indicatif",
        "phonetics": ("rejet - cage - jouer", "j"),
    },
    "CI Pulaar-S18-J2-s010": {
        "opener": "CI Pulaar-S18-J2-s008", "week": 18, "day": 2, "page": 65,
        "dialogue": ["Madame Diallo : Votre amie Fati est malade. Qu’en pensez-vous ?",
                     "Marie : Je pense que nous devons nous cotiser pour aider ses parents pour les soins.",
                     "Yero : Je suis d’accord parce que ses parents sont pauvres.",
                     "Suzane : Je suis d’accord, mais il faut l’amener à l’hôpital."],
        "example": "Je suis d’accord parce que ses parents sont pauvres.",
        **_AGREE,
    },
    "CI Pulaar-S18-J4-s025": {
        "opener": "CI Pulaar-S18-J4-s022", "week": 18, "day": 4, "page": 70,
        "dialogue": ["Yéro : Brûlons les ordures.",
                     "Albert : Pourquoi doit-on les brûler ?",
                     "Yéro : Elles vont encore s’envoler et s’éparpiller dans la cour de l’école.",
                     "Albert : Moi, je ne suis pas d’accord parce que la fumée va nous empêcher de respirer. Je pense que c'est mieux de les amener au dépotoir."],
        "example": "Moi, je ne suis pas d’accord parce que la fumée va nous empêcher de respirer.",
        **_DISAGREE,
    },
    "CI Pulaar-S21-J2-s010": {
        "opener": "CI Pulaar-S21-J2-s008", "week": 21, "day": 2, "page": 110,
        "dialogue": ["Marie : Fama, prête-moi un stylo.",
                     "Fama : Prends celui-ci. Tu me le rends après.",
                     "Marie : Merci, Fama."],
        "structure": "Prêter à l’impératif + pronom + COD",
        "substitution": "Par substitution, fait remplacer « un stylo » par le nom d’autres objets de la classe.",
        "example": "Fama, prête-moi un stylo.",
        "verb": "prêter",
        "persons": ["Je prête un stylo.", "Tu prêtes un stylo.", "Il (Elle) prête un stylo."],
        "vocabulary": "prête, rends",
        "conjugation": "Prêter aux 3 personnes du singulier",
        "phonetics": ("après - près – propre", "pr"),
    },
    "CI Pulaar-S21-J4-s025": {
        "opener": "CI Pulaar-S21-J4-s022", "week": 21, "day": 4, "page": 115,
        "dialogue": ["Sada : Papa, voulez-vous nous prêter votre échelle, s’il vous plaît ?",
                     "Père Oumar : Prenez-la, mais il faut la ramener une fois terminé.",
                     "Sada : Merci papa."],
        "structure": "Veux-tu ou peux-tu + me / nous + verbe + complément + s’il te plaît",
        "substitution": "Par substitution, fait remplacer « voulez-vous » par « pouvez-vous », puis, entre camarades, par « veux-tu » / « peux-tu » … « s’il te plaît ».",
        "example": "Papa, voulez-vous nous prêter votre échelle, s’il vous plaît ?",
        "verb": "prêter",
        "persons": ["Je prête mon échelle.", "Tu prêtes ton échelle.", "Il (Elle) prête son échelle."],
        "vocabulary": "vouloir ; prêter ; échelle ; s’il te / vous plaît",
        "conjugation": "Prêter (3 personnes du singulier) au présent de l’indicatif",
        "phonetics": ("avec – cave - vol", "v"),
    },
    "CI Wolof-S18-J2-s012": {
        "opener": "CI Wolof-S18-J2-s008", "week": 18, "day": 2, "page": 66,
        "dialogue": ["Madame Diallo : Votre amie Nabou est malade. Qu’en pensez-vous ?",
                     "Mari : Je pense que nous devons nous cotiser pour aider ses parents pour les soins.",
                     "Victor : Je suis d’accord parce que ses parents sont pauvres.",
                     "Fana : Je suis d’accord, mais il faut l’amener à l’hôpital."],
        "example": "Je suis d’accord parce que ses parents sont pauvres.",
        **_AGREE,
    },
    "CI Wolof-S18-J4-s025": {
        "opener": "CI Wolof-S18-J4-s022", "week": 18, "day": 4, "page": 72,
        "dialogue": ["Victor : Brûlons les ordures.",
                     "Badou : Pourquoi doit-on les brûler ?",
                     "Victor : Elles vont encore s’envoler et s’éparpiller dans la cour de l’école.",
                     "Badou : Moi, je ne suis pas d’accord parce que la fumée va nous empêcher de respirer. Je pense que c'est mieux de les amener au dépotoir."],
        "example": "Moi, je ne suis pas d’accord parce que la fumée va nous empêcher de respirer.",
        **_DISAGREE,
    },
    # The Wolof guide prints this lesson's dialogue in Wolof only (S17 J3, p. 56). Its French structure and
    # example are in the same week's dictation (CI Wolof-S17-J3-s024, p. 57): Baye Omar's children choose a dish.
    "CI Wolof-S17-J4-s026": {
        "opener": "CI Wolof-S17-J3-s020", "week": 17, "day": 3, "page": "56-57",
        "dialogue": [],
        "wolof_dialogue": ["Baay Omar : Man Yaasa laay añe. Yéen lan ngeen bëgg ?",
                           "Badu : Man, Maafe laa bëgg.",
                           "Mari : Man, Ceebu jën laa bëgg."],
        "structure": "Sujet + verbe de préférence au présent + complément (forme affirmative)",
        "substitution": "Par substitution, fait remplacer le plat (« le Yassa », « le Mafé ») par d’autres plats.",
        "example": "Moi, je préfère le Mafé.",
        "verb": "préférer",
        "persons": ["Je préfère le Mafé.", "Tu préfères le Mafé.", "Il (Elle) préfère le Mafé."],
        # The French situation of the same week's dictation (s024, p. 57), recalled in place of the Wolof dialogue.
        "situation": "Baye Omar et ses enfants sont dans un restaurant. Chacun fait son choix pour le plat à manger. "
                     "Marie veut manger du Yassa. Badou, lui, veut manger du Mafé.",
        "situation_page": 57,
        "vocabulary": "préférer, Yassa, Mafé [proposition à valider]",
        "conjugation": "préférer (3 personnes du singulier) au présent de l’indicatif [proposition à valider]",
        "phonetics": None,
    },
}

CONSOLIDATION = "Activité 2 : Consolidation – 15 min"
EXPLOITATION = "Activité 3 : Exploitation – 15 min"


def phase(activite, etape, modalites, teacher, pupils, template):
    built = dict(template)
    built.update({"activite": activite, "etape": etape, "modalites": modalites, "enseignant": teacher, "eleves": pupils})
    return built


def rebuild_l1(content, lesson):
    """Keeps the fiche's four steps and their L1 wording; replaces what came from week 16."""
    words, sound = lesson["phonetics"]
    where = f"Semaine {lesson['week']} Jour {lesson['day']}"
    content["contenu"] = (
        f"Langage L1 – Activité 2 : Exploitation, sur le contenu de la {where} (guide, p. {lesson['page']}). "
        f"Phonétique préventive : {words} - ({sound}). Situation de communication : {lesson['situation']} "
        f"Dialogue : {' / '.join(lesson['dialogue'])} Structure : {lesson['structure']}. "
        f"Vocabulaire : {lesson['vocabulary']}. Conjugaison dialoguée : {lesson['conjugation']}."
    )
    content["materiel"] = f"Guide de l'enseignant(e) : contenu de la {where} (p. {lesson['page']})."
    recall, guided, free, phonetic = content["phases"][:4]
    question = recall["enseignant"][0]
    recall["enseignant"] = [question, f"◊ En cas d'oubli, redit le dialogue de la {where} et le fait répéter."]
    recall["eleves"] = [f"Rappellent le dialogue : « {' / '.join(lesson['dialogue'])} »",
                        f"Disent des phrases construites sur la structure « {lesson['structure']} »."]
    guided["enseignant"] = [f"Propose des situations où l'on emploie la structure « {lesson['structure']} » "
                            f"[à compléter en {lesson['language']} : les situations de réemploi]."]
    guided["eleves"] = [f"Produisent les répliques attendues avec la structure « {lesson['structure']} » "
                        f"[à compléter en {lesson['language']} : les répliques attendues]."]
    phonetic["enseignant"] = ["Corrige les éventuelles dernières prononciations défectueuses.",
                              "◊ Prononce de nouveau le mot mal dit et le fait répéter.",
                              f"◊ Reprend en particulier le son ({sound}) de la phonétique préventive : {words}."]
    phonetic["eleves"] = ["Répètent les modèles de l'E."]
    content["phases"] = [recall, guided, free, phonetic]
    return content


def recall_lines(lesson):
    if lesson["dialogue"]:
        return ["Fait rappeler le dialogue en français :"] + [f"« {line} »" for line in lesson["dialogue"]]
    return [f"Fait rappeler la situation de la dictée à l'adulte (Semaine {lesson['week']}, Jour {lesson['day']}, "
            f"p. {lesson['situation_page']}) : « {lesson['situation']} »",
            "[à compléter : le guide n'imprime pas ce dialogue en français]"]


def recall_pupils(lesson):
    if lesson["dialogue"]:
        return ["Rappellent le dialogue.", "Jouent le dialogue."]
    return ["Rappellent la situation et le choix de chacun."]


def french_text(lesson):
    """The French dialogue, or, where the guide prints it in Wolof only, the dictation's French situation."""
    if lesson["dialogue"]:
        return f"Dialogue : {' / '.join(lesson['dialogue'])}"
    return (f"Situation (dictée à l'adulte, p. {lesson['situation_page']}) : {lesson['situation']} "
            f"Dialogue : [à compléter : le guide n'imprime pas ce dialogue en français].")


def rebuild_l2(content, lesson):
    where = f"Semaine {lesson['week']} Jour {lesson['day']}"
    # The Wolof S17 lesson gives its phonetics in Wolof only: a French fiche prints none.
    phonetics = ""
    watch_sound = []
    if lesson["phonetics"]:
        words, sound = lesson["phonetics"]
        phonetics = f"Phonétique préventive : {words} ({sound}). "
        watch_sound = [f"◊ Veille en particulier au son ({sound}) de la phonétique préventive : {words}."]
    content["contenu"] = (
        f"Langage L2 – Consolidation et Exploitation, sur le contenu de la {where} (guide, p. {lesson['page']}). "
        f"{phonetics}{french_text(lesson)} "
        f"Structure : {lesson['structure']}. Vocabulaire : {lesson['vocabulary']}. "
        f"Conjugaison dialoguée : {lesson['conjugation']}."
    )
    content["materiel"] = f"Guide de l'enseignant(e) : contenu de la {where} (p. {lesson['page']})."

    template = {key: value for key, value in content["phases"][0].items()
                if key not in ("activite", "etape", "modalites", "enseignant", "eleves")}
    model = "le dialogue" if lesson["dialogue"] else "l'exemple du guide"
    structure_pupils = [f"Répondent en employant la structure, comme dans {model} : « {lesson['example']} »"] if lesson["example"] \
        else ["Répondent en employant la structure."]
    if lesson.get("negative"):
        structure_pupils.append(lesson["negative"])
    # « [à compléter : …] » already says what is missing: no second « au choix » mark after it.
    structure_line = f"À partir de situations variées, fait employer la structure : {lesson['structure']}"
    structure_line += "." if lesson["structure"].startswith("[") else f" {CHOICE}."
    tense = lesson.get("tense", "au présent de l'indicatif")
    persons = ["Répondent :"] + [f"• {line}" for line in lesson["persons"]] if lesson["persons"] \
        else [f"Répondent en conjuguant {lesson['verb']} aux trois personnes du singulier."]
    content["phases"] = [
        phase(CONSOLIDATION, "Rappel du dialogue" if lesson["dialogue"] else "Rappel de la situation", "Collectif", recall_lines(lesson),
              recall_pupils(lesson), template),
        phase(CONSOLIDATION, "Fixation des notions par substitution, par répétition", "Collectif",
              [structure_line, lesson["substitution"]], structure_pupils, template),
        phase(CONSOLIDATION, "Fixation des notions par substitution, par répétition", "Collectif",
              [f"À partir de situations agies et variées, fait conjuguer systématiquement {lesson['verb']} {tense} "
               f"aux trois personnes du singulier {CHOICE}.",
               "Par substitution, fait ressortir les autres personnes du singulier."], persons, template),
        phase(CONSOLIDATION, "Production de dialogues", "Binômes",
              [f"Fait jouer des scènes dialoguées contenant les notions acquises ({lesson['vocabulary']})."],
              ["Jouent des dialogues contenant les notions acquises."], template),
        phase(CONSOLIDATION, "Phonétique corrective", "Collectif, puis individuel",
              ["Corrige systématiquement les prononciations défectueuses au besoin.",
               "◊ En cas de prononciation défectueuse, prononce correctement le mot et le fait répéter.",
               *watch_sound],
              ["Répètent."], template),
        phase(EXPLOITATION, "Réemploi dirigé", "Binômes",
              [f"Propose des situations nouvelles {CHOICE}.",
               "Demande aux LVs de jouer des dialogues dans lesquels les notions acquises seront utilisées."],
              ["Jouent des dialogues à partir des situations proposées par l'E en réutilisant les nouvelles notions acquises."], template),
        phase(EXPLOITATION, "Réemploi libre", "Petits groupes",
              ["Demande aux LVs de se concerter pour proposer des situations réelles de la vie courante.",
               "Leur fait jouer des dialogues à partir de ces situations.",
               "Rectifie et aide au besoin.",
               "◊ En cas d'erreur, redit la phrase correcte et la fait répéter."],
              ["Se concertent et proposent des situations.", "Jouent des dialogues en réutilisant les notions acquises."], template),
        phase(EXPLOITATION, "Phonétique corrective", "Collectif, puis individuel",
              ["Corrige les prononciations défectueuses au besoin.",
               "◊ En cas de prononciation défectueuse, prononce correctement le mot et le fait répéter."],
              ["Répètent après l'E."], template),
    ]
    return content


def rebuild(key, content):
    if key in L1_LESSONS:
        return rebuild_l1(content, L1_LESSONS[key])
    return rebuild_l2(content, L2_LESSONS[key])


def opener_of(key):
    return (L1_LESSONS.get(key) or L2_LESSONS[key])["opener"]


REBUILT = set(L1_LESSONS) | set(L2_LESSONS)
