// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { createSettings, requestPersistentStorage } from "../src/settings.js";

beforeEach(() => localStorage.clear());

describe("createSettings", () => {
  it("renvoie les valeurs par défaut quand rien n'est enregistré", () => {
    expect(createSettings(localStorage).get()).toEqual({ engine: "cloud", apiKey: "", model: "" });
  });

  it("enregistre immédiatement chaque modification, sans attendre la sortie du champ", () => {
    const s = createSettings(localStorage);
    s.update({ apiKey: "AIza-test" });
    expect(createSettings(localStorage).get().apiKey).toBe("AIza-test"); // un nouvel objet = un rechargement de page
  });

  it("nettoie les espaces et sauts de ligne collés avec la clé", () => {
    const s = createSettings(localStorage);
    s.update({ apiKey: "  AIza-test\n " });
    expect(s.get().apiKey).toBe("AIza-test");
  });

  it("garde les autres réglages quand on en modifie un seul", () => {
    const s = createSettings(localStorage);
    s.update({ apiKey: "k", model: "m1" });
    s.update({ model: "m2" });
    expect(s.get()).toEqual({ engine: "cloud", apiKey: "k", model: "m2" });
  });

  it("ignore un contenu corrompu au lieu de planter au démarrage", () => {
    localStorage.setItem("kankre.settings", "{pas du json");
    expect(createSettings(localStorage).get().engine).toBe("cloud");
  });

  it("ne garde que les réglages connus (pas de clés inattendues)", () => {
    localStorage.setItem("kankre.settings", JSON.stringify({ apiKey: "k", evil: "x" }));
    expect(createSettings(localStorage).get()).toEqual({ engine: "cloud", apiKey: "k", model: "" });
  });

  it("indique si une clé est enregistrée sans exposer sa valeur", () => {
    const s = createSettings(localStorage);
    expect(s.hasKey()).toBe(false);
    s.update({ apiKey: "k" });
    expect(s.hasKey()).toBe(true);
  });
});

describe("requestPersistentStorage", () => {
  it("demande le stockage persistant et renvoie le résultat", async () => {
    const nav = { storage: { persist: async () => true } };
    expect(await requestPersistentStorage(nav)).toBe(true);
  });

  it("renvoie false si le navigateur ne sait pas le faire", async () => {
    expect(await requestPersistentStorage({})).toBe(false);
  });

  it("renvoie false si la demande échoue", async () => {
    const nav = { storage: { persist: async () => { throw new Error("refusé"); } } };
    expect(await requestPersistentStorage(nav)).toBe(false);
  });
});
