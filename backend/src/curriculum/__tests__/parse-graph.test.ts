/*
 * Proves ONE generic parser serves both subjects: parse each real source graph
 * with its descriptor and assert the resulting CurriculumModel has the right
 * spine shape (kinds, counts, and edge-derived parent/child links). This is the
 * 2a checkpoint — the parser is validated before any adapter is wired to it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { parseGraph, type GraphParseDescriptor } from "../parse-graph.js";
import { resolvePrune } from "../prunes.js";
import type { CurriculumModel, CurriculumUnit } from "../../types.js";
import { chapterFixtureGraph } from "../../__tests__/index.js";
import { getRegisteredProfile } from "../../adapters/index.js";

const load = (rel: string) => JSON.parse(readFileSync(resolve(rel), "utf8"));

// Descriptors mirror what the profiles declare. Kinds are the graph's OWN
// canonical values now — no role/label table: a LessonGrouping is named by its
// `groupName` (Chapitre/Semaine/Jour), a StandardsFrameworkItem by its
// `normalizedStatementType` (Standard / Standard Grouping), a content leaf by its
// LC label (Lesson/LearningComponent/Activity/Material).
/*
 * The REAL maths parse descriptor, not a copy of it.
 *
 * This was a two-line literal restating what the profile declares, and it
 * drifted: the profile moved to `numberFrom: "position"` for the V2 graph while
 * this copy still said "order", so the suite kept passing against a descriptor
 * production had stopped using. Reading it from the profile is the point — the
 * parse being tested is the parse that ships.
 */
const MATHS: GraphParseDescriptor = getRegisteredProfile("senegal", "ci", "maths-paeem")!.parse;

// Reading parsed WITHOUT its prune here, to exercise the raw parser directly (the
// prune is applied by the profile via resolvePrune; it only removes nodes, never
// changes links, so the structural assertions below hold either way).
const READING: GraphParseDescriptor = {
  numberFrom: "position",
};

const kindCounts = (model: CurriculumModel, kinds: string[]) =>
  Object.fromEntries(kinds.map((kind) => [kind, model.unitsOfKind(kind).length]));

// A standard's kind is its `statementType` (many values), so leaf standards are
// counted by their structural class: normalizedStatementType "Standard".
const leafStandards = (model: CurriculumModel): CurriculumUnit[] =>
  [...model.byId.values()].filter((u) => u.properties.normalizedStatementType === "Standard");

describe("generic parseGraph — maths (new shape)", () => {
  const model = parseGraph(load("test/fixtures/senegal/ci/maths-paeem/knowledge_graph.json"), MATHS);

  it("classifies the maths spine by its own canonical fields", () => {
    // A grouping's kind is its `groupName`, a standard's is its `statementType`
    // (Arithmétique/Mesure/…, and "Domaine" for the 4 strand groupings). ci/maths-paeem
    // groups by `Unité` since the V2 rebuild — by `Semaine` before that and by
    // `Chapitre` before that again — so what is asserted here is that the kind
    // comes from the field, not which value this term's curriculum happens to use.
    const counts = kindCounts(model, ["Unité", "Semaine", "Chapitre", "Lesson", "Domaine"]);
    expect(counts.Unité).toBeGreaterThan(0);
    expect(counts.Semaine + counts.Chapitre).toBe(0);
    expect(counts.Lesson).toBeGreaterThan(0);
    expect(counts.Domaine).toBe(4);
    // Content ordinals come from the canonical LC `position` (profile
    // numberFrom). Every lesson has one — they had none at all for a fortnight
    // when the profile still read the metadata.order that V2 dropped.
    expect(model.unitsOfKind("Lesson").every((u) => typeof u.order === "number")).toBe(true);
    // A leaf standard's KIND is its own statementType — the property being
    // tested. Which values a curriculum uses is its business ("Objectif
    // spécifique" in V2; "Arithmétique"/"Mesure"/… before it), so the assertion
    // is that the kind came from the field, for every leaf.
    const leaves = leafStandards(model);
    expect(leaves.length).toBeGreaterThan(0);
    for (const leaf of leaves) {
      expect(model.unitsOfKind(leaf.kind)).toContain(leaf);
      expect(leaf.kind).toBe(leaf.properties.statementType ?? leaf.properties.normalizedStatementType);
    }
    // components/tasks exist (incl. out-of-spine ones, matching legacy parse)
    expect(model.unitsOfKind("LearningComponent").length).toBeGreaterThan(0);
    expect(model.unitsOfKind("Activity").length).toBeGreaterThan(0);
  });

  // The V2 rebuild removed every Assessment node, so the bilan parse is covered
  // on the synthetic graph below rather than here.
});

describe("generic parseGraph — chapter shapes (synthetic graph)", () => {
  // ci/maths-paeem retired its chapters, but a subject may still group by
  // Chapitre/Unité/Module, so the parse of that shape needs a graph that has one.
  const model = parseGraph(chapterFixtureGraph(), MATHS);

  it("classifies a Chapitre grouping by its groupName", () => {
    expect(model.unitsOfKind("Chapitre").length).toBe(2);
    expect(model.unitsOfKind("Semaine").length).toBe(2);
  });

  it("links chapter→lesson→activity via the content tree (not a number join)", () => {
    const chapter = model.unitsOfKind("Chapitre").find((unit) => unit.order === 1)!;
    const lessons = model.childrenOf(chapter.id).filter((unit) => unit.kind === "Lesson");
    expect(lessons.length).toBeGreaterThan(0);

    const tasks = model.childrenOf(lessons[0].id).filter((unit) => unit.kind === "Activity");
    expect(tasks.length).toBeGreaterThan(0);
  });

  /*
   * The BILAN. ci/maths-paeem carried 28 Assessment nodes until the V2 rebuild
   * (2026-09) removed them; `isAssessment` is still canonical data any subject
   * may carry — `educationalUse: "Assessment"` set in parseGraph — so the parse
   * of that shape is covered here rather than against a graph that dropped it.
   */
  it("parses an Assessment node as its own kind, with isAssessment from educationalUse", () => {
    const bilans = model.unitsOfKind("Assessment");
    expect(bilans).toHaveLength(1);
    // It is its OWN kind, so it never swells the Lesson count beside it.
    expect(model.unitsOfKind("Lesson").some((u) => u.kind === "Assessment")).toBe(false);
    // The flag is explicit data, not a guess from the title.
    expect(bilans.every((u) => u.isAssessment)).toBe(true);
    expect(bilans.every((u) => typeof u.order === "number")).toBe(true);
    // And it sits under its chapter, alongside that chapter's lessons.
    const chapter = model.unitsOfKind("Chapitre").find((unit) => unit.order === 1)!;
    expect(model.childrenOf(chapter.id).some((child) => child.kind === "Assessment")).toBe(true);
  });

  it("keeps chapter progression from hasDependency edges", () => {
    const withProgression = model.unitsOfKind("Chapitre").filter((chapter) => chapter.buildsTowards.length > 0);
    expect(withProgression.length).toBeGreaterThan(0);
  });
});

describe("generic parseGraph — reading (Scope B — daily sessions)", () => {
  const model = parseGraph(load("test/fixtures/senegal/ce1/reading/knowledge_graph.json"), READING);

  it("classifies weeks, sessions, standard leaves", () => {
    expect(model.unitsOfKind("Semaine").length).toBeGreaterThan(0);
    expect(model.unitsOfKind("Lesson").length).toBeGreaterThan(0);
    expect(leafStandards(model).length).toBeGreaterThan(0);
    expect(model.unitsOfKind("LearningComponent").length).toBeGreaterThan(0);
  });

  it("derives the week number from a bare-number description", () => {
    const week = model.unitsOfKind("Semaine").find((unit) => unit.order === 3)!;
    expect(week).toBeTruthy();
    expect(week.title).toBe("3");
  });

  it("holds Jour 1–5 days, each with its sessions; all-but-Remédiation aligned to a standard", () => {
    // A week holds five DAYS and each day its SESSIONS. Both are content leaves,
    // so they are keyed by their LC label: the day is a `Lesson` ("Jour 1"…"Jour 5"),
    // the session an `Activity` ("Expression Orale", "Lecture"…). There is no `Jour`
    // grouping kind — that was the pre-Course shape.
    const week = model.unitsOfKind("Semaine").find((unit) => unit.order === 3)!;
    const days = model.childrenOf(week.id).filter((unit) => unit.kind === "Lesson");
    expect(days.length).toBe(5); // Jour 1–5
    expect(days.map((day) => day.text)).toEqual(["Jour 1", "Jour 2", "Jour 3", "Jour 4", "Jour 5"]);

    const sessions = days.flatMap((day) => model.childrenOf(day.id).filter((unit) => unit.kind === "Activity"));
    expect(sessions.length).toBe(22); // the week's full daily timetable, across the 5 days

    // session supports its standard ⇒ standard.childIds ∋ the session.
    const standardForSession = new Map<string, string>();
    for (const standard of leafStandards(model)) {
      for (const child of model.childrenOf(standard.id)) {
        if (child.kind === "Activity") standardForSession.set(child.id, standard.id);
      }
    }
    const aligned = sessions.filter((session) => standardForSession.has(session.id));
    const unaligned = sessions.filter((session) => !standardForSession.has(session.id));
    expect(aligned.length).toBe(21); // every session but Remédiation
    expect(unaligned).toHaveLength(1);
    expect((unaligned[0].properties.metadata as { session_category?: string }).session_category).toBe("remediation");

    const withComponents = aligned.filter((session) => model.childrenOf(standardForSession.get(session.id)!).some((child) => child.kind === "LearningComponent"));
    expect(withComponents.length).toBeGreaterThan(0);
  });
});

describe("document / rendering layer — kept out of the spine, round-trips in rawGraph", () => {
  const node = (id: string, labels: string[], properties: Record<string, unknown>) => ({ id, labels, properties });
  const rel = (start: string, end: string, type: string) => ({ id: `${type}:${start}->${end}`, start, end, type });
  // A curriculum Course plus a document layer beside it: a TLM that `covers` the
  // Course, a doc-wide Formatter with one FormatterSpec, and a DocumentSection that
  // `covers` the lone Lesson. None of the document labels are curriculum.
  const raw = {
    nodes: [
      node("course", ["Course"], { description: "Guide" }),
      node("les", ["Lesson"], { position: 1, description: "Leçon 1" }),
      node("tlm", ["TeachingLearningMaterial"], { description: "Manuel de l'élève", metadata: { assemblyGuide: "one page per lesson" } }),
      node("sec", ["DocumentSection"], { position: 1, description: "Page 1" }),
      node("fmt", ["Formatter"], { description: "Art style" }),
      node("spec", ["FormatterSpec"], { position: 1, content: "warm palette" }),
    ],
    relationships: [
      rel("course", "les", "hasPart"),
      rel("tlm", "course", "covers"),
      rel("tlm", "sec", "hasPart"),
      rel("sec", "les", "covers"),
      rel("tlm", "fmt", "hasPart"),
      rel("fmt", "spec", "hasPart"),
    ],
  };
  const model = parseGraph(raw, { numberFrom: "position" });

  it("excludes every document-layer node from the CurriculumModel", () => {
    expect(model.byId.has("course")).toBe(true);
    expect(model.byId.has("les")).toBe(true);
    for (const docId of ["tlm", "sec", "fmt", "spec"]) expect(model.byId.has(docId)).toBe(false);
    // The Course keeps its real content children; the `covers`-linked section never
    // folds in as one (covers is not a containment edge).
    expect(model.childrenOf("course").map((u) => u.id)).toEqual(["les"]);
  });

  it("preserves the document nodes + covers edges verbatim in rawGraph for re-export", () => {
    const rawIds = new Set(model.rawGraph!.nodes.map((n) => n.id));
    for (const id of ["tlm", "sec", "fmt", "spec"]) expect(rawIds.has(id)).toBe(true);
    const covers = model.rawGraph!.relationships.filter((e) => e.type === "covers");
    expect(covers.map((e) => `${e.start}->${e.end}`).sort()).toEqual(["sec->les", "tlm->course"]);
  });
});

describe("content-reachable-from-roots prune (scope-from-Course)", () => {
  const prune = (rootKinds: string[]): GraphParseDescriptor => ({
    numberFrom: "position",
    postParse: resolvePrune({ strategy: "content-reachable-from-roots", rootKinds }),
  });

  it("adding the Course rootKind reaches the same reading set, plus the Course node itself", () => {
    // Every reading week hangs under the Course by hasPart, so a week is reachable
    // either way — naming "Course" as a root only pulls in the Course node, not new
    // subtrees. Guards against the closure quietly widening or narrowing.
    const raw = load("test/fixtures/senegal/ce1/reading/knowledge_graph.json");
    const semaineOnly = parseGraph(raw, prune(["Semaine"]));
    const withCourse = parseGraph(raw, prune(["Course", "Semaine"]));

    const addedByCourseRoot = [...withCourse.byId.keys()].filter((id) => !semaineOnly.byId.has(id));
    expect(addedByCourseRoot.map((id) => withCourse.byId.get(id)!.kind)).toEqual(["Course"]);
    expect(semaineOnly.byId.size).toBeGreaterThan(0);
    expect(withCourse.unitsOfKind("Semaine").length).toBe(semaineOnly.unitsOfKind("Semaine").length);
  });

  it("with rootKinds ['Course'] keeps the Course-rooted tree + aligned standards, drops orphans", () => {
    // A minimal reading-shaped graph: Course ▸ week ▸ day ▸ session, the session
    // teaching a standard (which carries a component); plus an orphan week (not under
    // the Course) and an unrelated standard — both must be pruned.
    const node = (id: string, labels: string[], properties: Record<string, unknown>) => ({ id, labels, properties });
    const rel = (start: string, end: string, type: string) => ({ id: `${type}:${start}->${end}`, start, end, type });
    const raw = {
      nodes: [
        node("course", ["Course"], { description: "Guide de l'enseignant" }),
        node("wk", ["LessonGrouping"], { groupName: "Semaine", position: 1, description: "1" }),
        node("day", ["LessonGrouping"], { groupName: "Jour", position: 1, description: "Jour 1" }),
        node("sess", ["Lesson"], { position: 1, description: "Session" }),
        node("std", ["StandardsFrameworkItem"], { normalizedStatementType: "Standard", statementType: "Lecture", description: "OS" }),
        node("comp", ["LearningComponent"], { description: "composante" }),
        node("orphan-wk", ["LessonGrouping"], { groupName: "Semaine", position: 9, description: "9" }),
        node("unrelated-std", ["StandardsFrameworkItem"], { normalizedStatementType: "Standard", statementType: "Lecture", description: "autre OS" }),
      ],
      relationships: [
        rel("course", "wk", "hasPart"),
        rel("wk", "day", "hasPart"),
        rel("day", "sess", "hasPart"),
        rel("sess", "std", "hasEducationalAlignment"),
        rel("comp", "std", "supports"),
      ],
    };
    const model = parseGraph(raw, prune(["Course"]));
    for (const kept of ["course", "wk", "day", "sess", "std", "comp"]) expect(model.byId.has(kept)).toBe(true);
    for (const dropped of ["orphan-wk", "unrelated-std"]) expect(model.byId.has(dropped)).toBe(false);
  });
});
