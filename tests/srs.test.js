import { describe, it, expect } from "vitest";
import { addDays, daysBetween, todayLocal, newState, nextState, MAX_INTERVAL } from "../src/srs.js";

const strip = ({ prev, ...s }) => s; // état sans l'instantané de correction

describe("dates (jours calendaires locaux, sans horloge cachée)", () => {
  it("addDays passe les fins de mois, d'année et les années bissextiles", () => {
    expect(addDays("2026-12-30", 5)).toBe("2027-01-04");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-12-04", 0)).toBe("2026-12-04");
  });
  it("todayLocal donne le jour local, même tard le soir", () => {
    expect(todayLocal(new Date(2026, 11, 4, 23, 59))).toBe("2026-12-04");
    expect(todayLocal(new Date(2026, 0, 1, 0, 0))).toBe("2026-01-01");
  });
});

describe("newState : une nouvelle page est due le lendemain", () => {
  it("état initial", () => {
    expect(newState("2026-12-04")).toEqual({ due: "2026-12-05", interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null });
  });
});

describe("nextState : effet de chaque note (de 1 à 5)", () => {
  const fresh = newState("2026-12-04"), today = "2026-12-05";
  const mature = { due: today, interval: 10, ease: 2.5, reps: 3, lapses: 0, last: "2026-11-25" };
  const cases = [
    // [libellé, état, note, intervalle, facilité, reps, lapses]
    ["nouvelle page, 1", fresh, 1, 1, 2.3, 0, 1],
    ["nouvelle page, 2", fresh, 2, 1, 2.3, 0, 1],
    ["nouvelle page, 3", fresh, 3, 1, 2.35, 0, 0],
    ["nouvelle page, 4", fresh, 4, 1, 2.5, 1, 0],
    ["nouvelle page, 5", fresh, 5, 1, 2.6, 1, 0],
    ["page mûre, 1 (oubli)", mature, 1, 1, 2.3, 0, 1],
    ["page mûre, 2", mature, 2, 1, 2.3, 0, 1],
    ["page mûre, 3", mature, 3, 12, 2.35, 3, 0],
    ["page mûre, 4", mature, 4, 25, 2.5, 4, 0],
    ["page mûre, 5", mature, 5, 33, 2.6, 4, 0],
  ];
  it.each(cases)("%s", (_, st, grade, interval, ease, reps, lapses) => {
    const n = nextState(st, grade, today);
    expect(n.interval).toBe(interval); expect(n.ease).toBeCloseTo(ease, 5); expect(n.reps).toBe(reps); expect(n.lapses).toBe(lapses);
    expect(n.last).toBe(today); expect(n.due).toBe(addDays(today, interval));
  });
  it("4, 4, 4 : intervalles 1, 3, puis 8 jours", () => {
    let s = fresh; const days = ["2026-12-05", "2026-12-06", "2026-12-09"], got = [];
    for (const d of days) { s = nextState(s, 4, d); got.push(s.interval); }
    expect(got).toEqual([1, 3, 8]);
    expect(s.due).toBe("2026-12-17");
  });
  it("un oubli après une bonne série remet à 1 jour mais garde l'historique d'échecs", () => {
    const n = nextState(mature, 1, today);
    expect(n.interval).toBe(1); expect(n.due).toBe("2026-12-06"); expect(n.lapses).toBe(1);
  });
  it("la facilité ne descend jamais sous 1,3", () => {
    let s = { ...mature, ease: 1.3 }; s = nextState(s, 1, today);
    expect(s.ease).toBe(1.3);
    expect(nextState({ ...mature, ease: 1.35 }, 3, today).ease).toBeCloseTo(1.3, 5);
  });
  it("l'intervalle est plafonné à 365 jours", () => {
    const n = nextState({ ...mature, interval: 300 }, 4, today);
    expect(n.interval).toBe(MAX_INTERVAL); expect(n.interval).toBe(365);
    expect(n.due).toBe(addDays(today, 365));
  });
  it("une note hors 1 à 5 est refusée", () => {
    for (const g of [0, 6, 2.5, NaN, "4", null, undefined]) expect(() => nextState(mature, g, today)).toThrow(/note/i);
  });
  it("ne modifie pas l'état reçu", () => {
    const frozen = Object.freeze({ ...mature }); expect(() => nextState(frozen, 4, today)).not.toThrow();
    expect(frozen.interval).toBe(10);
  });
});

describe("corriger la note du jour : une seule révision compte", () => {
  const mature = { due: "2026-12-05", interval: 10, ease: 2.5, reps: 3, lapses: 0, last: "2026-11-25" }, today = "2026-12-05";
  it("noter 4 puis corriger en 1 = noter 1 directement", () => {
    const first = nextState(mature, 4, today), corrected = nextState(first, 1, today);
    expect(strip(corrected)).toEqual(strip(nextState(mature, 1, today)));
  });
  it("noter 1 puis corriger en 5 = noter 5 directement (les échecs ne s'accumulent pas)", () => {
    const corrected = nextState(nextState(mature, 1, today), 5, today);
    expect(strip(corrected)).toEqual(strip(nextState(mature, 5, today)));
    expect(corrected.lapses).toBe(0);
  });
  it("un autre jour, la note repart de l'état courant (pas de l'instantané)", () => {
    const d1 = nextState(mature, 4, today), d2 = nextState(d1, 4, "2026-12-30");
    expect(d2.reps).toBe(5); expect(d2.interval).toBe(Math.round(d1.interval * d1.ease));
  });
});

describe("daysBetween", () => {
  it("nombre de jours entiers entre deux jours, négatif si le second est avant", () => {
    expect(daysBetween("2026-12-05", "2026-12-10")).toBe(5);
    expect(daysBetween("2026-12-10", "2026-12-05")).toBe(-5);
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
    expect(daysBetween("2026-12-04", "2026-12-04")).toBe(0);
  });
});