import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { openLibrary, NOTE_TYPES, suggestTitle } from "../src/library.js";

let lib;
beforeEach(async () => { lib = await openLibrary(new IDBFactory()); });
const blob = (s, type = "image/jpeg") => new Blob([s], { type });

describe("bibliothèque : matières > chapitres > notes", () => {
  it("crée une arborescence et la relit triée, sans les photos", async () => {
    const m2 = await lib.addSubject("Propulsion");
    const m1 = await lib.addSubject("Aérodynamique");
    const c = await lib.addChapter(m1, "Chapitre 8 : flammes prémélangées");
    await lib.addNote({ chapterId: c, title: "Cours", type: "course", markdown: "# A", original: blob("o"), cropped: blob("c") });
    await lib.addNote({ chapterId: c, title: "Exercice 1", type: "exercise", markdown: "# B", original: blob("o2"), cropped: blob("c2") });
    const tree = await lib.tree();
    expect(tree.map(s => s.name)).toEqual(["Aérodynamique", "Propulsion"]);
    expect(tree[1].id).toBe(m2);
    expect(tree[0].chapters).toHaveLength(1);
    const notes = tree[0].chapters[0].notes;
    expect(notes.map(n => [n.title, n.type])).toEqual([["Cours", "course"], ["Exercice 1", "exercise"]]);
    expect(notes[0]).not.toHaveProperty("original");
    expect(notes[0]).not.toHaveProperty("markdown");
  });

  it("conserve la photo d'origine et la page recadrée telles quelles", async () => {
    const m = await lib.addSubject("M"), c = await lib.addChapter(m, "C");
    const id = await lib.addNote({ chapterId: c, title: "T", type: "course", markdown: "texte $x$", original: blob("ORIGINAL-BYTES"), cropped: blob("CROPPED-BYTES") });
    const n = await lib.getNote(id);
    expect(n.markdown).toBe("texte $x$");
    expect(await n.original.text()).toBe("ORIGINAL-BYTES");
    expect(await n.cropped.text()).toBe("CROPPED-BYTES");
    expect(n.original.type).toBe("image/jpeg");
  });

  it("met à jour une note (texte, titre, type, chapitre) et date la modification", async () => {
    const m = await lib.addSubject("M"), c1 = await lib.addChapter(m, "C1"), c2 = await lib.addChapter(m, "C2");
    const id = await lib.addNote({ chapterId: c1, title: "T", type: "course", markdown: "a", original: blob("o"), cropped: blob("c") });
    const before = (await lib.getNote(id)).updated;
    await new Promise(r => setTimeout(r, 5));
    await lib.updateNote(id, { markdown: "b", title: "T2", type: "exercise", chapterId: c2 });
    const n = await lib.getNote(id);
    expect([n.markdown, n.title, n.type, n.chapterId]).toEqual(["b", "T2", "exercise", c2]);
    expect(n.updated).toBeGreaterThan(before);
    expect(await n.original.text()).toBe("o"); // la photo n'est pas touchée
  });

  it("renomme matières, chapitres et notes", async () => {
    const m = await lib.addSubject("M"), c = await lib.addChapter(m, "C");
    const id = await lib.addNote({ chapterId: c, title: "T", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    await lib.rename("subject", m, "Maths"); await lib.rename("chapter", c, "Chap 1"); await lib.rename("note", id, "Cours 1");
    const t = await lib.tree();
    expect([t[0].name, t[0].chapters[0].name, t[0].chapters[0].notes[0].title]).toEqual(["Maths", "Chap 1", "Cours 1"]);
  });

  it("supprimer une matière supprime ses chapitres et ses notes, pas les autres", async () => {
    const a = await lib.addSubject("A"), b = await lib.addSubject("B");
    const ca = await lib.addChapter(a, "CA"), cb = await lib.addChapter(b, "CB");
    const na = await lib.addNote({ chapterId: ca, title: "na", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    const nb = await lib.addNote({ chapterId: cb, title: "nb", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    await lib.remove("subject", a);
    const t = await lib.tree();
    expect(t.map(s => s.name)).toEqual(["B"]);
    expect(await lib.getNote(na)).toBeNull();
    expect(await lib.getNote(nb)).not.toBeNull();
  });

  it("supprimer un chapitre supprime ses notes ; supprimer une note ne touche rien d'autre", async () => {
    const m = await lib.addSubject("M"), c1 = await lib.addChapter(m, "C1"), c2 = await lib.addChapter(m, "C2");
    const n1 = await lib.addNote({ chapterId: c1, title: "n1", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    const n2 = await lib.addNote({ chapterId: c2, title: "n2", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    const n3 = await lib.addNote({ chapterId: c2, title: "n3", type: "exercise", markdown: "", original: blob("o"), cropped: blob("c") });
    await lib.remove("chapter", c1);
    expect(await lib.getNote(n1)).toBeNull();
    await lib.remove("note", n2);
    const t = await lib.tree();
    expect(t[0].chapters.map(c => c.name)).toEqual(["C2"]);
    expect(t[0].chapters[0].notes.map(n => n.id)).toEqual([n3]);
  });

  it("refuse les données invalides", async () => {
    await expect(lib.addSubject("   ")).rejects.toThrow(/nom/i);
    await expect(lib.addSubject("x".repeat(200))).rejects.toThrow(/nom/i);
    const m = await lib.addSubject("M");
    await expect(lib.addChapter("inconnu", "C")).rejects.toThrow(/matière/i);
    const c = await lib.addChapter(m, "C");
    await expect(lib.addNote({ chapterId: "inconnu", title: "T", type: "course", markdown: "", original: blob("o"), cropped: blob("c") })).rejects.toThrow(/chapitre/i);
    await expect(lib.addNote({ chapterId: c, title: "T", type: "bizarre", markdown: "", original: blob("o"), cropped: blob("c") })).rejects.toThrow(/type/i);
    expect(NOTE_TYPES).toEqual(["course", "exercise"]);
  });

  it("les données survivent à la fermeture et à la réouverture de la base", async () => {
    const f = new IDBFactory();
    const l1 = await openLibrary(f);
    const m = await l1.addSubject("M"); await l1.addChapter(m, "C"); l1.close();
    const l2 = await openLibrary(f);
    expect((await l2.tree())[0].chapters[0].name).toBe("C");
  });
});
describe("ordre des pages d'un chapitre", () => {
  const mk = async () => {
    const m = await lib.addSubject("M"), c = await lib.addChapter(m, "C"), ids = [];
    for (const t of ["p1", "p2", "p3"]) ids.push(await lib.addNote({ chapterId: c, title: t, type: "course", markdown: t, original: blob("o"), cropped: blob("c") }));
    return { ids, titles: async () => (await lib.tree())[0].chapters[0].notes.map(n => n.title) };
  };
  it("monte et descend une page d'un cran", async () => {
    const { ids, titles } = await mk();
    expect(await lib.moveNote(ids[2], -1)).toBe(true);
    expect(await titles()).toEqual(["p1", "p3", "p2"]);
    expect(await lib.moveNote(ids[0], +1)).toBe(true);
    expect(await titles()).toEqual(["p3", "p1", "p2"]);
  });
  it("ne bouge pas au-delà des extrémités", async () => {
    const { ids, titles } = await mk();
    expect(await lib.moveNote(ids[0], -1)).toBe(false);
    expect(await lib.moveNote(ids[2], +1)).toBe(false);
    expect(await titles()).toEqual(["p1", "p2", "p3"]);
  });
  it("l'ordre est conservé après réouverture, et une page ajoutée ensuite arrive à la fin", async () => {
    const f = new IDBFactory(), l1 = await openLibrary(f), m = await l1.addSubject("M"), c = await l1.addChapter(m, "C"), ids = [];
    for (const t of ["a", "b", "c"]) ids.push(await l1.addNote({ chapterId: c, title: t, type: "course", markdown: "", original: blob("o"), cropped: blob("c") }));
    await l1.moveNote(ids[0], +1); l1.close();
    const l2 = await openLibrary(f);
    await l2.addNote({ chapterId: c, title: "d", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    expect((await l2.tree())[0].chapters[0].notes.map(n => n.title)).toEqual(["b", "a", "c", "d"]);
  });
  it("déplacer une page ne touche ni son texte ni ses photos, et change seulement l'ordre", async () => {
    const { ids } = await mk();
    await lib.moveNote(ids[1], -1);
    const n = await lib.getNote(ids[1]);
    expect(n.markdown).toBe("p2"); expect(await n.original.text()).toBe("o");
  });
});

describe("réordonner un chapitre d'un coup (glisser-déposer)", () => {
  const mk = async n => {
    const m = await lib.addSubject("M"), c = await lib.addChapter(m, "C"), ids = [];
    for (let i = 1; i <= n; i++) ids.push(await lib.addNote({ chapterId: c, title: `p${i}`, type: "course", markdown: "", original: blob("o"), cropped: blob("c") }));
    return { c, ids, titles: async () => (await lib.tree())[0].chapters[0].notes.map(n => n.title) };
  };
  it("applique l'ordre donné", async () => {
    const { c, ids, titles } = await mk(4);
    await lib.reorderNotes(c, [ids[3], ids[0], ids[2], ids[1]]);
    expect(await titles()).toEqual(["p4", "p1", "p3", "p2"]);
  });
  it("refuse une liste incomplète, avec un intrus ou en double (rien n'est modifié)", async () => {
    const { c, ids, titles } = await mk(3);
    await expect(lib.reorderNotes(c, [ids[0], ids[1]])).rejects.toThrow(/pages/i);
    await expect(lib.reorderNotes(c, [ids[0], ids[1], "intrus"])).rejects.toThrow(/pages/i);
    await expect(lib.reorderNotes(c, [ids[0], ids[0], ids[1]])).rejects.toThrow(/pages/i);
    expect(await titles()).toEqual(["p1", "p2", "p3"]);
  });
  it("ne touche pas aux pages des autres chapitres", async () => {
    const { c, ids } = await mk(2);
    const m2 = await lib.addSubject("N"), c2 = await lib.addChapter(m2, "D"), other = await lib.addNote({ chapterId: c2, title: "x", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    await lib.reorderNotes(c, [ids[1], ids[0]]);
    const t = await lib.tree();
    expect(t.find(s => s.name === "N").chapters[0].notes.map(n => n.id)).toEqual([other]);
  });
});

describe("recherche plein texte", () => {
  const add = (c, title, markdown) => lib.addNote({ chapterId: c, title, type: "course", markdown, original: blob("o"), cropped: blob("c") });
  it("trouve sans tenir compte des accents ni de la casse, tous les mots exigés", async () => {
    const m = await lib.addSubject("Combustion"), c = await lib.addChapter(m, "Chapitre 8");
    const a = await add(c, "Flammes", "La flamme laminaire de prémélange est stable."), b = await add(c, "Autre", "Diffusion thermique");
    expect((await lib.search("PREMELANGE flamme")).map(r => r.noteId)).toEqual([a]);
    expect((await lib.search("diffusion")).map(r => r.noteId)).toEqual([b]);
    expect(await lib.search("inexistant")).toEqual([]);
  });
  it("cherche aussi dans le titre, le chapitre et la matière, et donne chemin et extrait", async () => {
    const m = await lib.addSubject("Propulsion"), c = await lib.addChapter(m, "Tuyères");
    await add(c, "Page 1", "Texte sans rapport avec la requête, assez long pour tronquer un extrait autour du mot cible rarissime ici et là.");
    const r = await lib.search("propulsion tuyeres");
    expect(r).toHaveLength(1); expect(r[0].path).toBe("Propulsion › Tuyères");
    const r2 = await lib.search("rarissime");
    expect(r2[0].snippet).toContain("rarissime");
    expect(r2[0].parts.find(s => s.bold).text).toBe("rarissime");
  });
  it("requête vide : aucun résultat", async () => { expect(await lib.search("   ")).toEqual([]); });
});

describe("dump / restore (sauvegarde)", () => {
  const seed = async l => {
    const m = await l.addSubject("Maths"), c = await l.addChapter(m, "Algèbre"), c2 = await l.addChapter(m, "Analyse");
    const a = await l.addNote({ chapterId: c, title: "A", type: "course", markdown: "# a", original: blob("o1"), cropped: blob("c1") });
    const b = await l.addNote({ chapterId: c, title: "B", type: "exercise", markdown: "b", original: blob("o2"), cropped: blob("c2") });
    await l.moveNote(b, -1);
    return { m, c, c2, a, b };
  };
  it("dump contient tout, photos comprises, dans l'ordre des pages", async () => {
    const { c, a, b } = await seed(lib);
    const d = await lib.dump();
    expect(d.subjects).toHaveLength(1); expect(d.chapters).toHaveLength(2); expect(d.notes).toHaveLength(2);
    expect(d.notes.filter(n => n.chapterId === c).sort((x, y) => x.order - y.order).map(n => n.id)).toEqual([b, a]);
    const na = d.notes.find(n => n.id === a);
    expect(await na.original.text()).toBe("o1"); expect(await na.cropped.text()).toBe("c1");
  });
  it("restore dans une bibliothèque vide recrée tout à l'identique (ordre, types, textes, photos)", async () => {
    const { a, b } = await seed(lib);
    const dump = await lib.dump();
    const other = await openLibrary(new IDBFactory());
    const r = await other.restore(dump);
    expect(r).toEqual({ subjects: 1, chapters: 2, notes: 2, skipped: 0 });
    const t = await other.tree();
    expect(t[0].chapters.find(c => c.name === "Algèbre").notes.map(n => n.id)).toEqual([b, a]);
    const nb = await other.getNote(b);
    expect(nb.type).toBe("exercise"); expect(await nb.original.text()).toBe("o2");
  });
  it("restore est idempotent : relancer ne duplique rien", async () => {
    await seed(lib);
    const dump = await lib.dump();
    const r = await lib.restore(dump);
    expect(r).toEqual({ subjects: 0, chapters: 0, notes: 0, skipped: 2 });
    expect((await lib.tree())[0].chapters.flatMap(c => c.notes)).toHaveLength(2);
  });
  it("restore refuse une note dont le chapitre n'existe pas, sans rien écrire", async () => {
    const bad = { subjects: [], chapters: [], notes: [{ id: "x", chapterId: "nope", title: "t", type: "course", markdown: "", created: 1, order: 1, updated: 1, original: blob("o"), cropped: blob("c") }] };
    await expect(lib.restore(bad)).rejects.toThrow(/chapitre/i);
    expect(await lib.tree()).toEqual([]);
  });
  it("restore rejette un type inconnu et un nom vide", async () => {
    const mk = n => ({ subjects: [{ id: "s", name: "S", created: 1 }], chapters: [{ id: "c", subjectId: "s", name: "C", created: 1 }], notes: [n] });
    const base = { id: "n", chapterId: "c", title: "t", type: "course", markdown: "", created: 1, order: 1, updated: 1, original: blob("o"), cropped: blob("c") };
    await expect(lib.restore(mk({ ...base, type: "zzz" }))).rejects.toThrow(/type/i);
    await expect(lib.restore(mk({ ...base, title: "  " }))).rejects.toThrow();
    expect(await lib.tree()).toEqual([]);
  });
});

describe("planning de révision : stockage et cycle de vie", () => {
  const D = "2026-12-04";
  const mk = async (f = new IDBFactory()) => {
    const l = await openLibrary(f, "kankre", { today: () => D });
    const m = await l.addSubject("M"), c = await l.addChapter(m, "C"), c2 = await l.addChapter(m, "C2");
    const add = (chapterId, title) => l.addNote({ chapterId, title, type: "course", markdown: title, original: blob("o"), cropped: blob("c") });
    return { l, m, c, c2, add };
  };
  it("une page créée est due le lendemain, état initial complet", async () => {
    const { l, c, add } = await mk(); const id = await add(c, "p");
    expect(await l.getSchedule(id)).toEqual({ id, due: "2026-12-05", interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null });
  });
  it("getSchedule d'une page inconnue : null", async () => { const { l } = await mk(); expect(await l.getSchedule("nope")).toBeNull(); });
  it("supprimer une page supprime son planning, pas celui des autres", async () => {
    const { l, c, add } = await mk(); const a = await add(c, "a"), b = await add(c, "b");
    await l.remove("note", a);
    expect(await l.getSchedule(a)).toBeNull(); expect(await l.getSchedule(b)).not.toBeNull();
  });
  it("supprimer un chapitre ou une matière supprime les plannings de leurs pages", async () => {
    const { l, m, c, c2, add } = await mk(); const a = await add(c, "a"), b = await add(c2, "b");
    await l.remove("chapter", c); expect(await l.getSchedule(a)).toBeNull(); expect(await l.getSchedule(b)).not.toBeNull();
    await l.remove("subject", m); expect(await l.getSchedule(b)).toBeNull();
  });
  it("déplacer une page vers un autre chapitre, la réordonner ou changer son texte conserve son planning", async () => {
    const { l, c, c2, add } = await mk(); const a = await add(c, "a"), b = await add(c, "b"); const before = await l.getSchedule(a);
    await l.updateNote(a, { chapterId: c2 }); await l.updateNote(a, { markdown: "nouveau" }); await l.moveNote(b, -1);
    expect(await l.getSchedule(a)).toEqual(before);
  });
  it("migration v1 -> v2 : cours et photos intacts, pages existantes planifiées pour demain", async () => {
    const f = new IDBFactory();
    await new Promise((res, rej) => { // base telle que la version précédente de l'application la créait
      const r = f.open("kankre", 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("subjects", { keyPath: "id" }); d.createObjectStore("chapters", { keyPath: "id" }).createIndex("subjectId", "subjectId"); d.createObjectStore("notes", { keyPath: "id" }).createIndex("chapterId", "chapterId"); d.createObjectStore("photos", { keyPath: "id" }); };
      r.onsuccess = () => {
        const db = r.result, tx = db.transaction(["subjects", "chapters", "notes", "photos"], "readwrite");
        tx.objectStore("subjects").add({ id: "s1", name: "Ancienne matière", created: 1 });
        tx.objectStore("chapters").add({ id: "c1", subjectId: "s1", name: "Ancien chapitre", created: 2 });
        for (const [id, t] of [["n1", "Page un"], ["n2", "Page deux"]]) { tx.objectStore("notes").add({ id, chapterId: "c1", title: t, type: "course", markdown: "# " + t, created: 3, order: 3, updated: 3 }); tx.objectStore("photos").add({ id, original: blob("orig-" + id), cropped: blob("crop-" + id) }); }
        tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error);
      };
      r.onerror = () => rej(r.error);
    });
    const l = await openLibrary(f, "kankre", { today: () => D });
    const t = await l.tree();
    expect(t[0].name).toBe("Ancienne matière"); expect(t[0].chapters[0].notes.map(n => n.title)).toEqual(["Page un", "Page deux"]);
    const n1 = await l.getNote("n1"); expect(n1.markdown).toBe("# Page un"); expect(await n1.original.text()).toBe("orig-n1");
    for (const id of ["n1", "n2"]) expect(await l.getSchedule(id)).toMatchObject({ due: "2026-12-05", interval: 0, reps: 0, last: null });
  });
  it("rouvrir une base déjà migrée ne replanifie rien", async () => {
    const f = new IDBFactory(); const a = await mk(f); const id = await a.add(a.c, "p"); a.l.close();
    const again = await openLibrary(f, "kankre", { today: () => "2027-06-01" });
    expect((await again.getSchedule(id)).due).toBe("2026-12-05");
  });
});

describe("révision : pages dues, regroupement et notation", () => {
  const strip = ({ prev, ...s }) => s;
  const mk = async () => {
    const l = await openLibrary(new IDBFactory(), "kankre", { today: () => "2026-12-04" }); // pages créées le 04 : dues le 05
    const m = await l.addSubject("Maths"), c = await l.addChapter(m, "Algèbre"), d = await l.addChapter(m, "Analyse");
    const add = (chapterId, title) => l.addNote({ chapterId, title: "TITRE-" + title, type: "course", markdown: "SECRET-" + title, original: blob("o"), cropped: blob("c") });
    const a = [await add(c, "a1"), await add(c, "a2"), await add(c, "a3")], b = [await add(d, "b1")];
    return { l, m, c, d, a, b };
  };
  it("rien n'est dû avant le lendemain", async () => {
    const { l } = await mk(); expect(await l.dueGroups("2026-12-04")).toEqual([]); expect(await l.dueCount("2026-12-04")).toBe(0);
  });
  it("le lendemain : un groupe par chapitre avec les numéros de pages et le total du chapitre", async () => {
    const { l, a, b } = await mk(); const g = await l.dueGroups("2026-12-05");
    expect(g.map(x => [x.subjectName, x.chapterName, x.total, x.pages.map(p => p.number)])).toEqual([["Maths", "Algèbre", 3, [1, 2, 3]], ["Maths", "Analyse", 1, [1]]]);
    expect(g[0].pages.map(p => p.id)).toEqual(a); expect(g[1].pages[0].id).toBe(b[0]);
    expect(await l.dueCount("2026-12-05")).toBe(4);
  });
  it("ne renvoie ni titre ni contenu de page : la règle « on ne voit pas la page avant de révéler » tient dans les données", async () => {
    const { l } = await mk(); const json = JSON.stringify(await l.dueGroups("2026-12-05"));
    expect(json).not.toMatch(/TITRE|SECRET|markdown|title|original|cropped/);
  });
  it("les numéros suivent l'ordre du chapitre (réordonné) et gardent leur place quand une page n'est pas due", async () => {
    const { l, a } = await mk(); await l.moveNote(a[2], -1); await l.moveNote(a[2], -1); // ordre : a1... a3, a1, a2
    await l.rate(a[0], 4, "2026-12-05"); // a1 n'est plus due le 05
    const g = (await l.dueGroups("2026-12-05")).find(x => x.chapterName === "Algèbre");
    expect(g.pages.map(p => [p.id, p.number])).toEqual([[a[2], 1], [a[1], 3]]);
    expect(g.total).toBe(3);
  });
  it("les chapitres en retard passent d'abord (le plus en retard en premier), puis l'ordre alphabétique", async () => {
    const { l, a } = await mk(); for (const id of a) await l.rate(id, 4, "2026-12-05"); // Algèbre : dû le 06 ; Analyse : dû le 05
    let g = await l.dueGroups("2026-12-10");
    expect(g.map(x => x.chapterName)).toEqual(["Analyse", "Algèbre"]); // Analyse : 5 jours de retard, Algèbre : 4
    expect(g[0].late).toBe(5); expect(g[1].late).toBe(4);
    g = await l.dueGroups("2026-12-06"); expect(g.map(x => x.chapterName)).toEqual(["Analyse", "Algèbre"]); // Analyse en retard (1 jour), Algèbre à l'heure
    const m = await l.addSubject("Aéro"); const c3 = await l.addChapter(m, "Zéro"); await l.addNote({ chapterId: c3, title: "z", type: "course", markdown: "", original: blob("o"), cropped: blob("c") });
    expect((await l.dueGroups("2026-12-05")).map(x => x.subjectName + "/" + x.chapterName)).toEqual(["Aéro/Zéro", "Maths/Analyse"]); // tous à 0 de retard sauf... voir ci-dessous
  });
  it("nextDue : la prochaine date à venir et le nombre de pages concernées, null s'il n'y en a pas", async () => {
    const { l, a, b } = await mk();
    expect(await l.nextDue("2026-12-04")).toEqual({ day: "2026-12-05", count: 4 });
    for (const id of [...a, ...b]) await l.rate(id, 4, "2026-12-05");
    expect(await l.nextDue("2026-12-05")).toEqual({ day: "2026-12-06", count: 4 });
    const empty = await openLibrary(new IDBFactory(), "kankre", { today: () => "2026-12-04" });
    expect(await empty.nextDue("2026-12-04")).toBeNull();
  });
  it("rate enregistre le nouvel état et le renvoie ; la page n'est plus due", async () => {
    const { l, a } = await mk(); const s = await l.rate(a[0], 4, "2026-12-05");
    expect(s).toMatchObject({ id: a[0], interval: 1, reps: 1, due: "2026-12-06", last: "2026-12-05" });
    expect(await l.getSchedule(a[0])).toEqual(s); expect(await l.dueCount("2026-12-05")).toBe(3);
  });
  it("corriger la note du jour = une seule révision", async () => {
    const { l, a } = await mk(); await l.rate(a[0], 4, "2026-12-05"); const fixed = await l.rate(a[0], 1, "2026-12-05");
    const { l: l2, a: a2 } = await mk(); const once = await l2.rate(a2[0], 1, "2026-12-05");
    expect(strip(fixed)).toEqual({ ...strip(once), id: a[0] }); expect(fixed.lapses).toBe(1); expect(fixed.reps).toBe(0);
  });
  it("note invalide ou page inconnue : refusé, rien n'est modifié", async () => {
    const { l, a } = await mk(); const before = await l.getSchedule(a[0]);
    await expect(l.rate(a[0], 7, "2026-12-05")).rejects.toThrow(/note/i);
    await expect(l.rate("nope", 4, "2026-12-05")).rejects.toThrow(/introuvable/i);
    expect(await l.getSchedule(a[0])).toEqual(before);
  });
});

describe("planning de révision : sauvegarde et import", () => {
  const strip = ({ prev, ...s }) => s;
  const mk = async day => {
    const l = await openLibrary(new IDBFactory(), "kankre", { today: () => day });
    const m = await l.addSubject("M"), c = await l.addChapter(m, "C");
    const id = await l.addNote({ chapterId: c, title: "p", type: "course", markdown: "x", original: blob("o"), cropped: blob("c") });
    return { l, id };
  };
  it("dump contient le planning de chaque page", async () => {
    const { l, id } = await mk("2026-12-04"); await l.rate(id, 4, "2026-12-05");
    const d = await l.dump();
    expect(d.schedule).toHaveLength(1); expect(d.schedule[0]).toMatchObject({ id, interval: 1, reps: 1, due: "2026-12-06", last: "2026-12-05" });
  });
  it("restore recrée le planning tel quel (sans l'instantané de correction) au lieu de replanifier pour demain", async () => {
    const { l, id } = await mk("2026-12-04"); const rated = await l.rate(id, 5, "2026-12-05");
    const other = await openLibrary(new IDBFactory(), "kankre", { today: () => "2027-03-01" });
    await other.restore(await l.dump());
    expect(await other.getSchedule(id)).toEqual(strip(rated));
  });
  it("restore n'écrase jamais le planning d'une page déjà présente", async () => {
    const { l, id } = await mk("2026-12-04"); const dump = await l.dump();
    dump.schedule = [{ ...dump.schedule[0], due: "2030-01-01", interval: 200, reps: 9 }];
    const before = await l.getSchedule(id); await l.restore(dump);
    expect(await l.getSchedule(id)).toEqual(before);
  });
  it("une ancienne sauvegarde sans planning : les pages importées sont dues demain", async () => {
    const { l, id } = await mk("2026-12-04"); const dump = await l.dump(); delete dump.schedule;
    const other = await openLibrary(new IDBFactory(), "kankre", { today: () => "2027-03-01" });
    await other.restore(dump);
    expect(await other.getSchedule(id)).toMatchObject({ due: "2027-03-02", interval: 0, reps: 0, last: null });
  });
  it("un planning hostile est ignoré (la page est importée, planifiée pour demain) et rien d'autre n'est écrit", async () => {
    const { l, id } = await mk("2026-12-04"); const good = (await l.dump()).schedule[0];
    const bad = [
      { ...good, due: "2026-13-45" }, { ...good, due: 20261205 }, { ...good, interval: -3 }, { ...good, interval: 1e9 }, { ...good, ease: "x" },
      { ...good, ease: 0.2 }, { ...good, reps: 1.5 }, { ...good, lapses: -1 }, { ...good, last: "pas une date" }, { ...good, id: 42 }, null, "texte", { ...good, id: "inconnu" },
    ];
    for (const row of bad) {
      const dump = await l.dump(); dump.schedule = [row];
      const other = await openLibrary(new IDBFactory(), "kankre", { today: () => "2027-03-01" });
      await other.restore(dump);
      expect(await other.getSchedule(id)).toMatchObject({ due: "2027-03-02", interval: 0, last: null });
      expect(await other.getSchedule("inconnu")).toBeNull();
    }
  });
  it("un planning qui n'est pas une liste est ignoré", async () => {
    const { l, id } = await mk("2026-12-04"); const dump = await l.dump(); dump.schedule = { id };
    const other = await openLibrary(new IDBFactory(), "kankre", { today: () => "2027-03-01" });
    await other.restore(dump); expect((await other.getSchedule(id)).due).toBe("2027-03-02");
  });
});

describe("suggestTitle", () => {
  it("prend le premier titre Markdown, sans la mise en forme", () => {
    expect(suggestTitle("intro\n\n## Chapter 8: *Premixed* Flames\ntexte")).toBe("Chapter 8: Premixed Flames");
    expect(suggestTitle("**Definition:**\n\nblabla")).toBe("Definition:");
  });
  it("sinon, une date lisible", () => {
    expect(suggestTitle("juste du texte", new Date(2026, 11, 4))).toBe("Page du 04/12/2026");
    expect(suggestTitle("", new Date(2026, 0, 9))).toBe("Page du 09/01/2026");
  });
  it("borne la longueur", () => { expect(suggestTitle("# " + "a".repeat(300)).length).toBe(120); });
});