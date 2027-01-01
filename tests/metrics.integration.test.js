import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { demonAttackCounts, exportFileName, gameRecord, exportFiles } from "../src/state/metrics.js";
import { makeZip } from "../src/lib/zip.js";
import { aggregateHistory, createHistoryPdf } from "../src/state/historyPdf.js";
import { csvCell, toCsv } from "../src/lib/csv.js";
import { buildXlsmFromTemplate, parseCsvRows, readZipEntries } from "../src/lib/xlsm.js";
import { clearHistory, loadHistory, saveGame, removeGame, syncVictoryHistory } from "../src/state/history.js";
import { loadBets, saveBet } from "../src/state/bets.js";
import { actorStatus, calculatedNightOptions, calculatedNightValues, revealRoleOptions, nightSteps } from "../src/state/logic.js";

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
const { initialState, newPlayer, reducer } = await server.ssrLoadModule("/src/state/store.jsx");
await server.close();

test("las alineaciones exportadas reflejan al jugador al actuar, incluso si cambia después", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["sailor", "goon", "po", "professor"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[0].alignment = "mal";
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "sailor", actorId: "id0", targetId: "id1", slot: "target" });
  state = reducer(state, { type: "GOON_CHOSEN", stepId: "sailor", goonId: "id1", chooserIds: ["id0"] });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "id1", sober: false } });
  assert.equal(state.players[1].alignment, "mal");
  state.players[0].alignment = "bien";
  const record = gameRecord(state);
  const action = record.nightActions.find((a) => a.step === "sailor");
  assert.equal(action.actorAlignment, "mal");
  assert.equal(action.targetAlignment, "bien");
  const lines = exportFiles([record]).find((f) => f.name === "acciones_nocturnas.csv").data.replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = lines[0].split(";");
  const row = lines[1].split(";");
  assert.equal(row[header.indexOf("actor_equipo")], "Mal");
  assert.equal(row[header.indexOf("objetivo_equipo")], "Bien");
});

test("las fases conservan su tipo y suman bien las duraciones de noche y día", () => {
  const state = {
    scriptId: "trouble-brewing",
    players: [],
    phaseLog: [
      { night: true, n: 1, at: 100_000 },
      { night: false, n: 1, at: 160_000 },
      { night: true, n: 2, at: 280_000 },
    ],
    startedAt: 100_000,
    endedAt: 400_000,
    night: 2,
    day: 1,
    result: { team: "bien", reason: "" },
  };
  const record = gameRecord(state);
  assert.equal(record.nightsMs, 180_000);
  assert.equal(record.daysMs, 120_000);
  const files = exportFiles([record]);
  const games = files.find((file) => file.name === "partidas.csv");
  const gameHeader = games.data.replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";");
  const gameValues = games.data.replace(/^\uFEFF/, "").split(/\r?\n/)[1].split(";");
  assert.equal(gameValues[gameHeader.indexOf("duracion_noches_seg")], "180");
  assert.equal(gameValues[gameHeader.indexOf("duracion_dias_seg")], "120");

  const phases = files.find((file) => file.name === "fases.csv");
  const phaseLines = phases.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const phaseHeader = phaseLines[0].split(";");
  const phaseRows = phaseLines.slice(1).map((line) => line.split(";"));
  assert.ok(phaseHeader.includes("numero_fase"));
  assert.deepEqual(phaseRows.map((row) => row[phaseHeader.indexOf("fase")]), ["N1", "D1", "N2"]);
  assert.deepEqual(phaseRows.map((row) => row[phaseHeader.indexOf("duracion_seg")]), ["60", "120", "120"]);
});

test("partidas.csv exporta el rol y los bluffs de cada Minion sin columnas de nombre redundantes", () => {
  const record = {
    id: "partida-minions", scriptName: "Trouble Brewing + Buchón", players: [
      { seat: 1, name: "Lucía", startRole: "envenenador", finalRole: "envenenador", startGood: false, finalGood: false, alive: true },
    ],
    setup: { minionRecipients: [{ seat: 1, role: "envenenador", bluffs: ["chef", "virgen", "monje"] }] },
    phases: [], deaths: [], resurrections: [], executions: [], events: [], nightActions: [], dayActions: [],
  };
  const csv = exportFiles([record]).find((file) => file.name === "partidas.csv").data.replace(/^\uFEFF/, "");
  const [headerLine, rowLine] = csv.trim().split(/\r?\n/);
  const header = headerLine.split(";");
  const row = rowLine.split(";");
  assert.equal(header.some((column) => /^(?:\d+_minion|minion_\d+)_jugador$/.test(column)), false);
  assert.equal(row[header.indexOf("minion_1_rol")], "Envenenador");
  assert.equal(row[header.indexOf("minion_1_bluff_1")], "Chef");
  assert.equal(row[header.indexOf("minion_1_bluff_2")], "Virgen");
  assert.equal(row[header.indexOf("minion_1_bluff_3")], "Monje");
});

test("eventos.csv omite numero_fase y conserva la fase completa", () => {
  const record = gameRecord({
    scriptId: "trouble-brewing",
    players: [],
    phaseLog: [],
    startedAt: 100_000,
    endedAt: 200_000,
    night: 1,
    day: 0,
    log: [{ id: "e1", at: "N1", t: 110_000, text: "🌙 Noche 1: Anochecer" }],
    result: { team: "bien", reason: "" },
  });
  const csv = exportFiles([record]).find((file) => file.name === "eventos.csv");
  const header = csv.data.replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";");
  assert.deepEqual(header, [
    "partida_id", "orden_evento", "fase", "tipo_fase", "texto",
  ]);
});

test("el Historial conserva hasta 500 eventos por partida", () => {
  let state = initialState();
  for (let index = 1; index <= 505; index++) {
    state = reducer(state, { type: "LOG", text: `Evento ${index}` });
  }
  assert.equal(state.log.length, 500);
  assert.equal(state.log[0].text, "Evento 6");
  assert.equal(state.log.at(-1).text, "Evento 505");
});

test("cantidad_acciones_nocturnas cuenta decisiones únicas y no objetivos", () => {
  const record = gameRecord({
    scriptId: "trouble-brewing",
    players: [],
    phaseLog: [{ night: true, n: 1, at: 100_000 }],
    startedAt: 100_000,
    endedAt: 200_000,
    night: 1,
    day: 0,
    result: { team: "bien", reason: "" },
  });
  record.nightActions = [
    { night: 1, step: "adivina", actor: 2, slot: "p1", actionId: "A0001" },
    { night: 1, step: "adivina", actor: 2, slot: "p2", actionId: "A0001" },
    { night: 1, step: "pukka", actor: 4, slot: "target", actionId: "A0002" },
    { night: 1, step: "pukka", actor: 4, slot: "prev", actionId: "A0003" },
  ];
  const csv = exportFiles([record]).find((file) => file.name === "fases.csv");
  const lines = csv.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const header = lines[0].split(";");
  assert.equal(lines[1].split(";")[header.indexOf("cantidad_acciones_nocturnas")], "3");
});

test("acciones nocturnas antiguas sin accion_id agrupan los objetivos del mismo rol y actor", () => {
  const record = gameRecord({
    scriptId: "trouble-brewing",
    players: [],
    phaseLog: [{ night: true, n: 1, at: 100_000 }],
    startedAt: 100_000,
    endedAt: 200_000,
    night: 1,
    day: 0,
    result: { team: "bien", reason: "" },
  });
  record.nightActions = [
    { night: 1, step: "adivina", actor: 2, slot: "p1" },
    { night: 1, step: "adivina", actor: 2, slot: "p2" },
    { night: 1, step: "pukka", actor: 4, slot: "target" },
    { night: 1, step: "pukka", actor: 4, slot: "prev" },
  ];
  const csv = exportFiles([record]).find((file) => file.name === "fases.csv");
  const lines = csv.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const header = lines[0].split(";");
  assert.equal(lines[1].split(";")[header.indexOf("cantidad_acciones_nocturnas")], "3");
});

test("vivos al inicio se captura por fase e incluye al Zombuul con muerte aparente", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["zombuul", "po", "professor", "sailor"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[0].alive = false;
  state.players[0].fakeDead = true;
  state = reducer(state, { type: "START_DAY" });
  const dayStart = state.phaseLog.at(-1);
  assert.equal(dayStart.aliveAtStart, 4);
  assert.deepEqual(dayStart.aliveAtStartIds, ["id0", "id1", "id2", "id3"]);
  state = reducer(state, { type: "KILL", id: "id2", cause: "manual" });
  const phases = gameRecord(state).phases;
  assert.equal(phases.find((phase) => phase.night && phase.n === 1).aliveAtStart, 4);
  assert.equal(phases.find((phase) => !phase.night && phase.n === 1).aliveAtStart, 4);
  assert.deepEqual(phases.find((phase) => !phase.night && phase.n === 1).aliveAtStartSeats, [1, 2, 3, 4]);
  assert.equal(phases.find((phase) => !phase.night && phase.n === 1).aliveAtEnd, 3);

  const csv = exportFiles([gameRecord(state)]).find((file) => file.name === "fases.csv");
  const lines = csv.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const header = lines[0].split(";");
  const day = lines.slice(1).map((line) => line.split(";")).find((row) => row[header.indexOf("fase")] === "D1");
  assert.ok(header.includes("jugadores_vivos_al_inicio_asientos"));
  assert.ok(header.includes("jugadores_muertos_asientos"));
  assert.ok(header.includes("jugadores_ejecutados_asientos"));
  assert.ok(!header.includes("jugadores_vivos_al_inicio"));
  assert.ok(!header.includes("jugadores_muertos"));
  assert.ok(!header.includes("jugadores_ejecutados"));
  assert.equal(day[header.indexOf("vivos_al_inicio")], "4");
  assert.equal(day[header.indexOf("jugadores_vivos_al_inicio_asientos")], "1|2|3|4");
  assert.equal(day[header.indexOf("vivos_al_final")], "3");
});

test("las ejecuciones y muertes conservan la alineación real del instante", () => {
  let state = initialState();
  state.players = ["chef", "diablillo", "monje", "santo"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state.players[0].alignment = "mal";
  state = reducer(state, { type: "EXECUTE", id: "id0" });
  state.players[0].alignment = "bien";
  const record = gameRecord(state);
  assert.equal(record.deaths[0].good, false);
  assert.equal(record.executions[0].good, false);
  assert.equal(record.players[0].startGood, true);
});

test("el Borracho que cree ser Cazador no aparece como habilidad ni registra disparos", () => {
  let state = initialState();
  state.players = ["borracho", "diablillo", "chef", "virgen"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`),
    role,
    ...(role === "borracho" ? { drunkAs: "cazador" } : {}),
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "SLAYER", slayerId: "id0", targetId: "id1" });
  assert.equal(state.slayerUsed, false);
  assert.equal(state.dayActionLog.length, 0);
  assert.equal(state.players[1].alive, true);

  state = initialState();
  state.players = ["cazador", "diablillo", "chef", "virgen"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "SLAYER", slayerId: "id0", targetId: "id2" });
  assert.equal(state.dayActionLog.length, 1);
  assert.equal(state.dayActionLog[0].step, "cazador");
});

test("la sobriedad nocturna se captura antes del efecto de la propia elección", () => {
  let state = initialState();
  state.players = ["envenenador", "diablillo", "chef", "monje"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "envenenador", actorId: "id0" });
  state = reducer(state, { type: "POISON", targetId: "id0" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "envenenador", patch: { target: "id0" } });
  const action = gameRecord(state).nightActions.find((a) => a.step === "envenenador");
  assert.equal(state.players[0].poisoned, true);
  assert.deepEqual(action.status, { poisoned: false, drunk: false, roleDrunk: false, sober: true });
  assert.equal(action.result, "envenenado");

  state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["sailor", "goon", "po", "professor"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "sailor", actorId: "id0" });
  state = reducer(state, { type: "GOON_CHOSEN", stepId: "sailor", goonId: "id1", chooserIds: ["id0"] });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "id1", sober: false } });
  const sailor = gameRecord(state).nightActions.find((a) => a.step === "sailor");
  assert.equal(sailor.status.sober, true);
  assert.equal(sailor.status.drunk, false);
  assert.equal(actorStatus(state.players[0], state).drunk, true);
});

test("la elección provisional del Envenenador solo registra el último objetivo al avanzar", () => {
  let state = initialState();
  state.players = ["envenenador", "diablillo", "chef", "monje"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_GOTO", step: 0, stepId: "envenenador" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "envenenador", actorId: "id0", targetId: "id1", slot: "target" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "envenenador", patch: { target: "id1" } });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "envenenador", actorId: "id0", targetId: "id2", slot: "target" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "envenenador", patch: { target: "id2" } });

  assert.equal(state.players[1].poisoned, false);
  assert.equal(state.players[2].poisoned, false);
  assert.equal(state.statusEvents.length, 0);

  state = reducer(state, { type: "NIGHT_GOTO", step: 1, stepId: "diablillo" });
  assert.equal(state.players[1].poisoned, false);
  assert.equal(state.players[2].poisoned, true);
  assert.equal(state.statusEvents.length, 1);
  assert.equal(state.statusEvents[0].playerId, "id2");
  assert.equal(state.statusEvents[0].event, "comienzo");
  assert.equal(state.statusEvents[0].cause, "elección del Envenenador");
});

test("accion_id se comparte entre objetivos, persiste al corregir y distingue acciones", () => {
  let state = initialState();
  state.players = ["adivina", "cazador", "diablillo", "chef", "recluso"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_GOTO", step: 0, stepId: "adivina" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "adivina", patch: { p1: "id2", p2: "id3" } });
  const firstId = state.nights[1].actionIds.adivina.id0;
  state = reducer(structuredClone(state), { type: "NIGHT_DATA", stepId: "adivina", patch: { p2: "id4" } });
  assert.equal(state.nights[1].actionIds.adivina.id0, firstId);
  state = reducer(state, { type: "NIGHT_INFO_CHOICE", stepId: "adivina", actorId: "id0", value: "SÍ" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "SLAYER", slayerId: "id1", targetId: "id2" });
  const record = gameRecord(state);
  const night = record.nightActions.filter((a) => a.step === "adivina");
  assert.equal(night.length, 2);
  assert.ok(firstId);
  assert.deepEqual(night.map((a) => a.actionId), [firstId, firstId]);
  assert.notEqual(record.dayActions[0].actionId, firstId);
  assert.match(record.dayActions[0].actionId, /^A\d{4,}$/);
  for (const file of exportFiles([record]).filter((f) => /^acciones_.*\.csv$/.test(f.name))) {
    assert.match(file.data, /partida_id;accion_id;/);
  }
});

test("deshacer un ataque elimina su ID y el siguiente recibe uno nuevo", () => {
  let state = initialState();
  state.players = ["diablillo", "chef", "monje", "santo"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "diablillo", patch: { target: "id1", resolved: true } });
  const first = state.nights[2].actionIds.diablillo.id0;
  state = reducer(state, { type: "UNDO_DEMON_ATTACK" });
  assert.equal(state.nights[2].actionIds.diablillo, undefined);
  assert.equal(gameRecord(state).nightActions.filter((a) => a.step === "diablillo").length, 0);
  state = reducer(state, { type: "NIGHT_DATA", stepId: "diablillo", patch: { target: "id2" } });
  assert.notEqual(state.nights[2].actionIds.diablillo.id0, first);
});

test("las decisiones BMR confirmadas directamente también reciben accion_id", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["po", "courtier", "professor", "sailor", "lunatic"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "PO_ACT", mode: "none" });
  state = reducer(state, { type: "LUNATIC_PO_PASS" });
  state = reducer(state, { type: "COURTIER_USE", courtierId: "id1", roleId: "sailor" });
  state.players[3].alive = false;
  state = reducer(state, { type: "PROFESSOR_USE", professorId: "id2", targetId: "id3" });
  const ids = state.nights[1].actionIds;
  assert.equal(new Set([ids.po.id0, ids._lunatic_po.id4, ids.courtier.id1, ids.professor.id2]).size, 4);
  const rows = gameRecord(state).nightActions.filter((a) => ["po", "lunatic", "courtier", "professor"].includes(a.step));
  assert.ok(rows.length >= 4);
  assert.ok(rows.every((a) => a.actionId));
});

test("el Cortesano conserva el estado del titular al confirmar aunque cambie después", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["courtier", "sailor", "professor", "po"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[1].alignment = "mal";
  state = reducer(state, { type: "COURTIER_USE", courtierId: "id0", roleId: "sailor" });
  state.players[1].role = "gossip";
  state.players[1].alignment = "bien";
  state.players[1].alive = false;
  state.players[2].role = "sailor";
  const action = gameRecord(state).nightActions.find((a) => a.step === "courtier");
  assert.equal(action.target, 2);
  assert.equal(action.targetRole, "sailor");
  assert.equal(action.targetAlignment, "mal");
  assert.equal(action.targetAlive, true);
  assert.equal(action.result, "el jugador señalado queda borracho");
});

test("el Cortesano no adquiere un titular posterior para un rol ausente", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["courtier", "sailor", "professor", "po"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "COURTIER_USE", courtierId: "id0", roleId: "gossip" });
  state.players[1].role = "gossip";
  const action = gameRecord(state).nightActions.find((a) => a.step === "courtier");
  assert.equal(action.target, null);
  assert.equal(action.targetRole, "gossip");
  assert.equal(action.targetAlignment, null);
  assert.equal(action.targetAlive, null);
  assert.equal(action.result, "no está en juego");
});

test("el Cortesano captura la sobriedad antes de su propio efecto", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["courtier", "sailor", "professor", "po"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "COURTIER_USE", courtierId: "id0", roleId: "courtier" });
  assert.ok(state.players[0].drunk.some((effect) => effect.source === "courtier"));
  const action = gameRecord(state).nightActions.find((a) => a.step === "courtier");
  assert.equal(action.status.sober, true);
  assert.equal(action.sober, true);
});

test("Pukka separa la elección y la resolución con el estado de cada noche", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["pukka", "sailor", "professor", "po", "zombuul"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "pukka", actorId: "id0", targetId: "id1", slot: "target" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "id1" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id1", sober: true } });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  state.players[0].alignment = "bien";
  state.players[1].alignment = "mal";
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "pukka", actorId: "id0", targetId: "id2", slot: "target" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "id2" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id2", sober: true } });
  state.players[0].alignment = "mal";
  state = reducer(state, { type: "RESOLVE_DEATH", id: "id1", cause: "demonio", effect: "kill", stepId: "pukka", key: "prev", after: { unpoison: "id1" } });
  state.players[0].alignment = "bien";
  state.players[1].role = "gossip";
  state.players[1].alignment = "bien";
  const rows = gameRecord(state).nightActions.filter((a) => a.step === "pukka");
  const first = rows.find((a) => a.night === 1 && a.slot === "target");
  const second = rows.find((a) => a.night === 2 && a.slot === "target");
  const resolution = rows.find((a) => a.night === 2 && a.slot === "prev");
  assert.equal(first.targetAlignment, "bien");
  assert.equal(second.actorAlignment, "bien");
  assert.equal(resolution.actorAlignment, "mal");
  assert.equal(resolution.targetAlignment, "mal");
  assert.equal(resolution.targetRole, "sailor");
  assert.equal(resolution.targetAlive, true);
  assert.equal(resolution.result, "muere");
  assert.notEqual(second.actionId, resolution.actionId);
  state = reducer(state, { type: "UNDO_DEATH", id: "id1", effect: "kill", stepId: "pukka", key: "prev" });
  assert.equal(gameRecord(state).nightActions.filter((a) => a.step === "pukka" && a.slot === "prev").length, 0);
});

test("objetivo_vivo usa la vida real del Zombuul en acciones nocturnas y diurnas", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["pukka", "zombuul", "cazador", "po"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[1].alive = false;
  state.players[1].fakeDead = true;
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "pukka", actorId: "id0", targetId: "id1", slot: "target" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "id1" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id1", sober: true } });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "SLAYER", slayerId: "id2", targetId: "id1" });
  const record = gameRecord(state);
  assert.equal(record.nightActions.find((a) => a.step === "pukka").targetAlive, true);
  assert.equal(record.dayActions.find((a) => a.step === "cazador").targetAlive, true);
  state.players[1].fakeDead = false;
  state = reducer(state, { type: "SLAYER", slayerId: "id2", targetId: "id1" });
  assert.equal(gameRecord(state).dayActions.at(-1).targetAlive, false);
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "pukka", actorId: "id0", targetId: "id1", slot: "target" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id1", sober: true } });
  const last = gameRecord(state).nightActions.filter((a) => a.step === "pukka" && a.slot === "target").at(-1);
  assert.equal(last.targetAlive, false);
});

test("el Pukka afectado registra por separado la resolución bloqueada", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["pukka", "sailor", "professor", "po"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role,
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "id1" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id1", sober: true } });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  state.players[0].poisoned = true;
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "id2", sober: false } });
  state = reducer(state, { type: "NIGHT_GOTO", step: 0, stepId: "pukka" });
  state = reducer(state, { type: "NIGHT_GOTO", step: 1, stepId: "_dawn" });
  const row = gameRecord(state).nightActions.find((a) => a.step === "pukka" && a.night === 2 && a.slot === "prev");
  assert.equal(row.result, "no muere");
  assert.equal(row.status.poisoned, true);
  assert.equal(row.targetRole, "sailor");
});

test("los CSV guardan los estados del actor al actuar y en el orden solicitado", () => {
  let state = initialState();
  state.players = ["borracho", "adivina", "cazador", "diablillo", "chef"].map((role, i) => ({
    ...newPlayer(`P${i}`, `id${i}`), role, ...(role === "borracho" ? { drunkAs: "adivina" } : {}),
  }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[0].poisoned = true;
  state.players[0].drunk = [{ source: "manual" }];
  assert.deepEqual(actorStatus(state.players[0], state), { poisoned: true, drunk: true, roleDrunk: true, sober: false });
  state = reducer(state, { type: "NIGHT_GOTO", step: 0, stepId: "adivina" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "adivina", patch: { p1: "id3", p2: "id4" } });
  state = reducer(state, { type: "NIGHT_INFO_CHOICE", stepId: "adivina", actorId: "id0", value: "NO" });
  state.players[0].poisoned = false;
  state.players[0].drunk = [];
  state = reducer(state, { type: "START_DAY" });
  state.players[2].poisoned = true;
  state.players[2].drunk = [{ source: "manual" }];
  state = reducer(state, { type: "SLAYER", slayerId: "id2", targetId: "id3" });
  state.players[2].poisoned = false;
  state.players[2].drunk = [];
  const files = exportFiles([gameRecord(state)]);
  for (const name of ["acciones_diurnas.csv", "acciones_nocturnas.csv"]) {
    const file = files.find((f) => f.name === name);
    const header = file.data.replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";");
    assert.ok(header.includes("partida_id"));
    assert.ok(header.includes("actor_asiento"));
    assert.ok(header.includes("objetivo_asiento"));
    assert.ok(!header.includes("actor_jugador"));
    assert.ok(!header.includes("objetivo_jugador"));
    const i = header.indexOf("actor_envenenado");
    assert.deepEqual(header.slice(i, i + 4), ["actor_envenenado", "actor_borracho", "actor_rol_borracho", "actor_sobrio"]);
    const row = file.data.split(/\r?\n/)[1].split(";");
    assert.deepEqual(row.slice(i, i + 4), name.includes("nocturnas") ? ["1", "1", "1", "0"] : ["1", "1", "0", "0"]);
  }
});

test("las habilidades diurnas se exportan y se eliminan al deshacerlas", () => {
  let state = initialState();
  state.players = ["virgen", "chef", "cazador", "diablillo", "recluso", "espia"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "VIRGIN_NOMINATED", nominator: "id1" });
  assert.equal(state.dayActionLog[0].result, "ejecutado");
  state = reducer(state, { type: "UNDO_EXECUTION" });
  assert.equal(state.dayActionLog.length, 0);
  state = reducer(state, { type: "SLAYER", slayerId: "id2", targetId: "id4" });
  const cancel = state.alerts.at(-1).cancelAction;
  assert.equal(state.dayActionLog[0].possible, "muere|no muere");
  const confirm = state.alerts.at(-1).actions[0].action;
  const confirmed = reducer(state, confirm);
  assert.equal(confirmed.dayActionLog[0].result, "muere");
  state = reducer(state, cancel);
  assert.equal(state.dayActionLog.length, 0);
  state.players[2].poisoned = true;
  state = reducer(state, { type: "SLAYER", slayerId: "id2", targetId: "id3" });
  const record = gameRecord(state);
  assert.equal(record.dayActions[0].sober, false);
  assert.equal(record.dayActions[0].result, "no muere");
  const csv = exportFiles([record]).find((file) => file.name === "acciones_diurnas.csv");
  assert.match(csv.data, /orden_accion_diurna/);
  assert.match(csv.data, /D1/);
  assert.match(csv.data, /no muere/);
});

test("las decisiones diurnas corregidas no se duplican", () => {
  let state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["moonchild", "gossip", "tinker", "po"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state.moonchild = { id: "id0", target: null };
  state = reducer(state, { type: "MOONCHILD_CHOOSE", targetId: "id1" });
  state = reducer(state, { type: "SET", key: "moonchild", value: { ...state.moonchild, target: null } });
  assert.equal(state.dayActionLog.length, 0);
  state = reducer(state, { type: "MOONCHILD_CHOOSE", targetId: "id2" });
  state = reducer(state, { type: "GOSSIP_TRUE", value: true });
  state = reducer(state, { type: "GOSSIP_TRUE", value: false });
  state = reducer(state, { type: "RESOLVE_DEATH", id: "id2", cause: "hojalatero", effect: "kill" });
  assert.deepEqual(state.dayActionLog.map((a) => a.step), ["moonchild", "tinker"]);
  state = reducer(state, { type: "UNDO_DEATH", id: "id2", effect: "kill" });
  assert.deepEqual(state.dayActionLog.map((a) => a.step), ["moonchild"]);
});

test("la Virgen envenenada registra que no ocurre nada", () => {
  let state = initialState();
  state.players = ["virgen", "chef", "diablillo"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state.players[0].poisoned = true;
  state = reducer(state, { type: "VIRGIN_NOMINATED", nominator: "id1" });
  assert.equal(state.dayActionLog[0].sober, false);
  assert.equal(state.dayActionLog[0].result, "no ocurre nada");
  assert.equal(state.players[1].alive, true);
  assert.match(exportFiles([gameRecord(state)]).find((f) => f.name === "acciones_diurnas.csv").data, /no ocurre nada/);
});

test("las opciones de información afectada se separan del cálculo", () => {
  const players = ["diablillo", "envenenador", "chef", "empatica", "recluso", "santo"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  const state = { ...initialState(), players, isNight: true, night: 1, nights: { 1: { data: { adivina: { p1: "id0", p2: "id5" }, chambermaid: { p1: "id0", p2: "id1" } }, woke: { chef: ["id0"] } } } };
  players[2].poisoned = true;
  players[3].poisoned = true;
  assert.deepEqual(calculatedNightOptions(state, "chef", "id2"), ["0", "1", "2"]);
  assert.deepEqual(calculatedNightOptions(state, "empatica", "id3"), ["0", "1", "2"]);
  assert.deepEqual(calculatedNightValues(state, "chambermaid", "id5"), ["1"]);
  assert.equal(revealRoleOptions(state, players[5], players[4]).includes("diablillo"), true);
  assert.equal(revealRoleOptions(state, players[5], players[0]), null);
});

test("valores_posibles repite el único cálculo si el actor estaba sobrio", () => {
  const record = gameRecord({
    scriptId: "trouble-brewing", players: [], phaseLog: [],
    startedAt: 100_000, endedAt: 200_000, night: 1, day: 0,
    result: { team: "bien", reason: "" },
  });
  record.nightActions = [
    { night: 1, step: "chef", actorRole: "chef", slot: "información", calculatedValues: ["2"], possibleValues: [], sober: true },
    { night: 1, step: "empatica", actorRole: "empatica", slot: "información", calculatedValues: ["1"], possibleValues: [], sober: false },
    { night: 1, step: "adivina", actorRole: "borracho", slot: "p1", calculatedValues: ["NO"], possibleValues: [], sober: false },
  ];
  const csv = exportFiles([record]).find((file) => file.name === "acciones_nocturnas.csv");
  const lines = csv.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const header = lines[0].split(";");
  const values = lines.slice(1).map((line) => line.split(";")[header.indexOf("valores_posibles")]);
  assert.deepEqual(values, ["2", "", ""]);
});

test("la información comunicada conserva cálculo y opciones al exportar", () => {
  let state = initialState();
  state.players = ["diablillo", "envenenador", "adivina", "chef", "monje", "santo", "virgen"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state.players[2].poisoned = true;
  state = reducer(state, { type: "NIGHT_GOTO", step: 0, stepId: "adivina" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "adivina", patch: { p1: "id0", p2: "id5" } });
  state = reducer(state, { type: "NIGHT_INFO_CHOICE", stepId: "adivina", actorId: "id2", value: "NO" });
  const record = gameRecord({ ...state, result: { team: "bien" }, endedAt: Date.now() });
  const rows = record.nightActions.filter((a) => a.step === "adivina");
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.detail, "se le mostró: NO");
    assert.deepEqual(row.calculatedValues, ["SÍ"]);
    assert.deepEqual(row.possibleValues, ["SÍ", "NO"]);
  }
});

test("moderador y lugar se eligen de nuevo en cada partida", () => {
  let previous = {
    ...initialState(),
    players: [newPlayer("Lucía", "id1")],
    phase: "game",
  };
  previous = reducer(previous, { type: "SET_GAME_DETAIL", field: "moderator", option: "Matías Wi" });
  previous = reducer(previous, { type: "SET_GAME_DETAIL", field: "location", option: "Otro" });
  previous = reducer(previous, { type: "SET", key: "location", value: "Casa de Lucía" });
  assert.equal(previous.moderator, "Matías Wi");
  assert.equal(previous.location, "Casa de Lucía");
  for (const keepPlayers of [true, false]) {
    const next = reducer(previous, { type: "NEW_GAME", keepPlayers });
    assert.equal(next.moderator, "");
    assert.equal(next.location, "");
    assert.equal(next.moderatorOption, "");
    assert.equal(next.locationOption, "");
    assert.equal(next.phase, keepPlayers ? "roles" : "seats");
  }
});

test("los ataques del Demonio cuentan solo decisiones resueltas y distinguen las muertes", () => {
  const actions = [
    { step: "diablillo", slot: "target", result: "muere" },
    { step: "diablillo", slot: "target", result: "no muere" },
    { step: "diablillo", slot: "target", result: "redirigido" },
    { step: "diablillo", slot: "target", result: "pase del Demonio" },
    { step: "diablillo", slot: "target", result: "" },
    { step: "envenenador", slot: "target", result: "envenenado" },
  ];
  assert.deepEqual(demonAttackCounts({ nightActions: actions }), { total: 4, withDeath: 3 });
});

test("apuestas usa orden global, conserva la fecha local y exporta el esquema acordado", () => {
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    const first = saveBet({ name: "Ana", text: "Gana el Bien", at: new Date(2027, 0, 2, 3, 4, 5).getTime() });
    const second = saveBet({ name: "Pato", text: "El Diablillo sobrevive", at: new Date(2027, 0, 2, 3, 5, 6).getTime() });
    assert.deepEqual([first.order, second.order], [1, 2]);
    assert.equal(first.dateTime, "2027-01-02 03:04:05");
    assert.equal(first.normalizedName, "");
    const file = exportFiles([], loadBets()).find((item) => item.name === "apuestas.csv");
    const rows = file.data.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    assert.equal(rows[0], "orden_apuesta;fecha_hora;nombre;nombre_normalizado;texto_de_la_apuesta");
    assert.match(rows[1], /^1;2027-01-02 03:04:05;Ana;;Gana el Bien$/);
    assert.match(rows[2], /^2;2027-01-02 03:05:06;Pato;;El Diablillo sobrevive$/);
    const guide = exportFiles([], loadBets()).find((item) => item.name === "LEEME.txt").data;
    assert.match(guide, /apuestas\.csv/);
    assert.equal(clearHistory(), 0);
    assert.equal(loadBets().length, 0, "Eliminar todo el historial también borra las apuestas");
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test("el detalle del ataque redirigido identifica a la víctima por su rol", () => {
  let state = initialState();
  state.players = ["diablillo", "alcalde", "cazador"].map((role, i) => ({
    ...newPlayer(["Julián", "Marcos", "Lucía"][i], `id${i}`), role,
  }));
  // El dato debe corresponder al rol al resolver el ataque, aunque luego cambie.
  state.players[2].role = "virgen";
  state.scriptId = "trouble-brewing";
  state.night = 1;
  state.nights = {
    1: {
      data: { diablillo: {
        target: "id1", redirect: "id2", resolved: true, redirected: true,
        victim: "id2", redirectVictimRoleAtResolution: "cazador",
        redirectTargetAliveAtResolution: true,
      } },
      meta: { diablillo: {
        by: [{ id: "id0", role: "diablillo" }],
        picks: { target: { id: "id1", role: "alcalde", alignment: "bien", alive: true, at: 1000 } },
      } },
      actionIds: { diablillo: { id0: "A0001" } },
    },
  };
  const record = gameRecord(state);
  const attack = record.nightActions.find((action) => action.step === "diablillo");
  assert.equal(attack.detail, "muere el Cazador");
  assert.equal(attack.target, 2, "el objetivo original sigue siendo el Alcalde");
  assert.equal(attack.redirectTarget, 3, "el asiento redirigido se conserva en el registro interno");
  const csv = exportFiles([record]).find((file) => file.name === "acciones_nocturnas.csv").data;
  assert.match(csv, /muere el Cazador/);
  assert.doesNotMatch(csv, /muere Lucía/);
});

test("los detalles de pase de Diablillo y borrachera del Posadero usan asientos", () => {
  const state = initialState();
  state.scriptId = "bad-moon-rising";
  state.players = ["diablillo", "innkeeper", "po", "santo", "virgen"].map((role, i) => ({
    ...newPlayer(["Julián", "Marcos", "Lucía", "Pato", "Ana"][i], `id${i}`), role,
  }));
  state.night = 1;
  state.nights = {
    1: {
      data: {
        diablillo: { target: "id0", resolved: true, victim: "id0", newDemon: "id2" },
        innkeeper: { target: "id3", p2: "id4", drunk: "id4", sober: true },
      },
      meta: {
        diablillo: {
          by: [{ id: "id0", role: "diablillo" }],
          picks: { target: { id: "id0", role: "diablillo", alignment: "mal", alive: true, at: 1000 } },
        },
        innkeeper: {
          by: [{ id: "id1", role: "innkeeper" }],
          picks: {
            target: { id: "id3", role: "santo", alignment: "bien", alive: true, at: 1001 },
            p2: { id: "id4", role: "virgen", alignment: "bien", alive: true, at: 1002 },
          },
        },
      },
    },
  };
  const actions = gameRecord(state).nightActions;
  assert.equal(actions.find((action) => action.step === "diablillo").detail, "nuevo Diablillo: asiento 3");
  assert.equal(actions.find((action) => action.step === "innkeeper" && action.slot === "p2").detail, "borracho: asiento 5");
});

test("la duración termina al aparecer la victoria y se renueva si se deshace", () => {
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    let state = initialState();
    state.players = ["diablillo", "chef", "monje", "santo", "virgen"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
    state.phase = "roles";
    state = reducer(state, { type: "START_GAME" });
    const startedAt = state.startedAt;
    state = reducer(state, { type: "START_DAY" });
    now += 60_000;
    state = reducer(state, { type: "EXECUTE", id: "id0" });
    assert.equal(state.endedAt, now);
    now += 30_000;
    state = reducer(state, { type: "UNDO_EXECUTION" });
    assert.equal(state.startedAt, startedAt);
    assert.equal(state.endedAt, null);
    now += 30_000;
    state = reducer(state, { type: "EXECUTE", id: "id0" });
    assert.equal(state.endedAt, now);
    now += 30_000;
    state = reducer(state, { type: "FINISH_GAME" });
    assert.equal(state.endedAt, startedAt + 120_000);
    assert.equal(state.startedAt, startedAt);
  } finally {
    Date.now = realNow;
  }
});

test("la victoria entra al historial al aparecer y se quita al deshacerla", () => {
  const saved = new Map();
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
  try {
    let state = initialState();
    state.players = ["diablillo", "chef", "monje", "santo", "virgen"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
    state.phase = "roles";
    state = reducer(state, { type: "START_GAME" });
    let previous = syncVictoryHistory(state);
    assert.equal(loadHistory().length, 0);
    state = reducer(state, { type: "START_DAY" });
    previous = syncVictoryHistory(state, previous);
    state = reducer(state, { type: "EXECUTE", id: "id0" });
    previous = syncVictoryHistory(state, previous);
    assert.equal(loadHistory().length, 1);
    assert.equal(loadHistory()[0].winner, "bien");
    assert.equal(loadHistory()[0].endedAt, state.endedAt);
    state = reducer(state, { type: "UNDO_EXECUTION" });
    previous = syncVictoryHistory(state, previous);
    assert.equal(loadHistory().length, 0);
    state = reducer(state, { type: "EXECUTE", id: "id0" });
    previous = syncVictoryHistory(state, previous);
    assert.equal(loadHistory().length, 1);
    state = reducer(state, { type: "FINISH_GAME" });
    previous = syncVictoryHistory(state, previous);
    saveGame(gameRecord(state));
    assert.equal(loadHistory().length, 1);
    assert.equal(state.log.filter((entry) => entry.at === "Fin").length, 1);
    state = reducer(state, { type: "NEW_GAME", keepPlayers: true });
    syncVictoryHistory(state, previous);
    assert.equal(loadHistory().length, 1);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("un fallo del almacenamiento se informa al registrar la victoria", () => {
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => { throw new Error("Sin espacio"); },
  };
  const originalError = console.error;
  console.error = () => {};
  try {
    const state = { ...initialState(), phase: "game", gameId: "partida-1", winner: { team: "bien", reason: "Prueba" } };
    assert.equal(syncVictoryHistory(state).saveFailed, true);
  } finally {
    console.error = originalError;
    globalThis.localStorage = originalStorage;
  }
});

test("una partida registra elecciones, ejecuciones, victoria y los CSV con guía", () => {
  let state = initialState();
  const roles = ["diablillo", "envenenador", "monje", "adivina", "chef", "santo", "virgen"];
  state.players = roles.map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.bag = roles;
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "envenenador", patch: { target: "id4" } });
  state = reducer(state, { type: "POISON", targetId: "id4" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "id0" });
  state = reducer(state, { type: "FINISH_GAME" });
  assert.equal(state.phase, "end");
  const record = gameRecord(state);
  assert.equal(record.winner, "bien");
  const exportAt = new Date(2026, 11, 27, 21, 11, 15).getTime();
  assert.equal(exportFileName("partida-única", exportAt), "botc-partida-única-2026-12-27--21_11_15.zip");
  assert.equal(exportFileName("historial", exportAt), "botc-historial-2026-12-27--21_11_15.zip");
  assert.equal(record.events.filter((event) => event.text.includes("🔵 ¡Ganó")).length, 1);
  assert.equal(record.executions.length, 1);
  assert.equal(record.deaths[0].seat, 1);
  assert.equal(record.nightActions.find((a) => a.step === "envenenador").target, 5);
  const files = exportFiles([record]);
  assert.deepEqual(files.map((f) => f.name), ["partidas.csv", "jugadores.csv", "fases.csv", "muertes.csv", "resurrecciones.csv", "ejecuciones.csv", "acciones_nocturnas.csv", "acciones_diurnas.csv", "eventos.csv", "cambios_de_estado.csv", "estados_por_fase.csv", "cambios_de_roles_y_alineacion.csv", "LEEME.txt"]);
  assert.match(files.find((f) => f.name === "muertes.csv").data, /ejecutado/);
  const executionsHeader = files.find((f) => f.name === "ejecuciones.csv").data
    .replace(/^\uFEFF/, "").split(/\r?\n/)[0];
  assert.match(executionsHeader, /causa_de_la_no_muerte/);
  assert.doesNotMatch(executionsHeader, /causa_sin_muerte/);
  for (const fileName of ["muertes.csv", "resurrecciones.csv", "ejecuciones.csv"]) {
    const header = files.find((file) => file.name === fileName).data.replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";");
    assert.ok(header.includes("partida_id"), `${fileName} debe conservar partida_id`);
    assert.ok(header.includes("asiento"), `${fileName} debe conservar asiento`);
    assert.ok(!header.includes("jugador"), `${fileName} ya no debe exportar jugador`);
  }
  const guide = files.find((f) => f.name === "LEEME.txt").data;
  assert.match(guide, /\r\n\r\n\r\nCÓMO RELACIONAR LOS ARCHIVOS/);
  assert.match(guide, /\r\n\r\n\r\nCONTENIDO DE CADA CSV/);
  assert.match(guide, /Partidas incluidas: 1/);
  assert.match(guide, /separados por punto y coma/);
  assert.match(guide, /jugadores\.csv — 7 filas de datos/);
  assert.match(guide, /partida_id \+ asiento\./);
  assert.match(guide, /CÓMO RELACIONAR LOS ARCHIVOS\r\n\r\npartida_id/);
  const relationSection = guide.split("CÓMO RELACIONAR LOS ARCHIVOS")[1].split("CONTENIDO DE CADA CSV")[0].trim();
  assert.deepEqual(relationSection.split("\r\n"), [
    "partida_id identifica una partida y permite cruzar las 12 tablas.",
    "Para cruzar jugadores, usá partida_id + asiento.",
    "Para relacionar muertes con fases, usá partida_id + fase.",
    "Los indicadores booleanos usan 1 = sí y 0 = no.",
  ]);
  const statusEvents = files.find((f) => f.name === "cambios_de_estado.csv").data.replace(/^\uFEFF/, "");
  assert.match(statusEvents, /envenenado;comienzo/);
  assert.doesNotMatch(statusEvents, /envenenado;fin/);
  const statusEventHeader = statusEvents.split(/\r?\n/)[0].split(";");
  assert.ok(statusEventHeader.includes("partida_id"));
  assert.ok(statusEventHeader.includes("asiento"));
  assert.ok(statusEventHeader.includes("fuente_asiento"));
  assert.ok(!statusEventHeader.includes("jugador"));
  assert.ok(!statusEventHeader.includes("fuente_jugador"));
  const statusPhases = files.find((f) => f.name === "estados_por_fase.csv").data.replace(/^\uFEFF/, "");
  assert.ok(!statusPhases.split(/\r?\n/)[0].split(";").includes("jugador"));
  assert.match(statusPhases, /;N1;5;Chef;Bien;Chef;Bien;0;1;;1;0;0;;0/);
  assert.match(statusPhases, /;D1;5;Chef;Bien;Chef;Bien;1;1;;1;0;0;;0/);
  assert.match(guide, /estado_id/);
  const roleChangesHeader = files.find((f) => f.name === "cambios_de_roles_y_alineacion.csv").data
    .replace(/^\uFEFF/, "").split(/\r?\n/)[0].split(";");
  assert.ok(roleChangesHeader.includes("asiento"));
  assert.ok(!roleChangesHeader.includes("jugador"));
  assert.equal(state.log.filter((entry) => entry.at === "Fin").length, 1);
});

test("los CSV de estados enlazan aplicaciones, finalizaciones y evaluación en el paso nocturno", () => {
  let state = initialState();
  const roles = ["diablillo", "envenenador", "sepulturero", "cazador", "chef", "virgen", "santo", "recluso"];
  state.players = roles.map((role, i) => ({ ...newPlayer(`J${i}`, `id${i}`), role }));
  state.bag = roles;
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "POISON", targetId: "id7" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "TOGGLE_POISON", id: "id3" });
  state = reducer(state, { type: "TOGGLE_POISON", id: "id3" });
  state = reducer(state, { type: "EXECUTE", id: "id4" });
  state = reducer(state, { type: "START_NIGHT" });

  const sepulturerStep = nightSteps(state, 2).findIndex((step) => step.id === "sepulturero");
  assert.ok(sepulturerStep >= 0);
  state = reducer(state, { type: "TOGGLE_POISON", id: "id2" });
  state.nights[2].step = sepulturerStep;
  state.nights[2].stepId = "sepulturero";
  state = reducer(state, { type: "NIGHT_GOTO", step: sepulturerStep, stepId: "sepulturero" });
  assert.equal(state.nights[2].statusChecks.sepulturero.id2.poisoned, true);
  state = reducer(state, { type: "TOGGLE_POISON", id: "id2" });

  const files = exportFiles([gameRecord(state)]);
  const eventRows = files.find((file) => file.name === "cambios_de_estado.csv").data.replace(/^\uFEFF/, "").split(/\r?\n/);
  assert.ok(eventRows.some((row) => row.includes(";N1;8;Recluso;Bien;envenenado;comienzo;2;Envenenador;Mal;")));
  const poisonEnd = eventRows.find((row) => row.includes(";N2;8;Recluso;Bien;envenenado;fin;2;Envenenador;Mal;"));
  assert.ok(poisonEnd);
  assert.ok(poisonEnd.endsWith(";terminó la duración del efecto"));
  const phaseRows = files.find((file) => file.name === "estados_por_fase.csv").data.replace(/^\uFEFF/, "").split(/\r?\n/);
  assert.match(phaseRows[0], /envenenado_en_despertar_nocturno/);
  assert.match(phaseRows[0], /borracho_en_despertar_nocturno/);
  assert.doesNotMatch(phaseRows[0], /envenenado_en_paso_nocturno|borracho_en_paso_nocturno/);
  assert.ok(!phaseRows[0].split(";").includes("jugador"));
  assert.ok(phaseRows.some((row) => row.includes(";D1;8;Recluso;Bien;Recluso;Bien;1;1;;1;0;0;;0")));
  assert.ok(phaseRows.some((row) => row.includes(";D1;4;Cazador;Bien;Cazador;Bien;0;1;;0;0;0;;0")));
  assert.ok(phaseRows.some((row) => row.includes(";N2;3;Sepulturero;Bien;Sepulturero;Bien;0;1;1;0;0;0;0;0")));
});

test("deshacer la ejecución elimina la muerte y la ejecución del registro", () => {
  let state = initialState();
  state.players = ["diablillo", "chef", "monje", "santo", "virgen"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "id1" });
  state = reducer(state, { type: "UNDO_EXECUTION" });
  assert.equal(state.deathEvents.length, 0);
  assert.equal(state.executions.length, 0);
  assert.equal(state.players[1].alive, true);
});

test("el registro conserva el rol de la Mujer Escarlata antes de convertirse", () => {
  let state = initialState();
  state.players = ["diablillo", "mujer", "chef", "monje", "santo", "virgen", "adivina"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "id0" });
  assert.equal(state.players[1].role, "diablillo");
  assert.equal(state.players[1].startRole, "mujer");
  const record = gameRecord({ ...state, result: { team: "bien", reason: "" }, endedAt: Date.now() });
  assert.equal(record.players[1].startRole, "mujer");
  assert.equal(record.players[1].finalRole, "diablillo");
  assert.equal(record.roleChanges[0].cause, "mujer");
});

test("se guarda la carta mostrada por el Sepulturero ante el ejecutado", () => {
  let state = initialState();
  state.players = ["diablillo", "envenenador", "sepulturero", "chef", "santo", "virgen", "monje"].map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "id3" });
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "NIGHT_GOTO", step: 1, stepId: "sepulturero" });
  const record = gameRecord({ ...state, result: { team: "bien", reason: "" }, endedAt: Date.now() });
  const action = record.nightActions.find((a) => a.step === "sepulturero");
  assert.equal(action.target, 4);
  assert.equal(action.detail, "se le mostró el rol: Chef");
});

test("el ZIP incluye los seis CSV y la guía de texto UTF-8", async () => {
  const files = exportFiles([]);
  const bytes = new Uint8Array(await makeZip(files, new Date(2026, 0, 1)).arrayBuffer());
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const names = [];
  const contents = new Map();
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameSize = view.getUint16(offset + 26, true);
    const extraSize = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameSize));
    names.push(name);
    contents.set(name, new TextDecoder().decode(bytes.slice(offset + 30 + nameSize + extraSize, offset + 30 + nameSize + extraSize + size)));
    offset += 30 + nameSize + extraSize + size;
  }
  assert.deepEqual(names, files.map((file) => file.name));
  assert.match(contents.get("LEEME.txt"), /GUÍA DE LOS DATOS EXPORTADOS/);
  assert.match(contents.get("LEEME.txt"), /acciones_nocturnas\.csv/);
});

test("el historial guarda y permite quitar una partida", () => {
  const saved = new Map();
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
  try {
    const record = { id: "partida-1", players: [{ name: "Camila" }] };
    assert.equal(saveGame(record), 0);
    assert.deepEqual(loadHistory(), [record]);
    removeGame(record.id);
    assert.deepEqual(loadHistory(), []);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("borrar solo la última partida conserva las anteriores y marca su exclusión", () => {
  const saved = new Map();
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  };
  try {
    saveGame({ id: "anterior", players: [{ name: "Ana" }] });
    let state = { ...initialState(), phase: "end", gameId: "actual", result: { team: "bien", reason: "" } };
    saveGame(gameRecord(state));
    assert.equal(loadHistory().length, 2);
    removeGame(state.gameId);
    state = reducer(state, { type: "EXCLUDE_FROM_HISTORY" });
    assert.deepEqual(loadHistory().map((game) => game.id), ["anterior"]);
    assert.equal(state.historyExcluded, true);
    assert.equal(reducer(state, { type: "NEW_GAME", keepPlayers: false }).historyExcluded, false);
  } finally {
    globalThis.localStorage = originalStorage;
  }
});

test("el CSV protege los nombres que Excel interpreta como fórmulas", () => {
  assert.equal(csvCell("=2+2"), "'=2+2");
  assert.equal(csvCell("Nicolás; hijo"), '"Nicolás; hijo"');
  assert.equal(csvCell("Nicolás, hijo"), "Nicolás, hijo");
  assert.equal(toCsv(["nombre", "nota"], [["Nicolás; hijo", "bien"]]), 'nombre;nota\r\n"Nicolás; hijo";bien\r\n');
});

test("el XLSM llena las hojas CSV, conserva la macro y elimina los datos de muestra", async () => {
  const source = await readFile(new URL("../public/Plantilla_Exportacion_CSVs.xlsm", import.meta.url));
  const templateEntries = readZipEntries(source);
  const csvNames = [
    "partidas", "jugadores", "fases", "muertes", "resurrecciones", "ejecuciones", "acciones_nocturnas",
    "acciones_diurnas", "eventos", "cambios_de_estado", "estados_por_fase", "cambios_de_roles_y_alineacion", "apuestas",
  ];
  const files = csvNames.map((name) => ({ name: `${name}.csv`, data: `campo;dato\r\n${name};valor\r\n` }));
  files[0].data = '\uFEFFpartida_id;moderador\r\nP1;"Ana; Mati"\r\n';
  files[12].data = "orden_apuesta;texto_de_la_apuesta\r\n1;Gana el Bien\r\n";
  files.push({ name: "LEEME.txt", data: "Guía de exportación\r\nCSV con punto y coma" });
  assert.deepEqual(parseCsvRows(files[0].data), [["partida_id", "moderador"], ["P1", "Ana; Mati"]]);

  const blob = await buildXlsmFromTemplate(source, files, Date.UTC(2027, 0, 1));
  assert.equal(blob.type, "application/vnd.ms-excel.sheet.macroenabled.12");
  const outputEntries = readZipEntries(await blob.arrayBuffer());
  const byName = new Map(outputEntries.map((entry) => [entry.name, entry]));
  assert.ok(byName.has("xl/vbaProject.bin"));
  assert.ok(Buffer.from(byName.get("xl/vbaProject.bin").compressedData).equals(Buffer.from(templateEntries.find((entry) => entry.name === "xl/vbaProject.bin").compressedData)));
  const sheet1 = new TextDecoder().decode(byName.get("xl/worksheets/sheet1.xml").compressedData);
  assert.match(sheet1, /Ana; Mati/);
  assert.match(sheet1, /Hoja1/);
  const strings = new TextDecoder().decode(byName.get("xl/sharedStrings.xml").compressedData);
  assert.match(strings, /uniqueCount="0"/);
  assert.doesNotMatch(strings, /Juanma|Matias|Nicolas/);
  assert.ok(outputEntries.length > 20);
});

test("el resumen PDF agrupa por nombre literal, cuenta roles iniciales y determina MVPs", () => {
  const games = [1, 2, 3, 4].map((n) => ({
    id: "g" + n,
    winner: n === 4 ? "mal" : "bien",
    players: [
      { seat: 1, name: "Ana", startRole: "chef", finalRole: "chef", finalGood: n !== 4, won: true, alive: true },
      { seat: 2, name: "Ana Wi", startRole: "soldado", finalRole: "soldado", finalGood: false, won: n === 4, alive: false },
    ],
    playerChanges: [],
    executions: [],
    deaths: [],
  }));
  const summary = aggregateHistory(games);
  assert.equal(summary.totalGames, 4);
  assert.equal(summary.goodWins, 3);
  assert.equal(summary.evilWins, 1);
  assert.deepEqual(summary.mvps, ["Ana"]);
  assert.equal(summary.players.length, 2);
  assert.equal(summary.players.find((player) => player.name === "Ana Wi").wins, 1);
  assert.equal(summary.players.find((player) => player.name === "Ana").colorTeam, "bien");
  assert.equal(summary.players.find((player) => player.name === "Ana Wi").colorTeam, "mal");
  assert.deepEqual(summary.rolePresence.map((item) => item.games), [4, 4]);
  const pdfSource = Buffer.from(createHistoryPdf(games)).toString("latin1");
  const pdfText = [...pdfSource.matchAll(/<([0-9A-F]+)> Tj/g)].map((match) => Buffer.from(match[1], "hex").toString("latin1")).join("\n");
  assert.match(pdfText, /Ana - jugó y ganó las 4 partidas\./);
  assert.equal((pdfSource.match(/0\.965 0\.765 0\.267 rg/g) ?? []).length, 1);
});

test("el color individual se decide por la alineación final mayoritaria y los empates son Bien", () => {
  const records = [true, false, true, false].map((finalGood, index) => ({
    players: [
      { seat: 1, name: "Ari", startRole: "chef", finalGood },
      { seat: 2, name: "Sol", startRole: "soldado", finalGood: index < 2 },
    ],
  }));
  const players = Object.fromEntries(aggregateHistory(records).players.map((player) => [player.name, player]));
  assert.equal(players.Ari.finalGoodGames, 2);
  assert.equal(players.Ari.finalEvilGames, 2);
  assert.equal(players.Ari.colorTeam, "bien");
  assert.equal(players.Sol.finalGoodGames, 2);
  assert.equal(players.Sol.finalEvilGames, 2);
  assert.equal(players.Sol.colorTeam, "bien");

  const evilMajority = aggregateHistory([
    { players: [{ seat: 1, name: "Ari", startRole: "chef", finalGood: false }] },
    { players: [{ seat: 1, name: "Ari", startRole: "chef", finalGood: false }] },
    { players: [{ seat: 1, name: "Ari", startRole: "chef", finalGood: true }] },
  ]).players[0];
  assert.equal(evilMajority.colorTeam, "mal");
});

test("el PDF calcula los Forasteros promedio por partida con la bolsa inicial", () => {
  const records = [
    { players: [{ seat: 1, name: "Ana", startRole: "santo" }] },
    { players: [
      { seat: 1, name: "Ana", startRole: "santo" },
      { seat: 2, name: "Nico", startRole: "borracho" },
      { seat: 3, name: "Paz", startRole: "recluso" },
    ] },
  ];
  assert.equal(aggregateHistory(records).averageForasterosPerGame, 2);
  const pdf = createHistoryPdf(records);
  const content = new TextDecoder().decode(pdf);
  assert.match(content, /466F7261737465726F732070726F6D6564696F20706F722070617274696461/);
});

test("roles ausentes considera los scripts jugados y roles asignados durante cambios", () => {
  const summary = aggregateHistory([
    {
      script: "trouble-brewing",
      players: [{ seat: 1, name: "Ana", startRole: "chef", finalRole: "investigador" }],
      playerChanges: [{ seat: 1, fromRole: "chef", toRole: "investigador" }],
    },
    { script: "bad-moon-rising", players: [{ seat: 1, name: "Nico", startRole: "po", finalRole: "po" }] },
  ]);
  assert.equal(summary.absentRoles.includes("chef"), false);
  assert.equal(summary.absentRoles.includes("investigador"), false);
  assert.equal(summary.absentRoles.includes("po"), false);
  assert.equal(summary.absentRoles.includes("zombuul"), true);
  assert.equal(summary.absentRoles.includes("mayordomo"), false);
});

test("el PDF de historial es válido y contiene el resumen y la sección de MVPs", () => {
  const record = {
    winner: "bien",
    players: [{ seat: 1, name: "Lucía", startRole: "chef", finalRole: "chef", finalGood: true, won: true, alive: true }],
    playerChanges: [],
    executions: [],
    deaths: [],
  };
  const pdf = createHistoryPdf([record], new Date(2026, 11, 27, 21, 11, 8).getTime());
  const source = new TextDecoder().decode(pdf);
  assert.equal(source.startsWith("%PDF-1.4"), true);
  assert.match(source, /\/Type \/Pages/);
  const xrefOffset = Number(source.match(/startxref\n(\d+)\n%%EOF$/)?.[1]);
  assert.equal(source.slice(xrefOffset, xrefOffset + 4), "xref");
  assert.match(source, /5041525449444153204A554741444153/i); // "PARTIDAS JUGADAS"
  assert.match(source, /4D565073206465206C61206A6F726E616461/i); // "MVPs de la jornada"
  const renderedText = [...source.matchAll(/<([0-9A-F]+)> Tj/g)].map((match) => Buffer.from(match[1], "hex").toString("latin1")).join("\n");
  assert.match(renderedText, /ESTADÍSTICAS/);
  assert.match(renderedText, /Roles m.s presentes/);
  assert.match(renderedText, /Eventos destacados/);
  assert.match(renderedText, /Generado: 27\/12\/2026, 21:11:08/);
  assert.match(renderedText, /No hay MVPs porque se jugaron menos de 4 partidas\./);
  assert.doesNotMatch(renderedText, /Partidas incluidas:/);
  assert.match(renderedText, /100%/);
  assert.doesNotMatch(renderedText, /Los porcentajes de victorias usan como denominador/);
  assert.doesNotMatch(renderedText, /Los jugadores se agrupan por el nombre escrito/);
});

test("eventos destacados cuenta las condiciones desde acciones, muertes y cambios guardados", () => {
  const summary = aggregateHistory([{
    players: [{ seat: 1, name: "Tomi", startRole: "borracho" }],
    dayActions: [
      { step: "virgen", result: "ejecutado", targetRole: "chef" },
      { step: "cazador", result: "muere", targetRole: "diablillo" },
    ],
    deaths: [
      { seat: 1, cause: "starpass", role: "diablillo", fake: false },
      { seat: 2, cause: "cazador", role: "diablillo", roleType: "demonio", fake: false },
      { seat: 3, cause: "demonio", role: "zombuul", fake: true },
    ],
    playerChanges: [{ fromRole: "mujer", toRole: "diablillo", cause: "mujer" }],
    executions: [{ seat: 4 }],
    resurrections: [],
  }, {
    players: [{ seat: 1, name: "Emilia", startRole: "mujer" }],
    dayActions: [],
    deaths: [{ seat: 2, cause: "ejecucion", role: "diablillo", roleType: "demonio", fake: false }],
    playerChanges: [{ seat: 1, fromRole: "mujer", toRole: "diablillo", cause: "mujer" }],
    executions: [],
    resurrections: [],
  }]);
  const counts = Object.fromEntries(summary.featuredEvents.map((event) => [event.label, event.count]));
  assert.equal(counts["Civil nominó a la Virgen y fue ejecutado"], 1);
  assert.equal(counts["Diablillo se suicidó"], 1);
  assert.equal(counts["Cazador mató al Demonio"], 1);
  assert.equal(counts["Presencia del Borracho en la partida"], 1);
  assert.equal(counts["Mujer Escarlata se convirtió en Demonio luego de que éste fue ejecutado"], 1);
  assert.equal(counts["Muertes aparentes del Zombuul"], 1);
  assert.equal(counts["Ejecuciones registradas"], 1);
  for (let i = 1; i < summary.featuredEvents.length; i++) {
    assert.ok(summary.featuredEvents[i - 1].count >= summary.featuredEvents[i].count);
  }
});

test("eventos destacados omite muertes aparentes del Zombuul y resurrecciones con conteo cero", () => {
  const summary = aggregateHistory([{
    players: [{ seat: 1, name: "Ana", startRole: "chef" }],
    dayActions: [], deaths: [], playerChanges: [], executions: [], resurrections: [],
  }]);
  const labels = summary.featuredEvents.map((event) => event.label);
  assert.equal(labels.includes("Muertes aparentes del Zombuul"), false);
  assert.equal(labels.includes("Resurrecciones"), false);
  assert.equal(labels.includes("Diablillo se suicidó"), true);
});

test("eventos destacados conserva con cero Santo, ataques sin muerte y victoria del Alcalde", () => {
  const summary = aggregateHistory([
    {
      winner: "mal",
      reason: "El Santo (Nico) fue ejecutado.",
      players: [], executions: [{ role: "santo", effect: "kill" }],
      nightActions: [
        { step: "diablillo", slot: "target", result: "no muere", targetAlive: true },
        { step: "diablillo", slot: "target", result: "no muere", targetAlive: false },
        { step: "diablillo", slot: "target", result: "redirigido", redirected: true, redirectTargetAlive: true },
        { step: "diablillo", slot: "target", result: "no muere", redirected: true, redirectTargetAlive: false },
        { step: "diablillo", slot: "target", result: "redirigido", detail: "muere Lucía" },
      ],
    },
    {
      winner: "bien",
      reason: "Quedaron 3 jugadores vivos al final del día sin ocurrir ninguna ejecución, siendo el Alcalde (Ana) uno de ellos.",
      players: [], executions: [], nightActions: [],
    },
    { winner: "bien", reason: "El Demonio está muerto.", players: [], executions: [], nightActions: [] },
  ]);
  const events = Object.fromEntries(summary.featuredEvents.map((event) => [event.label, event]));
  assert.equal(events["Ejecución del Santo y subsiguiente victoria del Mal"].count, 1);
  assert.equal(events["Ejecución del Santo y subsiguiente victoria del Mal"].gamesWithEvent, 1);
  assert.equal(events["Ataques del Demonio redirigidos por el Alcalde a otro jugador vivo"].count, 2);
  assert.equal(events["Ataques del Demonio que NO causaron muerte (por tener protección)"].count, 1);
  assert.equal(events["Ataques del Demonio que NO causaron muerte (por atacar a jugador muerto)"].count, 1);
  assert.equal(events["Victoria del Bien a través de la habilidad del Alcalde"].count, 1);
  assert.equal(events["Victoria del Bien a través de la habilidad del Alcalde"].gamesWithEvent, 1);

  const executionSummary = aggregateHistory([{
    winner: "bien",
    players: [],
    executions: [
      { role: "diablillo", roleType: "demonio", effect: "kill", good: false },
      { role: "envenenador", roleType: "minion", effect: "kill", good: false },
      { role: "chef", roleType: "civil", effect: "kill", good: true },
      { role: "soldado", roleType: "civil", effect: "none", good: true },
    ],
    nightActions: [],
  }]);
  const executionEvents = Object.fromEntries(executionSummary.featuredEvents.map((event) => [event.label, event.count]));
  assert.equal(executionEvents["Demonio ejecutado"], 1);
  assert.equal(executionEvents["Jugador ejecutado del equipo del Mal"], 2);
  assert.equal(executionEvents["Jugador ejecutado del equipo del Bien"], 1);

  const zeroSummary = aggregateHistory([{ winner: "mal", players: [], executions: [], nightActions: [] }]);
  const zeroEvents = Object.fromEntries(zeroSummary.featuredEvents.map((event) => [event.label, event.count]));
  assert.equal(zeroEvents["Ejecución del Santo y subsiguiente victoria del Mal"], 0);
  assert.equal(zeroEvents["Ataques del Demonio redirigidos por el Alcalde a otro jugador vivo"], 0);
  assert.equal(zeroEvents["Demonio ejecutado"], 0);
  assert.equal(zeroEvents["Jugador ejecutado del equipo del Mal"], 0);
  assert.equal(zeroEvents["Jugador ejecutado del equipo del Bien"], 0);
  assert.equal(zeroEvents["Ataques del Demonio que NO causaron muerte (por tener protección)"], 0);
  assert.equal(zeroEvents["Ataques del Demonio que NO causaron muerte (por atacar a jugador muerto)"], 0);
  assert.equal(zeroEvents["Victoria del Bien a través de la habilidad del Alcalde"], 0);
});

test("estadísticas por jugador cuentan noches jugadas, noches despertado y noches con veneno o borrachera", () => {
  const summary = aggregateHistory([{
    winner: "bien",
    players: [{ seat: 1, name: "Lucía", startRole: "chef", finalRole: "chef", finalGood: true, won: true, alive: true }],
    phases: [
      { night: true, n: 1, aliveAtStartSeats: [1], statusAtStart: [], statusAtEnd: [], statusChecks: [{ seat: 1 }] },
      { night: true, n: 2, aliveAtStartSeats: [1], statusAtStart: [{ seat: 1, drunk: true }], statusAtEnd: [{ seat: 1, drunk: false }], statusChecks: [] },
      { night: true, n: 3, aliveAtStartSeats: [1], statusAtStart: [], statusAtEnd: [], statusChecks: [] },
    ],
    nightActions: [
      { night: 2, actor: 1 },
      { night: 2, actor: 1 },
    ],
    nightWakes: [{ night: 3, step: "investigador", seat: 1 }],
    statusChanges: [{ seat: 1, phase: "N1", type: "borracho", event: "comienzo" }],
    deaths: [],
    executions: [],
    playerChanges: [],
  }]);
  const player = summary.players[0];
  assert.equal(player.nightsPlayed, 3);
  assert.equal(player.nightsAwakened, 3);
  assert.equal(player.nightsImpaired, 2);
});
