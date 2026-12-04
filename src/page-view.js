// Une page de cours : barre d'icônes en haut, onglets Transcription / Image / Markdown, retranscrire, copier, enregistrer.
// Utilisée pour la page en cours de transcription (brouillon) comme pour chaque page enregistrée d'un chapitre.
import { renderMarkdown, hydrateDiagrams } from "./render.js";
import { hydrateFigures, revokeFigureUrls } from "./figures.js";
import { iconButton, icon } from "./icons.js";

const TABS = [["note", "transcription", "Transcription"], ["image", "image", "Image de la page"], ["md", "markdown", "Markdown"]];

/**
 * deps : { engine(), settings, prompt, lib, askWhere(markdown), onHome(), onSaved(chapterId, noteId) }
 * init : { noteId } pour une page enregistrée (chargée à la demande), ou { draft: true, cropped, original } pour une nouvelle page.
 * Le brouillon garde les identifiants historiques (#md, #tab-note…) : il n'y en a qu'un à la fois.
 */
export function createPage(deps, init) {
  const draft = !!init.draft, bag = [];
  let noteId = init.noteId ?? null, cropped = init.cropped ?? null, original = init.original ?? null, croppedUrl = null;
  let loaded = draft, loading = null, renderTimer, saveTimer, busy = false, pendingSave = false;

  const id = (name) => (draft ? name : undefined);
  const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); kids.forEach(k => e.append(k)); return e; };

  const msg = el("p", { className: "msg", id: id("result-msg") });
  const noteBox = el("div", { className: "tabpane note", id: id("tab-note") });
  const img = el("img", { alt: "Page recadrée", id: id("result-img") });
  const imgBox = el("div", { className: "tabpane", id: id("tab-image"), hidden: true }, [img]);
  const md = el("textarea", { spellcheck: false, className: "md", id: id("md") });
  const mdBox = el("div", { className: "tabpane", id: id("tab-md"), hidden: true }, [md]);
  const panes = { note: noteBox, image: imgBox, md: mdBox };

  const tabBtns = TABS.map(([key, ic, label]) => iconButton(ic, label, () => showTab(key), { className: "ib tab" + (key === "note" ? " on" : ""), ariaPressed: key === "note" ? "true" : "false" }));
  tabBtns.forEach((b, i) => { b.dataset.tab = TABS[i][0]; });
  const bHome = iconButton("home", "Accueil", () => deps.onHome(), { id: id("res-new") });
  const bRetry = iconButton("retry", "Retranscrire cette page", () => transcribe(), { id: id("res-retry") });
  const bCopy = iconButton("copy", "Copier le Markdown", () => copy(), { id: id("res-copy") });
  const bDelete = iconButton("trash", "Supprimer cette page", () => deps.onDelete?.(api), { hidden: draft });
  const bSave = iconButton("save", "Enregistrer dans la bibliothèque", () => save(), { id: id("res-save") });
  const num = el("span", { className: "pnum" });
  const bar = el("div", { className: "page-bar" }, [bHome, ...tabBtns, num, el("span", { className: "spacer" }), bRetry, bCopy, bSave, bDelete]);
  const root = el("section", { className: "page" }, [bar, msg, noteBox, imgBox, mdBox]);
  if (!draft) root.dataset.noteId = noteId;

  function showTab(name) {
    tabBtns.forEach(b => { const on = b.dataset.tab === name; b.classList.toggle("on", on); b.ariaPressed = String(on); });
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== name;
  }
  function setSaveState() {
    bSave.replaceChildren(icon(noteId ? "saved" : "save"));
    bSave.title = bSave.ariaLabel = noteId ? "Enregistrée" : "Enregistrer dans la bibliothèque";
    bSave.disabled = !!noteId; bSave.classList.toggle("done", !!noteId);
    bSave.hidden = !deps.lib;
  }
  const say = (text, err = false) => { msg.className = err ? "msg err" : "msg"; msg.textContent = text; };

  async function render() {
    revokeFigureUrls(bag);
    noteBox.innerHTML = renderMarkdown(md.value);
    await hydrateDiagrams(noteBox);
    return cropped ? hydrateFigures(noteBox, cropped, bag) : { unreadable: 0 };
  }
  function setImage() {
    if (croppedUrl) URL.revokeObjectURL(croppedUrl);
    croppedUrl = cropped ? URL.createObjectURL(cropped) : null;
    if (croppedUrl) img.src = croppedUrl;
  }
  function autosave() { // le texte modifié (à la main ou retranscrit) est réenregistré tout seul
    clearTimeout(saveTimer); pendingSave = true;
    saveTimer = setTimeout(flush, 600);
  }
  function flush() {
    if (!pendingSave || !noteId) return;
    pendingSave = false; clearTimeout(saveTimer);
    return deps.lib.updateNote(noteId, { markdown: md.value }).catch(e => say(`Enregistrement impossible : ${e.message}`, true));
  }
  md.addEventListener("input", () => { clearTimeout(renderTimer); renderTimer = setTimeout(render, 400); if (noteId) autosave(); });

  async function transcribe(isRetry = false) {
    if (busy && !isRetry) return;
    busy = true; bRetry.disabled = true;
    say(`${isRetry ? "Nouvel essai : transcription" : "Transcription"} en cours (${deps.engine().label})…`);
    const t0 = performance.now();
    try {
      const r = await deps.engine().transcribe({ image: cropped, prompt: deps.prompt, settings: deps.settings });
      md.value = r.text;
      if (noteId) autosave();
      const { unreadable } = await render();
      // Le modèle écrit parfois un schéma au mauvais format : un seul nouvel essai automatique (coûte une requête).
      if (unreadable && !isRetry) { say(`${unreadable} schéma(s) illisible(s) : nouvel essai automatique…`); return await transcribe(true); }
      const u = r.usage || {};
      say(`Terminé en ${((performance.now() - t0) / 1000).toFixed(1)} s` + (u.promptTokenCount ? ` · ${u.promptTokenCount} tokens en entrée, ${u.candidatesTokenCount} en sortie` : "") + (r.finishReason && r.finishReason !== "STOP" ? ` · fin : ${r.finishReason}` : "") + (unreadable ? ` · ${unreadable} schéma(s) toujours illisible(s) après 2 essais` : ""), !!unreadable);
    } catch (err) { say(err.message, true); }
    finally { busy = false; bRetry.disabled = false; }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(md.value); say("Markdown copié."); }
    catch { showTab("md"); md.select(); say("Copie manuelle : le texte est sélectionné."); }
  }
  async function save() {
    if (!deps.lib || !cropped || noteId) return;
    const where = await deps.askWhere(md.value);
    if (!where) return;
    try {
      noteId = await deps.lib.addNote({ ...where, markdown: md.value, original, cropped });
      say("Note enregistrée sur cet appareil."); setSaveState();
      deps.onSaved?.(where.chapterId, noteId);
    } catch (e) { say(e.message, true); }
  }
  /** Charge (une fois) une page enregistrée puis l'affiche. À appeler quand la page approche de l'écran. */
  function activate() {
    if (loaded) return loading;
    loaded = true;
    loading = (async () => {
      const n = await deps.lib.getNote(noteId);
      if (!n) { say("Note introuvable.", true); return; }
      cropped = n.cropped; original = n.original; md.value = n.markdown;
      setImage(); setSaveState();
      await render();
    })().catch(e => say(e.message, true));
    return loading;
  }
  if (draft) setImage();
  setSaveState();

  const api = {
    el: root, activate, transcribe, showTab,
    get noteId() { return noteId; },
    setNumber(n, total) { num.textContent = total > 1 ? `${n}/${total}` : ""; },
    /** flushPending=false : la note vient d'être supprimée, inutile de réenregistrer son texte. */
    destroy(flushPending = true) { clearTimeout(renderTimer); if (flushPending) flush(); else { pendingSave = false; clearTimeout(saveTimer); } revokeFigureUrls(bag); if (croppedUrl) URL.revokeObjectURL(croppedUrl); },
  };
  return api;
}