// Garde-fous de la refonte UI : contrastes des jetons (clair et sombre), aucune couleur en dur dans les composants, polices embarquées.
import { describe, it, expect } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync("src/tokens.css", "utf8");
const block = (src, re) => { const m = re.exec(src); return m ? Object.fromEntries([...m[1].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(x => [x[1], x[2].trim()])) : {}; };
const light = block(css, /^:root\s*\{([^}]*)\}/m);
const dark = { ...light, ...block(css, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/m) };

const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = hex => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("jetons : contrastes (WCAG)", () => {
  it("les deux thèmes définissent les mêmes jetons de couleur", () => {
    const colors = o => Object.entries(o).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(v)).map(([k]) => k).sort();
    expect(colors(light).length).toBeGreaterThan(10); expect(colors(dark)).toEqual(colors(light));
  });
  for (const [name, t] of [["clair", light], ["sombre", dark]]) {
    describe(name, () => {
      it.each([
        ["texte / fond", "text", "bg", 4.5], ["texte / surface", "text", "surface", 4.5],
        ["texte atténué / fond", "text-muted", "bg", 4.5], ["texte atténué / surface", "text-muted", "surface", 4.5],
        ["texte sur bouton accent", "on-accent", "accent", 4.5],
        ["accent en texte / fond", "accent-text", "bg", 4.5], ["accent en texte / surface", "accent-text", "surface", 4.5],
        ["danger / fond", "danger", "bg", 4.5], ["danger / surface", "danger", "surface", 4.5], ["succès / surface", "ok", "surface", 4.5],
        ["titres des notes / surface", "heading", "surface", 4.5],
        ["texte / surlignage", "text", "mark", 4.5],
        ["contour des contrôles / fond", "control-line", "bg", 3], ["contour des contrôles / surface", "control-line", "surface", 3],
        ["anneau de focus / fond", "focus", "bg", 3], ["anneau de focus / surface", "focus", "surface", 3],
        ["accent (fond de bouton) / fond", "accent", "bg", 3],
      ])("%s ≥ %s", (_, fg, bg, min) => { expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(min); });
    });
  }
});

describe("feuille de style", () => {
  const style = readFileSync("src/style.css", "utf8");
  it("aucune couleur hexadécimale en dur dans les composants (tout passe par les jetons)", () => {
    expect(style.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
  });
  it("le mouvement réduit coupe les transitions et animations", () => {
    expect(style).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*transition:\s*none/);
  });
  it("un anneau de focus visible est défini", () => { expect(style).toMatch(/:focus-visible\s*\{[^}]*outline/); });
});

describe("polices embarquées", () => {
  const fonts = readFileSync("src/fonts.css", "utf8");
  it("deux familles, servies en local (aucune URL externe)", () => {
    expect(fonts).toMatch(/Crimson Pro/); expect(fonts).toMatch(/Atkinson Hyperlegible/);
    expect(fonts).not.toMatch(/https?:/);
  });
  it("poids total des fichiers de polices ≤ 250 Ko", () => {
    const files = [...fonts.matchAll(/url\("?([^")]+\.woff2)"?\)/g)].map(m => m[1].replace(/['"]/g, ""));
    expect(files.length).toBeGreaterThanOrEqual(3);
    const total = files.reduce((s, f) => s + statSync(resolve("src", f)).size, 0);
    expect(total).toBeLessThanOrEqual(250 * 1024);
  });
});