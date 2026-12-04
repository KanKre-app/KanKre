// Réordonner une liste en la glissant : appui long sur un élément, puis glisser à l'endroit voulu, relâcher.
// Pointer Events (doigt et souris). L'appui long laisse le défilement normal tant qu'on ne reste pas appuyé.

/** Position où insérer l'élément glissé parmi les AUTRES éléments (milieux verticaux dans l'ordre) pour un doigt en y. */
export function insertionIndex(mids, y) {
  let i = 0;
  while (i < mids.length && mids[i] < y) i++;
  return i;
}

/**
 * list : l'élément parent ; options : { itemSelector, ignore (sélecteur des éléments non saisissables, ex. boutons),
 * delay (ms d'appui long), onReorder(elements dans le nouvel ordre) }. Renvoie une fonction qui détache les écouteurs.
 */
export function makeSortable(list, { itemSelector = "li", ignore = "button.mini", delay = 450, onReorder }) {
  let pending = null, drag = null, suppressClick = false, raf = 0;
  const items = () => [...list.children].filter(c => c.matches(itemSelector));
  const stopTouchScroll = e => { if (drag) e.preventDefault(); }; // non passif : bloque le défilement pendant le glissement

  function place() { // met l'élément sous le doigt et le range à sa nouvelle position dans la liste
    const { item, grab } = drag;
    item.style.transform = "";
    const others = items().filter(i => i !== item), mids = others.map(o => { const r = o.getBoundingClientRect(); return r.top + r.height / 2; });
    const idx = insertionIndex(mids, drag.y);
    const ref = others[idx] || null;
    if (ref !== item.nextElementSibling) list.insertBefore(item, ref);
    const top = item.getBoundingClientRect().top;
    item.style.transform = `translateY(${drag.y - grab - top}px)`;
  }
  function loop() { // défilement automatique près des bords de l'écran
    if (!drag) return;
    const m = 70, h = window.innerHeight;
    if (drag.y < m) window.scrollBy(0, -Math.ceil((m - drag.y) / 5)); else if (drag.y > h - m) window.scrollBy(0, Math.ceil((drag.y - (h - m)) / 5));
    place(); raf = requestAnimationFrame(loop);
  }
  function activate() {
    const { item, id, y } = pending; pending = null;
    const r = item.getBoundingClientRect();
    drag = { item, id, y, grab: y - r.top, before: items() };
    item.classList.add("dragging");
    try { item.setPointerCapture(id); } catch { /* pointeur déjà relâché */ }
    place(); raf = requestAnimationFrame(loop);
  }
  function finish(commit) {
    clearTimeout(pending?.timer); pending = null;
    if (!drag) return;
    cancelAnimationFrame(raf);
    const { item, before } = drag; drag = null;
    item.classList.remove("dragging"); item.style.transform = "";
    suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
    const after = items();
    if (commit && after.some((el, i) => el !== before[i])) onReorder(after);
    else if (!commit) before.forEach(el => list.append(el)); // annulé : ordre d'origine
  }
  const down = e => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const item = e.target.closest(itemSelector);
    if (!item || item.parentElement !== list || e.target.closest(ignore)) return;
    pending = { item, id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(activate, delay) };
  };
  const move = e => {
    if (pending && e.pointerId === pending.id) {
      pending.y = e.clientY;
      if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 10) { clearTimeout(pending.timer); pending = null; } // c'est un défilement
    } else if (drag && e.pointerId === drag.id) drag.y = e.clientY;
  };
  const up = e => { if ((pending && e.pointerId === pending.id) || (drag && e.pointerId === drag.id)) finish(e.type === "pointerup"); };
  const click = e => { if (suppressClick) { e.stopPropagation(); e.preventDefault(); } };
  const menu = e => { if (pending || drag) e.preventDefault(); };
  list.addEventListener("pointerdown", down);
  list.addEventListener("click", click, true);
  list.addEventListener("contextmenu", menu);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  window.addEventListener("touchmove", stopTouchScroll, { passive: false });
  return () => {
    list.removeEventListener("pointerdown", down); list.removeEventListener("click", click, true); list.removeEventListener("contextmenu", menu);
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    window.removeEventListener("touchmove", stopTouchScroll);
  };
}