/*
 * The official standards script files what the lesson pages print under the
 * official tree, and links a séance only to what is settled. Runs on a tiny
 * made-up CP graph, so it needs neither the store nor an export.
 */
import { describe, it, expect } from "vitest";
// @ts-expect-error — a plain script, without types
import { buildOfficialStandards } from "../../../scripts/audit/fiche/official-standards.mjs";

const standard = (id: string, statementType: string, description: string, metadata = {}) =>
  ({ id, labels: ["StandardsFrameworkItem"], properties: { description, statementType, metadata } });
const page = (id: string, statementType: string, description: string, palierNumber?: number) =>
  standard(id, statementType, description, { provenance: "quoted-from-guide", palierNumber });
const child = (start: string, end: string) => ({ id: `${start}>${end}`, type: "hasChild", start, end, properties: {} });

const graph = {
  nodes: [
    { id: "framework", labels: ["StandardsFramework"], properties: { description: "CBEB", metadata: { editions: ["wolof"] } } },
    standard("oral", "strand", "Communication orale"),
    page("palier7", "substage", "Palier 7 : …", 7),
    page("palier8", "substage", "Palier 8 : …", 8),
    page("describe", "expectation", "Décrire un objet, un lieu."),
  ],
  // The guide prints this objective under Palier 8 too, which is a misprint.
  relationships: [child("framework", "oral"), child("oral", "palier7"), child("oral", "palier8"), child("palier7", "describe"), child("palier8", "describe")],
};
const settled = { oa: "Décrire un objet ou un lieu", os: ["Décrire un objet, un lieu"] };
const seances = {
  settled: { week: 15, discipline: "langage", objectives: [settled] },
  proposed: { week: 15, discipline: "langage", objectives: [{ ...settled, approximate: true }] },
  undecided: { week: 15, discipline: "langage" },
};

describe("official reading standards", () => {
  const built = buildOfficialStandards("CP", graph, seances);
  const official = new Map<string, any>(built.nodes.map((node: any) => [node.id, node.properties]));
  const parentsOf = (id: string) => built.edges.filter((edge: any) => edge.type === "hasChild" && edge.end === id).map((edge: any) => official.get(edge.start));

  it("files a page objective under the official one, and only in its own palier", () => {
    expect(parentsOf("describe")).toMatchObject([{ description: "Décrire un objet ou un lieu", metadata: { palierNumber: 7 } }]);
    expect(built.detached).toEqual(expect.arrayContaining(["palier7>describe", "palier8>describe"]));
  });

  it("never detaches the strand from its framework", () => {
    expect(built.detached).not.toContain("framework>oral");
  });

  it("links a séance only when its objective is settled", () => {
    expect(built.links.map((link: any) => link.start)).toEqual(["settled"]);
    expect(official.get(built.links[0].end)).toMatchObject({ statementType: "Objectif spécifique", description: "Décrire un objet, un lieu" });
  });

  it("gives the same ids on a second run", () => {
    expect(buildOfficialStandards("CP", graph, seances)).toEqual(built);
  });
});
