// Sauvegarde / restauration de la bibliothèque en un fichier ZIP.
//   kankre.json                      : inventaire (ids, ordre, types, chemins des fichiers) ; seul fichier lu à l'import
//   Matière/Chapitre/01 - Titre.md   : le texte de chaque page, lisible hors de KanKre
//   (kankre.json contient aussi `schedule`, le planning de révision ; champ facultatif, absent des anciennes sauvegardes)
//   photos/<id>-original.jpg, <id>-page.jpg : photo d'origine et page recadrée
// Les réglages (dont la clé API) n'y figurent jamais. Un ZIP importé n'est pas fiable : tailles bornées, tout est validé.
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";

const APP = "KanKre", VERSION = 1;
const IMG_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const LIMITS = { maxFiles: 20000, maxFileSize: 80 * 1024 * 1024, maxTotal: 1.5 * 1024 * 1024 * 1024 };

const safeName = (s, fallback = "sans nom") => String(s).replace(/[\u0000-\u001f\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").replace(/^[.\s-]+|[.\s]+$/g, "").slice(0, 60) || fallback;
const imgType = t => (IMG_TYPES[t] ? t : "image/jpeg");
const bytes = async b => new Uint8Array(await b.arrayBuffer());

/** Construit le ZIP (Uint8Array) de toute la bibliothèque. */
export async function buildBackup(lib) {
  const { subjects, chapters, notes, schedule } = await lib.dump();
  const files = {}, used = new Set(), subj = new Map(subjects.map(s => [s.id, s])), chap = new Map(chapters.map(c => [c.id, c]));
  const index = new Map(); // numéro de page dans son chapitre
  const out = [];
  for (const n of notes) {
    const c = chap.get(n.chapterId), s = c && subj.get(c.subjectId);
    if (!c || !s) continue;
    const k = (index.get(c.id) || 0) + 1; index.set(c.id, k);
    let base = `${safeName(s.name)}/${safeName(c.name)}/${String(k).padStart(2, "0")} - ${safeName(n.title, "page")}`, md = `${base}.md`;
    for (let i = 2; used.has(md.toLowerCase()); i++) md = `${base} (${i}).md`;
    used.add(md.toLowerCase());
    const ot = imgType(n.original?.type), ct = imgType(n.cropped?.type);
    const originalFile = `photos/${n.id}-original.${IMG_TYPES[ot]}`, croppedFile = `photos/${n.id}-page.${IMG_TYPES[ct]}`;
    files[md] = strToU8(n.markdown || "");
    files[originalFile] = [await bytes(n.original), { level: 0 }];
    files[croppedFile] = [await bytes(n.cropped), { level: 0 }];
    out.push({ id: n.id, chapterId: n.chapterId, title: n.title, type: n.type, created: n.created, order: n.order, updated: n.updated, mdFile: md, originalFile, originalType: ot, croppedFile, croppedType: ct });
  }
  files["kankre.json"] = strToU8(JSON.stringify({ app: APP, version: VERSION, exported: new Date().toISOString(), subjects, chapters, notes: out, schedule }, null, 1));
  return zipSync(files);
}

/** Lit et valide un ZIP ; renvoie { subjects, chapters, notes } prêt pour lib.restore(). Ne touche à rien. */
export async function readBackup(data, limits = {}) {
  const L = { ...LIMITS, ...limits };
  let count = 0, total = 0, files;
  try {
    files = unzipSync(data, { filter: f => {
      if (++count > L.maxFiles) throw new Error("trop de fichiers");
      if (f.originalSize > L.maxFileSize) throw new Error("fichier trop volumineux");
      if ((total += f.originalSize) > L.maxTotal) throw new Error("archive trop volumineuse");
      return true;
    } });
  } catch (e) {
    if (/^trop|trop volumineu/.test(e.message)) throw new Error(`Sauvegarde refusée : ${e.message} (archive trop grosse ou suspecte).`);
    throw new Error("Ce fichier n'est pas une sauvegarde KanKre valide (ZIP illisible).");
  }
  if (!files["kankre.json"]) throw new Error("Ce ZIP n'est pas une sauvegarde KanKre (kankre.json absent).");
  let m;
  try { m = JSON.parse(strFromU8(files["kankre.json"])); } catch { throw new Error("Sauvegarde illisible : kankre.json n'est pas du JSON valide."); }
  if (!m || m.app !== APP) throw new Error("Ce ZIP n'est pas une sauvegarde KanKre.");
  if (m.version !== VERSION) throw new Error(`Version de sauvegarde non prise en charge (${m.version}).`);
  const need = p => { if (typeof p !== "string" || !Object.hasOwn(files, p)) throw new Error(`Fichier manquant dans la sauvegarde : ${String(p).slice(0, 80)}`); return files[p]; };
  const notes = (Array.isArray(m.notes) ? m.notes : []).map(n => ({
    id: n.id, chapterId: n.chapterId, title: n.title, type: n.type, created: n.created, order: n.order, updated: n.updated,
    markdown: strFromU8(need(n.mdFile)),
    original: new Blob([need(n.originalFile)], { type: imgType(n.originalType) }),
    cropped: new Blob([need(n.croppedFile)], { type: imgType(n.croppedType) }),
  }));
  return { subjects: Array.isArray(m.subjects) ? m.subjects : [], chapters: Array.isArray(m.chapters) ? m.chapters : [], notes, schedule: Array.isArray(m.schedule) ? m.schedule : [] };
}