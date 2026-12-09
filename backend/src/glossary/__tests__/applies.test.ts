/*
 * Which lexicon entries a graph gets. A graph whose subject is a variant of
 * another ("maths-paeem", "reading-wolof") still gets the terms narrowed to its
 * family, so renaming the PAEEM maths graph did not take its maths terms away.
 */
import { describe, it, expect } from "vitest";
import { entryApplies } from "../read.js";
import type { LexiconEntry } from "../model.js";

const term = (narrowing: Partial<LexiconEntry>): LexiconEntry => ({ id: "t", renderings: { fr: "compter", wo: "waññ" }, ...narrowing });

describe("entryApplies", () => {
  it("applies a term with no narrowing everywhere", () => {
    expect(entryApplies(term({}), { subject: "reading", grade: "cp" })).toBe(true);
  });

  it("applies a term narrowed to a subject only in that subject", () => {
    expect(entryApplies(term({ subject: "maths" }), { subject: "maths" })).toBe(true);
    expect(entryApplies(term({ subject: "maths" }), { subject: "reading" })).toBe(false);
  });

  it("applies a term narrowed to a subject in every variant of it", () => {
    expect(entryApplies(term({ subject: "maths" }), { subject: "maths-paeem" })).toBe(true);
    expect(entryApplies(term({ subject: "reading" }), { subject: "reading-wolof" })).toBe(true);
  });

  it("keeps a term narrowed to one variant out of the others and out of the family", () => {
    expect(entryApplies(term({ subject: "maths-paeem" }), { subject: "maths-paeem" })).toBe(true);
    expect(entryApplies(term({ subject: "maths-paeem" }), { subject: "maths" })).toBe(false);
    expect(entryApplies(term({ subject: "reading-wolof" }), { subject: "reading-pulaar" })).toBe(false);
  });

  it("does not let a family prefix match a different subject", () => {
    expect(entryApplies(term({ subject: "math" }), { subject: "maths-paeem" })).toBe(false);
  });

  it("still narrows by grade", () => {
    expect(entryApplies(term({ subject: "maths", grade: "ci" }), { subject: "maths-paeem", grade: "cp" })).toBe(false);
  });
});
