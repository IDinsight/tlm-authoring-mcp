/*
 * Module: server · glossary read resolver (app layer)
 *
 * The single place the read tools (get_terminology, translate) get their
 * effective term list. It resolves the active workspace's published lexicon from
 * the store, narrowed to the active subject/grade; when that namespace doesn't
 * exist yet it falls back to the on-disk terminology.json — so the store can be
 * populated without a flag day and nothing breaks mid-rollout.
 *
 * Both sources are flattened to one `TermResult` shape that keeps the legacy
 * francais/wolof fields (so existing callers are unaffected) while also carrying
 * the full language-keyed `renderings` map for the general case.
 *
 * Lives in the app layer because it composes two services (glossary + the
 * curriculum terminology fallback) with the active context.
 */
import { activeWorkspace, getActiveContext } from "../context/index.js";
import { noAccents } from "../utils/index.js";
import { readGlossaryEntries, entryApplies, glossaryNamespace, mentionsTerm, usesPattern, type EntryKind, type LexiconEntry, type Renderings } from "../glossary/index.js";
import type { GlossaryTerm, SentencePattern } from "../translation/index.js";

// Legacy-compatible term shape plus the general renderings map.
export type TermResult = {
  kind: EntryKind;
  francais: string;
  wolof: string | null;
  exemple: string | null;
  section: string | null;
  renderings: Renderings;
};

function fromStoredEntry(entry: LexiconEntry): TermResult {
  return {
    kind: entry.kind ?? "term",
    francais: entry.renderings.fr ?? "",
    wolof: entry.renderings.wo ?? null,
    exemple: entry.example ?? null,
    section: entry.tags?.[0] ?? null,
    renderings: entry.renderings,
  };
}

/*
 * The term list in effect for the active context, from the workspace's stored
 * lexicon — narrowed to the entries that apply to this subject/grade.
 *
 * There used to be a fallback here to an on-disk terminology.json, so the store
 * could be populated without a flag day. That migration is done (senegal's
 * `_glossary` namespace is live), and the fallback was worse than nothing once
 * it stopped being needed: a workspace whose lexicon failed to load would
 * quietly serve a frozen snapshot instead of reporting an empty glossary, and
 * `translate` would ground on wording nobody had maintained in months. An empty
 * list is the honest answer.
 */
export async function effectiveTerms(): Promise<TermResult[]> {
  const stored = await readGlossaryEntries(glossaryNamespace(activeWorkspace()));
  const ctx = getActiveContext();
  return stored
    .filter((entry) => entryApplies(entry, { subject: ctx?.subject, grade: ctx?.grade }))
    .map(fromStoredEntry);
}

const renderingValues = (term: TermResult): string[] => Object.values(term.renderings);

// Look up a single term: keep entries whose any rendering CONTAINS the query
// (the substring behaviour the old searchTerminology had, generalized).
export function filterByQuery(terms: TermResult[], query: string, limit: number): TermResult[] {
  const needle = noAccents(query);
  return terms.filter((term) => renderingValues(term).some((v) => noAccents(v).includes(needle))).slice(0, limit);
}

/*
 * Look several terms up against one read of the lexicon, keyed by the term as
 * sent, and name the ones with no entry. A lesson's objects were twelve calls
 * (chèvre, tache, calebasse…), nine of them empty — and the empties ARE the
 * finding a terminology check reports, so they come back as a list.
 */
export function lookupTerms(terms: TermResult[], queries: string[], limit: number): { results: Record<string, TermResult[]>; missing: string[] } {
  const results = Object.fromEntries(queries.map((query) => [query, filterByQuery(terms, query, limit)]));
  const missing = queries.filter((query) => results[query].length === 0);
  return { results, missing };
}

// Build a term bank for a passage: keep TERMS whose any rendering is USED in it,
// as a word (glossary/match.ts says why not as a run of letters). Patterns are
// left out: a frame's brackets are not words, and patternsByText matches them.
export function filterByText(terms: TermResult[], text: string, limit: number): TermResult[] {
  return terms
    .filter((term) => term.kind !== "pattern")
    .filter((term) => renderingValues(term).some((value) => mentionsTerm(text, value)))
    .slice(0, limit);
}

// The sentence patterns a passage follows: every fixed word of a frame, in order.
// Either language's frame counts, so a Wolof passage going to French is matched
// on the Wolof frame.
export function patternsByText(terms: TermResult[], text: string, limit: number): TermResult[] {
  return terms
    .filter((term) => term.kind === "pattern" && term.wolof)
    .filter((term) => renderingValues(term).some((frame) => usesPattern(text, frame)))
    .slice(0, limit);
}

// How many of each the translator is handed for one passage. A passage is a line
// or two, so more than a handful of patterns would mean they were matching on
// almost nothing.
export const TERMS_PER_PASSAGE = 40;
export const PATTERNS_PER_PASSAGE = 5;

/*
 * Everything the translator is grounded in for one passage: its terms and its
 * sentence patterns. The `translate` tool, render_document's translateInto and
 * the Wolof test all ground through here, so the three cannot drift apart —
 * the test only means something if it grounds the way production does.
 */
export function groundingFor(terms: TermResult[], text: string): { glossary: GlossaryTerm[]; patterns: SentencePattern[] } {
  return {
    glossary: filterByText(terms, text, TERMS_PER_PASSAGE).map(({ francais, wolof }) => ({ francais, wolof })),
    patterns: patternsByText(terms, text, PATTERNS_PER_PASSAGE).map(asSentencePattern),
  };
}

// The patterns in force for a subject, for a model writing Wolof itself.
export function sentencePatterns(terms: TermResult[]): SentencePattern[] {
  return terms.filter((term) => term.kind === "pattern" && term.wolof).map(asSentencePattern);
}

function asSentencePattern(term: TermResult): SentencePattern {
  return { francais: term.francais, wolof: term.wolof ?? "", ...(term.exemple ? { example: term.exemple } : {}) };
}
