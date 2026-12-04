// Détection automatique des bords de la page : renvoie les 4 coins [haut-gauche, haut-droit, bas-droit, bas-gauche] en pixels
// de l'image reçue, ou null si l'on n'est pas sûr (l'appelant garde alors son cadre par défaut). Fonction pure, sans DOM.
// Principe : la feuille est la plus grande tache claire de la photo (seuil d'Otsu sur la luminance), l'écriture est comblée,
// puis les quatre coins sont les points extrêmes de la tache dans les deux diagonales. Rien n'est renvoyé si le résultat
// n'a pas l'allure d'une feuille (contraste trop faible, taille, forme).
import { isConvexQuad } from "./warp.js";

const SMALL = 240;        // plus grand côté de l'image d'analyse
const MIN_CONTRAST = 35;  // écart minimal de luminance moyenne entre feuille et fond
const MIN_AREA = 0.2;     // part minimale de la photo occupée par la feuille
const MIN_FILL = 0.8;     // part du quadrilatère réellement couverte par la tache (sinon forme douteuse)
const SNAP = 0.03;        // coins à moins de 3 % de ceux de la photo : la page remplit le cadre

function downscale(img) {
  const k = Math.min(1, SMALL / Math.max(img.width, img.height)), w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
  const sum = new Float64Array(w * h), cnt = new Float64Array(w * h);
  for (let y = 0; y < img.height; y++) {
    const ty = Math.min(h - 1, Math.floor((y * h) / img.height));
    for (let x = 0; x < img.width; x++) {
      const tx = Math.min(w - 1, Math.floor((x * w) / img.width)), i = (y * img.width + x) * 4, o = ty * w + tx;
      sum[o] += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]; cnt[o]++;
    }
  }
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = cnt[i] ? sum[i] / cnt[i] : 0;
  return { g, w, h };
}

function blur3(g, w, h) {
  const out = new Float32Array(g.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g[yy * w + xx]; n++; } }
    out[y * w + x] = s / n;
  }
  return out;
}

function otsu(g) {
  const hist = new Float64Array(256); g.forEach(v => hist[Math.max(0, Math.min(255, Math.round(v)))]++);
  const total = g.length; let sumAll = 0; for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let wB = 0, sumB = 0, best = -1, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sumAll - sumB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  return thr;
}

// morphologie en boîte (rayon r) ; hors image = valeur `outside` (1 pour l'érosion : les bords ne sont pas rongés)
function box(mask, w, h, r, wantAny, outside) {
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let hit = wantAny ? 0 : 1;
    for (let d = -r; d <= r; d++) { const xx = x + d, v = xx < 0 || xx >= w ? outside : mask[y * w + xx]; if (wantAny ? v : !v) { hit = wantAny ? 1 : 0; break; } }
    tmp[y * w + x] = hit;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let hit = wantAny ? 0 : 1;
    for (let d = -r; d <= r; d++) { const yy = y + d, v = yy < 0 || yy >= h ? outside : tmp[yy * w + x]; if (wantAny ? v : !v) { hit = wantAny ? 1 : 0; break; } }
    out[y * w + x] = hit;
  }
  return out;
}
const close = (m, w, h, r) => box(box(m, w, h, r, true, 0), w, h, r, false, 1);

function fillHoles(mask, w, h) { // les zones « fond » non reliées au bord de l'image sont des trous dans la feuille
  const reach = new Uint8Array(mask.length), stack = [];
  const push = i => { if (!mask[i] && !reach[i]) { reach[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (y > 0) push(i - w); if (y < h - 1) push(i + w);
  }
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] || !reach[i] ? 1 : 0;
  return out;
}

function largest(mask, w, h) { // plus grande composante connexe (4-voisins) : liste des pixels
  const seen = new Uint8Array(mask.length); let best = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const comp = [], stack = [s]; seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(); comp.push(i); const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) if (j >= 0 && mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    if (comp.length > best.length) best = comp;
  }
  return best;
}

const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

/** img : { data: RGBA, width, height } (ImageData accepté). Renvoie [{x,y} x4] ou null. */
export function detectPage(img) {
  if (!img || img.width < 8 || img.height < 8) return null;
  const { g: g0, w, h } = downscale(img), g = blur3(g0, w, h), thr = otsu(g);
  let sb = 0, nb = 0, sf = 0, nf = 0;
  for (const v of g) { if (v > thr) { sf += v; nf++; } else { sb += v; nb++; } }
  if (!nb || !nf || sf / nf - sb / nb < MIN_CONTRAST) return null; // pas de vrai contraste feuille / fond
  let mask = new Uint8Array(w * h); for (let i = 0; i < mask.length; i++) mask[i] = g[i] > thr ? 1 : 0;
  mask = fillHoles(close(mask, w, h, 3), w, h);
  const comp = largest(mask, w, h);
  if (comp.length < MIN_AREA * w * h) return null;
  let tl, tr, br, bl, a = [Infinity, 0], b = [-Infinity, 0], c = [-Infinity, 0], d = [Infinity, 0];
  for (const i of comp) {
    const x = i % w, y = (i / w) | 0, s = x + y, df = x - y;
    if (s < a[0]) { a = [s, i]; } if (df > b[0]) { b = [df, i]; } if (s > c[0]) { c = [s, i]; } if (df < d[0]) { d = [df, i]; }
  }
  const at = (i, ox, oy) => ({ x: (i % w) + ox, y: ((i / w) | 0) + oy });
  const q = [at(a[1], 0, 0), at(b[1], 1, 0), at(c[1], 1, 1), at(d[1], 0, 1)];
  if (!isConvexQuad(q)) return null;
  const qa = area(q);
  if (qa < MIN_AREA * w * h || comp.length / qa < MIN_FILL) return null;
  const full = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  const out = q.every((p, i) => Math.hypot(p.x - full[i].x, p.y - full[i].y) < SNAP * Math.max(w, h)) ? full : q;
  return out.map(p => ({ x: (p.x * img.width) / w, y: (p.y * img.height) / h }));
}