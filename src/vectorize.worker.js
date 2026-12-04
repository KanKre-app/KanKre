// Calcul du redessin hors du fil principal : l'interface reste fluide pendant l'analyse (1 à quelques secondes par schéma).
import { vectorizeFigure } from "./vectorize.js";

self.onmessage = ({ data: { id, width, height, buffer, labels, ignore, figBox } }) => {
  try {
    const r = vectorizeFigure({ data: new Uint8ClampedArray(buffer), width, height }, labels, ignore, figBox);
    self.postMessage({ id, ok: true, svg: r.svg, view: r.view });
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  }
};
