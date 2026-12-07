/*
 * When does a passage use a lexicon term? Every case below is one the Wolof test
 * (scripts/eval-wolof.mjs) found in the live lexicon: matching runs of letters
 * handed the translator the wrong word, sentence after sentence.
 */
import { describe, it, expect } from "vitest";
import { mentionsTerm, lexiconSpellings } from "../match.js";

describe("mentionsTerm", () => {
  it("does not find a term inside another word", () => {
    expect(mentionsTerm("Aujourd'hui, nous allons apprendre.", "Jour")).toBe(false);
    expect(mentionsTerm("Regarde l'image.", "Mag")).toBe(false);
    expect(mentionsTerm("Chacun prend sa bille.", "Un")).toBe(false);
    expect(mentionsTerm("Il faut multiplier.", "Plier")).toBe(false);
  });

  it("finds a term as a word, after an apostrophe, and with a plural or feminine ending", () => {
    expect(mentionsTerm("Chaque jour, on compte.", "Jour")).toBe(true);
    expect(mentionsTerm("Prends l'objet.", "Objet")).toBe(true);
    expect(mentionsTerm("Range les objets.", "Objet")).toBe(true);
    expect(mentionsTerm("La corde est grande.", "Grand")).toBe(true);
  });

  it("does not stretch a term into a longer word", () => {
    expect(mentionsTerm("Une longue journée.", "Jour")).toBe(false);
  });

  it("reads Wolof with a short suffix and without its accents", () => {
    expect(mentionsTerm("Bindleen mboolem kereyoŋ yi.", "mboole")).toBe(true);
    expect(mentionsTerm("Tey, lan lanu jang ?", "jàng")).toBe(true);
  });
});

describe("lexiconSpellings", () => {
  it("reads the lexicon's notation: class markers, alternatives, glosses", () => {
    expect(lexiconSpellings("Lim b-")).toEqual(["Lim"]);
    expect(lexiconSpellings("Ci kaw / kow")).toEqual(["Ci kaw", "kow"]);
    expect(lexiconSpellings("Grand (être -)")).toEqual(["Grand"]);
  });

  it("lets a marked term match the plain word the experts write", () => {
    expect(mentionsTerm("Bindleen lim bi ci seen arduwaas.", "Lim b-")).toBe(true);
  });
});
