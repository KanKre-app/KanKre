// Moteur Cloud : API Gemini appelée directement depuis le navigateur (CORS vérifié).
// Interface commune des moteurs : transcribe({ image: Blob, prompt, settings }) -> string

const API = "https://generativelanguage.googleapis.com/v1beta";

async function errorFrom(r) {
  let msg = r.statusText;
  try { msg = (await r.json()).error?.message || msg; } catch { /* corps non JSON */ }
  return new Error(`Gemini ${r.status} : ${msg}`);
}

export async function listModels(key) {
  const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
  if (!r.ok) throw await errorFrom(r);
  const j = await r.json();
  return j.models
    .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map(m => m.name.replace(/^models\//, ""))
    .sort();
}

/** Modèle conseillé par défaut : un « flash » généraliste (ni lite, ni image, ni audio). */
export function pickDefaultModel(models) {
  const ok = models.filter(m => /flash/.test(m) && !/lite|image|tts|audio|live|thinking-exp|preview-\d{2}-\d{2}/.test(m));
  return ok[ok.length - 1] || models[0];
}

const toBase64 = blob => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(",")[1]);
  fr.onerror = () => rej(fr.error);
  fr.readAsDataURL(blob);
});

export const cloudEngine = {
  id: "cloud",
  label: "Cloud (Gemini)",
  async transcribe({ image, prompt, settings }) {
    if (!settings.apiKey) throw new Error("Clé API manquante (Réglages).");
    if (!settings.model) throw new Error("Aucun modèle choisi (Réglages).");
    // le nom du modèle entre dans l'adresse : lettres, chiffres, point, tiret, souligné uniquement (pas de /, ?, #, :, espace)
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(settings.model)) throw new Error("Nom de modèle invalide (Réglages).");
    const r = await fetch(`${API}/models/${settings.model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": settings.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: image.type || "image/jpeg", data: await toBase64(image) } }] }],
        generationConfig: { temperature: 0.1 },
      }),
    });
    if (!r.ok) throw await errorFrom(r);
    const j = await r.json();
    const cand = j.candidates?.[0];
    const text = (cand?.content?.parts || []).map(p => p.text || "").join("");
    if (!text) throw new Error(`Réponse vide (${cand?.finishReason || j.promptFeedback?.blockReason || "raison inconnue"}).`);
    return { text, finishReason: cand?.finishReason, usage: j.usageMetadata };
  },
};
