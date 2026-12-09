/*
 * walk_graph + namespace_stats — the generic graph reads
 *
 * Two layers:
 *   • walkGraph (pure) — BFS mechanics on a small hand-built graph, where every
 *     depth/filter/pagination assertion is exact: direction, edge/label filters,
 *     depth truncation, cursor paging, includeEdges, unknown-node error.
 *   • walkActiveGraph / namespaceStats (integration) — the tool cores against the
 *     seeded CI-maths store: published vs draft slot, the draft role gate, the
 *     orientation snapshot, and namespace scoping.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../index.js";
import { seedStore, seededContexts, fakeStorage, CI_MATHS , withActiveContext as inContext } from "../../__tests__/index.js";
import { newSessionState, runInSession } from "../../context/index.js";
import { subjectDir, KG_FIXTURE } from "../../__tests__/index.js";
import { walkGraph } from "../../curriculum/index.js";
import {
  __setKgStoreForTest, kgNamespace, mintNodeId,
  runGraphMutation, __resetMutationsForTest, __resetDraftTokensForTest,
} from "../../kg-store/index.js";
import { addNode, addNodes, createEdges } from "../../kg-recipes/index.js";
import { __setStorageForTest } from "../../storage/index.js";
import { __setActorForTest, type Actor } from "../../actor.js";
import { activateContext } from "../../activate.js";
import { walkActiveGraph, walkDocument, walkDocumentSection, namespaceStats, exportGraphView, documentOversizeRemedy } from "../graph.js";
import type { KgNodeStore, StoredMeta, MutationGraph } from "../../kg-store/index.js";
import type { StorageAdapter, HistoryFile, CurriculumModel, RawGraphSnapshot } from "../../types.js";

// ── Pure BFS on a hand-built graph ────────────────────────────────────────────
// A tiny content tree: root(Course) → a,b (LessonGrouping) → a1,a2,b1 (Lesson),
// plus one alignment edge a1 → sfi so edge-type filtering has something to skip.
const SAMPLE: RawGraphSnapshot = {
  nodes: [
    { id: "root", labels: ["Course"], properties: {} },
    { id: "a", labels: ["LessonGrouping"], properties: {} },
    { id: "b", labels: ["LessonGrouping"], properties: {} },
    { id: "a1", labels: ["Lesson"], properties: {} },
    { id: "a2", labels: ["Lesson"], properties: {} },
    { id: "b1", labels: ["Lesson"], properties: {} },
    { id: "sfi", labels: ["StandardsFrameworkItem"], properties: {} },
  ],
  relationships: [
    { id: "hasPart:root->a", type: "hasPart", start: "root", end: "a", properties: {} },
    { id: "hasPart:root->b", type: "hasPart", start: "root", end: "b", properties: {} },
    { id: "hasPart:a->a1", type: "hasPart", start: "a", end: "a1", properties: {} },
    { id: "hasPart:a->a2", type: "hasPart", start: "a", end: "a2", properties: {} },
    { id: "hasPart:b->b1", type: "hasPart", start: "b", end: "b1", properties: {} },
    { id: "hasEducationalAlignment:a1->sfi", type: "hasEducationalAlignment", start: "a1", end: "sfi", properties: {} },
  ],
} as unknown as RawGraphSnapshot;

const sampleModel = { rawGraph: SAMPLE } as unknown as CurriculumModel;
const idsOf = (result: { nodes: Array<{ id: string }> }) => result.nodes.map((node) => node.id).sort();

describe("walkGraph (pure BFS)", () => {
  it("walks OUT over hasPart and skips edges not in edgeTypes", () => {
    // includeEdges is opt-in now (edges dominate a page's byte budget), and this
    // case asserts on the edges themselves, so ask for them explicitly.
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], maxDepth: 3, includeEdges: true });
    if ("error" in result) throw new Error(result.error);
    // sfi is reachable only by the alignment edge, which we did not follow.
    expect(idsOf(result)).toEqual(["a", "a1", "a2", "b", "b1", "root"]);
    expect(result.truncated).toBe(false);
    expect(result.edges!.length).toBe(5); // the five hasPart edges
  });

  it("emits only nodeTypes but still traverses THROUGH non-matching nodes", () => {
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], nodeTypes: ["Lesson"] });
    if ("error" in result) throw new Error(result.error);
    // Groupings a,b are walked through but not emitted; only the three Lessons are.
    expect(idsOf(result)).toEqual(["a1", "a2", "b1"]);
  });

  it("walks IN from a leaf up to its ancestors", () => {
    const result = walkGraph(sampleModel, { fromId: "a1", direction: "in", edgeTypes: ["hasPart"] });
    if ("error" in result) throw new Error(result.error);
    expect(idsOf(result)).toEqual(["a", "a1", "root"]);
  });

  it("walks BOTH directions one hop from a middle node (up to its parent, down to its children)", () => {
    const result = walkGraph(sampleModel, { fromId: "a", direction: "both", edgeTypes: ["hasPart"], maxDepth: 1 });
    if ("error" in result) throw new Error(result.error);
    expect(idsOf(result)).toEqual(["a", "a1", "a2", "root"]);
  });

  it("reports truncated when maxDepth cuts the walk", () => {
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], maxDepth: 1 });
    if ("error" in result) throw new Error(result.error);
    expect(idsOf(result)).toEqual(["a", "b", "root"]);
    expect(result.truncated).toBe(true);
  });

  it("pages through the whole walk with a cursor, no overlap or gaps", () => {
    const collected: string[] = [];
    let cursor: string | undefined;
    // Small limit forces multiple pages over the 6-node walk.
    for (let page = 0; page < 10; page++) {
      const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], limit: 2, cursor });
      if ("error" in result) throw new Error(result.error);
      collected.push(...result.nodes.map((node) => node.id));
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    // Every node exactly once.
    expect(collected.sort()).toEqual(["a", "a1", "a2", "b", "b1", "root"]);
    expect(new Set(collected).size).toBe(collected.length);
  });

  it("rejects a malformed cursor", () => {
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", cursor: "!!!not-base64!!!" });
    expect("error" in result && result.error).toMatch(/Invalid cursor/);
  });

  it("omits edges when includeEdges is false", () => {
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], includeEdges: false });
    if ("error" in result) throw new Error(result.error);
    expect(result.edges).toBeUndefined();
  });

  it("returns an error for an unknown fromId", () => {
    const result = walkGraph(sampleModel, { fromId: "nope", direction: "out" });
    expect("error" in result && result.error).toMatch(/not found/);
  });
});

// ── detail: "skeleton" ────────────────────────────────────────────────────────
// Shaped like the live ci/maths-paeem document that motivated the flag: a TLM holding
// many DocumentSections, each carrying a ~3.5 KB authored `assemblyGuide`. At
// that size a 40 KB page fits only a handful of full sections, which is what
// made enumerating a 579-section spine cost ~145 round trips.
const PROSE = "Consigne d'assemblage de la section. ".repeat(95); // ~3.5 KB, as live
const SECTION_COUNT = 30;

const DETAILED: RawGraphSnapshot = {
  nodes: [
    { id: "doc", labels: ["TeachingLearningMaterial"], properties: { description: "Outil de l'élève" } },
    ...Array.from({ length: SECTION_COUNT }, (_unused, index) => ({
      id: `sec-${String(index + 1).padStart(2, "0")}`,
      labels: ["DocumentSection"],
      properties: {
        description: `Leçon ${index + 1} — une section`,
        position: index + 1,
        normalizedType: "container",
        statementType: "Objectif spécifique",
        groupName: "Unité",
        educationalUse: "Assessment",
        content: PROSE,
        metadata: { assemblyGuide: PROSE, summary: "un résumé" },
      },
    })),
  ],
  relationships: Array.from({ length: SECTION_COUNT }, (_unused, index) => ({
    id: `hasPart:doc->sec-${index + 1}`,
    type: "hasPart",
    start: "doc",
    end: `sec-${String(index + 1).padStart(2, "0")}`,
    properties: { note: "kept in full detail" },
  })),
} as unknown as RawGraphSnapshot;
const detailedModel = { rawGraph: DETAILED } as unknown as CurriculumModel;

const sectionOf = (result: { nodes: Array<{ id: string; properties: Record<string, unknown> }> }) =>
  result.nodes.find((node) => node.id === "sec-01")!.properties;

describe("walkGraph detail", () => {
  it("keeps identity, ordinal and kind but drops authored prose at skeleton detail", () => {
    const result = walkGraph(detailedModel, { fromId: "doc", direction: "out", detail: "skeleton" });
    if ("error" in result) throw new Error(result.error);
    const properties = sectionOf(result);

    // Identity + ordinal survive: without these a skeleton could not be read or ordered.
    expect(properties.description).toBe("Leçon 1 — une section");
    expect(properties.position).toBe(1);
    // The kind discriminators the parser itself keys on survive, so a skeleton
    // node still classifies into the right kind.
    expect(properties.normalizedType).toBe("container");
    expect(properties.statementType).toBe("Objectif spécifique");
    expect(properties.groupName).toBe("Unité");
    expect(properties.educationalUse).toBe("Assessment");
    // The prose — 84% of a live ci/maths-paeem page — does not.
    expect(properties.content).toBeUndefined();
    expect(properties.metadata).toBeUndefined();
  });

  it("returns the whole property bag by default, so an existing caller sees no change", () => {
    const result = walkGraph(detailedModel, { fromId: "doc", direction: "out" });
    if ("error" in result) throw new Error(result.error);
    const properties = sectionOf(result);
    expect(properties.content).toBe(PROSE);
    expect((properties.metadata as Record<string, unknown>).assemblyGuide).toBe(PROSE);
  });

  it("keeps edge wiring but drops edge properties at skeleton detail", () => {
    const skeleton = walkGraph(detailedModel, { fromId: "doc", direction: "out", detail: "skeleton", includeEdges: true });
    if ("error" in skeleton) throw new Error(skeleton.error);
    // The wiring is the point of an edge in skeleton detail; its props are not.
    expect(skeleton.edges![0]).toMatchObject({ type: "hasPart", start: "doc" });
    expect(skeleton.edges![0].properties).toEqual({});

    const full = walkGraph(detailedModel, { fromId: "doc", direction: "out", includeEdges: true });
    if ("error" in full) throw new Error(full.error);
    expect(full.edges![0].properties).toEqual({ note: "kept in full detail" });
  });

  it("fits the whole section spine in ONE skeleton page where full detail needs many", () => {
    // This is the defect the flag exists for: the byte budget, not `limit`, is
    // what bounds a page of prose-carrying nodes.
    const full = walkGraph(detailedModel, { fromId: "doc", direction: "out" });
    if ("error" in full) throw new Error(full.error);
    expect(full.truncatedBySize).toBe(true);
    expect(full.nodes.length).toBeLessThan(SECTION_COUNT / 2);

    const skeleton = walkGraph(detailedModel, { fromId: "doc", direction: "out", detail: "skeleton", limit: 500 });
    if ("error" in skeleton) throw new Error(skeleton.error);
    expect(skeleton.truncatedBySize).toBe(false);
    expect(skeleton.nodes).toHaveLength(SECTION_COUNT + 1); // every section plus the TLM
    expect(skeleton.nextCursor).toBeNull();
  });

  it("names detail:'skeleton' in the size hint at full detail, and stops naming it once taken", () => {
    const full = walkGraph(detailedModel, { fromId: "doc", direction: "out" });
    if ("error" in full) throw new Error(full.error);
    expect(full.hint).toMatch(/detail:'skeleton'/);

    // Already at skeleton detail: the prose lever is spent, so the hint must
    // point at the remaining levers instead of advice the caller has taken.
    // TLM_WALK_MAX_PAGE_BYTES forces a trim without needing a huge fixture.
    const previous = process.env.TLM_WALK_MAX_PAGE_BYTES;
    process.env.TLM_WALK_MAX_PAGE_BYTES = "600";
    try {
      const skeleton = walkGraph(detailedModel, { fromId: "doc", direction: "out", detail: "skeleton" });
      if ("error" in skeleton) throw new Error(skeleton.error);
      expect(skeleton.truncatedBySize).toBe(true);
      expect(skeleton.hint).toMatch(/even at detail:'skeleton'/);
      expect(skeleton.hint).not.toMatch(/the lever that actually works/);
    } finally {
      if (previous === undefined) delete process.env.TLM_WALK_MAX_PAGE_BYTES;
      else process.env.TLM_WALK_MAX_PAGE_BYTES = previous;
    }
  });
});

// A wide star: one root with 60 children, to exercise the default page size.
const WIDE: RawGraphSnapshot = {
  nodes: [
    { id: "root", labels: ["Course"], properties: {} },
    ...Array.from({ length: 60 }, (_unused, index) => ({ id: `c${index}`, labels: ["Lesson"], properties: {} })),
  ],
  relationships: Array.from({ length: 60 }, (_unused, index) => ({
    id: `hasPart:root->c${index}`, type: "hasPart", start: "root", end: `c${index}`, properties: {},
  })),
} as unknown as RawGraphSnapshot;
const wideModel = { rawGraph: WIDE } as unknown as CurriculumModel;

describe("walkGraph pagination + overflow flags", () => {
  it("defaults to a 50-node page and flags truncatedByLimit (not depth truncated)", () => {
    const result = walkGraph(wideModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"] });
    if ("error" in result) throw new Error(result.error);
    expect(result.nodes.length).toBe(50);        // default limit, not all 61
    expect(result.truncatedByLimit).toBe(true);  // more remain on the next page
    expect(result.truncated).toBe(false);        // depth cap did NOT cut it
    expect(result.nextCursor).not.toBeNull();
  });

  it("returns everything and clears the flags when the limit covers the walk", () => {
    const result = walkGraph(wideModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], limit: 500 });
    if ("error" in result) throw new Error(result.error);
    expect(result.nodes.length).toBe(61);        // root + 60 children
    expect(result.truncatedByLimit).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it("keeps truncatedByLimit (page) distinct from truncated (depth)", () => {
    // Small graph, maxDepth 1: the depth cap cuts it, but the page limit does not.
    const result = walkGraph(sampleModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], maxDepth: 1 });
    if ("error" in result) throw new Error(result.error);
    expect(result.truncated).toBe(true);
    expect(result.truncatedByLimit).toBe(false);
    expect(result.truncatedBySize).toBe(false); // small nodes never hit the byte budget
  });

  // Fat nodes: a big `content` blob makes each node ~1 KB serialized, so a modest
  // node COUNT still overflows — the byte trim, not `limit`, must cut the page.
  const fatStar = (count: number, fill: string): CurriculumModel => ({
    rawGraph: {
      nodes: [
        { id: "root", labels: ["Course"], properties: {} },
        ...Array.from({ length: count }, (_unused, index) => ({ id: `f${index}`, labels: ["Lesson"], properties: { content: fill } })),
      ],
      relationships: Array.from({ length: count }, (_unused, index) => ({
        id: `hasPart:root->f${index}`, type: "hasPart", start: "root", end: `f${index}`, properties: {},
      })),
    },
  } as unknown as CurriculumModel);

  it("trims a page to the byte budget and tells the caller how to shrink it", () => {
    const fatModel = fatStar(20, "x".repeat(1000));
    process.env.TLM_WALK_MAX_PAGE_BYTES = "3000"; // ~3 KB: only a few fat nodes fit
    try {
      const result = walkGraph(fatModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], limit: 50, includeEdges: false });
      if ("error" in result) throw new Error(result.error);
      expect(result.nodes.length).toBeGreaterThan(0);
      expect(result.nodes.length).toBeLessThan(21);   // budget cut below the 21 available
      expect(result.truncatedBySize).toBe(true);
      expect(result.truncatedByLimit).toBe(true);     // more remain → paginate
      expect(result.hint).toMatch(/byte budget/i);
      expect(result.nextCursor).not.toBeNull();
    } finally {
      delete process.env.TLM_WALK_MAX_PAGE_BYTES;
    }
  });

  it("still pages through every node when the byte budget trims each page", () => {
    const fatModel = fatStar(12, "y".repeat(1000));
    process.env.TLM_WALK_MAX_PAGE_BYTES = "3000";
    try {
      const collected: string[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const result = walkGraph(fatModel, { fromId: "root", direction: "out", edgeTypes: ["hasPart"], limit: 50, includeEdges: false, cursor });
        if ("error" in result) throw new Error(result.error);
        collected.push(...result.nodes.map((node) => node.id));
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      const expected = ["root", ...Array.from({ length: 12 }, (_unused, index) => `f${index}`)].sort();
      expect(collected.sort()).toEqual(expected); // every node, exactly once — no gap, no dup
      expect(new Set(collected).size).toBe(collected.length);
    } finally {
      delete process.env.TLM_WALK_MAX_PAGE_BYTES;
    }
  });
});

// ── Integration: the tool cores against the seeded store ──────────────────────
const CURATOR: Actor = { id: "curator-uid", email: "curator@test", role: "curator", unknown: false };
const SIGNED_IN_NO_ROLE: Actor = { id: "guest-uid", email: "guest@test", unknown: false };

let store: KgNodeStore;
// The fixture contexts this suite asserts against — seeding only these
// keeps each beforeEach off the graphs it never reads. (Seeding a second fixture
// here pushed several tests past the 5s timeout, which is why the per-call
// context suite — which needs two — lives in context-override.test.ts.)
const SEED_CONTEXTS = [CI_MATHS];
const contexts = seededContexts(SEED_CONTEXTS);
const targetCtx = contexts.find((c) => c.grade === "ci" && c.subject === "maths-paeem")!;
const ns = kgNamespace(targetCtx.grade, targetCtx.subject);

async function seedFreshStore(): Promise<KgNodeStore> {
  return seedStore({ only: SEED_CONTEXTS });
}

// The harness session helper, with this suite's context bound in.
const withActiveContext = <T>(actor: Actor | null, fn: () => Promise<T>): Promise<T> =>
  inContext(targetCtx, actor, fn);


// Stage a real draft edit (a new Lesson under the first chapter) so draft-slot
// reads have something to reflect. Returns the new node's id.
async function stageALessonEdit(): Promise<string> {
  const [nodes] = await Promise.all([store.listNodes(ns, "a")]);
  const chapter = nodes.find((node) => (node.labels ?? []).includes("LessonGrouping"))!;
  const newNodeId = mintNodeId();
  const args = { namespace: ns, parentId: chapter.id, label: "Lesson", newNodeId, title: "Draft-only lesson" };
  const preview = await runGraphMutation({ namespace: ns, mutation: addNode, args });
  if (preview.phase !== "preview") throw new Error("expected preview");
  await runGraphMutation({ namespace: ns, mutation: addNode, args, confirm: true, token: preview.confirmationToken });
  return newNodeId;
}

beforeAll(() => { __setStorageForTest(fakeStorage); });
beforeEach(async () => {
  store = await seedFreshStore();
  __setKgStoreForTest(store);
  __resetMutationsForTest();
  __resetDraftTokensForTest();
});
afterAll(() => {
  __setKgStoreForTest(null);
});

describe("namespace_stats", () => {
  it("reports counts, roots, and a closed draft on a fresh seed", async () => {
    const stats = await withActiveContext(CURATOR, namespaceStats);
    expect(stats.namespace).toBe(ns);
    // Reads come from the seed's published slot "a".
    expect(stats.physicalSlot).toBe("a");

    const nodeCounts = stats.nodeCounts as Record<string, number>;
    expect(nodeCounts.Lesson).toBeGreaterThan(0);
    expect(nodeCounts.StandardsFrameworkItem).toBeGreaterThan(0);

    const edgeCounts = stats.edgeCounts as Record<string, number>;
    expect(edgeCounts.hasPart).toBeGreaterThan(0);

    // CI maths has Course roots (the two content roots).
    const roots = stats.roots as Array<{ labels: string[] }>;
    expect(roots.some((root) => root.labels.includes("Course"))).toBe(true);

    expect(stats.draft).toEqual({ open: false });
    expect(stats.coverageFlags as string[]).toContain("no draft open");
  });

  it("reflects an open draft and its staged-edit count", async () => {
    const stats = await withActiveContext(CURATOR, async () => {
      await stageALessonEdit();
      return namespaceStats();
    });
    const draft = stats.draft as { open: boolean; editsStaged?: number };
    expect(draft.open).toBe(true);
    expect(draft.editsStaged!).toBeGreaterThan(0);
    expect(stats.coverageFlags as string[]).not.toContain("no draft open");
  });
});

describe("walk_graph (tool core)", () => {
  it("walks a course subtree from the published slot", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const nodes = await store.listNodes(ns, "a");
      const courseId = nodes.find((node) => (node.labels ?? []).includes("Course"))!.id;
      return walkActiveGraph({ fromId: courseId, direction: "out", edgeTypes: ["hasPart", "hasChild"], maxDepth: 10 });
    });
    expect(result.slot).toBe("published");
    expect(result.physicalSlot).toBe("a"); // published resolves to the seed slot "a"
    expect((result.nodes as unknown[]).length).toBeGreaterThan(0);
  });

  it("returns a no-draft notice for slot:draft when no draft is open", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const nodes = await store.listNodes(ns, "a");
      const courseId = nodes.find((node) => (node.labels ?? []).includes("Course"))!.id;
      return walkActiveGraph({ fromId: courseId, direction: "out", slot: "draft" });
    });
    expect(result.noDraft).toBe(true);
  });

  it("sees a staged edit when walking slot:draft", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const stagedId = await stageALessonEdit();
      const nodes = await store.listNodes(ns, "a");
      const chapter = nodes.find((node) => (node.labels ?? []).includes("LessonGrouping"))!;
      const walked = await walkActiveGraph({ fromId: chapter.id, direction: "out", edgeTypes: ["hasPart"], maxDepth: 2, slot: "draft" });
      return { walked, stagedId };
    });
    const walkedNodeIds = (result.walked.nodes as Array<{ id: string }>).map((node) => node.id);
    expect(walkedNodeIds).toContain(result.stagedId);
    // The draft lives on slot "b" (published is still "a"), so the walk reports it.
    expect(result.walked.physicalSlot).toBe("b");
  });

  it("denies slot:draft to an actor without the draft-read role", async () => {
    const result = await withActiveContext(SIGNED_IN_NO_ROLE, async () => {
      const nodes = await store.listNodes(ns, "a");
      const courseId = nodes.find((node) => (node.labels ?? []).includes("Course"))!.id;
      return walkActiveGraph({ fromId: courseId, direction: "out", slot: "draft" });
    });
    expect(result.phase).toBe("unauthorized");
  });
});

// Stage a minimal document in the draft: a root TeachingLearningMaterial (with an
// assembly guide) that `covers` an existing seeded Course — the simple no-section
// case. Returns the TLM + Course ids. Proves the whole chain the reader depends on
// (add_nodes doc layer → store raw.* → toRawEnvelope → documentSubgraph).
async function stageADocument(): Promise<{ tlmId: string; courseId: string }> {
  const nodes = await store.listNodes(ns, "a");
  const courseId = nodes.find((node) => (node.labels ?? []).includes("Course"))!.id;
  const tlmId = mintNodeId();

  const addArgs = {
    namespace: ns,
    items: [{
      label: "TeachingLearningMaterial", newNodeId: tlmId, title: "Guide de l'enseignant",
      properties: { metadata: { assemblyGuide: "Une leçon par page." } },
    }],
  };
  const addPreview = await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs });
  if (addPreview.phase !== "preview") throw new Error("expected add preview");
  await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs, confirm: true, token: addPreview.confirmationToken });

  const edgeArgs = { namespace: ns, edges: [{ edgeType: "covers", fromId: tlmId, toId: courseId }] };
  const edgePreview = await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs });
  if (edgePreview.phase !== "preview") throw new Error("expected edge preview");
  await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs, confirm: true, token: edgePreview.confirmationToken });

  return { tlmId, courseId };
}

// Hang `count` DocumentSections off a staged TLM, so the document has a real
// section spine to be read one piece at a time.
async function stageSections(tlmId: string, count: number): Promise<string[]> {
  const sectionIds = Array.from({ length: count }, () => mintNodeId());

  const addArgs = {
    namespace: ns,
    items: sectionIds.map((sectionId, index) => ({
      label: "DocumentSection", newNodeId: sectionId, title: `Semaine ${index + 1}`, position: index + 1,
    })),
  };
  const addPreview = await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs });
  if (addPreview.phase !== "preview") throw new Error("expected add preview");
  await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs, confirm: true, token: addPreview.confirmationToken });

  const edgeArgs = { namespace: ns, edges: sectionIds.map((sectionId) => ({ edgeType: "hasPart", fromId: tlmId, toId: sectionId })) };
  const edgePreview = await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs });
  if (edgePreview.phase !== "preview") throw new Error("expected edge preview");
  await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs, confirm: true, token: edgePreview.confirmationToken });

  return sectionIds;
}

describe("walk_document oversize remedy", () => {
  it("sends a section-spined document to walk_document_section, naming the ids' source", async () => {
    const { payload, tlmId } = await withActiveContext(CURATOR, async () => {
      const { tlmId } = await stageADocument();
      await stageSections(tlmId, 3);
      return { payload: await walkDocument({ tlmId, slot: "draft" }), tlmId };
    });

    const remedy = documentOversizeRemedy(payload)!;
    // The generic hint offers node filters this tool does not have. Since the
    // payload self-bounds, reaching this backstop means the envelope itself
    // overflowed — so the remedy names the two moves that remain: a smaller
    // `limit`, or skipping the whole-document read entirely.
    expect(remedy).toMatch(/limit:20/);
    expect(remedy).toMatch(/cursor/);
    expect(remedy).toMatch(/walk_document_section/);
    expect(remedy).toMatch(/walk_graph/);
    expect(remedy).toMatch(/DocumentSection/);
    expect(remedy).toContain(tlmId);
    expect(remedy).toMatch(/3 sections/);
    // It must NOT still claim the tool cannot narrow — it can now.
    expect(remedy).not.toMatch(/no limit or cursor/);
  });

  it("REACHES the caller: the registered tool puts the remedy in the refusal", async () => {
    // The core returning a good string is worthless if the registration forgets to
    // pass it — this drives the real assembled server so that wiring is covered.
    const prior = process.env.TLM_MAX_RESPONSE_BYTES;
    process.env.TLM_MAX_RESPONSE_BYTES = "700"; // force the refusal path
    try {
      const refusal = await withActiveContext(CURATOR, async () => {
        const { tlmId } = await stageADocument();
        await stageSections(tlmId, 3);

        const client = new Client({ name: "test-client", version: "0.0.0" });
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
        await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
        try {
          const result = await client.callTool({ name: "walk_document", arguments: { tlmId, slot: "draft" } });
          return JSON.parse((result as { content: Array<{ text: string }> }).content[0].text) as Record<string, unknown>;
        } finally {
          await client.close();
        }
      });

      expect((refusal.error as { code: string }).code).toBe("RESPONSE_TOO_LARGE");
      expect(refusal.hint).toMatch(/walk_document_section/);
      expect(refusal.hint).not.toMatch(/add\/lower a limit/);
    } finally {
      if (prior === undefined) delete process.env.TLM_MAX_RESPONSE_BYTES;
      else process.env.TLM_MAX_RESPONSE_BYTES = prior;
    }
  });

  it("declines to advise when there is no section spine, leaving the generic hint", async () => {
    const payload = await withActiveContext(CURATOR, async () => {
      const { tlmId } = await stageADocument();
      return walkDocument({ tlmId, slot: "draft" });
    });

    // A Course-fallback document cannot be read section by section, so inventing
    // advice here would send the caller somewhere that does not exist.
    expect(documentOversizeRemedy(payload)).toBeUndefined();
  });
});

describe("walk_document (tool core)", () => {
  it("resolves a staged TLM: its assembly guide + the Course it covers (fallback scope)", async () => {
    // The seeded Course is larger than the default inline budget; raise it so this
    // test can assert the FULLY inlined curriculum (the self-bounding path is the
    // separate test below).
    const prior = process.env.TLM_DOCUMENT_MAX_BYTES;
    process.env.TLM_DOCUMENT_MAX_BYTES = String(64 * 1024 * 1024);
    try {
      const result = await withActiveContext(CURATOR, async () => {
        const { tlmId, courseId } = await stageADocument();
        return { doc: await walkDocument({ tlmId, slot: "draft" }), courseId };
      });
      expect(result.doc.scope).toBe("course");                 // no section spine → Course fallback
      expect(result.doc.assemblyGuide).toBe("Une leçon par page.");
      expect(result.doc.physicalSlot).toBe("b");               // the draft lives on slot "b"
      const curriculumIds = (result.doc.curriculum as { nodes: Array<{ id: string }> }).nodes.map((node) => node.id);
      expect(curriculumIds).toContain(result.courseId);        // the covered Course subtree is resolved
    } finally {
      if (prior === undefined) delete process.env.TLM_DOCUMENT_MAX_BYTES;
      else process.env.TLM_DOCUMENT_MAX_BYTES = prior;
    }
  });

  it("sheds the curriculum FIRST, keeping the document subtree, when only it is over budget", async () => {
    // A budget that the curriculum alone exceeds but the rest fits: tier 2. This
    // is the ordering that matters — the curriculum is the most replaceable part,
    // so it must be the first to go, not the last.
    const prior = process.env.TLM_DOCUMENT_MAX_BYTES;
    process.env.TLM_DOCUMENT_MAX_BYTES = "3000";
    try {
      const result = await withActiveContext(CURATOR, async () => {
        const { tlmId } = await stageADocument();
        return walkDocument({ tlmId, slot: "draft" });
      });
      const curriculum = result.curriculum as { tooLarge?: true; counts?: { nodes: number }; message?: string };
      expect(curriculum.tooLarge).toBe(true);
      expect(curriculum.counts!.nodes).toBeGreaterThan(0);      // the counts survive
      expect(curriculum.message).toMatch(/walk_graph/);         // Course-fallback route (no section spine)
      expect(result.scope).toBe("course");
      // The subtree fits at this budget, so it must NOT have been shed with it.
      expect((result.document as { nodes: unknown[] }).nodes.length).toBeGreaterThan(0);
    } finally {
      if (prior === undefined) delete process.env.TLM_DOCUMENT_MAX_BYTES;
      else process.env.TLM_DOCUMENT_MAX_BYTES = prior;
    }
  });

  it("sheds the document subtree too, rather than letting the response cap withhold everything", async () => {
    const prior = process.env.TLM_DOCUMENT_MAX_BYTES;
    process.env.TLM_DOCUMENT_MAX_BYTES = "1"; // nothing but the envelope can fit
    try {
      const result = await withActiveContext(CURATOR, async () => {
        const { tlmId } = await stageADocument();
        return walkDocument({ tlmId, slot: "draft" });
      });
      const document = result.document as { tooLarge?: true; counts?: { nodes: number }; message?: string };
      expect(document.tooLarge).toBe(true);
      expect(document.counts!.nodes).toBeGreaterThan(0);
      // The subtree is a REDIRECT, not a loss: every node in it is returned by
      // walk_document_section, which the message has to say.
      expect(document.message).toMatch(/walk_document_section/);
      expect(document.message).toMatch(/formatter stack/);
      // The parts nothing else provides still ride at any budget.
      expect(result.assemblyGuide).toBe("Une leçon par page.");
      expect(result.scope).toBe("course");
    } finally {
      if (prior === undefined) delete process.env.TLM_DOCUMENT_MAX_BYTES;
      else process.env.TLM_DOCUMENT_MAX_BYTES = prior;
    }
  });

  it("pages the section spine instead of dropping it, and every section arrives exactly once", async () => {
    // The spine is the one part with no substitute — it IS the fan-out list — so
    // it pages rather than degrading. A tiny budget forces several pages.
    const prior = process.env.TLM_DOCUMENT_MAX_BYTES;
    process.env.TLM_DOCUMENT_MAX_BYTES = "800";
    try {
      const pages = await withActiveContext(CURATOR, async () => {
        const { tlmId } = await stageADocument();
        await stageSections(tlmId, 12);

        const collected: Array<Record<string, unknown>> = [];
        let cursor: string | undefined;
        for (let page = 0; page < 20; page++) {
          const result = await walkDocument({ tlmId, cursor, slot: "draft" });
          collected.push(result);
          if (!result.nextCursor) break;
          cursor = result.nextCursor as string;
        }
        return collected;
      });

      expect(pages.length).toBeGreaterThan(1);            // it really paged
      const seen = pages.flatMap((page) => (page.sections as Array<{ id: string }>).map((section) => section.id));
      expect(seen).toHaveLength(12);                      // no gaps
      expect(new Set(seen).size).toBe(12);                // and no overlap

      // Every page carries the total and the always-riding parts, so a caller
      // reading page 3 alone still knows what document they are in.
      for (const page of pages) {
        expect(page.sectionsTotal).toBe(12);
        expect(page.assemblyGuide).toBe("Une leçon par page.");
      }
      expect(pages[0].sectionsTruncated).toBe(true);
      expect(pages[0].spineNote).toMatch(/of the document's 12 sections/);
      expect(pages[pages.length - 1].nextCursor).toBeUndefined();  // the last page says so
    } finally {
      if (prior === undefined) delete process.env.TLM_DOCUMENT_MAX_BYTES;
      else process.env.TLM_DOCUMENT_MAX_BYTES = prior;
    }
  });

  it("caps the page at `limit` when the caller asks, without any budget pressure", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const { tlmId } = await stageADocument();
      await stageSections(tlmId, 12);
      return walkDocument({ tlmId, limit: 5, slot: "draft" });
    });
    expect((result.sections as unknown[]).length).toBe(5);
    expect(result.sectionsTotal).toBe(12);
    expect(result.sectionsTruncated).toBe(true);
    expect(result.nextCursor).toBeTruthy();
  });

  it("rejects a malformed cursor rather than silently returning the first page", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const { tlmId } = await stageADocument();
      await stageSections(tlmId, 3);
      return walkDocument({ tlmId, cursor: "!!!not-base64!!!", slot: "draft" });
    });
    expect(result.error as string).toMatch(/Invalid cursor/);
  });

  it("rejects a cursor from a DIFFERENT document's spine", async () => {
    // Silently restarting would hand back page 1 of the wrong document, which a
    // caller mid-fan-out has no way to notice.
    const result = await withActiveContext(CURATOR, async () => {
      const { tlmId } = await stageADocument();
      await stageSections(tlmId, 3);
      const foreign = Buffer.from("no-such-section-id", "utf8").toString("base64");
      return walkDocument({ tlmId, cursor: foreign, slot: "draft" });
    });
    expect(result.error as string).toMatch(/not in this document's spine/);
  });

  it("errors clearly for an id that is not a TeachingLearningMaterial", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const nodes = await store.listNodes(ns, "a");
      const lessonId = nodes.find((node) => (node.labels ?? []).includes("Lesson"))!.id;
      return walkDocument({ tlmId: lessonId });
    });
    expect(result.error as string).toMatch(/not found/);
  });

  it("denies slot:draft to an actor without the draft-read role", async () => {
    const result = await withActiveContext(SIGNED_IN_NO_ROLE, async () => walkDocument({ tlmId: "anything", slot: "draft" }));
    expect(result.phase).toBe("unauthorized");
  });
});

// Stage a DocumentSection spine onto the document from stageADocument: one section
// under the TLM (hasPart) that `covers` a seeded Lesson — the document-first anchor
// walk_document_section reads. Returns the section, TLM and lesson ids.
async function stageASection(): Promise<{ sectionId: string; tlmId: string; lessonId: string }> {
  const { tlmId } = await stageADocument();
  const nodes = await store.listNodes(ns, "a");                       // a seeded lesson (present in both slots)
  const lessonId = nodes.find((node) => (node.labels ?? []).includes("Lesson"))!.id;
  const sectionId = mintNodeId();

  const addArgs = {
    namespace: ns,
    items: [{ label: "DocumentSection", newNodeId: sectionId, title: "Fiche 1", properties: { position: 1 } }],
  };
  const addPreview = await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs });
  if (addPreview.phase !== "preview") throw new Error("expected add preview");
  await runGraphMutation({ namespace: ns, mutation: addNodes, args: addArgs, confirm: true, token: addPreview.confirmationToken });

  const edgeArgs = {
    namespace: ns,
    edges: [
      { edgeType: "hasPart", fromId: tlmId, toId: sectionId },
      { edgeType: "covers", fromId: sectionId, toId: lessonId },
    ],
  };
  const edgePreview = await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs });
  if (edgePreview.phase !== "preview") throw new Error("expected edge preview");
  await runGraphMutation({ namespace: ns, mutation: createEdges, args: edgeArgs, confirm: true, token: edgePreview.confirmationToken });

  return { sectionId, tlmId, lessonId };
}

describe("walk_document_section (tool core)", () => {
  it("resolves a staged section: its owning document + the lesson it covers", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const { sectionId, tlmId, lessonId } = await stageASection();
      return { section: await walkDocumentSection({ sectionId, slot: "draft" }), tlmId, lessonId };
    });
    const doc = result.section.document as { id: string } | null;
    expect(doc?.id).toBe(result.tlmId);
    expect(result.section.covers as string[]).toEqual([result.lessonId]);
    expect(result.section.physicalSlot).toBe("b");                    // read from the draft slot
    const curriculumIds = (result.section.curriculum as { nodes: Array<{ id: string }> }).nodes.map((node) => node.id);
    expect(curriculumIds).toContain(result.lessonId);                 // the covered lesson subtree is resolved
  });

  it("errors clearly for an id that is not a DocumentSection", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      const nodes = await store.listNodes(ns, "a");
      const lessonId = nodes.find((node) => (node.labels ?? []).includes("Lesson"))!.id;
      return walkDocumentSection({ sectionId: lessonId });
    });
    expect(result.error as string).toMatch(/not found/);
  });

  it("denies slot:draft to an actor without the draft-read role", async () => {
    const result = await withActiveContext(SIGNED_IN_NO_ROLE, async () => walkDocumentSection({ sectionId: "anything", slot: "draft" }));
    expect(result.phase).toBe("unauthorized");
  });
});

describe("export_graph_view (tool core)", () => {
  const courseId = async (): Promise<string> => {
    const nodes = await store.listNodes(ns, "a");
    return nodes.find((node) => (node.labels ?? []).includes("Course"))!.id;
  };

  // The fixture Course subtree is large, so the happy-path assertions run under a
  // generous byte budget; the size-guard behaviour is asserted separately below
  // with a deliberately tiny budget.
  beforeEach(() => { process.env.TLM_SUBTREE_MAX_BYTES = String(5 * 1024 * 1024); });
  afterAll(() => { delete process.env.TLM_SUBTREE_MAX_BYTES; });

  it("returns a scoped DisplayGraph rooted at fromId", async () => {
    const { result, rootId } = await withActiveContext(CURATOR, async () => {
      const rootId = await courseId();
      return { result: await exportGraphView({ fromId: rootId, maxDepth: 3 }), rootId };
    });
    // The explorer's DisplayGraph shape: nodes/edges plus a meta envelope with a
    // legend taxonomy and the derived view tabs — the same read the /kg route serves.
    const nodes = result.nodes as Array<{ id: string; cat: string }>;
    const meta = result.meta as { taxonomy: unknown[]; viewConfig: { views: unknown[] }; counts: { nodes: number } };
    expect(nodes.length).toBeGreaterThan(1);
    expect(nodes.some((node) => node.id === rootId)).toBe(true);
    expect(meta.taxonomy.length).toBeGreaterThan(0);
    expect(meta.viewConfig.views.length).toBeGreaterThan(0);
    expect(meta.counts.nodes).toBe(nodes.length);
  });

  it("bounds the scope: a shallow depth returns fewer nodes than a deep one", async () => {
    const { shallow, deep } = await withActiveContext(CURATOR, async () => {
      const id = await courseId();
      return {
        shallow: await exportGraphView({ fromId: id, maxDepth: 1 }),
        deep: await exportGraphView({ fromId: id, maxDepth: 6 }),
      };
    });
    expect((shallow.nodes as unknown[]).length).toBeLessThan((deep.nodes as unknown[]).length);
  });

  it("drops the raw props bag by default and includes it when detail:true", async () => {
    const { lean, full } = await withActiveContext(CURATOR, async () => {
      const id = await courseId();
      return {
        lean: await exportGraphView({ fromId: id, maxDepth: 2 }),
        full: await exportGraphView({ fromId: id, maxDepth: 2, detail: true }),
      };
    });
    const propsKeys = (r: Record<string, unknown>) =>
      (r.nodes as Array<{ props: Record<string, unknown> }>).reduce((sum, node) => sum + Object.keys(node.props).length, 0);
    expect(propsKeys(lean)).toBe(0);
    expect(propsKeys(full)).toBeGreaterThan(0);
  });

  it("refuses an oversized slice with a sized, actionable message", async () => {
    const result = await withActiveContext(CURATOR, async () => {
      process.env.TLM_SUBTREE_MAX_BYTES = "2048"; // ~2 KB: a whole-Course subtree cannot fit
      return exportGraphView({ fromId: await courseId(), maxDepth: 8 });
    });
    expect(result.tooLarge).toBe(true);
    expect(result.message as string).toMatch(/budget/i);
    expect((result.counts as { nodes: number }).nodes).toBeGreaterThan(0);
  });

  it("errors clearly for an unknown fromId", async () => {
    const result = await withActiveContext(CURATOR, async () => exportGraphView({ fromId: "does-not-exist" }));
    expect(result.error as string).toMatch(/not found/);
  });
});
