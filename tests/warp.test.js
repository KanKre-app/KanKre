import { describe, it, expect } from "vitest";
import { outputSize, unitSquareToQuad, isConvexQuad, warpPerspective } from "../src/warp.js";

const rect = (w, h) => [{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }];

function gradient(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    data[o] = x; data[o + 1] = y; data[o + 2] = 0; data[o + 3] = 255;
  }
  return { data, width: w, height: h };
}

describe("warp", () => {
  it("mappe les coins du carré unité sur les coins du quadrilatère (cas perspective)", () => {
    const q = [{ x: 10, y: 5 }, { x: 90, y: 15 }, { x: 80, y: 95 }, { x: 0, y: 70 }];
    const m = unitSquareToQuad(q);
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
      const p = m(u, v);
      expect(p.x).toBeCloseTo(q[i].x, 6);
      expect(p.y).toBeCloseTo(q[i].y, 6);
    });
  });

  it("recadrer l'image entière reproduit l'image (identité)", () => {
    const src = gradient(40, 60);
    const out = warpPerspective(src, rect(40, 60), 40, 60);
    for (const [x, y] of [[0, 0], [39, 59], [20, 30], [5, 50]]) {
      const o = (y * 40 + x) * 4;
      expect(out.data[o]).toBe(x);
      expect(out.data[o + 1]).toBe(y);
    }
  });

  it("extrait une sous-région : le coin haut-gauche de la sortie vient du coin choisi", () => {
    const src = gradient(100, 100);
    const sub = [{ x: 20, y: 30 }, { x: 70, y: 30 }, { x: 70, y: 80 }, { x: 20, y: 80 }];
    const out = warpPerspective(src, sub, 51, 51);
    expect(out.data[0]).toBe(20);
    expect(out.data[1]).toBe(30);
    const last = (50 * 51 + 50) * 4;
    expect(out.data[last]).toBe(70);
    expect(out.data[last + 1]).toBe(80);
  });

  it("plafonne la taille de sortie sans agrandir", () => {
    expect(outputSize(rect(4001, 6001), 2000).h).toBe(2000);
    expect(outputSize(rect(101, 201), 2000)).toEqual({ w: 100, h: 200 });
  });

  it("détecte un quadrilatère croisé ou plat", () => {
    expect(isConvexQuad(rect(10, 10))).toBe(true);
    const bowtie = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(isConvexQuad(bowtie)).toBe(false);
    const flat = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }];
    expect(isConvexQuad(flat)).toBe(false);
  });
});
