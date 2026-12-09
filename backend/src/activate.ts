/*
 * Layer: app
 *
 * Orchestrates switching the active teaching context: resolve the subject
 * adapter, run the schema guard for the KG source in use, then bind the
 * context and install the adapter. It hydrates the parsed CurriculumModel from
 * the store (the only KG source) and pins it in the session bag, so the (sync)
 * adapter read methods can read from it without needing to become async
 * themselves.
 *
 * This is app-layer composition — it wires the leaf context module to the
 * adapters/ registry and the kg-store service — so it lives at the root
 * alongside index.ts rather than inside context/ (which stays a dependency-
 * light leaf).
 */
import { slug, timed, timedSync } from "./utils/index.js";
import { setActiveContext, setAvailableContexts, listAvailableContexts, getActiveContext, sessionState, type ActiveContext } from "./context/index.js";
import { resolveAdapter, buildAdapterFromStoredProfile, setActiveAdapter } from "./adapters/index.js";
import { getKgStore, kgNamespace, parseNamespace, hashConfig, type StoredRetirement } from "./kg-store/index.js";
import { toRawEnvelope, readCachedModel, writeCachedModel, PRELOADED_MODEL_KEY, PRELOADED_SLOT_KEY, type ModelVersion } from "./curriculum/index.js";
import type { CurriculumModel } from "./types.js";

export type ActivateResult =
  | { ok: true; context: ActiveContext }
  | { ok: false; error: string; available: ActiveContext[] };

// Populate the installed-context list from the KG store: every namespace with a
// pointer, parsed back into a teaching context (catalog partitions filtered
// out). The store is the source of truth for which graphs exist. Throws on a
// store error, leaving the previous list in place. Called once at startup, and
// again by findInstalledContext when a caller names a graph the list lacks —
// an import runs on an operator's laptop and cannot tell the server.
//
// A retired namespace is left out, and remembered so that asking for it by name
// says what replaced it instead of "no graph found" (scripts/retire-kg.mjs).
let retiredNamespaces = new Map<string, StoredRetirement>();

export async function refreshAvailableContexts(): Promise<void> {
  const store = getKgStore();
  const [namespaces, retirements] = await Promise.all([store.listNamespaces(), store.listRetirements()]);
  retiredNamespaces = new Map(retirements.map((retirement) => [retirement.namespace, retirement]));
  const contexts = namespaces
    .filter((namespace) => !retiredNamespaces.has(namespace))
    .map(parseNamespace)
    .filter((c): c is ActiveContext => c !== null)
    .sort((a, b) => a.workspace.localeCompare(b.workspace) || a.grade.localeCompare(b.grade) || a.subject.localeCompare(b.subject));
  setAvailableContexts(contexts);
}

// How long a name that was not in the store stays "known missing" before a
// miss on it re-reads the store's list again. A mistyped name retried in a loop
// costs one Firestore listing a minute, not one per call.
export const RELIST_ON_MISS_INTERVAL_MS = 60_000;

// When each missed name last triggered a re-list, keyed by its namespace.
const lastRelistByName = new Map<string, number>();
// One re-list at a time: simultaneous misses wait on the same store read.
let relistInFlight: Promise<void> | null = null;

// Find an installed context by its slugged parts. On a miss, re-read the store's
// namespace list once (throttled per name) and look again, so a graph imported
// after the server booted is reachable on the first try without a redeploy.
async function findInstalledContext(w: string, g: string, s: string): Promise<ActiveContext | undefined> {
  const matches = (c: ActiveContext) => c.workspace === w && c.grade === g && c.subject === s;
  const known = listAvailableContexts().find(matches);
  if (known) return known;

  const name = kgNamespace(w, g, s);
  // A miss while a re-list is already reading waits for it, even on a throttled name:
  // two calls sent together on a graph just imported must both find it.
  if (!relistInFlight && !claimRelist(name, Date.now())) return undefined;
  try {
    relistInFlight ??= refreshAvailableContexts().finally(() => { relistInFlight = null; });
    await relistInFlight;
  } catch (e) {
    // A store error keeps the old list; the caller refuses as it would have.
    console.error(`[activate] could not re-list namespaces after a miss on '${name}':`, (e as Error).message);
  }
  return listAvailableContexts().find(matches);
}

// May a miss on `name` re-read the store now? Records the attempt (a failed read
// counts too, so a store outage is not hammered either) and drops stale entries
// so a stream of distinct typos cannot grow the map without bound.
function claimRelist(name: string, now: number): boolean {
  const last = lastRelistByName.get(name);
  if (last !== undefined && now - last < RELIST_ON_MISS_INTERVAL_MS) return false;
  for (const [other, at] of lastRelistByName) {
    if (now - at >= RELIST_ON_MISS_INTERVAL_MS) lastRelistByName.delete(other);
  }
  lastRelistByName.set(name, now);
  return true;
}

// Tests only: forget every throttled name, so one suite's misses don't
// suppress the next suite's re-list.
export function __resetRelistThrottleForTest(): void {
  lastRelistByName.clear();
  relistInFlight = null;
}

function retiredMessage(retirement: StoredRetirement): string {
  const day = retirement.at.slice(0, 10);
  return `'${retirement.namespace}' was retired on ${day} and replaced by '${retirement.replacedBy}'. ` +
    `Its content lives on there: set_context to '${retirement.replacedBy}' and find it with namespace_stats or find_node.`;
}

export async function activateContext(workspace: string, grade: string, subject: string): Promise<ActivateResult> {
  const w = slug(workspace), g = slug(grade), s = slug(subject);
  const match = await findInstalledContext(w, g, s);
  const available = listAvailableContexts();
  const retirement = retiredNamespaces.get(kgNamespace(w, g, s));
  if (!match && retirement) return { ok: false, error: retiredMessage(retirement), available };
  if (!match) return { ok: false, error: `No graph found in the store for workspace '${workspace}' / grade '${grade}' / subject '${subject}'. Import it first.`, available };

  // The in-repo adapter is the registration check (a subject with no profile is
  // unsupported); below it is REPLACED by an adapter built from the namespace's
  // stored profile cell (the store is the source of truth for a live server).
  let adapter = resolveAdapter(match.workspace, match.grade, match.subject);
  if (!adapter) return { ok: false, error: `A graph exists for '${match.grade}/${match.subject}', but no subject adapter is registered for it. This grade/subject is not supported yet.`, available };

  // ── Hydrate from the store ──────────────────────────────────────────────────
  // Read the PUBLISHED slot (generation always reads published; draft reads go
  // through the lifecycle API). The pointer's presence is the "namespace exists"
  // check — discovery already listed it, but a concurrent delete could race, so
  // we still verify.
  const ns = kgNamespace(match.workspace, match.grade, match.subject);
  let pointer;
  try {
    pointer = await getKgStore().readPointer(ns);
  } catch (e) {
    return { ok: false, error: `Could not reach the KG store for '${match.grade}/${match.subject}': ${(e as Error).message}`, available };
  }
  if (!pointer) return { ok: false, error: `No graph in the store for namespace '${ns}'. Import it first.`, available };
  const publishedSlot = pointer.publishedSlot;
  // Meta and config are FIELDS ON THE POINTER DOCUMENT, so these two are cheap
  // single-doc reads — unlike listNodes/listEdges below, which pull thousands.
  const [meta, storedConfig] = await timed("activate.readStamp", () => Promise.all([
    getKgStore().readMeta(ns, publishedSlot),
    getKgStore().readConfig(ns, publishedSlot),
  ]));
  if (!meta) return { ok: false, error: `The pointer for '${ns}' says slot '${publishedSlot}' is published, but that slot has no meta — the graph is corrupt. Re-import it.`, available };
  // The SUBJECT PROFILE is authored data on the published slot. Build the adapter
  // from that stored profile so a published profile edit takes effect with no
  // redeploy; a namespace with no cell falls back to the in-repo literal.
  if (storedConfig) {
    try {
      adapter = buildAdapterFromStoredProfile(match.workspace, match.grade, match.subject, storedConfig);
    } catch (e) {
      return { ok: false, error: `The stored subject profile for '${ns}' is invalid and would mis-parse: ${(e as Error).message}. Fix it via edit_profile or re-import.`, available };
    }
  }
  // Reuse the last hydration when nothing that feeds it has moved. The profile
  // hash is part of the key because a profile-only publish leaves the graph hash
  // untouched, yet the profile is what drives adapter.parse.
  const version: ModelVersion = {
    publishedSlot,
    contentHash: meta.contentHash,
    configHash: hashConfig(storedConfig ?? null),
  };

  let preloadedModel = readCachedModel(ns, version);
  if (!preloadedModel) {
    // The store holds the full raw graph; reconstruct the LC envelope and parse
    // it into the spine model (non-spine nodes are dropped by parse).
    const [nodes, edges] = await timed("activate.readGraph", () => Promise.all([
      getKgStore().listNodes(ns, publishedSlot),
      getKgStore().listEdges(ns, publishedSlot),
    ]));
    preloadedModel = timedSync("activate.parse", () => adapter.parse(toRawEnvelope({ nodes, edges })));
    writeCachedModel(ns, version, preloadedModel);
  }

  const bound = setActiveContext(match.workspace, match.grade, match.subject); // clears the session bag
  if (!bound.ok) return bound;
  // The bag is now clean — install the preloaded model AFTER binding so the
  // just-run bag.clear() doesn't wipe it. Stamp the slot we hydrated from next
  // to it so the read tools can report the true origin of published reads.
  sessionState().bag.set(PRELOADED_MODEL_KEY, preloadedModel);
  sessionState().bag.set(PRELOADED_SLOT_KEY, publishedSlot);
  setActiveAdapter(adapter);
  return { ok: true, context: bound.context };
}

// Re-hydrate the ACTIVE context's published read model from the store, replacing
// the snapshot pinned at set_context. The published model is a session-scoped
// snapshot (parsed once, read synchronously); publish_draft flips the published
// pointer in the store WITHOUT touching that snapshot, so in-session published
// reads (walk_graph / namespace_stats / generation) would otherwise keep serving
// the pre-publish slot. Calling this at the end of a successful publish re-reads
// the now-current published slot (and rebuilds the adapter from the freshly
// published profile cell, so a published profile edit also lands in-session).
// A no-op with an ok:false result when there is no active context to refresh.
export async function refreshActiveContext(): Promise<ActivateResult> {
  const ctx = getActiveContext();
  if (!ctx) return { ok: false, error: "No active context to refresh.", available: listAvailableContexts() };
  return activateContext(ctx.workspace, ctx.grade, ctx.subject);
}
