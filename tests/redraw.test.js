import { describe, it, expect } from "vitest";
import { labelsToWork } from "../src/redraw.js";

describe("labelsToWork", () => {
  // page 1000 x 2000 ; recadrage x 100..600, y 200..500 ; échelle de travail 2
  const rect = { x: 100, y: 200, w: 500, h: 300 };
  it("convertit box_2d [ymin,xmin,ymax,xmax] (0-1000) en pixels de travail [x0,y0,x1,y1]", () => {
    const out = labelsToWork([{ text: "a", kind: "text", box: [200, 100, 240, 200] }], rect, 1000, 2000, 2);
    expect(out).toEqual([{ text: "a", kind: "text", box: [0, 400, 200, 560] }]);
  });
  it("borne les boîtes au recadrage", () => {
    const [l] = labelsToWork([{ text: "a", kind: "text", box: [0, 0, 1000, 1000] }], rect, 1000, 2000, 2);
    expect(l.box).toEqual([0, 0, 1000, 600]);
  });
  it("ignore les libellés sans boîte, ou dont la boîte est hors du recadrage ou vide", () => {
    const out = labelsToWork([
      { text: "sans", kind: "text" },
      { text: "hors", kind: "text", box: [900, 900, 950, 950] },
      { text: "vide", kind: "text", box: [250, 150, 250, 150] },
      { text: "ok", kind: "math", box: [220, 120, 260, 220] },
    ], rect, 1000, 2000, 2);
    expect(out.map(l => l.text)).toEqual(["ok"]);
    expect(out[0].kind).toBe("math");
  });
});
