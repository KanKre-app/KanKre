import { describe, it, expect } from "vitest";
import { fold, toPlainText, makeSnippet } from "../src/snippet.js";

describe("fold", () => {
  it("minuscules sans accents, même longueur", () => { expect(fold("Éléphant ÇA")).toBe("elephant ca"); expect(fold("Œil").length).toBe(3); });
});

describe("toPlainText : le Markdown devient du texte lisible", () => {
  it("retire titres, puces, numéros, citations, gras, italique, surlignage et soulignement", () => {
    const md = "# Titre\n\n## Sous-titre\n- **gras** et *italique*\n1. ==surligné== puis ++souligné++\n> encadré";
    expect(toPlainText(md)).toBe("Titre Sous-titre gras et italique surligné puis souligné encadré");
  });
  it("supprime les blocs ``` en entier (schémas, code) mais garde le texte autour", () => {
    const md = "Avant\n\n```figure\nbox: 1 2 3 4\nlabel: 1 2 3 4 | text | flame\n```\n\nAprès";
    expect(toPlainText(md)).toBe("Avant Après");
  });
  it("garde le contenu du code en ligne et le texte des liens, supprime les images", () => {
    expect(toPlainText("voir `x = 1` et [le site](https://a.b/c) ![fig](u.png) fin")).toBe("voir x = 1 et le site fin");
  });
  it("rend les formules lisibles : plus de $ ni d'antislash ni d'accolades", () => {
    const t = toPlainText("Nombre de Lewis $L_e = \\alpha / D$ et $$\\frac{a}{b}$$ puis $T_{high}$");
    expect(t).not.toMatch(/[$\\{}]/);
    expect(t).toContain("L_e"); expect(t).toContain("α"); expect(t).toContain("a/b"); expect(t).toContain("T_high");
  });
  it("aplatit les tableaux et les retours à la ligne", () => {
    expect(toPlainText("| a | b |\n|---|---|\n| 1 | 2 |")).toBe("a b 1 2");
    expect(toPlainText("ligne un\nligne deux\n\n\nligne trois")).toBe("ligne un ligne deux ligne trois");
  });
  it("texte vide ou nul : chaîne vide", () => { expect(toPlainText("")).toBe(""); expect(toPlainText(null)).toBe(""); });
});

describe("makeSnippet : extrait autour du mot, mot en gras", () => {
  const bold = segs => segs.filter(s => s.bold).map(s => s.text);
  it("met en gras le mot trouvé, sans tenir compte de la casse ni des accents", () => {
    const segs = makeSnippet("La flamme laminaire de prémélange est stable.", ["premelange"]);
    expect(bold(segs)).toEqual(["prémélange"]);
    expect(segs.map(s => s.text).join("")).toBe("La flamme laminaire de prémélange est stable.");
  });
  it("met en gras chaque mot cherché et chaque occurrence dans l'extrait", () => {
    const segs = makeSnippet("flamme et flamme, puis diffusion", ["flamme", "diffusion"]);
    expect(bold(segs)).toEqual(["flamme", "flamme", "diffusion"]);
  });
  it("coupe autour du premier mot avec des points de suspension aux extrémités coupées", () => {
    const long = "mot ".repeat(60) + "rarissime " + "fin ".repeat(60);
    const text = makeSnippet(long, ["rarissime"]).map(s => s.text).join("");
    expect(text.startsWith("…")).toBe(true); expect(text.endsWith("…")).toBe(true);
    expect(text).toContain("rarissime"); expect(text.length).toBeLessThan(160);
  });
  it("le texte vient du texte lisible : plus de Markdown dans l'extrait", () => {
    const text = makeSnippet("```figure\nbox: 1 2 3 4\n```\n\n## Lewis number : $L_e$ défini", ["lewis"]).map(s => s.text).join("");
    expect(text).not.toMatch(/```|\$|##|box:/); expect(text).toContain("Lewis number");
  });
  it("mot absent du texte lisible (trouvé ailleurs, ex. titre) : début du texte, rien en gras", () => {
    const segs = makeSnippet("Un texte quelconque.", ["absent"]);
    expect(segs.map(s => s.text).join("")).toBe("Un texte quelconque."); expect(bold(segs)).toEqual([]);
  });
  it("jamais de HTML interprété : le texte reste du texte", () => {
    const segs = makeSnippet("<img src=x onerror=alert(1)> mot", ["mot"]);
    expect(segs.every(s => typeof s.text === "string")).toBe(true);
  });
});