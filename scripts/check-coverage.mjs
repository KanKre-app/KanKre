#!/usr/bin/env node
// Cliquet de couverture : la couverture des lignes (tests unitaires) ne doit pas passer sous la valeur de CONSTRAINTS.md - tolérance.
// Lit coverage/lcov.info (écrit par `vitest run --coverage`), sans relancer les tests.
// Pendant la période d'avertissement (WARN_UNTIL) un recul est signalé sans bloquer ; CONSTRAINTS_ENFORCE=1 force le blocage.
import { existsSync, readFileSync } from "node:fs";

const WARN_UNTIL = Date.parse("2026-12-18"), TOLERANCE = 0.5;
if (!existsSync("coverage/lcov.info")) { console.error("check-coverage : coverage/lcov.info absent (lancer `vitest run --coverage` d'abord)."); process.exit(2); }
const row = /Couverture du projet \(lignes\)\s*\|\s*([\d.]+)\s*%/.exec(readFileSync("CONSTRAINTS.md", "utf8"));
if (!row) { console.error("check-coverage : ligne « Couverture du projet (lignes) » introuvable dans CONSTRAINTS.md."); process.exit(2); }
const baseline = Number(row[1]);
let found = 0, hit = 0;
for (const l of readFileSync("coverage/lcov.info", "utf8").split(/\r?\n/)) { if (l.startsWith("LF:")) found += Number(l.slice(3)); else if (l.startsWith("LH:")) hit += Number(l.slice(3)); }
if (!found) { console.error("check-coverage : aucune ligne mesurée."); process.exit(2); }
const now = (hit / found) * 100;
console.log(`check-coverage : ${now.toFixed(2)} % des lignes (référence ${baseline} %, tolérance ${TOLERANCE} %).`);
if (now >= baseline - TOLERANCE) { if (now > baseline + 1) console.log(`  La couverture a progressé : mets la référence à ${now.toFixed(1)} % dans CONSTRAINTS.md.`); process.exit(0); }
const enforce = process.env.CONSTRAINTS_ENFORCE === "1" || Date.now() >= WARN_UNTIL;
console.error(`  RECUL de couverture (${(baseline - now).toFixed(2)} points) : ${enforce ? "bloquant." : "avertissement jusqu'au 2026-12-18, bloquant ensuite."}`);
process.exit(enforce ? 1 : 0);