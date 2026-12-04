// Redessin d'un schéma manuscrit : « repasser sur le dessin ».
// On extrait l'encre du dessin (sans fond de papier, sans lignes du cahier, sans le texte), on la classe par couleur de
// trait (toute couleur : les teintes sont détectées, pas listées), puis on redessine des contours lisses en SVG sur fond
// blanc. Les libellés sont replacés en texte, d'une seule taille, dans la couleur mesurée sur le manuscrit.
// Module pur (pas de DOM) : entrée {data: RGBA, width, height} à la taille de travail, sortie : SVG + couches.
// Prototype validé en Python/OpenCV (t5_trace3.py) ; les seuils viennent de là.

export const WORK_W = 1400; // largeur de travail : tous les seuils en pixels sont réglés pour cette largeur

/** Taille de travail d'un recadrage w x h (largeur fixe, hauteur proportionnelle). */
export function workSize(w, h) {
  const scale = WORK_W / w;
  return { w: WORK_W, h: Math.max(1, Math.round(h * scale)), scale };
}

// ---------------------------------------------------------------- morphologie (images binaires 0/1)
function sat(mask, w, h) {
  const W = w + 1, s = new Int32Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += mask[y * w + x]; s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row; }
  }
  return s;
}
function satF(vals, w, h) {
  const W = w + 1, s = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += vals[y * w + x]; s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row; } }
  return s;
}
function rectF(s, w, h, x0, y0, x1, y1) { return rect(s, w, h, x0, y0, x1, y1); }
// somme sur [x0,x1) x [y0,y1), bornes tronquées à l'image
function rect(s, w, h, x0, y0, x1, y1) {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
  if (x1 <= x0 || y1 <= y0) return 0;
  const W = w + 1;
  return s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0];
}

/** Dilatation par un rectangle kw x kh centré. */
export function dilate(mask, w, h, kw, kh) {
  const s = sat(mask, w, h), out = new Uint8Array(w * h), ax = kw >> 1, ay = kh >> 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    out[y * w + x] = rect(s, w, h, x - ax, y - ay, x - ax + kw, y - ay + kh) > 0 ? 1 : 0;
  return out;
}
/** Érosion par un rectangle kw x kh centré (hors image = vide). */
function erode(mask, w, h, kw, kh) {
  const s = sat(mask, w, h), out = new Uint8Array(w * h), ax = kw >> 1, ay = kh >> 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = x - ax, y0 = y - ay;
    out[y * w + x] = x0 >= 0 && y0 >= 0 && x0 + kw <= w && y0 + kh <= h && rect(s, w, h, x0, y0, x0 + kw, y0 + kh) === kw * kh ? 1 : 0;
  }
  return out;
}
/** Ouverture exacte par un rectangle : union de tous les rectangles kw x kh entièrement dans le masque. */
export function openRect(mask, w, h, kw, kh) {
  const s = sat(mask, w, h), fit = new Uint8Array(w * h);
  for (let y = 0; y + kh <= h; y++) for (let x = 0; x + kw <= w; x++)
    fit[y * w + x] = rect(s, w, h, x, y, x + kw, y + kh) === kw * kh ? 1 : 0;
  const s2 = sat(fit, w, h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    out[y * w + x] = rect(s2, w, h, x - kw + 1, y - kh + 1, x + 1, y + 1) > 0 ? 1 : 0;
  return out;
}
function closeRect(mask, w, h, k) { return erode(dilate(mask, w, h, k, k), w, h, k, k); }

/** Ouverture par un segment orienté (décalages relatifs au centre) : garde les traits fins le long de cette direction. */
function openOffsets(mask, w, h, offs) {
  const fit = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let ok = 1;
    for (const [dx, dy] of offs) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || !mask[yy * w + xx]) { ok = 0; break; }
    }
    fit[y * w + x] = ok;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!fit[y * w + x]) continue;
    for (const [dx, dy] of offs) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) out[yy * w + xx] = 1; }
  }
  return out;
}
function lineOffsets(angleDeg, half = 6) {
  const a = (angleDeg * Math.PI) / 180, seen = new Set(), offs = [];
  for (let t = -half; t <= half + 1e-9; t += 0.25) {
    const dx = Math.round(Math.cos(a) * t), dy = Math.round(Math.sin(a) * t), k = dx + "," + dy;
    if (!seen.has(k)) { seen.add(k); offs.push([dx, dy]); }
  }
  return offs;
}

// ---------------------------------------------------------------- composantes connexes (8-voisinage)
/** Renvoie { labels: Int32Array (0 = fond), stats: [null, {area,x0,y0,x1,y1}, ...] } ; x1,y1 inclus. */
export function components(mask, w, h) {
  const labels = new Int32Array(w * h), parent = [0];
  const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  let next = 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    const nb = [];
    if (x > 0 && labels[i - 1]) nb.push(labels[i - 1]);
    if (y > 0) {
      if (labels[i - w]) nb.push(labels[i - w]);
      if (x > 0 && labels[i - w - 1]) nb.push(labels[i - w - 1]);
      if (x < w - 1 && labels[i - w + 1]) nb.push(labels[i - w + 1]);
    }
    if (!nb.length) { parent.push(next); labels[i] = next++; continue; }
    let m = find(nb[0]);
    for (const l of nb) { const r = find(l); if (r < m) m = r; }
    labels[i] = m;
    for (const l of nb) parent[find(l)] = m;
  }
  const remap = new Map(), stats = [null];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i]) continue;
    const r = find(labels[i]);
    let id = remap.get(r);
    if (!id) { id = stats.length; remap.set(r, id); stats.push({ area: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1 }); }
    labels[i] = id;
    const s = stats[id], x = i % w, y = (i / w) | 0;
    s.area++; if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y < s.y0) s.y0 = y; if (y > s.y1) s.y1 = y;
  }
  return { labels, stats };
}

/** Efface du masque les composantes pour lesquelles drop(stat, id) est vrai. */
function dropComponents(mask, w, h, drop) {
  const { labels, stats } = components(mask, w, h);
  const kill = stats.map((s, id) => (s ? drop(s, id, labels) : false));
  for (let i = 0; i < mask.length; i++) if (labels[i] && kill[labels[i]]) mask[i] = 0;
  return mask;
}

// ---------------------------------------------------------------- couleurs
export function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx === 0 ? 0 : (255 * d) / mx, mx];
}
function hsvToRgb(h, s, v) {
  s /= 255; const c = (v * s), hh = (h % 360) / 60, x = c * (1 - Math.abs((hh % 2) - 1)), m = v - c;
  const [r, g, b] = hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  return [Math.round(r + m), Math.round(g + m), Math.round(b + m)];
}
// Teinte et chroma CIE Lab (D65) d'un pixel sRGB 0-255
function labAB(r, g, b) {
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047;
  const Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B;
  const Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [500 * (fx - fy), 200 * (fy - fz)];
}

/** Couleur d'un trait : moyenne du quart le plus sombre des pixels du masque, rendue plus franche. Renvoie [r,g,b]. */
export function layerColor(img, mask, bgs = null, neutral = false) {
  // bgs : fond du papier par canal (balance des blancs : une photo à lumière chaude teinte l'encre noire) ; neutral : couche noire/grise
  const raw = img.data, n0 = img.width * img.height, lums = [], idx = [];
  const data = bgs ? new Uint8ClampedArray(raw.length) : raw;
  if (bgs) for (let i = 0; i < n0; i++) if (mask[i]) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(255, (raw[i * 4 + c] * 255) / Math.max(bgs[c][i], 1));
  for (let i = 0; i < mask.length; i++) if (mask[i]) { idx.push(i); lums.push(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]); }
  if (!idx.length) return [0, 0, 0];
  const sorted = [...lums].sort((a, b) => a - b), thr = sorted[Math.floor(0.25 * (sorted.length - 1))];
  let r = 0, g = 0, b = 0, n = 0;
  idx.forEach((p, k) => { if (lums[k] <= thr) { r += data[p * 4]; g += data[p * 4 + 1]; b += data[p * 4 + 2]; n++; } });
  if (neutral) { const l = Math.min(38, Math.max(0, (0.299 * r + 0.587 * g + 0.114 * b) / n)); return [l, l, Math.min(255, l + 2)].map(Math.round); }
  let [h, s, v] = rgbToHsv(r / n, g / n, b / n);
  if (s > 60) { s = Math.max(s, 190); v = Math.min(Math.max(v, 190), 225); }
  else if (bgs) { s = 170; v = Math.min(Math.max(v, 110), 170); } // couche colorée mais encre pâle (vert, bleu fin) : teinte gardée, ton un peu plus sombre
  else { s = Math.min(s, 40); v = Math.min(v, 38); }
  return hsvToRgb(h, s, v);
}

// ---------------------------------------------------------------- éclairage
function boxBlur(src, w, h, r) { // moyenne glissante séparable, bords répliqués ; Float32Array
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0; const o = y * w;
    for (let k = -r; k <= r; k++) acc += src[o + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / n;
      acc += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
function maxFilter(src, w, h, r) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, src[y * w + k]);
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = 0; for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.max(m, tmp[k * w + x]);
    out[y * w + x] = m;
  }
  return out;
}
/** Fond de papier d'un canal (enveloppe claire lissée) : sert à retirer ombres et dégradés d'éclairage. */
function paperBackground(chan, w, h) { return boxBlur(maxFilter(chan, w, h, 7), w, h, 15); }

/** Image normalisée par l'éclairage : 255 = papier, plus bas = plus sombre. Renvoie { norm, gray }. */
export function normalizeIllumination(img) {
  const { data, width: w, height: h } = img, n = w * h, gray = new Uint8Array(n);
  for (let i = 0; i < n; i++) gray[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
  const bg = paperBackground(gray, w, h), norm = new Uint8Array(n);
  for (let i = 0; i < n; i++) norm[i] = Math.min(255, Math.round((gray[i] * 255) / Math.max(bg[i], 1)));
  return { norm, gray };
}

// ---------------------------------------------------------------- extraction de l'encre
const ANGLES = [50, 70, 90, 110, 130].map(a => lineOffsets(a));

/** Masque (0/1) de l'encre : traits sombres, colorés (toute teinte) ou pâles ; lignes du cahier et grain du papier retirés. */
export function extractInk(img, norm = normalizeIllumination(img).norm) {
  const { data, width: w, height: h } = img, n = w * h;
  const dark = new Uint8Array(n), soft = new Uint8Array(n), cand = new Uint8Array(n), colored = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    dark[i] = norm[i] < 150 ? 1 : 0;
    soft[i] = norm[i] < 213 ? 1 : 0;
    cand[i] = soft[i] && !dark[i] ? 1 : 0;
    const [, s, v] = rgbToHsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    colored[i] = s >= 90 && v >= 70 ? 1 : 0; // encre franchement colorée (toute teinte)
  }
  // lignes du cahier : longues, fines, horizontales, pas assez sombres pour de l'encre
  const ruled = dilate(openRect(cand, w, h, 41, 1), w, h, 3, 5);
  let softInk = new Uint8Array(n);
  for (let i = 0; i < n; i++) softInk[i] = soft[i] && !ruled[i] ? 1 : 0;
  // traits fins et pâles non horizontaux : ouverture par segments orientés
  const faint = new Uint8Array(n);
  for (let i = 0; i < n; i++) faint[i] = norm[i] < 223 && !ruled[i] ? 1 : 0;
  const kept = new Uint8Array(n);
  for (const offs of ANGLES) { const o = openOffsets(faint, w, h, offs); for (let i = 0; i < n; i++) kept[i] |= o[i]; }
  const keptD = dilate(kept, w, h, 3, 3), halo = dilate(dark, w, h, 9, 9);
  for (let i = 0; i < n; i++) if (keptD[i] && faint[i] && !halo[i]) softInk[i] = 1;
  softInk = openRect(softInk, w, h, 2, 2);
  dropComponents(softInk, w, h, s => s.area < 18 || ((s.x1 - s.x0 + 1) > 2.5 * (s.y1 - s.y0 + 1) && (s.y1 - s.y0 + 1) < 6));
  const strong = new Uint8Array(n);
  for (let i = 0; i < n; i++) strong[i] = dark[i] || colored[i] ? 1 : 0;
  const ink = openRect(strong, w, h, 2, 2);
  for (let i = 0; i < n; i++) if (softInk[i]) ink[i] = 1;
  return dropComponents(ink, w, h, s => s.area < 18);
}

// ---------------------------------------------------------------- dessin seul, poussières
const inBox = (x, y, boxes) => boxes.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);

/**
 * Garde seulement les groupes d'encre (traits à moins de `gap` px les uns des autres) situés en majorité dans l'une des
 * zones `keep` ([x0,y0,x1,y1]). Les zones sont la boîte du schéma donnée par le modèle et celles de ses libellés (le texte
 * manuscrit d'un schéma fait partie du dessin) ; le texte du cours voisin (« Step 1 »…) n'en fait pas partie et disparaît.
 * Liste vide ou absente : rien n'est écarté.
 */
export function keepFigureClusters(shape, w, h, keep, gap = 41) {
  if (!keep || !keep.length) return shape;
  const { labels, stats } = components(dilate(shape, w, h, gap, gap), w, h);
  const total = new Float64Array(stats.length), inside = new Float64Array(stats.length);
  for (let i = 0; i < shape.length; i++) {
    if (!shape[i] || !labels[i]) continue;
    total[labels[i]]++;
    if (inBox(i % w, (i / w) | 0, keep)) inside[labels[i]]++;
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < shape.length; i++) if (shape[i] && labels[i] && inside[labels[i]] / total[labels[i]] >= 0.5) out[i] = 1;
  return out;
}

/** Dessin seul : sans zones ignorées, sans poussières. Le texte manuscrit du schéma est conservé (il est repassé comme le reste). */
export function drawingMask(ink, w, h, ignore = []) {
  let m = Uint8Array.from(ink);
  for (const [x0, y0, x1, y1] of ignore) for (let y = Math.max(0, y0 - 5); y < Math.min(h, y1 + 5); y++) for (let x = Math.max(0, x0 - 5); x < Math.min(w, x1 + 5); x++) m[y * w + x] = 0;
  m = closeRect(m, w, h, 3);
  dropComponents(m, w, h, s => s.area < 22);
  // poussière : petit amas sans aucune autre encre à 30 px (les tirets d'un pointillé ont des voisins)
  const { labels, stats } = components(m, w, h), ps = sat(m, w, h);
  const kill = stats.map((s, id) => {
    if (!s || s.area >= 220) return false;
    const around = rect(ps, w, h, s.x0 - 30, s.y0 - 30, s.x1 + 31, s.y1 + 31);
    return around - s.area <= 0;
  });
  for (let i = 0; i < m.length; i++) if (labels[i] && kill[labels[i]]) m[i] = 0;
  return m;
}

// ---------------------------------------------------------------- couches de couleur
/**
 * Teintes dominantes des pixels colorés (degrés). Histogramme à pas de 5°, lissé, circulaire : un pic = une couleur de stylo.
 * Un seuil de densité (et non un écart entre teintes voisines) évite que quelques pixels de bruit entre deux couleurs
 * (rouge et vert) ne les fondent en une seule. Deux pics à moins de 25° sont fusionnés ; un pic doit peser au moins minPx pixels.
 */
function hueClusters(hues, minPx = 120) {
  const BINS = 72, W = 360 / BINS;
  if (hues.length < minPx) return [];
  const cnt = new Float64Array(BINS);
  for (const v of hues) cnt[Math.floor((((v % 360) + 360) % 360) / W) % BINS]++;
  const K = [1, 2, 3, 2, 1], sm = new Float64Array(BINS);
  for (let b = 0; b < BINS; b++) for (let k = -2; k <= 2; k++) sm[b] += (cnt[(b + k + BINS) % BINS] * K[k + 2]) / 9;
  const thr = Math.max(12, 0.003 * hues.length);
  const on = Array.from(sm, v => v >= thr);
  if (on.every(Boolean)) return [];
  let start = on.findIndex((v, b) => !v && on[(b + 1) % BINS]); // première bascule faux -> vrai
  if (start < 0) return [];
  start = (start + 1) % BINS;
  const groups = [];
  for (let n = 0; n < BINS; n++) {
    const b = (start + n) % BINS;
    if (!on[b]) continue;
    const prev = groups[groups.length - 1];
    if (prev && prev.last === (b - 1 + BINS) % BINS) { prev.bins.push(b); prev.last = b; } else groups.push({ bins: [b], last: b });
  }
  const out = groups.map(g => {
    let mass = 0, x = 0, y = 0;
    for (const b of g.bins) { mass += cnt[b]; const a = ((b + 0.5) * W * Math.PI) / 180; x += cnt[b] * Math.cos(a); y += cnt[b] * Math.sin(a); }
    return { mass, hue: (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360 };
  }).filter(g => g.mass >= minPx);
  const dist = (a, b) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
  out.sort((a, b) => b.mass - a.mass);
  const merged = [];
  for (const g of out) { const near = merged.find(m => dist(m.hue, g.hue) < 25); if (!near) merged.push({ ...g }); else near.mass += g.mass; }
  return merged.map(g => g.hue);
}
// Seuils de chroma Lab (sur l'albédo : papier = blanc). Encre noire : moyenne locale ~2-4 ; stylo vert pâle : 5-8 ; stylo rouge : > 20.
const CHROMA_LOCAL = 4.5, CHROMA_STRONG = 18, CLUSTER_CHROMA = 6.5;

/** Sépare le dessin en couches par couleur de trait. Le noir/gris est la couche 0 ; chaque teinte distincte en ajoute une. */
export function penLayers(img, shape) {
  const { data, width: w, height: h } = img, n = w * h;
  const bgs = [0, 1, 2].map(c => { const ch = new Uint8Array(n); for (let i = 0; i < n; i++) ch[i] = data[i * 4 + c]; return paperBackground(ch, w, h); });
  // Couleur de chaque pixel d'encre sur l'albédo (a,b de Lab), puis MOYENNE LOCALE : un stylo vert ou bleu fin et pâle a des
  // pixels isolés quasi neutres (JPEG, bords fondus dans le papier) mais une teinte moyenne stable, alors que l'encre noire
  // reste proche de zéro. On décide donc sur la moyenne d'un voisinage 13x13 (ou sur un pixel franchement coloré).
  const A = new Float64Array(n), B = new Float64Array(n), darkA = [], darkB = [];
  for (let i = 0; i < n; i++) if (shape[i]) {
    const rgb = [0, 1, 2].map(c => Math.min(255, (data[i * 4 + c] * 255) / Math.max(bgs[c][i], 1)));
    const ab = labAB(...rgb); A[i] = ab[0]; B[i] = ab[1];
    if (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 110 && Math.hypot(ab[0], ab[1]) < 12) { darkA.push(ab[0]); darkB.push(ab[1]); }
  }
  // « noir » de CETTE photo : l'encre noire n'est jamais parfaitement neutre (lumière chaude, encre brunâtre). La couleur d'un trait se mesure
  // par rapport à ce noir-là : médiane des pixels sombres peu colorés (0,0 s'il y en a trop peu).
  const med = v => { const s = Float64Array.from(v).sort(); return s.length ? s[s.length >> 1] : 0; };
  const [a0, b0] = darkA.length >= 300 ? [med(darkA), med(darkB)] : [0, 0];
  const sCnt = sat(shape, w, h), sA = satF(A, w, h), sB = satF(B, w, h);
  const hue = new Float32Array(n), dist = new Float32Array(n), chromatic = new Uint8Array(n), hues = [], R = 6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!shape[i]) continue;
    const c = rect(sCnt, w, h, x - R, y - R, x + R + 1, y + R + 1);
    const ma = rectF(sA, w, h, x - R, y - R, x + R + 1, y + R + 1) / c, mb = rectF(sB, w, h, x - R, y - R, x + R + 1, y + R + 1) / c;
    const local = Math.hypot(ma - a0, mb - b0), own = Math.hypot(A[i] - a0, B[i] - b0);
    if (local > CHROMA_LOCAL || own > CHROMA_STRONG) {
      chromatic[i] = 1; dist[i] = Math.max(local, own);
      hue[i] = local > CHROMA_LOCAL ? (Math.atan2(mb - b0, ma - a0) * 180) / Math.PI : (Math.atan2(B[i] - b0, A[i] - a0) * 180) / Math.PI;
      hues.push(hue[i]);
    }
  }
  const centers = hueClusters(hues), K = 1 + centers.length;
  let cls = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!shape[i] || !chromatic[i]) continue;
    let best = 0, bd = 1e9;
    centers.forEach((c, k) => { const d = Math.abs((((hue[i] - c + 180) % 360) + 360) % 360 - 180); if (d < bd) { bd = d; best = k + 1; } });
    cls[i] = best;
  }
  if (K > 1) { // vote majoritaire dans un voisinage 9x9, puis une seule couleur par petit trait
    const sums = [];
    for (let k = 0; k < K; k++) { const ind = new Uint8Array(n); for (let i = 0; i < n; i++) ind[i] = shape[i] && cls[i] === k ? 1 : 0; sums.push(sat(ind, w, h)); }
    const voted = new Uint8Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!shape[y * w + x]) continue;
      let best = 0, bv = -1;
      for (let k = 0; k < K; k++) { const v = rect(sums[k], w, h, x - 4, y - 4, x + 5, y + 5) * (k ? 2 : 1); if (v > bv) { bv = v; best = k; } } // une couleur pèse double : l'encre pâle perd sinon contre le neutre
      voted[y * w + x] = best;
    }
    cls = voted;
    const { labels, stats } = components(shape, w, h);
    stats.forEach((s, id) => {
      if (!s || s.area >= 500) return;
      const cnt = new Array(K).fill(0);
      for (let y = s.y0; y <= s.y1; y++) for (let x = s.x0; x <= s.x1; x++) if (labels[y * w + x] === id) cnt[cls[y * w + x]]++;
      const wc = cnt.map((v, k) => v * (k ? 2 : 1)), win = wc.indexOf(Math.max(...wc));
      for (let y = s.y0; y <= s.y1; y++) for (let x = s.x0; x <= s.x1; x++) if (labels[y * w + x] === id) cls[y * w + x] = win;
    });
  }
  // une « couleur » dont les pixels s'écartent à peine du noir (reflet sur le bord d'un trait, dominante locale) n'est pas un stylo
  const sD = new Float64Array(K), cD = new Float64Array(K);
  for (let i = 0; i < n; i++) if (shape[i]) { sD[cls[i]] += dist[i]; cD[cls[i]]++; }
  const weak = Array.from({ length: K }, (_, k) => k > 0 && cD[k] > 0 && sD[k] / cD[k] < CLUSTER_CHROMA);
  if (weak.some(Boolean)) for (let i = 0; i < n; i++) if (shape[i] && weak[cls[i]]) cls[i] = 0;
  const layers = [];
  for (let k = 0; k < K; k++) {
    const mask = new Uint8Array(n); let cnt = 0;
    for (let i = 0; i < n; i++) if (shape[i] && cls[i] === k) { mask[i] = 1; cnt++; }
    if (cnt >= 40) {
      let sum = 0; for (let i = 0; i < n; i++) if (mask[i]) sum += dist[i];
      layers.push({ mask, color: layerColor(img, mask, bgs, k === 0), pixels: cnt, chroma: k === 0 ? 0 : sum / cnt });
    }
  }
  return layers;
}

// ---------------------------------------------------------------- contours lisses (marching squares)
function blurMask(mask, w, h, sigma = 0.65) {
  const r = Math.max(1, Math.ceil(sigma * 3)), k = [];
  let tot = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); tot += v; }
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) { const xx = x + i; if (xx >= 0 && xx < w) a += mask[y * w + xx] * k[i + r]; }
    tmp[y * w + x] = a / tot;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0; for (let i = -r; i <= r; i++) { const yy = y + i; if (yy >= 0 && yy < h) a += tmp[yy * w + x] * k[i + r]; }
    out[y * w + x] = a / tot;
  }
  return out;
}

function rdp(pts, eps) { // Douglas-Peucker sur une chaîne ouverte
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Contours d'un masque 0/1 -> chemin SVG (remplissage pair-impair : les trous restent des trous). */
export function maskToPath(mask, w, h, { iso = 0.45, eps = 0.35, minArea = 6 } = {}) {
  const fw = w + 2, fh = h + 2, f = new Float32Array(fw * fh), b = blurMask(mask, w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[(y + 1) * fw + x + 1] = b[y * w + x];
  // arête horizontale (i,j)-(i+1,j) : id 2*(j*fw+i) ; verticale (i,j)-(i,j+1) : id 2*(j*fw+i)+1
  const adj = new Map(), link = (a, c) => { (adj.get(a) || adj.set(a, []).get(a)).push(c); (adj.get(c) || adj.set(c, []).get(c)).push(a); };
  const T = (i, j) => 2 * (j * fw + i), B = (i, j) => 2 * ((j + 1) * fw + i), L = (i, j) => 2 * (j * fw + i) + 1, R = (i, j) => 2 * (j * fw + i + 1) + 1;
  for (let j = 0; j < fh - 1; j++) for (let i = 0; i < fw - 1; i++) {
    const tl = f[j * fw + i], tr = f[j * fw + i + 1], br = f[(j + 1) * fw + i + 1], bl = f[(j + 1) * fw + i];
    const code = (tl >= iso ? 8 : 0) | (tr >= iso ? 4 : 0) | (br >= iso ? 2 : 0) | (bl >= iso ? 1 : 0);
    if (code === 0 || code === 15) continue;
    const centre = (tl + tr + br + bl) / 4 >= iso;
    const t = T(i, j), bo = B(i, j), le = L(i, j), ri = R(i, j);
    switch (code) {
      case 1: case 14: link(le, bo); break;
      case 2: case 13: link(bo, ri); break;
      case 3: case 12: link(le, ri); break;
      case 4: case 11: link(t, ri); break;
      case 6: case 9: link(t, bo); break;
      case 7: case 8: link(le, t); break;
      case 5: if (centre) { link(le, t); link(bo, ri); } else { link(le, bo); link(t, ri); } break;
      case 10: if (centre) { link(le, bo); link(t, ri); } else { link(le, t); link(bo, ri); } break;
    }
  }
  const pos = id => { // position interpolée du point d'arête, en coordonnées image (centre de pixel = +0,5, décalage de la marge -1)
    const e = id >> 1, i = e % fw, j = (e / fw) | 0, horiz = (id & 1) === 0;
    const a = f[j * fw + i], c = horiz ? f[j * fw + i + 1] : f[(j + 1) * fw + i];
    const t = a === c ? 0.5 : (iso - a) / (c - a);
    return horiz ? [i + t - 1 + 0.5, j - 1 + 0.5] : [i - 1 + 0.5, j + t - 1 + 0.5];
  };
  const seen = new Set(), parts = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let prev = -1, cur = start;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur); loop.push(pos(cur));
      const nb = adj.get(cur), nxt = nb.find(v => v !== prev && !seen.has(v));
      prev = cur; cur = nxt;
    }
    if (loop.length < 4) continue;
    let area = 0; for (let k = 0; k < loop.length; k++) { const [x0, y0] = loop[k], [x1, y1] = loop[(k + 1) % loop.length]; area += x0 * y1 - x1 * y0; }
    if (Math.abs(area) / 2 < minArea) continue;
    // RDP sur une boucle fermée : on la coupe au point le plus éloigné du départ (sinon la corde de départ est de longueur nulle)
    let far = 0, fd = -1;
    loop.forEach(([x, y], k) => { const d = Math.hypot(x - loop[0][0], y - loop[0][1]); if (d > fd) { fd = d; far = k; } });
    const ring = rdp(loop.slice(0, far + 1), eps).concat(rdp([...loop.slice(far), loop[0]], eps).slice(1, -1));
    if (ring.length < 3) continue;
    parts.push("M" + ring.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join("L") + "Z");
  }
  return parts.join(" ");
}

// ---------------------------------------------------------------- SVG
const hex = ([r, g, b]) => "#" + [r, g, b].map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, "0")).join("");

/** Boîte englobante d'un masque 0/1 : [x0,y0,x1,y1] (x1,y1 exclus) ou null s'il est vide. */
function maskBox(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
}

/**
 * Redessine un schéma en « repassant » tout ce qui est à l'encre, texte manuscrit compris : aucun texte tapé n'est ajouté,
 * donc rien à placer, rien qui se chevauche. img : {data, width, height} à la taille de travail ; labels : [{box:[x0,y0,x1,y1]}]
 * en pixels de travail (indications de zone seulement) ; ignore : zones à ne pas repasser ; figBox : boîte du dessin donnée
 * par le modèle (null = inconnue : rien n'est écarté).
 * Renvoie { svg, layers:[{color,pixels}], width, height, view:[x,y,w,h] } ; view = cadre du SVG en pixels de travail.
 */
export function vectorizeFigure(img, labels = [], ignore = [], figBox = null) {
  const { width: w, height: h } = img, pad = 14;
  const ink = extractInk(img);
  let shape = drawingMask(ink, w, h, ignore);
  // zones du schéma : boîte du modèle + boîtes de ses libellés (agrandies : les boîtes sont imprécises)
  const grow = ([x0, y0, x1, y1], m) => [x0 - m, y0 - m, x1 + m, y1 + m];
  const keep = figBox ? [figBox, ...labels.filter(l => l.box).map(l => grow(l.box, 30))] : null;
  shape = keepFigureClusters(shape, w, h, keep);
  const layers = penLayers(img, shape), box = maskBox(shape, w, h);
  const vx0 = box ? Math.max(0, box[0] - pad) : 0, vy0 = box ? Math.max(0, box[1] - pad) : 0;
  const vx1 = box ? Math.min(w, box[2] + pad) : w, vy1 = box ? Math.min(h, box[3] + pad) : h;
  const vw = vx1 - vx0, vh = vy1 - vy0;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx0} ${vy0} ${vw} ${vh}" width="${vw}" height="${vh}"><rect x="${vx0}" y="${vy0}" width="${vw}" height="${vh}" fill="#fff"/>`];
  for (const L of layers) parts.push(`<path fill="${hex(L.color)}" fill-rule="evenodd" d="${maskToPath(L.mask, w, h)}"/>`);
  parts.push("</svg>");
  return { svg: parts.join("\n"), layers: layers.map(L => ({ color: L.color, pixels: L.pixels, chroma: L.chroma })), width: vw, height: vh, view: [vx0, vy0, vw, vh] };
}
