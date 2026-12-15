/*
 * The BODY of the capabilities report — one builder per section.
 *
 * `get_capabilities` answers "what can this caller do right now", and the answer
 * runs to ~26 KB across sixteen areas: the edit verbs, the draft lifecycle, the
 * catalog, the read tools, the safety rules, and so on. Assembled inline it was
 * a single 450-line function, so checking one advertised field — does `catalog`
 * still name the right gate? — meant scrolling past fifteen unrelated ones.
 *
 * Each section is a plain function of what it actually depends on, so it can be
 * read, changed and reviewed on its own. capabilities.ts calls them in order and
 * does nothing else with the results but name them.
 *
 * THE MIRROR RULE APPLIES TO EVERY BUILDER HERE: a section reports what another
 * module enforces, and never decides anything itself. Gated flags come from the
 * `actions` map (which is one authorize() call per action), lists come from the
 * registry that owns them (RECIPES, STRUCTURAL_RULES, CATALOG_WRITE_VERBS,
 * CONTENT_RULES), and schema-derived keys come off the schema. A value computed
 * here rather than mirrored is a copy that will drift — the hand-kept catalog
 * verb list went stale twice before it became CATALOG_WRITE_VERBS.
 */
import { CONFIRMATION_RULE } from "./shared.js";
import { activeWorkspace } from "../context/index.js";
import { STRUCTURAL_RULES } from "../kg-store/index.js";
import { RECIPES, SHARED_CATALOG_NAMESPACE, catalogNamespace, renderSpecSchema } from "../kg-recipes/index.js";
import { documentSchema } from "../render/index.js";
import { lintableRules, CONTENT_RULES, PAGE_RULES } from "../curriculum/index.js";
import { FILE_STATUSES, FILE_VERDICTS } from "../storage/index.js";
import { KIND_PROPERTIES } from "./authoring.js";
import { CATALOG_WRITE_VERBS } from "./catalog-target.js";

/*
 * The gate flags every section mirrors: capability name → may this caller do it.
 * Built by capabilities.ts from one authorize() call per action, so a builder
 * that reads `actions.canPublish` is quoting the real gate rather than deciding.
 */
export type Actions = Record<string, boolean>;

// The top-level groups `render` accepts, read straight off the schema that
// enforces them — a hand-kept list here would be a copy that goes stale the
// first time a knob is added.
const RENDER_SPEC_GROUPS = Object.keys(renderSpecSchema.shape).sort();

// The top level of the block tree, read off the schema for the same reason.
const DOCUMENT_TREE_KEYS = Object.keys(documentSchema.shape).sort();

/*
 * A MIRROR of the generic recipe registry (edit_nodes / move_node).
 * Rendered straight from RECIPES so what Claude discovers cannot drift from what
 * is built. Node CREATION is add_nodes (see `batch`).
 */
export function recipesSection() {
  return {
    available: true,
    note: "Generic composite mutations over canonical LC: one intent → one diff → one confirmation token → one atomic draft write → one audit event. edit_nodes edits one node's content / position / title in place — or many nodes' in one batch (it replaced the single-node edit_node); move_node re-parents one node along one containment axis, leaving its other axis intact. Node creation is add_nodes (see editable.batch).",
    list: RECIPES.map((r) => ({ name: r.name, summary: r.summary, params: r.params })),
  };
}

// Takes the built `recipes` section because it embeds it: the edit surface is
// the batch verbs AND the generic recipes, reported as one block.
export function editableSection(recipes: ReturnType<typeof recipesSection>) {
  return {
    scope: "batched node/edge authoring + generic recipes",
    note:
      "Nodes are created via `add_nodes` (one or many — see `batch`, with the per-kind property catalog in `batch.kindProperties`); edges via `create_edges` (one or many); deletions via delete_edges / delete_nodes (see `structural.verbs`); a node's content / position / title are edited in place via `edit_nodes` (one node or many), and a node is re-parented via `move_node` (both under `recipes`).",
    structural: {
      verbs: ["create_edges", "delete_edges", "delete_nodes"],
      // delete_nodes ALWAYS cascades the dependent subtree; the dry-run warns
      // with the full set and nothing is removed until confirm — no force flag.
      cascade: "always-with-warning",
      note:
        "create_edges adds one edge or many (usesRoutine / buildsTowards / relatesTo / hasDependency / an extra hasEducationalAlignment); edge id is deterministic (`<type>:<from>-><to>`), duplicate detection spans the batch AND the draft, and edge-type LEGALITY across labels is not enforced (deferred to human review at publish). It replaced the single create_edge. " +
        "delete_edges removes one edge or many by id in one atomic batch (all-or-nothing). " +
        "delete_nodes removes one node or many — each AND its dependent subtree (children, their children, …) plus every incident edge — in one atomic batch; the cascade spans all the ids at once, the dry-run diff shows the full set that will vanish and WARNS with it, and nothing is removed until you confirm, so seeing the cascade is the safety (no force flag). " +
        "To CREATE a node, use `add_nodes`, not create_edges.",
    },
    recipes,
    // The two TASK verbs — the ONLY wrappers over the primitives, and each earns
    // its place by enforcing a multi-element invariant a primitive can silently
    // violate (self-serve-authoring.md, D3). They are not the retired typed adds:
    // those were facades over one addNode call with no invariant of their own.
    documents: {
      tools: ["create_document", "add_section", "attach_image", "append_journal"],
      // All accept a NAME where an id would go, and return candidates on ambiguity.
      resolvesNames: true,
      invariants: {
        create_document: "mints the TeachingLearningMaterial AND its `covers` edge together — a TLM without one is a valid write and a broken document that generates empty",
        add_section: "wires BOTH of a section's axes together — `hasPart` from whatever holds the section (the document, or a section of it: sections nest) and `covers` to the curriculum (omit `covers` only for front matter, or for a section that just groups the sections beneath it)",
        attach_image: "records a picture as a `Material` under the Lesson or Activity it illustrates ONLY when its file is really in the bucket (or the caller says `commissioned:true`, ordering a picture whose file the illustrator will upload to that exact path) — a node pointing at a path that resolves to nothing by accident is a valid write and a picture that never renders; the node is canonical LC — its `identifier` is the file's URI, its `content` what the picture shows, read beside the activity's text — and `answerCells` + `answerCellsOf` record which cell(s) of a band are correct out of how many, so a media entry with mark:'answer' gets the teacher's check drawn by the server",
        append_journal: "adds ONE dated, signed entry to a document's or a section's decision journal (`metadata.journal`) by reading the field as it stands in the draft at the moment of writing and appending after it — an edit_nodes on that field rewrites it from the caller's copy, so two sessions on one document overwrite each other silently; a confirm whose base moved is refused",
      },
      note:
        "create_document / add_section replace the add_nodes + create_edges pair for authoring a document; attach_image replaces add_nodes for a picture; append_journal replaces edit_nodes for a journal entry. Use them for anything document-shaped; add_nodes stays the tool for curriculum nodes, where `alignTo` already carries the equivalent invariant atomically.",
    },
    // The batched writes and their response/idempotency controls, advertised so
    // callers can feature-detect returnMode + idempotencyKey and look up the
    // per-kind property vocabulary the retired typed adds used to document.
    batch: {
      tools: ["add_nodes", "create_edges", "delete_edges", "delete_nodes"],
      params: ["returnMode", "idempotencyKey"],
      returnModes: ["summary", "full"],
      defaultReturnMode: "summary",
      idempotencyTtlHours: 24,
      // kind → the canonical LC props that kind accepts in an add_nodes item's
      // `properties` bag. add_nodes is THE node-creation tool (one or many); the
      // per-label typed adds were retired in favour of it.
      kindProperties: KIND_PROPERTIES,
      note:
        "add_nodes creates one node or many; create_edges wires many edges — each a whole batch as ONE atomic draft edit (one diff, one token, one audit record). add_nodes REPLACED the per-label typed adds (add_lesson/add_material/…): pass `kind` (the LC label) + a `properties` bag; `kindProperties` lists what each kind accepts. returnMode defaults to 'summary' — a compact `counts` object instead of the full diff (~200 KB for an 84-item batch); pass 'full' to also get the diff. idempotencyKey (a client-chosen UUID) makes a RETRIED confirm a safe replay (same key + same payload → the first apply's summary with replayed:true, no double-apply/audit; different payload → IDEMPOTENCY_KEY_MISMATCH). Keys are namespace-scoped and expire after 24h; omit for strict single-use tokens.",
    },
    // The formatter's DECLARATIVE half. A FormatterSpec's `content` stays prose —
    // it is what the authoring model reads — and `render` carries the values a
    // renderer needs, validated at authoring time so a mistyped knob is refused
    // here rather than silently ignored on the page.
    render: {
      property: "render",
      appliesTo: ["Formatter", "FormatterSpec"],
      writtenWith: ["add_nodes", "edit_nodes"],
      groups: RENDER_SPEC_GROUPS,
      validatedAt: "authoring",
      strict: true,
      note:
        "`lintRules` is a formatter's THIRD data bag beside `render` and `layout`: line rules as data ({id, where:'guide'|'content'|'page', match, require?, forbid?, maxChars?, unless?, sections?, message, fix?}) that lint_content runs over the guides, the covered curriculum or a composed page of the document the formatter governs, reporting `declared:<id>` — subject knowledge checked without a deploy. Validated at edit_nodes/add_nodes; the list replaces as a whole. " +
        "`render` is the machine-readable half of a formatter, written through the same `properties` bag as any other raw prop (whole: {\"render\": {…}}; one branch: {\"render.page.marginsCm\": {…}}). Every group and every field is OPTIONAL — silence means 'this formatter does not govern that', never zero — but UNKNOWN KEYS ARE REFUSED, because a typo in a declarative bag is invisible at authoring time and ignored at render time. It carries GEOMETRY AND STYLE (page, type, block styles, image sizes, where a page break is carried, which line prefixes print, how the languages are laid out, what yields when a page overflows). It does NOT carry STRUCTURE: which blocks appear in what order, and where a particular lesson breaks its page, is authored per section in that section's own assembly guidance — a schema holding it would be describing one document type. `language.strategy` covers both shapes in use: 'inline' (both languages on one line, separated) and 'per-file' (one file per language, lines routed by prefix).",
    },
    coverage: {
      // Coverage is no longer coded rules on the adapter — it is the subject's
      // expectations authored as PROSE in the graph guide, reviewed on demand.
      // check_draft is its MECHANICAL sibling and must never grow coverage rules
      // (self-serve-authoring.md, D4) — it checks wiring, this checks pedagogy.
      tool: "review_draft",
      structuralCheck: "check_draft",
      note:
        "Coverage/completeness is now authored as prose in the subject's graph guide (get_graph_guide) and checked on demand by review_draft — a read-only pre-publish pass that hands the guide's expectations + a structural snapshot to the model to reason over. The old deterministic coded coverage rules (empty chapter, one bilan, …) were retired; edits and diff_draft no longer emit automatic coverage warnings. Completeness is a review step, never a block.",
    },
  };
}

/*
 * The draft promotion / discard / undo tools and their response
 * controls, advertised so callers can feature-detect returnMode (mirrors
 * editable.batch). The role gates live in actions.canPublish /
 * actions.canDiscardDraft — this block is about response SHAPE, not authz.
 */
export function lifecycleSection() {
  return {
    tools: ["publish_draft", "discard_draft", "undo_last", "request_review"],
    params: ["returnMode"],
    returnModes: ["summary", "full"],
    defaultReturnMode: "summary",
    note:
      "publish_draft promotes the draft to live; discard_draft throws it away. Both are two-phase (dry-run → confirmationToken → confirm). returnMode defaults to 'summary' — a compact `counts` object (plus `warnings`, verbatim, on publish) instead of the whole-draft `diff`, which is 200+ KB on a large draft and can overflow the token cap and hide the confirmationToken; pass 'full' to also attach the diff (and any staged profileDiff). To inspect the full diff before promoting, call diff_draft — it is the diff endpoint; publish_draft/discard_draft return mutation summaries. Coverage warnings are preserved in BOTH modes: an approver must see them before publishing. undo_last is the per-EDIT counterpart to discard_draft: it takes back only the most recent staged edit (replaying that edit's recorded diff backwards) and leaves the rest of the draft standing, peeling back one edit per call. It is an ordinary draft edit — gated by actions.canEditDraft, not canDiscardDraft — and it refuses rather than merges when a later edit touched the same node. request_review marks the open draft FINISHED and waiting for someone to read it — the curator→approver handoff that otherwise happens outside the system. It notifies nobody: an approver sees it in start_here (`waitingOn`) and on diff_draft (`reviewRequested`). It is a single call (no confirm — no curriculum changes), curator+, recorded in the audit trail, cleared automatically by publish/discard, and taken back with withdraw:true.",
  };
}

/*
 * Structural rules and confirm expectation. structural
 * is imported from validate.ts so a rule description change is one file.
 */
export function rulesSection() {
  return {
    structural: [...STRUCTURAL_RULES],
    confirmation:
      "Every write is two-phase: call the tool once without confirm to get a diff and a confirmationToken (no state change), then call again with confirm:true and the token to actually apply. Publish/discard tokens are checked against the current draft state — if the draft moved since the dry-run, the confirm is rejected. " +
      "WHAT THE TWO-PHASE STEP IS AND IS NOT: it guarantees that nothing changes until a second, deliberate call quoting a token bound to the exact diff you were shown — it does NOT prove a human approved. " + CONFIRMATION_RULE + " Anything the dry-run hands over, you could hand back. The gate is therefore YOUR cooperation: show the user the diff, in their language, and get an explicit yes before you confirm. What does not depend on your cooperation is identity (roles are read from a signed token you cannot forge), reversibility (a graph edit stages to a draft — undo_last takes one back, discard_draft drops them all, and nothing reaches generation until an approver publishes), and the audit trail (every apply and every denial is recorded with who did it). Weigh a write by which of those it has: the writes with NO draft behind them are publish_draft, the catalog writes (the `catalog` argument and add_to_catalog), the glossary writes, and the document/history writes — those are live the moment they are confirmed.",
  };
}

/*
 * Advertise the draft-resolved preview generation surface, so
 * Claude can proactively offer "want to see what this edit generates before
 * publishing?". `available` mirrors the same readDraft gate the tool enforces;
 * `hasDraft` says whether there is anything to preview right now.
 */
export function previewSection(actions: Actions, draftExists: boolean) {
  return {
    available: actions.canPreview,
    hasDraft: draftExists,
    tools: ["preview_generation", "create_preview_upload_url"],
    note:
      "preview_generation resolves the generation context from the UNPUBLISHED draft (not published), scoped to whichever piece you name — a DocumentSection (one slot of a document), a TeachingLearningMaterial (a whole document), or a Course (its containment subtree), reported back as `previewOf` — so you can generate a PREVIEW of the material a staged edit would produce before publishing, at the size of the thing that changed rather than a whole chapter. It closes the loop with the dry-run: dry-run shows the graph DIFF, preview shows the resulting MATERIAL. Read-only on the draft (no graph change), curator + approver only. Preview .docx output goes through create_preview_upload_url to a SEGREGATED previews/ prefix with short-lived, clearly-labelled URLs — it never touches the canonical documents bucket, list_documents, or log_generation. With no draft open, preview_generation returns a clear 'no draft to preview' notice. Draft-vs-published output comparison is a deferred follow-on.",
  };
}

/*
 * The block tree render_document takes. The counterpart to
 * `editable.render`: that half says what a page LOOKS like, this one says
 * what is ON it. Keys come off the schema that enforces them, never a list
 * kept by hand here.
 */
/*
 * A page a caller can copy: a title, a banner (a one-cell table), a bulleted
 * directive with a floated band and its printed answer, the clear that ends the
 * band's wrap, a spoken line in each language, and a second banner that starts
 * a page. Kept small enough to read and complete enough to render.
 */
const EXAMPLE_TREE = {
  blocks: [
    { kind: "line", style: "title", runs: [{ text: "Leçon 25 — Le signe qui manque" }] },
    { kind: "table", rows: [[{ style: "phaseBanner", blocks: [{ kind: "line", runs: [{ text: "Phase 1 · Amorce · 5 min" }] }] }]] },
    { kind: "line", style: "bullet", anchor: "<activity node id>", runs: [
      { image: { media: "bande-1.png", role: "band", aspectRatio: 4.6, float: true } },
      { text: "Quel signe manque ? RÉPONSE : le signe +" },
    ] },
    { kind: "clear" },
    { kind: "line", style: "speech", variant: "fr", runs: [{ text: "Regardez bien la bande." }] },
    { kind: "line", style: "speech", variant: "wo", runs: [{ text: "Xoolleen bu baax bànd bi." }] },
    { kind: "spacer", sizePt: 1, leadingPt: 2 },
    { kind: "table", pageBreak: "before", rows: [[{ style: "phaseBanner", blocks: [{ kind: "line", runs: [{ text: "Phase 2 · Découverte · 10 min" }] }] }]] },
  ],
  media: [{ name: "bande-1.png", nodeId: "<attached picture node id>" }],
};

export function documentSection(actions: Actions) {
  return {
    available: actions.canPreview,
    tools: ["check_document", "compose_section", "page_geometry", "render_document", "propose_from_document", "check_stale"],
    keys: DOCUMENT_TREE_KEYS,
    blockKinds: ["table", "line", "spacer", "clear"],
    validatedAt: "render",
    strict: true,
    // A tree to copy from. Discovered by refusal until now: that the
    // discriminator is `kind`, that a picture floats with `float: true` and
    // not `float: "right"` (WHERE it floats is the formatter's), that an
    // inline picture eats a whole line.
    example: EXAMPLE_TREE,
    note:
      "The block tree is what YOU compose and render_document lays out. `blocks` is an ordered list of: `table` ({rows: Cell[][]}, where a Cell is {blocks, style?, span?} — cells hold BLOCKS, so a banner and a grid of pictures are the same construct and tables nest), `line` ({runs, variant?, style?}, where a run is {text, style?, translate?: false — kept as written when the server derives another language, e.g. the parenthesis after a speech line} or {image: {media, role, aspectRatio, float?}}), `spacer` ({sizePt, leadingPt}), and `clear` ({} — the end of a wrap: what follows starts below the lowest floated picture; put one after the block a floated band anchors to when that block is shorter than the band, or the next band draws over it). `example` is a complete tree to copy from. Optional `media` carries each picture as {name, data} (data base64) OR {name, relPath} (a bucket path in this namespace's documents/ area the server resolves) OR {name, nodeId} (an attached picture) — exactly one per entry, so an illustrated document need not inline megabytes of base64 into the call; {name, nodeId, mark:'answer'} is the TEACHER'S COPY, the check drawn on the cell(s) the node records (attach_image's `answerCells`), never drawn by hand. " +
      "compose_section fills the formatter's `layout` templates from the graph and keeps the result under `treeRef`; a template's {kind:'unfilled'} block is a HOLE the model fills — `unfilled[]` names each with its guide and `insertAt`, the block path for an insert-before patch on that ref (fill from the last hole up, an insertion shifts the paths after it). A {kind:'guide'} block instead has the SERVER compile the section's assembly guide by the grammar the layout bag declares (`layout.guide`: which prefixes print and in which voice, the phrase repertoire, picture markers, inline assets) — `compiled[]` then says per section how many lines printed, stayed in the guide, pictures placed, and what could not be resolved (also under `problems`); read that page, fix the guide where the report says, do not recompose it. " +
      "IT CARRIES NO GEOMETRY — no colour, no point size, no centimetre. A block names a `style` and a picture names a `role`, both defined by the formatter's `render`; a page break says only `pageBreak:'before'` and `pagination.pageBreakCarrier` decides whether that is written as a paragraph property or a paragraph of its own. That split is the point: structure varies per lesson and is yours, geometry is the formatter's and is the same for every page it governs. " +
      "UNKNOWN KEYS ARE REFUSED and nothing renders when the tree is invalid; the response names the path. Output is a preview: segregated prefix, short-lived URL, never list_documents or log_generation. " +
      "ONE FILE PER LANGUAGE when the formatter's `language.strategy` is 'per-file' — tag a line with a `variant` and it prints only in that variant's file, leave it untagged (or mark the variant `inAllFiles`) and it prints in every one. `translateInto` derives a language the tree does not carry, grounded in the subject glossary. " +
      "`measure:true` lays each file out and COUNTS ITS PAGES — measured on the render, never estimated from the source; with `budget.maxPages` declared each file also reports `fits`. It needs a layout engine in the deployment and reports `available:false` where there is none, rather than guessing. The measurement locates the pictures too, so `freeBelowCm` is the white below the last MARK (picture or word), `reserveKept` checks `budget.reserveBottomCm` on the last page, and `overlaps` names a band drawn over the band before it or over words (a pictogram set in a line that touches its words is only counted, `inlineTouches`). `pagePictures:true` (with measure) also returns a PNG of each page per file, short-lived like the file — the look the numbers cannot give, with nothing to install locally. " +
      "COMPOSE BY ARITHMETIC, NOT BY RENDERING: page_geometry reports the fixed numbers first — line pitch, lines per page, each picture's printed size, the width left beside a floated one, and `linesBeside` (how many body lines a floated picture stands beside, which is how long its anchor block must run before the next float, or where a `clear` goes). Then render once with measure:true. " +
      "THE LOOP CLOSES BOTH WAYS: a block may carry `anchor`, the graph node it came from, which the renderer writes into the file as a Word content control — invisible on the page, preserved when a person edits around it. `propose_from_document` reads a corrected .docx back and returns proposed edits, plus `editItems` in the shape edit_nodes takes. It PROPOSES and never writes; a vanished line is reported rather than deleted (a deliberate cut and an editing slip look identical in a Word file), and new text with no anchor is reported without a parent rather than filed by position. " +
      "AND IT SAYS WHEN A DOCUMENT HAS GONE OUT OF DATE: each produced file records the nodes it drew from and their wording at the time (read out of its own anchors, not declared), so `check_stale` reports per document — editing one lesson flags the files covering that lesson and nothing else. A file that records no sources is UNKNOWN, never current.",
  };
}

/*
 * Advertise the approver-only, read-only audit reader (#16), so
 * Claude can offer "want to review who changed what?" to an approver.
 * `available` mirrors the SAME readAudit gate the tool enforces (via
 * actions.canReadAudit → authorize(actor, "readAudit", ns)) — it cannot drift.
 */
export function auditSection(actions: Actions) {
  return {
    available: actions.canReadAudit,
    tool: "read_audit",
    note:
      "read_audit is a filtered, paginated, READ-ONLY view of the append-only audit log for THIS namespace, newest-first. APPROVERS ONLY (same tier as publish); curators / no-role are blocked and the blocked read is itself audited. It cannot alter, redact, or reorder any record. Namespace-scoped: to review another namespace, set_context to it (there is no namespace argument). Filters: actor, action, outcome (applied|blocked), nodeId, since/until. Modes: 'summary' (compact, no before/after — the default) and 'detail' (full before/after; also for a specific auditId). Pagination via limit (default 25, max 100) + an opaque cursor. Each call appends ONE lightweight 'read' event (actor + query + timestamp + count) — never a before/after — so 'who reviewed history' stays answerable. It is deliberately a reader, not analytics.",
  };
}

/*
 * The workspace's LIVE assets. This is where the open-reads
 * policy stops: anyone signed in may enter a workspace and read its published
 * curriculum, but the produced .docx, the generation history and the metered
 * translator are members-only. Both flags mirror the SAME authorize() calls
 * the tools enforce (actions.canReadDocuments / canWriteDocuments), so they
 * cannot drift.
 */
export function documentsSection(actions: Actions) {
  return {
    canRead: actions.canReadDocuments,
    canWrite: actions.canWriteDocuments,
    canApprove: actions.canApproveDocuments,
    canTranslate: actions.canTranslate,
    readTools: ["reconcile", "list_documents", "create_download_url", "get_document_text", "check_stale"],
    writeTools: ["create_upload_url", "create_media_upload_url", "log_generation", "record_document_content", "record_file_verdict", "drop_missing_file_records"],
    // Where a produced file stands. The two lists are the storage module's own,
    // so what is advertised here is what list_documents filters on and what
    // record_file_verdict accepts.
    fileStatus: {
      statuses: FILE_STATUSES,
      verdicts: FILE_VERDICTS,
      tool: "record_file_verdict",
      note:
        "Every recorded file has a status, read off its record and never set by hand except by a verdict. 'produced' = the file in use for its lesson, document and language, with no verdict yet. 'replaced' = a newer file of the same three was recorded (automatic). 'unfiled' = it records no documentId or no variant, so it is the current file of nothing and takes no verdict. 'approved' / 'changes_requested' = a person's verdict via record_file_verdict: sending back needs any role and a note, approving needs `canApprove` (approver). A verdict is tied to the exact bytes; new bytes under the same path return the file to 'produced'. list_documents reports `status` on every entry, filters with `status` / `current:true`, and counts with `statusCounts`.",
    },
    note:
      "The published CURRICULUM is open — no membership is needed to set_context into a workspace and read its graph (walk_graph, get_standards, find_node, namespace_stats, walk_document, get_graph_guide), matching the public KG explorer that already serves the same data. Its DOCUMENTS are not: signed URLs to produced .docx, the generation history, and the Gemini-backed `translate` all require a ROLE in this workspace (any role — curator is enough). The write tools additionally write LIVE with no draft and no undo, which is why they are held at membership rather than left open with the reads. reconcile only REPORTS — tracked, untracked, and `gone` (recorded files no longer in the bucket) — and changes nothing; the record of a gone file is removed by drop_missing_file_records, a confirmed write that cannot be taken back. A non-member gets a `phase:'unauthorized'` payload naming what they'd need, and the refusal is audited. Each of these tools takes an optional `context` and is gated against the namespace it NAMES, not the session's — so a role in one workspace can never authorize a write into another.",
  };
}

/*
 * Advertise the reusable-spec catalog (both scopes). `browse`
 * (list_catalog) is an ungated read; `canUse` (use_routine) COPIES an entry onto a
 * lesson, so it mirrors the SAME apply gate any draft edit enforces
 * (actions.canEditDraft → authorize(actor, "apply", ns)) and cannot drift.
 */
export function catalogSection(actions: Actions) {
  return {
    browse: true,
    canUse: actions.canEditDraft,
    canAdd: actions.canPublish,
    // Editing an entry IN PLACE (the write verbs' `catalog` argument). Gated by the
    // PUBLISH policy rather than the apply one, exactly like canAdd: a catalog write
    // applies AND publishes in the same step, so approver+ is what actually decides.
    canEditEntries: actions.canPublish,
    // Rendered from the routing module's own list, never a copy — a hand-kept array
    // here went stale twice (it missed the deletes in #178 and move_node in #200).
    editVerbs: CATALOG_WRITE_VERBS,
    scopes: { shared: SHARED_CATALOG_NAMESPACE, workspace: catalogNamespace(activeWorkspace()) },
    tools: ["list_catalog", "get_catalog_entry", "use_routine", "use_formatter", "use_rubric", "add_to_catalog", "duplicate_entry"],
    canDuplicate: actions.canPublish,
    resources: ["catalog://{scope}/{id}"],
    // How list_catalog is narrowed. The whole library in full is ~63 KB, so
    // `names` is the default and detail is asked for.
    listCatalog: {
      params: ["kind", "scope", "detail", "limit", "cursor"],
      details: ["names", "full"],
      defaultDetail: "names",
      defaults: { limit: 50 },
      maxLimit: 200,
    },
    // Where each kind of entry ATTACHES when applied — mirrors useRoutine / useFormatter / useRubric.
    applies: {
      routine: "Lesson, via usesRoutine",
      formatter: "TeachingLearningMaterial (the document), via hasPart",
      rubric: "TeachingLearningMaterial (the document), via hasPart",
    },
    note:
      "The catalog is a library of reusable instructional routines, formatters (house-style specs) and rubrics (evaluation grids), read across TWO scopes: the cross-tenant SHARED library and the active workspace's own. list_catalog browses both — each entry tagged scope (shared|workspace) + kind (routine|formatter|rubric) — an ungated read; get_catalog_entry reads ONE entry's FULL authored spec (the step/formatter Material content list_catalog only counts). The same full spec is also served as an MCP resource (catalog://{scope}/{id}) for clients with a resource browser; the tool exists so it works everywhere. use_routine / use_formatter APPLY an entry (from either scope) by COPYING it: the entry's whole subtree is cloned with fresh ids into the active subject's DRAFT, so the copy is independent and later edits to the library entry do not reach it. They attach differently — use_routine links a routine to a Lesson via usesRoutine; use_formatter relabels the copy to the document layer (Formatter/FormatterSpec) and hangs it under the document's TeachingLearningMaterial via hasPart (pass the TLM id, or a Course to resolve its TLM); use_rubric does the same one level deeper (Rubric/RubricSection/RubricCriterion), attaching the evaluation grid that evaluate_document then scores the produced document against. Formatting and evaluation are both properties of the DOCUMENT, not the curriculum, so neither rides a Course's usesRoutine edge. add_to_catalog is the write INVERSE: it clones a routine/formatter you authored in the active subject (an InstructionalRoutine + its steps/materials) INTO a catalog and PUBLISHES it live in one gated step — to your own workspace's library, or (super_admin only) the shared library or any workspace (omit targetWorkspace to get the choices). Because it publishes, it needs APPROVER+ in the destination workspace, or super_admin for the shared library (authorize(actor, 'publish', catalogNs) — the same policy publish_draft enforces, so it cannot drift). use_routine/use_formatter and add_to_catalog are all two-phase (dry-run returns diff + confirmationToken + a minted old→new id-map; confirm re-checks the token); the copies apply to the active draft, add_to_catalog applies-and-publishes the catalog. To CORRECT an entry already in a library (rather than file a new one), pass `catalog` to the generic write verbs — " + CATALOG_WRITE_VERBS.join(" / ") + " accept 'workspace', 'shared', or a workspace id and then write to that library instead of the active subject. delete_nodes with `catalog` is how an entry is RETIRED: name the entry id and its steps/Materials come along in the cascade — and it needs ADMIN in the destination workspace, one tier above the approver an ordinary catalog write needs, because it publishes immediately (no draft, no undo_last) on an entry other workspaces may be using. Its dry-run carries `irreversible:true` + a warning to read to the user, and the confirmed response carries `recovery` naming the audit record that holds the deleted subtree in full. It carries add_to_catalog's two differences: the destination gate (super_admin to cross into another workspace's or the shared library) and applies-and-publishes on confirm, so `catalog` must be re-sent on the confirm. Copies already made from an entry are independent and do NOT pick the correction up — fix those in the subject graph separately. Seed a catalog namespace to populate it; it lists [] until then.",
  };
}

/*
 * The generic read tools for exploring the graph. Both are
 * ungated reads; walk_graph's slot:"draft" mode is the one part that needs a
 * role, so `canWalkDraft` mirrors the SAME draft-read gate diff_draft enforces
 * (actions.canReadDraft) and cannot drift.
 */
export function discoverySection(actions: Actions) {
  return {
    tools: ["walk_graph", "walk_document", "walk_document_section", "find_node", "namespace_stats", "export_graph_view"],
    // Every namespace-scoped tool takes an optional per-call `context`, because
    // the active one belongs to the CONNECTION rather than to the caller. The
    // list is stated here rather than derived because the field is a schema
    // opt-in per tool; capabilities.test.ts pins the two against each other.
    perCallContext:
      "Every namespace-scoped tool takes an optional `context` ({workspace, grade, subject}) applying to THAT CALL ONLY, leaving the session's active context untouched: the graph reads (walk_graph / walk_document / walk_document_section / find_node / namespace_stats / get_standards / compose_section / check_document), the lexicon reads (get_terminology / translate), and every document tool (reconcile / list_documents / create_download_url / get_document_text / check_stale / create_upload_url / create_media_upload_url / log_generation / record_document_content / record_file_verdict / drop_missing_file_records). " +
      "The active context is per-CONNECTION, not per-caller — anything sharing the connection (a subagent, a parallel call) moves it under you. On a READ that surfaces as 'Start node not found' on ids that resolved a moment earlier. On a path-based DOCUMENT tool it is quieter and worse: a relPath is namespace-relative, so drift returns a valid signed URL to the wrong namespace, and an upload plus log_generation would write the file there LIVE with no draft and no undo. " +
      "So every document response echoes `namespace`, a download URL that resolved to nothing explains WHY (no such file here, versus wrong namespace entirely), and a write is authorized against the namespace it NAMES — a workspace you hold no role in is refused rather than misrouted. Pass `context` whenever you fan out or cannot be sure you are alone.",
    canWalkDraft: actions.canReadDraft,
    // Name → id resolution. It exists because a human never has an id to give
    // and this client renders no completion dropdown, so the SERVER resolves
    // what the expert types (self-serve-authoring.md, D9).
    findNode: {
      params: ["query", "queries", "labels", "limit", "slot", "context"],
      defaults: { limit: 10 },
      // `queries` resolves a whole list against ONE graph load; its `unresolved`
      // names every entry that did not land on exactly one node.
      batch: "pass `queries: string[]` instead of `query` — results are keyed by query string",
      // Several equally-good matches is normal (two Courses each hold a
      // "Chapitre 5"), so the answer is candidates, never a pick.
      ambiguity: "returns `ambiguous:true` + every match with its containment `path` — ask the user which, do not guess",
    },
    walkGraph: {
      params: ["fromId", "direction", "edgeTypes", "nodeTypes", "maxDepth", "includeEdges", "detail", "limit", "cursor", "slot", "context"],
      defaults: { limit: 50, maxDepth: 3 },
      maxLimit: 500,
      // Two independent overflow flags callers should branch on.
      pagination: "nextCursor + truncatedByLimit (more nodes remain) vs truncated (depth cap) vs truncatedBySize (byte budget trimmed the page — see hint)",
    },
    walkDocument: {
      params: ["tlmId", "limit", "cursor", "slot", "freshness", "context"],
      // How the curriculum-to-render was resolved from the TLM.
      scopes: ["sections", "course", "none"],
      // Every part can overflow, so each degrades in turn — most-reachable-elsewhere
      // first — and the section spine, which nothing else provides, pages instead.
      overflow: "self-bounded in tiers — `curriculum` degrades to { tooLarge, counts, message }, then `document` (both reachable via walk_document_section), then `sections` is trimmed to the byte budget with sectionsTruncated + nextCursor + spineNote; guide and scope always ride",
    },
    walkDocumentSection: {
      params: ["sectionId", "detail", "cursor", "include", "slot", "freshness", "context"],
      // Anchored on the DocumentSection — the document↔curriculum binding — so the
      // routines resolve nearest-wins document-first (documents.ts::resolveSectionRoutines).
      // The covered node is the one tier that returns several: a reading séance
      // follows one routine per démarche it names.
      routineResolution: "nearest-wins, document-first, returned as the list `routines` (section's own → EVERY routine the covered node itself links, ordered by its metadata.activities[].routines, each with the `activities` that follow it → the sections it is nested in, nearest first → owning TLM → covered curriculum's ancestry); only the covered tier yields more than one; [] when none applies",
      // Producing a document section by section otherwise re-receives its
      // document-level parts once per section.
      sourceFreshness:
        "`sourceFreshness` (on by default; `freshness:false` opts out) reports whether the documents already covering this material are out of date, because a production read is where that has to be asked — it was a separate call nobody was prompted to make, and a Guide once got composed against a pupil render five days behind the lesson. `stale` is a CONTENT comparison (the anchors the renderer wrote into the file vs the graph now); `unknown` means the file records no sources, and then `olderThanGraph` + `lastGraphEdit` fall back to asking the audit whether the graph moved after the file was written. Needs a role in the workspace, like every other document read.",
      include:
        "`include` (a subset of document/curriculum/routine/formatters/pictures; omit for all) drops the parts you already hold — the assembly guide, formatter stack, covered curriculum and the pictures attached to it are the SAME for every section of a document, so read it once with walk_document and then ask per section — except the routines when they come from the covered node (`resolvedFromScope:'covered'`, a reading fiche): those differ per section, so keep 'routine' in `include`. The `covers` ids and `formatterStackOrder` always ride; the section's own node rides in full on the first page and as its skeleton on a continuation page; `omitted` names what you left out, so a missing `routines` is never read as a section that has none (the part is still named 'routine' in `include`).",
      pagination:
        "Only the formatter stack pages. When it does not fit one response you get `formattersTruncated` + `nextCursor` + `stackNote`; a CONTINUATION page (fetched with `cursor`) carries ONLY the remaining formatters and is flagged `continued:true` — the section guide, document, routine and covered curriculum came on the first page, so re-sending them (a fixed pile bigger than the page budget) is skipped and the loop converges. The first page's own context is NOT paged, so on the fattest sections it alone exceeds the response cap and the read is refused with a remedy: pass detail:'skeleton' and/or include to shrink it.",
    },
    exportGraphView: {
      params: ["fromId", "maxDepth", "detail"],
      defaults: { maxDepth: 4, detail: false },
      maxDepth: 12,
      // A slice too big to fit the response cap comes back as { tooLarge, counts, message }.
      overflow: "self-bounded — oversized detailed slice auto-drops detail; a still-too-big slice returns { tooLarge, message }",
    },
    note:
      "walk_graph is the single generic traversal: a directional (out/in/both), edge- and label-filtered, PAGINATED BFS from any node — use it to discover the framework root, a course subtree, a standards spine, anything. It replaced get_course. Page with limit (default 50, max 500) + nextCursor; do not raise the limit to fit a big result. includeEdges defaults to FALSE — opt in only when you need the edges. `detail` chooses how much of each node rides: 'full' (default) is the whole property bag, 'skeleton' is identity + ordinal + kind with every authored-prose field dropped — the right choice for any STRUCTURAL question, because prose is where a page's bytes are (a ci/maths-paeem DocumentSection carries several KB of assemblyGuide, so a full page holds ~4 of them against a skeleton page's ~180). truncatedByLimit means more nodes remain on further pages; truncated means the depth cap hid deeper nodes; truncatedBySize means a response BYTE budget trimmed the page below `limit` (raising limit won't help — switch to detail:'skeleton', set includeEdges:false and narrow nodeTypes, then page via cursor; the `hint` field says so). slot:'published' (default) reads live; slot:'draft' inspects UNPUBLISHED staged edits (curator/approver only). walk_document is the document-side counterpart: given a TeachingLearningMaterial (TLM) root it returns that document's assemblyGuide, its Formatter/FormatterSpec rendering stack, its DocumentSection spine (in reading order, each section naming the `parent` it hangs under — sections nest), and the curriculum it renders (resolved by section spine or a TLM→covers→Course fallback — `scope` says which), so generation targets the document, not the raw curriculum. It self-bounds in tiers rather than refusing: the curriculum degrades first, then the TLM subtree (both readable per-section via walk_document_section), and the section spine — the one part nothing else provides — pages with `limit`/`cursor` instead of degrading. walk_document_section is the PER-PIECE generation entry, anchored on ONE DocumentSection — the node that already IS the document↔curriculum binding (it hangs under exactly one TLM and covers its curriculum), so it is the unit generation produces a document from, section by section: it returns the owning document, the curriculum the section renders, the routines that apply, as the list `routines` (nearest-wins, document-first — the section's own usesRoutine, else EVERY routine the covered node itself links, in the order its activities name them, else that of the sections it is nested in, else the owning TLM's, else the covered curriculum's ancestry, so a document-specific routine finally has a home), and the formatters (every stack on the section's own path: its own, its parent sections', and the TLM's doc-wide one). find_node turns a NAME into ids (« le chapitre 5 » → the matching nodes, accent- and case-insensitive, each with its containment path): it is how an id is obtained, so a user is never asked for one; when several match it says `ambiguous` and you ask which. namespace_stats is a cheap, argument-free orientation snapshot (node/edge counts, roots, draft state) — run it FIRST to see the shape of the graph before writing a walk; its `roots` (each with id + labels + description) surfaces the Course content roots AND the TLM document roots, so it replaced list_courses. export_graph_view returns a SELF-CONTAINED scoped slice (the containment subtree of a node) in the explorer's DisplayGraph shape — feed it to a self-contained HTML artifact to render the same interactive tree the live explorer shows; published slot only, self-bounded to the response cap.",
  };
}

/*
 * The subject profile as authored config (phase 2b). `canEdit`
 * mirrors the SAME apply gate any draft edit enforces (actions.canEditDraft →
 * authorize(actor, "apply", ns)) and cannot drift.
 */
export function profileSection(actions: Actions) {
  return {
    source: "store",
    editable: true,
    canEdit: actions.canEditDraft,
    tools: ["get_profile", "get_graph_guide", "edit_profile", "review_draft"],
    note:
      "The subject profile is a { core, guide } record: the machine `core` (config that drives parsing) plus an authored `guide` markdown the authoring/generating LLM reads to interpret and modify the graph (phase 2c — reads consume only the core; the guide never sits on the read hot path). It is AUTHORED DATA in the store's config cell: get_profile reads the record, get_graph_guide reads just the guide markdown (call it before you walk/edit the graph), and edit_profile replaces the record through the two-phase draft/publish loop — the core validated against its schema and the guide length-checked at authoring time, so a change needs no redeploy. It rides the SAME draft as curriculum edits — diff_draft/publish_draft surface a staged profile change as `profileDiff`. review_draft is a read-only pre-publish check that bundles the guide's coverage expectations with a subject-agnostic structural snapshot for the model to reason over.",
  };
}

/*
 * The mechanical wiring lint. `available` mirrors the SAME draft-read
 * gate check_draft enforces (actions.canReadDraft) when a draft is open; with no
 * draft it reads published and is open to anyone who can read.
 */
export function checksSection(actions: Actions) {
  return {
    tool: "check_draft",
    // The three checkers, and the line between them. Stated here because the
    // commonest mistake is to run one and believe the draft is checked.
    checkers: {
      check_draft: "WIRING — is it connected? Mechanical, subject-agnostic.",
      lint_content: "CONSISTENCY — do the authored statements contradict each other? A declared total against the sum of its parts, a cited id that resolves to nothing, declared values against the prose beside them. Pass `document` + `nodeId` and it also checks a COMPOSED PAGE against the formatter geometry that will lay it out.",
      review_draft: "COVERAGE — does it teach what the subject guide expects? A judgement the model makes, not the server.",
    },
    contentLint: {
      tool: "lint_content",
      rules: lintableRules().map((rule) => ({ id: rule.id, summary: rule.summary })),
      /*
       * The page rules, listed apart from the graph rules because they only run
       * when a caller SENDS a page. Listing them among `rules` would say they
       * ran; listing them among `pending` would say they cannot.
       */
      pageRules: {
        needs: "`document` (the block tree) + `nodeId` (the DocumentSection or TLM it is for)",
        rules: PAGE_RULES.map((rule) => ({ id: rule.id, summary: rule.summary })),
        why: "Each of these catches a page that renders SUCCESSFULLY and wrongly — an undefined style silently becomes body text, an unresolvable picture silently becomes the document's FIRST picture. No page count catches either, so run this before render_document.",
        geometryFrom: "the merged `render` bag of the formatter stack on `nodeId`'s own path, resolved by the server from the PUBLISHED slot. render_document resolves the DRAFT's, so with a draft open the two can differ — the response says which was used.",
        limits: "Every limit a page rule applies comes from the render bag, never from code: the subject's own thirty-odd control points stay in its GUIDE, where a curator changes them without a deploy.",
      },
      // What cannot run yet, so a caller does not assume everything is checked.
      pending: CONTENT_RULES.filter((rule) => rule.requires !== "graph").map((rule) => ({ id: rule.id, needs: rule.requires })),
      scopes: ["subject", "catalog", "all"],
      defaultScope: "all",
      suppression: "metadata.lintIgnore: [\"rule-id\"] on the node silences one rule there — data, so it needs no deploy; it reaches the page rules too, declared on the scope node",
    },
    availableOnDraft: actions.canReadDraft,
    // The rules, named so a caller can anticipate them. They are WIRING only —
    // "is this connected?" — never a judgment about what the subject teaches.
    rules: [
      "document-covers-nothing", "document-has-no-formatter",
      "section-covers-nothing", "section-outside-document",
      "routine-unused", "isolated-node",
    ],
    // The payload is English; the model relays it in the expert's working language.
    reportedIn: "the user's working language (payload is English)",
    note:
      "check_draft reports the MECHANICAL failures that are otherwise silent: a document covering no curriculum (it would generate empty), a document with no formatter, a section outside any document, a routine nothing uses, a node connected to nothing. Findings are French, each with a `fix`, and tagged `inThisDraft`. The same warnings ride publish_draft's dry-run as `checks`, scoped to the nodes the draft touched — they never block. Its sibling is review_draft, which judges COVERAGE from the guide's prose; the split is deliberate and check_draft must never grow a coverage rule.",
  };
}

/*
 * The in-product help surface (self-serve-authoring.md, phase 2).
 * All of it is authored TEXT — no gate to mirror — so this block advertises what
 * exists rather than what the caller may do.
 */
export function guidanceSection() {
  return {
    tools: ["start_here", "get_graph_guide"],
    prompts: ["creer-document", "appliquer-style", "creer-routine", "preparer-relecture"],
    // Every write response carries the steps that usually follow it.
    nextStepsOnWrites: true,
    language: "French",
    note:
      "start_here answers 'where am I and what should I do next' for a PERSON (this tool answers 'what is possible' for a machine): active context or the list to choose from, the caller's role in plain terms, whether a draft is open, the unfinished work, and suggested next moves — and it works before set_context. The connector also publishes named workflow PROMPTS a client can surface as a menu (créer un document, appliquer un style, créer une routine, préparer une relecture). Every write response carries `nextSteps`, the sequence that usually follows. Language rule for all of it: these payloads are English, but they are for a PERSON — relay them in the expert's own working language, the one this subject's curriculum and guide are written in (French for Senegal, English for the EIDU frameworks). Vocabulary rule: speak the expert's words — document, section, chapter, objective — never TLM/SFI/hasPart, and never ask a user for a node id (use find_node).",
  };
}
