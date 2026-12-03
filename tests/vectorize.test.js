import { describe, it, expect } from "vitest";
import {
  workSize, WORK_W, components, openRect, maskToPath, extractInk, drawingMask, penLayers, labelColor, vectorizeFigure, rgbToHsv,
} from "../src/vectorize.js";

// ---- page synthétique : papier éclairé en dégradé, lignes de cahier pâles, grain, puis traits dessinés à la main
function page(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const shade = 1 - 0.12 * (x / w), grain = ((x * 7919 + y * 104729) % 11) - 5, i = (y * w + x) * 4;
    const ruled = y % 28 === 0 ? 0.86 : 1;
    data.set([238 * shade * ruled + grain, 235 * shade * ruled + grain, 228 * shade * ruled + grain, 255], i);
  }
  return { data, width: w, height: h };
}
function disc(img, cx, cy, r, rgb) {
  const { width: w, height: h, data } = img;
  for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++)
    if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) data.set([...rgb, 255], (y * w + x) * 4);
}
function line(img, x0, y0, x1, y1, rgb, r = 2) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let k = 0; k <= n; k++) disc(img, Math.round(x0 + ((x1 - x0) * k) / n), Math.round(y0 + ((y1 - y0) * k) / n), r, rgb);
}
function ring(img, cx, cy, rad, rgb, r = 2) {
  for (let a = 0; a < 360; a += 1) disc(img, Math.round(cx + rad * Math.cos((a * Math.PI) / 180)), Math.round(cy + rad * Math.sin((a * Math.PI) / 180)), r, rgb);
}
const mask = (w, h, f) => { const m = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = f(x, y) ? 1 : 0; return m; };
const sum = m => m.reduce((a, b) => a + b, 0);

describe("workSize", () => {
  it("fixe la largeur de travail et garde les proportions", () => {
    expect(workSize(4000, 2000)).toEqual({ w: WORK_W, h: 700, scale: WORK_W / 4000 });
    expect(workSize(700, 350).h).toBe(700);
  });
});

describe("morphologie et composantes", () => {
  it("compte les composantes 8-connexes et leurs boîtes", () => {
    const m = mask(20, 10, (x, y) => (x < 3 && y < 3) || (x === 3 && y === 3) || (x > 10 && x < 14 && y > 4));
    const { stats } = components(m, 20, 10);
    expect(stats.length - 1).toBe(2); // la diagonale relie le carré et le point
    expect(stats[1]).toMatchObject({ area: 10, x0: 0, y0: 0, x1: 3, y1: 3 });
  });
  it("l'ouverture supprime ce qui est plus fin que le rectangle", () => {
    const m = mask(30, 10, (x, y) => y === 5 || (x > 10 && x < 15 && y > 1 && y < 8));
    const o = openRect(m, 30, 10, 3, 3);
    expect(o[5 * 30 + 2]).toBe(0);
    expect(o[5 * 30 + 12]).toBe(1);
  });
});

describe("maskToPath", () => {
  it("un anneau donne deux contours (extérieur et trou) ; un disque, un seul", () => {
    const annulus = mask(40, 40, (x, y) => { const d = Math.hypot(x - 20, y - 20); return d < 15 && d > 8; });
    const full = mask(40, 40, (x, y) => Math.hypot(x - 20, y - 20) < 12);
    expect(maskToPath(annulus, 40, 40).split("M").length - 1).toBe(2);
    expect(maskToPath(full, 40, 40).split("M").length - 1).toBe(1);
  });
  it("ferme les formes qui touchent le bord de l'image", () => {
    const m = mask(20, 20, (x, y) => x < 10 && y < 10);
    expect(maskToPath(m, 20, 20)).toMatch(/^M.*Z$/);
  });
  it("ignore les poussières d'un pixel", () => {
    expect(maskToPath(mask(20, 20, (x, y) => x === 5 && y === 5), 20, 20)).toBe("");
  });
});

describe("extraction de l'encre", () => {
  it("retire fond, dégradé d'éclairage et lignes du cahier ; garde les traits de toute couleur", () => {
    const img = page(300, 200);
    line(img, 20, 20, 120, 60, [30, 30, 30], 2);       // noir
    ring(img, 200, 100, 30, [200, 40, 70], 2);          // rouge
    line(img, 40, 150, 150, 150, [40, 160, 60], 2);     // vert
    const ink = extractInk(img), { width: w } = img;
    expect(ink[60 * w + 70] || ink[40 * w + 70] || ink[41 * w + 70]).toBe(1);
    expect(ink[100 * w + 170]).toBe(1);
    expect(ink[150 * w + 90]).toBe(1);
    // lignes du cahier (y = 28k) loin des traits : aucune encre
    let stray = 0;
    for (let x = 0; x < w; x++) for (const y of [84, 168, 196]) if (!(x > 160 && y === 84)) stray += ink[y * w + x];
    expect(stray).toBeLessThan(5);
    expect(sum(ink)).toBeLessThan(0.2 * w * 200);
  });
});

describe("texte et couches de couleur", () => {
  const W = 320, H = 200;
  const scene = () => {
    const img = page(W, H);
    line(img, 20, 30, 150, 30, [30, 30, 30], 2);
    ring(img, 230, 70, 28, [200, 40, 70], 2);
    line(img, 30, 120, 180, 150, [40, 80, 220], 2);   // bleu : une couleur jamais prévue
    // « texte » rouge dans la boîte de libellé : trois barres
    for (const x of [60, 72, 84]) line(img, x, 168, x, 186, [200, 40, 70], 1);
    return img;
  };
  const box = [52, 160, 96, 192];

  it("efface le texte de la boîte du dessin, mais garde un trait qui traverse une boîte imprécise", () => {
    const img = scene(), ink = extractInk(img);
    const m = drawingMask(ink, W, H, [box, [100, 20, 130, 40]]); // 2e boîte coupe la ligne noire (< 55 % de l'amas dedans)
    expect(m[177 * W + 60]).toBe(0);
    expect(m[30 * W + 40]).toBe(1);
    expect(m[30 * W + 115]).toBe(1);
  });

  it("détecte autant de couches que de couleurs de trait, sans liste de couleurs", () => {
    const img = scene(), ink = extractInk(img), m = drawingMask(ink, W, H, [box]);
    const layers = penLayers(img, m);
    expect(layers.length).toBe(3);
    const hues = layers.slice(1).map(l => rgbToHsv(...l.color)[0]).sort((a, b) => a - b);
    expect(hues[0]).toBeGreaterThan(200); // bleu
    expect(hues[0]).toBeLessThan(250);
    expect(hues[1] > 330 || hues[1] < 20).toBe(true); // rouge
    expect(rgbToHsv(...layers[0].color)[1]).toBeLessThan(60); // couche 0 = trait neutre
  });

  it("mesure la couleur d'un libellé sur son encre", () => {
    const img = scene(), ink = extractInk(img);
    const [r, g, b] = labelColor(img, ink, box);
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(100);
    expect(b).toBeLessThan(120);
    expect(labelColor(img, ink, [200, 5, 240, 20])).toEqual([27, 27, 31]); // boîte vide : noir d'encre
  });
});

describe("vectorizeFigure", () => {
  it("produit un SVG autonome : contours remplis, libellés en texte à taille unique, échappés", () => {
    const img = page(320, 200);
    line(img, 20, 30, 150, 30, [30, 30, 30], 2);
    ring(img, 230, 70, 28, [200, 40, 70], 2);
    const labels = [
      { text: "burned", kind: "text", box: [20, 100, 90, 124] },
      { text: "gas <b>&", kind: "text", box: [20, 140, 70, 160] },
      { text: "T_{high}", kind: "math", box: [200, 150, 260, 190] },
    ];
    const { svg, layers } = vectorizeFigure(img, labels);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('fill="#fff"');
    expect(layers.length).toBe(2);
    expect((svg.match(/<path /g) || []).length).toBe(2);
    expect(svg).toContain("gas &lt;b&gt;&amp;");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("<tspan");
    const sizes = [...svg.matchAll(/<text [^>]*font-size="([\d.]+)"/g)].map(m => m[1]);
    expect(sizes[0]).toBe(sizes[1]); // libellés texte : une seule taille
  });
  it("une page blanche donne un SVG sans couche", () => {
    const { layers, svg } = vectorizeFigure(page(200, 120), []);
    expect(layers.length).toBe(0);
    expect(svg).not.toContain("<path");
  });
});
