import "katex/dist/katex.min.css";
import "./tokens.css";
import "./fonts.css";
import "./style.css";
import { outputSize, isConvexQuad, warpPerspective } from "./warp.js";
import { cloudEngine, listModels, pickDefaultModel } from "./gemini.js";
import { TRANSCRIPTION_PROMPT } from "./prompt.js";
import { createSettings, requestPersistentStorage } from "./settings.js";
import { nearestCorner, moveCorner } from "./crop-logic.js";
import { openLibrary } from "./library.js";
import { createLibraryUI } from "./library-ui.js";
import { icon } from "./icons.js";
import { createReviewUI } from "./review-ui.js";
import { createReviewSession } from "./review-session.js";
import { createPage } from "./page-view.js";
import { buildBackup, readBackup } from "./backup.js";
import { detectPage } from "./page-detect.js";

const $ = id => document.getElementById(id);
const WORK_MAX = 3000;   // résolution de travail pour le recadrage (l'original reste intact)
const SEND_MAX = 2000;   // grand côté de l'image envoyée à la transcription

// ---------- réglages (enregistrés sur l'appareil, voir settings.js) ----------
const store = createSettings(localStorage);
const settings = new Proxy({}, { get: (_, k) => store.get()[k] }); // lecture : toujours la valeur à jour
const persistent = requestPersistentStorage(navigator); // promesse : true si le navigateur protège nos données

const engine = () => cloudEngine; // un seul moteur : Gemini (Cloud)
const refreshBadge = () => { $("engine-badge").textContent = engine().label + (settings.model ? ` · ${settings.model}` : ""); };

// ---------- navigation ----------
const fitHeader = () => document.documentElement.style.setProperty("--hdr", `${document.querySelector("header").offsetHeight}px`); // barre d'icônes des pages collée sous l'en-tête
fitHeader(); window.addEventListener("resize", fitHeader);
const screens = ["home", "review", "crop", "pages"];
const show = name => {
  screens.forEach(s => { $(`screen-${s}`).hidden = s !== name; });
  const top = name === "home" || name === "review"; // les onglets ne s'affichent que sur les deux écrans de premier niveau
  $("tabs").hidden = !top; document.body.classList.toggle("has-tabs", top);
  $("tab-courses").setAttribute("aria-selected", String(name !== "review")); $("tab-review").setAttribute("aria-selected", String(name === "review"));
  if (name === "review") reviewUI?.refresh(); // la liste se recalcule à chaque ouverture : le jour a pu changer
};
$("btn-settings").append(icon("gear"));
document.querySelectorAll("[data-icon]").forEach(s => s.prepend(icon(s.dataset.icon)));
$("tab-courses").onclick = () => show("home");
$("tab-review").onclick = () => { reviewUI?.leave(); show("review"); };
document.addEventListener("visibilitychange", () => { if (!document.hidden) reviewUI?.refresh(); }); // retour au premier plan (minuit passé)

// ---------- état de la photo en cours de recadrage ----------
let original = null;  // File d'origine, conservé tel quel
let work = null;      // canvas de travail (<= WORK_MAX)
let corners = [];     // [TL,TR,BR,BL] en pixels du canvas de travail

async function loadWorkingCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // applique l'orientation EXIF
    const s = Math.min(1, WORK_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

// ---------- recadrage à 4 coins ----------
const cv = $("crop-canvas");
const ctx = cv.getContext("2d");
let view = { scale: 1 }; // pixels d'affichage par pixel de travail
let drag = -1;        // coin en cours de déplacement (-1 = aucun)
let selected = 0;     // dernier coin sélectionné (mis en évidence)
let dragStart = null; // point de départ du doigt, en pixels de travail
let startCorners = null;
const HANDLE_R = 22; // rayon des poignées (px CSS) : cible tactile de 44 px
const PAD = 22; // marge autour de l'image (px écran) : garde les poignées entièrement visibles et saisissables au bord

function defaultCorners(w, h) {
  const m = 0.03;
  return [{ x: w * m, y: h * m }, { x: w * (1 - m), y: h * m }, { x: w * (1 - m), y: h * (1 - m) }, { x: w * m, y: h * (1 - m) }];
}

// Bords de la page détectés automatiquement (sur une copie réduite) ; null si on n'est pas sûr.
function autoCorners() {
  const s = Math.min(1, 480 / Math.max(work.width, work.height)), c = document.createElement("canvas");
  c.width = Math.round(work.width * s); c.height = Math.round(work.height * s);
  const cx = c.getContext("2d", { willReadFrequently: true }); cx.drawImage(work, 0, 0, c.width, c.height);
  const found = detectPage(cx.getImageData(0, 0, c.width, c.height));
  return found && found.map(p => ({ x: (p.x * work.width) / c.width, y: (p.y * work.height) / c.height }));
}
function applyAutoCorners(announce) {
  const found = autoCorners();
  corners = found || defaultCorners(work.width, work.height);
  const m = $("crop-msg"); m.className = found ? "msg" : "msg err";
  m.textContent = found ? "Bords détectés automatiquement : ajuste les coins si besoin." : (announce ? "Bords non détectés : place les quatre coins sur la page." : "");
}

function layoutCanvas() {
  const maxW = Math.min(cv.parentElement.clientWidth - 16, 820) - 2 * PAD;
  const maxH = window.innerHeight * 0.68 - 2 * PAD;
  view.scale = Math.min(maxW / work.width, maxH / work.height);
  const dpr = window.devicePixelRatio || 1;
  const cssW = work.width * view.scale + 2 * PAD, cssH = work.height * view.scale + 2 * PAD;
  cv.style.width = `${cssW}px`;
  cv.style.height = `${cssH}px`;
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  cv.dataset.dpr = dpr;
  drawCrop();
}

function drawCrop() {
  const dpr = +cv.dataset.dpr || 1, k = view.scale * dpr, pad = PAD * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.drawImage(work, pad, pad, work.width * k, work.height * k);
  cv.dataset.corners = JSON.stringify(corners); // lisible par les tests de bout en bout
  const pts = corners.map(p => ({ x: p.x * k + pad, y: p.y * k + pad }));
  // assombrit l'extérieur du quadrilatère
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, cv.width, cv.height);
  ctx.moveTo(pts[0].x, pts[0].y);
  pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
  ctx.closePath();
  ctx.fillStyle = "rgba(0,0,0,.45)";
  ctx.fill("evenodd");
  ctx.restore();
  // contour
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.lineWidth = 2.5 * dpr;
  ctx.strokeStyle = isConvexQuad(corners) ? "#2dd4bf" : "#ff4d4d";
  ctx.stroke();
  // poignées : le coin sélectionné est plein et plus grand
  pts.forEach((p, i) => {
    const on = i === selected;
    ctx.beginPath();
    ctx.arc(p.x, p.y, (on ? HANDLE_R + 4 : HANDLE_R) * dpr, 0, Math.PI * 2);
    ctx.fillStyle = on ? "rgba(45,212,191,.55)" : "rgba(255,255,255,.3)";
    ctx.fill();
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = on ? "#2dd4bf" : "#fff";
    ctx.stroke();
  });
}

const toWork = e => {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left - PAD) / view.scale, y: (e.clientY - r.top - PAD) / view.scale };
};

// Un appui n'importe où sélectionne le coin le plus proche ; le glisser le déplace du même déplacement que le doigt.
cv.addEventListener("pointerdown", e => {
  dragStart = toWork(e);
  drag = selected = nearestCorner(corners, dragStart);
  startCorners = corners;
  cv.setPointerCapture(e.pointerId);
  e.preventDefault();
  drawCrop();
});
cv.addEventListener("pointermove", e => {
  if (drag < 0) return;
  corners = moveCorner(startCorners, drag, dragStart, toWork(e), work);
  drawCrop();
});
const endDrag = () => { drag = -1; };
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", endDrag);
window.addEventListener("resize", () => { if (!$("screen-crop").hidden) layoutCanvas(); });

$("file").addEventListener("change", async e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  $("home-msg").textContent = "Chargement de la photo…";
  try {
    original = file;
    work = await loadWorkingCanvas(file);
    $("home-msg").textContent = "";
    show("crop");
    applyAutoCorners(true);
    layoutCanvas();
  } catch (err) {
    $("home-msg").textContent = `Impossible de lire cette image : ${err.message}`;
    $("home-msg").className = "msg err";
  }
});

$("crop-auto").onclick = () => { applyAutoCorners(true); drawCrop(); };
$("crop-reset").onclick = () => { corners = [{ x: 0, y: 0 }, { x: work.width, y: 0 }, { x: work.width, y: work.height }, { x: 0, y: work.height }]; drawCrop(); };
$("crop-cancel").onclick = () => { original = work = null; show("home"); };

$("crop-ok").onclick = async () => {
  if (!isConvexQuad(corners)) { $("crop-msg").textContent = "Les coins se croisent : replace-les dans l'ordre (haut-gauche, haut-droit, bas-droit, bas-gauche)."; return; }
  $("crop-msg").textContent = "Redressement de la page…";
  await new Promise(r => setTimeout(r, 30)); // laisse le message s'afficher avant le calcul
  const { w, h } = outputSize(corners, SEND_MAX);
  const src = work.getContext("2d").getImageData(0, 0, work.width, work.height);
  const out = warpPerspective(src, corners, w, h);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").putImageData(new ImageData(out.data, w, h), 0, 0);
  const cropped = await new Promise(res => c.toBlob(res, "image/jpeg", 0.88));
  showDraft(cropped, original);
};

// ---------- réglages : interface ----------
const dlg = $("settings");
$("btn-settings").onclick = () => {
  $("set-key").value = settings.apiKey;
  if (settings.model && ![...$("set-model").options].some(o => o.value === settings.model)) {
    $("set-model").replaceChildren(new Option(settings.model, settings.model));
  }
  $("set-model").value = settings.model;
  keyStatus();
  dlg.showModal();
};
const keyStatus = async () => {
  const msg = $("set-msg");
  msg.className = "msg";
  msg.textContent = store.hasKey()
    ? `✓ Clé enregistrée sur cet appareil (${(await persistent) ? "stockage protégé" : "stockage non protégé : installe KanKre sur l'écran d'accueil"}).`
    : "";
};
$("set-key").oninput = e => { store.update({ apiKey: e.target.value }); keyStatus(); }; // enregistré à chaque frappe / collage
$("set-model").onchange = e => { store.update({ model: e.target.value }); refreshBadge(); };
$("set-load").onclick = async () => {
  const msg = $("set-msg");
  store.update({ apiKey: $("set-key").value });
  msg.className = "msg"; msg.textContent = "Chargement…";
  try {
    const models = await listModels(settings.apiKey);
    $("set-model").replaceChildren(...models.map(m => new Option(m, m))); // jamais interprété comme du HTML
    store.update({ model: models.includes(settings.model) ? settings.model : pickDefaultModel(models) });
    $("set-model").value = settings.model;
    refreshBadge();
    msg.textContent = `${models.length} modèles disponibles.`;
  } catch (err) { msg.className = "msg err"; msg.textContent = err.message; }
};

refreshBadge();
show("home");
if (!store.hasKey()) $("home-msg").textContent = "Pour commencer : ouvre les Réglages et colle ta clé API Gemini (une seule fois, elle reste sur cet appareil).";

// ---------- pages : brouillon (nouvelle page) et chapitre (pages à la suite, défilement) ----------
let lib = null, libUI = null, reviewUI = null, pages = [], observer = null, indexTimer = null, lastIdx = -1;
const pagesBox = $("pages"), indicator = $("page-indicator");
const deps = {
  engine, settings, prompt: TRANSCRIPTION_PROMPT,
  get lib() { return lib; },
  askWhere: markdown => libUI.askWhere($("save-dlg"), markdown),
  onHome: () => goHome(),
  onSaved: (chapterId, noteId) => openChapter(chapterId, noteId),
  async onDelete(page) {
    if (!confirm("Supprimer cette page et ses photos ? Cette action est définitive.")) return;
    try { await lib.remove("note", page.noteId); } catch (e) { $("home-msg").textContent = e.message; return; }
    observer?.unobserve(page.el); page.destroy(false); page.el.remove();
    pages = pages.filter(p => p !== page);
    if (!pages.length) { goHome(); return; }
    pages.forEach((p, i) => p.setNumber(i + 1, pages.length));
    lastIdx = currentPageIndex();
  },
};
function clearPages() {
  observer?.disconnect(); observer = null; lastIdx = -1;
  pages.forEach(p => p.destroy()); pages = []; pagesBox.replaceChildren();
  indicator.classList.remove("show");
}
function goHome() { clearPages(); original = work = null; show("home"); libUI?.refresh(); reviewUI?.refresh(); }
function showDraft(cropped, originalFile) {
  clearPages();
  $("chapter-title").textContent = "Nouvelle page";
  $("add-page").hidden = true;
  const page = createPage(deps, { draft: true, cropped, original: originalFile });
  pages = [page]; pagesBox.append(page.el);
  show("pages"); window.scrollTo(0, 0);
  page.transcribe();
}
async function openChapter(chapterId, focusNoteId) {
  const tree = await lib.tree();
  const subject = tree.find(s => s.chapters.some(c => c.id === chapterId)), chapter = subject?.chapters.find(c => c.id === chapterId);
  if (!chapter) throw new Error("Chapitre introuvable.");
  clearPages();
  $("chapter-title").textContent = `${subject.name} › ${chapter.name}`;
  $("add-page").hidden = false;
  $("add-page").onclick = () => { localStorage.setItem("kankre.last", JSON.stringify({ subjectId: subject.id, chapterId })); $("file").click(); };
  pages = chapter.notes.map((n, i) => { const p = createPage(deps, { noteId: n.id }); p.setNumber(i + 1, chapter.notes.length); return p; });
  pages.forEach(p => pagesBox.append(p.el));
  show("pages"); window.scrollTo(0, 0);
  // les pages au-dessus de celle qu'on ouvre sont chargées d'abord (sinon la page « saute » quand elles s'affichent)
  const focus = pages.findIndex(p => p.noteId === focusNoteId);
  for (let i = 0; i <= focus; i++) await pages[i].activate();
  if (focus > 0) pages[focus].el.scrollIntoView();
  observer = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) pages.find(p => p.el === e.target)?.activate(); }), { rootMargin: "150% 0px" });
  pages.forEach(p => observer.observe(p.el));
  lastIdx = currentPageIndex();
}

// ---------- indicateur « Page n / N » (comme Word) : apparaît quand on change de page, disparaît au bout de 2 s ----------
const currentPageIndex = () => {
  let idx = 0;
  pages.forEach((p, i) => { if (p.el.getBoundingClientRect().top <= window.innerHeight * 0.35) idx = i; });
  return idx;
};
let scrollQueued = false;
window.addEventListener("scroll", () => {
  if (scrollQueued || pages.length < 2 || $("screen-pages").hidden) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    const idx = currentPageIndex();
    if (idx === lastIdx) return;
    lastIdx = idx;
    indicator.textContent = `Page ${idx + 1} / ${pages.length}`;
    indicator.classList.add("show");
    clearTimeout(indexTimer);
    indexTimer = setTimeout(() => indicator.classList.remove("show"), 2000);
  });
}, { passive: true });

// ---------- bibliothèque (matières > chapitres > notes), enregistrée sur l'appareil ----------
(async () => {
  try {
    lib = await openLibrary();
    libUI = createLibraryUI({
      lib, root: $("library"), onOpen: (noteId, chapterId) => openChapter(chapterId, noteId),
      onError: m => { $("home-msg").className = "msg err"; $("home-msg").textContent = m; },
    });
    await libUI.refresh();
    const session = createReviewSession({
      lib, root: $("review-session"),
      onClose: () => { $("review-session").hidden = true; $("review-list").hidden = false; reviewUI.refresh(); window.scrollTo(0, 0); },
      onChange: () => reviewUI.refresh(), // met à jour la pastille et la liste pendant la séance
      onError: e => { $("home-msg").className = "msg err"; $("home-msg").textContent = e.message ?? String(e); },
    });
    reviewUI = createReviewUI({
      lib, root: $("review-list"), badge: $("review-badge"),
      onStart: group => { $("review-list").hidden = true; $("review-session").hidden = false; session.start(group); window.scrollTo(0, 0); },
      onError: m => { $("home-msg").className = "msg err"; $("home-msg").textContent = m.message ?? String(m); },
    });
    await reviewUI.refresh();
    let searchTimer = 0, searchSeq = 0;
    $("search").addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        const q = $("search").value, seq = ++searchSeq, box = $("search-results");
        const res = q.trim() ? await lib.search(q) : null;
        if (seq !== searchSeq) return; // une frappe plus récente a pris le relais
        box.hidden = !res; // l'arborescence reste affichée sous les résultats
        if (!res) return;
        box.replaceChildren(...(res.length ? res.map(r => {
          const li = document.createElement("li"), b = document.createElement("button"), t = document.createElement("strong"), p = document.createElement("small"), s = document.createElement("span");
          b.type = "button"; t.textContent = r.title; p.textContent = r.path;
          s.append(...r.parts.map(seg => { if (!seg.bold) return document.createTextNode(seg.text); const m = document.createElement("b"); m.textContent = seg.text; return m; })); // jamais du HTML
          b.append(t, p, s); b.onclick = () => openChapter(r.chapterId, r.noteId); li.append(b); return li;
        }) : [Object.assign(document.createElement("li"), { textContent: "Aucun résultat.", className: "none" })]));
      }, 150);
    });
  } catch (e) { $("library").textContent = `Bibliothèque indisponible : ${e.message}`; }
})();
// ---------- sauvegarde ZIP (réglages > Sauvegarde) ----------
{
  const msg = (text, err = false) => { const m = $("bk-msg"); m.textContent = text; m.className = err ? "msg err" : "msg"; };
  let url = null;
  const mb = n => (n / 1048576 < 10 ? (n / 1048576).toFixed(1) : Math.round(n / 1048576)) + " Mo";
  $("bk-export").onclick = async () => {
    if (!lib) { msg("La bibliothèque n'est pas disponible.", true); return; }
    $("bk-save").hidden = true; msg("Préparation de la sauvegarde…");
    try {
      const zip = await buildBackup(lib), file = new File([zip], `kankre-${new Date().toISOString().slice(0, 10)}.zip`, { type: "application/zip" });
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file);
      const a = $("bk-link"); a.href = url; a.download = file.name;
      $("bk-share").hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
      $("bk-share").onclick = () => navigator.share({ files: [file], title: "Sauvegarde KanKre" }).catch(() => {});
      $("bk-save").hidden = false; msg(`Sauvegarde prête : ${file.name} (${mb(file.size)}). Touche « Enregistrer le fichier ».`);
    } catch (e) { msg(`Export impossible : ${e.message || e}`, true); }
  };
  $("bk-file").onchange = async e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    msg("Lecture de la sauvegarde…");
    try {
      const r = await lib.restore(await readBackup(new Uint8Array(await f.arrayBuffer())));
      await libUI.refresh();
      msg(`Import terminé : ${r.notes} page(s) ajoutée(s), ${r.skipped} déjà présente(s).`);
    } catch (err) { msg(err.message || String(err), true); }
  };
}

// ---------- hors ligne : service worker (généré au build ; absent en développement) ----------
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => { /* l'app fonctionne quand même, simplement sans cache hors ligne */ });
