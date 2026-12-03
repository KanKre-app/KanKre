// Réglages persistants (moteur, clé API, modèle). Stockés sur l'appareil uniquement (localStorage de l'origine).
const STORAGE_KEY = "kankre.settings";
const DEFAULTS = { engine: "cloud", apiKey: "", model: "" };

/** `storage` : tout objet compatible Storage (localStorage, ou un faux pour les tests). */
export function createSettings(storage) {
  const load = () => {
    let saved = {};
    try { saved = JSON.parse(storage.getItem(STORAGE_KEY) || "{}") || {}; } catch { /* contenu corrompu : valeurs par défaut */ }
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (typeof saved[k] === "string") out[k] = saved[k]; // uniquement les réglages connus
    return out;
  };
  let state = load();
  return {
    get: () => ({ ...state }),
    /** Enregistre tout de suite. La clé est nettoyée (espaces, sauts de ligne collés). */
    update(partial) {
      const next = { ...state, ...partial };
      if (typeof next.apiKey === "string") next.apiKey = next.apiKey.trim();
      state = next;
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    },
    hasKey: () => state.apiKey.length > 0,
  };
}

/** Demande au navigateur de ne pas effacer les données du site. Renvoie true si accordé. Ne lève jamais d'erreur. */
export async function requestPersistentStorage(nav) {
  try {
    return (await nav.storage?.persist?.()) === true;
  } catch {
    return false;
  }
}
