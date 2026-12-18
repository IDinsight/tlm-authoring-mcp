#!/usr/bin/env node
/**
 * record-fiches — put a batch of laid-out fiches into their graph's documents bucket and record
 * each one as a « produced » file on the section of the fiche document that covers its séance.
 *
 * It does, per file, what create_upload_url + log_generation do through the connector: write the
 * .docx under documents/<relPath>, record it (md5 read back from the bucket, documentId, scope
 * node), and append one `file` audit event. Doing 1,600 of those through the connector is 6,400
 * calls; here the records are written in chunks, after one read of what the namespace holds.
 *
 * Refuses to touch a path that is already recorded and a section that already has a file for
 * this document: a new fiche over an old one should go through log_generation, which marks the
 * old one replaced. Dry run unless --apply.
 *
 *   node scripts/audit/fiche/record-fiches.mjs <workspace> <grade> <subject> <plan.json> [--apply]
 *
 * plan.json: [{ docx: "<absolute path>", relPath, nodeId, documentId, variant, heading }]
 * `variant` is the fiche's language as its layout declares it (« FR »): a record without one is
 * « unfiled », the current file of nothing.
 * Env (same as the server): SERVICE_ACCOUNT_KEY_PATH (or SERVICE_ACCOUNT_KEY_JSON),
 * FIREBASE_STORAGE_BUCKET, TLM_BUCKET_PREFIX.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const RECORDS_PER_WRITE = 100;
const UPLOADS_AT_ONCE = 16;
// Who the records and the audit trail name: this script, run by an operator with the key.
const SCRIPT_ACTOR = { id: "script:record-fiches", email: null, tokenIssuer: null, role: null, superAdmin: false, unknown: false };

function fail(message) {
  console.error(`record-fiches: ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const [workspace, grade, subject, planPath] = args.filter((arg) => arg !== "--apply");
if (!planPath) fail("expected `<workspace> <grade> <subject> <plan.json>` (plus --apply).");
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

const dist = (path) => import(new URL(`../../../dist/${path}`, import.meta.url));
const { setAvailableContexts, setActiveContext, activeNamespaceKey, docKey } = await dist("context/index.js");
const { getStorageAdapter, getFileRecordStore, listEntries } = await dist("storage/index.js");
const { createFirestoreKgStore } = await dist("kg-store/index.js");

setAvailableContexts([{ workspace, grade, subject }]);
const activated = setActiveContext(workspace, grade, subject);
if (!activated.ok) fail(activated.error);
const namespace = activeNamespaceKey();

const plan = JSON.parse(readFileSync(planPath, "utf8"));
if (plan.some((item) => !item.variant)) fail("every plan entry needs a `variant`, or its file is recorded as unfiled.");

// What the namespace already holds. listEntries also runs the one-time history.json import.
const existing = await listEntries();
const takenPaths = new Set(existing.map((entry) => entry.relPath));
const coveredSections = new Set(existing.filter((entry) => entry.documentId).map((entry) => `${entry.documentId}|${entry.nodeId}`));
const clashes = plan.filter((item) => takenPaths.has(item.relPath) || coveredSections.has(`${item.documentId}|${item.nodeId}`));
console.log(`${namespace}: ${existing.length} files recorded; ${plan.length} to add; ${clashes.length} would clash.`);
if (clashes.length) fail(`already recorded, e.g. ${clashes.slice(0, 3).map((item) => item.relPath).join(", ")}`);
if (!apply) {
  console.log("Dry run: nothing written. Re-run with --apply.");
  process.exit(0);
}

// 1. The files, a few at a time.
for (let start = 0; start < plan.length; start += UPLOADS_AT_ONCE) {
  await Promise.all(plan.slice(start, start + UPLOADS_AT_ONCE).map((item) =>
    bucket.file(docKey(item.relPath)).save(readFileSync(item.docx), { contentType: DOCX_TYPE, resumable: false })));
  process.stdout.write(`\ruploaded ${Math.min(start + UPLOADS_AT_ONCE, plan.length)}/${plan.length}`);
}
console.log();

// 2. The records, built the way recordContent builds them, md5 read back from the bucket.
const storage = getStorageAdapter();
const now = new Date().toISOString();
const entries = [];
for (const item of plan) {
  const md5 = await storage.getObjectMd5(item.relPath);
  if (md5 == null) fail(`${item.relPath} is not in the bucket after upload.`);
  entries.push({
    id: item.relPath, relPath: item.relPath, nodeId: item.nodeId, md5,
    updated: now, source: "pipeline", recordedAt: now, content: { summary: item.heading },
    documentId: item.documentId, variant: item.variant, recordedBy: { id: SCRIPT_ACTOR.id, email: null },
  });
}
const records = getFileRecordStore();
for (let start = 0; start < entries.length; start += RECORDS_PER_WRITE) {
  await records.putAll(namespace, entries.slice(start, start + RECORDS_PER_WRITE));
  process.stdout.write(`\rrecorded ${Math.min(start + RECORDS_PER_WRITE, entries.length)}/${entries.length}`);
}
console.log();

// 3. One `file` audit event per file, as log_generation writes.
const kgStore = createFirestoreKgStore();
let seq = 0;
for (const entry of entries) {
  await kgStore.appendAudit({
    id: randomUUID(), ts: new Date().toISOString(), seq: seq++, actor: SCRIPT_ACTOR, namespace,
    eventType: "file", fileEvent: "recorded", filePath: entry.relPath, fileMd5: entry.md5,
  });
}
console.log(`audited ${entries.length}. Done: ${entries.length} fiches recorded as produced in ${namespace}.`);
