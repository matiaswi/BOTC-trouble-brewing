import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { demonAttackCounts, exportFileName, gameRecord, exportFiles } from "../src/state/metrics.js";
import { makeZip } from "../src/lib/zip.js";
import { csvCell } from "../src/lib/csv.js";
import { loadHistory, saveGame, removeGame, syncVictoryHistory } from "../src/state/history.js";
import { calculatedNightOptions, calculatedNightValues, revealRoleOptions } from "../src/state/logic.js";

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
const { initialState, newPlayer, reducer } = await server.ssrLoadModule("/src/state/store.jsx");
await server.close();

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
  assert.equal(record.dayActions[0].result, "sin efecto");
  const csv = exportFiles([record]).find((file) => file.name === "acciones_diurnas.csv");
  assert.match(csv.data, /orden_accion_diurna/);
  assert.match(csv.data, /D1/);
  assert.match(csv.data, /sin efecto/);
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

test("una partida registra elecciones, ejecuciones, victoria y seis CSV con guía", () => {
  let state = initialState();
  const roles = ["diablillo", "envenenador", "monje", "adivina", "chef", "santo", "virgen"];
  state.players = roles.map((role, i) => ({ ...newPlayer(`P${i}`, `id${i}`), role }));
  state.bag = roles;
  state.phase = "roles";
  state = reducer(state, { type: "START_GAME" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "envenenador", patch: { target: "id4" } });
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
  assert.deepEqual(files.map((f) => f.name), ["partidas.csv", "jugadores.csv", "fases.csv", "muertes.csv", "resurrecciones.csv", "ejecuciones.csv", "acciones_nocturnas.csv", "acciones_diurnas.csv", "eventos.csv", "cambios_roles_y_alineacion.csv", "LEEME.txt"]);
  assert.match(files.find((f) => f.name === "muertes.csv").data, /ejecutado/);
  const guide = files.find((f) => f.name === "LEEME.txt").data;
  assert.match(guide, /Partidas incluidas: 1/);
  assert.match(guide, /jugadores\.csv — 7 filas de datos/);
  assert.match(guide, /partida_id \+ asiento/);
  assert.equal(state.log.filter((entry) => entry.at === "Fin").length, 1);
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
  assert.equal(csvCell("Nicolás, hijo"), '"Nicolás, hijo"');
});
