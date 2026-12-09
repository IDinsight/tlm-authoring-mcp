#!/usr/bin/env node
/**
 * retire-kg — take a graph out of use, or bring it back.
 *
 * A retired namespace keeps every node, edge, profile cell and audit record. It
 * is only left out of the graphs the server offers (set_context, get_context,
 * the KG explorer), and a set_context that names it is refused with the name of
 * the graph that replaced it. Undoing a retirement offers it again. See
 * docs/design-notes/ci-reading-from-guide.md, "Retiring the three old graphs".
 *
 * Dry run unless --apply. Refuses a namespace with an open draft (someone's work
 * in progress) and a replacement that does not exist. A running server learns of
 * the change at its next restart, when it rebuilds its list of graphs.
 *
 *   npm run retire:kg -- <workspace> <grade> <subject> --replaced-by <subject> --by <who> [--apply]
 *   npm run retire:kg -- <workspace> <grade> <subject> --undo --by <who> [--apply]
 *
 *   npm run retire:kg -- senegal ci reading-wolof --replaced-by reading --by karimou --apply
 */
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(resolve(REPO, "dist"))) {
  console.error("retire-kg: dist/ not found — run `npm run build` first.");
  process.exit(1);
}
const { kgNamespace, createFirestoreKgStore } = await import(new URL("../dist/kg-store/index.js", import.meta.url));

function takeOption(list, flag) {
  const at = list.indexOf(flag);
  return at === -1 ? undefined : list.splice(at, 2)[1];
}
function takeFlag(list, flag) {
  const at = list.indexOf(flag);
  if (at !== -1) list.splice(at, 1);
  return at !== -1;
}

function fail(message) {
  console.error(`retire-kg: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const replacedBySubject = takeOption(args, "--replaced-by");
const by = takeOption(args, "--by");
const undo = takeFlag(args, "--undo");
const apply = takeFlag(args, "--apply");
if (args.length !== 3 || !by || undo === Boolean(replacedBySubject)) {
  fail("expected `<workspace> <grade> <subject>` with either `--replaced-by <subject>` or `--undo`, and `--by <who>` (plus --apply to write).");
}
const [workspace, grade, subject] = args;
const namespace = kgNamespace(workspace, grade, subject);
const replacedBy = replacedBySubject ? kgNamespace(workspace, grade, replacedBySubject) : null;

const store = createFirestoreKgStore();

// Check everything before writing anything.
const pointer = await store.readPointer(namespace);
if (!pointer) fail(`'${namespace}' has no graph in the store.`);
if (pointer.draftSlot) fail(`'${namespace}' has an open draft — someone's work in progress. Publish or discard it first.`);
const alreadyRetired = (await store.listRetirements()).find((retirement) => retirement.namespace === namespace);
if (undo && !alreadyRetired) fail(`'${namespace}' is not retired.`);
if (!undo) {
  if (alreadyRetired) fail(`'${namespace}' was already retired on ${alreadyRetired.at.slice(0, 10)}, replaced by '${alreadyRetired.replacedBy}'.`);
  if (replacedBy === namespace) fail("a graph cannot replace itself.");
  if (!(await store.readPointer(replacedBy))) fail(`the replacement '${replacedBy}' has no graph in the store. Import it first.`);
}

const at = new Date().toISOString();
const retirement = undo ? null : { namespace, replacedBy, at, by };
const reason = undo ? `brought back into use (retired ${alreadyRetired.at.slice(0, 10)})` : `retired, replaced by ${replacedBy}`;
// A CLI operator acting as super admin, snapshot the way toAuditActor records a real one.
const actor = { id: by, email: null, tokenIssuer: null, role: "super_admin", superAdmin: true, unknown: false };
const audit = { id: randomUUID(), ts: at, actor, namespace, eventType: "retire", reason };

console.log(`${namespace}: ${reason}`);
if (!apply) {
  console.log("Dry run: nothing written. Add --apply to write it.");
  process.exit(0);
}
await store.setRetirement(namespace, retirement, audit);
console.log(`Written (audit ${audit.id}). Restart the server for it to take effect.`);
