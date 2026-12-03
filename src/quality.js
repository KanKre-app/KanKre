// Mesures de qualité des schémas. Fonctions pures, testables sans navigateur.

/** Paires de libellés qui se chevauchent. ratio = surface commune / surface du plus petit. boxes : {text,x,y,w,h}. */
export function findTextCollisions(boxes, { threshold = 0.2 } = {}) {
  const hits = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      const smaller = Math.min(a.w * a.h, b.w * b.h);
      if (smaller <= 0) continue;
      const ratio = (ix * iy) / smaller;
      if (ratio >= threshold) hits.push({ a: a.text, b: b.text, ratio });
    }
  }
  return hits;
}

/**
 * Boîtes approximatives des <text> d'un SVG (sans mise en page réelle : largeur ~ 0,55 x taille x nb de caractères).
 * Dans le navigateur, préférer getBBox() ; cette estimation sert aux tests et au calcul hors écran.
 */
export function estimateSvgTextBoxes(svgString) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(svgString, "image/svg+xml");
  } catch {
    return [];
  }
  if (doc.querySelector("parsererror")) return [];
  return [...doc.querySelectorAll("text")].map(el => {
    const fs = parseFloat(el.getAttribute("font-size")) || 16;
    const text = (el.textContent || "").trim();
    const w = text.length * fs * 0.55;
    const x = parseFloat(el.getAttribute("x")) || 0;
    const y = parseFloat(el.getAttribute("y")) || 0;
    const anchor = el.getAttribute("text-anchor");
    const left = anchor === "middle" ? x - w / 2 : anchor === "end" ? x - w : x;
    return { text, x: left, y: y - fs * 0.8, w, h: fs };
  });
}

// Dilatation d'un masque binaire (carré de rayon r), en deux passes avec sommes cumulées : O(n).
function dilate({ data, width: w, height: h }, r) {
  const pass = (src, len, count, stride, step) => {
    const out = new Uint8Array(src.length);
    for (let line = 0; line < count; line++) {
      const base = line * stride;
      const prefix = new Int32Array(len + 1);
      for (let i = 0; i < len; i++) prefix[i + 1] = prefix[i] + src[base + i * step];
      for (let i = 0; i < len; i++) {
        const lo = Math.max(0, i - r), hi = Math.min(len - 1, i + r);
        out[base + i * step] = prefix[hi + 1] - prefix[lo] > 0 ? 1 : 0;
      }
    }
    return out;
  };
  const horizontal = pass(data, w, h, w, 1);
  return pass(horizontal, h, w, 1, w);
}

const count = m => m.reduce((n, v) => n + v, 0);

/**
 * Fidélité du SVG redessiné à l'encre d'origine (masques binaires {data: 0/1, width, height}, même taille).
 * recall : part de l'encre d'origine retrouvée dans le SVG ; precision : part des traits du SVG qui ont de l'encre en face.
 * tol : tolérance en pixels (un trait lissé n'est jamais exactement au même pixel).
 */
export function coverageScore(ink, raster, tol = 2) {
  if (ink.width !== raster.width || ink.height !== raster.height) throw new Error("Les masques doivent avoir la même taille.");
  const nInk = count(ink.data), nRaster = count(raster.data);
  const nearRaster = dilate(raster, tol), nearInk = dilate(ink, tol);
  let found = 0, backed = 0;
  for (let i = 0; i < ink.data.length; i++) {
    if (ink.data[i] && nearRaster[i]) found++;
    if (raster.data[i] && nearInk[i]) backed++;
  }
  const recall = nInk === 0 ? 1 : found / nInk;
  const precision = nRaster === 0 ? (nInk === 0 ? 1 : 0) : backed / nRaster;
  const f1 = recall + precision === 0 ? 0 : (2 * recall * precision) / (recall + precision);
  return { recall, precision, f1 };
}
