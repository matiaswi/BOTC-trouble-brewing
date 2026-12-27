import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { demonAttackCounts, gameRecord, exportFiles } from "../src/state/metrics.js";
import { makeZip } from "../src/lib/zip.js";
import { csvCell } from "../src/lib/csv.js";
import { loadHistory, saveGame, removeGame } from "../src/state/history.js";

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
const { initialState, newPlayer, reducer } = await server.ssrLoadModule("/src/state/store.jsx");
await server.close();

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

test("la duración termina al aparecer la victoria y se renueva si se vuelve a jugar", () => {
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
    state = reducer(state, { type: "FINISH_GAME" });
    assert.equal(state.endedAt, startedAt + 60_000);
    now += 30_000;
    state = reducer(state, { type: "REOPEN_GAME" });
    assert.equal(state.startedAt, startedAt);
    assert.equal(state.endedAt, now);
    now += 30_000;
    state = reducer(state, { type: "FINISH_GAME" });
    assert.equal(state.endedAt, startedAt + 120_000);
    state = reducer(state, { type: "REOPEN_GAME" });
    state = reducer(state, { type: "UNDO_EXECUTION" });
    assert.equal(state.endedAt, null);
    now += 30_000;
    state = reducer(state, { type: "EXECUTE", id: "id0" });
    assert.equal(state.endedAt, now);
    assert.equal(state.startedAt, startedAt);
  } finally {
    Date.now = realNow;
  }
});

test("una partida registra elecciones, ejecuciones, victoria y seis CSV", () => {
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
  assert.equal(record.events.filter((event) => event.text.includes("🔵 ¡Ganó")).length, 1);
  assert.equal(record.executions.length, 1);
  assert.equal(record.deaths[0].seat, 1);
  assert.equal(record.nightActions.find((a) => a.step === "envenenador").target, 5);
  const files = exportFiles([record]);
  assert.deepEqual(files.map((f) => f.name), ["partidas.csv", "jugadores.csv", "fases.csv", "muertes.csv", "acciones_nocturnas.csv", "eventos.csv"]);
  assert.match(files.find((f) => f.name === "muertes.csv").data, /ejecutado/);
  const reopened = reducer(state, { type: "REOPEN_GAME" });
  assert.equal(reopened.log.filter((entry) => entry.text.includes("🔵 ¡Ganó")).length, 1);
  const finishedAgain = reducer(reopened, { type: "FINISH_GAME" });
  assert.equal(finishedAgain.gameId, state.gameId);
  assert.equal(finishedAgain.log.filter((entry) => entry.at === "Fin").length, 1);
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
  assert.equal(action.detail, "vio: Chef");
});

test("el ZIP incluye los seis CSV con texto UTF-8", async () => {
  const files = exportFiles([]);
  const bytes = new Uint8Array(await makeZip(files, new Date(2026, 0, 1)).arrayBuffer());
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const names = [];
  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameSize = view.getUint16(offset + 26, true);
    const extraSize = view.getUint16(offset + 28, true);
    names.push(new TextDecoder().decode(bytes.slice(offset + 30, offset + 30 + nameSize)));
    offset += 30 + nameSize + extraSize + size;
  }
  assert.deepEqual(names, files.map((file) => file.name));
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

test("el CSV protege los nombres que Excel interpreta como fórmulas", () => {
  assert.equal(csvCell("=2+2"), "'=2+2");
  assert.equal(csvCell("Nicolás, hijo"), '"Nicolás, hijo"');
});
