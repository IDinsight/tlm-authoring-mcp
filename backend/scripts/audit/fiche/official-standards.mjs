#!/usr/bin/env node
/*
 * Put the official standards (CB, palier, OA, OS) of the MOHEBS guides into a CI or CP reading graph.
 *
 * The graph was built from the lesson guides, so its standards are what each lesson page prints: the
 * same palier several times over, one wording per language, nothing for lecture. This script builds the
 * official tree once for every language, files the page wordings under it, and links each séance to its
 * official OS. Everything lands on the DRAFT; a person publishes.
 *
 *   node scripts/audit/fiche/official-standards.mjs <ci|cp> <graph.json> <seances.json> --by <who> [--apply]
 *
 * <graph.json> is an export of the published graph (export-kg). <seances.json> maps a séance's Activity
 * id to what choose-objectives.mjs chose for it: { "<id>": { week, discipline, objectives } }.
 *
 * What moves: only the hasChild edges above a page palier or a page OA. No node is changed or removed.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { palierNumber } from "./official-identity.mjs";

const WORDING = JSON.parse(readFileSync(new URL("official-wording.json", import.meta.url), "utf8"));
const PALIERS = { CI: [1, 2, 3, 4], CP: [5, 6, 7, 8] };

const ORAL = "Communication orale";
const WRITING = "Communication écrite – Production d'écrits";
const READING = "Communication écrite – Lecture-écriture";
const STRAND_OF = { langage: ORAL, recitation: ORAL, lecture: READING, production: WRITING };

// A page OA and the official OA it words. Only a palier that prints the official OA receives it, which
// also sets aside the pages where the guide printed another lesson's objective.
const PAGE_OA = [
  [/^Restituer des comptines/u, "recitation", "Restituer des comptines"],
  [/^Acquérir de bonnes habitudes/u, "langage", "Acquérir de bonnes habitudes"],
  [/^Exprimer (ses )?besoins/u, "langage", "Exprimer ses besoins"],
  [/^Demander \/ donner un renseignement/u, "langage", "Demander/donner un renseignement"],
  [/^Demander la permission/u, "langage", "Demander/(rendre) un service"],
  [/^Inviter quelqu/u, "langage", "Inviter quelqu"],
  [/^Relater ce qu.on a fait/u, "langage", "Relater un fait"],
  [/^Décrire un objet/u, "langage", "Décrire un objet ou un lieu"],
  [/^Interdire quelque chose/u, "langage", "Donner des ordres"],
  [/^Produire oralement un énoncé/u, "production", "Produire oralement un énoncé"],
  [/^(Participer à la production|Produire un énoncé adapté .* sous la direction)/u, "production", "Participer à la production"],
  [/^Rédiger un énoncé adapté/u, "production", "Rédiger un énoncé adapté"],
];

function fail(message) {
  console.error(`official-standards: ${message}`);
  process.exit(1);
}

/** The same name always gives the same id, so a second run adds nothing. */
function stableId(name) {
  const hex = createHash("sha1").update(`senegal/official-standards/${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const textOf = (node) => String(node.properties.description ?? "");
const typeOf = (node) => node.properties.statementType;
const isPageWording = (node) => node.properties.metadata?.provenance === "quoted-from-guide";

function edge(type, start, end) {
  const id = stableId(`${type}|${start}|${end}`);
  return { id, type, start, end, properties: { identifier: id, relationshipType: type } };
}

/** The official nodes and the edges between them. `find` returns a node's id from its place in the guide. */
function officialTree(grade, graph) {
  const nodes = [], edges = [], ids = new Map();
  const framework = graph.nodes.find((node) => node.labels.includes("StandardsFramework"));
  const { academicSubject, author, license, provider, inLanguage, metadata } = framework.properties;

  function add(place, parentId, statementType, description, details = {}) {
    const id = stableId(`${grade}|${place.join("|")}`);
    const holdsOthers = ["strand", "Compétence de base", "substage"].includes(statementType);
    nodes.push({
      id,
      labels: ["StandardsFrameworkItem"],
      properties: {
        identifier: id, academicSubject, author, license, provider, inLanguage,
        attributionStatement: `Ministère de l’Éducation nationale du Sénégal, MOHEBS. Source: Guide pédagogique MOHEBS ${grade}.`,
        description, statementType,
        normalizedStatementType: holdsOthers ? "Standard Grouping" : "Standard",
        metadata: { provenance: "quoted-from-official-guide", editions: metadata.editions, order: nodes.length + 1, ...details },
      },
    });
    ids.set(place.join("|"), id);
    edges.push(edge("hasChild", parentId, id));
    return id;
  }

  const inEveryLanguage = (text) => text.replaceAll("{language}", "langue nationale");
  const strands = new Map(graph.nodes.filter((node) => typeOf(node) === "strand").map((node) => [textOf(node), node.id]));
  for (const [discipline, strand] of Object.entries(STRAND_OF)) {
    // The lesson guides print no standard for CP lecture, so that graph has no strand for it yet.
    if (!strands.has(strand)) strands.set(strand, add([strand], framework.id, "strand", strand, { provenance: "inferred-from-guide", inferredFrom: "the discipline of the official competence it holds" }));
    const competence = add([discipline], strands.get(strand), "Compétence de base", inEveryLanguage(WORDING.cb[grade][discipline]), { discipline });
    for (const palier of PALIERS[grade]) {
      const { weeks, objectives, [discipline]: text } = WORDING.paliers[palier];
      const palierId = add([discipline, palier], competence, "substage", `Palier ${palier} : ${inEveryLanguage(text)}`, { discipline, palierNumber: palier, weeks });
      for (const [oa, specifics] of Object.entries(objectives[discipline])) {
        const oaId = add([discipline, palier, oa], palierId, "expectation", oa, { discipline, palierNumber: palier });
        for (const os of specifics) add([discipline, palier, oa, os], oaId, "Objectif spécifique", os, { discipline, palierNumber: palier });
      }
    }
  }
  const find = (...place) => ids.get(place.join("|")) ?? fail(`no official standard at ${place.join(" > ")}`);
  return { nodes, edges, find };
}

const childrenAndParents = (graph) => {
  const parents = new Map(), children = new Map();
  for (const { id, type, start, end } of graph.relationships) {
    if (type !== "hasChild") continue;
    parents.set(end, [...(parents.get(end) ?? []), { edgeId: id, parentId: start }]);
    children.set(start, [...(children.get(start) ?? []), end]);
  }
  return { parents, children };
};

const officialOaStarting = (palier, discipline, start) =>
  Object.keys(WORDING.paliers[palier].objectives[discipline]).find((oa) => oa.startsWith(start));

/** Where each page palier and page OA hangs in the official tree, and the edges that held it before. */
function filePageWordings(graph, tree) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const { parents, children } = childrenAndParents(graph);
  const added = [], detached = [], notes = [];
  const hang = (node, places) => {
    if (!places.length) fail(`no place for « ${textOf(node)} »`);
    for (const place of new Set(places)) added.push(edge("hasChild", place, node.id));
    detached.push(...(parents.get(node.id) ?? []).map(({ edgeId }) => edgeId));
  };
  const ruleOf = (oa) => PAGE_OA.find(([pattern]) => pattern.test(textOf(oa))) ?? fail(`no rule for « ${textOf(oa)} »`);

  for (const node of graph.nodes.filter((one) => isPageWording(one) && typeOf(one) === "substage")) {
    const disciplines = (children.get(node.id) ?? []).map((id) => ruleOf(nodes.get(id))[1]);
    const discipline = disciplines.includes("langage") ? "langage" : disciplines[0];
    hang(node, [tree.find(discipline, node.properties.metadata.palierNumber)]);
  }
  for (const node of graph.nodes.filter((one) => isPageWording(one) && typeOf(one) === "expectation")) {
    const [, discipline, start] = ruleOf(node);
    const printedUnder = [...new Set((parents.get(node.id) ?? []).map(({ parentId }) => nodes.get(parentId).properties.metadata.palierNumber))];
    const matching = printedUnder.filter((palier) => officialOaStarting(palier, discipline, start));
    const unmatched = printedUnder.filter((palier) => !matching.includes(palier));
    const places = matching.map((palier) => tree.find(discipline, palier, officialOaStarting(palier, discipline, start)));
    // Later paliers print « Participer… » and « Rédiger… » on their pages but not in the official table.
    const keepsPalier = discipline === "production" ? unmatched.map((palier) => tree.find(discipline, palier)) : [];
    hang(node, [...places, ...keepsPalier]);
    if (unmatched.length) notes.push(`« ${textOf(node)} » (palier ${unmatched.join(", ")}): ${keepsPalier.length ? "no official OA, filed under the palier" : "printed there by mistake, not filed there"}`);
  }
  return { added, detached, notes };
}

/** One link per official OS a séance works on. What still waits for validation gets none. */
function seanceLinks(grade, seances, tree) {
  return Object.entries(seances).flatMap(([activityId, { week, discipline, objectives = [] }]) => {
    const palier = palierNumber(grade, week);
    const settled = objectives.filter(({ approximate, fromPalier }) => !approximate && (!fromPalier || fromPalier === palier));
    const targets = settled.flatMap(({ oa, os }) => os.map((one) => tree.find(discipline, palier, oa, one)));
    return [...new Set(targets)].map((target) => edge("hasEducationalAlignment", activityId, target));
  });
}

export function buildOfficialStandards(grade, graph, seances) {
  const tree = officialTree(grade, graph);
  const pages = filePageWordings(graph, tree);
  const links = seanceLinks(grade, seances, tree);
  return { nodes: tree.nodes, edges: [...tree.edges, ...pages.added, ...links], detached: [...new Set(pages.detached)], links, notes: pages.notes };
}

// ---------------------------------------------------------------- staging

const SMALL_ENOUGH = 700; // items per draft edit: its audit record holds the whole diff, capped at 1 MiB

const inPieces = (items) => Array.from({ length: Math.ceil(items.length / SMALL_ENOUGH) }, (_, i) => items.slice(i * SMALL_ENOUGH, (i + 1) * SMALL_ENOUGH));

async function stage(grade, graph, built, by) {
  const dist = (path) => import(new URL(`../../../dist/${path}`, import.meta.url));
  const { createFirestoreKgStore, __setKgStoreForTest, kgNamespace, runGraphMutation, stageAdditions, deleteEdges } = await dist("kg-store/index.js");
  const { resolveAdapter } = await dist("adapters/index.js");
  const { serializeModel } = await dist("curriculum/index.js");
  const { runAsActor } = await dist("actor.js");
  const subject = [grade.toLowerCase(), "reading"];
  const namespace = kgNamespace("senegal", ...subject);
  const store = createFirestoreKgStore();
  __setKgStoreForTest(store);
  const { draftSlot } = await store.readPointer(namespace);
  if (draftSlot) fail(`'${namespace}' already has an open draft: it may be someone's work, so nothing was staged.`);

  const whole = { nodes: [...graph.nodes, ...built.nodes], relationships: [...graph.relationships, ...built.edges] };
  const prepared = serializeModel(resolveAdapter("senegal", ...subject).parse(whole), namespace);
  const newNodeIds = new Set(built.nodes.map(({ id }) => id));
  const oldEdges = new Set(graph.relationships.map(({ start, type, end }) => `${start}|${type}|${end}`));
  const nodes = prepared.nodes.filter(({ id }) => newNodeIds.has(id));
  const edges = prepared.edges.filter(({ from, type, to }) => !oldEdges.has(`${from}|${type}|${to}`));
  const detachedPairs = new Set(graph.relationships.filter(({ id }) => built.detached.includes(id)).map(({ start, end }) => `${start}|${end}`));
  const detachedIds = prepared.edges.filter(({ type, from, to }) => type === "hasChild" && detachedPairs.has(`${from}|${to}`)).map(({ id }) => id);
  if (nodes.length !== built.nodes.length || edges.length !== built.edges.length || detachedIds.length !== built.detached.length) {
    fail(`the parsed graph differs: ${nodes.length} nodes, ${edges.length} edges, ${detachedIds.length} to detach.`);
  }

  const steps = [
    ...inPieces(nodes).map((piece) => ["standards added", stageAdditions, { namespace, nodes: piece, edges: [] }, piece.length]),
    ...inPieces(edges).map((piece) => ["links added", stageAdditions, { namespace, nodes: [], edges: piece }, piece.length]),
    ["old links detached", deleteEdges, { namespace, edgeIds: detachedIds }, detachedIds.length],
  ];
  const actor = { id: by, email: null, role: "curator", unknown: false };
  for (const [label, mutation, args, count] of steps) {
    const result = await runAsActor(actor, async () => {
      const preview = await runGraphMutation({ namespace, mutation, args });
      if (preview.phase !== "preview") return preview;
      return runGraphMutation({ namespace, mutation, args, confirm: true, token: preview.confirmationToken });
    });
    if (result.phase !== "apply") fail(`${label} refused (${result.phase}): ${JSON.stringify(result.errors ?? result.message ?? result)}`);
    console.log(`  on the draft: ${count} ${label}`);
  }
}

async function main([grade, graphPath, seancesPath, ...options]) {
  const by = options[options.indexOf("--by") + 1];
  if (!["ci", "cp"].includes(grade) || !seancesPath || !options.includes("--by")) fail("expected `<ci|cp> <graph.json> <seances.json> --by <who> [--apply]`.");
  const read = (path) => JSON.parse(readFileSync(path, "utf8"));
  const graph = read(graphPath), GRADE = grade.toUpperCase();
  const built = buildOfficialStandards(GRADE, graph, read(seancesPath));
  const linked = new Set(built.links.map(({ start }) => start)).size;
  console.log(`${GRADE}: ${built.nodes.length} official standards; ${built.links.length} links from ${linked} séances; ${built.detached.length} old links detached`);
  for (const note of built.notes) console.log(`  ${note}`);
  if (!options.includes("--apply")) return console.log("Dry run: nothing written. Add --apply to stage it.");
  await stage(GRADE, graph, built, by);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) await main(process.argv.slice(2));
