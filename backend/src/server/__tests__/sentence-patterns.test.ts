// ── sentence patterns, end to end ─────────────────────────────────────────────
// A pattern is stored as a lexicon entry of kind 'pattern', published like a
// term, matched against a line by its frame (not its words), handed to the
// translator beside the terms, and handed to whoever composes a document that
// prints Wolof — on the section read, with the formatters.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { seedStore, seededContexts, fakeStorage, CI_MATHS } from "../../__tests__/index.js";
import { newSessionState, runInSession } from "../../context/index.js";
import { __setKgStoreForTest, __resetMutationsForTest, __resetDraftTokensForTest } from "../../kg-store/index.js";
import { __setStorageForTest } from "../../storage/index.js";
import { __setActorForTest, type Actor } from "../../actor.js";
import { __setWorkspaceStoreForTest, createMemoryWorkspaceStore } from "../../workspaces/index.js";
import { activateContext } from "../../activate.js";
import { getActiveAdapter } from "../../adapters/index.js";
import { glossaryNamespace, readGlossaryEntries } from "../../glossary/index.js";
import { runAddTerms, runEditTerm } from "../glossary.js";
import { effectiveTerms, filterByText, groundingFor } from "../glossary-read.js";
import { patternsForComposing } from "../composer-patterns.js";
import { walkDocumentSection } from "../graph.js";

const APPROVER: Actor = { id: "appr-uid", email: "appr@test", role: "approver", unknown: false };
const SEED_CONTEXTS = [CI_MATHS];
const target = seededContexts(SEED_CONTEXTS).find((c) => c.grade === "ci" && c.subject === "maths-paeem")!;

const WRITE_THE_SIGN = {
  kind: "pattern" as const,
  renderings: {
    fr: "Écris le signe [de l'objet] qui [condition]. Réponse : le signe [X/O/–].",
    wo: "Bindal màndarga [këf ki] [condition]. Tontu li : màndarga [X/O/–].",
  },
  example: "Écris le signe du panier vide. Réponse : le signe O. → Bindal màndarga pañe bi amul dara. Tontu li : màndarga O.",
};

async function inMaths(fn: () => Promise<void>): Promise<void> {
  await runInSession(newSessionState(), async () => {
    __setActorForTest(APPROVER);
    const activated = await activateContext(target.workspace, target.grade, target.subject);
    if (!activated.ok) throw new Error(`activate: ${activated.error}`);
    await fn();
  });
}

// Dry-run then confirm; returns the dry-run (for refusals) or the minted id.
async function addEntry(entry: Record<string, unknown>): Promise<{ id?: string; preview: Record<string, unknown> }> {
  const preview = (await runAddTerms({ entries: [entry as never] })) as Record<string, unknown>;
  if (preview.phase !== "preview") return { preview };
  const ids = preview.mintedNodeIds as string[];
  const applied = (await runAddTerms({ entries: [entry as never], mintedNodeIds: ids, confirm: true, confirmationToken: preview.confirmationToken as string })) as { ok: boolean };
  expect(applied.ok).toBe(true);
  return { id: ids[0], preview };
}

// A DocumentSection of the fixture whose formatter stack prints Wolof.
async function aWolofSection(): Promise<string> {
  const model = getActiveAdapter().model();
  const sections = (model.rawGraph?.nodes ?? []).filter((node) => (node.labels ?? []).includes("DocumentSection"));
  for (const section of sections) {
    if (await patternsForComposing(model, section.id)) return section.id;
  }
  throw new Error("no DocumentSection in the ci/maths-paeem fixture prints Wolof");
}

beforeAll(() => { __setStorageForTest(fakeStorage); });
beforeEach(async () => {
  __setKgStoreForTest(await seedStore({ only: SEED_CONTEXTS }));
  __setWorkspaceStoreForTest(createMemoryWorkspaceStore({
    workspaces: [{ id: "senegal", displayName: "Senegal", createdBy: "seed", createdAt: "1970-01-01T00:00:00Z" }],
  }));
  __resetMutationsForTest();
  __resetDraftTokensForTest();
});
afterAll(() => {
  __setKgStoreForTest(null);
  __setWorkspaceStoreForTest(null);
});

describe("sentence patterns in the lexicon", () => {
  it("stores a pattern as a lexicon entry of kind 'pattern' and reads it back", async () => {
    await inMaths(async () => {
      const { id } = await addEntry(WRITE_THE_SIGN);
      const [entry] = await readGlossaryEntries(glossaryNamespace("senegal"));
      expect(entry).toMatchObject({ id, kind: "pattern", renderings: WRITE_THE_SIGN.renderings });
    });
  });

  it("refuses a pattern that could never match, before anything is written", async () => {
    await inMaths(async () => {
      const noSlot = await addEntry({ kind: "pattern", renderings: { fr: "Écris le signe.", wo: "Bindal màndarga." } });
      expect(JSON.stringify(noSlot.preview)).toMatch(/no \[slot\]/);
      const noWolof = await addEntry({ kind: "pattern", renderings: { fr: WRITE_THE_SIGN.renderings.fr } });
      expect(JSON.stringify(noWolof.preview)).toMatch(/no Wolof frame/);
    });
  });

  it("turns a term into a pattern with edit_term, and back", async () => {
    await inMaths(async () => {
      const { id } = await addEntry({ renderings: WRITE_THE_SIGN.renderings });
      expect((await effectiveTerms())[0].kind).toBe("term");

      for (const kind of ["pattern", "term"] as const) {
        const preview = (await runEditTerm({ id: id!, kind })) as { confirmationToken: string };
        await runEditTerm({ id: id!, kind, confirm: true, confirmationToken: preview.confirmationToken });
        expect((await effectiveTerms())[0].kind).toBe(kind);
      }
    });
  });

  it("grounds a line in the patterns it follows, and keeps them out of the term bank", async () => {
    await inMaths(async () => {
      await addEntry(WRITE_THE_SIGN);
      await addEntry({ renderings: { fr: "signe", wo: "màndarga" } });
      const terms = await effectiveTerms();
      const line = "Écris le signe de l’animal qui n’appartient pas à l’ensemble. Réponse : le signe X .";

      const { glossary, patterns } = groundingFor(terms, line);
      expect(glossary).toEqual([{ francais: "signe", wolof: "màndarga" }]);
      expect(patterns).toEqual([{ francais: WRITE_THE_SIGN.renderings.fr, wolof: WRITE_THE_SIGN.renderings.wo, example: WRITE_THE_SIGN.example }]);
      expect(filterByText(terms, line, 40).map((term) => term.kind)).toEqual(["term"]);

      // A line of another shape gets the term but no pattern.
      expect(groundingFor(terms, "Combien de signes vois-tu ?").patterns).toEqual([]);
    });
  });
});

describe("sentence patterns on the section read", () => {
  it("hands them to the composer of a document that prints Wolof", async () => {
    await inMaths(async () => {
      await addEntry(WRITE_THE_SIGN);
      const sectionId = await aWolofSection();
      const read = await walkDocumentSection({ sectionId, freshness: false });
      const carried = read.wolofPatterns as { note: string; patterns: Array<{ wolof: string }> };
      expect(carried.patterns.map((p) => p.wolof)).toEqual([WRITE_THE_SIGN.renderings.wo]);
      expect(carried.note).toMatch(/prints Wolof/);
    });
  });

  it("leaves them out along with the formatters", async () => {
    await inMaths(async () => {
      await addEntry(WRITE_THE_SIGN);
      const sectionId = await aWolofSection();
      expect(await walkDocumentSection({ sectionId, include: [], freshness: false })).not.toHaveProperty("wolofPatterns");
    });
  });

  it("says nothing when the lexicon holds no pattern", async () => {
    await inMaths(async () => {
      const model = getActiveAdapter().model();
      const anySection = (model.rawGraph?.nodes ?? []).find((node) => (node.labels ?? []).includes("DocumentSection"))!;
      expect(await patternsForComposing(model, anySection.id)).toBeUndefined();
    });
  });
});
