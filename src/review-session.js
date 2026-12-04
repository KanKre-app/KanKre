// Séance de révision d'un chapitre : on voit d'abord seulement les numéros de pages à restituer de tête ; « Révéler les pages » charge
// alors les pages pour se corriger, et chaque page reçoit une note de 1 à 5 qui fixe sa prochaine révision (corrigeable le jour même).
import { renderMarkdown, hydrateDiagrams } from "./render.js";
import { hydrateFigures, revokeFigureUrls } from "./figures.js";
import { todayLocal } from "./srs.js";
import { icon } from "./icons.js";
import { pagesLabel, whenLabel } from "./review-ui.js";

export const GRADES = [[1, "Oublié"], [2, "Très difficile"], [3, "Difficile"], [4, "Bien"], [5, "Facile"]];

const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const button = (text, onclick, cls, iconName) => { const b = make("button", text, cls); b.type = "button"; b.onclick = onclick; if (iconName) b.prepend(icon(iconName)); return b; };

async function renderNote(el, note, bag) { // rendu identique à celui de la vue chapitre (HTML assaini par renderMarkdown)
  el.innerHTML = renderMarkdown(note.markdown);
  await hydrateDiagrams(el);
  return note.cropped ? hydrateFigures(el, note.cropped, bag) : { unreadable: 0 };
}

/** `lib`, `root` (où dessiner), `today`, `onClose()` (retour à la liste), `onChange()` (une note a été enregistrée), `onError(e)` ; `render` : pour les tests. */
export function createReviewSession({ lib, root, today = todayLocal, render = renderNote, onClose, onChange, onError }) {
  let bag = [], urls = [];
  const cleanup = () => { revokeFigureUrls(bag); bag = []; urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };
  const close = () => { cleanup(); root.replaceChildren(); onClose?.(); };

  function start(group) {
    cleanup();
    const intro = make("div", null, "review-intro");
    intro.append(
      button("Retour à la liste", close, "ghost back", "back"),
      make("h3", `${group.subjectName} › ${group.chapterName}`),
      make("p", "Restitue de tête, sans regarder :", "hint"), make("p", pagesLabel(group), "review-pages"),
    );
    const reveal = button("Révéler les pages", () => { reveal.disabled = true; show(group, intro).catch(e => { reveal.disabled = false; onError?.(e); }); }, "primary");
    intro.append(reveal);
    root.replaceChildren(intro);
  }

  async function show(group, intro) {
    const notes = [];
    for (const p of group.pages) { const n = await lib.getNote(p.id); if (n) notes.push({ p, n }); }
    const rated = new Set(), box = make("div", null, "review-pages-box"), done = make("div", null, "review-done");
    intro.querySelector("button.primary")?.remove();
    for (const { p, n } of notes) {
      const sec = make("section", null, "review-page"), body = make("div", null, "note"), info = make("p", null, "review-next"), grades = make("div", null, "grades");
      grades.setAttribute("role", "group"); grades.setAttribute("aria-label", `Note de la page ${p.number}`);
      const btns = GRADES.map(([g, label]) => {
        const b = button(`${g} · ${label}`, async () => {
          try {
            const state = await lib.rate(p.id, g, today());
            btns.forEach(x => x.setAttribute("aria-pressed", String(x === b)));
            info.textContent = `Prochaine révision : ${whenLabel(state.due, today())}`;
            rated.add(p.id); onChange?.();
            if (rated.size === notes.length) {
              const msg = make("p", "Chapitre terminé", "lead done-msg"); msg.prepend(icon("saved"));
              done.replaceChildren(msg, button("Retour à la liste", close, "primary"));
            }
          } catch (e) { onError?.(e); }
        });
        b.setAttribute("aria-pressed", "false"); return b;
      });
      grades.append(...btns);
      const photo = make("img"); photo.alt = `Photo de la page ${p.number}`; photo.hidden = true;
      const showPhoto = button("Voir la photo", () => {
        if (!photo.src) { const u = URL.createObjectURL(n.cropped); urls.push(u); photo.src = u; }
        photo.hidden = !photo.hidden; showPhoto.textContent = photo.hidden ? "Voir la photo" : "Masquer la photo";
      }, "ghost", "image");
      sec.append(make("h4", `Page ${p.number} sur ${group.total}`), body, n.cropped ? showPhoto : make("span"), photo, make("p", "Comment t'en es-tu souvenu ?", "hint"), grades, info);
      box.append(sec);
      await render(body, n, bag);
    }
    root.replaceChildren(intro, box, done);
  }
  return { start };
}