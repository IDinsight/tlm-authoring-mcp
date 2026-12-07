/*
 * toBackupEnvelope → fromRawEnvelope — the backup of a namespace no adapter can
 * re-parse (`_glossary`, `_catalog`), as export-kg writes it and `import-kg --raw`
 * restores it.
 *
 * The case that made this exist: a lexicon entry keeps its whole content in the
 * store's own fields (`properties.metadata.renderings`, no `raw`), and the export
 * kept only `raw` — so the committed lexicon backup held 1,468 entries and not one
 * rendering. A restore from it would have wiped the lexicon.
 */
import { describe, it, expect, afterEach } from "vitest";
import { fromRawEnvelope, toBackupEnvelope } from "../store-bridge.js";
import { createMemoryKgStore, __setKgStoreForTest, type StoredNode, type StoredEdge } from "../../kg-store/index.js";
import { buildLexiconNode, readGlossaryEntries } from "../../glossary/index.js";

const EXPORTED_FROM = "senegal/_glossary/terms";
const RESTORED_INTO = "restored/_glossary/terms";

const meta = (nodeCount: number, edgeCount: number) => ({
  contentHash: "test", seededAt: "2026-12-07T00:00:00.000Z", adapterId: "raw-envelope", nodeCount, edgeCount,
});

// What export-kg writes and import-kg reads: the envelope goes through a JSON file.
const throughFile = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const withoutSlot = ({ slot: _slot, ...rest }: StoredNode) => rest;

afterEach(() => __setKgStoreForTest(null));

describe("lexicon backup", () => {
  it("restores a lexicon entry with its renderings, example and tags through the store", async () => {
    const store = createMemoryKgStore();
    __setKgStoreForTest(store);
    const entry = buildLexiconNode(
      { renderings: { fr: "compter", wo: "waññ" }, example: "Waññ ay bër yi.", tags: ["nombres"], subject: "maths" },
      "lex-1",
      EXPORTED_FROM,
    );
    await store.writeSlot(EXPORTED_FROM, "a", { nodes: [entry], edges: [], meta: meta(1, 0) });

    // export-kg: list the published slot, write the backup file.
    const exported = await store.listNodes(EXPORTED_FROM, "a");
    const backup = throughFile(toBackupEnvelope({ nodes: exported, edges: [] }));

    // import-kg --raw: rebuild the store shape, write a fresh namespace.
    const restored = fromRawEnvelope(backup, RESTORED_INTO);
    await store.writeSlot(RESTORED_INTO, "a", { ...restored, meta: meta(1, 0) });
    await store.ensurePointer(RESTORED_INTO, "a");

    const [lexiconEntry] = await readGlossaryEntries(RESTORED_INTO);
    expect(lexiconEntry).toMatchObject({
      id: "lex-1",
      renderings: { fr: "compter", wo: "waññ" },
      example: "Waññ ay bër yi.",
      tags: ["nombres"],
      subject: "maths",
    });
  });

  it("restores the node byte-identical: kind, spine flag, and no invented `raw`", () => {
    const entry = buildLexiconNode({ renderings: { fr: "compter", wo: "waññ" } }, "lex-1", EXPORTED_FROM);
    const [restored] = fromRawEnvelope(throughFile(toBackupEnvelope({ nodes: [entry], edges: [] })), EXPORTED_FROM).nodes;
    expect(restored).toEqual(entry);
    expect(restored.properties).not.toHaveProperty("raw");
  });
});

describe("catalog backup", () => {
  const namespace = "senegal/_catalog/routines";

  it("keeps the fields a catalog copy carries beside `raw`", () => {
    // add_to_catalog copies a subject node whole: its kind and its title mirror
    // live outside `raw`, and nothing re-derives them on a --raw restore.
    const copiedEntry: Omit<StoredNode, "slot"> = {
      id: "entry-1", type: "routine", namespace, labels: ["InstructionalRoutine"], spine: true,
      properties: { title: "Fiche de fluidité", order: 3, raw: { description: "Fiche de fluidité" } },
    };
    const [restored] = fromRawEnvelope(throughFile(toBackupEnvelope({ nodes: [copiedEntry], edges: [] })), namespace).nodes;
    expect(restored).toEqual(copiedEntry);
  });

  it("writes a plain catalog node as plain LC, with no store fields", () => {
    const plainNode: Omit<StoredNode, "slot"> = {
      id: "mat-1", type: "Material", namespace, labels: ["Material"], spine: false,
      properties: { raw: { description: "Spec", content: "…texte…" } },
    };
    const backup = toBackupEnvelope({ nodes: [plainNode], edges: [] });
    expect(backup.nodes[0]).toEqual({ id: "mat-1", labels: ["Material"], properties: { description: "Spec", content: "…texte…" } });
    expect(fromRawEnvelope(backup, namespace).nodes[0]).toEqual(plainNode);
  });

  it("round-trips nodes and edges as the store lists them", async () => {
    const store = createMemoryKgStore();
    const nodes: Omit<StoredNode, "slot">[] = [
      { id: "root", type: "InstructionalRoutine", namespace, labels: ["InstructionalRoutine"], spine: false, properties: { raw: { description: "Routine library" } } },
      { id: "entry-1", type: "routine", namespace, labels: ["InstructionalRoutine"], spine: true, properties: { title: "Fiche", raw: { description: "Fiche" } } },
    ];
    const edges: Omit<StoredEdge, "slot">[] = [
      { id: "hasPart:root->entry-1", type: "hasPart", from: "root", to: "entry-1", namespace, properties: { orderInParent: 1 }, seq: 0 },
    ];
    await store.writeSlot(namespace, "a", { nodes, edges, meta: meta(2, 1) });

    const listedNodes = await store.listNodes(namespace, "a");
    const listedEdges = await store.listEdges(namespace, "a");
    const restored = fromRawEnvelope(throughFile(toBackupEnvelope({ nodes: listedNodes, edges: listedEdges })), namespace);

    expect(restored.nodes).toEqual(listedNodes.map(withoutSlot).sort((a, b) => a.id.localeCompare(b.id)));
    expect(restored.edges).toEqual(listedEdges.map(({ slot: _slot, ...rest }) => rest));
  });
});
