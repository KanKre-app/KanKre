// Schémas détectés dans une page : lecture des blocs ```figure renvoyés par le modèle, découpe dans la photo, affichage.
// Les coordonnées du modèle sont box_2d = [ymin, xmin, ymax, xmax], normalisées de 0 à 1000 (documentation Gemini).
//
// Format d'un bloc (lignes « clé: valeur », sans JSON : les antislashs du LaTeX y restent intacts) :
//   box: ymin xmin ymax xmax
//   caption: description courte
//   label: ymin xmin ymax xmax | text | burned
//   label: ymin xmin ymax xmax | math | T_{high}
import katex from "katex";
import { sanitize } from "./render.js";
import { redrawFigure } from "./redraw.js";

const SCALE = 1000, OVERSHOOT = 50; // le modèle déborde parfois de quelques unités
const MAX_LABELS = 200, MAX_TEXT = 300;
const MERGE_GAP = 150; // distance max (unités 0-1000) pour rattacher un libellé orphelin à un schéma

function validBox(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every(v => typeof v === "number" && Number.isFinite(v))) return null;
  if (b.some(v => v < -OVERSHOOT || v > SCALE + OVERSHOOT)) return null; // très hors échelle : probablement des pixels
  const [ymin, xmin, ymax, xmax] = b;
  return ymax > ymin && xmax > xmin ? b : null;
}

/**
 * Convertit une boîte du modèle en rectangle de pixels {x,y,w,h} (entiers), avec une marge proportionnelle à la taille
 * de la boîte, sans sortir de l'image. Renvoie null si la boîte est invalide ou trop petite pour être un schéma.
 */
export function boxToPixels(box, imgW, imgH, margin = 0.03) {
  if (!validBox(box)) return null;
  const c = v => Math.min(SCALE, Math.max(0, v));
  const [ymin, xmin, ymax, xmax] = box.map(c);
  if (ymax <= ymin || xmax <= xmin) return null;
  if (((ymax - ymin) * (xmax - xmin)) / (SCALE * SCALE) < 0.005) return null; // < 0,5 % de la page : du bruit
  let x0 = (xmin / SCALE) * imgW, x1 = (xmax / SCALE) * imgW;
  let y0 = (ymin / SCALE) * imgH, y1 = (ymax / SCALE) * imgH;
  const mx = (x1 - x0) * margin, my = (y1 - y0) * margin;
  x0 = Math.max(0, x0 - mx); x1 = Math.min(imgW, x1 + mx);
  y0 = Math.max(0, y0 - my); y1 = Math.min(imgH, y1 + my);
  const x = Math.round(x0), y = Math.round(y0);
  return { x, y, w: Math.round(x1) - x, h: Math.round(y1) - y };
}

const str = v => (typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : "");
const numbers = s => (s.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
const boxFrom = s => { const n = numbers(s); return n.length === 4 ? validBox(n) : null; };

function parseJsonBlock(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const labels = (Array.isArray(o.labels) ? o.labels : [])
    .filter(l => l && typeof l === "object" && str(l.text))
    .slice(0, MAX_LABELS)
    .map(l => ({ text: str(l.text), box: validBox(l.box_2d), kind: l.kind === "math" ? "math" : "text" }));
  return { box: validBox(o.box_2d), caption: str(o.caption), labels };
}

/**
 * Lit le contenu d'un bloc ```figure. Renvoie null si rien d'exploitable (le bloc est alors signalé comme illisible).
 * Accepte aussi l'ancien format JSON, en secours.
 */
export function parseFigureBlock(text) {
  const t = String(text ?? "").trim();
  if (t.startsWith("{")) { try { return parseJsonBlock(JSON.parse(t)); } catch { return null; } }
  let box = null, caption = "", seen = false;
  const labels = [];
  for (const raw of t.split(/\r?\n/)) {
    const m = raw.match(/^\s*([A-Za-z_0-9]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), value = m[2];
    if (key === "box" || key === "box_2d") { box = boxFrom(value); seen = true; }
    else if (key === "caption") { caption = str(value); seen = true; }
    else if (key === "label") {
      seen = true;
      const parts = value.split("|");
      let lbox = null, kind = "text", label;
      if (parts.length >= 3) { lbox = boxFrom(parts[0]); kind = parts[1].trim().toLowerCase() === "math" ? "math" : "text"; label = parts.slice(2).join("|"); }
      else if (parts.length === 2) { lbox = boxFrom(parts[0]); label = parts[1]; }
      else label = value;
      label = str(label);
      if (label && labels.length < MAX_LABELS) labels.push({ text: label, box: lbox, kind });
    }
  }
  return seen ? { box, caption, labels } : null;
}

/** Boîte englobant le dessin ET tous ses libellés (pour ne pas couper les textes situés autour). null si aucune boîte. */
export function figureBounds(fig) {
  const boxes = [fig.box, ...fig.labels.map(l => l.box)].filter(Boolean);
  if (!boxes.length) return null;
  const c = v => Math.min(SCALE, Math.max(0, v));
  return [
    c(Math.min(...boxes.map(b => b[0]))), c(Math.min(...boxes.map(b => b[1]))),
    c(Math.max(...boxes.map(b => b[2]))), c(Math.max(...boxes.map(b => b[3]))),
  ];
}

const boxDistance = (a, b) => Math.hypot(
  Math.max(0, a[1] - b[3], b[1] - a[3]),
  Math.max(0, a[0] - b[2], b[0] - a[2]),
);

/**
 * Le modèle crée parfois un « schéma » qui n'est qu'un libellé (ex. « flame front », « DTD »). Chaque libellé positionné
 * d'un bloc sans boîte est rattaché au schéma positionné le plus proche (distance <= MERGE_GAP). Un bloc dont tous les
 * libellés ont été rattachés est marqué `merged` (à ne pas afficher). Ne modifie pas l'entrée ; ignore les null.
 */
export function mergeOrphanLabels(figs, maxGap = MERGE_GAP) {
  const out = figs.map(f => (f ? { ...f, labels: [...f.labels] } : f));
  const targets = out.filter(f => f && f.box);
  for (const o of out) {
    if (!o || o.box || !o.labels.length) continue;
    const keep = [];
    for (const l of o.labels) {
      let best = null, bestD = Infinity;
      if (l.box) for (const t of targets) { const d = boxDistance(l.box, figureBounds(t)); if (d < bestD) { bestD = d; best = t; } }
      if (best && bestD <= maxGap) best.labels.push(l); else keep.push(l);
    }
    if (!keep.length) o.merged = true;
    o.labels = keep;
  }
  return out;
}

// ---------- affichage (navigateur) ----------
const bitmaps = new WeakMap(); // page (Blob) -> ImageBitmap décodé une seule fois
let urls = []; // sac d'URL par défaut ; chaque page en fournit un à elle pour ne pas révoquer celles des autres pages

/** Libère les images découpées créées par le dernier affichage. */
export function revokeFigureUrls(bag = urls) { bag.splice(0).forEach(u => URL.revokeObjectURL(u)); }

async function pageBitmap(pageBlob) {
  let bmp = bitmaps.get(pageBlob);
  if (!bmp) { bmp = await createImageBitmap(pageBlob); bitmaps.set(pageBlob, bmp); }
  return bmp;
}

async function cropToUrl(bmp, r, bag) {
  const c = document.createElement("canvas");
  c.width = r.w; c.height = r.h;
  c.getContext("2d").drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.92));
  const url = URL.createObjectURL(blob);
  bag.push(url);
  return url;
}

const el = (tag, props = {}, children = []) => {
  const e = Object.assign(document.createElement(tag), props);
  children.forEach(c => e.append(c));
  return e;
};

function labelItem(l) {
  const li = el("li");
  if (l.kind === "math") {
    // KaTeX échappe son entrée ; on assainit quand même la sortie.
    li.innerHTML = sanitize(katex.renderToString(l.text, { throwOnError: false, output: "htmlAndMathml" }));
    li.title = l.text;
  } else li.textContent = l.text;
  return li;
}

/**
 * Remplace chaque bloc <figure class="figure"> par : le schéma découpé dans la photo (dessin + libellés), une bascule
 * Original / Redessiné (redessin automatique en arrière-plan, affiché dès qu'il est prêt), la légende et la liste des libellés.
 * Tout est construit par DOM : aucun texte du modèle n'est interprété comme du HTML.
 * Renvoie { unreadable } : nombre de blocs que le modèle n'a pas écrits au bon format.
 */
export async function hydrateFigures(root, pageBlob, bag = urls) {
  const nodes = [...root.querySelectorAll("figure.figure")];
  const raws = nodes.map(n => n.querySelector(".figure-data")?.textContent ?? "");
  const figs = mergeOrphanLabels(raws.map(parseFigureBlock));
  const bmp = nodes.length ? await pageBitmap(pageBlob).catch(() => null) : null;
  let unreadable = 0;

  for (let i = 0; i < nodes.length; i++) {
    const fig = nodes[i], data = figs[i];
    if (data?.merged) { fig.remove(); continue; }
    fig.replaceChildren();
    if (!data) {
      unreadable++;
      fig.append(
        el("p", { className: "err", textContent: "Schéma illisible : le modèle n'a pas respecté le format." }),
        el("details", {}, [el("summary", { textContent: "Voir le bloc brut" }), el("pre", { textContent: raws[i].slice(0, 2000) })]),
      );
      continue;
    }
    const bounds = figureBounds(data);
    const rect = bmp && bounds ? boxToPixels(bounds, bmp.width, bmp.height) : null;
    if (rect) {
      const img = el("img", { alt: data.caption || "Schéma de la page", className: "fig-img" });
      const originalUrl = await cropToUrl(bmp, rect, bag);
      img.src = originalUrl;
      const bOrig = el("button", { type: "button", className: "on", textContent: "Original" });
      const bRedo = el("button", { type: "button", disabled: true, title: "Analyse du dessin en cours", textContent: "Redessin en cours…" });
      fig.append(img, el("div", { className: "fig-bar" }, [bOrig, bRedo]));
      let redoUrl = null;
      const show = redo => {
        img.src = redo ? redoUrl : originalUrl;
        bOrig.classList.toggle("on", !redo);
        bRedo.classList.toggle("on", redo);
      };
      bOrig.addEventListener("click", () => show(false));
      bRedo.addEventListener("click", () => show(true));
      // Redessin automatique de chaque schéma (local, gratuit) ; en cas d'échec l'original reste affiché.
      redrawFigure(bmp, rect, data.labels, data.box).then(({ svg }) => {
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        bag.push(url); redoUrl = url;
        bRedo.disabled = false; bRedo.title = ""; bRedo.textContent = "Redessiné";
        show(true);
      }).catch(() => { bRedo.title = "Le redessin a échoué : l'original est conservé"; bRedo.textContent = "Redessin indisponible"; });
    } else {
      fig.append(el("p", { className: "msg", textContent: "Position du schéma non fournie : schéma non découpé." }));
    }
    if (data.caption) fig.append(el("figcaption", { textContent: data.caption }));
    if (data.labels.length) {
      fig.append(el("details", { className: "fig-labels" }, [
        el("summary", { textContent: `Libellés (${data.labels.length})` }),
        el("ul", {}, data.labels.map(labelItem)),
      ]));
    }
  }
  return { unreadable };
}
