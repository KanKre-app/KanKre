// Schémas détectés dans une page : lecture des blocs ```figure renvoyés par le modèle, découpe dans la photo, affichage.
// Les coordonnées du modèle sont box_2d = [ymin, xmin, ymax, xmax], normalisées de 0 à 1000 (documentation Gemini).

const SCALE = 1000, OVERSHOOT = 50; // le modèle déborde parfois de quelques unités
const MAX_LABELS = 200, MAX_TEXT = 300;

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

/** Lit le contenu JSON d'un bloc ```figure. Renvoie null si ce n'est pas un objet JSON exploitable. */
export function parseFigureBlock(text) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const str = v => (typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : "");
  const labels = (Array.isArray(o.labels) ? o.labels : [])
    .filter(l => l && typeof l === "object" && str(l.text))
    .slice(0, MAX_LABELS)
    .map(l => ({ text: str(l.text), box: validBox(l.box_2d) }));
  return { box: validBox(o.box_2d), caption: str(o.caption), labels };
}

// ---------- affichage (navigateur) ----------
const bitmaps = new WeakMap(); // page (Blob) -> ImageBitmap décodé une seule fois
let urls = [];

/** Libère les images découpées créées par le dernier affichage. */
export function revokeFigureUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }

async function cropToUrl(pageBlob, rect) {
  let bmp = bitmaps.get(pageBlob);
  if (!bmp) { bmp = await createImageBitmap(pageBlob); bitmaps.set(pageBlob, bmp); }
  const r = typeof rect === "function" ? rect(bmp) : rect;
  const c = document.createElement("canvas");
  c.width = r.w; c.height = r.h;
  c.getContext("2d").drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.92));
  const url = URL.createObjectURL(blob);
  urls.push(url);
  return url;
}

const el = (tag, props = {}, children = []) => {
  const e = Object.assign(document.createElement(tag), props);
  children.forEach(c => e.append(c));
  return e;
};

/**
 * Remplace chaque bloc <figure class="figure"> par : le schéma découpé dans la photo (original), une bascule
 * Original / Redessiné (le redessin viendra plus tard : bouton désactivé), la légende et la liste des libellés.
 * Tout est construit par DOM (textContent) : aucun texte du modèle n'est interprété comme du HTML.
 */
export async function hydrateFigures(root, pageBlob) {
  for (const fig of root.querySelectorAll("figure.figure")) {
    const data = parseFigureBlock(fig.querySelector(".figure-data")?.textContent ?? "");
    fig.replaceChildren();
    if (!data) { fig.append(el("p", { className: "err", textContent: "Schéma illisible (données invalides)." })); continue; }

    let rect = null;
    const probe = await createImageBitmap(pageBlob).then(b => { bitmaps.set(pageBlob, b); return b; }).catch(() => null);
    if (probe && data.box) rect = boxToPixels(data.box, probe.width, probe.height);

    if (rect) {
      const img = el("img", { alt: data.caption || "Schéma de la page", className: "fig-img" });
      img.src = await cropToUrl(pageBlob, rect);
      fig.append(img, el("div", { className: "fig-bar" }, [
        el("button", { type: "button", className: "on", textContent: "Original" }),
        el("button", { type: "button", disabled: true, title: "Pas encore disponible", textContent: "Redessiné (bientôt)" }),
      ]));
    } else {
      fig.append(el("p", { className: "msg", textContent: "Position du schéma non fournie : schéma non découpé." }));
    }
    if (data.caption) fig.append(el("figcaption", { textContent: data.caption }));
    if (data.labels.length) {
      fig.append(el("details", { className: "fig-labels" }, [
        el("summary", { textContent: `Libellés (${data.labels.length})` }),
        el("ul", {}, data.labels.map(l => el("li", { textContent: l.text }))),
      ]));
    }
  }
}
