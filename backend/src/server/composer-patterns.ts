/*
 * Module: server · the sentence patterns a composer writes Wolof with
 *
 * A document whose formatter prints Wolof can get its Wolof two ways: the
 * composing model writes the Wolof lines itself, or it writes French and
 * render_document derives the Wolof by translation (translateInto). The
 * translator is handed the lexicon's sentence patterns line by line
 * (glossary-read.ts::groundingFor). This module hands the SAME patterns to the
 * composer, on the section read it composes from, so a lesson written in Wolof
 * from the start follows the experts' frames as closely as a translated one.
 *
 * It says nothing on a document that prints no Wolof, and nothing in a subject
 * with no patterns: an empty list would read as "the experts have no frames",
 * which is not what either case means.
 */
import { formatterStackFor } from "../curriculum/index.js";
import { resolveRenderSpec } from "../render/index.js";
import { effectiveTerms, sentencePatterns } from "./glossary-read.js";
import type { SentencePattern } from "../translation/index.js";
import type { CurriculumModel } from "../types.js";

const WOLOF = "wo";

export type ComposerPatterns = { note: string; patterns: SentencePattern[] };

const NOTE =
  "This document prints Wolof, and these are the frames the curriculum's experts use for its recurring sentences " +
  "(the lexicon's entries of kind 'pattern'). When you write a Wolof line that says what a French frame says, " +
  "write it with the matching Wolof frame, filling each [bracketed] slot from the line; keep the line's own meaning " +
  "where it departs from the frame. Terms still come from get_terminology. A line you leave in French and derive " +
  "with render_document's translateInto is translated with these same patterns.";

// Does the merged formatter stack for this node lay out a Wolof variant?
function printsWolof(model: CurriculumModel, nodeId: string): boolean {
  const stack = formatterStackFor(model, nodeId);
  if (!stack) return false;
  const resolved = resolveRenderSpec(stack);
  if (!resolved.ok) return false;
  return (resolved.spec.language?.variants ?? []).some((variant) => variant.lang === WOLOF);
}

/** The patterns to compose a section with, or undefined when there is nothing to say. */
export async function patternsForComposing(model: CurriculumModel, nodeId: string): Promise<ComposerPatterns | undefined> {
  if (!printsWolof(model, nodeId)) return undefined;
  const patterns = sentencePatterns(await effectiveTerms());
  if (patterns.length === 0) return undefined;
  return { note: NOTE, patterns };
}
