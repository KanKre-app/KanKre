// Markdown (+ LaTeX, Mermaid, SVG) -> HTML assaini. Tout contenu transcrit est non fiable :
// la clé API est lisible par n'importe quel script de la page, donc on filtre systématiquement.
import { Marked } from "marked";
import markedKatex from "marked-katex-extension";
import DOMPurify from "dompurify";

const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const SANITIZE = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
  FORBID_TAGS: ["script", "foreignObject", "iframe", "object", "embed", "style", "link", "meta", "form", "input"],
  FORBID_ATTR: ["srcdoc", "formaction"],
};

// Liens : nouvel onglet, sans accès à la page ni référent (la page KanKre reste ouverte, rien ne fuit vers le site visité).
if (DOMPurify.isSupported) DOMPurify.addHook("afterSanitizeAttributes", node => { // (absent hors navigateur : tests sans DOM)
  if (node.tagName === "A" && node.hasAttribute("href")) { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer"); }
});

export const sanitize = html => DOMPurify.sanitize(html, SANITIZE);

// Sortie de Mermaid (générée par le moteur en securityLevel "strict", pas par le modèle) : elle a besoin de <style>
// (couleurs des formes) ; ses règles sont limitées à son propre id. Le SVG écrit par le modèle, lui, reste sans <style>.
const SANITIZE_MERMAID = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true },
  ADD_TAGS: ["style"],
  FORBID_TAGS: ["script", "iframe", "object", "embed", "link", "meta", "form", "input"],
  FORBID_ATTR: ["srcdoc", "formaction"],
};
const sanitizeMermaid = svg => DOMPurify.sanitize(svg, SANITIZE_MERMAID);

const marked = new Marked({ gfm: true, breaks: true }) // breaks : une ligne écrite sous une autre reste sur sa ligne (comme sur la page);
marked.use(markedKatex({ throwOnError: false, nonStandard: true, output: "htmlAndMathml" }));
// Mise en forme du manuscrit que Markdown n'a pas : ==surligné== et ++souligné++ (le texte peut contenir gras, italique, formules).
const inlineMark = (name, mark, tag) => ({
  name, level: "inline",
  start: src => { const i = src.indexOf(mark); return i < 0 ? undefined : i; },
  tokenizer(src) {
    const esc = mark.replace(/[+=]/g, "\\$&"), m = new RegExp(`^${esc}(?=\\S)((?:(?!${esc})[^\\n])+?)(?<=\\S)${esc}`).exec(src);
    return m ? { type: name, raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined;
  },
  renderer(tok) { return `<${tag}>${this.parser.parseInline(tok.tokens)}</${tag}>`; },
});
marked.use({ extensions: [inlineMark("highlight", "==", "mark"), inlineMark("underline", "++", "u")] });
marked.use({
  renderer: {
    code({ text, lang }) {
      const kind = (lang || "").trim().toLowerCase();
      if (kind === "mermaid") {
        // Le source reste dans <code> : un attribut data-* contenant "-->" serait supprimé par DOMPurify.
        return `<div class="diagram" data-kind="mermaid"><pre><code>${escapeHtml(text)}</code></pre></div>`;
      }
      if (kind === "figure") {
        // Données JSON dans un <pre> masqué (pas dans un attribut : DOMPurify supprime ceux qui contiennent "-->").
        // figures.js les lit puis les remplace par le schéma découpé dans la photo.
        return `<figure class="figure"><pre class="figure-data" hidden>${escapeHtml(text)}</pre></figure>`;
      }
      if (kind === "svg") {
        return `<figure class="diagram svg-fig">${sanitize(text)}</figure>`;
      }
      return false; // rendu par défaut (bloc de code)
    },
  },
});

/** Convertit du Markdown en HTML sûr. Les blocs mermaid sont hydratés ensuite par hydrateDiagrams(). */
export function renderMarkdown(md) {
  return sanitize(marked.parse(md ?? ""));
}

let mermaidPromise;
function loadMermaid() {
  mermaidPromise ??= import("mermaid").then(m => {
    // htmlLabels:false -> libellés en <text> SVG (pas de <foreignObject>), plus sûr et fiable une fois assaini.
    m.default.initialize({ startOnLoad: false, securityLevel: "strict", theme: "default", htmlLabels: false, flowchart: { htmlLabels: false } });
    return m.default;
  });
  return mermaidPromise;
}

/** Remplace chaque bloc mermaid par son SVG. En cas d'erreur de syntaxe, le code source reste affiché. */
export async function hydrateDiagrams(root) {
  const nodes = [...root.querySelectorAll('.diagram[data-kind="mermaid"]')];
  if (!nodes.length) return;
  const mermaid = await loadMermaid();
  let n = 0;
  for (const el of nodes) {
    try {
      const source = el.querySelector("code")?.textContent ?? "";
      const { svg } = await mermaid.render(`mmd-${Date.now()}-${n++}`, source);
      el.innerHTML = sanitizeMermaid(svg);
    } catch (err) {
      console.error("Mermaid :", err);
      el.classList.add("diagram-error");
      el.insertAdjacentHTML("afterbegin", `<p class="err">Schéma Mermaid invalide : ${escapeHtml(String(err.message || err).split("\n")[0])}</p>`);
    }
  }
}
