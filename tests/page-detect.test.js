import { describe, it, expect } from "vitest";
import { detectPage } from "../src/page-detect.js";

// Image synthétique : bureau (couleur + bruit + dégradé d'ombre) et feuille blanche en quadrilatère, avec des lignes de texte.
function scene({ w = 400, h = 300, quad, desk = [110, 80, 55], paper = [235, 232, 225], shadow = 0, text = true, seed = 7 }) {
  let s = seed; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x, y) => { // point dans le quadrilatère convexe (même signe des produits vectoriels)
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = quad[i], b = quad[(i + 1) % 4], cr = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      if (cr !== 0) { if (sign === 0) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) return false; }
    }
    return true;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, n = (rnd() - 0.5) * 14, g = 1 - shadow * (x / w);
    let c = quad && inside(x, y) ? paper : desk;
    if (quad && text && inside(x, y) && (y % 14 < 3) && ((x * 7 + y) % 23 < 17)) c = [40, 40, 50]; // lignes d'écriture
    data[i] = Math.min(255, Math.max(0, c[0] * g + n)); data[i + 1] = Math.min(255, Math.max(0, c[1] * g + n)); data[i + 2] = Math.min(255, Math.max(0, c[2] * g + n)); data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}
const near = (got, want, tol) => got.forEach((p, i) => { expect(Math.hypot(p.x - want[i].x, p.y - want[i].y)).toBeLessThan(tol); });
const Q = (pts) => pts.map(([x, y]) => ({ x, y }));

describe("detectPage", () => {
  it("retrouve une feuille légèrement penchée sur un bureau, coins dans l'ordre haut-gauche, haut-droit, bas-droit, bas-gauche", () => {
    const quad = Q([[60, 40], [330, 55], [340, 265], [50, 250]]);
    const c = detectPage(scene({ quad }));
    expect(c).not.toBeNull(); expect(c).toHaveLength(4);
    near(c, quad, 14);
  });
  it("fonctionne avec une feuille tournée d'environ 20°", () => {
    const quad = Q([[110, 30], [360, 110], [290, 280], [40, 200]]);
    near(detectPage(scene({ quad })), quad, 16);
  });
  it("fonctionne sur un bureau sombre avec une ombre qui assombrit un côté", () => {
    const quad = Q([[50, 35], [340, 40], [345, 270], [45, 265]]);
    near(detectPage(scene({ quad, desk: [35, 35, 40], shadow: 0.3 })), quad, 16);
  });
  it("une page qui remplit toute la photo donne les quatre coins de l'image", () => {
    const w = 400, h = 300, quad = Q([[0, 0], [w, 0], [w, h], [0, h]]);
    const c = detectPage(scene({ quad }));
    near(c, quad, 10);
  });
  it("aucune feuille (fond uni) : renvoie null plutôt qu'un cadre au hasard", () => {
    expect(detectPage(scene({ quad: null }))).toBeNull();
  });
  it("trop petit (un coin de feuille, un objet) : null", () => {
    expect(detectPage(scene({ quad: Q([[20, 20], [90, 22], [88, 70], [22, 68]]) }))).toBeNull();
  });
  it("une image de taille quelconque est acceptée et les coordonnées sont celles de l'image d'entrée", () => {
    const quad = Q([[120, 80], [660, 100], [680, 530], [100, 510]]);
    near(detectPage(scene({ w: 800, h: 600, quad })), quad, 28);
  });
});