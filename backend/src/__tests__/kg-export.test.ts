/*
 * KG-export (read-only explorer backend) — verifies the converged shape yields
 * the right display nodes, hasChild edges, and data-driven views. Seeds a memory
 * store from the real sources (parse → serializeModel), exactly like the other
 * firestore-mode suites, then calls exportNamespace.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { listAvailableContexts } from "../context/index.js";
import { seedStore, seedSyntheticChapters, CI_MATHS, CE1_READING } from "./index.js";
import { resolveAdapter } from "../adapters/index.js";
import { serializeModel } from "../curriculum/index.js";
import { __setKgStoreForTest, getKgStore, kgNamespace, edgeId as makeEdgeId } from "../kg-store/index.js";

/*
 * The order the explorer's legend must present LC labels in, spelled out here on
 * purpose: it is the CONTRACT, so reading it from LABEL_DEFS would make this a
 * test of nothing. Which of these are present varies with the curriculum, so the
 * assertion filters this list by what the graph holds rather than pinning a
 * census a revision will invalidate.
 */
const CANONICAL_LABEL_ORDER = [
  "StandardsFramework", "StandardsFrameworkItem", "Course", "LessonGrouping", "Lesson",
  "Assessment", "Activity", "Material", "LearningComponent",
  "TeachingLearningMaterial", "DocumentSection", "Formatter", "FormatterSpec",
  "Rubric", "RubricSection", "RubricCriterion",
  // No legend entry of its own: the explorer appends an unrecognised label after
  // the known ones, so it comes last.
  "InstructionalRoutine",
];
import { exportNamespace, exportCatalog, exportCatalogEntry, exportTerminology, listExportNamespaces } from "../kg-export/index.js";
import { SHARED_CATALOG_NAMESPACE, catalogNamespace } from "../kg-recipes/index.js";
import { glossaryNamespace, buildLexiconNode } from "../glossary/index.js";
import { DEFAULT_WORKSPACE } from "../config.js";
import type { KgNodeStore, StoredMeta, StoredNode, StoredEdge } from "../kg-store/index.js";

// The fixture contexts this suite asserts against — seeding only these
// keeps each beforeEach off the graphs it never reads.
const SEED_CONTEXTS = [CI_MATHS, CE1_READING];

// A small catalog fixture in store shape (non-spine; LC props under properties.raw)
// for one catalog namespace: root ─hasPart→ {a routine entry with 2 steps, a formatter}.
async function seedCatalog(store: KgNodeStore, namespace: string): Promise<void> {
  const node = (id: string, label: string, raw: Record<string, unknown>): Omit<StoredNode, "slot"> =>
    ({ id, type: label, namespace, labels: [label], spine: false, properties: { raw } });
  const edge = (from: string, to: string): Omit<StoredEdge, "slot"> =>
    ({ id: makeEdgeId("hasPart", from, to), type: "hasPart", from, to, namespace, properties: {} });
  const p = namespace.replace(/[^a-z]/gi, "").slice(-6); // per-namespace id prefix so shared/workspace ids don't collide
  const nodes = [
    node(`${p}-root`, "InstructionalRoutine", { description: "Library" }),
    node(`${p}-entry`, "InstructionalRoutine", { description: "Fiche de leçon", metadata: { summary: "French only" } }),
    node(`${p}-s1`, "InstructionalRoutine", { description: "Déclencheur", position: 1, timeRequired: "PT4M" }),
    node(`${p}-s2`, "InstructionalRoutine", { description: "Modelage", position: 2 }),
    node(`${p}-m1`, "Material", { content: "corps déclencheur" }),
    node(`${p}-fmt`, "InstructionalRoutine", { description: "House style", metadata: { catalogKind: "formatter" } }),
    node(`${p}-fmt-spec`, "Material", { content: "palette + fonts" }),
  ];
  const edges = [
    edge(`${p}-root`, `${p}-entry`), edge(`${p}-entry`, `${p}-s1`), edge(`${p}-entry`, `${p}-s2`), edge(`${p}-s1`, `${p}-m1`),
    edge(`${p}-root`, `${p}-fmt`), edge(`${p}-fmt`, `${p}-fmt-spec`),
  ];
  const meta: StoredMeta = { contentHash: "t", seededAt: "1970-01-01T00:00:00Z", adapterId: "catalog", nodeCount: nodes.length, edgeCount: edges.length };
  await store.writeSlot(namespace, "a", { nodes, edges, meta });
  await store.ensurePointer(namespace, "a");
}

// A tiny curriculum (Course ▸ Lesson) with a document / rendering layer beside it:
// a TLM that `covers` the Course, a doc-wide Formatter ▸ FormatterSpec, and a
// DocumentSection (hasPart under the TLM) that `covers` the Lesson. Exercises the
// Documents view + the four non-canonical labels + the `covers` link-out.
async function seedDocumentLayer(store: KgNodeStore, namespace: string): Promise<void> {
  const node = (id: string, label: string, raw: Record<string, unknown>): Omit<StoredNode, "slot"> =>
    ({ id, type: label, namespace, labels: [label], spine: label === "Course" || label === "Lesson", properties: { raw } });
  const link = (type: string, from: string, to: string): Omit<StoredEdge, "slot"> =>
    ({ id: makeEdgeId(type, from, to), type, from, to, namespace, properties: {} });
  const nodes = [
    node("course", "Course", { description: "Cours" }),
    node("les", "Lesson", { description: "Leçon 1", position: 1 }),
    node("tlm", "TeachingLearningMaterial", { description: "Manuel de l'élève", metadata: { assemblyGuide: "one page per lesson" } }),
    node("sec", "DocumentSection", { description: "Page 1", position: 1 }),
    // Sorts BEFORE "sec" by id, AFTER it by position — the case that showed a
    // document's pages in UUID order when the export ignored `position`.
    node("a-sec", "DocumentSection", { description: "Page 2", position: 2 }),
    node("fmt", "Formatter", { description: "Style" }),
    node("spec", "FormatterSpec", { description: "Palette", content: "warm palette", position: 1 }),
    node("rub", "Rubric", { description: "Grille d'approbation", metadata: { scale: "oui-non" } }),
    node("rsec", "RubricSection", { description: "A. Contenus", position: 1, metadata: { weight: "20%" } }),
    node("crit", "RubricCriterion", { description: "Exactitude", content: "Aucune erreur factuelle.", position: 1 }),
  ];
  const edges = [
    link("hasPart", "course", "les"),
    link("covers", "tlm", "course"),
    link("hasPart", "tlm", "sec"), link("covers", "sec", "les"),
    link("hasPart", "tlm", "a-sec"),
    link("hasPart", "tlm", "fmt"), link("hasPart", "fmt", "spec"),
    link("hasPart", "tlm", "rub"), link("hasPart", "rub", "rsec"), link("hasPart", "rsec", "crit"),
  ];
  const meta: StoredMeta = { contentHash: "t", seededAt: "1970-01-01T00:00:00Z", adapterId: "doc", nodeCount: nodes.length, edgeCount: edges.length };
  await store.writeSlot(namespace, "a", { nodes, edges, meta });
  await store.ensurePointer(namespace, "a");
}

async function seed(): Promise<KgNodeStore> {
  const store = await seedStore({ only: SEED_CONTEXTS });
  // Both libraries the Catalog tab reads: the shared one and the default workspace's.
  await seedCatalog(store, SHARED_CATALOG_NAMESPACE);
  await seedCatalog(store, catalogNamespace(DEFAULT_WORKSPACE));
  await seedDocumentLayer(store, docNs);
  await seedGlossary(store, DEFAULT_WORKSPACE);
  return store;
}

// Two lexicon entries in the default workspace's glossary namespace — what the
// Terminology tab reads.
async function seedGlossary(store: KgNodeStore, workspace: string): Promise<void> {
  const namespace = glossaryNamespace(workspace);
  const nodes = [
    buildLexiconNode({ renderings: { fr: "compter", wo: "waññ" }, tags: ["Nombres"] }, "term-1", namespace),
    buildLexiconNode({ renderings: { fr: "triangle", wo: "koñ-ñett" }, tags: ["Géométrie"] }, "term-2", namespace),
  ];
  const meta: StoredMeta = { contentHash: "t", seededAt: "1970-01-01T00:00:00Z", adapterId: "glossary/lexicon-v1", nodeCount: nodes.length, edgeCount: 0 };
  await store.writeSlot(namespace, "a", { nodes, edges: [], meta });
  await store.ensurePointer(namespace, "a");
}

beforeAll(async () => { __setKgStoreForTest(await seed()); });
afterAll(() => { __setKgStoreForTest(null); });

const mathsNs = kgNamespace("ci", "maths-paeem");
const readingNs = kgNamespace("ce1", "reading");
const docNs = kgNamespace("doc", "test");
const childrenOf = (graph: NonNullable<Awaited<ReturnType<typeof exportNamespace>>>, id: string) =>
  graph.edges.filter((e) => e.r === "hasChild" && e.s === id).map((e) => graph.nodes.find((n) => n.id === e.t)!);

// The explorer now follows the LC ontology ONLY: nodes are categorized/coloured
// by their LC LABEL, and views are generic (containment hierarchy + by-label).
describe("kg-export — LC ontology (maths)", () => {
  it("categorizes nodes by LC label; taxonomy lists the present labels in order", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    expect(graph).toBeTruthy();
    // WHAT this asserts is that every node is categorised by its LC label and
    // counted under it. HOW MANY of each the curriculum happens to hold is not
    // this test's business — those counts are pinned once, for every fixture, in
    // test/fixtures/SHAPE.json, and duplicating them here only meant a curriculum
    // revision failed the export tests as well as the shape test.
    for (const label of ["StandardsFramework", "StandardsFrameworkItem", "Course", "LessonGrouping", "Lesson", "Activity", "LearningComponent"]) {
      expect(graph.meta.counts.byKind[label]).toBeGreaterThan(0);
    }
    expect(graph.meta.counts.byKind.Curriculum).toBeUndefined(); // canonical: relabeled to Activity/LessonGrouping
    expect(graph.meta.counts.byKind.Course).toBe(1);             // one content Course since the TLM migration
    // every node's legend category IS its LC label — no subject roles/kinds
    expect(graph.nodes.every((n) => n.cat === n.label && n.kind === n.label)).toBe(true);
    // + Material and InstructionalRoutine: the shared "fiche de leçon" routine
    // (Phase 1); + the document layer the TLM migration added.
    // The taxonomy lists exactly the labels the graph HAS, in the canonical order
    // LABEL_DEFS declares — so it is checked against the graph, not against a
    // second copy of the census.
    const present = new Set(graph.nodes.map((n) => n.label));
    expect(graph.meta.taxonomy.map((x) => x.key)).toEqual(CANONICAL_LABEL_ORDER.filter((key) => present.has(key)));
    expect(graph.meta.taxonomy.every((x) => /^#[0-9a-f]{6}$/i.test(x.color) && x.label.fr && x.label.en)).toBe(true);
  });

  it("declares the LC lenses present in the data: standards + components + curriculum + documents, then by-type", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    // Maths has a standards spine, LearningComponents, the content tree
    // (Course/Lesson/Activity) and — since the TLM migration — a document layer.
    // The progression lens is gone with the chapter prerequisites: ci/maths-paeem
    // carries no hasDependency edges any more.
    expect(graph.meta.viewConfig.views.map((v) => v.id)).toEqual(["standards", "components", "curriculum", "documents", "generic"]);
    // Standards is the full containment tree (former "Hierarchy") — components and
    // curriculum fold in via hasChild, so it stays a grouped-spine on the framework.
    const standardsView = graph.meta.viewConfig.views.find((v) => v.id === "standards") as any;
    expect(standardsView.shape).toBe("grouped-spine");
    expect(standardsView.params).toMatchObject({ anchorKind: "StandardsFramework", expandEdge: "hasChild" });
    expect(standardsView.params.groupBy).toEqual([]);
    // No hasDependency in the graph, so no progression lens is declared — and
    // nothing is left to normalise onto buildsTowards.
    expect(graph.meta.viewConfig.views.some((v) => v.id === "progression")).toBe(false);
    expect(graph.edges.some((e) => e.rel === "hasDependency")).toBe(false);
  });

  it("containment walks hasChild from the framework; components reachable via the supports fold", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    const framework = graph.nodes.find((n) => n.label === "StandardsFramework")!;
    expect(childrenOf(graph, framework.id).length).toBeGreaterThan(0); // framework → items
    // a component attaches via `supports`, folded to a hasChild display edge, so
    // every component is a tree child — if the fold regresses, they vanish.
    const hasChildTargets = new Set(graph.edges.filter((e) => e.r === "hasChild").map((e) => e.t));
    const components = graph.nodes.filter((n) => n.label === "LearningComponent");
    expect(components.length).toBeGreaterThan(0);
    expect(components.every((c) => hasChildTargets.has(c.id))).toBe(true);
  });

  it("the components view flows LC → item → framework (reversed hasChild tree)", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    const view = graph.meta.viewConfig.views.find((v) => v.id === "components") as any;
    expect(view.shape).toBe("label-tree");
    expect(view.params).toMatchObject({ reverse: true, rootKinds: ["LearningComponent"], expandEdge: "hasChild" });

    // Reproduce the client's reversed label-tree walk: among included labels, each
    // hasChild edge target parents its source, so a LearningComponent heads its own
    // branch and we walk OUT to the framework.
    const includedLabels = new Set(view.params.includeLabels as string[]);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const isIncluded = (id: string) => includedLabels.has(byId.get(id)?.label ?? "");
    const childrenOf = new Map<string, string[]>();
    for (const edge of graph.edges) {
      if (edge.r !== "hasChild" || !isIncluded(edge.s) || !isIncluded(edge.t)) continue;
      // reversed: the target parents the source
      const siblings = childrenOf.get(edge.t) ?? childrenOf.set(edge.t, []).get(edge.t)!;
      siblings.push(edge.s);
    }
    const components = graph.nodes.filter((n) => n.label === "LearningComponent");
    expect(components.length).toBeGreaterThan(0);
    // Every component reaches a StandardsFramework by walking outward from itself.
    const reachesFramework = (start: string) => {
      const seen = new Set<string>();
      const stack = [start];
      while (stack.length) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        if (byId.get(id)?.label === "StandardsFramework") return true;
        for (const childId of childrenOf.get(id) ?? []) {
          stack.push(childId);
        }
      }
      return false;
    };
    expect(components.every((c) => reachesFramework(c.id))).toBe(true);
  });

  it("display edges carry the real relation (honest badge); illustrative tasks nest under their component", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    // Every edge has a traversal type AND a real type for the badge.
    expect(graph.edges.every((e) => typeof e.rel === "string" && e.rel.length > 0)).toBe(true);
    // Content containment folds to a hasChild TRAVERSAL edge but keeps its real
    // type — so Course→chapter badges as "hasPart", not a blanket "hasChild".
    // (One Course since the TLM migration. It also carries a usesRoutine edge,
    // so scope to the containment edges.)
    const course = graph.nodes.find((n) => n.label === "Course")!;
    const courseEdges = graph.edges.filter((e) => e.s === course.id && e.rel === "hasPart");
    expect(courseEdges.length).toBeGreaterThan(0);   // its groupings, however many this term
    expect(courseEdges.every((e) => e.r === "hasChild" && e.rel === "hasPart")).toBe(true);

  });

  /*
   * The illustrative-task fold, on the SYNTHETIC graph.
   *
   * ci/maths-paeem carried 104 Activities with `metadata.illustratesComponent` until
   * the V2 rebuild (2026-09) left none. The fold is still in the explorer and
   * still correct for any subject that has them, so it is exercised against a
   * graph that does rather than deleted along with the data.
   */
  it("re-parents an illustrative task under the component it exemplifies", async () => {
    const store = getKgStore();
    await seedSyntheticChapters(store, mathsNs);
    const graph = (await exportNamespace(mathsNs))!;

    // An illustrative Activity nests under the LearningComponent it exemplifies,
    // rel "illustrates" — NOT left a sibling under the standard it merely aligns to.
    const componentIds = new Set(graph.nodes.filter((n) => n.label === "LearningComponent").map((n) => n.id));
    const activity = graph.nodes.find((n) => n.label === "Activity" && componentIds.has((n.props as any)?.illustratesComponent?.id))!;
    expect(activity).toBeTruthy();
    const componentId = (activity.props as any).illustratesComponent.id as string;
    const parents = graph.edges.filter((e) => e.r === "hasChild" && e.t === activity.id);
    expect(parents).toHaveLength(1);            // exactly one containment parent
    expect(parents[0].s).toBe(componentId);     // and it's the component, not the SFI
    expect(parents[0].rel).toBe("illustrates");

    // Re-seed, so the namespace-wide suites after this one still see ci/maths-paeem.
    __setKgStoreForTest(await seed());
  });

  it("curriculum view lets a lesson walk out to its aligned standard, then to that standard's supporting components", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    const view = graph.meta.viewConfig.views.find((v) => v.id === "curriculum") as any;
    expect(view.shape).toBe("label-tree");
    // The tail is the graph-native way to reach the alignment the content walk folds
    // away: <content leaf> --hasEducationalAlignment--> SFI --supports--> LearningComponent.
    // The leaf is a Lesson in maths and an Activity in reading (its Lessons are day
    // containers that align nothing), so both seed the tail.
    expect(view.params.alignmentTail).toEqual([
      { from: "Lesson", rel: "hasEducationalAlignment", dir: "in" },
      { from: "Assessment", rel: "hasEducationalAlignment", dir: "in" },
      { from: "Activity", rel: "hasEducationalAlignment", dir: "in" },
      { from: "StandardsFrameworkItem", rel: "supports", dir: "out" },
    ]);

    // Reproduce the client's tail walk over the REAL edge types (graphModel builds
    // realIn/realOut the same way): a step's `dir` picks which endpoint is the node.
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const realIn = new Map<string, string[]>();  // rel|to → [from]
    const realOut = new Map<string, string[]>(); // rel|from → [to]
    for (const e of graph.edges) {
      (realOut.get(`${e.rel}|${e.s}`) ?? realOut.set(`${e.rel}|${e.s}`, []).get(`${e.rel}|${e.s}`)!).push(e.t);
      (realIn.get(`${e.rel}|${e.t}`) ?? realIn.set(`${e.rel}|${e.t}`, []).get(`${e.rel}|${e.t}`)!).push(e.s);
    }
    const lessons = graph.nodes.filter((n) => n.label === "Lesson");
    // At least one lesson reaches an SFI, and that SFI reaches ≥1 LearningComponent.
    const chains = lessons
      .map((lesson) => {
        const sfis = (realIn.get(`hasEducationalAlignment|${lesson.id}`) ?? []).filter((id) => byId.get(id)?.label === "StandardsFrameworkItem");
        const comps = sfis.flatMap((sfi) => (realOut.get(`supports|${sfi}`) ?? []).filter((id) => byId.get(id)?.label === "LearningComponent"));
        return { sfis, comps };
      })
      .filter((c) => c.sfis.length > 0 && c.comps.length > 0);
    expect(chains.length).toBeGreaterThan(0);
  });

  it("node detail carries the raw LC properties generically (no subject fields on the node)", async () => {
    const graph = (await exportNamespace(mathsNs))!;
    const lesson = graph.nodes.find((n) => n.label === "Lesson")!;
    expect(lesson.props && typeof lesson.props === "object").toBe(true);
    expect((lesson as Record<string, unknown>).dom).toBeUndefined();
    expect((lesson as Record<string, unknown>).pal).toBeUndefined();
    expect((lesson as Record<string, unknown>).strand).toBeUndefined();
  });
});

// The Catalog tab's backend: exportCatalog reads BOTH libraries visible from a
// curriculum namespace (shared + that workspace's own), and exportCatalogEntry
// renders one entry's full spec as markdown.
describe("kg-export — catalog", () => {
  it("returns both scopes' entries, each tagged with scope + kind + outline", async () => {
    const catalog = (await exportCatalog(mathsNs))!;
    expect(catalog).toBeTruthy();
    // Two libraries: shared + the maths namespace's workspace.
    expect(catalog.scopes.map((s) => s.scope).sort()).toEqual(["shared", "workspace"]);
    expect(catalog.scopes.some((s) => s.namespace === SHARED_CATALOG_NAMESPACE)).toBe(true);

    const shared = catalog.entries.filter((e) => e.scope === "shared");
    const workspace = catalog.entries.filter((e) => e.scope === "workspace");
    expect(shared.length).toBe(2);    // a routine + a formatter
    expect(workspace.length).toBe(2);

    const routine = shared.find((e) => e.kind === "routine")!;
    expect(routine.name).toBe("Fiche de leçon");
    expect(routine.summary).toBe("French only");
    expect(routine.steps.map((s) => s.name)).toEqual(["Déclencheur", "Modelage"]); // ordered by position
    expect(routine.materialCount).toBe(1);

    const formatter = shared.find((e) => e.kind === "formatter")!;
    expect(formatter.name).toBe("House style");
    expect(formatter.steps).toEqual([]);  // a formatter's Materials are spec, not steps
  });

  it("renders one entry's full authored spec as markdown; unknown id → null", async () => {
    const catalog = (await exportCatalog(mathsNs))!;
    const routine = catalog.entries.find((e) => e.scope === "shared" && e.kind === "routine")!;
    const md = await exportCatalogEntry(mathsNs, routine.id);
    expect(md).toContain("# Fiche de leçon");
    expect(md).toContain("## Déclencheur");
    expect(md).toContain("corps déclencheur");
    expect(await exportCatalogEntry(mathsNs, "no-such-entry")).toBeNull();
  });

  it("returns null for a namespace that isn't a curriculum context", async () => {
    expect(await exportCatalog(SHARED_CATALOG_NAMESPACE)).toBeNull();
  });
});

// The Terminology tab: given any curriculum namespace, it returns that
// namespace's WORKSPACE glossary (not the subject graph), keyed by workspace.
describe("kg-export — terminology", () => {
  it("returns the workspace's lexicon for a curriculum namespace", async () => {
    const out = (await exportTerminology(mathsNs))!;
    expect(out.workspace).toBe("senegal");
    expect(out.entries.map((e) => e.renderings.fr).sort()).toEqual(["compter", "triangle"]);
  });

  it("resolves the SAME workspace lexicon from a different subject namespace", async () => {
    // reading and maths share the senegal workspace → same glossary.
    const out = (await exportTerminology(readingNs))!;
    expect(out.workspace).toBe("senegal");
    expect(out.entries).toHaveLength(2);
  });

  it("returns null for a non-curriculum namespace (e.g. the glossary partition itself)", async () => {
    expect(await exportTerminology(glossaryNamespace("senegal"))).toBeNull();
  });
});

// The Documents view: rooted at the TLM, nesting its DocumentSection / Formatter /
// FormatterSpec via hasPart (folded onto hasChild), with `covers` grafted as a
// display-only link out to the curriculum. Emitted ONLY when a TLM is present.
describe("kg-export — document / rendering layer", () => {
  const DOC_LABELS = [
    "TeachingLearningMaterial", "DocumentSection", "Formatter", "FormatterSpec",
    "Rubric", "RubricSection", "RubricCriterion",
  ];

  it("colours every document label and appends them to the taxonomy", async () => {
    const graph = (await exportNamespace(docNs))!;
    const keys = graph.meta.taxonomy.map((x) => x.key);
    for (const label of DOC_LABELS) {
      const entry = graph.meta.taxonomy.find((x) => x.key === label)!;
      expect(entry).toBeTruthy();
      expect(/^#[0-9a-f]{6}$/i.test(entry.color)).toBe(true);
    }
    // Document labels follow the curriculum labels in canonical order.
    expect(keys.indexOf("TeachingLearningMaterial")).toBeGreaterThan(keys.indexOf("Course"));
  });

  it("emits a `documents` label-tree rooted on the TLM with the covers alignment tail", async () => {
    const graph = (await exportNamespace(docNs))!;
    expect(graph.meta.viewConfig.views.map((v) => v.id)).toContain("documents");
    const view = graph.meta.viewConfig.views.find((v) => v.id === "documents") as any;
    expect(view.shape).toBe("label-tree");
    expect(view.params).toMatchObject({ includeLabels: DOC_LABELS, expandEdge: "hasChild", rootKinds: ["TeachingLearningMaterial"] });
    expect(view.params.alignmentTail).toEqual([
      { from: "TeachingLearningMaterial", rel: "covers", dir: "out" },
      { from: "DocumentSection", rel: "covers", dir: "out" },
    ]);
  });

  it("carries a content node's `position` as its ordinal so pages sort by page, not by id", async () => {
    const graph = (await exportNamespace(docNs))!;
    const ordOf = (id: string) => graph.nodes.find((n) => n.id === id)!.ord;
    // Content nodes have no normalized `order`; the canonical `position` must stand in.
    expect(ordOf("sec")).toBe(1);
    expect(ordOf("a-sec")).toBe(2);
    expect(ordOf("crit")).toBe(1);
    // A node with no ordinal anywhere stays null rather than becoming 0.
    expect(ordOf("tlm")).toBeNull();
    // The tree sorts siblings by ordinal first — so Page 1 precedes Page 2 even
    // though "a-sec" < "sec" as a string.
    const pages = childrenOf(graph, "tlm")
      .filter((n) => n.label === "DocumentSection")
      .sort((x, y) => (x.ord ?? 0) - (y.ord ?? 0) || x.id.localeCompare(y.id))
      .map((n) => n.id);
    expect(pages).toEqual(["sec", "a-sec"]);
  });

  it("nests an attached rubric under the TLM — grid, sections and criteria", async () => {
    const graph = (await exportNamespace(docNs))!;
    const view = graph.meta.viewConfig.views.find((v) => v.id === "documents") as any;
    // Without the rubric labels here the grid is published but invisible in the explorer.
    for (const label of ["Rubric", "RubricSection", "RubricCriterion"]) {
      expect(view.params.includeLabels).toContain(label);
    }
    const nested = (from: string, to: string) =>
      graph.edges.some((e) => e.s === from && e.t === to && e.r === "hasChild" && e.rel === "hasPart");
    expect(nested("tlm", "rub")).toBe(true);     // the grid hangs off the document
    expect(nested("rub", "rsec")).toBe(true);    // its weighted sections
    expect(nested("rsec", "crit")).toBe(true);   // and their criteria
  });

  it("keeps `covers` on its own traversal axis (not folded into the hasChild tree)", async () => {
    const graph = (await exportNamespace(docNs))!;
    const covers = graph.edges.filter((e) => e.rel === "covers");
    expect(covers.map((e) => `${e.s}->${e.t}`).sort()).toEqual(["sec->les", "tlm->course"]);
    // r === rel === "covers": it must NOT masquerade as a hasChild containment edge.
    expect(covers.every((e) => e.r === "covers")).toBe(true);
    // hasPart nesting still folds to the hasChild display axis (so the tree walks it).
    const hasPart = graph.edges.filter((e) => e.rel === "hasPart" && e.s === "tlm");
    expect(hasPart.every((e) => e.r === "hasChild")).toBe(true);
  });

  it("reproduces the client walk: TLM ▸ section/formatter ▸ spec, with covers grafting the curriculum", async () => {
    const graph = (await exportNamespace(docNs))!;
    const view = graph.meta.viewConfig.views.find((v) => v.id === "documents") as any;
    const inc = new Set(view.params.includeLabels as string[]);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const isInc = (id: string) => inc.has(byId.get(id)?.label ?? "");

    // Folded containment (hasChild display axis) restricted to the document labels.
    const childrenOf = new Map<string, string[]>();
    const hasIncParent = new Set<string>();
    for (const e of graph.edges) {
      if (e.r !== "hasChild" || !isInc(e.s) || !isInc(e.t)) continue;
      (childrenOf.get(e.s) ?? childrenOf.set(e.s, []).get(e.s)!).push(e.t);
      hasIncParent.add(e.t);
    }
    const roots = graph.nodes.filter((n) => inc.has(n.label) && !hasIncParent.has(n.id)).map((n) => n.id);
    expect(roots).toEqual(["tlm"]);
    expect((childrenOf.get("tlm") ?? []).sort()).toEqual(["a-sec", "fmt", "rub", "sec"]);
    expect(childrenOf.get("fmt")).toEqual(["spec"]);

    // The covers alignment tail grafts each covered curriculum node as a leaf.
    const realOut = new Map<string, string[]>(); // `${rel}|${from}` → [to]
    for (const e of graph.edges) (realOut.get(`${e.rel}|${e.s}`) ?? realOut.set(`${e.rel}|${e.s}`, []).get(`${e.rel}|${e.s}`)!).push(e.t);
    expect(realOut.get("covers|tlm")).toEqual(["course"]);
    expect(realOut.get("covers|sec")).toEqual(["les"]);
  });
});

describe("kg-export — LC ontology (reading)", () => {
  it("same LC labels; reading has standards + components + curriculum but no progression (no buildsTowards)", async () => {
    const graph = (await exportNamespace(readingNs))!;
    expect(graph.meta.counts.byKind).toMatchObject({ StandardsFramework: 1, LessonGrouping: 21, Lesson: 105, Activity: 462, LearningComponent: 1031 });
    expect(graph.meta.counts.byKind.StandardsFrameworkItem).toBeGreaterThan(0);
    expect(graph.meta.counts.byKind.Curriculum).toBeUndefined();
    expect(graph.nodes.every((n) => n.cat === n.label)).toBe(true);
    // Reading has a content layer (LessonGrouping/Lesson) → a curriculum view, and
    // a TLM with `covers` edges → a documents view; but no chapter prerequisites,
    // so still no progression view.
    expect(graph.meta.viewConfig.views.map((v) => v.id)).toEqual(["standards", "components", "curriculum", "documents", "generic"]);
    // Everything maths has except `Assessment` (bilans are maths-only), plus the
    // document/rubric labels reading carries: its guide is split into
    // DocumentSections and both evaluation grids hang off it.
    expect(graph.meta.taxonomy.map((x) => x.key)).toEqual([
      "StandardsFramework", "StandardsFrameworkItem", "Course", "LessonGrouping", "Lesson", "Activity", "LearningComponent",
      "TeachingLearningMaterial", "DocumentSection", "Formatter", "FormatterSpec", "Rubric", "RubricSection", "RubricCriterion", "InstructionalRoutine",
    ]);
  });
});

// ── The draft slot (self-serve-authoring.md, phase 1) ────────────────────────
// Publish is an act of faith while a draft can only be read as a diff narrated
// back in chat. These assert what the explorer needs to SHOW one: which slot the
// payload came from, what the draft added or changed, and — since a removed node
// is not in the draft at all — what it deleted.
describe("kg-export — the draft slot", () => {
  // Open a draft on the document fixture and make one of each kind of change.
  async function openDraftWithChanges(): Promise<void> {
    const store = getKgStore();
    await store.createDraft(docNs);
    const draftSlot = (await store.readPointer(docNs))!.draftSlot!;

    const node = (id: string, label: string, raw: Record<string, unknown>): Omit<StoredNode, "slot"> =>
      ({ id, type: label, namespace: docNs, labels: [label], spine: false, properties: { raw } });

    const meta: StoredMeta = { contentHash: "draft", seededAt: "1970-01-01T00:00:00Z", adapterId: "doc", nodeCount: 0, edgeCount: 0 };
    await store.applyDelta(docNs, draftSlot, {
      upsertNodes: [
        node("sec2", "DocumentSection", { description: "Page 2", position: 2 }),           // added
        node("sec", "DocumentSection", { description: "Page 1 (révisée)", position: 1 }),  // changed
      ],
      upsertEdges: [],
      removeNodeIds: ["crit"],                                                             // removed
      removeEdgeIds: [],
    }, meta);
  }

  it("reads published by default, and says a draft exists without leaking it", async () => {
    await openDraftWithChanges();
    const published = (await exportNamespace(docNs))!;
    expect(published.meta.reading).toBe("published");
    expect(published.meta.draft?.open).toBe(true);
    // Nothing of the draft has bled into the published payload.
    expect(published.nodes.some((n) => n.id === "sec2")).toBe(false);
    expect(published.nodes.every((n) => n.chg === undefined)).toBe(true);
  });

  it("tags what the draft added and changed, and lists what it removed", async () => {
    await openDraftWithChanges();
    const draft = (await exportNamespace(docNs, { slot: "draft" }))!;
    expect(draft.meta.reading).toBe("draft");

    const byId = new Map(draft.nodes.map((n) => [n.id, n]));
    expect(byId.get("sec2")?.chg).toBe("added");
    expect(byId.get("sec")?.chg).toBe("changed");
    expect(byId.get("tlm")?.chg).toBeUndefined();   // untouched nodes carry no tag

    // A removed node is gone from the draft, so it can only be reported here.
    expect(draft.meta.draft?.removed?.map((n) => n.id)).toEqual(["crit"]);
    expect(draft.meta.draft?.counts).toEqual({
      added: 1,
      changed: 1,
      removed: 1,
      // Removing a node does NOT cascade its edges — rsec▸crit survives in the
      // draft pointing at a node that is gone — so nothing counts as unlinked.
      linked: 0,
      unlinked: 0,
    });
  });

  // An edge-only edit — use_routine / create_edges attach a node that already
  // exists — used to be INVISIBLE: no node differs, so nothing carried a tag and
  // the counts read 0/0/0 while the tree silently grew a branch.
  it("tags a link the draft created, even though neither endpoint changed", async () => {
    const store = getKgStore();
    await store.discardDraft(docNs);   // the suite shares one store; start clean
    await store.createDraft(docNs);
    const draftSlot = (await store.readPointer(docNs))!.draftSlot!;

    const meta: StoredMeta = { contentHash: "draft", seededAt: "1970-01-01T00:00:00Z", adapterId: "doc", nodeCount: 0, edgeCount: 0 };
    await store.applyDelta(docNs, draftSlot, {
      upsertNodes: [],
      upsertEdges: [
        { id: makeEdgeId("hasPart", "sec", "fmt"), type: "hasPart", from: "sec", to: "fmt", namespace: docNs, properties: {} },
      ],
      removeNodeIds: [],
      removeEdgeIds: [],
    }, meta);

    const draft = (await exportNamespace(docNs, { slot: "draft" }))!;

    expect(draft.nodes.every((n) => n.chg === undefined)).toBe(true);

    const newLink = draft.edges.find((e) => e.s === "sec" && e.t === "fmt");
    expect(newLink?.chg).toBe("added");
    // Every pre-existing link stays untagged.
    expect(draft.edges.filter((e) => e.chg === "added")).toHaveLength(1);

    expect(draft.meta.draft?.counts).toEqual({
      added: 0, changed: 0, removed: 0, linked: 1, unlinked: 0,
    });
  });

  it("lists a link the draft deleted, naming both endpoints", async () => {
    const store = getKgStore();
    await store.discardDraft(docNs);   // the suite shares one store; start clean
    await store.createDraft(docNs);
    const draftSlot = (await store.readPointer(docNs))!.draftSlot!;

    const meta: StoredMeta = { contentHash: "draft", seededAt: "1970-01-01T00:00:00Z", adapterId: "doc", nodeCount: 0, edgeCount: 0 };
    await store.applyDelta(docNs, draftSlot, {
      upsertNodes: [],
      upsertEdges: [],
      removeNodeIds: [],
      removeEdgeIds: [makeEdgeId("hasPart", "tlm", "fmt")],
    }, meta);

    const draft = (await exportNamespace(docNs, { slot: "draft" }))!;

    // The edge is absent from the draft graph, so the list is its only home.
    expect(draft.edges.some((e) => e.s === "tlm" && e.t === "fmt")).toBe(false);
    expect(draft.meta.draft?.unlinked).toEqual([
      { rel: "hasPart", from: "Manuel de l'élève", to: "Style" },
    ]);
    expect(draft.meta.draft?.counts?.unlinked).toBe(1);
  });

  it("falls back to published, and says so, when no draft is open", async () => {
    const graph = (await exportNamespace(mathsNs, { slot: "draft" }))!;
    expect(graph.meta.reading).toBe("published");
    expect(graph.meta.draft?.open).toBe(false);
    expect(graph.meta.draft?.note).toMatch(/No draft in progress/);
  });

  it("reports hasDraft per namespace, so the switch appears only where there is one", async () => {
    await openDraftWithChanges();
    const namespaces = await listExportNamespaces();
    expect(namespaces.every((entry) => typeof entry.hasDraft === "boolean")).toBe(true);
    expect(namespaces.find((entry) => entry.ns === mathsNs)?.hasDraft).toBe(false);
  });

  // The fixture store is shared across this file; leave it as it was found.
  afterAll(async () => { await getKgStore().discardDraft(docNs); });
});
