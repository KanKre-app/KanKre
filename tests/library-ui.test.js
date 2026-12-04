// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { openLibrary } from "../src/library.js";
import { createLibraryUI } from "../src/library-ui.js";

const blob = s => new Blob([s], { type: "image/jpeg" });
const setup = async () => {
  const lib = await openLibrary(new IDBFactory());
  const m = await lib.addSubject("Propulsion"), c = await lib.addChapter(m, "Combustion");
  for (const t of ["Page A", "Page B"]) await lib.addNote({ chapterId: c, title: t, type: "course", markdown: "x", original: blob("o"), cropped: blob("c") });
  const root = document.createElement("div"); document.body.append(root);
  const errors = []; const ui = createLibraryUI({ lib, root, onOpen() {}, onError: e => errors.push(e) });
  await ui.refresh();
  return { lib, root, ui, errors };
};
const EMOJI = /[\u2190-\u21FF\u25B2\u25BC\u270E\u2713\uFF0B\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u;

describe("bibliothèque : actions en icônes", () => {
  it("chaque action est un bouton-icône SVG avec nom accessible, sans emoji ni glyphe", async () => {
    const { root } = await setup();
    const actions = [...root.querySelectorAll("button.ib")];
    expect(actions.length).toBeGreaterThanOrEqual(8);
    for (const b of actions) { expect(b.querySelector("svg[aria-hidden=true]")).toBeTruthy(); expect(b.textContent).toBe(""); expect(b.getAttribute("aria-label")).toBeTruthy(); }
    expect(root.textContent).not.toMatch(EMOJI);
  });
  it("les libellés accessibles des actions sont conservés (monter, descendre, renommer, supprimer, ajouter)", async () => {
    const { root } = await setup();
    const labels = [...root.querySelectorAll("button.ib")].map(b => b.getAttribute("aria-label"));
    for (const start of ["Monter la page", "Descendre la page", "Renommer la note", "Supprimer la note", "Renommer le chapitre", "Supprimer le chapitre", "Ajouter un chapitre à", "Renommer la matière", "Supprimer la matière"]) expect(labels.some(l => l.startsWith(start))).toBe(true);
  });
  it("monter / descendre : désactivés aux extrémités seulement", async () => {
    const { root } = await setup();
    const up = [...root.querySelectorAll('button[aria-label^="Monter la page"]')], down = [...root.querySelectorAll('button[aria-label^="Descendre la page"]')];
    expect([up[0].disabled, up[1].disabled, down[0].disabled, down[1].disabled]).toEqual([true, false, false, true]);
  });
  it("le bouton « Nouvelle matière » a une icône et un libellé texte, sans « ＋ »", async () => {
    const { root } = await setup(); const add = root.querySelector(".lib-add");
    expect(add.querySelector("svg")).toBeTruthy(); expect(add.textContent.trim()).toBe("Nouvelle matière"); expect(add.textContent).not.toMatch(EMOJI);
  });
  it("bibliothèque vide : message d'accueil soigné avec consigne", async () => {
    const lib = await openLibrary(new IDBFactory()), root = document.createElement("div");
    await createLibraryUI({ lib, root, onOpen() {}, onError() {} }).refresh();
    expect(root.querySelector(".empty")).toBeTruthy(); expect(root.textContent).toContain("Aucun cours");
    expect(root.querySelector(".empty svg[aria-hidden=true]")).toBeTruthy();
  });
  it("les noms saisis restent du texte (jamais du HTML)", async () => {
    const lib = await openLibrary(new IDBFactory()), root = document.createElement("div"); await lib.addSubject("<img src=x onerror=alert(1)>");
    await createLibraryUI({ lib, root, onOpen() {}, onError() {} }).refresh();
    expect(root.querySelector("img")).toBeNull(); expect(root.textContent).toContain("<img src=x");
  });
});