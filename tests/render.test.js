// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderMarkdown } from "../src/render.js";

describe("renderMarkdown", () => {
  it("rend les titres, listes et tableaux", () => {
    const html = renderMarkdown("# Titre\n\n- a\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |");
    expect(html).toContain("<h1");
    expect(html).toContain("<li>a</li>");
    expect(html).toContain("<table");
  });

  it("rend les formules LaTeX avec KaTeX", () => {
    const html = renderMarkdown("Soit $E = mc^2$ et\n\n$$\\frac{a}{b}$$");
    expect(html).toContain('class="katex');
  });

  it("garde un schéma SVG mais retire tout ce qui est exécutable", () => {
    const md = '```svg\n<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script><circle cx="5" cy="5" r="3" onclick="x()"/><text x="1" y="1">flame front</text></svg>\n```';
    const html = renderMarkdown(md);
    expect(html).toContain("<circle");
    expect(html).toContain("flame front");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onload|onclick/i);
  });

  it("neutralise le HTML hostile dans le texte transcrit", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> et <a href="javascript:alert(1)">lien</a> <iframe src="//evil"></iframe>');
    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/<iframe/i);
  });

  it("prépare un bloc figure : données JSON conservées (même avec '-->'), rien d'exécutable", () => {
    const html = renderMarkdown('```figure\n{"box_2d":[1,2,300,400],"caption":"a --> b <img src=x onerror=alert(1)>"}\n```');
    const box = document.createElement("div");
    box.innerHTML = html;
    const data = box.querySelector("figure.figure .figure-data");
    expect(data).not.toBeNull();
    expect(JSON.parse(data.textContent).caption).toContain("a --> b");
    // le texte hostile reste du texte inerte (échappé) : aucun élément <img> ni attribut onerror réel
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector("[onerror]")).toBeNull();
  });

  it("prépare un bloc mermaid à hydrater, source échappée", () => {
    const html = renderMarkdown('```mermaid\ngraph TD; A["<b>x</b>"]-->B\n```');
    expect(html).toContain('data-kind="mermaid"');
    expect(html).not.toContain("<b>x</b>");
    // le source (avec ses flèches "-->") doit survivre à l'assainissement, sinon Mermaid reçoit un texte vide
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector(".diagram code").textContent).toContain('A["<b>x</b>"]-->B');
  });
});

describe("liens", () => {
  it("un lien externe s'ouvre dans un nouvel onglet, sans accès à la page ni référent", () => {
    const d = document.createElement("div"); d.innerHTML = renderMarkdown("[x](https://example.org/a)");
    const a = d.querySelector("a"); expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toMatch(/noopener/); expect(a.getAttribute("rel")).toMatch(/noreferrer/);
  });
  it("un lien javascript: est supprimé", () => {
    const d = document.createElement("div"); d.innerHTML = renderMarkdown("[x](javascript:alert(1)) <a href=\"javascript:alert(1)\">y</a>");
    d.querySelectorAll("a").forEach(a => expect(a.getAttribute("href") || "").not.toMatch(/javascript/i));
  });
});

describe("mise en forme du manuscrit : ==surligné== et ++souligné++", () => {
  const html = md => renderMarkdown(md);
  it("==texte== devient un surlignage", () => { expect(html("un ==mot clé== ici")).toContain("<mark>mot clé</mark>"); });
  it("++texte++ devient un soulignement", () => { expect(html("un ++terme++ ici")).toContain("<u>terme</u>"); });
  it("se combine avec le gras, l'italique et les formules", () => {
    expect(html("==**important**==")).toContain("<mark><strong>important</strong></mark>");
    expect(html("++$E=mc^2$++")).toMatch(/<u>.*katex.*<\/u>/s);
    expect(html("==un *peu* de tout==")).toContain("<em>peu</em>");
  });
  it("fonctionne dans les titres et les listes", () => {
    expect(html("## ++Titre++")).toMatch(/<h2[^>]*><u>Titre<\/u><\/h2>/);
    expect(html("- ==a==\n- b")).toContain("<li><mark>a</mark></li>");
  });
  it("ne touche pas au code ni aux égalités ou incréments ordinaires", () => {
    expect(html("`a == b` et `i++`")).not.toContain("<mark>");
    expect(html("`a == b` et `i++`")).not.toContain("<u>");
    expect(html("si a == b alors i++ puis j++")).not.toMatch(/<mark>|<u>/);
    expect(html("$a == b$")).not.toContain("<mark>");
  });
  it("un marqueur non fermé reste du texte", () => { expect(html("==ouvert sans fin")).toContain("==ouvert sans fin"); });
  it("reste assaini : aucune balise dangereuse via un surlignage", () => {
    const h = html("==<img src=x onerror=alert(1)>== ++<script>alert(1)</script>++");
    expect(h).not.toMatch(/onerror|<script/i);
  });
});

describe("retours à la ligne de l'écriture manuscrite", () => {
  it("des lignes écrites les unes sous les autres restent sur des lignes séparées", () => {
    const h = renderMarkdown("Step 1: Pressure increases\nStep 2: Temperature increases\nStep 3: Expansion");
    expect((h.match(/<br/g) || []).length).toBe(2);
    expect(h).toMatch(/Step 1: Pressure increases<br>\s*Step 2/);
  });
  it("une ligne vide sépare toujours deux paragraphes", () => {
    expect((renderMarkdown("a\n\nb").match(/<p>/g) || []).length).toBe(2);
  });
  it("les listes ne sont pas affectées", () => {
    const h = renderMarkdown("- a\n- b");
    expect(h).not.toContain("<br"); expect((h.match(/<li>/g) || []).length).toBe(2);
  });
});