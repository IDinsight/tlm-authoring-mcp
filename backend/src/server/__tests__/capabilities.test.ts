/*
 * get_capabilities — the mirror-property test
 *
 * The value of this tool is that it CANNOT lie: every actions.* value must
 * agree with what authorize() actually returns for the same (actor, action,
 * namespace). If they ever disagree, one of them is a copy that drifted —
 * this test catches that immediately.
 *
 * Same test also exercises:
 *   - the role-change-flows-through property (running as different actors
 *     produces different responses with zero code change);
 *   - draft.exists reflecting the actual pointer;
 *   - editable + rules sourced from the real modules (adapter aliases and
 *     STRUCTURAL_RULES), not literal strings that could rot;
 *   - unknown-safe behavior (a truthful read/generate-only response, no error);
 *   - no-state-change (audit is quiet across a get_capabilities call).
 *
 * The tool is exposed via MCP; here we test the underlying logic by driving
 * it via a McpServer connected to a memory transport.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { seedStore, seededContexts, fakeStorage, CI_MATHS , withActiveContext as inContext } from "../../__tests__/index.js";
import { newSessionState, runInSession } from "../../context/index.js";
import { subjectDir, KG_FIXTURE } from "../../__tests__/index.js";
import { __setKgStoreForTest, kgNamespace, runGraphMutation, STRUCTURAL_RULES, __resetMutationsForTest } from "../../kg-store/index.js";
import { RECIPES, SHARED_CATALOG_NAMESPACE, reposition } from "../../kg-recipes/index.js";
import { __setStorageForTest } from "../../storage/index.js";
import { __setActorForTest, type Actor } from "../../actor.js";
import { authorize } from "../../authz.js";
import { activateContext } from "../../activate.js";
import { buildCapabilitiesReport } from "../capabilities.js";
import { CATALOG_WRITE_VERBS } from "../catalog-target.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../index.js";
import type { KgNodeStore, StoredMeta } from "../../kg-store/index.js";
import type { StorageAdapter, HistoryFile } from "../../types.js";


const CURATOR: Actor = { id: "curator-uid", email: "curator@test", role: "curator", unknown: false };
const APPROVER: Actor = { id: "approver-uid", email: "approver@test", role: "approver", unknown: false };
const SIGNED_IN_NO_ROLE: Actor = { id: "guest-uid", email: "guest@test", unknown: false };

let store: KgNodeStore;
// The fixture contexts this suite asserts against — seeding only these
// keeps each beforeEach off the graphs it never reads.
const SEED_CONTEXTS = [CI_MATHS];
const contexts = seededContexts(SEED_CONTEXTS);
const targetCtx = contexts.find((c) => c.grade === "ci" && c.subject === "maths-paeem")!;
const ns = kgNamespace(targetCtx.grade, targetCtx.subject);

async function seedFreshStore(): Promise<KgNodeStore> {
  return seedStore({ only: SEED_CONTEXTS });
}

// Drive the tool's inner logic directly, not through the MCP transport —
// `buildCapabilitiesReport` is what the registered tool calls, so testing
// it directly is exactly what a real invocation runs, minus the JSON
// envelope wrapping.
async function callGetCapabilities(): Promise<any> {
  return buildCapabilitiesReport();
}

// A convenience: activate a context inside a session before running the
// tool. Every test picks one context and runs from there.
// The harness session helper, with this suite's context bound in.
const withActiveContext = <T>(actor: Actor | null, fn: () => Promise<T>): Promise<T> =>
  inContext(targetCtx, actor, fn);

beforeAll(() => { __setStorageForTest(fakeStorage); });
beforeEach(async () => {
  store = await seedFreshStore();
  __setKgStoreForTest(store);
  __resetMutationsForTest();
});
afterAll(() => {
  __setKgStoreForTest(null);
});

// ── Mirror property (the whole point) ───────────────────────────────────────

describe("mirror property: get_capabilities.actions == authorize() for every role", () => {
  const authzActionByCap = {
    canReadDraft: "readDraft" as const,
    canEditDraft: "apply" as const,
    canDiscardDraft: "discard" as const,
    canPublish: "publish" as const,
    canReadAudit: "readAudit" as const,
  };

  for (const actor of [CURATOR, APPROVER, SIGNED_IN_NO_ROLE]) {
    it(`agrees with authorize() for role='${actor.role ?? "none"}'`, async () => {
      const caps = await withActiveContext(actor, callGetCapabilities);
      for (const [cap, authAction] of Object.entries(authzActionByCap)) {
        const authResult = authorize(actor, authAction, ns);
        expect(caps.actions[cap]).toBe(authResult.ok);
      }
      // Reads and generation are ungated by construction.
      expect(caps.actions.canReadGenerate).toBe(true);
    });
  }

  it(`agrees with authorize() for the unknown (no verified identity) actor`, async () => {
    const caps = await withActiveContext(null, callGetCapabilities);
    // Unknown → every gated action denied, reads still open.
    expect(caps.actions.canReadGenerate).toBe(true);
    expect(caps.actions.canReadDraft).toBe(false);
    expect(caps.actions.canEditDraft).toBe(false);
    expect(caps.actions.canDiscardDraft).toBe(false);
    expect(caps.actions.canPublish).toBe(false);
    expect(caps.actions.canReadAudit).toBe(false);
    expect(caps.actor.isKnown).toBe(false);
    expect(caps.actor.role).toBe(null);
  });
});

// ── Role-change-flows-through property ──────────────────────────────────────

describe("changing the caller's role changes the response with NO edit to the tool", () => {
  it("curator vs approver: canPublish flips", async () => {
    const asCurator = await withActiveContext(CURATOR, callGetCapabilities);
    const asApprover = await withActiveContext(APPROVER, callGetCapabilities);
    expect(asCurator.actions.canPublish).toBe(false);
    expect(asApprover.actions.canPublish).toBe(true);
    // read_audit is approver-only too — same tier as publish (#16).
    expect(asCurator.actions.canReadAudit).toBe(false);
    expect(asApprover.actions.canReadAudit).toBe(true);
    // The audit section's `available` mirrors the same gate — no drift.
    expect(asCurator.audit.available).toBe(false);
    expect(asApprover.audit.available).toBe(true);
    // Everything else a curator can do, an approver can too (superset).
    expect(asCurator.actions.canEditDraft).toBe(true);
    expect(asApprover.actions.canEditDraft).toBe(true);
    expect(asCurator.actions.canDiscardDraft).toBe(true);
    expect(asApprover.actions.canDiscardDraft).toBe(true);
  });
});

// ── Role/identity plumbing ──────────────────────────────────────────────────

describe("actor block reports the verified identity, not client-supplied fields", () => {
  it("reports role and id from currentActor()", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.actor.id).toBe(CURATOR.id);
    expect(caps.actor.role).toBe("curator");
    expect(caps.actor.isKnown).toBe(true);
  });

  it("reports role=null for a signed-in actor without a user_roles row", async () => {
    const caps = await withActiveContext(SIGNED_IN_NO_ROLE, callGetCapabilities);
    expect(caps.actor.role).toBe(null);
    expect(caps.actor.isKnown).toBe(true);
    // A signed-in user without a role still can't edit — authorize() denies.
    expect(caps.actions.canEditDraft).toBe(false);
    // …and the catalog's canUse mirrors that same gate: no role → cannot copy a routine.
    expect(caps.catalog.canUse).toBe(false);
  });
});

// ── Draft status ────────────────────────────────────────────────────────────

describe("draft.exists reflects the real pointer", () => {
  it("false when no draft has been created", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.draft.exists).toBe(false);
    expect(caps.draft.createdBy).toBeUndefined();
  });

  it("true when a curator has landed an edit; createdBy names the curator", async () => {
    // Seed one apply as CURATOR — this lazy-creates the draft.
    await withActiveContext(CURATOR, async () => {
      const nodes = await store.listNodes(ns, "a");
      const chapter = nodes.find((n) => (n.labels ?? []).includes("LessonGrouping"))!;
      const preview = await runGraphMutation({
        namespace: ns, mutation: reposition,
        args: { namespace: ns, nodeId: chapter.id, position: 7 },
      });
      if (preview.phase !== "preview") {
        throw new Error("preview");
      }
      await runGraphMutation({
        namespace: ns, mutation: reposition,
        args: { namespace: ns, nodeId: chapter.id, position: 7 },
        confirm: true, token: preview.confirmationToken,
      });
    });

    // Now a DIFFERENT curator queries capabilities — they should see that
    // a draft is open and who opened it (so they don't clobber it).
    const anotherCurator: Actor = { id: "other-curator-uid", email: "other@test", role: "curator", unknown: false };
    const caps = await withActiveContext(anotherCurator, callGetCapabilities);
    expect(caps.draft.exists).toBe(true);
    expect(caps.draft.createdBy?.id).toBe(CURATOR.id);
    expect(caps.draft.createdBy?.role).toBe("curator");
    expect(typeof caps.draft.createdBy?.ts).toBe("string");
  });
});

// ── Editable + rules sourced from real modules ──────────────────────────────

describe("editable and rules come from the real sources (no hand-copied literals)", () => {
  it("rules.structural IS the STRUCTURAL_RULES constant from validate.ts", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.rules.structural).toEqual([...STRUCTURAL_RULES]);
  });

  it("editable.structural reports create_edges + the deletion verbs and always-with-warning cascade", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.editable.structural.verbs).toEqual(["create_edges", "delete_edges", "delete_nodes"]);
    // delete_nodes always cascades the dependent subtree; the dry-run warns.
    expect(caps.editable.structural.cascade).toBe("always-with-warning");
  });

  it("the retired typed adds are gone; node creation is add_nodes", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.editable.typedAdds).toBeUndefined();
    expect(caps.editable.batch.tools).toContain("add_nodes");
  });

  it("discovery advertises the read tools (walk_* + find_node + namespace_stats + export_graph_view), with canWalkDraft mirroring the draft-read gate", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.discovery.tools).toEqual(["walk_graph", "walk_document", "walk_document_section", "find_node", "namespace_stats", "export_graph_view"]);
    // walk_document resolves a document's scope one of three ways.
    expect(caps.discovery.walkDocument.scopes).toEqual(["sections", "course", "none"]);
    // walk_document_section is the per-piece entry, anchored on one section id.
    expect(caps.discovery.walkDocumentSection.params).toContain("sectionId");
    // The FULL param list is not asserted here. A literal is exactly what went
    // stale — this one still read ["sectionId","slot"] two releases after the tool
    // gained detail and cursor — so the complete list is pinned against the
    // server's real schema in "every discovery `params` array IS the tool's real
    // argument list" below, and re-asserting it here would just rot again.
    // canWalkDraft is the SAME gate diff_draft enforces — it cannot drift.
    expect(caps.discovery.canWalkDraft).toBe(caps.actions.canReadDraft);
    // Feature-detection for the paginated walk.
    expect(caps.discovery.walkGraph.defaults.limit).toBe(50);
    expect(caps.discovery.walkGraph.maxLimit).toBe(500);
    // Feature-detection for the scoped visualization export.
    expect(caps.discovery.exportGraphView.defaults.maxDepth).toBe(4);
    expect(caps.discovery.exportGraphView.maxDepth).toBe(12);
  });

  it("editable.batch advertises the batched writes' returnMode + idempotency controls", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.editable.batch.tools).toEqual(["add_nodes", "create_edges", "delete_edges", "delete_nodes"]);
    expect(caps.editable.batch.params).toEqual(["returnMode", "idempotencyKey"]);
    expect(caps.editable.batch.defaultReturnMode).toBe("summary");
    expect(caps.editable.batch.returnModes).toEqual(["summary", "full"]);
    // The per-kind property catalog folded in from the retired typed adds.
    expect(caps.editable.batch.kindProperties.Material).toContain("content");
    expect(caps.editable.batch.kindProperties.StandardsFrameworkItem).toContain("statementType");
  });

  it("lifecycle advertises the draft tools + their returnMode controls", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    // undo_last sits here as the per-EDIT counterpart to discard_draft, even
    // though its role gate is canEditDraft rather than canDiscardDraft.
    expect(caps.lifecycle.tools).toEqual(["publish_draft", "discard_draft", "undo_last", "request_review"]);
    expect(caps.lifecycle.params).toEqual(["returnMode"]);
    expect(caps.lifecycle.defaultReturnMode).toBe("summary");
    expect(caps.lifecycle.returnModes).toEqual(["summary", "full"]);
  });

  it("editable.recipes IS a MIRROR of the generic RECIPES registry — no hand-authored copy", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    // Generic verbs are available on every subject (no per-subject profile/allowlist).
    expect(caps.editable.recipes.available).toBe(true);
    expect(caps.editable.recipes.list.map((r: { name: string }) => r.name)).toEqual(RECIPES.map((r) => r.name));
    expect(caps.editable.recipes.list).toEqual(RECIPES.map((r) => ({ name: r.name, summary: r.summary, params: r.params })));
    // The two generic verbs, in order (node creation is add_nodes). Every name
    // here MUST be a registered tool — see the "advertises only registered
    // tools" case in server/__tests__/recipes.test.ts, which pins the mirror to
    // the server's real tool list (move_node was advertised here while no tool
    // by that name existed).
    expect(caps.editable.recipes.list.map((r: { name: string }) => r.name)).toEqual(["edit_nodes", "move_node"]);
  });

  it("catalog.editVerbs IS the set of tools that actually take a `catalog` argument", async () => {
    /*
     * The claim get_capabilities makes about itself is that every field comes from
     * the module that enforces it. `editVerbs` was the exception — a hand-kept array
     * that went stale twice, missing delete_nodes/delete_edges when they gained the
     * redirect (#178) and move_node (#200). There is no runtime registry to read
     * (each tool declares `catalog` in its own MCP inputSchema), so this test IS the
     * derivation: it asks the assembled server which tools advertise the argument
     * and pins the declared list to exactly that set.
     */
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
    try {
      const advertising = (await client.listTools()).tools
        .filter((tool) => "catalog" in ((tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}))
        .map((tool) => tool.name);

      expect([...CATALOG_WRITE_VERBS].sort()).toEqual(advertising.sort());
    } finally {
      await client.close();
    }

    // And the report renders that list rather than a copy of it.
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.catalog.editVerbs).toEqual(CATALOG_WRITE_VERBS);
  });

  it("perCallContext names every tool that actually takes a `context` argument", async () => {
    /*
     * Same mirror property as catalog.editVerbs above, and the same failure mode.
     * `perCallContext` is PROSE — it has to be, because it explains a hazard — so
     * nothing stops a new namespace-scoped tool from being added while the prose
     * still lists the six graph readers it started with.
     *
     * That matters more here than for most fields. A caller reads this to decide
     * whether it may safely fan out, and the tools most in need of `context` are
     * the ones where drift is silent: a document write authorized in one namespace
     * and landing in another. Prose that under-reports the surface would tell a
     * caller to work around a hazard that is already handled, or worse, that a
     * tool is safe when it has no override at all.
     *
     * So this test IS the derivation: it asks the assembled server which tools
     * advertise `context` and requires the prose to name each of them.
     */
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
    let advertising: string[];
    try {
      advertising = (await client.listTools()).tools
        .filter((tool) => "context" in ((tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}))
        .map((tool) => tool.name);
    } finally {
      await client.close();
    }

    // A sanity floor: if this ever reads zero the filter has broken, and every
    // assertion below would pass vacuously.
    expect(advertising.length).toBeGreaterThan(10);

    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    const prose = String(caps.discovery.perCallContext);
    const unnamed = advertising.filter((tool) => !prose.includes(tool));
    expect(unnamed).toEqual([]);
  });

  it("advertises every registered document tool, so a new one reaches `verbs`", async () => {
    /*
     * `verbs` is built from the documents section's read/write lists, not from the
     * registration — so a document tool that is registered but forgotten in those
     * lists exists and works yet never appears in get_capabilities. That happened
     * to create_media_upload_url: registered, callable, absent from `verbs` on the
     * live server. Pin BOTH directions: every read/write tool the section names is
     * really registered, and a writer's `verbs` carries every write tool.
     */
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
    let registered: Set<string>;
    try {
      registered = new Set((await client.listTools()).tools.map((tool) => tool.name));
    } finally {
      await client.close();
    }

    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    for (const tool of [...caps.documents.readTools, ...caps.documents.writeTools]) {
      expect(registered.has(tool)).toBe(true);       // no phantom tool in the mirror
    }
    // A curator may write documents, so every write tool must reach `verbs`.
    expect(caps.actions.canWriteDocuments).toBe(true);
    for (const tool of caps.documents.writeTools) {
      expect(caps.verbs).toContain(tool);
    }
    // The tool this regression is named for, specifically.
    expect(registered.has("create_media_upload_url")).toBe(true);
    expect(caps.verbs).toContain("create_media_upload_url");
  });

  it("`verbs` names every registered tool for a super admin, and only gated ones are withheld from a curator", async () => {
    /*
     * `verbs` says it is every tool the caller may call. A Codex test run (2026-12-06)
     * found it was not: 21 tools a super admin could call were absent, among them
     * ping, set_context, lint_content and get_standards — a client that trusted the
     * list would never offer them. The list is built per section, so a tool no
     * section owns silently fell out. Pin it against the registration itself.
     */
    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
    let registered: string[];
    try {
      registered = (await client.listTools()).tools.map((tool) => tool.name).sort();
    } finally {
      await client.close();
    }

    const SUPER_ADMIN: Actor = { id: "super-uid", email: "super@test", unknown: false, superAdmin: true };
    const asSuperAdmin = await withActiveContext(SUPER_ADMIN, callGetCapabilities);
    expect(asSuperAdmin.verbs).toEqual(registered);

    // What a curator may not call is exactly the publish, audit and admin tier.
    const asCurator = await withActiveContext(CURATOR, callGetCapabilities);
    const withheld = registered.filter((tool) => !asCurator.verbs.includes(tool));
    expect(withheld).toEqual([
      "add_member", "add_terms", "add_to_catalog", "create_workspace", "duplicate_entry", "edit_term",
      "invite_member", "list_members", "list_unaffiliated_users", "publish_draft", "read_audit",
      "remove_domain_rule", "remove_member", "remove_terms", "revoke_invite", "set_domain_rule",
    ]);
  });

  it("every discovery `params` array IS the tool's real argument list", async () => {
    /*
     * These arrays are what a caller reads to know what a tool accepts, and they
     * had silently under-reported for two releases: `walkGraph.params` was missing
     * `detail` (shipped with the skeleton projection) and `walkDocumentSection.params`
     * was still `["sectionId","slot"]` after that tool gained `detail` and `cursor`.
     * Nothing failed — the report just described an older tool, which is worse than
     * saying nothing, because a caller believes it.
     *
     * The same derivation as editVerbs and perCallContext: ask the assembled server
     * what each tool actually declares and require the array to match exactly. Note
     * it must be EQUAL, not a subset — a param listed here but absent from the schema
     * is the other half of the same lie.
     */
    const declaredFor: Record<string, string> = {
      find_node: "findNode",
      walk_graph: "walkGraph",
      walk_document: "walkDocument",
      walk_document_section: "walkDocumentSection",
      export_graph_view: "exportGraphView",
    };

    const client = new Client({ name: "test-client", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), buildServer().connect(serverTransport)]);
    let schemas: Record<string, string[]>;
    try {
      schemas = Object.fromEntries((await client.listTools()).tools
        .filter((tool) => tool.name in declaredFor)
        .map((tool) => [tool.name, Object.keys((tool.inputSchema as { properties?: Record<string, unknown> }).properties ?? {})]));
    } finally {
      await client.close();
    }

    // Every tool in the map must exist, or the map itself has gone stale.
    expect(Object.keys(schemas).sort()).toEqual(Object.keys(declaredFor).sort());

    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    for (const [tool, key] of Object.entries(declaredFor)) {
      const declared = (caps.discovery[key] as { params: string[] }).params;
      expect(declared.slice().sort(), `${tool} → discovery.${key}.params`).toEqual(schemas[tool].slice().sort());
    }
  });

  it("catalog advertises its tools + browse resource; canUse mirrors the apply gate", async () => {
    const caps = await withActiveContext(CURATOR, callGetCapabilities);
    expect(caps.catalog.browse).toBe(true);   // list_catalog is an ungated read
    expect(caps.catalog.tools).toEqual(["list_catalog", "get_catalog_entry", "use_routine", "use_formatter", "use_rubric", "add_to_catalog", "duplicate_entry"]);
    expect(caps.catalog.resources).toEqual(["catalog://{scope}/{id}"]);
    expect(caps.catalog.scopes.shared).toBe(SHARED_CATALOG_NAMESPACE);
    // use_routine copies onto the draft — same gate as any edit, no drift.
    expect(caps.catalog.canUse).toBe(caps.actions.canEditDraft);
    // The two kinds attach differently: a routine to a Lesson (usesRoutine), a
    // formatter under the document's TLM (hasPart) — mirrors useRoutine/useFormatter.
    expect(caps.catalog.applies.routine).toMatch(/usesRoutine/);
    expect(caps.catalog.applies.formatter).toMatch(/TeachingLearningMaterial/);
    expect(caps.catalog.applies.formatter).toMatch(/hasPart/);
  });
});

// ── No-state-change / safe for unknown ──────────────────────────────────────

describe("get_capabilities is a read", () => {
  it("does not touch the audit log or the pointer", async () => {
    const auditBefore = (await store.listAudit({ namespace: ns })).length;
    const pointerBefore = await store.readPointer(ns);
    await withActiveContext(CURATOR, callGetCapabilities);
    await withActiveContext(null, callGetCapabilities);
    await withActiveContext(APPROVER, callGetCapabilities);
    const auditAfter = (await store.listAudit({ namespace: ns })).length;
    const pointerAfter = await store.readPointer(ns);
    expect(auditAfter).toBe(auditBefore);
    expect(pointerAfter).toEqual(pointerBefore);
  });

  it("returns a truthful response for unknown callers instead of erroring", async () => {
    const caps = await withActiveContext(null, callGetCapabilities);
    // Structural shape is present even for unknown — the tool doesn't 401 them.
    expect(caps.actor).toBeDefined();
    expect(caps.actions).toBeDefined();
    expect(caps.editable).toBeDefined();
    expect(caps.rules).toBeDefined();
    expect(caps.actor.isKnown).toBe(false);
  });
});

/*
 * The mirror's own integrity.
 *
 * `verbs` is what a caller reads to know what it may call, and it is assembled
 * separately from the sections that describe those tools. That is exactly how
 * it drifts: the `document` section shipped advertising three tools that never
 * reached `verbs`, because its group was written with `available` where the
 * collector reads `allowed` and was then never passed to it at all. Nothing
 * failed — the mirror just quietly stopped listing three callable tools.
 */
describe("the block-tree example is a tree the renderer would take", () => {
  it("parses against the document schema, and names only the block kinds the schema knows", async () => {
    // The example exists because the schema was being discovered by refusal;
    // an example that the schema refuses would teach the wrong shape.
    const { documentSchema } = await import("../../render/index.js");
    const report = await withActiveContext(CURATOR, callGetCapabilities);
    const section = report.document as { available: boolean; example: unknown; blockKinds: string[] };
    if (!section.available) return;
    const parsed = documentSchema.safeParse(section.example);
    expect(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues)).toBe(true);
    for (const kind of ["table", "line", "spacer", "clear"]) {
      expect(documentSchema.safeParse({ blocks: [kind === "spacer" ? { kind, sizePt: 1, leadingPt: 1 } : kind === "line" ? { kind, runs: [] } : kind === "table" ? { kind, rows: [[{ blocks: [] }]] } : { kind }] }).success).toBe(true);
      expect(section.blockKinds).toContain(kind);
    }
  });
});

describe("every tool a section advertises is a tool it says you may call", () => {
  it("lists the document tools in verbs, for a caller allowed to preview", async () => {
    // Inside an active context, like every other test here: the report reads
    // the active subject to decide what this actor may do.
    const report = await withActiveContext(CURATOR, callGetCapabilities);
    const section = report.document as { available: boolean; tools: string[] };
    if (!section.available) return;   // gated off for this actor: nothing to assert
    for (const tool of section.tools) {
      expect(report.verbs).toContain(tool);
    }
  });
});
