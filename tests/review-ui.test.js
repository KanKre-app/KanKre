// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { openLibrary } from "../src/library.js";
import { createReviewUI, pagesLabel, whenLabel } from "../src/review-ui.js";

const blob = s => new Blob([s], { type: "image/jpeg" });
const setup = async () => {
  const lib = await openLibrary(new IDBFactory(), "kankre", { today: () => "2026-12-04" }); // pages dues le 05
  const m = await lib.addSubject("Propulsion"), c = await lib.addChapter(m, "Combustion"), d = await lib.addChapter(m, "Tuyères");
  const add = (chapterId, title) => lib.addNote({ chapterId, title: "TITRE-" + title, type: "course", markdown: "SECRET-" + title, original: blob("o"), cropped: blob("c") });
  const ids = [await add(c, "a"), await add(c, "b"), await add(c, "c"), await add(d, "d")];
  const root = document.createElement("div"), badge = document.createElement("span"); document.body.append(root, badge);
  const started = [];
  const ui = createReviewUI({ lib, root, badge, today: () => day.value, onStart: g => started.push(g), onError: e => { throw e; } });
  const day = { value: "2026-12-05" };
  return { lib, ids, root, badge, ui, day, started };
};

describe("libellés", () => {
  const g = (nums, total) => ({ pages: nums.map(number => ({ number })), total });
  it("pagesLabel : singulier, pluriel, total du chapitre", () => {
    expect(pagesLabel(g([2], 6))).toBe("Page 2 sur 6");
    expect(pagesLabel(g([2, 3, 5], 6))).toBe("Pages 2, 3, 5 sur 6");
  });
  it("whenLabel : aujourd'hui, demain, dans n jours avec la date", () => {
    expect(whenLabel("2026-12-05", "2026-12-05")).toBe("aujourd'hui");
    expect(whenLabel("2026-12-06", "2026-12-05")).toBe("demain, le 06/12");
    expect(whenLabel("2026-12-07", "2026-12-04")).toBe("dans 3 jours, le 07/12");
    expect(whenLabel("2027-01-02", "2026-12-31")).toBe("dans 2 jours, le 02/01");
  });
});

describe("écran Réviser : liste du jour", () => {
  it("un bloc par chapitre : matière › chapitre, numéros de pages, bouton Réviser", async () => {
    const { ui, root, badge } = await setup(); await ui.refresh();
    const cards = [...root.querySelectorAll("li")];
    expect(cards.map(li => li.querySelector("h3").textContent)).toEqual(["Propulsion › Combustion", "Propulsion › Tuyères"]);
    expect(cards[0].textContent).toContain("Pages 1, 2, 3 sur 3"); expect(cards[1].textContent).toContain("Page 1 sur 1");
    expect(cards.every(li => li.querySelector("button")?.textContent === "Réviser")).toBe(true);
    expect(badge.textContent).toBe("4"); expect(badge.hidden).toBe(false);
  });
  it("n'affiche ni titre ni contenu de page : tout le texte de la liste est celui des chapitres et des numéros", async () => {
    const { ui, root } = await setup(); await ui.refresh();
    expect(root.textContent).not.toMatch(/TITRE|SECRET/); expect(root.querySelector("img")).toBeNull();
  });
  it("le bouton Réviser transmet le chapitre (ids des pages dues, sans contenu)", async () => {
    const { ui, root, ids, started } = await setup(); await ui.refresh();
    root.querySelector("li button").click();
    expect(started).toHaveLength(1); expect(started[0].pages.map(p => p.id)).toEqual(ids.slice(0, 3)); expect(started[0].chapterName).toBe("Combustion");
  });
  it("chapitre en retard : signalé (en retard de n jours) et placé en premier", async () => {
    const { ui, root, lib, ids, day } = await setup();
    await lib.rate(ids[3], 4, "2026-12-05"); // Tuyères : dû le 06 ; Combustion : dû le 05
    day.value = "2026-12-08"; await ui.refresh();
    const cards = [...root.querySelectorAll("li")];
    expect(cards[0].querySelector("h3").textContent).toBe("Propulsion › Combustion"); expect(cards[0].textContent).toContain("en retard de 3 jours");
    expect(cards[1].textContent).toContain("en retard de 2 jours");
    day.value = "2026-12-05"; await ui.refresh(); expect(root.textContent).not.toMatch(/en retard/);
  });
  it("rien à réviser : message, prochaine date et nombre de pages ; pastille cachée", async () => {
    const { ui, root, badge, day } = await setup(); day.value = "2026-12-04"; await ui.refresh();
    expect(root.textContent).toContain("Rien à réviser aujourd'hui"); expect(root.textContent).toContain("demain, le 05/12"); expect(root.textContent).toContain("4 pages");
    expect(badge.hidden).toBe(true); expect(badge.textContent).toBe(""); expect(root.querySelector("button")).toBeNull();
  });
  it("aucune page planifiée : message dédié", async () => {
    const lib = await openLibrary(new IDBFactory()), root = document.createElement("div"), badge = document.createElement("span");
    const ui = createReviewUI({ lib, root, badge, today: () => "2026-12-05", onStart() {}, onError() {} }); await ui.refresh();
    expect(root.textContent).toContain("Aucune page planifiée");
  });
  it("le texte des noms est affiché tel quel (jamais interprété comme du HTML)", async () => {
    const lib = await openLibrary(new IDBFactory(), "kankre", { today: () => "2026-12-04" }), root = document.createElement("div"), badge = document.createElement("span");
    const m = await lib.addSubject("<img src=x onerror=alert(1)>"), c = await lib.addChapter(m, "<b>gras</b>");
    await lib.addNote({ chapterId: c, title: "t", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    await createReviewUI({ lib, root, badge, today: () => "2026-12-05", onStart() {}, onError() {} }).refresh();
    expect(root.querySelector("img")).toBeNull(); expect(root.querySelector("b")).toBeNull(); expect(root.textContent).toContain("<b>gras</b>");
  });
  it("une erreur de la bibliothèque est remontée à onError", async () => {
    const errs = [], root = document.createElement("div");
    await createReviewUI({ lib: { dueGroups: async () => { throw new Error("boum"); }, dueCount: async () => 0, nextDue: async () => null }, root, badge: document.createElement("span"), today: () => "2026-12-05", onStart() {}, onError: e => errs.push(e.message) }).refresh();
    expect(errs).toEqual(["boum"]);
  });
});

describe("réviser en avance", () => {
  const early = root => [...root.querySelectorAll("a[role=button]")].find(b => b.textContent === "Réviser en avance");
  it("état vide : un bouton propose les pages prévues le plus tôt ; il ouvre la liste de ces chapitres", async () => {
    const { ui, root, badge, day, started } = await setup(); day.value = "2026-12-04"; await ui.refresh();
    early(root).click(); await new Promise(r => setTimeout(r, 30));
    const cards = [...root.querySelectorAll("li")];
    expect(cards.map(li => li.querySelector("h3").textContent)).toEqual(["Propulsion › Combustion", "Propulsion › Tuyères"]);
    expect(root.textContent).toContain("en avance"); expect(root.textContent).not.toMatch(/TITRE|SECRET|en retard/);
    cards[0].querySelector("button").click(); expect(started[0].pages).toHaveLength(3);
    expect(badge.hidden).toBe(true); // rien n'est dû aujourd'hui : la pastille reste vide
  });
  it("leave() ramène à l'état vide normal", async () => {
    const { ui, root, day } = await setup(); day.value = "2026-12-04"; await ui.refresh();
    early(root).click(); await new Promise(r => setTimeout(r, 30)); ui.leave(); await ui.refresh();
    expect(root.textContent).toContain("Rien à réviser aujourd'hui"); expect(early(root)).toBeTruthy();
  });
  it("pas de bouton quand des pages sont dues ni quand rien n'est planifié", async () => {
    const { ui, root } = await setup(); await ui.refresh(); expect(early(root)).toBeUndefined();
    const lib = await openLibrary(new IDBFactory()), r2 = document.createElement("div");
    await createReviewUI({ lib, root: r2, badge: document.createElement("span"), today: () => "2026-12-05", onStart() {}, onError() {} }).refresh();
    expect(early(r2)).toBeUndefined();
  });
});