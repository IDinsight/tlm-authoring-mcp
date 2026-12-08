/*
 * render_document — a composed page in, a .docx out.
 *
 * The step that used to happen on somebody's laptop, and the one the whole
 * roadmap turns on: until this existed, "self-serve authoring" meant self-serve
 * right up to the moment you wanted a document.
 *
 * What is under test is the DIVISION, more than the bytes:
 *
 *   • the model brings the STRUCTURE (a block tree) and nothing else — a tree
 *     carrying geometry is refused;
 *   • the formatter brings the GEOMETRY, merged from the node's own stack in
 *     application order;
 *   • neither half is guessed at when the other is wrong: an invalid tree or an
 *     unresolvable stack renders NOTHING and names the path.
 *
 * Plus the isolation preview_generation already has: output to the segregated
 * previews/ prefix, never the canonical bucket or history.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { seedStore, seededContexts, CE1_READING, CURATOR, APPROVER, SIGNED_IN_NO_ROLE, recordedFiles } from "../../__tests__/index.js";
import { newSessionState, runInSession, previewKey } from "../../context/index.js";
import { __setKgStoreForTest, __resetMutationsForTest } from "../../kg-store/index.js";
import { __setStorageForTest } from "../../storage/index.js";
import { __setActorForTest, type Actor } from "../../actor.js";
import { activateContext } from "../../activate.js";
import { runEditNodes } from "../recipes.js";
import { renderDocument, proposeFromDocument, pageGeometry } from "../render.js";
import { PREVIEW_LABEL, PUBLISHED_PREVIEW_LABEL } from "../preview.js";
import { checkStale } from "../documents.js";
import { unzip, documentSchema } from "../../render/index.js";
import { inventedTemplate, fontFile } from "../../__tests__/index.js";
import { CONFIG } from "../../config.js";
import type { StorageAdapter, HistoryFile } from "../../types.js";

// Gemini is stubbed: the point under test is the WIRING — that a missing
// language reaches the translator, comes back grounded in the glossary, and
// lands in its own file — not that Gemini translates. A real call here would
// spend metered budget on every test run.
const translated: { text: string; direction: string; glossaryTerms: number }[] = [];
// How many BATCHES reached the translator: the render must send a page's lines
// together, not one call per line, which is what timed a real render out.
let batches = 0;
let failLinesMatching: RegExp | null = null;
vi.mock("../../translation/index.js", () => ({
  translateBatch: async (input: { texts: string[]; direction: string; glossaryFor: (text: string) => unknown[] }) => {
    batches++;
    return input.texts.map((text, index) => {
      if (failLinesMatching?.test(text)) return { index, text, ok: false, error: "stub refused" };
      translated.push({ text, direction: input.direction, glossaryTerms: input.glossaryFor(text).length });
      return { index, text, ok: true, translation: `wo:${text}`, sourceLanguage: "French", targetLanguage: "Wolof", model: "stub", glossaryTerms: [] };
    });
  },
}));

const emptyHistory: HistoryFile = { version: 4, entries: [] };
let canonicalUploads = 0;
// Captures every PUT, keyed by object key, so the test can open each produced
// file — a per-file document writes more than one.
let uploaded: Buffer | null = null;
const uploads: { key: string; body: Buffer }[] = [];
let nextKey = "";

const storage: StorageAdapter = {
  listDocuments: async () => [],
  getObjectMd5: async () => null,
  downloadDocx: async () => Buffer.from(""),
  createUploadUrl: async () => { canonicalUploads++; return { url: "", objectKey: "", contentType: "", expiresAt: "" }; },
  createDownloadUrl: async () => ({ url: "", objectKey: "", expiresAt: "", exists: false }),
  createPreviewUpload: async (relPath) => {
    nextKey = previewKey(relPath);
    return {
      uploadUrl: "https://signed/put", downloadUrl: `https://signed/get/${relPath}`,
      objectKey: nextKey, contentType: "docx", expiresAt: "1970-01-01T00:10:00Z",
    };
  },
  readHistory: async () => emptyHistory,
};

const realFetch = globalThis.fetch;
// Registering the fixture contexts has to happen before one can be activated,
// so it runs at module load, the way every other suite here does it.
const ctx = seededContexts([CE1_READING]).find((c) => c.grade === "ce1" && c.subject === "reading")!;
// Where a rendered file WOULD be recorded if render ever logged one — it must not.
const renderNamespace = (): string => `${ctx.workspace}/${ctx.grade}/${ctx.subject}`;

// The one FormatterSpec this suite gives a render bag to, and a section whose
// stack reaches it. Both are read off the fixture rather than invented, so the
// test breaks if the fixture's document layer changes shape.
let specId: string;
let sectionId: string;

async function withCtx<T>(actor: Actor | null, fn: () => Promise<T>): Promise<T> {
  return runInSession(newSessionState(), async () => {
    __setActorForTest(actor);
    const activation = await activateContext(ctx.workspace, ctx.grade, ctx.subject);
    if (!activation.ok) throw new Error(`activate: ${activation.error}`);
    return fn();
  });
}

// A minimal page: a banner whose cell holds a line, one bulleted line, and a
// second banner that starts a page. Enough to exercise style lookup, the
// language variant, the marker and the break carrier.
const TREE = {
  blocks: [
    { kind: "table", rows: [[{ style: "sessionBanner", blocks: [
      { kind: "line", runs: [{ text: "Séance 1" }] },
    ] }]] },
    { kind: "line", style: "bullet", variant: "fr", runs: [{ text: "Regardez bien." }] },
    { kind: "table", pageBreak: "before", rows: [[{ style: "sessionBanner", blocks: [
      { kind: "line", runs: [{ text: "Séance 2" }] },
    ] }]] },
  ],
};

const RENDER_BAG = {
  page: { size: "A4", marginsCm: { top: 2.5, right: 2.5, bottom: 2.5, left: 2.5 } },
  type: { family: "Andika", sizePt: 12, leadingPt: 15.5, leadingRule: "exact" },
  blocks: { sessionBanner: { fill: "09A9E1", textColour: "FFFFFF", bold: true }, bullet: { marker: "•" } },
  pagination: { pageBreakCarrier: "banner-property" },
  language: { strategy: "per-file", variants: [
    { id: "commun", lang: "fr", colour: "000000", inAllFiles: true },
    { id: "fr", lang: "fr", colour: "C0504D", prefix: "[FR]", fileSuffix: "-FR" },
  ] },
};

/** Stage a render bag on a FormatterSpec, so the draft has a stack to resolve. */
async function stageRenderBag(bag: unknown, target = specId): Promise<void> {
  const items = [{ nodeId: target, properties: { render: bag } }];
  const dry = await runEditNodes({ items });
  if (!dry.confirmationToken) throw new Error(`staging refused: ${JSON.stringify(dry.errors)}`);
  // The items go back with the confirm: this store does not park payloads, and
  // a token-only confirm is then an ARGS_MISMATCH rather than a replay.
  const done = await runEditNodes({ items, confirm: true, confirmationToken: dry.confirmationToken as string });
  if (!done.ok) throw new Error(`staging confirm failed: ${JSON.stringify(done)}`);
}

beforeAll(() => {
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    uploaded = Buffer.from(init?.body as Uint8Array);
    uploads.push({ key: nextKey, body: uploaded });
    return { ok: true, status: 200, statusText: "OK" };
  }) as unknown as typeof fetch;
});
afterAll(() => { globalThis.fetch = realFetch; });

beforeEach(async () => {
  __setKgStoreForTest(await seedStore({ only: [CE1_READING] }));
  __setStorageForTest(storage);
  __resetMutationsForTest();
  canonicalUploads = 0; uploaded = null; uploads.length = 0;

  // Find a section and a formatter spec on its stack, from the fixture itself,
  // so the suite breaks loudly if the document layer changes shape rather than
  // quietly testing nothing.
  await withCtx(CURATOR, async () => {
    const { formatterStackFor } = await import("../../curriculum/index.js");
    const { getActiveAdapter } = await import("../../adapters/index.js");
    const model = getActiveAdapter().model();
    const sections = (model.rawGraph?.nodes ?? []).filter((n) => (n.labels ?? []).includes("DocumentSection"));
    for (const section of sections) {
      const spec = (formatterStackFor(model, section.id) ?? [])
        .find((n) => (n.labels ?? []).includes("FormatterSpec"));
      if (spec) { sectionId = section.id; specId = spec.id; return; }
    }
    throw new Error("fixture has no DocumentSection with a FormatterSpec on its stack");
  });
});

describe("render_document produces a document", () => {
  it("renders a tree through the node's own formatter stack", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE });
    });

    expect(out.error).toBeUndefined();
    expect(out.blocks).toBe(3);
    expect(out.formatters).toContain(specId);
    expect(String(out.downloadUrl)).toContain("https://signed/get");
    expect(uploaded!.length).toBeGreaterThan(500);
  });

  it("writes a file whose geometry came from the formatter, not a default", async () => {
    await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      await renderDocument({ nodeId: sectionId, document: TREE });
    });
    const doc = unzip(uploaded!).get("word/document.xml")!.toString("utf8");

    expect(doc).toContain('<w:pgSz w:w="11906" w:h="16838"/>');       // A4, explicitly
    expect(doc).toContain('w:top="1417"');                             // 2.5 cm
    expect(doc).toContain('<w:spacing w:line="310" w:lineRule="exact"/>');
    expect(doc).toContain('w:fill="09A9E1"');                          // the banner style
    expect(doc).toContain('<w:color w:val="C0504D"/>');                // the French variant
    expect(doc).toContain("<w:pageBreakBefore/>");                     // the declared carrier
    expect(doc).toContain("Regardez bien.");
  });

  it("keeps the output segregated from the canonical bucket and history", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    expect(String(out.objectKey)).toContain("previews/");
    expect(String(out.objectKey)).not.toMatch(/^documents\//);
    expect(canonicalUploads).toBe(0);
    expect(await recordedFiles(renderNamespace())).toEqual([]);
  });
});

describe("one source, one file per language", () => {
  // A tree carrying both languages: black lines belong in every file, the
  // French and Wolof ones each in their own.
  const BILINGUAL = {
    blocks: [
      { kind: "table", rows: [[{ style: "sessionBanner", blocks: [
        { kind: "line", runs: [{ text: "Séance 1" }] },
      ] }]] },
      { kind: "line", variant: "commun", runs: [{ text: "E. pose des cailloux." }] },
      { kind: "line", variant: "fr", runs: [{ text: "Nommez ces objets." }] },
      { kind: "line", variant: "wo", runs: [{ text: "Tudd-leen yëf yii." }] },
    ],
  };

  const WITH_WOLOF = {
    ...RENDER_BAG,
    language: { strategy: "per-file", variants: [
      { id: "commun", lang: "fr", colour: "000000", inAllFiles: true },
      { id: "fr", lang: "fr", colour: "C0504D", prefix: "[FR]", fileSuffix: "-FR" },
      { id: "wo", lang: "wo", colour: "0070C0", prefix: "[WO]", fileSuffix: "-WO" },
    ] },
  };

  it("writes two documents from one call, named by the formatter", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      return renderDocument({ nodeId: sectionId, document: BILINGUAL, relPath: "lecon-1.docx" });
    });
    const files = out.files as Array<Record<string, unknown>>;
    expect(files.map((f) => f.variant)).toEqual(["fr", "wo"]);
    expect(files.map((f) => f.lang)).toEqual(["fr", "wo"]);
    expect(uploads.map((u) => u.key)).toEqual([
      expect.stringContaining("lecon-1-FR.docx"),
      expect.stringContaining("lecon-1-WO.docx"),
    ]);
  });

  it("puts each language only in its own file, and the shared lines in both", async () => {
    await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      await renderDocument({ nodeId: sectionId, document: BILINGUAL, relPath: "lecon-1.docx" });
    });
    const [fr, wo] = uploads.map((u) => unzip(u.body).get("word/document.xml")!.toString("utf8"));

    expect(fr).toContain("Nommez ces objets.");
    expect(fr).not.toContain("Tudd-leen");
    expect(wo).toContain("Tudd-leen yëf yii.");
    expect(wo).not.toContain("Nommez ces objets.");

    // The black line and the banner are in both — the second is structure, and
    // a file that lost it would be missing its scaffolding, not a translation.
    for (const doc of [fr, wo]) {
      expect(doc).toContain("E. pose des cailloux.");
      expect(doc).toContain("Séance 1");
      expect(doc).toContain('w:fill="09A9E1"');
    }
  });

  it("stays one file when the formatter declares one language", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);   // fr + a shared variant, no Wolof
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    expect((out.files as unknown[]).length).toBe(1);
    // The single-file shape survives, so a monolingual caller need not index.
    expect(out.downloadUrl).toBeDefined();
  });

  it("refuses to translate into a language the formatter never declared", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE, translateInto: "en" });
    });
    expect(out.error).toContain("no variant 'en'");
    expect(uploads).toHaveLength(0);
  });

  it("does not translate a tree that already carries the language", async () => {
    // Deriving over the top would double every line, and re-translating what an
    // author wrote by hand is the one thing this must never do. No Gemini key
    // is configured here, so reaching the translator at all would error.
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      return renderDocument({ nodeId: sectionId, document: BILINGUAL, translateInto: "wo" });
    });
    expect((out.files as unknown[]).length).toBe(2);
    expect(out.translatedInto).toBe("wo");
  });
});

describe("deriving Wolof from the French the tree carries", () => {
  const WITH_WOLOF = {
    ...RENDER_BAG,
    language: { strategy: "per-file", variants: [
      { id: "commun", lang: "fr", colour: "000000", inAllFiles: true },
      { id: "fr", lang: "fr", colour: "C0504D", prefix: "[FR]", fileSuffix: "-FR" },
      { id: "wo", lang: "wo", colour: "0070C0", prefix: "[WO]", fileSuffix: "-WO" },
    ] },
  };

  const FRENCH_ONLY = {
    blocks: [
      { kind: "table", rows: [[{ style: "sessionBanner", blocks: [
        { kind: "line", runs: [{ text: "Séance 1" }] },
      ] }]] },
      { kind: "line", variant: "commun", runs: [{ text: "E. pose des cailloux." }] },
      { kind: "line", variant: "fr", runs: [{ text: "Nommez ces objets." }] },
    ],
  };

  beforeEach(() => { translated.length = 0; batches = 0; failLinesMatching = null; CONFIG.gemini.apiKey = "test-key"; });
  afterAll(() => { CONFIG.gemini.apiKey = ""; });

  it("produces the Wolof file from a tree that had no Wolof in it", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      return renderDocument({ nodeId: sectionId, document: FRENCH_ONLY, relPath: "lecon-1.docx", translateInto: "wo" });
    });

    expect(out.translatedInto).toBe("wo");
    expect((out.files as unknown[]).length).toBe(2);

    const [fr, wo] = uploads.map((u) => unzip(u.body).get("word/document.xml")!.toString("utf8"));
    expect(fr).toContain("Nommez ces objets.");
    expect(fr).not.toContain("wo:");
    expect(wo).toContain("wo:Nommez ces objets.");
    expect(wo).not.toContain("&gt;Nommez ces objets.&lt;");
  });

  it("translates the spoken lines and nothing else", async () => {
    // The banner is structure and the black line prints in both files as it is.
    // Sending either through a translator would spend budget to produce a
    // second copy of a line that was already correct.
    await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      await renderDocument({ nodeId: sectionId, document: FRENCH_ONLY, translateInto: "wo" });
    });
    expect(translated.map((t) => t.text)).toEqual(["Nommez ces objets."]);
    expect(translated[0].direction).toBe("fr>wo");
  });

  it("sends the page's lines to the translator in ONE batch", async () => {
    const twoLines = { blocks: [
      ...FRENCH_ONLY.blocks,
      { kind: "line", variant: "fr", runs: [{ text: "Comptez-les." }] },
    ] };
    await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      await renderDocument({ nodeId: sectionId, document: twoLines, translateInto: "wo" });
    });
    expect(translated.map((t) => t.text)).toEqual(["Nommez ces objets.", "Comptez-les."]);
    expect(batches).toBe(1);
  });

  it("renders NOTHING when a line could not be translated, and names it", async () => {
    // A Wolof file with one French line left in it reads as finished.
    failLinesMatching = /Nommez/;
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      return renderDocument({ nodeId: sectionId, document: FRENCH_ONLY, translateInto: "wo" });
    });
    expect(out.error).toContain("could not be translated");
    expect(out.error).toContain("Nommez ces objets.");
    expect(uploads).toHaveLength(0);
  });

  it("colours the derived lines as the formatter says, in their own file", async () => {
    await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      await renderDocument({ nodeId: sectionId, document: FRENCH_ONLY, translateInto: "wo" });
    });
    const [fr, wo] = uploads.map((u) => unzip(u.body).get("word/document.xml")!.toString("utf8"));
    expect(fr).toContain('<w:color w:val="C0504D"/>');    // French red
    expect(fr).not.toContain('<w:color w:val="0070C0"/>');
    expect(wo).toContain('<w:color w:val="0070C0"/>');    // Wolof blue
    expect(wo).not.toContain('<w:color w:val="C0504D"/>');
  });

  it("says so plainly when the server has no translation key", async () => {
    CONFIG.gemini.apiKey = "";
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(WITH_WOLOF);
      return renderDocument({ nodeId: sectionId, document: FRENCH_ONLY, translateInto: "wo" });
    });
    expect(out.error).toContain("GEMINI_API_KEY");
    expect(uploads).toHaveLength(0);
  });
});

// Whether this machine can lay a document out. CI cannot, and that is the case
// worth pinning: the tool must report that it could not measure rather than
// fill the gap in. A developer's laptop with LibreOffice installed measures for
// real, so the no-engine tests step aside there rather than fail.
const hasLayoutEngine = (() => {
  try { execFileSync("which", ["soffice"]); return true; } catch { return false; }
})();

describe("a tree kept between calls", () => {
  it("hands back a treeRef, and renders the same page again from it with a patch", async () => {
    const first = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    expect(String(first.treeRef)).toMatch(/^tree_/);
    expect(first.treeRefExpiresAt).toBeDefined();

    // The second render names the ref and corrects one line; nothing retyped.
    const second = await withCtx(CURATOR, () => renderDocument({
      nodeId: sectionId, treeRef: first.treeRef as string,
      patch: [{ op: "replace", path: "blocks[1]", block: { kind: "line", style: "bullet", variant: "fr", runs: [{ text: "Écoutez bien." }] } }],
    }));
    expect(second.error).toBeUndefined();
    const xml = unzip(uploads.at(-1)!.body).get("word/document.xml")!.toString("utf8");
    expect(xml).toContain("Écoutez bien.");
    expect(xml).not.toContain("Regardez bien.");
    // And the patched tree has a ref of its own, distinct from the first.
    expect(second.treeRef).not.toBe(first.treeRef);
  });

  it("refuses a ref it does not hold, naming it, and renders nothing", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, treeRef: "tree_ffffffffffffffffffffffff" });
    });
    expect(out.error).toContain("tree_ffffffffffffffffffffffff");
    expect(uploads).toHaveLength(0);
  });

  it("refuses a patch that breaks the page, before rendering", async () => {
    const first = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    const out = await withCtx(CURATOR, () => renderDocument({
      nodeId: sectionId, treeRef: first.treeRef as string,
      patch: [{ op: "replace", path: "blocks[7]", block: { kind: "clear" } }],
    }));
    expect(out.error).toMatch(/patch could not be applied.*past the end/);
    expect(uploads).toHaveLength(1);
  });
});

describe("the fixed numbers of a page, before rendering", () => {
  // Andika 12 on a 14 pt exact leading, the teacher sheet's setting: 0.49 cm a
  // line. A 4.6:1 band under a 1.63 cm ceiling is 7.5 cm wide — every one of
  // these was found by rendering three times a sheet.
  const FICHE_BAG = {
    ...RENDER_BAG,
    page: { size: "A4", marginsCm: { top: 1.5, right: 1.5, bottom: 1.5, left: 1.5 } },
    type: { family: "Andika", sizePt: 12, leadingPt: 14, leadingRule: "exact" },
    budget: { maxPages: 2, reserveBottomCm: 2.5 },
    images: { maxHeightCm: { band: 1.63, scene: 4 }, inlineHeightCm: { picto: 0.49 }, placement: "float-right", fullWidthAboveAspectRatio: 7 },
  };

  it("reports the page, the line pitch and the lines per page from the merged stack", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(FICHE_BAG);
      return pageGeometry({ nodeId: sectionId });
    });
    expect(out.resolvedFrom).toBe("draft");
    expect(out.page).toMatchObject({ size: "A4", usableWidthCm: 18, usableHeightCm: 26.7 });
    expect(out.type).toMatchObject({ leadingPt: 14, linePitchCm: 0.49, linesPerPage: 54 });
    expect(out.budget).toEqual({ maxPages: 2, reserveBottomCm: 2.5 });
    expect(Object.keys(out.styles as object)).toContain("bullet");
  });

  it("sizes the pictures the caller means to place, and says how many lines each floats beside", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(FICHE_BAG);
      return pageGeometry({ nodeId: sectionId, pictures: [
        { role: "band", aspectRatio: 4.6, float: true },
        { role: "band", aspectRatio: 8, float: true },
        { role: "picto", aspectRatio: 1 },
      ] });
    });
    const [band, wide, picto] = out.pictures as Array<Record<string, unknown>>;
    // 1.63 cm tall, 7.5 cm wide, 10.35 cm left for text beside it, and it
    // stands beside four body lines — so its anchor block runs four lines or
    // the next band draws over it.
    expect(band).toMatchObject({ widthCm: 7.5, heightCm: 1.63, wrapWidthCm: 10.35, linesBeside: 4 });
    // Wider than the ratio the formatter floats up to: full width, no wrap.
    expect(wide).toMatchObject({ fullWidth: true });
    expect(wide).not.toHaveProperty("wrapWidthCm");
    // Inline: line-sized from its own table, nothing to wrap beside.
    expect(picto).toMatchObject({ widthCm: 0.49, heightCm: 0.49 });
    expect(picto).not.toHaveProperty("linesBeside");
  });

  it("gives no line pitch under a leading that grows with its content", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag({ ...FICHE_BAG, type: { ...FICHE_BAG.type, leadingRule: "atLeast" } });
      return pageGeometry({ nodeId: sectionId });
    });
    expect((out.type as Record<string, unknown>).linePitchCm).toBeNull();
    expect((out.type as Record<string, unknown>).linesPerPage).toBeNull();
  });

  it("refuses like render_document when no formatter carries geometry", async () => {
    const out = await withCtx(CURATOR, () => pageGeometry({ nodeId: sectionId }));
    expect(out.error).toContain("NONE declares a `render` bag");
  });

  it("is closed to a signed-in caller with no role, like the draft it may read", async () => {
    const out = await withCtx(SIGNED_IN_NO_ROLE, () => pageGeometry({ nodeId: sectionId }));
    expect(out.error ?? out.phase).toBeDefined();
    expect(out.page).toBeUndefined();
  });
});

describe("counting the pages", () => {
  it.skipIf(hasLayoutEngine)("reports that it could not measure, and never invents a count", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE, measure: true });
    });
    const file = (out.files as Array<Record<string, unknown>>)[0];
    const measurement = file.measurement as { available: boolean; reason?: string };
    expect(measurement).toBeDefined();
    expect(measurement.available).toBe(false);
    expect(measurement.reason).toMatch(/LibreOffice|pdfinfo/);
    expect(file.pages).toBeUndefined();
    expect(file.fits).toBeUndefined();
  });

  it("does not measure unless asked — laying a file out is not free", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    expect((out.files as Array<Record<string, unknown>>)[0].measurement).toBeUndefined();
  });

  it.skipIf(hasLayoutEngine)("still produces the document when it cannot be measured", async () => {
    // A missing page count is not a failed render. The file is the deliverable.
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE, measure: true });
    });
    expect(out.error).toBeUndefined();
    expect(uploads).toHaveLength(1);
    expect(uploads[0].body.length).toBeGreaterThan(500);
  });
});

describe("reading a corrected document back", () => {
  // The expert's half of the loop. A sheet goes out, comes back with a fixed
  // sentence, and the correction has to reach the graph — without any tool
  // silently rewriting curriculum from a Word file.
  let anchorId: string;
  let originalText: string;

  // Serve the "corrected" file back through the storage stub, so the tool
  // reads it exactly as it would read one an expert uploaded.
  let corrected: Buffer = Buffer.alloc(0);
  const readable: StorageAdapter = { ...storage, downloadDocx: async () => corrected };

  async function renderWithAnchor(text: string): Promise<Buffer> {
    const { renderDocx, resolveRenderSpec } = await import("../../render/index.js");
    const stack = [{ id: "f", properties: { raw: { render: RENDER_BAG } } }];
    const spec = resolveRenderSpec(stack);
    if (!spec.ok) throw new Error(spec.errors.join("; "));
    const tree = documentSchema.parse({
      blocks: [{ kind: "line", anchor: anchorId, style: "bullet", runs: [{ text }] }],
    });
    return renderDocx({ blocks: tree.blocks, media: [] }, spec.spec);
  }

  beforeEach(async () => {
    __setStorageForTest(readable);
    await withCtx(CURATOR, async () => {
      const { getActiveAdapter } = await import("../../adapters/index.js");
      const raw = getActiveAdapter().model().rawGraph!;
      const withContent = raw.nodes.find(
        (n) => typeof (n.properties as Record<string, unknown>)?.content === "string"
          && ((n.properties as Record<string, unknown>).content as string).length > 20,
      )!;
      anchorId = withContent.id;
      originalText = (withContent.properties as Record<string, unknown>).content as string;
    });
  });

  it("proposes the edit an expert actually made", async () => {
    corrected = await renderWithAnchor(originalText + " ET UNE PHRASE AJOUTÉE.");
    const out = await withCtx(CURATOR, async () => proposeFromDocument({ relPath: "corrigé.docx" }));

    expect(out.anchored).toBe(true);
    const proposals = out.proposals as Array<Record<string, unknown>>;
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ kind: "edit", nodeId: anchorId });
    expect(String(proposals[0].after)).toContain("ET UNE PHRASE AJOUTÉE.");
  });

  it("hands back edits in the exact shape edit_nodes takes", async () => {
    corrected = await renderWithAnchor(originalText + " ET UNE PHRASE AJOUTÉE.");
    const out = await withCtx(CURATOR, async () => proposeFromDocument({ relPath: "corrigé.docx" }));
    const items = out.editItems as Array<Record<string, unknown>>;
    expect(items).toHaveLength(1);
    expect(Object.keys(items[0]).sort()).toEqual(["content", "nodeId"]);
  });

  it("proposes NOTHING when the expert changed nothing", async () => {
    // Including the bullet the formatter added, which the graph never held.
    corrected = await renderWithAnchor(originalText);
    const out = await withCtx(CURATOR, async () => proposeFromDocument({ relPath: "corrigé.docx" }));
    expect(out.proposals).toEqual([]);
    expect((out.counts as Record<string, number>).edits).toBe(0);
  });

  it("matches a node whose text is its DESCRIPTION, not its content", async () => {
    /*
     * The live-majority case, and the one that used to fall through: on the
     * real ci-maths graph 21 nodes of 2019 keep their text in `content`, and
     * every DocumentSection, Lesson and Activity keeps it in `description`.
     * Reading only `content` left those unmatched — reported as nothing at
     * all, so a correction to a lesson banner simply disappeared.
     */
    const described = await withCtx(CURATOR, async () => {
      const { getActiveAdapter } = await import("../../adapters/index.js");
      const raw = getActiveAdapter().model().rawGraph!;
      return raw.nodes.find((n) => {
        const props = n.properties as Record<string, unknown> | undefined;
        return typeof props?.description === "string" && props.description.length > 10
          && typeof props?.content !== "string";
      })!;
    });
    const description = (described.properties as Record<string, unknown>).description as string;
    const nameLine = description.split("\n")[0];

    anchorId = described.id;
    corrected = await renderWithAnchor(`${nameLine} — CORRIGÉ`);
    const out = await withCtx(CURATOR, async () => proposeFromDocument({ relPath: "corrigé.docx" }));

    expect(out.matched).toBe(1);
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals).toMatchObject([{ kind: "edit", nodeId: described.id }]);

    // And it writes back through `title`, the argument that reaches a
    // description — a `content` edit would add a second copy beside it.
    const items = out.editItems as Array<Record<string, unknown>>;
    expect(Object.keys(items[0]).sort()).toEqual(["nodeId", "title"]);
    expect(String(items[0].title)).toContain("— CORRIGÉ");
  });

  it("says so plainly when a document carries no node ids", async () => {
    // An old sheet, or one rebuilt by hand. Its text reads; what cannot be said
    // is where any of it belongs, and saying that beats a confident guess.
    const { renderDocx, resolveRenderSpec } = await import("../../render/index.js");
    const spec = resolveRenderSpec([{ id: "f", properties: { raw: { render: RENDER_BAG } } }]);
    if (!spec.ok) throw new Error("spec");
    corrected = renderDocx(
      { blocks: documentSchema.parse({ blocks: [{ kind: "line", runs: [{ text: "Sans ancre." }] }] }).blocks, media: [] },
      spec.spec,
    );
    const out = await withCtx(CURATOR, async () => proposeFromDocument({ relPath: "vieux.docx" }));
    expect(out.anchored).toBe(false);
    expect(out.proposals).toBeUndefined();
    expect(String(out.message)).toContain("no node ids");
  });

  it("never writes to the graph", async () => {
    // The whole safety property: a Word file cannot change the curriculum on
    // its own. Reading one leaves no draft behind.
    corrected = await renderWithAnchor(originalText + " CHANGÉ.");
    const draftAfter = await withCtx(CURATOR, async () => {
      await proposeFromDocument({ relPath: "corrigé.docx" });
      const { resolveDraftModel } = await import("../preview.js");
      const { kgNamespace } = await import("../../kg-store/index.js");
      return resolveDraftModel(kgNamespace(ctx.workspace, ctx.grade, ctx.subject));
    });
    expect(draftAfter).toBeNull();
  });

  it("blocks a signed-in caller with no role", async () => {
    corrected = await renderWithAnchor(originalText);
    const out = await withCtx(SIGNED_IN_NO_ROLE, async () => proposeFromDocument({ relPath: "corrigé.docx" }));
    expect(out.proposals).toBeUndefined();
  });
});

describe("knowing which produced documents have gone out of date", () => {
  // The gap: the bucket holds sheets quoting wording the graph has since moved
  // past, and nothing tells them apart from the current ones.
  let anchorId: string;
  let originalText: string;
  let stored: Buffer = Buffer.alloc(0);

  // Behaves like the real bucket for one file: downloadable back, and it
  // reports an md5, so recordContent will accept it.
  const bucket: StorageAdapter = {
    ...storage,
    downloadDocx: async () => stored,
    getObjectMd5: async () => "md5-of-the-stored-file",
  };

  async function renderAnchored(text: string): Promise<Buffer> {
    const { renderDocx, resolveRenderSpec } = await import("../../render/index.js");
    const spec = resolveRenderSpec([{ id: "f", properties: { raw: { render: RENDER_BAG } } }]);
    if (!spec.ok) throw new Error(spec.errors.join("; "));
    const tree = documentSchema.parse({
      blocks: [{ kind: "line", anchor: anchorId, style: "bullet", runs: [{ text }] }],
    });
    return renderDocx({ blocks: tree.blocks, media: [] }, spec.spec);
  }

  /** Record the stored file the way a real generation would. */
  async function logIt(relPath: string): Promise<void> {
    const { recordContent } = await import("../../storage/index.js");
    const { readDocx, sourcesFrom } = await import("../../render/index.js");
    const { getActiveAdapter } = await import("../../adapters/index.js");
    const raw = getActiveAdapter().model().rawGraph!;
    const anchors = readDocx(stored).anchors;
    const current = new Map<string, string>();
    for (const id of anchors) {
      const node = raw.nodes.find((n) => n.id === id);
      const content = (node?.properties as Record<string, unknown>)?.content;
      if (typeof content === "string") current.set(id, content);
    }
    await recordContent("pipeline", {
      nodeId: anchorId, relPath, content: { summary: "test" },
      sources: sourcesFrom(anchors, current),
    });
  }

  /** Rewrite one node's content and publish it. Run as an APPROVER: a curator
   *  may stage and discard a draft, but publishing is the approver's move. */
  async function rewrite(nodeId: string, content: string): Promise<void> {
    const items = [{ nodeId, content }];
    const dry = await runEditNodes({ items });
    await runEditNodes({ items, confirm: true, confirmationToken: dry.confirmationToken as string });
    const { publishDraft, kgNamespace } = await import("../../kg-store/index.js");
    await publishDraft(kgNamespace(ctx.workspace, ctx.grade, ctx.subject));
  }

  beforeEach(async () => {
    __setStorageForTest(bucket);
    await withCtx(CURATOR, async () => {
      const { getActiveAdapter } = await import("../../adapters/index.js");
      const raw = getActiveAdapter().model().rawGraph!;
      const node = raw.nodes.find(
        (n) => typeof (n.properties as Record<string, unknown>)?.content === "string"
          && ((n.properties as Record<string, unknown>).content as string).length > 20,
      )!;
      anchorId = node.id;
      originalText = (node.properties as Record<string, unknown>).content as string;
      stored = await renderAnchored(originalText);
      await logIt("lecon_01/fiche.docx");
    });
  });

  it("reports a freshly produced document as current", async () => {
    const out = await withCtx(CURATOR, async () => checkStale());
    expect((out.counts as Record<string, number>).current).toBeGreaterThanOrEqual(1);
    expect(out.stale).toEqual([]);
  });

  it("flags it once the curriculum it quotes has moved, and names the node", async () => {
    await withCtx(APPROVER, async () => rewrite(anchorId, originalText + " UNE PHRASE DE PLUS."));
    // A separate session, so the graph is re-read — which is also how this
    // would actually happen: one person edits, another asks what is stale.
    const out = await withCtx(CURATOR, async () => checkStale());

    const stale = (out.stale as Array<Record<string, unknown>>)
      .find((d) => d.relPath === "lecon_01/fiche.docx");
    expect(stale).toBeDefined();
    expect(stale!.changed).toEqual([anchorId]);
    expect(stale!.removed).toEqual([]);
  });

  it("does NOT flag it when a lesson it never quoted changes", async () => {
    // The reason staleness is per document. A graph-wide version would mark all
    // eighty files on any edit, and a flag that is always on gets ignored.
    const other = await withCtx(APPROVER, async () => {
      const { getActiveAdapter } = await import("../../adapters/index.js");
      const raw = getActiveAdapter().model().rawGraph!;
      const node = raw.nodes.find(
        (n) => n.id !== anchorId && typeof (n.properties as Record<string, unknown>)?.content === "string",
      )!;
      await rewrite(node.id, "Tout autre chose.");
      return node.id;
    });
    expect(other).not.toBe(anchorId);

    const out = await withCtx(CURATOR, async () => checkStale());
    expect((out.stale as Array<Record<string, unknown>>)
      .some((d) => d.relPath === "lecon_01/fiche.docx")).toBe(false);
  });

  it("calls a document with no recorded sources UNKNOWN, never current", async () => {
    // Everything produced before this existed is in that state, and reporting
    // it as up to date would be the most misleading thing here.
    const out = await withCtx(CURATOR, async () => {
      const { recordContent } = await import("../../storage/index.js");
      await recordContent("pipeline", {
        nodeId: anchorId, relPath: "lecon_01/ancienne.docx", content: { summary: "no sources" },
      });
      return checkStale();
    });
    expect(out.unknown).toContain("lecon_01/ancienne.docx");
    expect((out.stale as Array<Record<string, unknown>>)
      .some((d) => d.relPath === "lecon_01/ancienne.docx")).toBe(false);
    expect((out.nextSteps as string[]).join(" ")).toContain("NOT the same as being current");
  });
});

describe("render_document refuses rather than guesses", () => {
  it("refuses a tree carrying geometry — that is the formatter's half", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({
        nodeId: sectionId,
        document: { blocks: [{ kind: "line", runs: [{ text: "x" }], colour: "FF0000" }] },
      });
    });
    expect(out.error).toContain("not valid");
    expect((out.problems as string[]).join(" ")).toContain("colour");
    expect(uploaded).toBeNull();
  });

  it("refuses a picture the tree does not carry, rather than embedding a different one", async () => {
    /*
     * The layout resolves an unknown media name with `?? "rId1"` — it embeds the
     * document's FIRST picture. So this has to be refused BEFORE the render, not
     * reported after: what it produced was a plausible-looking file with the
     * wrong image in one slot, which is exactly the kind of wrong that never
     * gets re-examined.
     */
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({
        nodeId: sectionId,
        document: {
          blocks: [{ kind: "line", runs: [{ image: { media: "absent.png", role: "band", aspectRatio: 1 } }] }],
          media: [{ name: "present.png", data: "AAAA" }],
        },
      });
    });

    expect(String(out.error)).toContain("'absent.png'");
    expect(String(out.error)).toMatch(/FIRST picture/);
    // What IS carried, so the caller can see the name they meant.
    expect(out.media).toEqual(["present.png"]);
    // And nothing was produced: a refusal, not a partial render.
    expect(uploaded).toBeNull();
  });

  it("names the path, so a caller knows which block it got wrong", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({
        nodeId: sectionId,
        document: { blocks: [{ kind: "line", runs: [{ text: "ok" }] }, { kind: "line", runs: [{ text: 7 }] }] },
      });
    });
    expect((out.problems as string[])[0]).toContain("blocks.1.runs.0");
  });

  it("cannot even be given an unresolvable stack — authoring refuses it first", () => {
    // The stack-resolution guard in render_document is a second line, not the
    // first: `edit_nodes` validates a `render` bag when it is WRITTEN, so an
    // invalid one never reaches the graph. Asserting that here keeps the two
    // halves honest — if authoring ever stopped validating, this fails rather
    // than the failure surfacing as an unexplainable document.
    return withCtx(CURATOR, async () => {
      await expect(stageRenderBag({ type: { leadingRule: "tight" } }))
        .rejects.toThrow(/render\.type\.leadingRule/);
    });
  });

  it("refuses a node that has no formatter stack at all", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: "not-a-node", document: TREE });
    });
    expect(out.error).toContain("neither a DocumentSection nor a TeachingLearningMaterial");
    expect(uploaded).toBeNull();
  });

  it("REFUSES when formatters apply but none declares geometry, naming them", async () => {
    /*
     * The worst failure this tool had, from a real session: it returned a
     * plausible unstyled .docx and `formatters: []`, which reads as success and
     * as "no formatters found". Both were wrong — 18 formatters applied, and not
     * one carried a `render` bag. (Live, ZERO of the 46 formatter nodes across
     * both subjects carry one: the prose half is authored, the geometry half is
     * not.) An empty render spec parses as valid because every field is
     * optional, which is how the silence got through.
     */
    const out = await withCtx(APPROVER, async () =>
      renderDocument({ nodeId: sectionId, document: TREE }),
    );

    expect(out.error).toMatch(/NONE declares a `render` bag/);
    // It must name the formatters that would have had to carry the geometry —
    // "no geometry" is only actionable if you know where it was meant to live.
    expect((out.formatters as string[]).length).toBeGreaterThan(1);
    expect(out.formatters as string[]).toContain(specId);
    // And it must not have written a file.
    expect(uploaded).toBeNull();
  });

  it("renders from PUBLISHED when no draft is open", async () => {
    /*
     * It used to refuse here, and that was the bug: a person who wants a sheet
     * is not normally mid-edit, so refusing meant the tool produced nothing at
     * all most of the time. Found by calling it against the live server — every
     * other test in this file stages a draft first, which is exactly why none
     * of them caught it.
     *
     * The render bag has to be published for this: with no draft, published is
     * what gets read.
     */
    await withCtx(APPROVER, async () => {
      await stageRenderBag(RENDER_BAG);
      const { publishDraft, kgNamespace } = await import("../../kg-store/index.js");
      await publishDraft(kgNamespace(ctx.workspace, ctx.grade, ctx.subject));
    });

    /*
     * A SECOND session to render in, deliberately. `activateContext` pins the
     * published model in the session bag, so the session that did the publishing
     * still holds the model it hydrated BEFORE it — and rendering there reads a
     * graph without the bag it just published. In production each call opens a
     * fresh MCP session, so this is the realistic shape; here it has to be
     * spelled out.
     *
     * This assertion used to pass from the same session, which was VACUOUS: the
     * stale model carried no `render` bag, resolveRenderSpec merged nothing into
     * a valid-because-all-optional empty spec, and an unstyled file counted as a
     * pass. render_document now refuses when no formatter declares geometry,
     * which is what turned this test honest.
     */
    const out = await withCtx(APPROVER, async () =>
      renderDocument({ nodeId: sectionId, document: TREE }),
    );
    expect(out.error).toBeUndefined();
    expect(out.renderedFrom).toBe("published");
    // The label agrees with renderedFrom — it used to say "unpublished draft" here too.
    expect(out.label).toBe(PUBLISHED_PREVIEW_LABEL);
    expect(out.blocks).toBe(3);
    expect(uploaded!.length).toBeGreaterThan(500);
    // The bag really arrived this time — an empty spec cannot produce these.
    expect(out.formatters).toContain(specId);
  });

  it("says which graph it rendered from, so a sheet is not mistaken for a draft", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);   // leaves a draft open
      return renderDocument({ nodeId: sectionId, document: TREE });
    });
    expect(out.renderedFrom).toBe("draft");
    expect(out.label).toBe(PREVIEW_LABEL);
  });

  it("blocks a signed-in caller with no role, like every other draft read", async () => {
    const out = await withCtx(SIGNED_IN_NO_ROLE, async () => renderDocument({ nodeId: sectionId, document: TREE }));
    expect(out.downloadUrl).toBeUndefined();
    expect(uploaded).toBeNull();
  });
});

describe("resolving a picture from the bucket by relPath", () => {
  // A tree that PLACES one picture and carries it by a bucket path, not base64.
  const PICTURE = Buffer.from("\x89PNG-fake-bytes-for-lecon-22");
  const REL = "media/lecon-22/photo.png";
  const treeWith = (media: unknown) => ({
    blocks: [{ kind: "line", runs: [{ image: { media: "photo.png", role: "band", aspectRatio: 6 } }] }],
    media,
  });

  it("reads the object and embeds it, so the caller never inlines the bytes", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      // The bucket has the object at REL; downloadObject hands back its bytes.
      __setStorageForTest({ ...storage, downloadObject: async (rp) => (rp === REL ? PICTURE : null) });
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "photo.png", relPath: REL }]) });
    });

    expect(out.error).toBeUndefined();
    expect(out.images).toBe(1);
    // The rendered .docx carries the resolved bytes verbatim under word/media/.
    const embedded = unzip(uploaded!).get("word/media/photo.png");
    expect(embedded).not.toBeUndefined();
    expect(Buffer.compare(embedded!, PICTURE)).toBe(0);
  });

  it("refuses, naming the path, when the object is not in the bucket", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      __setStorageForTest({ ...storage, downloadObject: async () => null });   // nothing there
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "photo.png", relPath: REL }]) });
    });

    expect(String(out.error)).toContain(REL);
    expect(String(out.error)).toMatch(/no object there/);
    expect(out.namespace).toBeTruthy();      // relPath is namespace-relative — say which one
    expect(uploaded).toBeNull();             // a refusal, not a partial render
  });

  it("still renders a base64 picture — relPath is an alternative, not a replacement", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "photo.png", data: "AAAA" }]) });
    });
    expect(out.error).toBeUndefined();
    expect(out.images).toBe(1);
  });
});

describe("resolving an ATTACHED picture by its node id", () => {
  // The picture's identifier is a gs:// URI naming the bucket, so one is configured.
  beforeAll(async () => { (await import("../../config.js")).CONFIG.firebaseBucket = "tlm-test-bucket"; });

  // A picture attached with attach_image: the page names the node, and the
  // server reads the path off the node's own sidecar — from the same graph the
  // render resolves from, so a draft-attached picture renders in a draft render.
  const PICTURE = Buffer.from("\x89PNG-fake-bytes-for-an-attached-band");
  const REL = "media/semaine-01/bande-1.png";
  const treeWith = (media: unknown) => ({
    blocks: [{ kind: "line", runs: [{ image: { media: "bande-1", role: "band", aspectRatio: 6 } }] }],
    media,
  });

  // Attach the picture to a lesson the rendered section covers (its week holds
  // days, which hold lessons), so the section's own read would list it.
  async function attachBand(): Promise<string> {
    const { runAttachImage } = await import("../document-authoring.js");
    const { getActiveAdapter } = await import("../../adapters/index.js");
    const raw = getActiveAdapter().model().rawGraph!;
    const lesson = raw.nodes.find((n) => (n.labels ?? []).includes("Lesson"))!;
    const dry = await runAttachImage({ to: lesson.id, name: "bande-1", description: "Une bande.", relPath: REL });
    if (!dry.confirmationToken) throw new Error(`attach refused: ${JSON.stringify(dry)}`);
    const done = await runAttachImage({ to: lesson.id, name: "bande-1", description: "Une bande.", relPath: REL, confirm: true, confirmationToken: dry.confirmationToken as string, mintedNodeId: (dry.mintedNodeIds as string[])[0] });
    if (!done.ok) throw new Error(`attach confirm failed: ${JSON.stringify(done)}`);
    return (done.mintedNodeIds as string[])[0];
  }

  it("reads the path off the node and embeds the file, so the caller copies an id, never a path", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      __setStorageForTest({
        ...storage,
        getObjectMd5: async (rp) => (rp === REL ? "md5" : null),
        downloadObject: async (rp) => (rp === REL ? PICTURE : null),
      });
      const pictureId = await attachBand();
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "bande-1", nodeId: pictureId }]) });
    });

    expect(out.error, JSON.stringify(out)).toBeUndefined();
    expect(out.images).toBe(1);
    const embedded = unzip(uploaded!).get("word/media/bande-1");
    expect(embedded).not.toBeUndefined();
    expect(Buffer.compare(embedded!, PICTURE)).toBe(0);
  });

  it("refuses, naming the entry, when the node is not an attached picture", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      __setStorageForTest({ ...storage, downloadObject: async () => PICTURE });
      // The section itself is a node — and not a picture.
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "bande-1", nodeId: sectionId }]) });
    });
    expect(String(out.error)).toContain("'bande-1'");
    expect(String(out.error)).toMatch(/not a Material/);
    expect(uploaded).toBeNull();
  });

  it("refuses an entry that gives both a node and a path — the tree must say which", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "bande-1", nodeId: "x", relPath: REL }]) });
    });
    expect(String(out.error)).toMatch(/not valid/);
    expect(JSON.stringify(out.problems)).toMatch(/exactly one of `data`.*`relPath`.*`nodeId`/);
  });
});

describe("a vector picture is rasterized at layout, or the render refuses", () => {
  // The pupil book's pictograms are SVG masters. Word embeds raster only, so
  // the server converts them once the bytes are in hand — from base64 or from
  // the bucket alike — and the page keeps naming them by their .svg name.
  const PICTO_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">` +
    `<rect x="0" y="0" width="100" height="100" rx="18" fill="#F6872C"/></svg>`;
  const TEXT_SVG =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<text x="50" y="52" font-family="Arial" font-size="60">X</text></svg>`;
  const REL = "assets/picto-je-fais.svg";
  const treeWith = (media: unknown) => ({
    blocks: [{ kind: "line", runs: [{ image: { media: "picto.svg", role: "sign", aspectRatio: 1 } }, { text: "Le repère." }] }],
    media,
  });
  const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

  it("converts an SVG given inline to a print-size PNG part, and says it did", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "picto.svg", data: Buffer.from(PICTO_SVG).toString("base64") }]) });
    });
    expect(out.error).toBeUndefined();
    expect(out.images).toBe(1);
    expect(out.rasterizedSvg).toEqual(["picto.svg"]);
    const zipped = unzip(uploaded!);
    expect(zipped.get("word/media/picto.svg")).toBeUndefined();
    const part = zipped.get("word/media/picto.png");
    expect(part).not.toBeUndefined();
    expect(part!.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(pngSize(part!)).toEqual({ width: 1024, height: 1024 });
    expect(zipped.get("word/_rels/document.xml.rels")!.toString("utf8")).toContain('Target="media/picto.png"');
  });

  it("converts an SVG read from the bucket by relPath the same way", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      __setStorageForTest({ ...storage, downloadObject: async (rp) => (rp === REL ? Buffer.from(PICTO_SVG) : null) });
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "picto.svg", relPath: REL }]) });
    });
    expect(out.error).toBeUndefined();
    expect(out.rasterizedSvg).toEqual(["picto.svg"]);
    expect(unzip(uploaded!).get("word/media/picto.png")).not.toBeUndefined();
  });

  it("refuses the whole render, naming the picture, when an SVG sets text the server cannot set", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "picto.svg", data: Buffer.from(TEXT_SVG).toString("base64") }]) });
    });
    expect(String(out.error)).toContain("'picto.svg'");
    expect(String(out.error)).toMatch(/no fonts/);
    expect(String(out.error)).toMatch(/outlines/);
    expect(uploaded).toBeNull();   // a refusal, never a page with a blank where the mark should be
  });

  it("leaves a raster picture exactly as it came", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: treeWith([{ name: "picto.svg", data: png.toString("base64") }]) });
    });
    expect(out.error).toBeUndefined();
    expect(out.rasterizedSvg).toBeUndefined();
    expect(Buffer.compare(unzip(uploaded!).get("word/media/picto.png")!, png)).toBe(0);
  });
});

describe("format: 'idml' — the page written into an InDesign template", () => {
  // The template and font live in the bucket, as a formatter names them; this storage holds them.
  const TEMPLATE_PATH = "assets/indesign/gabarit.idml";
  const FONT_PATH = "assets/indesign/Face.ttf";
  const NOT_A_FONT_PATH = "assets/indesign/notes.ttf";
  const OTHER_FONT_PATH = "assets/indesign/Mono.ttf";
  const INDESIGN_BAG = { indesign: { template: TEMPLATE_PATH, fonts: [FONT_PATH] } };
  const PAGE = {
    blocks: [
      { kind: "line", style: "label", runs: [{ text: "Unité 1" }] },
      { kind: "line", style: "body", runs: [{ text: "Regardez bien ce panier ?" }] },
    ],
  };

  beforeEach(() => {
    const objects = new Map<string, Buffer>([[TEMPLATE_PATH, inventedTemplate()], [FONT_PATH, fontFile("Sans", "Regular")], [OTHER_FONT_PATH, fontFile("Mono", "Regular")], [NOT_A_FONT_PATH, Buffer.from("font")]]);
    __setStorageForTest({ ...storage, downloadObject: async (relPath: string) => objects.get(relPath) ?? null });
  });

  it("uploads one package — the .idml, its fonts — to previews/, as a zip", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(INDESIGN_BAG);
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml" });
    });
    expect(out.error).toBeUndefined();
    expect(out.format).toBe("idml");
    expect(String(out.objectKey)).toMatch(/previews\/render-.*\.zip$/);
    const names = [...unzip(uploaded!).keys()];
    expect(names).toContain(`render-${sectionId}.idml`);
    expect(names).toContain("Document fonts/Face.ttf");
    const idml = unzip(unzip(uploaded!).get(`render-${sectionId}.idml`)!);
    expect(idml.get("Stories/Story_s-label.xml")!.toString("utf8")).toContain("Unité 1");
    expect(canonicalUploads).toBe(0);
    expect(await recordedFiles(renderNamespace())).toEqual([]);
  });

  it("refuses, uploading nothing, when the page names styles the template does not define", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(INDESIGN_BAG);
      return renderDocument({ nodeId: sectionId, document: TREE, format: "idml" });
    });
    expect(String(out.error)).toMatch(/« sessionBanner »/);
    expect(uploads).toHaveLength(0);
  });

  it("refuses, uploading nothing, a page printing in a face the formatter does not pack", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag({ indesign: { template: TEMPLATE_PATH, fonts: [OTHER_FONT_PATH] } });
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml" });
    });
    expect(String(out.error)).toMatch(/prints in « Sans Regular » \(style « body »\).*packs Mono Regular/);
    expect(uploads).toHaveLength(0);
  });

  it("refuses a font file whose faces cannot be read, since the page's faces are checked against them", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag({ indesign: { template: TEMPLATE_PATH, fonts: [NOT_A_FONT_PATH] } });
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml" });
    });
    expect(String(out.error)).toMatch(/'assets\/indesign\/notes\.ttf' .* is not a TrueType or OpenType font file/);
    expect(uploads).toHaveLength(0);
  });

  it("refuses when no formatter on the stack names a template", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(RENDER_BAG);
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml" });
    });
    expect(String(out.error)).toMatch(/render\.indesign\.template/);
    expect(uploads).toHaveLength(0);
  });

  it("refuses when the style group cannot be read off what the section covers", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag({ indesign: { template: TEMPLATE_PATH, styleGroup: { from: "metadata.noSuchField", map: { x: "G1" } } } });
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml" });
    });
    expect(String(out.error)).toMatch(/covers no curriculum node carrying 'metadata\.noSuchField'/);
  });

  it("says plainly that it cannot count an .idml's pages, rather than guessing", async () => {
    const out = await withCtx(CURATOR, async () => {
      await stageRenderBag(INDESIGN_BAG);
      return renderDocument({ nodeId: sectionId, document: PAGE, format: "idml", measure: true });
    });
    const [file] = out.files as Array<{ measurement: { available: boolean; reason: string } }>;
    expect(file.measurement.available).toBe(false);
    expect(file.measurement.reason).toMatch(/red \+/);
  });
});
