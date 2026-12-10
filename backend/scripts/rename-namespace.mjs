#!/usr/bin/env node
/**
 * rename-namespace — give a graph a new name, with everything filed under it.
 *
 * A namespace is more than its graph. The documents produced from it, the
 * pictures its Material nodes point at, and the record of every file all live
 * under the same name, so renaming only the graph would leave the pictures
 * pointing at the old folder and the file list empty. This copies all of it:
 *
 *   1. the bucket files under <ns>/documents/ and <ns>/history.json, server-side,
 *      so each copy keeps its bytes and its md5 (file records and verdicts are
 *      tied to that md5);
 *   2. the published graph and its profile cell, ids unchanged, with every
 *      `gs://…/<old ns>/` link rewritten to the new name (a picture's identifier
 *      IS its file's URI, and resolving it checks the namespace);
 *   3. the file records, and the marker saying history.json was already
 *      imported — without it the new name would import the copied history.json
 *      again and overwrite later verdicts with older entries.
 *
 * The source is left whole. Retire it afterwards (`npm run retire:kg -- … --replaced-by
 * <new subject>`) so nobody keeps working on it, and check the copy. Only once a
 * new graph is about to take the old name does `--clear-source` delete the old
 * name's files and file records — after checking the copy holds every one of them.
 * The old graph itself is then replaced by that import; the audit trail is never
 * touched.
 *
 * Dry run unless --apply. Refuses a source with an open draft and a target that
 * already holds a graph.
 *
 *   npm run rename:namespace -- <workspace> <grade> <from-subject> <to-subject> [--apply]
 *   npm run rename:namespace -- <workspace> <grade> <from-subject> <to-subject> --clear-source [--apply]
 *
 *   npm run rename:namespace -- senegal ci maths maths-paeem --apply
 *
 * Env (same as the server): SERVICE_ACCOUNT_KEY_PATH (or SERVICE_ACCOUNT_KEY_JSON),
 * FIREBASE_STORAGE_BUCKET, TLM_BUCKET_PREFIX.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(resolve(REPO, "dist"))) {
  console.error("rename-namespace: dist/ not found — run `npm run build` first.");
  process.exit(1);
}

function fail(message) {
  console.error(`rename-namespace: ${message}`);
  process.exit(1);
}

function takeFlag(list, flag) {
  const at = list.indexOf(flag);
  if (at !== -1) list.splice(at, 1);
  return at !== -1;
}

const args = process.argv.slice(2);
const apply = takeFlag(args, "--apply");
const clearSource = takeFlag(args, "--clear-source");
if (args.length !== 4) fail("expected `<workspace> <grade> <from-subject> <to-subject>` (plus --clear-source and/or --apply).");
const [workspace, grade, fromSubject, toSubject] = args;
if (fromSubject === toSubject) fail("the two names are the same.");

const bucketName = process.env.FIREBASE_STORAGE_BUCKET;
if (!bucketName) fail("FIREBASE_STORAGE_BUCKET is not set.");

// Initialise Firebase before the dist modules load: they reuse an existing app.
const require = createRequire(import.meta.url);
const fbApp = require("firebase-admin/app");
const fbStorage = require("firebase-admin/storage");
if (fbApp.getApps().length === 0) {
  const keyPath = process.env.SERVICE_ACCOUNT_KEY_PATH;
  const keyJson = process.env.SERVICE_ACCOUNT_KEY_JSON;
  const credential = keyPath ? fbApp.cert(keyPath) : keyJson ? fbApp.cert(JSON.parse(keyJson)) : fbApp.applicationDefault();
  fbApp.initializeApp({ credential, storageBucket: bucketName });
}
const bucket = fbStorage.getStorage().bucket(bucketName);

const { kgNamespace, createFirestoreKgStore } = await import(new URL("../dist/kg-store/index.js", import.meta.url));
const { getFileRecordStore } = await import(new URL("../dist/storage/index.js", import.meta.url));

const fromNs = kgNamespace(workspace, grade, fromSubject);
const toNs = kgNamespace(workspace, grade, toSubject);
const store = createFirestoreKgStore();
const records = getFileRecordStore();

// ── Relinking ────────────────────────────────────────────────────────────────

// Only a full object URI is rewritten — `gs://<any bucket>/<old ns>/` — never a
// bare mention of the name in prose, which stays the author's to change.
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OLD_LINK = new RegExp(`(gs://[^/\\s"]+/)${escapeRegExp(fromNs)}/`, "g");

function relink(value, counter) {
  if (typeof value === "string") {
    return value.replace(OLD_LINK, (_match, bucketPart) => {
      counter.links += 1;
      return `${bucketPart}${toNs}/`;
    });
  }
  if (Array.isArray(value)) return value.map((item) => relink(item, counter));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, relink(item, counter)]));
  }
  return value;
}

// Mentions of the old name that are not links, reported so a person can decide.
// The new name may START with the old one ("…/maths" → "…/maths-paeem"), so a
// match must not run on into a longer name — otherwise every node's own new
// namespace reads as a leftover mention.
function countBareMentions(value) {
  const text = JSON.stringify(value).replace(new RegExp(`gs://[^/\\s"]+/${escapeRegExp(toNs)}/`, "g"), "");
  return (text.match(new RegExp(`${escapeRegExp(fromNs)}(?![\\w-])`, "g")) ?? []).length;
}

// ── The bucket ───────────────────────────────────────────────────────────────

// Everything a namespace files in the bucket: its documents (pictures included)
// and the legacy history.json. Previews are throwaway and are not carried.
async function listNamespaceObjects(namespace) {
  const [documents] = await bucket.getFiles({ prefix: `${namespace}/documents/` });
  const history = bucket.file(`${namespace}/history.json`);
  const [historyExists] = await history.exists();
  return historyExists ? [...documents, history] : documents;
}

const relativeName = (file, namespace) => file.name.slice(namespace.length + 1);
const md5Of = (file) => file?.metadata?.md5Hash ?? null;

// The new name holds the old file: the same bytes, or a later version of it.
function isCarriedOver(oldFile, newFile) {
  if (!newFile) return false;
  if (md5Of(newFile) === md5Of(oldFile)) return true;
  return Date.parse(newFile.metadata.updated) > Date.parse(oldFile.metadata.updated);
}

async function objectsByRelativeName(namespace) {
  const files = await listNamespaceObjects(namespace);
  return new Map(files.map((file) => [relativeName(file, namespace), file]));
}

// ── Checks ───────────────────────────────────────────────────────────────────

const fromPointer = await store.readPointer(fromNs);
const toPointer = await store.readPointer(toNs);
console.error(`rename-namespace: ${apply ? "APPLY" : "DRY RUN"} — ${clearSource ? "clear the old name's files" : "copy"} '${fromNs}' → '${toNs}'.`);

if (clearSource) {
  await clearOldName();
} else {
  await copyToNewName();
}

// ── Copy ─────────────────────────────────────────────────────────────────────

async function copyToNewName() {
  if (!fromPointer) fail(`'${fromNs}' has no graph in the store.`);
  if (fromPointer.draftSlot) fail(`'${fromNs}' has an open draft — someone's work in progress. Publish or discard it first.`);
  if (toPointer) fail(`'${toNs}' already holds a graph. Pick another name, or remove that graph first.`);

  const slot = fromPointer.publishedSlot;
  const [nodes, edges, meta, config, recordList, recordState, sourceObjects, targetObjects] = await Promise.all([
    store.listNodes(fromNs, slot),
    store.listEdges(fromNs, slot),
    store.readMeta(fromNs, slot),
    store.readConfig(fromNs, slot),
    records.list(fromNs),
    records.state(fromNs),
    objectsByRelativeName(fromNs),
    objectsByRelativeName(toNs),
  ]);

  const counter = { links: 0 };
  const strip = ({ slot: _slot, ...doc }) => ({ ...doc, namespace: toNs });
  const newNodes = nodes.map((node) => relink(strip(node), counter));
  const newEdges = edges.map((edge) => relink(strip(edge), counter));
  const graphLinks = counter.links;
  const newConfig = config ? relink(config, counter) : null;
  const newRecords = recordList.map((record) => relink(record, counter));
  const otherLinks = counter.links - graphLinks;

  // Re-runnable: an object already copied with the same bytes is skipped.
  const toCopy = [...sourceObjects].filter(([name, file]) => md5Of(targetObjects.get(name)) !== md5Of(file));
  const bytes = toCopy.reduce((sum, [, file]) => sum + Number(file.metadata?.size ?? 0), 0);

  console.log(`graph:   ${nodes.length} nodes, ${edges.length} edges from slot '${slot}'; ${graphLinks} picture link(s) relinked.`);
  console.log(`profile: ${config ? `guide of ${config.guide?.length ?? 0} chars` : "no profile cell"}; ${otherLinks} link(s) relinked in the profile and file records.`);
  console.log(`records: ${recordList.length} file record(s); history.json ${recordState.legacyImport ? "already imported (the marker is carried)" : "not yet imported"}.`);
  console.log(`bucket:  ${sourceObjects.size} object(s); ${toCopy.length} to copy (${(bytes / 1e6).toFixed(1)} MB).`);
  const bare = countBareMentions({ newNodes, newConfig, newRecords });
  if (bare > 0) console.log(`note:    ${bare} mention(s) of '${fromNs}' are not file links and were left as written.`);

  if (!apply) {
    console.error("rename-namespace: dry run — nothing written. Re-run with --apply.");
    return;
  }

  // Files first: once the graph exists under the new name, its pictures must resolve.
  let copied = 0;
  for (const [name, file] of toCopy) {
    await file.copy(bucket.file(`${toNs}/${name}`));
    copied += 1;
    if (copied % 100 === 0) console.error(`rename-namespace: copied ${copied}/${toCopy.length} objects…`);
  }

  const newMeta = {
    ...(meta ?? {}),
    seededAt: new Date().toISOString(),
    adapterId: `renamed-from:${fromNs}`,
    nodeCount: newNodes.length,
    edgeCount: newEdges.length,
  };
  await store.writeSlot(toNs, "a", { nodes: newNodes, edges: newEdges, meta: newMeta });
  if (newConfig) await store.writeConfig(toNs, "a", newConfig);
  await store.ensurePointer(toNs, "a");

  if (newRecords.length > 0) await records.putAll(toNs, newRecords);
  if (recordState.legacyImport) await records.markLegacyImported(toNs, recordState.legacyImport);

  await verifyCopy({ nodes, edges, recordList, sourceObjects });
  console.error(`rename-namespace: done. Next: retire the old name — npm run retire:kg -- ${workspace} ${grade} ${fromSubject} --replaced-by ${toSubject} --by <you> --apply`);
}

async function verifyCopy({ nodes, edges, recordList, sourceObjects }) {
  const [copiedNodes, copiedEdges, copiedRecords, copiedObjects] = await Promise.all([
    store.listNodes(toNs, "a"),
    store.listEdges(toNs, "a"),
    records.list(toNs),
    objectsByRelativeName(toNs),
  ]);
  const problems = [];
  if (copiedNodes.length !== nodes.length) problems.push(`${copiedNodes.length} of ${nodes.length} nodes`);
  if (copiedEdges.length !== edges.length) problems.push(`${copiedEdges.length} of ${edges.length} edges`);
  if (copiedRecords.length !== recordList.length) problems.push(`${copiedRecords.length} of ${recordList.length} file records`);
  const missing = [...sourceObjects].filter(([name, file]) => md5Of(copiedObjects.get(name)) !== md5Of(file));
  if (missing.length > 0) problems.push(`${missing.length} object(s) missing or different, e.g. ${missing[0][0]}`);
  if (problems.length > 0) fail(`the copy is incomplete: ${problems.join("; ")}. Re-run with --apply to finish it.`);
  console.log(`checked: '${toNs}' holds ${copiedNodes.length} nodes, ${copiedEdges.length} edges, ${copiedRecords.length} file records and ${copiedObjects.size} objects.`);
}

// ── Clear the old name ───────────────────────────────────────────────────────

// Deletes the old name's bucket files and file records, so a new graph imported
// under that name starts with an empty file list. Refuses unless the new name
// holds every one of them: the same bytes, or a version written after the old one
// (work goes on under the new name once the copy is made, and rewrites its files).
async function clearOldName() {
  if (!toPointer) fail(`'${toNs}' has no graph — the copy has not been made, so nothing may be cleared.`);
  const retired = (await store.listRetirements()).some((retirement) => retirement.namespace === fromNs);
  if (fromPointer && !retired) fail(`'${fromNs}' is still in use (not retired). Retire it before clearing its files.`);

  const [oldRecords, newRecords, oldObjects, newObjects] = await Promise.all([
    records.list(fromNs),
    records.list(toNs),
    objectsByRelativeName(fromNs),
    objectsByRelativeName(toNs),
  ]);
  const newRecordPaths = new Set(newRecords.map((record) => record.relPath));
  const recordsNotCopied = oldRecords.filter((record) => !newRecordPaths.has(record.relPath));
  const objectsNotCopied = [...oldObjects].filter(([name, file]) => !isCarriedOver(file, newObjects.get(name)));
  const rewrittenSince = [...oldObjects].filter(([name, file]) => md5Of(newObjects.get(name)) !== md5Of(file) && isCarriedOver(file, newObjects.get(name)));
  if (recordsNotCopied.length > 0 || objectsNotCopied.length > 0) {
    fail(`'${toNs}' is missing ${recordsNotCopied.length} file record(s) and ${objectsNotCopied.length} object(s) of '${fromNs}' (e.g. ${recordsNotCopied[0]?.relPath ?? objectsNotCopied[0]?.[0]}). Nothing deleted.`);
  }

  console.log(`clear:   ${oldRecords.length} file record(s) and ${oldObjects.size} object(s) under '${fromNs}', every one also under '${toNs}'.`);
  for (const [name, file] of rewrittenSince) {
    console.log(`         ${name}: rewritten under '${toNs}' since (${file.metadata.updated} → ${newObjects.get(name).metadata.updated}); the older one is deleted.`);
  }
  if (!apply) {
    console.error("rename-namespace: dry run — nothing deleted. Re-run with --apply.");
    return;
  }
  if (oldRecords.length > 0) await records.removeAll(fromNs, oldRecords.map((record) => record.relPath));
  for (const [, file] of oldObjects) await file.delete();
  console.error(`rename-namespace: cleared. '${fromNs}' keeps its graph and audit trail until a new import replaces the graph.`);
}
