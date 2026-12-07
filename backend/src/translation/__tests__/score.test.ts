/*
 * The two measures the Wolof test reports: chrF (how close a translation is to the
 * expert's, letter by letter) and glossary agreement (did the expert use the word
 * our lexicon fixes). Pure functions, no translator involved.
 */
import { describe, it, expect } from "vitest";
import { chrf, chrfStats, addChrfStats, chrfFromStats, glossaryAgreement } from "../score.js";

describe("chrf", () => {
  it("gives 100 to the expert's own sentence", () => {
    expect(chrf("Tey, lan lanu jàng ?", "Tey, lan lanu jàng ?")).toBeCloseTo(100);
  });

  it("gives 0 when no letter is shared", () => {
    expect(chrf("xyz", "abc")).toBe(0);
  });

  it("ignores spacing, which differs between writers more than wording does", () => {
    expect(chrf("ci kow", "cikow")).toBeCloseTo(100);
  });

  it("gives a near miss most of the credit — the reason to count letters, not words", () => {
    const nearMiss = chrf("mboole kereyoŋ yi", "mboolem kereyoŋ yi");
    const wrongWord = chrf("ensemble des crayons", "mboolem kereyoŋ yi");
    expect(nearMiss).toBeGreaterThan(60);
    expect(wrongWord).toBeLessThan(30);
  });

  it("does not punish a short answer for having no six-letter runs", () => {
    expect(chrf("5.", "5.")).toBeCloseTo(100);
  });

  it("scores a corpus from summed counts, not by averaging sentence scores", () => {
    const total = addChrfStats(chrfStats("Tontu li : 5.", "Tontu li : 5."), chrfStats("xyz", "Bindal araf wi."));
    const score = chrfFromStats(total);
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(100);
  });
});

describe("glossaryAgreement", () => {
  const terms = [
    { francais: "ensemble", wolof: "mboole" },
    { francais: "signe", wolof: "tomb" },
  ];

  it("separates the terms the expert used from the ones they wrote differently", () => {
    const result = glossaryAgreement(terms, "Ban nataal moo am mboole màngo ? Tontu li : màndarga O .");
    expect(result.followed.map((t) => t.francais)).toEqual(["ensemble"]);
    expect(result.departed.map((t) => t.francais)).toEqual(["signe"]);
  });

  it("does not count a missing accent as a departure", () => {
    const result = glossaryAgreement([{ francais: "apprendre", wolof: "jàng" }], "Tey, lan lanu jang ?");
    expect(result.departed).toEqual([]);
  });

  it("matches a term at the start of a word only, so « mag » is not found inside « jàmmag »", () => {
    expect(glossaryAgreement([{ francais: "grand", wolof: "mag" }], "Bal bi moo gën a mag.").followed).toHaveLength(1);
    expect(glossaryAgreement([{ francais: "grand", wolof: "mag" }], "Jàmmag la.").followed).toHaveLength(0);
  });
});
