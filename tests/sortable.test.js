import { describe, it, expect } from "vitest";
import { insertionIndex } from "../src/sortable.js";

describe("insertionIndex : où déposer l'élément glissé", () => {
  const mids = [50, 150, 250]; // milieux des AUTRES éléments, dans l'ordre
  it("avant le premier si le doigt est au-dessus de son milieu", () => { expect(insertionIndex(mids, 10)).toBe(0); });
  it("entre deux éléments", () => { expect(insertionIndex(mids, 100)).toBe(1); expect(insertionIndex(mids, 200)).toBe(2); });
  it("à la fin si le doigt est sous tous les milieux", () => { expect(insertionIndex(mids, 900)).toBe(3); });
  it("liste vide : position 0", () => { expect(insertionIndex([], 5)).toBe(0); });
});