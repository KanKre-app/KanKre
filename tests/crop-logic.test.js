import { describe, it, expect } from "vitest";
import { nearestCorner, moveCorner } from "../src/crop-logic.js";

const corners = [{ x: 100, y: 100 }, { x: 900, y: 100 }, { x: 900, y: 1400 }, { x: 100, y: 1400 }];
const bounds = { width: 1000, height: 1500 };

describe("nearestCorner", () => {
  it("choisit le coin le plus proche même quand l'appui est loin de tous les coins", () => {
    expect(nearestCorner(corners, { x: 500, y: 300 })).toBe(0);   // milieu haut, plus proche du coin haut-gauche (égalité cassée par l'ordre)
    expect(nearestCorner(corners, { x: 600, y: 200 })).toBe(1);
    expect(nearestCorner(corners, { x: 700, y: 1000 })).toBe(2);
    expect(nearestCorner(corners, { x: 50, y: 1300 })).toBe(3);
  });

  it("choisit le coin le plus proche au centre de l'image", () => {
    expect(nearestCorner(corners, { x: 480, y: 740 })).toBe(0);
    expect(nearestCorner(corners, { x: 520, y: 760 })).toBe(2);
  });
});

describe("moveCorner", () => {
  it("déplace le coin du même déplacement que le doigt, sans le faire sauter sous le doigt", () => {
    // le doigt touche à (500,300) loin du coin 0 (100,100), puis glisse de +30,+20
    const out = moveCorner(corners, 0, { x: 500, y: 300 }, { x: 530, y: 320 }, bounds);
    expect(out[0]).toEqual({ x: 130, y: 120 });
  });

  it("ne modifie ni les autres coins ni le tableau d'origine", () => {
    const out = moveCorner(corners, 2, { x: 0, y: 0 }, { x: 10, y: 10 }, bounds);
    expect(out[0]).toEqual(corners[0]);
    expect(out[1]).toEqual(corners[1]);
    expect(out[3]).toEqual(corners[3]);
    expect(corners[2]).toEqual({ x: 900, y: 1400 });
  });

  it("garde le coin dans l'image", () => {
    const out = moveCorner(corners, 1, { x: 0, y: 0 }, { x: 500, y: -500 }, bounds);
    expect(out[1]).toEqual({ x: 1000, y: 0 });
  });
});
