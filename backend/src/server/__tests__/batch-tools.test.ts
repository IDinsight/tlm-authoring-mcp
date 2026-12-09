/*
 * add_nodes / create_edges / edit_nodes tool cores — returnMode, idempotency, two-phase integrity
 *
 * Drives the exported cores (runAddNodes / runCreateEdges / runEditNodes) against the seeded
 * CI-maths store, exercising the tool-layer behaviour the framework tests don't:
 *   • returnMode — "summary" omits the diff and carries counts; "full" adds the diff.
 *   • idempotency — a keyed confirm replays instead of REPLAY; a reused key with a
 *     different payload is a mismatch; no key keeps strict single-use; TTL evicts.
 *   • two-phase integrity — a no-confirm call stages NOTHING (the reported
 *     "dry-run applied anyway" bug, asserted via namespace_stats.draft).
 *   • token-only confirm — a batch past the park threshold confirms with the token
 *     alone, the way the dry-run's own instructions say to.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { seedStore, seededContexts, fakeStorage, CI_MATHS , withActiveContext as inContext } from "../../__tests__/index.js";
import { newSessionState, runInSession } from "../../context/index.js";
import { subjectDir, KG_FIXTURE } from "../../__tests__/index.js";
import { __setKgStoreForTest, kgNamespace, __resetMutationsForTest, __resetDraftTokensForTest } from "../../kg-store/index.js";
import { __setStorageForTest } from "../../storage/index.js";
import { __setActorForTest, type Actor } from "../../actor.js";
import { activateContext } from "../../activate.js";
import { runAddNodes } from "../authoring.js";
import { runCreateEdges } from "../structural.js";
import { runEditNodes } from "../recipes.js";
import { namespaceStats } from "../graph.js";
import { __resetIdempotencyForTest, __setIdempotencyNowForTest } from "../idempotency.js";
import type { KgNodeStore, StoredMeta } from "../../kg-store/index.js";
import type { StorageAdapter, HistoryFile } from "../../types.js";

const CURATOR: Actor = { id: "curator-uid", email: "curator@test", role: "curator", unknown: false };

let store: KgNodeStore;
// The fixture contexts this suite asserts against — seeding only these
// keeps each beforeEach off the graphs it never reads.
const SEED_CONTEXTS = [CI_MATHS];
const contexts = seededContexts(SEED_CONTEXTS);
const targetCtx = contexts.find((c) => c.grade === "ci" && c.subject === "maths-paeem")!;
const ns = kgNamespace(targetCtx.grade, targetCtx.subject);

async function seedFreshStore(): Promise<KgNodeStore> {
  return seedStore({ only: SEED_CONTEXTS });
}

// The harness session helper, with this suite's context and actor bound in.
const withActiveContext = <T>(fn: () => Promise<T>): Promise<T> =>
  inContext(targetCtx, CURATOR, fn);

// A stable existing parent (the first chapter) to attach batch nodes under.
async function firstChapterId(): Promise<string> {
  const nodes = await store.listNodes(ns, "a");
  const chapter = nodes.find(
    (node) => (node.labels ?? []).includes("LessonGrouping"),
  );
  return chapter!.id;
}

// N add_nodes items creating Lessons under one parent.
const lessonItems = (parentId: string, count: number) =>
  Array.from({ length: count }, (_unused, index) => ({ kind: "Lesson", parentId, description: `Batch lesson ${index + 1}` }));

// Preview an add_nodes batch, then confirm it (echoing the minted ids). Returns
// both responses. Optional idempotencyKey is applied on the confirm.
async function addNodesPreviewThenConfirm(items: ReturnType<typeof lessonItems>, opts: { key?: string } = {}) {
  const preview = await runAddNodes({ items });
  const confirm = await runAddNodes({
    items,
    confirm: true,
    confirmationToken: preview.confirmationToken as string,
    mintedNodeIds: preview.mintedNodeIds as string[],
    idempotencyKey: opts.key,
  });
  return { preview, confirm };
}

beforeAll(() => { __setStorageForTest(fakeStorage); });
beforeEach(async () => {
  store = await seedFreshStore();
  __setKgStoreForTest(store);
  __resetMutationsForTest();
  __resetDraftTokensForTest();
  __resetIdempotencyForTest();
});
afterAll(() => {
  __setKgStoreForTest(null);
});

describe("returnMode", () => {
  it("summary (default) omits the diff and returns counts", async () => {
    const result = await withActiveContext(async () => runAddNodes({ items: lessonItems(await firstChapterId(), 3) }));
    expect(result.diff).toBeUndefined();
    expect(result.counts).toEqual({ nodesAdded: 3, edgesAdded: 3, nodesChanged: 0, nodesRemoved: 0, edgesRemoved: 0 });
    // Everything a caller needs to progress is still present.
    expect(typeof result.confirmationToken).toBe("string");
    expect((result.mintedNodeIds as string[]).length).toBe(3);
  });

  it("full returns the diff alongside the SAME counts", async () => {
    const result = await withActiveContext(async () => runAddNodes({ items: lessonItems(await firstChapterId(), 3), returnMode: "full" }));
    expect(result.diff).toBeDefined();
    const diff = result.diff as { nodes: { added: unknown[] }; edges: { added: unknown[] } };
    expect(diff.nodes.added.length).toBe(3);
    expect(result.counts).toEqual({ nodesAdded: 3, edgesAdded: 3, nodesChanged: 0, nodesRemoved: 0, edgesRemoved: 0 });
  });

  it("edit_nodes summary counts every node the batch changed", async () => {
    const result = await withActiveContext(async () => {
      const lessonIds = (await store.listNodes(ns, "a"))
        .filter((node) => (node.labels ?? []).includes("Lesson"))
        .slice(0, 3)
        .map((node) => node.id);
      return runEditNodes({ items: lessonIds.map((nodeId) => ({ nodeId, summary: "Résumé commun." })) });
    });
    expect(result.diff).toBeUndefined();
    expect(result.counts).toMatchObject({ nodesChanged: 3, nodesAdded: 0, nodesRemoved: 0 });
  });

  it("create_edges summary carries counts and no diff", async () => {
    const result = await withActiveContext(async () => {
      const nodes = await store.listNodes(ns, "a");
      const edgeType = (await store.listEdges(ns, "a"))[0].type;
      // Two fresh edges of an observed type between existing, unconnected nodes.
      const [a, b, c] = nodes.map((node) => node.id);
      return runCreateEdges({ edges: [{ edgeType, fromId: a, toId: b }, { edgeType, fromId: a, toId: c }] });
    });
    // These particular pairs may already be linked in the seed; assert the shape,
    // not the count — summary must have counts and no diff regardless.
    expect(result.diff).toBeUndefined();
    expect(result.counts).toBeDefined();
  });
});

describe("idempotency", () => {
  it("replays a keyed confirm (same key + payload) with no double-apply", async () => {
    const outcome = await withActiveContext(async () => {
      const items = lessonItems(await firstChapterId(), 2);
      const preview = await runAddNodes({ items });

      // A real retry re-sends the IDENTICAL request: same token, same minted ids,
      // same key. The first applies; the second replays the stored summary.
      const confirmArgs = {
        items, confirm: true,
        confirmationToken: preview.confirmationToken as string,
        mintedNodeIds: preview.mintedNodeIds as string[],
        idempotencyKey: "key-A",
      };
      const confirm = await runAddNodes(confirmArgs);
      const replay = await runAddNodes(confirmArgs);
      const applyRecords = await store.listAudit({ namespace: ns, eventType: "apply" });
      return { confirm, replay, applyCount: applyRecords.length };
    });

    expect(outcome.confirm.ok).toBe(true);
    expect(outcome.replay.replayed).toBe(true);
    expect(outcome.replay.ok).toBe(true);
    expect(outcome.replay.counts).toEqual(outcome.confirm.counts);
    expect(outcome.applyCount).toBe(1); // recorded once — no double audit
  });

  it("rejects a reused key with a different payload (IDEMPOTENCY_KEY_MISMATCH)", async () => {
    const outcome = await withActiveContext(async () => {
      const parentId = await firstChapterId();
      const { confirm } = await addNodesPreviewThenConfirm(lessonItems(parentId, 2), { key: "key-B" });

      // A DIFFERENT batch, same key.
      const otherItems = lessonItems(parentId, 3);
      const preview = await runAddNodes({ items: otherItems });
      const mismatch = await runAddNodes({
        items: otherItems, confirm: true,
        confirmationToken: preview.confirmationToken as string,
        mintedNodeIds: preview.mintedNodeIds as string[],
        idempotencyKey: "key-B",
      });
      const applyRecords = await store.listAudit({ namespace: ns, eventType: "apply" });
      return { confirm, mismatch, applyCount: applyRecords.length };
    });

    expect(outcome.mismatch.ok).toBe(false);
    expect(outcome.mismatch.code).toBe("IDEMPOTENCY_KEY_MISMATCH");
    // The original applied summary is attached; the new batch was NOT applied.
    expect((outcome.mismatch.original as { counts: unknown }).counts).toEqual(outcome.confirm.counts);
    expect(outcome.applyCount).toBe(1);
  });

  it("without a key, a reused token still returns REPLAY (strict single-use)", async () => {
    const replay = await withActiveContext(async () => {
      const items = lessonItems(await firstChapterId(), 1);
      const preview = await runAddNodes({ items });
      const args = { items, confirm: true, confirmationToken: preview.confirmationToken as string, mintedNodeIds: preview.mintedNodeIds as string[] };
      await runAddNodes(args);          // first confirm applies
      return runAddNodes(args);         // second confirm — no key
    });
    expect(replay.ok).toBe(false);
    expect(replay.code).toBe("REPLAY");
  });

  it("expires a key after its TTL (a later reuse applies fresh, not a mismatch)", async () => {
    const outcome = await withActiveContext(async () => {
      const parentId = await firstChapterId();
      await addNodesPreviewThenConfirm(lessonItems(parentId, 1), { key: "key-C" }); // recorded at t0

      // Jump the idempotency clock past the 24h TTL.
      const past = Date.now() + 25 * 60 * 60 * 1000;
      __setIdempotencyNowForTest(() => past);

      // A NEW batch reusing the key: the old entry has expired, so this is a fresh
      // apply (not a mismatch, which is what a live stale entry would produce).
      const items = lessonItems(parentId, 2);
      const preview = await runAddNodes({ items });
      const fresh = await runAddNodes({
        items, confirm: true,
        confirmationToken: preview.confirmationToken as string,
        mintedNodeIds: preview.mintedNodeIds as string[],
        idempotencyKey: "key-C",
      });
      const applyRecords = await store.listAudit({ namespace: ns, eventType: "apply" });
      return { fresh, applyCount: applyRecords.length };
    });

    expect(outcome.fresh.ok).toBe(true);
    expect(outcome.fresh.replayed).toBeUndefined();
    expect(outcome.applyCount).toBe(2); // two real applies, not a replay
  });
});

describe("two-phase integrity", () => {
  it("a no-confirm call stages NOTHING on the draft", async () => {
    const outcome = await withActiveContext(async () => {
      const before = await namespaceStats();
      const parentId = await firstChapterId();

      // Several dry-runs across both batch tools — none may open a draft.
      await runAddNodes({ items: lessonItems(parentId, 5) });
      await runAddNodes({ items: lessonItems(parentId, 5), returnMode: "full" });
      await runCreateEdges({ edges: [{ edgeType: (await store.listEdges(ns, "a"))[0].type, fromId: parentId, toId: parentId }] });

      const after = await namespaceStats();
      return { before: before.draft, after: after.draft };
    });
    expect(outcome.before).toEqual({ open: false });
    expect(outcome.after).toEqual({ open: false }); // dry-runs staged nothing
  });
});

// The wrapper-park mechanism: a LARGE add_nodes / create_edges dry-run parks its
// built args + minted-id echoes server-side so the confirm needs ONLY the token.
// Small batches keep the re-send path (the mechanism is a no-op there).
describe("token-only confirm — batch wrapper parking", () => {
  // A batch big enough to cross the default 4 KB store threshold — long
  // descriptions on each item push the BUILT-args JSON well past it (measured
  // by shouldStorePayload against the args runBatchMutation forwards).
  const bigItems = (parentId: string, count: number) =>
    Array.from({ length: count }, (_unused, index) => ({
      kind: "Lesson", parentId,
      description: `Batch lesson ${index + 1} — ${"x".repeat(600)}`,
    }));

  it("add_nodes: a large batch is parked; confirm applies token-only (no items, no mintedNodeIds)", async () => {
    const outcome = await withActiveContext(async () => {
      const parentId = await firstChapterId();
      const items = bigItems(parentId, 8);
      const preview = await runAddNodes({ items });
      // Confirm carrying JUST the token — no items, no mintedNodeIds.
      const confirm = await runAddNodes({ confirm: true, confirmationToken: preview.confirmationToken as string });
      return { preview, confirm };
    });
    expect(outcome.preview.payloadStored).toBe(true);
    // The apply must still surface the real minted ids (reconstructed from the parked context).
    expect(Array.isArray(outcome.confirm.mintedNodeIds)).toBe(true);
    expect((outcome.confirm.mintedNodeIds as string[]).length).toBe(8);
    expect(outcome.confirm.ok).toBe(true);
    expect((outcome.confirm.counts as { nodesAdded: number }).nodesAdded).toBe(8);
  });

  it("edit_nodes: a bulk content rewrite is parked; confirm applies token-only (no items)", async () => {
    const outcome = await withActiveContext(async () => {
      const lessonIds = (await store.listNodes(ns, "a"))
        .filter((node) => (node.labels ?? []).includes("Lesson"))
        .slice(0, 8)
        .map((node) => node.id);
      // Long rewritten bodies — the payload the parking mechanism exists for.
      const items = lessonIds.map((nodeId, index) => ({ nodeId, content: `Corps ${index + 1} — ${"x".repeat(600)}` }));
      const preview = await runEditNodes({ items });
      const confirm = await runEditNodes({ confirm: true, confirmationToken: preview.confirmationToken as string });
      return { preview, confirm, count: lessonIds.length };
    });
    expect(outcome.count).toBe(8);
    expect(outcome.preview.payloadStored).toBe(true);
    expect(outcome.confirm.ok).toBe(true);
    expect((outcome.confirm.counts as { nodesChanged: number }).nodesChanged).toBe(8);
  });

  it("add_nodes: a small batch stays on the re-send path (payloadStored:false)", async () => {
    const outcome = await withActiveContext(async () => {
      const parentId = await firstChapterId();
      // Two short items → well under the 4 KB threshold.
      const items = [{ kind: "Lesson", parentId, description: "tiny" }];
      const preview = await runAddNodes({ items });
      // Token-only confirm on a re-send-mode token must reject (parked context is absent).
      const tokenOnly = await runAddNodes({ confirm: true, confirmationToken: preview.confirmationToken as string });
      return { preview, tokenOnly };
    });
    expect(outcome.preview.payloadStored).toBe(false);
    expect(outcome.tokenOnly.ok).toBe(false); // no parked context → framework's re-send path fails args-hash
  });

  it("add_nodes: a large batch keyed by idempotencyKey replays token-only", async () => {
    const outcome = await withActiveContext(async () => {
      const parentId = await firstChapterId();
      const items = bigItems(parentId, 8);
      const preview = await runAddNodes({ items });
      const token = preview.confirmationToken as string;
      // Two token-only confirms with the SAME idempotencyKey. First applies; second replays.
      const first = await runAddNodes({ confirm: true, confirmationToken: token, idempotencyKey: "key-park-1" });
      const replay = await runAddNodes({ confirm: true, confirmationToken: token, idempotencyKey: "key-park-1" });
      const applyRecords = await store.listAudit({ namespace: ns, eventType: "apply" });
      return { first, replay, applyCount: applyRecords.length };
    });
    expect(outcome.first.ok).toBe(true);
    expect(outcome.replay.ok).toBe(true);
    expect(outcome.replay.replayed).toBe(true);
    expect(outcome.applyCount).toBe(1);
  });

  it("create_edges: a large batch is parked; confirm applies token-only (no edges)", async () => {
    const outcome = await withActiveContext(async () => {
      // Author a big pool of leaf lessons first, so we can create many edges from them.
      const parentId = await firstChapterId();
      const items = bigItems(parentId, 40);   // 40 nodes → enough distinct ids for many edges
      const seedPreview = await runAddNodes({ items });
      await runAddNodes({ confirm: true, confirmationToken: seedPreview.confirmationToken as string });
      const mintedIds = seedPreview.mintedNodeIds as string[];
      // ~39 edges of {edgeType,fromId,toId,properties} at ~130 chars each → over 4 KB.
      const edges = mintedIds.slice(0, -1).map((from, index) => ({
        edgeType: "relatesTo", fromId: from, toId: mintedIds[index + 1],
      }));
      const preview = await runCreateEdges({ edges });
      const confirm = await runCreateEdges({ confirm: true, confirmationToken: preview.confirmationToken as string });
      return { preview, confirm, edgeCount: edges.length };
    });
    expect(outcome.preview.payloadStored).toBe(true);
    expect(outcome.confirm.ok).toBe(true);
    expect((outcome.confirm.counts as { edgesAdded: number }).edgesAdded).toBe(outcome.edgeCount);
  });
});

describe("token-only confirm on a parked batch", () => {
  // A batch big enough to be parked server-side tells the caller to confirm with
  // ONLY confirm + token. That instruction was unfollowable: the parked payload
  // came back from the store with its undefined optionals stripped (add_nodes
  // builds title_en/position/via on every item), so the confirm re-hashed a
  // different value than the token carried and died ARGS_MISMATCH. Reproduced
  // live on any batch over ~6 items.
  it("applies when the caller re-sends nothing but the token", async () => {
    await withActiveContext(async () => {
      const items = lessonItems(await firstChapterId(), 40);
      const preview = await runAddNodes({ items });
      expect(preview.payloadStored).toBe(true);
      expect(preview.confirmationToken).toBeTruthy();

      const confirm = await runAddNodes({ confirm: true, confirmationToken: preview.confirmationToken as string });
      expect(confirm).toMatchObject({ phase: "apply", ok: true });
      expect(confirm.code).toBeUndefined();
      expect((confirm.counts as { nodesAdded: number }).nodesAdded).toBe(40);
    });
  });

  it("still accepts the re-send path for the same parked batch", async () => {
    await withActiveContext(async () => {
      const items = lessonItems(await firstChapterId(), 40);
      const preview = await runAddNodes({ items });
      const confirm = await runAddNodes({
        items, confirm: true,
        confirmationToken: preview.confirmationToken as string,
        mintedNodeIds: preview.mintedNodeIds as string[],
      });
      expect(confirm).toMatchObject({ phase: "apply", ok: true });
    });
  });

  it("leaves a small batch on the cheap re-send path (nothing parked)", async () => {
    await withActiveContext(async () => {
      const preview = await runAddNodes({ items: lessonItems(await firstChapterId(), 2) });
      expect(preview.payloadStored).toBe(false);
    });
  });
});
