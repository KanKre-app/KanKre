// Répétition espacée : calcul pur de la prochaine révision d'une page (dérivé de SM-2, jours entiers).
// Aucune horloge ici : le jour (« AAAA-MM-JJ », calendrier local) est toujours passé en paramètre.
export const MAX_INTERVAL = 365; // jours
const MIN_EASE = 1.3, START_EASE = 2.5;

const DAY = 86400000;
const parse = day => { const [y, m, d] = day.split("-").map(Number); return Date.UTC(y, m - 1, d); };

/** Jour calendaire local d'une date (« 2026-12-04 »), sans conversion en UTC. */
export function todayLocal(date = new Date()) {
  const p = n => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Jour + n jours (n peut être négatif). */
export function addDays(day, n) {
  const d = new Date(parse(day) + n * DAY);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Nombre de jours entiers de `a` à `b` (négatif si `b` est avant `a`). */
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / DAY);

/** Planning d'une nouvelle page, due le lendemain du jour donné. */
export function newState(createdDay) {
  return { due: addDays(createdDay, 1), interval: 0, ease: START_EASE, reps: 0, lapses: 0, last: null };
}

/**
 * Nouvel état après une révision notée de 1 (oublié) à 5 (facile) le jour `today`.
 * Noter à nouveau le même jour recalcule depuis l'état d'avant la première note (`prev`) : une seule révision compte.
 */
export function nextState(state, grade, today) {
  if (!Number.isInteger(grade) || grade < 1 || grade > 5) throw new Error("La note doit être un entier de 1 à 5.");
  const { prev: _drop, ...base0 } = state;
  const base = state.last === today && state.prev ? state.prev : base0;
  let { interval, ease, reps, lapses } = base;
  if (grade <= 2) { reps = 0; lapses += 1; interval = 1; ease = Math.max(MIN_EASE, ease - 0.2); }
  else if (grade === 3) { interval = Math.max(1, Math.round(interval * 1.2)); ease = Math.max(MIN_EASE, ease - 0.15); }
  else {
    reps += 1;
    const raw = reps === 1 ? 1 : reps === 2 ? 3 : interval * ease;
    interval = Math.max(1, Math.round(grade === 5 ? raw * 1.3 : raw));
    if (grade === 5) ease += 0.1;
  }
  interval = Math.min(MAX_INTERVAL, interval);
  return { due: addDays(today, interval), interval, ease, reps, lapses, last: today, prev: base };
}