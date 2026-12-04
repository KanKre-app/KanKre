// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cloudEngine, listModels } from "../src/gemini.js";

afterEach(() => vi.unstubAllGlobals());
const img = new Blob(["x"], { type: "image/jpeg" });
const okResponse = () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }) });

describe("moteur Cloud : sécurité des requêtes", () => {
  it("envoie la clé dans un en-tête, jamais dans l'adresse", async () => {
    const f = vi.fn(async () => okResponse()); vi.stubGlobal("fetch", f);
    await cloudEngine.transcribe({ image: img, prompt: "p", settings: { apiKey: "SECRET-KEY", model: "gemini-2.5-flash" } });
    const [url, opts] = f.mock.calls[0];
    expect(url).not.toContain("SECRET-KEY"); expect(opts.headers["x-goog-api-key"]).toBe("SECRET-KEY");
    expect(url.startsWith("https://generativelanguage.googleapis.com/")).toBe(true);
  });
  it("refuse un nom de modèle qui pourrait détourner l'adresse (chemin, requête, fragment)", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    for (const model of ["../../evil", "a/b", "m?x=1", "m#f", "m:generateContent/../x", "m\n", "a b", ""]) {
      await expect(cloudEngine.transcribe({ image: img, prompt: "p", settings: { apiKey: "k", model } })).rejects.toThrow();
    }
    expect(f).not.toHaveBeenCalled();
  });
  it("accepte les noms de modèles Gemini usuels", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okResponse()));
    for (const model of ["gemini-2.5-flash", "gemini-3-flash-preview", "gemini-1.5-pro-002", "gemma-3-27b-it"]) {
      await expect(cloudEngine.transcribe({ image: img, prompt: "p", settings: { apiKey: "k", model } })).resolves.toMatchObject({ text: "ok" });
    }
  });
  it("le message d'erreur du serveur ne contient pas la clé saisie", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, statusText: "Bad", json: async () => ({ error: { message: "API key not valid" } }) })));
    await expect(listModels("SECRET-KEY")).rejects.toThrow(/400/);
    await expect(listModels("SECRET-KEY")).rejects.not.toThrow(/SECRET-KEY/);
  });
});