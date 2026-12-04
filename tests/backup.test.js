import { describe, it, expect, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { openLibrary } from "../src/library.js";
import { buildBackup, readBackup } from "../src/backup.js";

const blob = (s, type = "image/jpeg") => new Blob([s], { type });
const bytesOf = async b => new Uint8Array(await b.arrayBuffer());
let lib;
beforeEach(async () => { lib = await openLibrary(new IDBFactory()); });
const seed = async () => {
  const m = await lib.addSubject("Propulsion / Fusées"), c = await lib.addChapter(m, "Chapitre 8: Flammes?");
  const a = await lib.addNote({ chapterId: c, title: "Page A", type: "course", markdown: "# A\n$L_e$", original: blob("orig-a"), cropped: blob("crop-a") });
  const b = await lib.addNote({ chapterId: c, title: "Page B", type: "exercise", markdown: "B", original: blob("orig-b", "image/png"), cropped: blob("crop-b") });
  await lib.moveNote(b, -1);
  return { a, b };
};

describe("sauvegarde ZIP", () => {
  it("aller-retour : une bibliothèque vide retrouve matières, chapitres, pages, ordre, textes et photos", async () => {
    const { a, b } = await seed();
    const zip = await buildBackup(lib);
    const other = await openLibrary(new IDBFactory());
    const r = await other.restore(await readBackup(zip));
    expect(r).toMatchObject({ subjects: 1, chapters: 1, notes: 2, skipped: 0 });
    const t = await other.tree();
    expect(t[0].name).toBe("Propulsion / Fusées");
    expect(t[0].chapters[0].notes.map(n => n.id)).toEqual([b, a]);
    const na = await other.getNote(a), nb = await other.getNote(b);
    expect(na.markdown).toBe("# A\n$L_e$"); expect(await na.original.text()).toBe("orig-a"); expect(await na.cropped.text()).toBe("crop-a");
    expect(nb.type).toBe("exercise"); expect(nb.original.type).toBe("image/png");
  });
  it("le ZIP est lisible hors de l'application : dossiers matière/chapitre, .md et photos, noms sans caractères interdits", async () => {
    await seed();
    const files = unzipSync(await buildBackup(lib));
    const names = Object.keys(files);
    expect(names).toContain("kankre.json");
    const md = names.filter(n => n.endsWith(".md"));
    expect(md).toHaveLength(2);
    md.forEach(n => { expect(n).not.toMatch(/[\\:*?"<>|]/); expect(n.split("/").length).toBe(3); });
    expect(strFromU8(files[md.find(n => n.includes("Page A"))])).toBe("# A\n$L_e$");
    expect(names.filter(n => n.startsWith("photos/")).length).toBe(4);
  });
  it("ne contient jamais de réglages ni de clé API", async () => {
    await seed();
    const text = Object.values(unzipSync(await buildBackup(lib))).map(v => strFromU8(v, true)).join("");
    expect(text).not.toMatch(/apiKey|AIza|kankre\.settings/);
  });
  it("deux pages au même titre ne s'écrasent pas", async () => {
    const m = await lib.addSubject("M"), c = await lib.addChapter(m, "C");
    for (const x of ["1", "2"]) await lib.addNote({ chapterId: c, title: "Même titre", type: "course", markdown: x, original: blob("o" + x), cropped: blob("c" + x) });
    const other = await openLibrary(new IDBFactory());
    await other.restore(await readBackup(await buildBackup(lib)));
    const notes = (await other.tree())[0].chapters[0].notes;
    expect(notes).toHaveLength(2);
    expect((await Promise.all(notes.map(n => other.getNote(n.id)))).map(n => n.markdown).sort()).toEqual(["1", "2"]);
  });
  it("réimporter la même sauvegarde ne duplique rien", async () => {
    await seed();
    const zip = await buildBackup(lib);
    expect(await lib.restore(await readBackup(zip))).toMatchObject({ notes: 0, skipped: 2 });
  });
});

describe("import d'un ZIP non fiable", () => {
  const manifest = (over = {}) => ({ app: "KanKre", version: 1, subjects: [{ id: "s", name: "S", created: 1 }], chapters: [{ id: "c", subjectId: "s", name: "C", created: 1 }],
    notes: [{ id: "n", chapterId: "c", title: "T", type: "course", created: 1, order: 1, updated: 1, mdFile: "S/C/T.md", originalFile: "photos/n-original.jpg", originalType: "image/jpeg", croppedFile: "photos/n-page.jpg", croppedType: "image/jpeg" }], ...over });
  const zipOf = (m, extra = {}) => zipSync({ "kankre.json": strToU8(JSON.stringify(m)), "S/C/T.md": strToU8("x"), "photos/n-original.jpg": strToU8("o"), "photos/n-page.jpg": strToU8("c"), ...extra });
  it("accepte un ZIP bien formé", async () => { expect((await readBackup(zipOf(manifest()))).notes).toHaveLength(1); });
  it("refuse un fichier qui n'est pas un ZIP", async () => { await expect(readBackup(strToU8("coucou"))).rejects.toThrow(/zip|sauvegarde/i); });
  it("refuse un ZIP sans kankre.json, ou d'une autre application, ou d'une version future", async () => {
    await expect(readBackup(zipSync({ "a.txt": strToU8("x") }))).rejects.toThrow(/KanKre/);
    await expect(readBackup(zipOf(manifest({ app: "Autre" })))).rejects.toThrow(/KanKre/);
    await expect(readBackup(zipOf(manifest({ version: 99 })))).rejects.toThrow(/version/i);
  });
  it("refuse un JSON cassé", async () => { await expect(readBackup(zipSync({ "kankre.json": strToU8("{pas du json") }))).rejects.toThrow(/illisible|JSON/i); });
  it("refuse une page dont le fichier est absent du ZIP", async () => {
    const z = zipSync({ "kankre.json": strToU8(JSON.stringify(manifest())), "S/C/T.md": strToU8("x"), "photos/n-original.jpg": strToU8("o") });
    await expect(readBackup(z)).rejects.toThrow(/manquant/i);
  });
  it("refuse trop de fichiers ou un fichier énorme déclaré", async () => {
    const many = {}; for (let i = 0; i < 30; i++) many[`f${i}.txt`] = strToU8("x");
    await expect(readBackup(zipOf(manifest(), many), { maxFiles: 10 })).rejects.toThrow(/trop/i);
    await expect(readBackup(zipOf(manifest(), { "big.bin": new Uint8Array(5000) }), { maxFileSize: 1000 })).rejects.toThrow(/trop/i);
  });
  it("un type MIME exotique est ramené à image/jpeg (jamais de type html ou svg)", async () => {
    const m = manifest(); m.notes[0].originalType = "text/html"; m.notes[0].croppedType = "image/svg+xml";
    const d = await readBackup(zipOf(m));
    expect(d.notes[0].original.type).toBe("image/jpeg"); expect(d.notes[0].cropped.type).toBe("image/jpeg");
  });
});

describe("sauvegarde ZIP : planning de révision", () => {
  it("aller-retour : le planning (dates, intervalles, facilité) est identique après import", async () => {
    const { a, b } = await seed();
    await lib.rate(a, 4, "2026-12-05"); await lib.rate(b, 1, "2026-12-05");
    const before = { a: await lib.getSchedule(a), b: await lib.getSchedule(b) };
    const other = await openLibrary(new IDBFactory());
    await other.restore(await readBackup(await buildBackup(lib)));
    const { prev: _pa, ...pa } = before.a, { prev: _pb, ...pb } = before.b;
    expect(await other.getSchedule(a)).toEqual(pa); expect(await other.getSchedule(b)).toEqual(pb);
  });
  it("le planning est un champ facultatif de kankre.json : version inchangée, anciennes sauvegardes acceptées", async () => {
    const { a } = await seed();
    const files = unzipSync(await buildBackup(lib)), m = JSON.parse(strFromU8(files["kankre.json"]));
    expect(m.version).toBe(1); expect(m.schedule.find(s => s.id === a)).toBeTruthy();
    delete m.schedule; files["kankre.json"] = strToU8(JSON.stringify(m));
    const other = await openLibrary(new IDBFactory());
    await expect(other.restore(await readBackup(zipSync(files)))).resolves.toMatchObject({ notes: 2 });
    expect(await other.getSchedule(a)).not.toBeNull();
  });
  it("un champ schedule qui n'est pas une liste est ignoré à la lecture", async () => {
    await seed();
    const files = unzipSync(await buildBackup(lib)), m = JSON.parse(strFromU8(files["kankre.json"]));
    m.schedule = "n'importe quoi"; files["kankre.json"] = strToU8(JSON.stringify(m));
    expect((await readBackup(zipSync(files))).schedule).toEqual([]);
  });
});