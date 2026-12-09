#!/usr/bin/env node
/**
 * stage-kg-additions — put onto a namespace's DRAFT the nodes and edges of a
 * prepared graph that the live graph does not hold yet, and touch nothing else.
 *
 * The way a new edition of the CI reading guide joins senegal/ci/reading once
 * experts edit it: rebuild the merged graph with the new edition
 * (merge-reading-editions.mjs), then stage what is new. Every node and edge already
 * there is skipped by id, even when the prepared copy reads differently, so an
 * expert's edit is never overwritten. Review the draft (diff_draft, check_draft)
 * and publish it like any other edit. See docs/design-notes/ci-reading-from-guide.md.
 *
 * The additions go in as several draft edits, not one: each edit's audit record
 * carries its whole diff, Firestore caps a record at 1 MiB, and one edition is
 * about 3 MB. Nodes go first, then the edges between them. Each piece is undone
 * on its own by undo_last; discard_draft drops them all.
 *
 *   node scripts/stage-kg-additions.mjs <workspace> <grade> <subject> <graph.json> --by <who> [--apply] [--piece-kb 500]
 *
 * Dry run unless --apply. Env as import-kg (SERVICE_ACCOUNT_KEY_PATH, …).
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(resolve(REPO, "dist"))) {
  console.error("stage-kg-additions: dist/ not found — run `npm run build` first.");
  process.exit(1);
}
const { resolveAdapter } = await import(new URL("../dist/adapters/index.js", import.meta.url));
const { serializeModel } = await import(new URL("../dist/curriculum/index.js", import.meta.url));
const { kgNamespace, createFirestoreKgStore, __setKgStoreForTest, runGraphMutation, stageAdditions, missingFrom } =
  await import(new URL("../dist/kg-store/index.js", import.meta.url));
const { runAsActor } = await import(new URL("../dist/actor.js", import.meta.url));

function takeOption(list, flag) {
  const at = list.indexOf(flag);
  return at === -1 ? undefined : list.splice(at, 2)[1];
}
function fail(message) {
  console.error(`stage-kg-additions: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const by = takeOption(args, "--by");
const pieceKb = Number(takeOption(args, "--piece-kb") ?? 500);
const applyIndex = args.indexOf("--apply");
const apply = applyIndex !== -1;
if (apply) args.splice(applyIndex, 1);
if (args.length !== 4 || !by || !(pieceKb > 0)) {
  fail("expected `<workspace> <grade> <subject> <graph.json> --by <who>` (plus --apply to write, --piece-kb N to size the pieces).");
}
const [workspace, grade, subject, graphPath] = args;
const namespace = kgNamespace(workspace, grade, subject);

const adapter = resolveAdapter(workspace, grade, subject);
if (!adapter) fail(`no subject adapter registered for '${namespace}'.`);
const prepared = serializeModel(adapter.parse(JSON.parse(readFileSync(resolve(graphPath), "utf8"))), namespace);

const store = createFirestoreKgStore();
__setKgStoreForTest(store);
const pointer = await store.readPointer(namespace);
if (!pointer) fail(`'${namespace}' has no graph in the store. A new namespace is imported with import-kg.`);
const liveSlot = pointer.draftSlot ?? pointer.publishedSlot;
const stripSlot = ({ slot, ...rest }) => rest;
const live = {
  nodes: (await store.listNodes(namespace, liveSlot)).map(stripSlot),
  edges: (await store.listEdges(namespace, liveSlot)).map(stripSlot),
};
const missing = missingFrom(live, prepared.nodes, prepared.edges);

// Nodes first, then edges, packed into pieces under the size limit.
function packIntoPieces(items, kind) {
  const limit = pieceKb * 1024;
  const pieces = [];
  let current = [], size = 0;
  for (const item of items) {
    const itemSize = Buffer.byteLength(JSON.stringify(item));
    if (current.length > 0 && size + itemSize > limit) { pieces.push({ kind, items: current }); current = []; size = 0; }
    current.push(item);
    size += itemSize;
  }
  if (current.length > 0) pieces.push({ kind, items: current });
  return pieces;
}
const pieces = [...packIntoPieces(missing.nodes, "nodes"), ...packIntoPieces(missing.edges, "edges")];

const unchangedHeld = prepared.nodes.length - missing.nodes.length;
console.log(`${namespace} (${pointer.draftSlot ? "its open draft" : "published"}):`);
console.log(`  ${missing.nodes.length} node(s) and ${missing.edges.length} edge(s) to add, in ${pieces.length} draft edit(s)`);
console.log(`  ${unchangedHeld} node(s) already held, left as they are`);
if (!apply) {
  console.log("Dry run: nothing written. Add --apply to stage it.");
  process.exit(0);
}

const actor = { id: by, email: null, role: "curator", unknown: false };
for (const [index, piece] of pieces.entries()) {
  const mutationArgs = { namespace, nodes: piece.kind === "nodes" ? piece.items : [], edges: piece.kind === "edges" ? piece.items : [] };
  const label = `edit ${index + 1}/${pieces.length} (${piece.items.length} ${piece.kind})`;
  const result = await runAsActor(actor, async () => {
    const preview = await runGraphMutation({ namespace, mutation: stageAdditions, args: mutationArgs });
    if (preview.phase !== "preview") return preview;
    return runGraphMutation({ namespace, mutation: stageAdditions, args: mutationArgs, confirm: true, token: preview.confirmationToken });
  });
  if (result.phase !== "apply") {
    fail(`${label} stopped (${result.phase}): ${JSON.stringify(result.errors ?? result.message ?? result.reason ?? "")}. ` +
      `The edits before it are on the draft; rerunning stages only what is still missing.`);
  }
  console.log(`  ✓ ${label}`);
}
console.log(`Staged on the draft of '${namespace}'. Review with diff_draft and check_draft, then publish_draft.`);
