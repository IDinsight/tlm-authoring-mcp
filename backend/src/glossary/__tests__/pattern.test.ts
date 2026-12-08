/*
 * Sentence patterns: a frame with [slots], matched against a passage by its
 * fixed words, in order, as whole words. The frames here are the CI maths
 * guide's own — the one the experts wrote ~70 times.
 */
import { describe, it, expect } from "vitest";
import { frameProblem, patternFragments, usesPattern } from "../pattern.js";

const WRITE_THE_SIGN = "Écris le signe [de l'objet] qui [condition]. Réponse : le signe [X/O/–].";

describe("patternFragments", () => {
  it("keeps the fixed words, drops the slots and the punctuation at their edges", () => {
    expect(patternFragments(WRITE_THE_SIGN)).toEqual(["ecris le signe", "qui", "reponse : le signe"]);
  });
});

describe("usesPattern", () => {
  it("matches a sentence that fills the slots", () => {
    expect(usesPattern("Écris le signe de l’animal qui n’appartient pas à l’ensemble. Réponse : le signe X .", WRITE_THE_SIGN)).toBe(true);
  });

  it("ignores accents, case and the shape of the apostrophe", () => {
    expect(usesPattern("ECRIS LE SIGNE DU PANIER QUI EST VIDE. REPONSE : LE SIGNE O", WRITE_THE_SIGN)).toBe(true);
  });

  it("needs every fixed piece, in order", () => {
    expect(usesPattern("Écris le signe du panier vide.", WRITE_THE_SIGN)).toBe(false);
    expect(usesPattern("Réponse : le signe X. Écris le signe du panier qui est vide.", WRITE_THE_SIGN)).toBe(false);
  });

  it("matches fixed words as words, not as letters inside other words", () => {
    // « qui » must not be found inside « équipe ».
    expect(usesPattern("Écris le signe de l'équipe. Réponse : le signe X", WRITE_THE_SIGN)).toBe(false);
  });

  it("matches a Wolof frame the same way", () => {
    const frame = "Bindal màndarga [nataal bi] [li mu wone]. Tontu li : màndarga [X/O/–].";
    expect(usesPattern("Bindal màndarga mala mi bokkul ci mboole mi. Tontu li : màndarga X .", frame)).toBe(true);
  });
});

describe("frameProblem", () => {
  it("accepts a frame with a slot and enough fixed words", () => {
    expect(frameProblem(WRITE_THE_SIGN)).toBeNull();
  });

  it("refuses a frame with no slot — that is a phrase, i.e. a term", () => {
    expect(frameProblem("Écris le signe.")).toMatch(/no \[slot\]/);
  });

  it("refuses a frame that is almost all slots, which would match anything", () => {
    expect(frameProblem("[A] et [B]")).toMatch(/fewer than/);
  });
});
