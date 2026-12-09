/*
 * Generic Course readers (coursesOf / courseSubgraph) — they surface raw LC
 * nodes with no projection. Exercised against the CI maths bundle (the one
 * subject with real Course nodes) and a subject with none.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { subjectDir, KG_FIXTURE } from "../../__tests__/index.js";
import { resolveAdapter } from "../../adapters/index.js";
import { coursesOf, courseSubgraph, standardsFor } from "../courses.js";

const modelFor = (grade: string, subject: string, workspace = "senegal") => {
  const raw = JSON.parse(readFileSync(resolve(subjectDir(workspace, grade, subject), KG_FIXTURE), "utf8"));
  return resolveAdapter(workspace, grade, subject)!.parse(raw);
};

describe("coursesOf / courseSubgraph — generic Course readers", () => {
  // ci/maths-paeem had two Courses until the Student's Book became a
  // TeachingLearningMaterial; "Outil de l'élève" and "Guide de l'enseignant" are
  // TLMs now, leaving one content Course.
  it("lists the maths Course nodes as raw LC nodes", () => {
    const courses = coursesOf(modelFor("ci", "maths-paeem"));
    expect(courses).toHaveLength(1);
    expect(courses.every((course) => course.labels.includes("Course"))).toBe(true);
    expect(String(courses[0].properties.description)).toMatch(/^Planification/);
  });

  it("returns the containment subtree under a course, with edges among its nodes", () => {
    const model = modelFor("ci", "maths-paeem");
    const student = coursesOf(model)[0];
    const subgraph = courseSubgraph(model, student.id)!;
    expect(subgraph).not.toBeNull();
    expect(subgraph.course).toBe(student.id);

    // the course itself + its week LessonGroupings are present
    expect(subgraph.nodes.some((node) => node.id === student.id)).toBe(true);
    // Not a count: how many groupings the curriculum has is a curriculum
    // decision (23 weeks in 2026-08, 12 units in 2026-09), and this test is
    // about the subgraph being complete and self-contained, not about how maths
    // happens to be organised this term.
    const groupings = subgraph.nodes.filter((node) => node.labels.includes("LessonGrouping"));
    expect(groupings.length).toBeGreaterThan(0);

    // every returned edge connects two returned nodes (self-contained subgraph)
    const ids = new Set(subgraph.nodes.map((node) => node.id));
    expect(subgraph.edges.every((edge) => ids.has(edge.start) && ids.has(edge.end))).toBe(true);
  });

  it("does NOT follow usesRoutine — formatters/routines reach generation via the TLM, not the Course", () => {
    const model = modelFor("ci", "maths-paeem");
    const student = coursesOf(model)[0];

    // Sanity: the fixture still has usesRoutine edges pointing OUT of this Course,
    // so "the walk doesn't follow them" is a real assertion, not a vacuous one.
    const usesRoutineOutOfCourse = model.rawGraph!.relationships.filter(
      (edge) => edge.type === "usesRoutine" && edge.start === student.id,
    );
    expect(usesRoutineOutOfCourse.length).toBeGreaterThan(0);

    const subgraph = courseSubgraph(model, student.id)!;
    // The Course subtree is pure containment: no formatter/routine node comes in,
    // and no usesRoutine edge survives inside it (Phase 4 — those hang off the TLM).
    expect(subgraph.nodes.some((node) => node.labels.includes("InstructionalRoutine"))).toBe(false);
    expect(subgraph.nodes.some((node) => node.labels.includes("Formatter"))).toBe(false);
    expect(subgraph.edges.some((edge) => edge.type === "usesRoutine")).toBe(false);
  });

  it("returns null for a non-Course id and an unknown id", () => {
    const model = modelFor("ci", "maths-paeem");
    const someLesson = model.rawGraph!.nodes.find((node) => (node.labels ?? []).includes("Lesson"))!;
    expect(courseSubgraph(model, someLesson.id)).toBeNull();
    expect(courseSubgraph(model, "no-such-id")).toBeNull();
  });

  it("returns [] for a subject whose graph has no Course node", () => {
    // Nigeria is the spine-only case: a standards framework and nothing else, which
    // is where every new workspace starts. (Reading used to stand here — it has had
    // its own content Course since the reading-Course migration.)
    expect(coursesOf(modelFor("primary-1-3", "maths", "nigeria"))).toEqual([]);
    expect(coursesOf(modelFor("ce1", "reading"))).toHaveLength(1);
  });

  it("standardsFor reaches the spine from a lesson: the aligned SFI + its components + illustrative activities", () => {
    const model = modelFor("ci", "maths-paeem");
    // a teacher-guide lesson that aligns to an OS (student-book lessons don't yet)
    const aligned = new Set(model.rawGraph!.relationships.filter((edge) => edge.type === "hasEducationalAlignment").map((edge) => edge.start));
    const lesson = model.rawGraph!.nodes.find((node) => (node.labels ?? []).includes("Lesson") && aligned.has(node.id))!;
    const standards = standardsFor(model, lesson.id)!;
    expect(standards.node).toBe(lesson.id);
    expect(standards.nodes.some((node) => node.labels.includes("StandardsFrameworkItem"))).toBe(true);
    expect(standards.edges.some((edge) => edge.type === "hasEducationalAlignment" && edge.start === lesson.id)).toBe(true);
    // bounded — a single lesson's neighborhood, not the whole spine
    expect(standards.nodes.length).toBeLessThan(30);
  });

  it("standardsFor returns empty nodes for a node wired to no standard", () => {
    const model = modelFor("ci", "maths-paeem");
    // The placeholder student-book lessons this used to pick went away with the
    // Student's Book Course; any unaligned content node exercises the same path.
    const aligned = new Set(model.rawGraph!.relationships.filter((edge) => edge.type === "hasEducationalAlignment").map((edge) => edge.start));
    const unaligned = model.rawGraph!.nodes.find(
      (node) => (node.labels ?? []).includes("LessonGrouping") && !aligned.has(node.id),
    )!;
    expect(unaligned, "the fixture should hold an unaligned grouping").toBeTruthy();
    expect(standardsFor(model, unaligned.id)!.nodes).toEqual([]);
    expect(standardsFor(model, "no-such-id")).toBeNull();
  });
});
