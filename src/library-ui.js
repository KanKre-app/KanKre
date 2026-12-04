// Interface de la bibliothèque : arborescence matières > chapitres > notes, et boîte « Enregistrer ».
// Tout est construit par le DOM (textContent) : aucun nom saisi n'est interprété comme du HTML.
import { suggestTitle } from "./library.js";
import { makeSortable } from "./sortable.js";
import { icon, iconButton } from "./icons.js";

const el = (tag, props = {}, children = []) => { const e = Object.assign(document.createElement(tag), props); children.forEach(c => e.append(c)); return e; };
const TYPE_LABEL = { course: "Cours", exercise: "Exercice" };
const NEW = "__new__";

export function createLibraryUI({ lib, root, onOpen, onError }) {
  const detach = []; // écouteurs de glisser-déposer de la liste affichée (retirés à chaque rafraîchissement)
  const open = new Set(); // ids dépliés (conservés entre deux rafraîchissements)
  const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { onError(e.message || String(e)); } };

  const askName = (question, initial = "") => { const v = window.prompt(question, initial); return v === null ? null : v.trim(); };
  const action = (label, iconName, fn, disabled = false) => iconButton(iconName, label,
    guard(async ev => { ev.preventDefault(); ev.stopPropagation(); await fn(); await refresh(); }), { disabled });
  const actions = (...btns) => el("span", { className: "lib-actions" }, btns);

  async function refresh() {
    const tree = await lib.tree();
    detach.splice(0).forEach(f => f());
    root.replaceChildren();
    if (!tree.length) {
      root.append(el("div", { className: "empty" }, [icon("library"), el("p", { className: "lead", textContent: "Aucun cours pour l'instant." }), el("p", { className: "hint", textContent: "Photographie une page, puis touche « Enregistrer » pour la ranger dans une matière." })]));
    }
    for (const s of tree) {
      const chapters = el("ul", { className: "lib-list" });
      for (const c of s.chapters) {
        const notes = el("ul", { className: "lib-list" });
        c.notes.forEach((n, ni) => {
          const li = el("li", { className: "lib-note" }, [
            el("button", { type: "button", className: "lib-open", textContent: n.title, onclick: guard(() => onOpen(n.id, c.id)) }),
            el("span", { className: `tag ${n.type}`, textContent: TYPE_LABEL[n.type] || n.type }),
            actions(
              action(`Monter la page ${n.title}`, "up", async () => { await lib.moveNote(n.id, -1); }, ni === 0),
              action(`Descendre la page ${n.title}`, "down", async () => { await lib.moveNote(n.id, +1); }, ni === c.notes.length - 1),
              action(`Renommer la note ${n.title}`, "pencil", async () => { const v = askName("Nouveau titre :", n.title); if (v) await lib.rename("note", n.id, v); }),
              action(`Supprimer la note ${n.title}`, "trash", async () => { if (confirm(`Supprimer la note « ${n.title} » et ses photos ?`)) await lib.remove("note", n.id); })),
          ]);
          li.dataset.noteId = n.id; notes.append(li);
        });
        detach.push(makeSortable(notes, {
          itemSelector: "li.lib-note",
          onReorder: els => lib.reorderNotes(c.id, els.map(li => li.dataset.noteId)).then(refresh).catch(e => { onError(e.message || String(e)); refresh(); }),
        }));
        chapters.append(el("li", {}, [el("details", { open: open.has(c.id), ontoggle: e => (e.target.open ? open.add(c.id) : open.delete(c.id)) }, [
          el("summary", {}, [el("span", { className: "lib-name", textContent: c.name }), el("span", { className: "count", textContent: ` (${c.notes.length})` }),
            actions(
              action(`Renommer le chapitre ${c.name}`, "pencil", async () => { const v = askName("Nouveau nom du chapitre :", c.name); if (v) await lib.rename("chapter", c.id, v); }),
              action(`Supprimer le chapitre ${c.name}`, "trash", async () => { if (confirm(`Supprimer le chapitre « ${c.name} » et ses ${c.notes.length} note(s) ?`)) await lib.remove("chapter", c.id); }))]),
          notes,
        ])]));
      }
      root.append(el("div", { className: "lib-subject" }, [el("details", { open: open.has(s.id), ontoggle: e => (e.target.open ? open.add(s.id) : open.delete(s.id)) }, [
        el("summary", {}, [el("span", { className: "lib-name", textContent: s.name }),
          actions(
            action(`Ajouter un chapitre à ${s.name}`, "plus", async () => { const v = askName("Nom du chapitre :"); if (v) { open.add(s.id); await lib.addChapter(s.id, v); } }),
            action(`Renommer la matière ${s.name}`, "pencil", async () => { const v = askName("Nouveau nom de la matière :", s.name); if (v) await lib.rename("subject", s.id, v); }),
            action(`Supprimer la matière ${s.name}`, "trash", async () => { if (confirm(`Supprimer la matière « ${s.name} », ses chapitres et toutes leurs notes ?`)) await lib.remove("subject", s.id); }))]),
        chapters,
      ])]));
    }
    root.append(el("button", { type: "button", className: "lib-add" }, [icon("plus"), document.createTextNode("Nouvelle matière")]));
    root.lastChild.onclick = guard(async () => { const v = askName("Nom de la matière :"); if (v) { await lib.addSubject(v); await refresh(); } });
  }

  /**
   * Boîte « Enregistrer » : choisit (ou crée) la matière et le chapitre, le type et le titre.
   * Renvoie { chapterId, title, type } ou null si annulée.
   */
  async function askWhere(dlg, markdown) {
    const tree = await lib.tree(), $ = id => dlg.querySelector(id);
    const subj = $("#sv-subject"), chap = $("#sv-chapter"), newSubj = $("#sv-new-subject"), newChap = $("#sv-new-chapter"), title = $("#sv-title"), msg = $("#sv-msg");
    const last = JSON.parse(localStorage.getItem("kankre.last") || "{}");
    subj.replaceChildren(...tree.map(s => el("option", { value: s.id, textContent: s.name })), el("option", { value: NEW, textContent: "＋ Nouvelle matière…" }));
    subj.value = tree.some(s => s.id === last.subjectId) ? last.subjectId : (tree[0]?.id ?? NEW);
    const fillChapters = () => {
      const s = tree.find(x => x.id === subj.value);
      chap.replaceChildren(...(s ? s.chapters : []).map(c => el("option", { value: c.id, textContent: c.name })), el("option", { value: NEW, textContent: "＋ Nouveau chapitre…" }));
      chap.value = s?.chapters.some(c => c.id === last.chapterId) ? last.chapterId : (s?.chapters[0]?.id ?? NEW);
      sync();
    };
    const sync = () => { newSubj.hidden = subj.value !== NEW; newChap.hidden = chap.value !== NEW; };
    subj.onchange = fillChapters; chap.onchange = sync;
    newSubj.value = newChap.value = ""; title.value = suggestTitle(markdown); msg.textContent = "";
    dlg.querySelector(`input[name=sv-type][value=course]`).checked = true;
    fillChapters();
    return new Promise(resolve => {
      const finish = v => { dlg.onclose = null; resolve(v); };
      dlg.querySelector("#sv-ok").onclick = guard(async ev => {
        ev.preventDefault();
        msg.textContent = "";
        try {
          let subjectId = subj.value, chapterId = chap.value;
          if (subjectId === NEW) { subjectId = await lib.addSubject(newSubj.value); chapterId = NEW; }
          if (chapterId === NEW) chapterId = await lib.addChapter(subjectId, newChap.value);
          localStorage.setItem("kankre.last", JSON.stringify({ subjectId, chapterId }));
          open.add(subjectId); open.add(chapterId);
          const type = dlg.querySelector("input[name=sv-type]:checked").value;
          dlg.close(); finish({ chapterId, title: title.value, type });
        } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
      });
      dlg.querySelector("#sv-cancel").onclick = ev => { ev.preventDefault(); dlg.close(); finish(null); };
      dlg.onclose = () => finish(null);
      dlg.showModal();
    });
  }
  return { refresh, askWhere };
}
