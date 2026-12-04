// Onglet « Réviser » : la liste du jour. Par chapitre, seulement les numéros de pages à restituer de tête : jamais de titre ni de contenu
// (la bibliothèque ne les renvoie pas). Le bouton « Réviser » démarre la séance du chapitre (onStart), où l'on révèle puis note les pages.
import { todayLocal, daysBetween } from "./srs.js";
import { icon } from "./icons.js";

const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** « Pages 2, 3, 5 sur 6 » */
export const pagesLabel = g => `${g.pages.length > 1 ? "Pages" : "Page"} ${g.pages.map(p => p.number).join(", ")} sur ${g.total}`;

/** « aujourd'hui », « demain, le 06/12 », « dans 3 jours, le 07/12 » (jour comparé à `today`, tous deux « AAAA-MM-JJ »). */
export function whenLabel(day, today) {
  const n = daysBetween(today, day), [, m, d] = day.split("-");
  if (n === 0) return "aujourd'hui";
  return `${n === 1 ? "demain" : `dans ${plural(n, "jour")}`}, le ${d}/${m}`;
}

/**
 * `lib` : la bibliothèque ; `root` : où dessiner la liste ; `badge` : la pastille de l'onglet ; `today` : horloge (jour local) ;
 * `onStart(groupe)` : démarre la séance d'un chapitre ; `onError(e)`.
 */
export function createReviewUI({ lib, root, badge, today = todayLocal, onStart, onError }) {
  let early = false; // « Réviser en avance » : on liste les pages prévues le plus tôt alors que rien n'est dû
  async function refresh() {
    try {
      const day = today(), [due, count] = await Promise.all([lib.dueGroups(day), lib.dueCount(day)]);
      badge.textContent = count ? String(count) : ""; badge.hidden = !count;
      let groups = due, next = null;
      if (!due.length) {
        next = await lib.nextDue(day);
        if (early && next) groups = await lib.dueGroups(next.day);
      }
      if (due.length) early = false;
      if (!groups.length) {
        const box = make("div", null, "review-empty empty"), go = make("a", "Réviser en avance", "btn primary"); // lien-bouton : seules les cartes de chapitre sont des <button> « Réviser »
        go.href = "#"; go.setAttribute("role", "button");
        go.onclick = e => { e.preventDefault(); early = true; refresh(); };
        go.onkeydown = e => { if (e.key === " ") { e.preventDefault(); go.click(); } };
        box.append(icon("review"), make("p", "Rien à réviser aujourd'hui.", "lead"), make("p", next ? `Prochaine révision : ${whenLabel(next.day, day)} (${plural(next.count, "page")}).` : "Aucune page planifiée : enregistre une page pour la voir apparaître ici le lendemain."));
        if (next) box.append(go);
        root.replaceChildren(box);
        return;
      }
      const list = make("ul", null, "review-list");
      if (early && !due.length) root.replaceChildren(make("p", `Révision en avance : pages prévues ${whenLabel(next.day, day)}.`, "hint"));
      else root.replaceChildren();
      for (const g of groups) {
        const li = make("li", null, "review-card card"), btn = make("button", "Réviser", "primary");
        btn.type = "button"; btn.onclick = () => onStart?.(g);
        li.append(make("h3", `${g.subjectName} › ${g.chapterName}`), make("p", pagesLabel(g), "review-pages"));
        if (g.late > 0) li.append(make("p", `en retard de ${plural(g.late, "jour")}`, "review-late"));
        li.append(btn); list.append(li);
      }
      root.append(list);
    } catch (e) { onError?.(e); }
  }
  return { refresh, leave: () => { early = false; } };
}