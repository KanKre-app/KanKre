import { describe, it, expect } from "vitest";
import { boxToPixels, parseFigureBlock, figureBounds, mergeOrphanLabels } from "../src/figures.js";

describe("boxToPixels", () => {
  it("convertit [ymin, xmin, ymax, xmax] (0-1000) en pixels, dans le bon ordre", () => {
    expect(boxToPixels([100, 200, 500, 800], 1000, 2000, 0)).toEqual({ x: 200, y: 200, w: 600, h: 800 });
  });

  it("ajoute une marge proportionnelle à la taille de la boîte", () => {
    expect(boxToPixels([400, 400, 600, 600], 1000, 1000, 0.1)).toEqual({ x: 380, y: 380, w: 240, h: 240 });
  });

  it("ne sort jamais de l'image", () => {
    expect(boxToPixels([0, 0, 1000, 1000], 800, 600, 0.2)).toEqual({ x: 0, y: 0, w: 800, h: 600 });
    const r = boxToPixels([900, 900, 1000, 1000], 1000, 1000, 0.5);
    expect(r.x + r.w).toBeLessThanOrEqual(1000);
    expect(r.y + r.h).toBeLessThanOrEqual(1000);
  });

  it("tolère un léger dépassement (le modèle déborde parfois de quelques unités)", () => {
    expect(boxToPixels([-5, -3, 504, 1004], 1000, 1000, 0)).toEqual({ x: 0, y: 0, w: 1000, h: 504 });
  });

  it("rejette les boîtes invalides", () => {
    const bad = [null, undefined, "x", [], [1, 2, 3], [1, 2, 3, "a"], [0, 0, NaN, 10],
      [500, 100, 400, 800], [100, 800, 500, 200], [100, 100, 100, 800], [0, 0, 5000, 5000], [-900, 0, 100, 100]];
    bad.forEach(b => expect(boxToPixels(b, 1000, 1000, 0.02), JSON.stringify(b)).toBeNull());
  });

  it("rejette une boîte minuscule (bruit)", () => {
    expect(boxToPixels([500, 500, 505, 505], 1000, 1000, 0)).toBeNull();
  });

  it("renvoie des entiers", () => {
    Object.values(boxToPixels([123, 321, 777, 888], 1234, 987, 0.03)).forEach(v => expect(Number.isInteger(v)).toBe(true));
  });
});

describe("parseFigureBlock — format par lignes", () => {
  const block = `box: 100 200 500 800
caption: Tube de flamme
label: 150 500 250 700 | text | burned
label: 520 300 560 500 | math | T_{high}`;

  it("lit la boîte, la légende et les libellés (texte ou formule)", () => {
    const f = parseFigureBlock(block);
    expect(f.box).toEqual([100, 200, 500, 800]);
    expect(f.caption).toBe("Tube de flamme");
    expect(f.labels).toEqual([
      { text: "burned", box: [150, 500, 250, 700], kind: "text" },
      { text: "T_{high}", box: [520, 300, 560, 500], kind: "math" },
    ]);
  });

  it("garde intacts les antislashs LaTeX (le défaut du JSON : \\frac devenait un saut de page)", () => {
    const f = parseFigureBlock("box: 0 0 500 500\nlabel: 10 10 60 90 | math | \\frac{\\partial T}{\\partial t}");
    expect(f.labels[0].text).toBe("\\frac{\\partial T}{\\partial t}");
  });

  it("accepte des nombres séparés par virgules ou entre crochets", () => {
    expect(parseFigureBlock("box: [100, 200, 500, 800]").box).toEqual([100, 200, 500, 800]);
    expect(parseFigureBlock("box_2d: 100,200,500,800").box).toEqual([100, 200, 500, 800]);
  });

  it("accepte une barre verticale dans le texte du libellé", () => {
    expect(parseFigureBlock("box: 0 0 500 500\nlabel: 1 1 50 50 | text | a | b").labels[0].text).toBe("a | b");
  });

  it("tolère les majuscules, les espaces et les fins de ligne Windows", () => {
    const f = parseFigureBlock("  BOX :  100 200 500 800 \r\n Caption:  c \r\n");
    expect(f.box).toEqual([100, 200, 500, 800]);
    expect(f.caption).toBe("c");
  });

  it("type texte par défaut quand le type est absent ou inconnu", () => {
    const f = parseFigureBlock("box: 0 0 500 500\nlabel: 1 1 50 50 | burned\nlabel: 1 1 50 50 | zzz | gas");
    expect(f.labels.map(l => [l.text, l.kind])).toEqual([["burned", "text"], ["gas", "text"]]);
  });

  it("garde la figure sans boîte si celle-ci est absente ou invalide", () => {
    expect(parseFigureBlock("caption: c").box).toBeNull();
    expect(parseFigureBlock("box: 5 5 1 1\ncaption: c").box).toBeNull();
    expect(parseFigureBlock("box: 1 2 3\ncaption: c").box).toBeNull();
  });

  it("ignore les libellés sans texte ; garde sans boîte ceux dont la boîte est invalide", () => {
    const f = parseFigureBlock("box: 0 0 500 500\nlabel: 1 2 3 4 |  | \nlabel: 9 9 1 1 | text | ok\nlabel: 10 10 60 90 | text | bon\nlabel: sans boite");
    expect(f.labels.map(l => [l.text, l.box])).toEqual([["ok", null], ["bon", [10, 10, 60, 90]], ["sans boite", null]]);
  });

  it("renvoie null quand aucune ligne n'est reconnue (le bloc sera affiché tel quel)", () => {
    expect(parseFigureBlock("")).toBeNull();
    expect(parseFigureBlock("du texte libre\nsans structure")).toBeNull();
    expect(parseFigureBlock("42")).toBeNull();
  });

  it("limite le nombre de libellés et la longueur des textes (réponse non fiable)", () => {
    const many = Array.from({ length: 1000 }, (_, i) => `label: 0 0 10 10 | text | l${i}`).join("\n");
    expect(parseFigureBlock("box: 0 0 500 500\n" + many).labels.length).toBeLessThanOrEqual(200);
    expect(parseFigureBlock("box: 0 0 500 500\ncaption: " + "x".repeat(5000)).caption.length).toBeLessThanOrEqual(300);
  });

  it("accepte encore l'ancien format JSON (secours si le modèle l'utilise)", () => {
    const f = parseFigureBlock('{"box_2d":[100,200,500,800],"caption":"c","labels":[{"text":"a","box_2d":[1,2,30,40]}]}');
    expect(f.box).toEqual([100, 200, 500, 800]);
    expect(f.labels).toEqual([{ text: "a", box: [1, 2, 30, 40], kind: "text" }]);
    expect(parseFigureBlock("{pas du json")).toBeNull();
  });
});

describe("figureBounds", () => {
  it("englobe le dessin ET ses libellés (les libellés dehors ne sont plus coupés)", () => {
    const f = { box: [100, 200, 500, 800], labels: [
      { text: "flame front", box: [520, 300, 600, 500], kind: "text" },
      { text: "close", box: [60, 700, 120, 900], kind: "text" },
    ] };
    expect(figureBounds(f)).toEqual([60, 200, 600, 900]);
  });

  it("ignore les libellés sans boîte", () => {
    expect(figureBounds({ box: [100, 200, 500, 800], labels: [{ text: "a", box: null, kind: "text" }] })).toEqual([100, 200, 500, 800]);
  });

  it("fonctionne même sans boîte de dessin, à partir des libellés seuls", () => {
    expect(figureBounds({ box: null, labels: [{ text: "a", box: [10, 20, 30, 40], kind: "text" }, { text: "b", box: [50, 60, 70, 80], kind: "text" }] })).toEqual([10, 20, 70, 80]);
  });

  it("renvoie null s'il n'y a aucune boîte", () => {
    expect(figureBounds({ box: null, labels: [] })).toBeNull();
  });

  it("reste dans l'échelle 0-1000", () => {
    expect(figureBounds({ box: [-20, -10, 500, 1030], labels: [] })).toEqual([0, 0, 500, 1000]);
  });
});

describe("mergeOrphanLabels", () => {
  const A = () => ({ box: [100, 200, 500, 800], caption: "tube", labels: [{ text: "gas", box: [150, 500, 250, 700], kind: "text" }] });
  const orphan = (labels, caption = "") => ({ box: null, caption, labels });
  const L = (text, box) => ({ text, box, kind: "text" });

  it("rattache à son schéma un « schéma » qui n'est qu'un libellé voisin (cas flame front / DTD)", () => {
    const out = mergeOrphanLabels([A(), orphan([L("flame front", [520, 300, 600, 500])]), orphan([L("DTD", [610, 200, 660, 300])])]);
    expect(out[0].labels.map(l => l.text)).toEqual(["gas", "flame front", "DTD"]);
    expect(out[1].merged).toBe(true);
    expect(out[2].merged).toBe(true);
  });

  it("laisse en place un libellé trop éloigné de tout schéma", () => {
    const out = mergeOrphanLabels([A(), orphan([L("loin", [950, 900, 990, 990])])]);
    expect(out[0].labels).toHaveLength(1);
    expect(out[1].merged).toBeFalsy();
    expect(out[1].labels).toHaveLength(1);
  });

  it("rattache au schéma le plus proche quand il y en a plusieurs", () => {
    const B = { box: [700, 200, 950, 800], caption: "b", labels: [] };
    const out = mergeOrphanLabels([A(), B, orphan([L("près de B", [660, 300, 695, 500])])]);
    expect(out[1].labels.map(l => l.text)).toEqual(["près de B"]);
    expect(out[0].labels).toHaveLength(1);
  });

  it("rattache seulement les libellés proches ; l'orphelin garde les autres", () => {
    const out = mergeOrphanLabels([A(), orphan([L("près", [520, 300, 600, 500]), L("loin", [950, 900, 990, 990])])]);
    expect(out[0].labels.map(l => l.text)).toEqual(["gas", "près"]);
    expect(out[1].merged).toBeFalsy();
    expect(out[1].labels.map(l => l.text)).toEqual(["loin"]);
  });

  it("ne touche pas un bloc sans libellé positionné", () => {
    const out = mergeOrphanLabels([A(), orphan([L("sans position", null)]), orphan([], "légende seule")]);
    expect(out[1].merged).toBeFalsy();
    expect(out[2].merged).toBeFalsy();
    expect(out[0].labels).toHaveLength(1);
  });

  it("ne fait rien s'il n'existe aucun schéma positionné, et ignore les blocs illisibles (null)", () => {
    const o = orphan([L("a", [10, 10, 50, 50])]);
    expect(mergeOrphanLabels([o])[0].merged).toBeFalsy();
    expect(mergeOrphanLabels([null, A(), null])).toHaveLength(3);
    expect(mergeOrphanLabels([null, A(), null])[0]).toBeNull();
  });

  it("ne modifie pas les objets passés en entrée", () => {
    const a = A();
    mergeOrphanLabels([a, orphan([L("x", [520, 300, 600, 500])])]);
    expect(a.labels).toHaveLength(1);
  });
});
