// Bibliothèque locale : matières > chapitres > notes (IndexedDB). Source de vérité des cours, sur l'appareil uniquement.
// Une note garde sa photo d'origine ET la page recadrée envoyée à la transcription (les schémas sont redécoupés dedans).
// `factory` : un IDBFactory (indexedDB dans le navigateur, un faux dans les tests).
import { fold, makeSnippet } from "./snippet.js";
import { newState, nextState, daysBetween, addDays, todayLocal, MAX_INTERVAL } from "./srs.js";
export const NOTE_TYPES = ["course", "exercise"];
const MAX_NAME = 120;
let lastStamp = 0; // horodatage strictement croissant : deux pages enregistrées dans la même milliseconde gardent leur ordre
const stamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1));

const wrap = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const done = tx => new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error("Transaction annulée")); });
const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

function cleanName(s) {
  const v = String(s ?? "").trim();
  if (!v || v.length > MAX_NAME) throw new Error(`Le nom doit faire entre 1 et ${MAX_NAME} caractères.`);
  return v;
}
const byOrder = (a, b) => (a.order ?? a.created) - (b.order ?? b.created);
// Un planning importé n'est pas fiable : on le recopie champ par champ s'il est cohérent, sinon on l'ignore (page replanifiée pour demain).
const isDay = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v;
const isCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
function cleanSchedule(s) {
  if (!s || typeof s !== "object" || !isDay(s.due) || !(s.last === null || isDay(s.last))) return null;
  if (!isCount(s.interval, MAX_INTERVAL) || !isCount(s.reps, 1e6) || !isCount(s.lapses, 1e6)) return null;
  if (typeof s.ease !== "number" || !(s.ease >= 1.3 && s.ease <= 10)) return null;
  return { due: s.due, interval: s.interval, ease: s.ease, reps: s.reps, lapses: s.lapses, last: s.last };
}
const byName = (a, b) => a.name.localeCompare(b.name, "fr", { sensitivity: "base", numeric: true });

/**
 * `today` : horloge injectée (jour local « AAAA-MM-JJ ») pour planifier les révisions ; défaut = jour du système.
 * Versions de la base : 1 = matières, chapitres, notes, photos ; 2 = + `schedule` (planning de révision espacée, une ligne par page).
 */
export async function openLibrary(factory = globalThis.indexedDB, name = "kankre", { today = () => todayLocal() } = {}) {
  const db = await new Promise((resolve, reject) => {
    const req = factory.open(name, 2);
    req.onupgradeneeded = e => {
      const d = req.result, tx = req.transaction; // tout se passe dans la transaction de mise à jour : tout ou rien
      if (e.oldVersion < 1) {
        d.createObjectStore("subjects", { keyPath: "id" });
        d.createObjectStore("chapters", { keyPath: "id" }).createIndex("subjectId", "subjectId");
        d.createObjectStore("notes", { keyPath: "id" }).createIndex("chapterId", "chapterId");
        d.createObjectStore("photos", { keyPath: "id" }); // photos à part : modifier le texte ne réécrit pas les images
      }
      if (e.oldVersion < 2) {
        const sched = d.createObjectStore("schedule", { keyPath: "id" }); // planning de révision, à part lui aussi
        if (e.oldVersion >= 1) { // pages déjà enregistrées : première révision le lendemain de la mise à jour
          tx.objectStore("notes").getAllKeys().onsuccess = ev => { for (const id of ev.target.result) sched.put({ id, ...newState(today()) }); };
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("Mise à jour de la base bloquée : ferme les autres onglets ou fenêtres de KanKre, puis recharge."));
  });
  const STORE = { subject: "subjects", chapter: "chapters", note: "notes" };
  const run = async (stores, mode, fn) => { const tx = db.transaction(stores, mode); const out = await fn(tx); await done(tx); return out; };

  async function addSubject(name) {
    const rec = { id: newId(), name: cleanName(name), created: Date.now() };
    await run(["subjects"], "readwrite", tx => wrap(tx.objectStore("subjects").add(rec)));
    return rec.id;
  }
  async function addChapter(subjectId, name) {
    const nm = cleanName(name);
    return run(["subjects", "chapters"], "readwrite", async tx => {
      if (!(await wrap(tx.objectStore("subjects").get(subjectId)))) throw new Error("Matière introuvable.");
      const rec = { id: newId(), subjectId, name: nm, created: Date.now() };
      await wrap(tx.objectStore("chapters").add(rec));
      return rec.id;
    });
  }
  async function addNote({ chapterId, title, type, markdown, original, cropped }) {
    const t = cleanName(title);
    if (!NOTE_TYPES.includes(type)) throw new Error("Type de note inconnu.");
    return run(["chapters", "notes", "photos", "schedule"], "readwrite", async tx => {
      if (!(await wrap(tx.objectStore("chapters").get(chapterId)))) throw new Error("Chapitre introuvable.");
      const now = stamp(), rec = { id: newId(), chapterId, title: t, type, markdown: String(markdown ?? ""), created: now, order: now, updated: now };
      await wrap(tx.objectStore("notes").add(rec));
      await wrap(tx.objectStore("photos").add({ id: rec.id, original, cropped }));
      await wrap(tx.objectStore("schedule").add({ id: rec.id, ...newState(today()) }));
      return rec.id;
    });
  }
  async function getNote(id) {
    return run(["notes", "photos"], "readonly", async tx => {
      const rec = await wrap(tx.objectStore("notes").get(id));
      return rec ? { ...rec, ...(await wrap(tx.objectStore("photos").get(id))), id } : null;
    });
  }
  async function updateNote(id, patch) {
    return run(["chapters", "notes"], "readwrite", async tx => {
      const notes = tx.objectStore("notes"), rec = await wrap(notes.get(id));
      if (!rec) throw new Error("Note introuvable.");
      if ("title" in patch) rec.title = cleanName(patch.title);
      if ("type" in patch) { if (!NOTE_TYPES.includes(patch.type)) throw new Error("Type de note inconnu."); rec.type = patch.type; }
      if ("markdown" in patch) rec.markdown = String(patch.markdown ?? "");
      if ("chapterId" in patch) {
        if (!(await wrap(tx.objectStore("chapters").get(patch.chapterId)))) throw new Error("Chapitre introuvable.");
        rec.chapterId = patch.chapterId;
      }
      rec.updated = Date.now();
      await wrap(notes.put(rec));
    });
  }
  async function rename(kind, id, name) {
    const store = STORE[kind];
    if (!store) throw new Error("Type d'élément inconnu.");
    const nm = cleanName(name);
    return run([store], "readwrite", async tx => {
      const os = tx.objectStore(store), rec = await wrap(os.get(id));
      if (!rec) throw new Error("Élément introuvable.");
      if (kind === "note") { rec.title = nm; rec.updated = Date.now(); } else rec.name = nm;
      await wrap(os.put(rec));
    });
  }
  async function remove(kind, id) {
    if (!STORE[kind]) throw new Error("Type d'élément inconnu.");
    await run(["subjects", "chapters", "notes", "photos", "schedule"], "readwrite", async tx => {
      const delNote = async key => { await wrap(tx.objectStore("notes").delete(key)); await wrap(tx.objectStore("photos").delete(key)); await wrap(tx.objectStore("schedule").delete(key)); };
      const delNotesOf = async chapterId => { for (const key of await wrap(tx.objectStore("notes").index("chapterId").getAllKeys(chapterId))) await delNote(key); };
      const delChapter = async chapterId => { await delNotesOf(chapterId); await wrap(tx.objectStore("chapters").delete(chapterId)); };
      if (kind === "note") await delNote(id);
      else if (kind === "chapter") await delChapter(id);
      else {
        for (const key of await wrap(tx.objectStore("chapters").index("subjectId").getAllKeys(id))) await delChapter(key);
        await wrap(tx.objectStore("subjects").delete(id));
      }
    });
  }
  /** Planning de révision d'une page ({ id, due, interval, ease, reps, lapses, last, prev? }) ou null. */
  async function getSchedule(id) { return run(["schedule"], "readonly", async tx => (await wrap(tx.objectStore("schedule").get(id))) ?? null); }
  /**
   * Pages à réviser le jour `today` (ou en retard), regroupées par chapitre. Ne renvoie ni titre ni contenu : seulement les numéros
   * (position dans le chapitre) pour que l'écran de révision n'affiche rien avant que l'utilisateur ait essayé de restituer de tête.
   * [{ chapterId, chapterName, subjectId, subjectName, total, late, pages: [{ id, number }] }], chapitres en retard d'abord.
   */
  async function dueGroups(today) {
    return run(["subjects", "chapters", "notes", "schedule"], "readonly", async tx => {
      const due = (await wrap(tx.objectStore("schedule").getAll())).filter(s => s.due <= today);
      const notes = tx.objectStore("notes"), groups = new Map();
      for (const s of due) {
        const rec = await wrap(notes.get(s.id));
        if (!rec) continue;
        if (!groups.has(rec.chapterId)) groups.set(rec.chapterId, { late: 0, ids: new Set() });
        const g = groups.get(rec.chapterId); g.ids.add(s.id); g.late = Math.max(g.late, daysBetween(s.due, today));
      }
      const out = [];
      for (const [chapterId, g] of groups) {
        const chapter = await wrap(tx.objectStore("chapters").get(chapterId)), subject = chapter && await wrap(tx.objectStore("subjects").get(chapter.subjectId));
        if (!chapter || !subject) continue;
        const all = (await wrap(notes.index("chapterId").getAll(chapterId))).sort(byOrder);
        const pages = all.map((n, i) => ({ id: n.id, number: i + 1 })).filter(p => g.ids.has(p.id));
        out.push({ chapterId, chapterName: chapter.name, subjectId: subject.id, subjectName: subject.name, total: all.length, late: g.late, pages });
      }
      return out.sort((a, b) => (b.late - a.late) || byName({ name: a.subjectName }, { name: b.subjectName }) || byName({ name: a.chapterName }, { name: b.chapterName }));
    });
  }
  /** Nombre de pages à réviser le jour `today` (pastille de l'onglet). */
  async function dueCount(today) {
    return run(["schedule"], "readonly", async tx => (await wrap(tx.objectStore("schedule").getAll())).filter(s => s.due <= today).length);
  }
  /** Prochain jour de révision après `today` et nombre de pages concernées ; null s'il n'y a rien de planifié. */
  async function nextDue(today) {
    return run(["schedule"], "readonly", async tx => {
      const later = (await wrap(tx.objectStore("schedule").getAll())).filter(s => s.due > today);
      if (!later.length) return null;
      const day = later.reduce((m, s) => (s.due < m ? s.due : m), later[0].due);
      return { day, count: later.filter(s => s.due === day).length };
    });
  }
  /** Note (1 à 5) une page révisée le jour `today`, enregistre et renvoie son nouveau planning. Re-noter le même jour corrige la note. */
  async function rate(id, grade, today) {
    return run(["schedule"], "readwrite", async tx => {
      const os = tx.objectStore("schedule"), cur = await wrap(os.get(id));
      if (!cur) throw new Error("Page introuvable.");
      const next = { id, ...nextState(cur, grade, today) };
      await wrap(os.put(next));
      return next;
    });
  }  /** Monte (delta -1) ou descend (+1) une page d'un cran dans son chapitre en échangeant son rang avec sa voisine. false si déjà au bout. */
  async function moveNote(id, delta) {
    return run(["notes"], "readwrite", async tx => {
      const os = tx.objectStore("notes"), rec = await wrap(os.get(id));
      if (!rec) throw new Error("Note introuvable.");
      const list = (await wrap(os.index("chapterId").getAll(rec.chapterId))).sort(byOrder);
      const i = list.findIndex(n => n.id === id), j = i + (delta < 0 ? -1 : 1);
      if (j < 0 || j >= list.length) return false;
      const other = list[j], ra = rec.order ?? rec.created, rb = other.order ?? other.created;
      rec.order = rb; other.order = ra;
      await wrap(os.put(rec)); await wrap(os.put(other));
      return true;
    });
  }
  /** Applique d'un coup l'ordre des pages d'un chapitre (glisser-déposer) : ids = toutes les pages du chapitre, une fois chacune. */
  async function reorderNotes(chapterId, ids) {
    return run(["notes"], "readwrite", async tx => {
      const os = tx.objectStore("notes"), list = (await wrap(os.index("chapterId").getAll(chapterId))).sort(byOrder);
      const known = new Set(list.map(n => n.id));
      if (ids.length !== list.length || new Set(ids).size !== ids.length || !ids.every(id => known.has(id))) throw new Error("La liste des pages ne correspond pas au chapitre.");
      const ranks = list.map(n => n.order ?? n.created), byId = new Map(list.map(n => [n.id, n]));
      for (let i = 0; i < ids.length; i++) { const rec = byId.get(ids[i]); rec.order = ranks[i]; await wrap(os.put(rec)); }
    });
  }
  /** Arborescence complète, sans le contenu des notes ni les photos : [{id,name,chapters:[{id,name,notes:[{id,title,type,updated}]}]}]. */
  async function tree() {
    return run(["subjects", "chapters", "notes"], "readonly", async tx => {
      const [subjects, chapters, notes] = await Promise.all(["subjects", "chapters", "notes"].map(s => wrap(tx.objectStore(s).getAll())));
      return subjects.sort(byName).map(s => ({
        id: s.id, name: s.name,
        chapters: chapters.filter(c => c.subjectId === s.id).sort(byName).map(c => ({
          id: c.id, name: c.name,
          notes: notes.filter(n => n.chapterId === c.id).sort(byOrder).map(n => ({ id: n.id, title: n.title, type: n.type, updated: n.updated })),
        })),
      }));
    });
  }
  /** Recherche plein texte (titre, texte, chapitre, matière), sans accents ni casse ; tous les mots doivent apparaître. */
  async function search(query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return run(["subjects", "chapters", "notes"], "readonly", async tx => {
      const [subjects, chapters, notes] = await Promise.all(["subjects", "chapters", "notes"].map(s => wrap(tx.objectStore(s).getAll())));
      const sub = new Map(subjects.map(s => [s.id, s])), chap = new Map(chapters.map(c => [c.id, c]));
      const out = [];
      for (const n of notes) {
        const c = chap.get(n.chapterId), s = c && sub.get(c.subjectId);
        if (!c || !s) continue;
        const body = fold(n.markdown || ""), hay = `${fold(s.name)} ${fold(c.name)} ${fold(n.title)} ${body}`;
        if (!words.every(w => hay.includes(w))) continue;
        out.push({ noteId: n.id, chapterId: c.id, title: n.title, path: `${s.name} › ${c.name}`, ...snippetOf(n.markdown || "", words), order: s.name + c.name });
      }
      return out.sort((a, b) => a.order.localeCompare(b.order, "fr") || 0).map(({ order, ...r }) => r);
    });
  }
  /** Tout le contenu, photos comprises (pour la sauvegarde) : { subjects, chapters, notes: [{...note, original, cropped}] }. */
  async function dump() {
    return run(["subjects", "chapters", "notes", "photos", "schedule"], "readonly", async tx => {
      const [subjects, chapters, notes, photos, schedule] = await Promise.all(["subjects", "chapters", "notes", "photos", "schedule"].map(s => wrap(tx.objectStore(s).getAll())));
      const ph = new Map(photos.map(p => [p.id, p]));
      return { subjects, chapters, notes: notes.sort(byOrder).map(n => ({ ...n, original: ph.get(n.id)?.original, cropped: ph.get(n.id)?.cropped })), schedule: schedule.map(({ prev, ...s }) => s) };
    });
  }
  /**
   * Fusionne une sauvegarde dans la bibliothèque, en conservant les identifiants : ce qui existe déjà est ignoré (relancer ne
   * duplique rien). Tout est validé avant la moindre écriture ; une erreur n'écrit rien. Renvoie les nombres ajoutés / ignorés.
   */
  async function restore(data) {
    const arr = k => (Array.isArray(data?.[k]) ? data[k] : []);
    const str = (v, what) => { if (typeof v !== "string" || !v || v.length > 200) throw new Error(`Identifiant invalide (${what}).`); return v; };
    const num = v => (Number.isFinite(v) ? v : Date.now());
    return run(["subjects", "chapters", "notes", "photos", "schedule"], "readwrite", async tx => {
      const have = {};
      for (const s of ["subjects", "chapters", "notes"]) have[s] = new Set(await wrap(tx.objectStore(s).getAllKeys()));
      const subjects = [], chapters = [], notes = [], seenS = new Set(have.subjects), seenC = new Set(have.chapters);
      let skipped = 0;
      for (const s of arr("subjects")) {
        const id = str(s.id, "matière"); const name = cleanName(s.name);
        if (have.subjects.has(id)) continue;
        subjects.push({ id, name, created: num(s.created) }); seenS.add(id);
      }
      for (const c of arr("chapters")) {
        const id = str(c.id, "chapitre"), name = cleanName(c.name), subjectId = str(c.subjectId, "matière");
        if (!seenS.has(subjectId)) throw new Error(`Chapitre « ${name} » : sa matière est introuvable.`);
        if (have.chapters.has(id)) continue;
        chapters.push({ id, subjectId, name, created: num(c.created) }); seenC.add(id);
      }
      for (const n of arr("notes")) {
        const id = str(n.id, "page"), title = cleanName(n.title), chapterId = str(n.chapterId, "chapitre");
        if (!NOTE_TYPES.includes(n.type)) throw new Error(`Page « ${title} » : type inconnu.`);
        if (!seenC.has(chapterId)) throw new Error(`Page « ${title} » : son chapitre est introuvable.`);
        if (!(n.original instanceof Blob) || !(n.cropped instanceof Blob)) throw new Error(`Page « ${title} » : photo manquante.`);
        if (have.notes.has(id)) { skipped++; continue; }
        notes.push({ rec: { id, chapterId, title, type: n.type, markdown: String(n.markdown ?? ""), created: num(n.created), order: num(n.order ?? n.created), updated: num(n.updated) }, original: n.original, cropped: n.cropped });
      }
      for (const s of subjects) await wrap(tx.objectStore("subjects").add(s));
      for (const c of chapters) await wrap(tx.objectStore("chapters").add(c));
      const imported = new Map(arr("schedule").map(s => [s?.id, cleanSchedule(s)]));
      for (const n of notes) {
        await wrap(tx.objectStore("notes").add(n.rec)); await wrap(tx.objectStore("photos").add({ id: n.rec.id, original: n.original, cropped: n.cropped }));
        await wrap(tx.objectStore("schedule").add({ id: n.rec.id, ...(imported.get(n.rec.id) ?? newState(today())) })); // jamais d'écrasement : seules les pages ajoutées reçoivent un planning
      }
      return { subjects: subjects.length, chapters: chapters.length, notes: notes.length, skipped };
    });
  }
  return { addSubject, addChapter, addNote, getNote, updateNote, rename, remove, moveNote, reorderNotes, search, dump, restore, getSchedule, dueGroups, dueCount, nextDue, rate, tree, close: () => db.close() };
}
// snippet : texte de l'extrait (chaîne) ; parts : mêmes morceaux avec le mot cherché marqué { text, bold } pour l'affichage
const snippetOf = (md, words) => { const parts = makeSnippet(md, words); return { snippet: parts.map(p => p.text).join(""), parts }; };
/** Titre proposé pour une note : premier titre Markdown du texte, sinon « Page du jj/mm/aaaa ». */
export function suggestTitle(markdown, now = new Date()) {
  const m = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(String(markdown ?? "")) || /^\s*\*\*(.+?)\*\*\s*$/m.exec(String(markdown ?? ""));
  const t = m ? m[1].replace(/[*_`$\\]/g, "").trim() : "";
  if (t) return t.slice(0, MAX_NAME);
  const d = now;
  return `Page du ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}