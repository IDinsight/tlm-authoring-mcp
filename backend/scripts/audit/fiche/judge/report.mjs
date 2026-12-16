/*
 * The judge's findings as one page a person reads, verdict first.
 *
 * Each fiche gets ONE verdict, worked out from its flags:
 *   - incomplete   the judge did not answer an aspect: nothing can be said, so nothing is implied;
 *   - do_not_send  a blocking flag the writer is responsible for — the lesson would be taught wrong;
 *   - touch_up     only small problems;
 *   - nothing      no flag at all. Never "approved": the judge flags, a person approves.
 * Then its problems as plain sentences, the serious ones first, the evidence folded away. Two kinds
 * are shown but never move the verdict: a fault the guide itself prints (fiches keep the guide's
 * words, mistakes included — nobody corrects the Ministry's text in a fiche, so there is nothing to
 * decide), and any minor check (MINOR_CHECKS, none at present), at the bottom.
 * Last, folded, the whole fiche beside the séance's guide pages: every line a problem points at
 * carries that problem's number, so a reader can see it in context and check it against the page.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { guidePages, labelledFiche } from "./fiche-source.mjs";

const VERDICTS = {
  incomplete: { order: 0, label: "Relecture incomplète", tone: "danger", meaning: "le juge n'a pas répondu sur un aspect : rien n'est dit de cette fiche" },
  do_not_send: { order: 1, label: "Ne pas envoyer", tone: "danger", meaning: "une erreur du rédacteur fausse la leçon" },
  touch_up: { order: 3, label: "Envoyable après retouches", tone: "warning", meaning: "seulement de petits problèmes" },
  nothing: { order: 4, label: "Rien trouvé", tone: "neutral", meaning: "aucun signalement — ce n'est pas une validation" },
};

// Checks shown but never counted towards the verdict. There are none since fiches follow the
// guide's own steps: the one there was, which of five fixed phases a step sat in, went with them.
export const MINOR_CHECKS = new Set();

const PHASE_NAMES = { 1: "mise en train", 2: "découverte", 3: "pratique guidée", 4: "pratique autonome", 5: "évaluation" };
const IDENTITY_NAMES = { cb: "compétence de base", oa: "objectif d'apprentissage", os: "objectif spécifique", contenu: "contenu", materiel: "matériel" };
const ASPECT_NAMES = { routine: "démarche", fidelite: "fidélité au guide", langue: "français", bilingue: "architecture bilingue" };

const escape = (text) =>
  String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const ordinal = (n) => (n === 1 ? "1ʳᵉ" : `${n}ᵉ`);

// « P3b.E2 » → « phase 3 (pratique guidée) de la 2ᵉ activité, 2ᵉ consigne de l'enseignant(e) ».
function placeInWords(label) {
  const identity = label.match(/^ID\.(\w+)$/);
  if (identity) return `en-tête : ${IDENTITY_NAMES[identity[1]] ?? identity[1]}`;
  const bullet = label.match(/^P(\d+)([a-z]?)(?:\.([EL])(\d+))?$/);
  if (!bullet) return label;
  const [, row, run, column, rank] = bullet;
  // A fiche on the guide's steps numbers its rows. Only an older fiche on the five fixed phases
  // has a run letter, for a phase repeated per activity.
  const where = run
    ? `phase ${row} (${PHASE_NAMES[row] ?? "?"}) de la ${ordinal(run.charCodeAt(0) - 96)} activité`
    : `ligne ${row} du déroulement`;
  if (!column) return where;
  const who = column === "E" ? "consigne de l'enseignant(e)" : "réponse des élèves";
  return `${where}, ${ordinal(Number(rank))} ${who}`;
}

const labelsOf = (flag) => String(flag.repere ?? "").split(/[,;]\s*/).map((s) => s.trim()).filter(Boolean);

// The plain sentence: the judge's own summary, or — for answers written before it was asked for
// one — the first sentence of its reasoning.
const summaryOf = (flag) => flag.resume || String(flag.pourquoi ?? "").split(/(?<=[.!?])\s/)[0];

// A fault printed in the guide: the fiche copied it, as it must. Shown for information only.
export const fromGuide = (flag) => flag.origine === "guide";

export function flagsOf(verdict) {
  return Object.entries(verdict.aspects).flatMap(([aspect, result]) => (result.signalements ?? []).map((flag) => ({ ...flag, aspect })));
}

export function verdictOf(verdict) {
  const flags = flagsOf(verdict);
  const counted = flags.filter((f) => !MINOR_CHECKS.has(f.controle) && !fromGuide(f));
  if (Object.values(verdict.aspects).some((r) => r.error)) return "incomplete";
  if (counted.some((f) => f.gravite === "bloquant")) return "do_not_send";
  return counted.length ? "touch_up" : "nothing";
}

// Which checks saw a problem: the ones merged into it, and any other that flagged the same line.
// Two independent reads agreeing is worth saying.
function checksThatSaw(problem, allFlags) {
  const here = new Set(problem.members.flatMap(labelsOf));
  const aspects = new Set(problem.members.map((f) => f.aspect));
  for (const f of allFlags) if (labelsOf(f).some((l) => here.has(l))) aspects.add(f.aspect);
  return aspects.size;
}

/*
 * Two checks often describe the same mistake at the same line (the routine check and the fidelity
 * check both see a step replayed). Shown twice, it reads as two problems: same weight, same lines →
 * one problem, its first wording shown and every check's evidence kept behind the fold.
 */
function mergeSameSpot(flags) {
  const problems = [];
  for (const flag of flags) {
    const spot = `${flag.tone}|${labelsOf(flag).sort().join(",")}`;
    const same = problems.find((p) => p.spot === spot);
    if (same) same.members.push(flag);
    else problems.push({ ...flag, spot, members: [flag] });
  }
  return problems;
}

// A problem as the reader meets it: its number (the same number marks its line in the whole
// fiche below), one plain sentence, where it is, and the evidence one click away.
function problem(item, allFlags) {
  const places = labelsOf(item).map(placeInWords).join(" ; ");
  const seenBy = checksThatSaw(item, allFlags);
  const agreement = seenBy > 1 ? ` · vu par ${seenBy} relectures` : "";
  const evidence = item.members
    .map((flag) => {
      const fix = flag.correction ? `<p><b>Correction proposée :</b> ${escape(flag.correction)}</p>` : "";
      return `
          <div class="quotes">
            <div><div class="label">La fiche dit</div><blockquote>${escape(flag.fiche)}</blockquote></div>
            <div><div class="label">Le guide dit</div><blockquote>${escape(flag.guide)}</blockquote></div>
          </div>
          <p>${escape(flag.pourquoi)}</p>${fix}
          <p class="trace">Relecture « ${ASPECT_NAMES[flag.aspect] ?? flag.aspect} », contrôle ${escape(flag.controle)}</p>`;
    })
    .join("");
  return `
      <li id="${escape(item.anchor)}">
        <p class="sentence"><span class="num ${item.tone}">${item.number}</span> ${escape(summaryOf(item))}</p>
        <p class="where">Où : ${escape(places)}${agreement}</p>
        <details><summary>Voir le passage de la fiche et celui du guide</summary>${evidence}
        </details>
      </li>`;
}

function group(title, tone, flags, allFlags) {
  if (!flags.length) return "";
  return `<h4 class="${tone}">${title}</h4><ul class="problems">${flags.map((f) => problem(f, allFlags)).join("")}</ul>`;
}

// The numbers of the problems that point at a line, as links back up to each problem.
function marksFor(label, flags) {
  return flags
    .filter((f) => labelsOf(f).includes(label))
    .map((f) => `<a class="num ${f.tone}" href="#${escape(f.anchor)}">${f.number}</a>`)
    .join("");
}

function line(item, flags) {
  const marks = marksFor(item.label, flags);
  return `<li class="${marks ? "marked" : ""}">${marks}${escape(item.text)}</li>`;
}

// The whole fiche, laid out like the printed one: identity, then each phase with what the teacher
// does and what the pupils do. A problem that points at a whole phase marks its heading.
function wholeFiche(content, flags) {
  const { identity, phases } = labelledFiche(content);
  const rows = identity
    .map((item) => `<tr><th>${escape(item.name)}</th><td>${marksFor(item.label, flags)}${escape(item.text)}</td></tr>`)
    .join("");
  const blocks = phases
    .map((phase) => {
      const activity = phase.activity ? ` — ${escape(phase.activity)}` : "";
      return `
        <div class="phase">
          <p class="phase-head">${marksFor(phase.label, flags)}${phase.phase}. ${escape(phase.step || PHASE_NAMES[phase.phase] || "")}${activity}
            <span>${phase.minutes == null ? "" : `${phase.minutes} min · `}${escape(phase.modality)}</span></p>
          <div class="cols">
            <div><p class="label">Enseignant(e)</p><ul>${phase.teacher.map((item) => line(item, flags)).join("")}</ul></div>
            <div><p class="label">Élèves</p><ul>${phase.pupils.map((item) => line(item, flags)).join("")}</ul></div>
          </div>
        </div>`;
    })
    .join("");
  return `<table class="identity">${rows}</table>${blocks}`;
}

// The séance as the guide prints it: its pages (they are what the fiche must match), then the
// routine it follows, which the guide prints elsewhere and which is shown as extracted text.
function guideSide(input, pageSrc) {
  const ownPages = new Set(input.header.pages);
  const pages = guidePages(input)
    .map(({ tome, page, file }) => {
      const src = pageSrc(file);
      const role = ownPages.has(page) ? "la séance" : "la séance à laquelle elle renvoie";
      const caption = `Tome ${tome}, page ${page} — ${role}`;
      return src
        ? `<figure><a href="${escape(src)}" target="_blank"><img src="${escape(src)}" alt="${caption}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>`
        : `<p class="danger">${caption} : image introuvable.</p>`;
    })
    .join("");
  const routines = (input.routines ?? [])
    .map((routine) => `<details><summary>La démarche suivie : ${escape(routine.name)}</summary><blockquote>${escape(routine.steps.join("\n\n"))}</blockquote></details>`)
    .join("");
  return pages + routines;
}

function ficheCard(verdict, input, content, pageSrc) {
  const { edition, week, day } = input.header;
  const kind = verdictOf(verdict);
  const allFlags = flagsOf(verdict);
  const minor = allFlags.filter((f) => MINOR_CHECKS.has(f.controle));
  const inGuide = allFlags.filter((f) => !MINOR_CHECKS.has(f.controle) && fromGuide(f));
  const counted = allFlags.filter((f) => !MINOR_CHECKS.has(f.controle) && !fromGuide(f));
  const mustFix = counted.filter((f) => f.gravite === "bloquant");
  const touchUps = counted.filter((f) => f.gravite !== "bloquant");
  const failed = Object.entries(verdict.aspects).filter(([, r]) => r.error);
  const unchecked = Object.entries(verdict.aspects).flatMap(([aspect, r]) => (r.non_verifie ?? []).map((u) => `${ASPECT_NAMES[aspect] ?? aspect} : ${u}`));

  // Number the problems in the order they are shown, so the same number marks the fiche's line.
  const shown = [
    ...mustFix.map((f) => ({ ...f, tone: "danger" })),
    ...touchUps.map((f) => ({ ...f, tone: "warning" })),
    ...inGuide.map((f) => ({ ...f, tone: "accent" })),
    ...minor.map((f) => ({ ...f, tone: "neutral" })),
  ];
  const numbered = mergeSameSpot(shown).map((f, i) => ({ ...f, number: i + 1, anchor: `${verdict.fiche}-${i + 1}` }));
  const inTone = (tone) => numbered.filter((f) => f.tone === tone);

  const howMany = (tone) => inTone(tone).length;
  const counts = [
    howMany("danger") && `${howMany("danger")} à corriger avant envoi`,
    howMany("warning") && `${howMany("warning")} retouche${howMany("warning") > 1 ? "s" : ""}`,
    howMany("accent") && `${howMany("accent")} dans le guide, gardé${howMany("accent") > 1 ? "s" : ""} tel quel`,
  ].filter(Boolean).join(" · ");

  const failures = failed.length
    ? `<p class="danger">Le juge n'a pas répondu sur : ${failed.map(([a, r]) => `${ASPECT_NAMES[a] ?? a} (${escape(r.error)})`).join(", ")}.</p>`
    : "";
  const footer = minor.length || unchecked.length
    ? `<details class="footer"><summary>Détails mineurs (${howMany("neutral")}) · Non vérifié (${unchecked.length})</summary>
        ${minor.length ? `<ul class="problems">${inTone("neutral").map((f) => problem(f, allFlags)).join("")}</ul>` : ""}
        ${unchecked.length ? `<p class="label">Ce que le juge n'a pas pu vérifier</p><ul>${unchecked.map((u) => `<li>${escape(u)}</li>`).join("")}</ul>` : ""}
      </details>`
    : "";

  return `
  <section class="card" id="${escape(verdict.fiche)}">
    <p class="place">${escape(edition)} · semaine ${week} · jour ${day} · ${escape(verdict.heading)} <span class="id">${escape(verdict.fiche)}</span></p>
    <p class="verdict"><span class="badge ${VERDICTS[kind].tone}">${VERDICTS[kind].label}</span> <span class="counts">${counts}</span></p>
    ${failures}
    ${group("À corriger avant envoi", "danger", inTone("danger"), allFlags)}
    ${group("Retouches", "warning", inTone("warning"), allFlags)}
    ${group("Dans le guide, gardé tel quel : pour information, rien à décider", "accent", inTone("accent"), allFlags)}
    ${footer}
    <details class="sources"><summary>Voir la fiche entière et la séance du guide</summary>
      <div class="side">
        <div><p class="label">La fiche</p>${wholeFiche(content, numbered)}</div>
        <div><p class="label">Le guide</p>${guideSide(input, pageSrc)}</div>
      </div>
    </details>
  </section>`;
}

/*
 * Where the report finds a guide page. Inline, the page travels inside the report (one file to
 * send, ~180 KB a page — fine for a sample, too heavy for a whole batch); otherwise the page is
 * copied next to the report and linked, so the report and its pages/ folder travel together.
 */
function pageSources(pagesDir, outDir, inline) {
  if (!inline) mkdirSync(join(outDir, "pages"), { recursive: true });
  return (file) => {
    const source = join(pagesDir, file);
    if (!existsSync(source)) return null;
    if (inline) return `data:image/jpeg;base64,${readFileSync(source).toString("base64")}`;
    copyFileSync(source, join(outDir, "pages", file));
    return `pages/${file}`;
  };
}

export function renderReport({ verdicts, summary, inputsDir, contentDir, pagesDir, outDir, inlinePages = false }) {
  const readFiche = (dir, fiche) => JSON.parse(readFileSync(join(dir, `${fiche}.json`), "utf8"));
  const pageSrc = pageSources(pagesDir, outDir, inlinePages);
  const ordered = [...verdicts].sort((a, b) => VERDICTS[verdictOf(a)].order - VERDICTS[verdictOf(b)].order || a.fiche.localeCompare(b.fiche));
  const tally = {};
  for (const v of verdicts) tally[verdictOf(v)] = (tally[verdictOf(v)] ?? 0) + 1;
  const overview = Object.entries(VERDICTS)
    .filter(([kind]) => tally[kind])
    .map(([kind, v]) => `<li><span class="badge ${v.tone}">${v.label}</span> <b>${tally[kind]}</b> — ${v.meaning}</li>`)
    .join("");
  const cards = ordered.map((v) => ficheCard(v, readFiche(inputsDir, v.fiche), readFiche(contentDir, v.fiche), pageSrc)).join("");

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Relecture automatique des fiches</title>
<style>
  body { font: 16px/1.6 system-ui, sans-serif; max-width: 1180px; margin: 2em auto; padding: 0 1em; color: #1d1d1f; background: #f6f6f4; }
  h1 { font-size: 1.5em; font-weight: 500; margin: 0 0 .2em; } .meta { color: #666; font-size: .9em; margin: 0 0 1em; }
  .note { background: #fff; border: 1px solid #e2e2e2; border-radius: 8px; padding: .7em 1em; font-size: .95em; }
  .overview { list-style: none; padding: 0; } .overview li { margin: .35em 0; }
  .card { background: #fff; border: 1px solid #e2e2e2; border-radius: 12px; padding: 1em 1.25em; margin: 1.2em 0; }
  .place { margin: 0; color: #666; font-size: .9em; } .id { color: #aaa; font-size: .85em; margin-left: .4em; }
  .verdict { margin: .4em 0 .2em; } .counts { color: #666; font-size: .95em; margin-left: .3em; }
  .badge { display: inline-block; border-radius: 6px; padding: .1em .6em; font-weight: 500; font-size: .95em; }
  .badge.danger { background: #fde2e1; color: #a1140c; } .badge.accent { background: #e4ecff; color: #1f3f99; }
  .badge.warning { background: #fff1cc; color: #7a5500; } .badge.neutral { background: #eee; color: #555; }
  h4 { margin: 1em 0 .3em; font-size: .9em; font-weight: 500; border-top: 1px solid #eee; padding-top: .8em; }
  h4.danger, p.danger { color: #a1140c; } h4.accent { color: #1f3f99; } h4.warning { color: #7a5500; }
  .problems { margin: 0; padding-left: 0; list-style: none; } .problems li { margin: .6em 0; }
  .sentence { margin: 0; } .where { margin: .1em 0 0 1.9em; color: #666; font-size: .88em; }
  .problems details { margin-left: 1.9em; }
  .num { display: inline-block; min-width: 1.3em; text-align: center; border-radius: 50%; font-size: .8em; font-weight: 600; margin-right: .35em; text-decoration: none; }
  .num.danger { background: #d0271d; color: #fff; } .num.accent { background: #2f5bd3; color: #fff; }
  .num.warning { background: #e0a800; color: #fff; } .num.neutral { background: #999; color: #fff; }
  details summary { cursor: pointer; color: #1f5fbf; font-size: .88em; }
  .quotes { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .8em; margin: .5em 0; }
  .label { font-size: .78em; text-transform: uppercase; color: #888; letter-spacing: .04em; margin: 0 0 .3em; }
  blockquote { margin: .2em 0 0; padding: .4em .7em; background: #f4f4f2; border-radius: 6px; white-space: pre-wrap; font-size: .92em; }
  .trace { color: #999; font-size: .8em; } .footer { border-top: 1px solid #eee; margin-top: .8em; padding-top: .6em; }
  .sources { border-top: 1px solid #eee; margin-top: .8em; padding-top: .6em; }
  .side { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1.2em; margin-top: .6em; }
  @media (max-width: 820px) { .side, .quotes { grid-template-columns: minmax(0, 1fr); } }
  .identity { border-collapse: collapse; font-size: .88em; width: 100%; margin-bottom: .6em; }
  .identity th { text-align: left; vertical-align: top; color: #555; font-weight: 500; padding: .25em .6em .25em 0; white-space: nowrap; }
  .identity td { padding: .25em 0; }
  .phase { border: 1px solid #e6e6e6; border-radius: 8px; padding: .4em .7em; margin: .5em 0; font-size: .88em; }
  .phase-head { margin: 0 0 .3em; font-weight: 500; } .phase-head span { color: #888; font-weight: 400; margin-left: .4em; }
  .cols { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: .8em; }
  .cols ul { margin: 0; padding-left: 1em; } .cols li { margin: .2em 0; }
  li.marked { background: #fff6e0; border-radius: 4px; list-style: none; margin-left: -1em; padding-left: .2em; }
  figure { margin: 0 0 .8em; } figure img { width: 100%; border: 1px solid #ddd; border-radius: 4px; }
  figcaption { font-size: .8em; color: #888; }
</style></head><body>
<h1>Relecture automatique des fiches</h1>
<p class="meta">${summary.fiches} fiches · juge : ${escape(summary.model)} · consignes ${escape(summary.promptVersion)}</p>
<p class="note">Le juge <b>signale</b> des problèmes ; il n'approuve rien. Chaque fiche reçoit un verdict, les plus graves en premier. Sous chaque fiche, « Voir la fiche entière et la séance du guide » montre les deux côte à côte ; les numéros renvoient aux problèmes.</p>
<ul class="overview">${overview}</ul>
${cards}
</body></html>
`;
}
