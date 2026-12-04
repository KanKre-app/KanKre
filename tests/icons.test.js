// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { icon, iconButton, ICON_NAMES } from "../src/icons.js";

describe("jeu d'icônes", () => {
  it("contient les icônes nécessaires à la refonte", () => {
    for (const n of ["camera", "gear", "pencil", "trash", "plus", "up", "down", "back", "check", "chevron", "search", "library", "review", "home", "retry", "copy", "save", "saved"]) expect(ICON_NAMES).toContain(n);
  });
  it.each(ICON_NAMES)("« %s » : svg décoratif 24×24, trait 1,75, couleur du texte, aucune donnée utilisateur", name => {
    const s = icon(name);
    expect(s.tagName.toLowerCase()).toBe("svg"); expect(s.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(s.getAttribute("aria-hidden")).toBe("true"); expect(s.getAttribute("stroke")).toBe("currentColor"); expect(s.getAttribute("stroke-width")).toBe("1.75");
    expect(s.querySelectorAll("path,circle,rect").length).toBeGreaterThan(0);
    expect(s.innerHTML).not.toMatch(/<script|on\w+=|href=/i);
  });
  it("une icône inconnue donne un svg vide plutôt qu'une erreur", () => { expect(icon("nope").children.length).toBe(0); });
  it("iconButton : bouton avec nom accessible, infobulle, icône masquée et gestionnaire", () => {
    let n = 0; const b = iconButton("trash", "Supprimer", () => n++);
    expect(b.tagName).toBe("BUTTON"); expect(b.type).toBe("button"); expect(b.getAttribute("aria-label")).toBe("Supprimer"); expect(b.title).toBe("Supprimer");
    expect(b.querySelector("svg").getAttribute("aria-hidden")).toBe("true"); b.click(); expect(n).toBe(1);
    expect(b.textContent).toBe("");
  });
  it("un libellé avec du HTML reste du texte (jamais interprété)", () => {
    const b = iconButton("plus", "<img src=x onerror=alert(1)>"); expect(b.querySelector("img")).toBeNull(); expect(b.getAttribute("aria-label")).toContain("<img");
  });
});