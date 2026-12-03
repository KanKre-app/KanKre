// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { findTextCollisions, estimateSvgTextBoxes, coverageScore } from "../src/quality.js";

const mask = (w, h, on) => {
  const data = new Uint8Array(w * h);
  on.forEach(([x, y]) => { data[y * w + x] = 1; });
  return { data, width: w, height: h };
};
const hline = (y, x0, x1) => Array.from({ length: x1 - x0 + 1 }, (_, i) => [x0 + i, y]);

describe("findTextCollisions", () => {
  it("signale deux libellés qui se chevauchent", () => {
    const hits = findTextCollisions([
      { text: "Detonation", x: 0, y: 0, w: 60, h: 12 },
      { text: "Deflagration", x: 30, y: 2, w: 66, h: 12 },
    ]);
    expect(hits).toHaveLength(1);
    expect(hits[0].a).toBe("Detonation");
    expect(hits[0].b).toBe("Deflagration");
    expect(hits[0].ratio).toBeGreaterThan(0.4);
  });

  it("ne signale rien pour des libellés séparés", () => {
    expect(findTextCollisions([
      { text: "a", x: 0, y: 0, w: 40, h: 12 },
      { text: "b", x: 50, y: 0, w: 40, h: 12 },
      { text: "c", x: 0, y: 30, w: 40, h: 12 },
    ])).toEqual([]);
  });

  it("ignore un simple effleurement sous le seuil", () => {
    expect(findTextCollisions([
      { text: "a", x: 0, y: 0, w: 40, h: 12 },
      { text: "b", x: 39, y: 0, w: 40, h: 12 },
    ])).toEqual([]);
  });

  it("signale un libellé entièrement contenu dans un autre (ratio 1)", () => {
    const hits = findTextCollisions([
      { text: "grand", x: 0, y: 0, w: 100, h: 40 },
      { text: "petit", x: 10, y: 10, w: 20, h: 10 },
    ]);
    expect(hits[0].ratio).toBe(1);
  });
});

describe("estimateSvgTextBoxes", () => {
  it("estime la boîte de chaque <text>, en tenant compte de l'ancrage au milieu", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text x="100" y="50" font-size="10" text-anchor="middle">abcd</text></svg>';
    const [b] = estimateSvgTextBoxes(svg);
    expect(b.text).toBe("abcd");
    expect(b.x + b.w / 2).toBeCloseTo(100, 5); // centrée sur x
    expect(b.h).toBeCloseTo(10, 5);
  });

  it("repère le défaut observé : deux libellés au même endroit se chevauchent", () => {
    // Reproduit le défaut constaté sur iPhone : les deux mots reçoivent presque la même position.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150">
      <text x="150" y="130" font-size="12" text-anchor="middle">Detonation</text>
      <text x="170" y="130" font-size="12" text-anchor="middle">Deflagration</text>
      <text x="170" y="145" font-size="14" text-anchor="middle">flame front</text></svg>`;
    const hits = findTextCollisions(estimateSvgTextBoxes(svg));
    expect(hits.length).toBeGreaterThanOrEqual(1);
  });

  it("ne signale rien sur un schéma bien espacé", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150">
      <text x="60" y="130" font-size="12" text-anchor="middle">Detonation</text>
      <text x="300" y="130" font-size="12" text-anchor="middle">Deflagration</text>
      <text x="180" y="145" font-size="14" text-anchor="middle">flame front</text></svg>`;
    expect(findTextCollisions(estimateSvgTextBoxes(svg))).toEqual([]);
  });

  it("renvoie une liste vide pour un SVG invalide", () => {
    expect(estimateSvgTextBoxes("<svg><text")).toEqual([]);
  });
});

describe("coverageScore", () => {
  it("donne 1 / 1 quand le SVG redessine exactement l'encre", () => {
    const ink = mask(40, 20, hline(10, 5, 35));
    const s = coverageScore(ink, mask(40, 20, hline(10, 5, 35)));
    expect(s.recall).toBe(1);
    expect(s.precision).toBe(1);
  });

  it("tolère un décalage d'un pixel (le trait lissé n'est jamais au pixel près)", () => {
    const ink = mask(40, 20, hline(10, 5, 35));
    const s = coverageScore(ink, mask(40, 20, hline(11, 5, 35)), 2);
    expect(s.recall).toBe(1);
    expect(s.precision).toBe(1);
  });

  it("mesure l'encre oubliée : la moitié du trait manque -> rappel ~0,5", () => {
    const ink = mask(60, 20, hline(10, 0, 59));
    const s = coverageScore(ink, mask(60, 20, hline(10, 0, 29)), 1);
    expect(s.recall).toBeGreaterThan(0.45);
    expect(s.recall).toBeLessThan(0.6);
    expect(s.precision).toBe(1);
  });

  it("mesure les traits inventés : un trait sans encre en face baisse la précision", () => {
    const ink = mask(40, 30, hline(5, 5, 35));
    const s = coverageScore(ink, mask(40, 30, [...hline(5, 5, 35), ...hline(25, 5, 35)]), 1);
    expect(s.recall).toBe(1);
    expect(s.precision).toBeCloseTo(0.5, 1);
  });

  it("donne 0 de rappel si le SVG est vide alors qu'il y a de l'encre", () => {
    const s = coverageScore(mask(20, 20, hline(10, 2, 17)), mask(20, 20, []));
    expect(s.recall).toBe(0);
    expect(s.f1).toBe(0);
  });

  it("refuse deux masques de tailles différentes", () => {
    expect(() => coverageScore(mask(10, 10, []), mask(12, 10, []))).toThrow(/taille/i);
  });
});
