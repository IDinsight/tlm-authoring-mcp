/*
 * The page rules — a composed block tree against the geometry that will lay it out.
 *
 * These are the `requires: "blockTree"` half of lint_content, which sat
 * advertised-but-empty until both halves existed: a block tree (WP4's renderer)
 * and a merged `render` spec to judge it against.
 *
 * Every rule here catches a page that RENDERS SUCCESSFULLY and wrongly, which is
 * the point of having them. An undefined style silently becomes body text; an
 * unresolvable picture silently becomes the document's first picture. No page
 * count catches either, so a human has to look — and the reported session's
 * experience is that a human looks by luck.
 *
 * What is NOT tested here, because it must not exist: any rule that knows what a
 * CI-maths fiche looks like. Every limit below comes from the spec passed in.
 */
import { describe, it, expect } from "vitest";
import { lintPage, PAGE_RULES, type PageInput } from "../lint-page.js";
import type { Block } from "../../render/index.js";
import type { RenderSpec } from "../../kg-recipes/index.js";

const line = (text: string, style?: string): Block => ({ kind: "line", runs: [{ text }], ...(style ? { style } : {}) });
const picture = (media: string, role = "band"): Block => ({ kind: "line", runs: [{ image: { media, role, aspectRatio: 1 } }] });

/** A page, with a formatter that defines two block styles by default. */
function page(blocks: Block[], spec: RenderSpec, media: string[] = [], ignore?: string[]): PageInput {
  return {
    tree: { blocks, media: media.map((name) => ({ name })) },
    spec,
    scopeId: "sec-1",
    ...(ignore ? { ignore: new Set(ignore) } : {}),
  };
}

const twoStyles = { blocks: { banner: { fill: "1F7A1F" }, bullet: { maxChars: 40 } } } as RenderSpec;

const rulesOf = (findings: { rule: string }[]) => findings.map((finding) => finding.rule);

describe("a style the formatter stack does not define", () => {
  it("flags it, and lists what IS defined", () => {
    const findings = lintPage(page([line("Phase 1", "bandeau")], twoStyles));

    expect(rulesOf(findings)).toEqual(["page-unknown-block-style"]);
    // Naming the defined styles is what turns the finding into a fix: the
    // commonest cause is a near-miss spelling of a real one.
    expect(findings[0].message).toContain("'bandeau'");
    expect(findings[0].message).toContain("banner");
    expect(findings[0].fix).toMatch(/silently lose their styling/);
  });

  it("looks inside tables, and inside tables in tables", () => {
    // The pupil tool's answer grids are nested tables; a walker that stopped at
    // the first level would miss most of a page.
    const nested: Block = {
      kind: "table",
      rows: [[{ blocks: [{ kind: "table", rows: [[{ blocks: [line("x", "ghost")] }]] }] }]],
    };
    expect(rulesOf(lintPage(page([nested], twoStyles)))).toEqual(["page-unknown-block-style"]);
  });

  it("checks a run's and a cell's style, not only a block's", () => {
    const runStyled: Block = { kind: "line", runs: [{ text: "x", style: "ghostRun" }] };
    const cellStyled: Block = { kind: "table", rows: [[{ blocks: [], style: "ghostCell" }]] };
    const message = lintPage(page([runStyled, cellStyled], twoStyles))[0].message;

    expect(message).toContain("ghostRun");
    expect(message).toContain("ghostCell");
  });

  it("stays quiet when the stack defines NO block styles at all", () => {
    // That is a different and larger problem — the formatter carries no geometry
    // — and render_document already refuses it. Reporting every style here as
    // unknown would bury that under noise.
    expect(lintPage(page([line("x", "anything")], {} as RenderSpec))).toEqual([]);
  });

  it("is quiet on a page whose styles are all defined", () => {
    expect(lintPage(page([line("Phase 1", "banner"), line("a", "bullet")], twoStyles))).toEqual([]);
  });
});

describe("a line longer than its own style allows", () => {
  it("flags it against the limit the SPEC declares", () => {
    const findings = lintPage(page([line("x".repeat(41), "bullet")], twoStyles));

    expect(rulesOf(findings)).toEqual(["page-line-over-max-chars"]);
    expect(findings[0].message).toContain("allows 40");
    expect(findings[0].message).toContain("41");
  });

  it("is quiet at exactly the limit", () => {
    expect(lintPage(page([line("x".repeat(40), "bullet")], twoStyles))).toEqual([]);
  });

  it("says nothing about a style that declares no limit", () => {
    expect(lintPage(page([line("x".repeat(500), "banner")], twoStyles))).toEqual([]);
  });

  it("measures the whole line, runs joined", () => {
    // A line is composed of runs; measuring one run would let a long line
    // through in pieces.
    const split: Block = { kind: "line", style: "bullet", runs: [{ text: "x".repeat(30) }, { text: "y".repeat(30) }] };
    expect(rulesOf(lintPage(page([split], twoStyles)))).toEqual(["page-line-over-max-chars"]);
  });
});

describe("more pictures than the geometry allows", () => {
  const capped = { images: { maxPerSection: 2 } } as RenderSpec;

  it("flags a page over the cap", () => {
    const findings = lintPage(page([picture("a.png"), picture("b.png"), picture("c.png")], capped, ["a.png", "b.png", "c.png"]));

    expect(rulesOf(findings)).toContain("page-images-over-cap");
    expect(findings[0].message).toContain("allows 2");
  });

  it("tells the reader to check the cap before cutting the page", () => {
    // The live ci/maths-paeem bag still carries a two-image ceiling its prose dropped,
    // so cropping a good page to satisfy it would be the wrong repair.
    const findings = lintPage(page([picture("a.png"), picture("b.png"), picture("c.png")], capped, ["a.png", "b.png", "c.png"]));
    expect(findings[0].fix).toMatch(/CHECK WHICH before you cut/);
  });

  it("is quiet at the cap, and when no cap is declared", () => {
    expect(lintPage(page([picture("a.png"), picture("b.png")], capped, ["a.png", "b.png"]))).toEqual([]);
    expect(lintPage(page([picture("a.png"), picture("b.png"), picture("c.png")], {} as RenderSpec, ["a.png", "b.png", "c.png"]))).toEqual([]);
  });
});

describe("a picture the document does not carry", () => {
  it("flags it — the renderer would substitute a DIFFERENT picture", () => {
    const findings = lintPage(page([picture("missing.png")], twoStyles, ["present.png"]));

    expect(rulesOf(findings)).toEqual(["page-missing-media"]);
    expect(findings[0].message).toContain("'missing.png'");
    // The reason this one must not be shipped past: docx.ts resolves an
    // unknown media name with `?? "rId1"`, so the page comes out looking
    // finished with the wrong image in that slot.
    expect(findings[0].fix).toMatch(/FIRST picture/);
  });

  it("reports each missing name once, however many times it is placed", () => {
    const findings = lintPage(page([picture("gone.png"), picture("gone.png")], twoStyles, []));
    expect(findings[0].message).toContain("1 picture(s)");
  });

  it("is quiet when every picture is carried", () => {
    expect(lintPage(page([picture("a.png")], twoStyles, ["a.png"]))).toEqual([]);
  });
});

describe("the page and the graph agree on which pictures it carries", () => {
  // A page whose media carries pictures by node, by name, or by neither.
  const withMedia = (blocks: Block[], media: { name: string; nodeId?: string }[], attached?: { id: string; name: string }[]): PageInput => ({
    tree: { blocks, media },
    spec: twoStyles,
    scopeId: "sec-1",
    ...(attached !== undefined ? { attached } : {}),
  });
  const bande = { id: "pic-1", name: "bande-1" };

  it("stays silent when the caller resolved no attached list — silence is not a verdict", () => {
    const findings = lintPage(withMedia([picture("stray.png")], [{ name: "stray.png" }]));
    expect(rulesOf(findings)).not.toContain("page-picture-not-attached");
    expect(rulesOf(findings)).not.toContain("page-picture-unplaced");
  });

  it("flags a placed picture that is attached to nothing, and names what IS attached", () => {
    const findings = lintPage(withMedia([picture("stray.png")], [{ name: "stray.png" }], [bande]));
    expect(rulesOf(findings)).toContain("page-picture-not-attached");
    const finding = findings.find((f) => f.rule === "page-picture-not-attached")!;
    expect(finding.message).toContain("'stray.png'");
    expect(finding.message).toContain("'bande-1'");
    expect(finding.fix).toMatch(/attach_image/);
  });

  it("accepts a picture placed by its node id, whatever the page calls it", () => {
    const findings = lintPage(withMedia([picture("b1.png")], [{ name: "b1.png", nodeId: "pic-1" }], [bande]));
    expect(rulesOf(findings)).toEqual([]);
  });

  it("accepts a picture placed by the attached name, for a page that carries the bytes itself", () => {
    const findings = lintPage(withMedia([picture("bande-1")], [{ name: "bande-1" }], [bande]));
    expect(rulesOf(findings)).toEqual([]);
  });

  it("leaves a fixed asset of the namespace alone — a pictogram named by its path is the formatter's, not a picture of the curriculum", () => {
    const input = withMedia([picture("rep-etoile.svg")], [], [bande]);
    input.tree.media = [{ name: "rep-etoile.svg", relPath: "assets/rep-etoile.svg" }] as unknown as typeof input.tree.media;
    const findings = lintPage(input);
    expect(rulesOf(findings)).not.toContain("page-picture-not-attached");
  });

  it("flags an attached picture the page leaves out, as a warning with its name", () => {
    const findings = lintPage(withMedia([line("Only words.", "bullet")], [], [bande]));
    expect(rulesOf(findings)).toEqual(["page-picture-unplaced"]);
    expect(findings[0].severity).toBe("warning");
    expect(findings[0].message).toContain("'bande-1'");
  });

  it("is quiet when nothing is attached and nothing is placed", () => {
    expect(lintPage(withMedia([line("x", "bullet")], [], []))).toEqual([]);
  });
});

describe("the per-node escape hatch reaches the page rules too", () => {
  it("silences exactly the named rule and no other", () => {
    const bad = [line("x".repeat(41), "bullet"), picture("missing.png")];
    // Both rules fire without the hatch…
    expect(rulesOf(lintPage(page(bad, twoStyles, []))).sort())
      .toEqual(["page-line-over-max-chars", "page-missing-media"]);
    // …and silencing one leaves the other standing, which is what makes the
    // hatch usable: it is declared per rule, on the node, with no deploy.
    expect(rulesOf(lintPage(page(bad, twoStyles, [], ["page-line-over-max-chars"]))))
      .toEqual(["page-missing-media"]);
  });
});

describe("the rule set", () => {
  it("declares a stable id and a summary for each rule, so rulesPending can list them", () => {
    expect(PAGE_RULES.map((rule) => rule.id)).toEqual([
      "page-unknown-block-style", "page-line-over-max-chars", "page-images-over-cap", "page-missing-media",
      "page-picture-not-attached", "page-picture-unplaced",
      "page-answer-differs", "page-directive-missing", "page-band-floats-above-threshold",
    ]);
    expect(PAGE_RULES.every((rule) => rule.summary.length > 20)).toBe(true);
  });

  it("reports every finding against the node the page was composed for", () => {
    const findings = lintPage(page([line("x", "ghost"), picture("gone.png")], twoStyles, []));
    expect(findings.every((finding) => finding.nodeId === "sec-1")).toBe(true);
  });
});

// ── The comparison rules: the page against the curriculum it covers ──────────
// Made possible by the 12 September migrations: an activity's answer is a field
// on the node, and every placed picture is attached to the activity it
// illustrates — so a printed answer has something to be compared with.

const band = (media: string, aspectRatio: number, float: boolean): Block => ({ kind: "line", runs: [{ image: { media, role: "bande", aspectRatio, float } }] });

describe("a printed answer that differs from the activity's", () => {
  const attached = [{ id: "pic-1", name: "L20-nf-2", illustrates: "act-1" }];
  const covered = [{ id: "act-1", title: "Écris le signe du fanion qui manque au milieu de la guirlande.", answer: ["O"] }];
  const tree = (printed: string): Block[] => [
    band("L20-nf-2", 3, true),
    line("Écris le signe du fanion qui manque au milieu de la guirlande."),
    line(printed),
  ];

  it("flags the page's sign against the activity's, naming both", () => {
    const findings = lintPage({ ...page(tree("RÉPONSE : le signe X."), twoStyles, ["L20-nf-2"]), attached, covered });
    expect(rulesOf(findings)).toEqual(["page-answer-differs"]);
    expect(findings[0].message).toContain("prints X");
    expect(findings[0].message).toContain("states O");
  });

  it("is silent when they agree, and when the page says the same signs in another order", () => {
    expect(lintPage({ ...page(tree("RÉPONSE : le signe O."), twoStyles, ["L20-nf-2"]), attached, covered })).toEqual([]);
    const two = [{ id: "act-1", title: "Écris les signes des images qui disent vrai.", answer: ["X", "–"] }];
    const blocks = [band("L20-nf-2", 3, true), line("Écris les signes des images qui disent vrai."), line("RÉPONSE : le signe – et le signe X.")];
    expect(lintPage({ ...page(blocks, twoStyles, ["L20-nf-2"]), attached, covered: two })).toEqual([]);
  });

  it("stays silent with no picture above the line, and when the caller resolved nothing", () => {
    const noPicture = [line("Écris le signe du fanion qui manque au milieu de la guirlande."), line("RÉPONSE : le signe X.")];
    // (the attached-but-unplaced picture rule fires here, rightly — only the answer rule must not)
    expect(rulesOf(lintPage({ ...page(noPicture, twoStyles), attached, covered }))).not.toContain("page-answer-differs");
    expect(lintPage(page(tree("RÉPONSE : le signe X."), twoStyles, ["L20-nf-2"]))).toEqual([]);
  });

  it("ties the line to its activity through the media entry's nodeId when the names differ", () => {
    const input: PageInput = {
      tree: { blocks: tree("RÉPONSE : le signe X."), media: [{ name: "bande-2.png", nodeId: "pic-1" }] },
      spec: twoStyles, scopeId: "sec-1", attached, covered,
    };
    input.tree.blocks[0] = band("bande-2.png", 3, true);
    expect(rulesOf(lintPage(input))).toEqual(["page-answer-differs"]);
  });
});

describe("a covered activity's directive missing from the page", () => {
  const covered = [{ id: "act-1", title: "Écris le signe de l'histoire où l'on retire." }];

  it("flags a rewording, showing the nearest line", () => {
    const findings = lintPage({ ...page([line("Écoute les trois histoires. Écris le signe de celle où l'on retire.")], twoStyles), covered });
    expect(rulesOf(findings)).toEqual(["page-directive-missing"]);
    expect(findings[0].message).toContain("nearest line");
  });

  it("accepts the directive word for word, inside a longer line, and ignores spacing and the final stop", () => {
    expect(lintPage({ ...page([line("[FR!]  Écris le signe de l'histoire où l'on retire")], twoStyles), covered })).toEqual([]);
  });
});

describe("a band floating above the full-width threshold", () => {
  const spec = { ...twoStyles, images: { fullWidthAboveAspectRatio: 4 } } as RenderSpec;

  it("flags a floated picture wider than the threshold, and not one placed full width", () => {
    const findings = lintPage(page([band("wide.png", 4.5, true), band("also-wide.png", 4.5, false), band("narrow.png", 3, true)], spec, ["wide.png", "also-wide.png", "narrow.png"]));
    expect(rulesOf(findings)).toEqual(["page-band-floats-above-threshold"]);
    expect(findings[0].message).toContain("'wide.png' (4.5:1)");
    expect(findings[0].message).not.toContain("also-wide");
  });

  it("is silent when the formatter declares no threshold", () => {
    expect(lintPage(page([band("wide.png", 4.5, true)], twoStyles, ["wide.png"]))).toEqual([]);
  });
});
