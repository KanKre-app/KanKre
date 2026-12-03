// Correction de perspective sans dépendance. Fonctions pures, testables sans navigateur.
// corners : [TL, TR, BR, BL], chacun {x, y} en pixels de l'image source.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Taille de sortie d'après la longueur des bords, plafonnée à maxSide (jamais d'agrandissement). */
export function outputSize(corners, maxSide = 2000) {
  const [tl, tr, br, bl] = corners;
  let w = Math.max(dist(tl, tr), dist(bl, br));
  let h = Math.max(dist(tl, bl), dist(tr, br));
  const s = Math.min(1, maxSide / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

/** Homographie du carré unité vers le quadrilatère (Heckbert). Renvoie une fonction (u,v) -> {x,y}. */
export function unitSquareToQuad(corners) {
  const [p0, p1, p2, p3] = corners;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  let a, b, d, e, g = 0, h = 0;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
    a = p1.x - p0.x; b = p3.x - p0.x; d = p1.y - p0.y; e = p3.y - p0.y;
  } else {
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
    const den = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(den) < 1e-12) throw new Error("Quadrilatère dégénéré (points alignés).");
    g = (sx * dy2 - dx2 * sy) / den;
    h = (dx1 * sy - sx * dy1) / den;
    a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + h * p3.x;
    d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + h * p3.y;
  }
  const c = p0.x, f = p0.y;
  return (u, v) => {
    const k = g * u + h * v + 1;
    return { x: (a * u + b * v + c) / k, y: (d * u + e * v + f) / k };
  };
}

/** Le quadrilatère est-il convexe et non dégénéré ? (évite des recadrages "en sablier") */
export function isConvexQuad(corners) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
}

/**
 * Redresse le quadrilatère `corners` de `src` ({data, width, height}, RGBA) en image w x h.
 * Échantillonnage bilinéaire.
 */
export function warpPerspective(src, corners, w, h) {
  const map = unitSquareToQuad(corners);
  const out = new Uint8ClampedArray(w * h * 4);
  const { data, width: sw, height: sh } = src;
  for (let j = 0; j < h; j++) {
    const v = h > 1 ? j / (h - 1) : 0;
    for (let i = 0; i < w; i++) {
      const u = w > 1 ? i / (w - 1) : 0;
      const { x, y } = map(u, v);
      const o = (j * w + i) * 4;
      if (x < 0 || y < 0 || x > sw - 1 || y > sh - 1) { out[o] = out[o + 1] = out[o + 2] = 255; out[o + 3] = 255; continue; }
      const x0 = Math.floor(x), y0 = Math.floor(y);
      const x1 = Math.min(x0 + 1, sw - 1), y1 = Math.min(y0 + 1, sh - 1);
      const fx = x - x0, fy = y - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      for (let k = 0; k < 4; k++) {
        out[o + k] = data[i00 + k] * (1 - fx) * (1 - fy) + data[i10 + k] * fx * (1 - fy)
                   + data[i01 + k] * (1 - fx) * fy + data[i11 + k] * fx * fy;
      }
    }
  }
  return { data: out, width: w, height: h };
}
