import { describe, it, expect } from "vitest";
import {
  workSize, WORK_W, components, openRect, maskToPath, extractInk, drawingMask, penLayers, vectorizeFigure, rgbToHsv, keepFigureClusters,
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

describe("dessin seul et couches de couleur", () => {
  const W = 320, H = 200;
  const scene = () => {
    const img = page(W, H);
    line(img, 20, 30, 150, 30, [30, 30, 30], 2);
    ring(img, 230, 70, 28, [200, 40, 70], 2);
    line(img, 30, 120, 180, 150, [40, 80, 220], 2);   // bleu : une couleur jamais prévue
    for (const x of [60, 72, 84]) line(img, x, 168, x, 186, [200, 40, 70], 1); // « texte » manuscrit rouge : repassé comme le reste
    return img;
  };

  it("garde tout ce qui est à l'encre, texte manuscrit compris, et retire les zones ignorées", () => {
    const img = scene(), ink = extractInk(img);
    const m = drawingMask(ink, W, H, [[100, 20, 130, 40]]);
    expect(m[177 * W + 60]).toBe(1);   // lettre manuscrite conservée
    expect(m[30 * W + 40]).toBe(1);
    expect(m[30 * W + 115]).toBe(0);   // zone ignorée
  });

  it("détecte autant de couches que de couleurs de trait, sans liste de couleurs", () => {
    const img = scene(), ink = extractInk(img), m = drawingMask(ink, W, H);
    const layers = penLayers(img, m);
    expect(layers.length).toBe(3);
    const hues = layers.slice(1).map(l => rgbToHsv(...l.color)[0]).sort((a, b) => a - b);
    expect(hues[0]).toBeGreaterThan(200); // bleu
    expect(hues[0]).toBeLessThan(250);
    expect(hues[1] > 330 || hues[1] < 20).toBe(true); // rouge
    expect(rgbToHsv(...layers[0].color)[1]).toBeLessThan(60); // couche 0 = trait neutre
  });
});

describe("lumière chaude", () => {
  it("l'encre noire reste noire quand la photo est teintée (papier jaune), au lieu de devenir ocre", () => {
    const W = 320, H = 200, img = page(W, H), ink = [30, 30, 30];
    line(img, 20, 30, 250, 30, ink, 2); line(img, 20, 90, 250, 150, ink, 2); ring(img, 200, 120, 30, ink, 2); // encre noire
    for (let i = 0; i < W * H; i++) { img.data[i * 4 + 2] = img.data[i * 4 + 2] * 0.62; img.data[i * 4 + 1] = img.data[i * 4 + 1] * 0.9; } // dominante chaude sur toute la photo (papier ET encre)
    const m = drawingMask(extractInk(img), W, H), layers = penLayers(img, m);
    expect(layers.length).toBe(1);
    const [r, g, b] = layers[0].color;
    expect(Math.max(r, g, b)).toBeLessThan(50);
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(10);
  });
});

describe("encre pâle (vert fin, bleu clair)", () => {
  it("un stylo vert pâle devient une couche verte, sans transformer le noir ni inventer de couleur", () => {
    const W = 360, H = 220, img = page(W, H);
    line(img, 20, 30, 320, 30, [30, 30, 32], 2); ring(img, 90, 120, 40, [30, 30, 32], 2);            // noir
    line(img, 20, 200, 330, 130, [175, 198, 186], 2); ring(img, 250, 100, 35, [175, 198, 186], 2);    // vert pâle, fin
    line(img, 20, 70, 330, 75, [200, 40, 70], 2);                                                       // rouge
    const layers = penLayers(img, drawingMask(extractInk(img), W, H));
    expect(layers.length).toBe(3);
    const hues = layers.slice(1).map(l => rgbToHsv(...l.color)[0]).sort((a, b) => a - b);
    expect(hues.some(h => h > 100 && h < 200)).toBe(true); // vert / vert-bleu
    expect(rgbToHsv(...layers[0].color)[1]).toBeLessThan(60);
  });
  it("sans encre colorée, aucune couche de couleur n'est inventée (reflets, dominantes locales)", () => {
    const W = 360, H = 220, img = page(W, H);
    line(img, 20, 30, 320, 30, [30, 30, 32], 3); ring(img, 90, 120, 40, [30, 30, 32], 3); line(img, 120, 200, 330, 130, [28, 30, 31], 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W / 3; x++) { const i = (y * W + x) * 4; img.data[i + 2] = Math.min(255, img.data[i + 2] * 1.04); img.data[i] *= 0.985; } // léger reflet bleuté à gauche
    expect(penLayers(img, drawingMask(extractInk(img), W, H)).length).toBe(1);
  });
});

describe("keepFigureClusters : texte voisin du schéma", () => {
  const W = 400, H = 100, bar = (m, x0, x1) => { for (let x = x0; x < x1; x++) m[50 * W + x] = 1; };
  it("écarte les groupes d'encre hors des zones du schéma", () => {
    const m = new Uint8Array(W * H); bar(m, 20, 120); bar(m, 330, 380); // dessin + texte voisin
    const out = keepFigureClusters(m, W, H, [[0, 0, 200, 100]]);
    expect(out[50 * W + 50]).toBe(1);
    expect(out[50 * W + 350]).toBe(0);
  });
  it("garde un groupe éloigné du dessin s'il est dans la zone d'un libellé", () => {
    const m = new Uint8Array(W * H); bar(m, 20, 120); bar(m, 330, 380); // « close » écrit loin de la flèche
    const out = keepFigureClusters(m, W, H, [[0, 0, 200, 100], [310, 30, 400, 70]]);
    expect(out[50 * W + 350]).toBe(1);
  });
  it("zones inconnues : rien n'est écarté", () => {
    const m = new Uint8Array(W * H); bar(m, 20, 120);
    expect(keepFigureClusters(m, W, H, null)).toBe(m);
    expect(keepFigureClusters(m, W, H, [])).toBe(m);
  });
});

describe("vectorizeFigure", () => {
  const ink = [20, 20, 22];
  it("produit un SVG autonome sans aucun texte tapé : le manuscrit est repassé, rien ne se superpose", () => {
    const img = page(320, 200);
    line(img, 20, 30, 150, 30, [30, 30, 30], 2);
    ring(img, 230, 70, 28, [200, 40, 70], 2);
    for (const x of [60, 72, 84]) line(img, x, 120, x, 140, ink, 2); // lettres manuscrites d'un libellé
    const labels = [{ text: "gas <b>&", kind: "text", box: [50, 110, 100, 150] }];
    const { svg, layers } = vectorizeFigure(img, labels);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('fill="#fff"');
    expect(svg).not.toContain("<text");
    expect(svg).not.toContain("<b>");
    expect(layers.length).toBe(2);
  });
  it("une page blanche donne un SVG sans couche", () => {
    const { layers, svg } = vectorizeFigure(page(200, 120), []);
    expect(layers.length).toBe(0);
    expect(svg).not.toContain("<path");
  });
  it("le texte du cours voisin du schéma est écarté et le cadre du SVG resserré, sans perdre un libellé écrit à l'écart", () => {
    const img = page(900, 300);
    ring(img, 120, 150, 70, ink);
    line(img, 120, 80, 420, 80, ink); line(img, 120, 220, 420, 220, ink);
    line(img, 560, 60, 620, 60, ink, 3);   // « close » écrit à l'écart (libellé du schéma)
    line(img, 820, 150, 890, 150, ink, 3); // « Step 1 » : texte du cours voisin
    const r = vectorizeFigure(img, [{ text: "close", kind: "text", box: [540, 40, 640, 80] }], [], [40, 40, 450, 260]);
    expect(r.view[0] + r.view[2]).toBeLessThan(700);        // le cadre s'arrête avant le texte voisin
    expect(r.view[0] + r.view[2]).toBeGreaterThan(620);     // mais inclut « close »
    expect(r.layers[0].pixels).toBeGreaterThan(0);
  });
});