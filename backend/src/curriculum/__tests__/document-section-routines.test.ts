/*
 * A fiche section reads EVERY routine its covered séance links.
 *
 * The CI reading graphs rebuilt from the teacher's guide put the `usesRoutine`
 * edges on the séance `Activity` a fiche section covers, and one séance can follow
 * two routines (« Activités : Consolidation et Exploitation »). The section read
 * used to take one routine from the section, its document or the séance's
 * ANCESTORS, and never looked at the séance itself — so a fiche was written from
 * a routine it does not follow, or from none.
 *
 * The graph below is one week, one day, one séance with three activities:
 *
 *   course ─hasPart→ day ─hasPart→ seance ─usesRoutine→ r-exploitation, r-acquisition, r-consolidation
 *          └usesRoutine→ r-course            (a Course default, which must lose)
 *   tlm ─hasPart→ sec-1 ─covers→ seance
 *
 * The edges are deliberately in a different order from the séance's activity
 * list, which is where the order must come from.
 */
import { describe, it, expect } from "vitest";
import { documentSectionSubgraph, type DocumentSectionScope } from "../documents.js";
import type { CurriculumModel, RawGraphSnapshot } from "../../types.js";

type N = RawGraphSnapshot["nodes"][number];
type E = RawGraphSnapshot["relationships"][number];

const node = (id: string, labels: string[], properties: Record<string, unknown> = {}): N => ({ id, labels, properties });
const edge = (type: string, start: string, end: string): E => ({ id: `${type}:${start}->${end}`, type, start, end, properties: {} });

const scopeOf = (result: ReturnType<typeof documentSectionSubgraph>): DocumentSectionScope => {
  if (result === null) throw new Error("expected a section scope, got null");
  if ("error" in result) throw new Error(`expected a section scope, got error: ${result.error}`);
  return result;
};

const ACQUISITION = "Langage L1 – Acquisition (Semaine 1)";
const CONSOLIDATION = "Langage L1 – Consolidation (Semaine 1)";
const EXPLOITATION = "Langage L1 – Exploitation (Semaine 1)";

const routine = (id: string, name: string): N[] => [
  node(id, ["InstructionalRoutine"], { description: name }),
  node(`${id}-step`, ["InstructionalRoutine"], { description: "Étape 1", position: 1 }),
];
const routineEdges = (id: string): E[] => [edge("hasPart", id, `${id}-step`)];

const SEANCE_ACTIVITIES = [
  { number: 1, title: "Acquisition", minutes: 10, routines: [ACQUISITION] },
  // Two routines for one activity, written with a stray double space: the match
  // must survive the way the guide's text is spaced.
  { number: 2, title: "Consolidation et Exploitation", minutes: 10, routines: [CONSOLIDATION, "Langage L1 –  Exploitation (Semaine 1)"] },
  { number: 3, title: "Évaluation", minutes: 5, routines: [] },
];

const CURRICULUM: N[] = [
  node("course", ["Course"], { description: "CI Pulaar" }),
  node("day", ["LessonGrouping"], { groupName: "Jour", position: 1 }),
  node("seance", ["Activity"], {
    description: "Langage L1",
    position: 1,
    metadata: { discipline: "Langage L1", activities: SEANCE_ACTIVITIES },
  }),
  ...routine("r-course", "Routine par défaut du cours"),
  ...routine("r-acquisition", ACQUISITION),
  ...routine("r-consolidation", CONSOLIDATION),
  ...routine("r-exploitation", EXPLOITATION),
];

const CURRICULUM_EDGES: E[] = [
  edge("hasPart", "course", "day"),
  edge("hasPart", "day", "seance"),
  edge("usesRoutine", "course", "r-course"),
  // Edge order: exploitation, acquisition, consolidation — not the printed order.
  edge("usesRoutine", "seance", "r-exploitation"),
  edge("usesRoutine", "seance", "r-acquisition"),
  edge("usesRoutine", "seance", "r-consolidation"),
  ...routineEdges("r-course"),
  ...routineEdges("r-acquisition"),
  ...routineEdges("r-consolidation"),
  ...routineEdges("r-exploitation"),
];

const DOCUMENT: N[] = [
  node("tlm", ["TeachingLearningMaterial"], { description: "Fiches de leçon – CI Pulaar" }),
  node("sec-1", ["DocumentSection"], { description: "Semaine 1 · Jour 1 · Langage L1 · 1", position: 1 }),
];
const DOCUMENT_EDGES: E[] = [edge("hasPart", "tlm", "sec-1"), edge("covers", "sec-1", "seance")];

const modelOf = (nodes: N[], relationships: E[]): CurriculumModel =>
  ({ rawGraph: { nodes, relationships } }) as CurriculumModel;

const baseModel = modelOf([...CURRICULUM, ...DOCUMENT], [...CURRICULUM_EDGES, ...DOCUMENT_EDGES]);

describe("a fiche section covering a séance that follows several routines", () => {
  const scope = scopeOf(documentSectionSubgraph(baseModel, "sec-1"));

  it("returns every routine the séance links, in the order its activities name them", () => {
    expect(scope.routines!.map((r) => r.entryId)).toEqual(["r-acquisition", "r-consolidation", "r-exploitation"]);
  });

  it("says each came from the séance itself, and which activity follows it", () => {
    for (const r of scope.routines!) {
      expect(r.resolvedFrom).toBe("seance");
      expect(r.resolvedFromScope).toBe("covered");
    }
    const activitiesOf = (id: string) => scope.routines!.find((r) => r.entryId === id)!.activities;
    expect(activitiesOf("r-acquisition")).toEqual([{ number: 1, title: "Acquisition" }]);
    expect(activitiesOf("r-consolidation")).toEqual([{ number: 2, title: "Consolidation et Exploitation" }]);
    expect(activitiesOf("r-exploitation")).toEqual([{ number: 2, title: "Consolidation et Exploitation" }]);
  });

  it("carries each routine's own steps, and only its own", () => {
    const acquisition = scope.routines!.find((r) => r.entryId === "r-acquisition")!;
    expect(acquisition.nodes.map((n) => n.id).sort()).toEqual(["r-acquisition", "r-acquisition-step"]);
  });

  it("never falls through to the Course default once the séance links one", () => {
    expect(scope.routines!.map((r) => r.entryId)).not.toContain("r-course");
  });
});

describe("a linked routine no activity names", () => {
  it("still comes back, after the named ones", () => {
    const model = modelOf(
      [...CURRICULUM, ...DOCUMENT, ...routine("r-extra", "Lecture L1 – Révision (Semaine 1)")],
      [...CURRICULUM_EDGES, ...DOCUMENT_EDGES, edge("usesRoutine", "seance", "r-extra"), ...routineEdges("r-extra")],
    );
    const scope = scopeOf(documentSectionSubgraph(model, "sec-1"));
    expect(scope.routines!.map((r) => r.entryId)).toEqual(["r-acquisition", "r-consolidation", "r-exploitation", "r-extra"]);
    expect(scope.routines!.at(-1)!.activities).toEqual([]);
  });
});

describe("a séance that lists no activities", () => {
  it("returns its routines in edge order, with no activity mapping", () => {
    const bare = CURRICULUM.map((n) => (n.id === "seance" ? node("seance", ["Activity"], { description: "Langage L1" }) : n));
    const scope = scopeOf(documentSectionSubgraph(modelOf([...bare, ...DOCUMENT], [...CURRICULUM_EDGES, ...DOCUMENT_EDGES]), "sec-1"));
    expect(scope.routines!.map((r) => r.entryId)).toEqual(["r-exploitation", "r-acquisition", "r-consolidation"]);
    expect(scope.routines!.every((r) => r.activities === undefined)).toBe(true);
  });
});

describe("precedence around the séance's own routines", () => {
  it("a routine put on the section itself still wins, alone", () => {
    const model = modelOf(
      [...CURRICULUM, ...DOCUMENT, ...routine("r-section", "Routine propre à la fiche")],
      [...CURRICULUM_EDGES, ...DOCUMENT_EDGES, edge("usesRoutine", "sec-1", "r-section"), ...routineEdges("r-section")],
    );
    const scope = scopeOf(documentSectionSubgraph(model, "sec-1"));
    expect(scope.routines!.map((r) => [r.entryId, r.resolvedFromScope])).toEqual([["r-section", "section"]]);
  });

  it("the séance's routines beat the document's", () => {
    const model = modelOf(
      [...CURRICULUM, ...DOCUMENT, ...routine("r-doc", "Routine du document")],
      [...CURRICULUM_EDGES, ...DOCUMENT_EDGES, edge("usesRoutine", "tlm", "r-doc"), ...routineEdges("r-doc")],
    );
    const scope = scopeOf(documentSectionSubgraph(model, "sec-1"));
    expect(scope.routines!.map((r) => r.entryId)).toEqual(["r-acquisition", "r-consolidation", "r-exploitation"]);
  });

  it("a séance that links none falls back to the old chain — here the Course default, alone", () => {
    const unlinked = CURRICULUM_EDGES.filter((e) => !(e.type === "usesRoutine" && e.start === "seance"));
    const scope = scopeOf(documentSectionSubgraph(modelOf([...CURRICULUM, ...DOCUMENT], [...unlinked, ...DOCUMENT_EDGES]), "sec-1"));
    expect(scope.routines!.map((r) => [r.entryId, r.resolvedFrom, r.resolvedFromScope])).toEqual([["r-course", "course", "curriculum"]]);
    expect(scope.routines![0].activities).toBeUndefined();
  });
});
