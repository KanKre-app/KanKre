// Extraits de recherche : le texte Markdown d'une page est converti en texte lisible, puis découpé autour du mot cherché,
// qui ressort en gras. Fonctions pures. Les extraits sont des suites de segments { text, bold } : l'affichage les pose avec
// textContent (jamais interprétés comme du HTML).

/** Minuscules sans accents ; la longueur ne change pas (NFD, puis suppression des diacritiques, caractère par caractère). */
export const fold = s => [...String(s)].map(ch => ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()).join("");

const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", partial: "∂", nabla: "∇", infty: "∞", cdot: "·", times: "×", leq: "≤", geq: "≥", approx: "≈", rightarrow: "→", to: "→", Rightarrow: "⇒", uparrow: "↑", downarrow: "↓" };

function texToPlain(t) {
  let s = t;
  for (let i = 0; i < 3; i++) s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2");
  s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|mathcal|boldsymbol)\s*\{([^{}]*)\}/g, "$1");
  s = s.replace(/\\([A-Za-z]+)/g, (_, name) => GREEK[name] ?? "");
  return s.replace(/\\[,;:! ]/g, " ").replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}

/** Markdown -> texte lisible sur une ligne : sans blocs de code ni schémas, sans marques de mise en forme, formules simplifiées. */
export function toPlainText(md) {
  if (!md) return "";
  let s = String(md).replace(/```[\s\S]*?(?:```|$)/g, " ");
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, f) => ` ${texToPlain(f)} `).replace(/\$(?=\S)([^$\n]*?\S)\$/g, (_, f) => texToPlain(f));
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  s = s.split(/\r?\n/).map(line => {
    if (/^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line) && /\|/.test(line)) return ""; // ligne de séparation de tableau
    if (/^\s*([-*_]\s*){3,}$/.test(line)) return "";                                  // trait horizontal
    return line.replace(/^\s{0,3}#{1,6}\s+/, "").replace(/^\s*>+\s?/, "").replace(/^\s*[-*+]\s+(\[[ xX]\]\s+)?/, "").replace(/^\s*\d+[.)]\s+/, "").replace(/\|/g, " ");
  }).join(" ");
  return s.replace(/\*\*|==|\+\+|~~|`|(?<![\w*])\*(?=\S)|(?<=\S)\*(?![\w*])/g, "").replace(/\s+/g, " ").trim();
}

/** Extrait de ~120 caractères autour du premier mot trouvé : [{ text, bold }]. `words` : mots déjà passés par fold(). */
export function makeSnippet(md, words, { before = 40, after = 80 } = {}) {
  const plain = toPlainText(md), folded = fold(plain);
  const hits = words.map(w => folded.indexOf(w)).filter(i => i >= 0).sort((a, b) => a - b);
  let a = hits.length ? Math.max(0, hits[0] - before) : 0, end = Math.min(plain.length, (hits.length ? hits[0] : 0) + after);
  if (a > 0) { const sp = plain.indexOf(" ", a); if (sp >= 0 && sp < hits[0]) a = sp + 1; }         // pas de mot coupé au début
  if (end < plain.length) { const sp = plain.lastIndexOf(" ", end); if (sp > (hits[0] ?? 0)) end = sp; } // ni à la fin
  const win = plain.slice(a, end), fw = folded.slice(a, end), marks = [];
  for (const w of words) { if (!w) continue; for (let i = fw.indexOf(w); i >= 0; i = fw.indexOf(w, i + w.length)) marks.push([i, i + w.length]); }
  marks.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const m of marks) { const last = merged[merged.length - 1]; if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]); else merged.push([...m]); }
  const segs = []; let pos = 0;
  for (const [x, y] of merged) { if (x > pos) segs.push({ text: win.slice(pos, x), bold: false }); segs.push({ text: win.slice(x, y), bold: true }); pos = y; }
  if (pos < win.length) segs.push({ text: win.slice(pos), bold: false });
  if (!segs.length) segs.push({ text: "", bold: false });
  if (a > 0) segs.unshift({ text: "…", bold: false });
  if (end < plain.length) segs.push({ text: "…", bold: false });
  return segs;
}