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