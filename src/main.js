import "katex/dist/katex.min.css";
import "./style.css";
import { outputSize, isConvexQuad, warpPerspective } from "./warp.js";
import { renderMarkdown, hydrateDiagrams } from "./render.js";
import { hydrateFigures, revokeFigureUrls } from "./figures.js";
import { cloudEngine, listModels, pickDefaultModel } from "./gemini.js";
import { TRANSCRIPTION_PROMPT } from "./prompt.js";
import { createSettings, requestPersistentStorage } from "./settings.js";
import { nearestCorner, moveCorner } from "./crop-logic.js";
import { openLibrary } from "./library.js";
import { createLibraryUI } from "./library-ui.js";

const $ = id => document.getElementById(id);
const WORK_MAX = 3000;   // résolution de travail pour le recadrage (l'original reste intact)
const SEND_MAX = 2000;   // grand côté de l'image envoyée à la transcription

// ---------- réglages (enregistrés sur l'appareil, voir settings.js) ----------
const store = createSettings(localStorage);
const settings = new Proxy({}, { get: (_, k) => store.get()[k] }); // lecture : toujours la valeur à jour
const persistent = requestPersistentStorage(navigator); // promesse : true si le navigateur protège nos données

const engines = {
  cloud: cloudEngine,
  local: { id: "local", label: "Local", async transcribe() { throw new Error("Le moteur local n'est pas encore disponible."); } },
};
const engine = () => engines[settings.engine] || cloudEngine;
const refreshBadge = () => { $("engine-badge").textContent = engine().label + (settings.model && settings.engine === "cloud" ? ` · ${settings.model}` : ""); };

// ---------- navigation ----------
const screens = ["home", "crop", "result"];
const show = name => screens.forEach(s => { $(`screen-${s}`).hidden = s !== name; });

// ---------- état de la page en cours ----------
let original = null;  // File d'origine, conservé tel quel
let work = null;      // canvas de travail (<= WORK_MAX)
let corners = [];     // [TL,TR,BR,BL] en pixels du canvas de travail
let cropped = null;   // Blob JPEG recadré
let croppedUrl = null;
let noteId = null;    // id de la note enregistrée correspondant à la page affichée (null = pas encore enregistrée)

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
const HANDLE_R = 16;
const PAD = 22; // marge autour de l'image (px écran) : garde les poignées entièrement visibles et saisissables au bord

function defaultCorners(w, h) {
  const m = 0.03;
  return [{ x: w * m, y: h * m }, { x: w * (1 - m), y: h * m }, { x: w * (1 - m), y: h * (1 - m) }, { x: w * m, y: h * (1 - m) }];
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
    corners = defaultCorners(work.width, work.height);
    $("home-msg").textContent = "";
    $("crop-msg").textContent = "";
    show("crop");
    layoutCanvas();
  } catch (err) {
    $("home-msg").textContent = `Impossible de lire cette image : ${err.message}`;
    $("home-msg").className = "msg err";
  }
});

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
  cropped = await new Promise(res => c.toBlob(res, "image/jpeg", 0.88));
  noteId = null; setSaveState();
  if (croppedUrl) URL.revokeObjectURL(croppedUrl);
  croppedUrl = URL.createObjectURL(cropped);
  $("result-img").src = croppedUrl;
  $("md").value = "";
  $("tab-note").innerHTML = "";
  showTab("note");
  show("result");
  transcribe();
};

// ---------- transcription et affichage ----------
async function transcribe(isRetry = false) {
  const msg = $("result-msg");
  msg.className = "msg";
  msg.textContent = `${isRetry ? "Nouvel essai : transcription" : "Transcription"} en cours (${engine().label})…`;
  $("res-retry").disabled = true;
  const t0 = performance.now();
  try {
    const r = await engine().transcribe({ image: cropped, prompt: TRANSCRIPTION_PROMPT, settings });
    $("md").value = r.text;
    if (noteId) autosave();
    const { unreadable } = await renderNote();
    // Le modèle écrit parfois un schéma au mauvais format : un seul nouvel essai automatique (coûte une requête).
    if (unreadable && !isRetry) {
      msg.textContent = `${unreadable} schéma(s) illisible(s) : nouvel essai automatique…`;
      return await transcribe(true);
    }
    const u = r.usage || {};
    msg.textContent = `Terminé en ${((performance.now() - t0) / 1000).toFixed(1)} s` + (u.promptTokenCount ? ` · ${u.promptTokenCount} tokens en entrée, ${u.candidatesTokenCount} en sortie` : "") + (r.finishReason && r.finishReason !== "STOP" ? ` · fin : ${r.finishReason}` : "") + (unreadable ? ` · ${unreadable} schéma(s) toujours illisible(s) après 2 essais` : "");
    if (unreadable) msg.className = "msg err";
  } catch (err) {
    msg.className = "msg err";
    msg.textContent = err.message;
  } finally { $("res-retry").disabled = false; }
}

async function renderNote() {
  const box = $("tab-note");
  revokeFigureUrls();
  box.innerHTML = renderMarkdown($("md").value);
  await hydrateDiagrams(box);
  return cropped ? hydrateFigures(box, cropped) : { unreadable: 0 };
}

let renderTimer;
$("md").addEventListener("input", () => { clearTimeout(renderTimer); renderTimer = setTimeout(renderNote, 400); if (noteId) autosave(); });

function showTab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  ["note", "image", "md"].forEach(t => { $(`tab-${t}`).hidden = t !== name; });
}
document.querySelectorAll(".tabs button").forEach(b => { b.onclick = () => showTab(b.dataset.tab); });

$("res-new").onclick = () => { original = work = cropped = null; noteId = null; show("home"); libUI?.refresh(); };
$("res-retry").onclick = () => transcribe();
$("res-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("md").value); $("result-msg").textContent = "Markdown copié."; }
  catch { showTab("md"); $("md").select(); $("result-msg").textContent = "Copie manuelle : le texte est sélectionné."; }
};

// ---------- réglages : interface ----------
const dlg = $("settings");
$("btn-settings").onclick = () => {
  $("set-engine").value = settings.engine;
  $("set-key").value = settings.apiKey;
  if (settings.model && ![...$("set-model").options].some(o => o.value === settings.model)) {
    $("set-model").innerHTML = `<option>${settings.model.replace(/[<>&"]/g, "")}</option>`;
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
$("set-engine").onchange = e => { store.update({ engine: e.target.value }); refreshBadge(); };
$("set-key").oninput = e => { store.update({ apiKey: e.target.value }); keyStatus(); }; // enregistré à chaque frappe / collage
$("set-model").onchange = e => { store.update({ model: e.target.value }); refreshBadge(); };
$("set-load").onclick = async () => {
  const msg = $("set-msg");
  store.update({ apiKey: $("set-key").value });
  msg.className = "msg"; msg.textContent = "Chargement…";
  try {
    const models = await listModels(settings.apiKey);
    $("set-model").innerHTML = models.map(m => `<option>${m}</option>`).join("");
    store.update({ model: models.includes(settings.model) ? settings.model : pickDefaultModel(models) });
    $("set-model").value = settings.model;
    refreshBadge();
    msg.textContent = `${models.length} modèles disponibles.`;
  } catch (err) { msg.className = "msg err"; msg.textContent = err.message; }
};

refreshBadge();
show("home");
if (!store.hasKey()) $("home-msg").textContent = "Pour commencer : ouvre ⚙︎ et colle ta clé API Gemini (une seule fois, elle reste sur cet appareil).";

// ---------- bibliothèque (matières > chapitres > notes), enregistrée sur l'appareil ----------
let lib = null, libUI = null, saveTimer;
const setSaveState = () => { $("res-save").textContent = noteId ? "Enregistré ✓" : "Enregistrer"; $("res-save").disabled = !!noteId; };
function autosave() { // le texte modifié (à la main ou retranscrit) est réenregistré tout seul dans la note
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => lib.updateNote(noteId, { markdown: $("md").value }).catch(e => { $("result-msg").className = "msg err"; $("result-msg").textContent = `Enregistrement impossible : ${e.message}`; }), 600);
}
async function openNote(id) {
  const n = await lib.getNote(id);
  if (!n) throw new Error("Note introuvable.");
  noteId = id; original = n.original; work = null; cropped = n.cropped;
  if (croppedUrl) URL.revokeObjectURL(croppedUrl);
  croppedUrl = URL.createObjectURL(cropped);
  $("result-img").src = croppedUrl;
  $("md").value = n.markdown;
  $("result-msg").className = "msg"; $("result-msg").textContent = "";
  showTab("note"); show("result"); setSaveState();
  await renderNote();
}
$("res-save").onclick = async () => {
  if (!lib || !cropped) return;
  const where = await libUI.askWhere($("save-dlg"), $("md").value);
  if (!where) return;
  try {
    noteId = await lib.addNote({ ...where, markdown: $("md").value, original, cropped });
    $("result-msg").className = "msg"; $("result-msg").textContent = "Note enregistrée sur cet appareil.";
    setSaveState();
  } catch (e) { $("result-msg").className = "msg err"; $("result-msg").textContent = e.message; }
};
(async () => {
  try {
    lib = await openLibrary();
    libUI = createLibraryUI({ lib, root: $("library"), onOpen: openNote, onError: m => { $("home-msg").className = "msg err"; $("home-msg").textContent = m; } });
    await libUI.refresh();
  } catch (e) { $("library").textContent = `Bibliothèque indisponible : ${e.message}`; $("res-save").hidden = true; }
})();