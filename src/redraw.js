// Pont entre l'application et le vectoriseur : découpe le schéma à la taille de travail, convertit les libellés
// (box_2d du modèle -> pixels de travail), lance le calcul dans un Worker (ou sur le fil principal en secours).
import { workSize, vectorizeFigure } from "./vectorize.js";

/**
 * Libellés du modèle {text, kind, box:[ymin,xmin,ymax,xmax] sur 0-1000 de la page} -> libellés en pixels de travail du
 * recadrage {x,y,w,h} (pixels de la page) : {text, kind, box:[x0,y0,x1,y1]}. Les libellés sans boîte valide sont ignorés
 * (ils restent dans la liste de libellés de l'interface). Les boîtes sont bornées au recadrage.
 */
/** Bo�te box_2d du mod�le -> [x0,y0,x1,y1] en pixels de travail, born�e au recadrage ; null si invalide ou vide. */
export function boxToWork(box, rect, pageW, pageH, scale) {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const W = Math.round(rect.w * scale), H = Math.round(rect.h * scale);
  const [ymin, xmin, ymax, xmax] = box;
  const cx = v => Math.min(W, Math.max(0, Math.round(((v / 1000) * pageW - rect.x) * scale)));
  const cy = v => Math.min(H, Math.max(0, Math.round(((v / 1000) * pageH - rect.y) * scale)));
  const b = [cx(xmin), cy(ymin), cx(xmax), cy(ymax)];
  return b[2] > b[0] && b[3] > b[1] ? b : null;
}

export function labelsToWork(labels, rect, pageW, pageH, scale) {
  const out = [], W = Math.round(rect.w * scale), H = Math.round(rect.h * scale);
  for (const l of labels) {
    if (!Array.isArray(l.box) || l.box.length !== 4) continue;
    const [ymin, xmin, ymax, xmax] = l.box;
    const cx = v => Math.min(W, Math.max(0, Math.round(((v / 1000) * pageW - rect.x) * scale)));
    const cy = v => Math.min(H, Math.max(0, Math.round(((v / 1000) * pageH - rect.y) * scale)));
    const box = [cx(xmin), cy(ymin), cx(xmax), cy(ymax)];
    if (box[2] > box[0] && box[3] > box[1]) out.push({ text: l.text, kind: l.kind, box });
  }
  return out;
}

let worker = null, nextId = 1;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./vectorize.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    if (!p) return;
    pending.delete(data.id);
    data.ok ? p.resolve({ svg: data.svg, view: data.view }) : p.reject(new Error(data.error));
  };
  worker.onerror = e => { // le Worker est inutilisable : on échoue tout ce qui attend, le suivant repartira à zéro
    pending.forEach(p => p.reject(new Error(e.message || "Worker en échec")));
    pending.clear(); worker = null;
  };
  return worker;
}

/** Résultat du redessin : le SVG et le rectangle (pixels de la page) que ce SVG couvre, plus serré que le recadrage de départ. */
function finish(svg, view, rect, scale) {
  const x = Math.round(rect.x + view[0] / scale), y = Math.round(rect.y + view[1] / scale);
  return { svg, rect: { x, y, w: Math.max(1, Math.round(view[2] / scale)), h: Math.max(1, Math.round(view[3] / scale)) } };
}

/**
 * Redessine le schéma découpé : bitmap de la page, rectangle {x,y,w,h}, libellés du modèle. Renvoie { svg, rect }.
 * Rejette en cas d'échec : l'appelant garde alors l'original.
 */
export async function redrawFigure(bmp, rect, labels, figBox = null) {
  const ws = workSize(rect.w, rect.h);
  const c = document.createElement("canvas");
  c.width = ws.w; c.height = ws.h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, ws.w, ws.h);
  ctx.drawImage(bmp, rect.x, rect.y, rect.w, rect.h, 0, 0, ws.w, ws.h);
  const id = ctx.getImageData(0, 0, ws.w, ws.h);
  const work = labelsToWork(labels, rect, bmp.width, bmp.height, ws.w / rect.w);
  const fb = boxToWork(figBox, rect, bmp.width, bmp.height, ws.w / rect.w);
  if (typeof Worker === "undefined") { const o = vectorizeFigure(id, work, [], fb); return finish(o.svg, o.view, rect, ws.w / rect.w); } // secours : sur le fil principal
  return new Promise((resolve, reject) => {
    const jobId = nextId++;
    pending.set(jobId, { resolve: o => resolve(finish(o.svg, o.view, rect, ws.w / rect.w)), reject });
    try {
      getWorker().postMessage({ id: jobId, width: id.width, height: id.height, buffer: id.data.buffer, labels: work, ignore: [], figBox: fb }, [id.data.buffer]);
    } catch (e) { pending.delete(jobId); reject(e); }
  });
}
