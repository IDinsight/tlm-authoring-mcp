/*
 * stageAdditions: a new subtree (a new edition's course) reaches a graph experts
 * are editing as a DRAFT edit, and nothing already in the graph is touched —
 * not even a node whose prepared copy now reads differently.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import {
  __setKgStoreForTest, createMemoryKgStore, kgNamespace, runGraphMutation, stageAdditions, __resetMutationsForTest,
} from "../index.js";
import { runAsActor, type Actor } from "../../actor.js";
import type { KgNodeStore, MutationEdge, MutationNode } from "../types.js";

const CURATOR: Actor = { id: "curator-uid", email: "curator@test", role: "curator", unknown: false };
const namespace = kgNamespace("senegal", "ci", "reading");

const node = (id: string, description: string): MutationNode =>
  ({ id, type: "Course", namespace, labels: ["Course"], spine: true, properties: { raw: { description } } });
const edge = (from: string, to: string): MutationEdge =>
  ({ id: `hasPart:${from}->${to}`, type: "hasPart", from, to, namespace, properties: {} });

let store: KgNodeStore;

beforeEach(async () => {
  __resetMutationsForTest();
  store = createMemoryKgStore();
  // The live graph: one edition, which an expert has already retitled.
  await store.writeSlot(namespace, "a", {
    nodes: [node("course-pulaar", "Lecture CI (Pulaar) — retitled by an expert")],
    edges: [],
    meta: { contentHash: "seed", seededAt: "2026-12-10", adapterId: "test", nodeCount: 1, edgeCount: 0 },
  });
  await store.ensurePointer(namespace, "a");
  __setKgStoreForTest(store);
});

afterAll(() => __setKgStoreForTest(null));

async function stage(nodes: MutationNode[], edges: MutationEdge[]) {
  return runAsActor(CURATOR, async () => {
    const args = { namespace, nodes, edges };
    const preview = await runGraphMutation({ namespace, mutation: stageAdditions, args });
    if (preview.phase !== "preview") return preview;
    return runGraphMutation({ namespace, mutation: stageAdditions, args, confirm: true, token: preview.confirmationToken });
  });
}

describe("stageAdditions", () => {
  it("adds what the graph lacks to a draft and leaves what it holds as it is", async () => {
    const result = await stage(
      [node("course-pulaar", "Lecture CI (Pulaar)"), node("course-mandinka", "Lecture CI (Mandinka)"), node("week-1", "Semaine 1")],
      [edge("course-mandinka", "week-1")],
    );
    expect(result.phase).toBe("apply");

    const pointer = await store.readPointer(namespace);
    expect(pointer?.draftSlot).toBeTruthy();
    const draftNodes = await store.listNodes(namespace, pointer!.draftSlot!);
    const titleOf = (id: string) => (draftNodes.find((n) => n.id === id)?.properties.raw as { description: string }).description;
    expect(titleOf("course-pulaar")).toBe("Lecture CI (Pulaar) — retitled by an expert");
    expect(titleOf("course-mandinka")).toBe("Lecture CI (Mandinka)");
    expect(await store.listEdges(namespace, pointer!.draftSlot!)).toHaveLength(1);

    // Published is untouched until someone publishes.
    expect(await store.listNodes(namespace, "a")).toHaveLength(1);
  });

  it("refuses an edge to a node the graph will not hold", async () => {
    const result = await stage([node("course-mandinka", "Lecture CI (Mandinka)")], [edge("course-mandinka", "week-missing")]);
    expect(result.phase).toBe("blocked");
  });
});
