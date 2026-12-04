// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { openLibrary } from "../src/library.js";
import { createReviewSession, GRADES } from "../src/review-session.js";

const blob = s => new Blob([s], { type: "image/jpeg" });
const setup = async () => {
  const lib = await openLibrary(new IDBFactory(), "kankre", { today: () => "2026-12-04" }); // pages dues le 05
  const m = await lib.addSubject("Propulsion"), c = await lib.addChapter(m, "Combustion");
  const add = t => lib.addNote({ chapterId: c, title: "TITRE-" + t, type: "course", markdown: "SECRET-" + t, original: blob("o"), cropped: blob("c") });
  const ids = [await add("a"), await add("b"), await add("c")];
  const calls = { getNote: 0 }, spy = { ...lib, getNote: async id => { calls.getNote++; return lib.getNote(id); } };
  const root = document.createElement("div"); document.body.append(root);
  const ev = { closed: 0, changed: 0, errors: [] };
  const render = async (el, note) => { el.textContent = note.markdown; return { unreadable: 0 }; };
  const s = createReviewSession({ lib: spy, root, today: () => "2026-12-05", render, onClose: () => ev.closed++, onChange: () => ev.changed++, onError: e => ev.errors.push(e.message) });
  const [group] = await lib.dueGroups("2026-12-05");
  return { lib, ids, root, s, group, calls, ev };
};
const btn = (root, text) => [...root.querySelectorAll("button")].find(b => b.textContent === text);

describe("séance de révision d'un chapitre", () => {
  it("avant de révéler : seulement le chapitre et les numéros de pages, aucun contenu chargé", async () => {
    const { s, root, group, calls } = await setup(); s.start(group);
    expect(root.querySelector("h3").textContent).toBe("Propulsion › Combustion");
    expect(root.textContent).toContain("Pages 1, 2, 3 sur 3"); expect(root.textContent).not.toMatch(/SECRET|TITRE/);
    expect(btn(root, "Révéler les pages")).toBeTruthy(); expect(root.querySelector("img")).toBeNull(); expect(calls.getNote).toBe(0);
  });
  it("« Révéler les pages » affiche chaque page avec cinq boutons de note libellés", async () => {
    const { s, root, group } = await setup(); s.start(group); btn(root, "Révéler les pages").click();
    await vi_waitFor(() => root.querySelectorAll(".review-page").length === 3);
    expect(root.textContent).toContain("SECRET-a"); expect(root.textContent).toContain("Page 2 sur 3");
    const first = root.querySelector(".review-page");
    expect([...first.querySelectorAll(".grades button")].map(b => b.textContent)).toEqual(GRADES.map(([n, label]) => `${n} · ${label}`));
    expect(GRADES.map(g => g[1])).toEqual(["Oublié", "Très difficile", "Difficile", "Bien", "Facile"]);
    expect(btn(root, "Révéler les pages")).toBeUndefined();
  });
  it("noter une page enregistre la note, annonce la prochaine date et prévient l'écran", async () => {
    const { s, root, group, lib, ids, ev } = await setup(); s.start(group); btn(root, "Révéler les pages").click();
    await vi_waitFor(() => root.querySelectorAll(".review-page").length === 3);
    root.querySelectorAll(".review-page")[0].querySelectorAll(".grades button")[3].click(); // note 4
    await vi_waitFor(() => /Prochaine révision/.test(root.textContent));
    expect(root.textContent).toContain("Prochaine révision : demain, le 06/12");
    expect(await lib.getSchedule(ids[0])).toMatchObject({ interval: 1, reps: 1, due: "2026-12-06", last: "2026-12-05" });
    expect(root.querySelectorAll(".review-page")[0].querySelectorAll(".grades button")[3].getAttribute("aria-pressed")).toBe("true");
    expect(ev.changed).toBe(1); expect((await lib.getSchedule(ids[1])).due).toBe("2026-12-05"); // les autres pages restent dues
  });
  it("corriger la note du jour : une seule révision compte", async () => {
    const { s, root, group, lib, ids } = await setup(); s.start(group); btn(root, "Révéler les pages").click();
    await vi_waitFor(() => root.querySelectorAll(".review-page").length === 3);
    const grades = () => root.querySelectorAll(".review-page")[0].querySelectorAll(".grades button");
    grades()[3].click(); await vi_waitFor(() => /Prochaine/.test(root.textContent));
    grades()[0].click(); await vi_waitFor(() => grades()[0].getAttribute("aria-pressed") === "true");
    expect(await lib.getSchedule(ids[0])).toMatchObject({ interval: 1, reps: 0, lapses: 1 });
    expect(grades()[3].getAttribute("aria-pressed")).toBe("false");
  });
  it("toutes les pages notées : message de fin et retour à la liste ; la séance reste corrigeable jusque-là", async () => {
    const { s, root, group, ev } = await setup(); s.start(group); btn(root, "Révéler les pages").click();
    await vi_waitFor(() => root.querySelectorAll(".review-page").length === 3);
    const pages = [...root.querySelectorAll(".review-page")];
    pages.slice(0, 2).forEach(p => p.querySelectorAll(".grades button")[4].click());
    await vi_waitFor(() => ev.changed === 2); expect(root.textContent).not.toContain("Chapitre terminé");
    pages[2].querySelectorAll(".grades button")[2].click(); await vi_waitFor(() => /Chapitre terminé/.test(root.textContent));
    btn(root, "Retour à la liste").click(); expect(ev.closed).toBe(1);
  });
  it("retour avant de noter : rien n'est modifié, la liste est rouverte", async () => {
    const { s, root, group, lib, ids, ev } = await setup(); s.start(group); const before = await lib.getSchedule(ids[0]);
    btn(root, "Retour à la liste").click();
    expect(ev.closed).toBe(1); expect(await lib.getSchedule(ids[0])).toEqual(before);
  });
  it("une erreur de la bibliothèque est remontée à onError", async () => {
    const { s, root, group, ev } = await setup();
    const bad = createReviewSession({ lib: { getNote: async () => { throw new Error("boum"); } }, root, today: () => "2026-12-05", render: async () => ({}), onClose() {}, onChange() {}, onError: e => ev.errors.push(e.message) });
    bad.start(group); btn(root, "Révéler les pages").click(); await vi_waitFor(() => ev.errors.length === 1);
    expect(ev.errors).toEqual(["boum"]);
  });
});

describe("séance : icônes plutôt que glyphes", () => {
  it("retour, photo et fin de séance utilisent des icônes SVG, sans « ← » ni « ✓ »", async () => {
    const { s, root, group } = await setup(); s.start(group); btn(root, "Révéler les pages").click();
    await vi_waitFor(() => root.querySelectorAll(".review-page").length === 3);
    [...root.querySelectorAll(".review-page")].forEach(p => p.querySelectorAll(".grades button")[3].click());
    await vi_waitFor(() => /Chapitre terminé/.test(root.textContent));
    expect(root.textContent).not.toMatch(/[←✓]/);
    expect(root.querySelector(".back svg[aria-hidden=true]")).toBeTruthy(); expect(root.querySelector(".done-msg svg[aria-hidden=true]")).toBeTruthy();
    expect(btn(root, "Voir la photo").querySelector("svg")).toBeTruthy();
  });
});

async function vi_waitFor(fn, ms = 2000) {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error("délai dépassé"); await new Promise(r => setTimeout(r, 5)); }
}