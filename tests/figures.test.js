import { describe, it, expect } from "vitest";
import { boxToPixels, parseFigureBlock } from "../src/figures.js";

describe("boxToPixels", () => {
  it("convertit [ymin, xmin, ymax, xmax] (0-1000) en pixels, dans le bon ordre", () => {
    // image 1000 x 2000 : x = xmin/1000*1000, y = ymin/1000*2000
    expect(boxToPixels([100, 200, 500, 800], 1000, 2000, 0)).toEqual({ x: 200, y: 200, w: 600, h: 800 });
  });

  it("ajoute une marge proportionnelle à la taille de la boîte", () => {
    const r = boxToPixels([400, 400, 600, 600], 1000, 1000, 0.1); // boîte 200x200, marge 20 px
    expect(r).toEqual({ x: 380, y: 380, w: 240, h: 240 });
  });

  it("ne sort jamais de l'image", () => {
    expect(boxToPixels([0, 0, 1000, 1000], 800, 600, 0.2)).toEqual({ x: 0, y: 0, w: 800, h: 600 });
    const r = boxToPixels([900, 900, 1000, 1000], 1000, 1000, 0.5);
    expect(r.x + r.w).toBeLessThanOrEqual(1000);
    expect(r.y + r.h).toBeLessThanOrEqual(1000);
  });

  it("tolère un léger dépassement (le modèle déborde parfois de quelques unités)", () => {
    expect(boxToPixels([-5, -3, 504, 1004], 1000, 1000, 0)).toEqual({ x: 0, y: 0, w: 1000, h: 504 });
  });

  it("rejette les boîtes invalides", () => {
    const bad = [null, undefined, "x", [], [1, 2, 3], [1, 2, 3, "a"], [0, 0, NaN, 10],
      [500, 100, 400, 800],   // ymax < ymin
      [100, 800, 500, 200],   // xmax < xmin
      [100, 100, 100, 800],   // hauteur nulle
      [0, 0, 5000, 5000],     // très hors échelle : probablement des pixels, pas du 0-1000
      [-900, 0, 100, 100]];
    bad.forEach(b => expect(boxToPixels(b, 1000, 1000, 0.02), JSON.stringify(b)).toBeNull());
  });

  it("rejette une boîte minuscule (bruit)", () => {
    expect(boxToPixels([500, 500, 505, 505], 1000, 1000, 0)).toBeNull();
  });

  it("renvoie des entiers", () => {
    const r = boxToPixels([123, 321, 777, 888], 1234, 987, 0.03);
    Object.values(r).forEach(v => expect(Number.isInteger(v)).toBe(true));
  });
});

describe("parseFigureBlock", () => {
  it("lit la boîte, la légende et les libellés positionnés", () => {
    const f = parseFigureBlock(JSON.stringify({
      box_2d: [100, 200, 500, 800], caption: "Tube de flamme",
      labels: [{ text: "burned gas", box_2d: [150, 500, 250, 700] }],
    }));
    expect(f.box).toEqual([100, 200, 500, 800]);
    expect(f.caption).toBe("Tube de flamme");
    expect(f.labels).toEqual([{ text: "burned gas", box: [150, 500, 250, 700] }]);
  });

  it("renvoie null pour un JSON invalide (le bloc sera affiché tel quel)", () => {
    expect(parseFigureBlock("{pas du json")).toBeNull();
    expect(parseFigureBlock("42")).toBeNull();
    expect(parseFigureBlock("null")).toBeNull();
  });

  it("garde la figure sans boîte si celle-ci est absente ou invalide", () => {
    expect(parseFigureBlock('{"caption":"c"}').box).toBeNull();
    expect(parseFigureBlock('{"box_2d":[5,5,1,1],"caption":"c"}').box).toBeNull();
  });

  it("ignore les libellés sans texte et garde ceux dont la boîte est invalide, sans boîte", () => {
    const f = parseFigureBlock(JSON.stringify({ box_2d: [0, 0, 500, 500], labels: [
      { text: "" }, { box_2d: [1, 2, 3, 4] }, { text: "ok", box_2d: [9, 9, 1, 1] }, { text: "bon", box_2d: [10, 10, 60, 90] },
    ] }));
    expect(f.labels).toEqual([{ text: "ok", box: null }, { text: "bon", box: [10, 10, 60, 90] }]);
  });

  it("limite le nombre de libellés (réponse du modèle non fiable)", () => {
    const labels = Array.from({ length: 1000 }, (_, i) => ({ text: `l${i}`, box_2d: [0, 0, 10, 10] }));
    expect(parseFigureBlock(JSON.stringify({ box_2d: [0, 0, 500, 500], labels })).labels.length).toBeLessThanOrEqual(200);
  });

  it("limite la longueur des textes", () => {
    const f = parseFigureBlock(JSON.stringify({ box_2d: [0, 0, 500, 500], caption: "x".repeat(5000) }));
    expect(f.caption.length).toBeLessThanOrEqual(300);
  });
});
