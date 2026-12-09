// ── kg-recipes · lc — label validation + first-of-kind template derivation ───
// Focuses on the cross-cutting InstructionalRoutine: a curator can author a
// routine via add_nodes even in a graph that holds none yet (reading before its
// first routine), the same way maths — which already carries routines — always
// could. deriveTemplate's no-example fallback must yield a FAITHFUL routine
// skeleton (PascalCase kind, routine role), so a first inline routine looks like
// a seeded one.
import { describe, it, expect } from "vitest";
import { deriveTemplate, isKnownLabel } from "../lc.js";
import type { MutationGraph } from "../../kg-store/index.js";

// A graph with no routine node — the reading-before-its-first-routine case.
const routineless: MutationGraph = {
  nodes: [{ id: "les-1", type: "Lesson", namespace: "ns", labels: ["Lesson"], spine: true, properties: { raw: {} } }],
  edges: [],
};

const DOCUMENT_LABELS = ["TeachingLearningMaterial", "DocumentSection", "Formatter", "FormatterSpec"];

describe("isKnownLabel", () => {
  it("accepts InstructionalRoutine even when the graph has none to copy", () => {
    expect(isKnownLabel(routineless, "InstructionalRoutine")).toBe(true);
  });

  it("accepts every document-layer label even when the graph has none to copy", () => {
    for (const label of DOCUMENT_LABELS) expect(isKnownLabel(routineless, label)).toBe(true);
  });

  it("still rejects a label that is neither canonical nor present", () => {
    expect(isKnownLabel(routineless, "Widget")).toBe(false);
  });
});

describe("deriveTemplate — first-of-kind document-layer node", () => {
  it("yields a faithful skeleton: label as kind, no normalizedType, no role, not a grouping", () => {
    for (const label of DOCUMENT_LABELS) {
      const template = deriveTemplate(routineless, label);
      expect(template.kind).toBe(label);            // PascalCase kept, not lowercased
      expect(template.labels).toEqual([label]);
      expect(template.isGrouping).toBe(false);
      expect(template.normalizedType).toBeUndefined();
      expect(template.normalizedStatementType).toBeUndefined();
      expect(template.role).toBeUndefined();        // not a routine
    }
  });
});

describe("deriveTemplate — first-of-kind InstructionalRoutine", () => {
  it("yields a faithful routine skeleton (PascalCase kind, routine role, no normalizedType)", () => {
    const template = deriveTemplate(routineless, "InstructionalRoutine");
    // Canonical kind is the label verbatim — NOT the lowercased default that
    // would leave a routine as "instructionalroutine" and mismatch seeded ones.
    expect(template.kind).toBe("InstructionalRoutine");
    expect(template.labels).toEqual(["InstructionalRoutine"]);
    expect(template.isGrouping).toBe(false);
    expect(template.role).toBe("instructional-routine"); // matches assembleCatalog's routine nodes
    expect(template.normalizedType).toBeUndefined();     // seeded routines carry none
  });
});

// One graph can hold several sources: ci/reading holds every edition of the
// guide, one course each. A node added to the Wolof course must cite the Wolof
// guide, not whichever edition's node happens to come first in the graph.
describe("deriveTemplate — provenance from the node's own corner of the graph", () => {
  const cites = (edition: string) => ({ attributionStatement: `Source: Guide CI – ${edition}`, inLanguage: "fr" });
  const node = (id: string, label: string, raw: Record<string, unknown>) =>
    ({ id, type: label, namespace: "ns", labels: [label], spine: true, properties: { raw } });
  const contains = (from: string, to: string) =>
    ({ id: `${from}>${to}`, type: "hasPart", from, to, namespace: "ns", properties: {} });

  const twoEditions: MutationGraph = {
    nodes: [
      node("day-pulaar", "Lesson", cites("Pulaar")),
      node("session-pulaar", "Activity", { ...cites("Pulaar"), position: 1 }),
      node("day-wolof", "Lesson", cites("Wolof")),
      node("session-wolof", "Activity", { ...cites("Wolof"), position: 1 }),
      node("day-wolof-empty", "Lesson", cites("Wolof")),
    ],
    edges: [
      contains("day-pulaar", "session-pulaar"),
      contains("day-wolof", "session-wolof"),
    ],
  };

  it("copies a sibling of the same label under the same parent", () => {
    const template = deriveTemplate(twoEditions, "Activity", "day-wolof");
    expect(template.boilerplate.attributionStatement).toBe("Source: Guide CI – Wolof");
  });

  it("takes the parent's values when the parent holds no node of that label yet", () => {
    const template = deriveTemplate(twoEditions, "Activity", "day-wolof-empty");
    expect(template.boilerplate.attributionStatement).toBe("Source: Guide CI – Wolof");
  });

  it("keeps only the fields the label's example carries", () => {
    const parentWithMore: MutationGraph = {
      nodes: [...twoEditions.nodes, node("day-extra", "Lesson", { ...cites("Seereer"), gradeLevel: "CI" })],
      edges: twoEditions.edges,
    };
    const template = deriveTemplate(parentWithMore, "Activity", "day-extra");
    expect(template.boilerplate).toEqual({ attributionStatement: "Source: Guide CI – Seereer", inLanguage: "fr" });
  });

  it("still copies the first example when no parent is given", () => {
    expect(deriveTemplate(twoEditions, "Activity").boilerplate.attributionStatement).toBe("Source: Guide CI – Pulaar");
  });
});
