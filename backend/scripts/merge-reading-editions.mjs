#!/usr/bin/env node
/**
 * Merge the reading editions of one grade (CI or CP) into one graph: one shared set of standards and
 * one course per edition (docs/design-notes/ci-reading-from-guide.md, "One graph
 * for every edition").
 *
 * Each input is one edition's graph as convert-reading-guide.mjs writes it. The
 * curriculum (course, weeks, lessons, days, sessions, routines) is copied across
 * untouched, ids included. Only the standards change: a standard is identified by
 * its wording and the wording of every standard above it, so two editions that
 * quote the same Palier under the same parents get ONE node, and a standard only
 * one edition has stays its own. The id comes from that same key, so adding an
 * edition later never changes the id of a standard already in the graph.
 *
 *   node scripts/merge-reading-editions.mjs [--namespace <ns>] <out.json> <edition>=<graph.json> [<edition>=<graph.json> …]
 *   node scripts/merge-reading-editions.mjs imports/senegal/ci/reading/knowledge_graph.json \
 *     pulaar=imports/senegal/ci/reading-pulaar/knowledge_graph.json \
 *     wolof=imports/senegal/ci/reading-wolof/knowledge_graph.json \
 *     sereer=imports/senegal/ci/reading-sereer/knowledge_graph.json
 *
 * `--namespace` names the merged graph (default senegal/ci/reading; CP is
 * senegal/cp/reading). A merged standard's id is derived from it.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export const DEFAULT_NAMESPACE = "senegal/ci/reading";

// The first language each edition teaches, as a BCP 47 code and a name. The
// guide's own text is French in every edition, so `inLanguage` stays "fr"; this
// is a different fact and is written once, on the edition's course.
export const EDITION_LANGUAGES = {
  pulaar: { code: "fuc", name: "Pulaar" },
  wolof: { code: "wo", name: "Wolof" },
  sereer: { code: "srr", name: "Seereer" },
  soninke: { code: "snk", name: "Sooninke" },
  mandinka: { code: "mnk", name: "Mandinka" },
  // Balanta-Ganja, the Balant of Senegal (Balanta-Kentohe, "ble", is Guinea-Bissau's).
  balant: { code: "bjt", name: "Balant" },
  saafi: { code: "sav", name: "Saafi-Saafi" },
};

const FIRST_LANGUAGE_FIELDS = ["firstLanguageText", "firstLanguageContents"];

const STANDARD_LABELS = new Set(["StandardsFramework", "StandardsFrameworkItem"]);

const isStandard = (node) => STANDARD_LABELS.has(node.labels[0]);
const squashSpaces = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

// A UUID derived from a stable key (UUIDv5-shaped), the converter's scheme.
function stableId(namespace, key) {
  const bytes = createHash("sha1").update(`${namespace}|${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Key every standard of one edition by its own wording plus its ancestors'.
 * The parent is part of the key so that the same objective under two different
 * Paliers stays two standards, each with one parent.
 */
function keyStandards(graph) {
  const nodesById = new Map(graph.nodes.map((node) => [node.id, node]));
  const parentOf = new Map();
  for (const edge of graph.relationships) {
    if (edge.type === "hasChild" && isStandard(nodesById.get(edge.end))) parentOf.set(edge.end, edge.start);
  }
  const keyOf = (id) => {
    const node = nodesById.get(id);
    // A converter may name the key itself (CI maths: "Palier 2", an objective without its
    // accents or closing full stop), where the editions print the same standard slightly
    // differently; the reading converters leave it to the wording.
    const wording = node.properties.metadata?.mergeKey ?? squashSpaces(node.properties.description);
    const own = `${node.labels[0]}:${node.properties.statementType ?? ""}:${wording}`;
    const parent = parentOf.get(id);
    return parent ? `${keyOf(parent)} > ${own}` : own;
  };
  return new Map(graph.nodes.filter(isStandard).map((node) => [node.id, keyOf(node.id)]));
}

// "© …, 2023. Source: Guide de l’enseignant(e) CI – Pulaar, Wolof, Tomes 1 et 2." (or CP;
// CI maths: "Source: Guide bilingue en Mathématiques CI – Pulaar, Wolof, MOHEBS.")
function attributionFor(editionNames, template) {
  const names = editionNames.map((edition) => EDITION_LANGUAGES[edition].name).join(", ");
  return template.replace(/(CI|CP) – [^,]+, (Tomes|MOHEBS)/, `$1 – ${names}, $2`);
}

/**
 * One node for a standard that one or more editions hold. The first edition's
 * node is the template; where each edition read it (tome, pages) moves into
 * `metadata.sources`, and the guides' own wordings of a Palier are pooled.
 */
function mergeStandard(newId, copies) {
  const [first] = copies;
  const editions = copies.map((copy) => copy.edition);
  const { tome, pages, wordingsInGuide, mergeKey, ...restOfMetadata } = first.node.properties.metadata ?? {};
  const metadata = {
    ...restOfMetadata,
    editions,
    sources: copies.map((copy) => ({
      edition: copy.edition,
      tome: copy.node.properties.metadata?.tome,
      pages: copy.node.properties.metadata?.pages,
    })),
  };
  const pooledWordings = [...new Set(copies.flatMap((copy) => copy.node.properties.metadata?.wordingsInGuide ?? []))];
  if (pooledWordings.length > 0) metadata.wordingsInGuide = pooledWordings;
  // Each edition prints the standard in its own first language too (CI maths), keyed by
  // language code: one node holds them all.
  for (const field of FIRST_LANGUAGE_FIELDS) {
    const pooled = Object.assign({}, ...copies.map((copy) => copy.node.properties.metadata?.[field] ?? {}));
    if (Object.keys(pooled).length > 0) metadata[field] = pooled;
  }
  return {
    id: newId,
    labels: first.node.labels,
    properties: {
      ...first.node.properties,
      identifier: newId,
      attributionStatement: attributionFor(editions, first.node.properties.attributionStatement),
      metadata,
    },
  };
}

function markFirstLanguage(course, edition) {
  return {
    ...course,
    properties: {
      ...course.properties,
      metadata: { ...(course.properties.metadata ?? {}), firstLanguage: EDITION_LANGUAGES[edition] },
    },
  };
}

export function mergeEditions(editionGraphs, namespace = DEFAULT_NAMESPACE) {
  const standardCopiesByKey = new Map(); // key → [{ edition, node }]
  const mergedIdOf = new Map(); // an edition's standard id → the merged standard's id
  const nodes = [];

  for (const [edition, graph] of editionGraphs) {
    if (!EDITION_LANGUAGES[edition]) throw new Error(`merge-reading-editions: unknown edition '${edition}'`);
    const keys = keyStandards(graph);
    for (const node of graph.nodes) {
      if (isStandard(node)) {
        const key = keys.get(node.id);
        if (!standardCopiesByKey.has(key)) standardCopiesByKey.set(key, []);
        standardCopiesByKey.get(key).push({ edition, node });
        mergedIdOf.set(node.id, stableId(namespace, `standard|${key}`));
      } else if (node.labels[0] === "Course") {
        nodes.push(markFirstLanguage(node, edition));
      } else {
        nodes.push(node);
      }
    }
  }
  for (const [key, copies] of standardCopiesByKey) {
    nodes.push(mergeStandard(stableId(namespace, `standard|${key}`), copies));
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  if (nodeIds.size !== nodes.length) throw new Error("merge-reading-editions: two editions share a curriculum node id");

  // Re-point every edge at the merged standards. Edges inside the standards
  // hierarchy arrive once per edition that holds them, so they are keyed by
  // what they join and kept once, with an id from that same key.
  const relationships = [];
  const seenStandardEdges = new Set();
  for (const [, graph] of editionGraphs) {
    for (const edge of graph.relationships) {
      const start = mergedIdOf.get(edge.start) ?? edge.start;
      const end = mergedIdOf.get(edge.end) ?? edge.end;
      if (!nodeIds.has(start) || !nodeIds.has(end)) throw new Error(`merge-reading-editions: edge ${edge.id} points outside the graph`);
      const joinsTwoStandards = mergedIdOf.has(edge.start) && mergedIdOf.has(edge.end);
      if (!joinsTwoStandards) {
        relationships.push({ ...edge, start, end });
        continue;
      }
      const edgeKey = `${edge.type}|${start}|${end}`;
      if (seenStandardEdges.has(edgeKey)) continue;
      seenStandardEdges.add(edgeKey);
      const id = stableId(namespace, `edge|${edgeKey}`);
      relationships.push({ ...edge, id, start, end, properties: { ...edge.properties, identifier: id } });
    }
  }

  return { nodes, relationships, standardCopiesByKey };
}

// How many standards each set of editions shares, for the conversion report.
function sharingSummary(standardCopiesByKey) {
  const countByEditionSet = new Map();
  for (const copies of standardCopiesByKey.values()) {
    const editionSet = copies.map((copy) => copy.edition).join(" + ");
    countByEditionSet.set(editionSet, (countByEditionSet.get(editionSet) ?? 0) + 1);
  }
  return [...countByEditionSet].sort((a, b) => b[0].split(" + ").length - a[0].split(" + ").length || b[1] - a[1]);
}

function main(args) {
  const namespaceAt = args.indexOf("--namespace");
  const namespace = namespaceAt === -1 ? DEFAULT_NAMESPACE : args.splice(namespaceAt, 2)[1];
  const [outPath, ...editionArgs] = args;
  if (!outPath || editionArgs.length === 0 || editionArgs.some((arg) => !arg.includes("="))) {
    console.error("usage: merge-reading-editions.mjs [--namespace <ns>] <out.json> <edition>=<graph.json> [<edition>=<graph.json> …]");
    process.exit(2);
  }
  const editionGraphs = editionArgs.map((arg) => {
    const [edition, path] = arg.split("=");
    return [edition, JSON.parse(readFileSync(path, "utf8"))];
  });
  const { nodes, relationships, standardCopiesByKey } = mergeEditions(editionGraphs, namespace);
  writeFileSync(outPath, JSON.stringify({ nodes, relationships }, null, 2) + "\n");

  console.log(`${nodes.length} nodes, ${relationships.length} edges → ${outPath}`);
  console.log(`${standardCopiesByKey.size} standards, held by:`);
  for (const [editionSet, count] of sharingSummary(standardCopiesByKey)) console.log(`  ${editionSet}: ${count}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
