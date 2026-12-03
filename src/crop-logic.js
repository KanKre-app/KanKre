// Logique pure du recadrage : quel coin bouge, et de combien. Aucun accès au DOM.

/** Indice du coin le plus proche du point (en cas d'égalité, le premier). Pas de distance maximale : un appui n'importe où choisit un coin. */
export function nearestCorner(corners, point) {
  let best = 0, bestD = Infinity;
  corners.forEach((c, i) => {
    const d = Math.hypot(c.x - point.x, c.y - point.y);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

/**
 * Déplace le coin `index` du même déplacement que le doigt (pointer - start), borné à l'image.
 * Le coin ne saute pas sous le doigt : on peut l'ajuster sans le masquer.
 * Renvoie un nouveau tableau, `corners` n'est pas modifié.
 */
export function moveCorner(corners, index, start, pointer, bounds) {
  const clamp = (v, max) => Math.min(max, Math.max(0, v));
  return corners.map((c, i) => i !== index ? c : {
    x: clamp(c.x + (pointer.x - start.x), bounds.width),
    y: clamp(c.y + (pointer.y - start.y), bounds.height),
  });
}
