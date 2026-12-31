import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { createServer } from "vite";
import { nightSteps, hasPendingNightChoice, winCheck, isImpaired, isAliveReally, BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES } from "../src/state/logic.js";
import { deathCheck } from "../src/state/BMR.js";
import { gameRecord, demonAttackCounts } from "../src/state/metrics.js";
import { BMR_ROLES } from "../src/data/rolesBMR.js";
import { ROLES } from "../src/data/roles.js";

const server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: "custom" });
const { initialState, newPlayer, reducer } = await server.ssrLoadModule("/src/state/store.jsx");
const { StoreProvider } = await server.ssrLoadModule("/src/state/store.jsx");
const { default: NightAssistant } = await server.ssrLoadModule("/src/components/NightAssistant.jsx");
const { default: DayPanel } = await server.ssrLoadModule("/src/components/DayPanel.jsx");
const { default: SetupRoles } = await server.ssrLoadModule("/src/components/SetupRoles.jsx");
const { fmt, remainingOf } = await server.ssrLoadModule("/src/components/Timer.jsx");
await server.close();

function game(roles, options = {}) {
  const state = initialState();
  state.scriptId = "bad-moon-rising";
  state.phase = "roles";
  state.bag = [...roles];
  state.lunaticRole = roles.includes("lunatic") ? (options.lunaticAs ?? "pukka") : null;
  state.players = roles.map((role, index) => ({ ...newPlayer(`Jugador ${index + 1}`, `p${index + 1}`), role,
    drunkAs: role === "lunatic" ? (options.lunaticAs ?? "pukka") : null }));
  state.grandchildRole = options.grandchildRole ?? null;
  return reducer(state, { type: "START_GAME" });
}

test("elegir manualmente la distribución del Padrino conserva la bolsa", () => {
  let state = initialState();
  state.phase = "roles";
  state.scriptId = "bad-moon-rising";
  state.bag = ["pukka", "godfather", "sailor", "courtier", "fool", "chambermaid", "grandmother"];
  state.players = state.bag.map((_, i) => newPlayer(`Jugador ${i + 1}`, `p${i}`));
  const outsiders = (s) => s.bag.filter((id) => ROLES[id]?.team === "forastero").length;
  state = reducer(state, { type: "SET_GODFATHER_SHIFT", shift: -1 });
  assert.equal(state.godfatherShift, -1);
  assert.equal(outsiders(state), 0);
  assert.equal(state.bag.length, 7);
  state = reducer(state, { type: "SET_GODFATHER_SHIFT", shift: 1 });
  assert.equal(outsiders(state), 0);
  assert.equal(state.bag.length, 7);
  state = reducer(state, { type: "SET_GODFATHER_SHIFT", shift: -1 });
  assert.equal(outsiders(state), 0);
  assert.equal(state.bag.length, 7);
});

test("Siguiente exige la distribución de cada equipo", () => {
  const state = initialState();
  state.phase = "roles";
  state.scriptId = "bad-moon-rising";
  state.moderator = "Matías Wi";
  state.location = "Osi Oso";
  state.bag = ["pukka", "zombuul", "sailor", "courtier", "fool", "chambermaid", "grandmother"];
  state.players = state.bag.map((_, i) => newPlayer(`Jugador ${i + 1}`, `p${i}`));
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify({ schema: 1, state }), setItem: () => {} };
  const markup = () => renderToString(React.createElement(StoreProvider, null,
    React.createElement(SetupRoles, { settings: {}, onNewGame: () => {} })));
  const next = () => [...markup().matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
    .map((m) => m[0]).find((button) => button.includes("Siguiente"));
  try {
    assert.match(next(), /\sdisabled(?:=""|\s|>)/);
    assert.doesNotMatch(markup(), /La bolsa no coincide con la tabla/);
    state.bag[1] = "godfather";
    state.godfatherShift = -1;
    assert.doesNotMatch(next(), /\sdisabled(?:=""|\s|>)/);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("el Lunático exige elegir el Demonio que cree ser antes de empezar", () => {
  const roles = ["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"];
  let state = initialState();
  state.phase = "roles";
  state.scriptId = "bad-moon-rising";
  state.bag = roles;
  state.players = roles.map((_, index) => newPlayer(`Jugador ${index + 1}`, `p${index + 1}`));
  assert.equal(reducer(state, { type: "START_GAME" }), state);
  assert.equal(reducer(state, { type: "SET_LUNATIC_ROLE", roleId: "sailor" }), state);
  state = reducer(state, { type: "SET_LUNATIC_ROLE", roleId: "po" });
  state = reducer(state, { type: "ASSIGN", playerId: "p3", roleId: "lunatic" });
  assert.equal(state.players[2].drunkAs, "po");
  state = reducer(state, { type: "START_GAME" });
  assert.equal(state.phase, "game");
  assert.equal(state.players[2].startDrunkAs, "po");
});

test("en 2. Set-up, Siguiente se habilita al elegir el Demonio del Lunático", () => {
  const roles = ["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"];
  let state = initialState();
  state.phase = "roles";
  state.scriptId = "bad-moon-rising";
  state.bag = roles;
  state.moderator = "Matías Wi";
  state.location = "Osi Oso";
  state.players = roles.map((_, index) => newPlayer(`Jugador ${index + 1}`, `p${index + 1}`));
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify({ schema: 1, state }), setItem: () => {} };
  const nextButton = () => [...renderToString(React.createElement(StoreProvider, null,
    React.createElement(SetupRoles, { settings: {}, onNewGame: () => {} })))
    .matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
    .map((match) => match[0]).find((button) => button.includes("Siguiente"));
  try {
    assert.match(nextButton(), /\sdisabled(?:=""|\s|>)/);
    state = reducer(state, { type: "SET_LUNATIC_ROLE", roleId: "po" });
    assert.match(nextButton(), /\sdisabled(?:=""|\s|>)/);
    state = reducer(state, { type: "SET_GODFATHER_SHIFT", shift: 1 });
    assert.match(nextButton(), /\sdisabled(?:=""|\s|>)/);
    state = reducer(state, { type: "BAG_TOGGLE", roleId: "fool" });
    state = reducer(state, { type: "BAG_TOGGLE", roleId: "goon" });
    assert.doesNotMatch(nextButton(), /\sdisabled(?:=""|\s|>)/);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("Siguiente muestra 3. Preparar roles con la Abuela en la bolsa", () => {
  const state = initialState();
  state.phase = "roles";
  state.setupStep = "extras";
  state.scriptId = "bad-moon-rising";
  state.bag = ["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"];
  state.players = state.bag.map((_, index) => newPlayer(`Jugador ${index + 1}`, `p${index + 1}`));
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify({ schema: 1, state }), setItem: () => {} };
  try {
    const markup = renderToString(React.createElement(StoreProvider, null,
      React.createElement(SetupRoles, { settings: {}, onNewGame: () => {} })));
    assert.match(markup, /Nieto de la Abuela/);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("primera noche BMR respeta la secuencia y separa la información del Lunático", () => {
  const state = game(["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"], { grandchildRole: "chambermaid" });
  const ids = nightSteps(state, 1).map((step) => step.id);
  assert.deepEqual(ids, ["_dusk", "_minions", "_lunatic_info", "_demon", "_demon_lunatic", "sailor",
    "courtier", "godfather", "_lunatic_pukka", "pukka", "grandmother", "chambermaid", "_rose", "_dawn"]);
  assert.equal(nightSteps(state, 1).find((step) => step.id === "_rose").active, false);
});

test("el interruptor controla el avance nocturno con selecciones pendientes", () => {
  let state = game(["po", "godfather", "goon", "sailor", "chambermaid", "gossip", "fool", "grandmother"]);
  const steps = nightSteps(state, 1);
  const sailorIndex = steps.findIndex((step) => step.id === "sailor");
  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex, stepId: "sailor" });
  assert.equal(hasPendingNightChoice(state, "sailor"), BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES);
  const blocked = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex + 1, stepId: steps[sailorIndex + 1].id });
  assert.equal(blocked.nights[1].stepId, BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES ? "sailor" : steps[sailorIndex + 1].id);

  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "p3" } });
  assert.equal(hasPendingNightChoice(state, "sailor"), BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES);
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { drunk: "p3" } });
  assert.equal(hasPendingNightChoice(state, "sailor"), false);
  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex + 1, stepId: steps[sailorIndex + 1].id });
  assert.equal(state.nights[1].stepId, steps[sailorIndex + 1].id);
});

test("el timer conserva el tiempo negativo y lo muestra como sobretiempo", () => {
  assert.equal(fmt(0), "0:00");
  assert.equal(fmt(-1_000), "-0:01");
  assert.equal(fmt(-61_000), "-1:01");
  assert.equal(remainingOf({ endsAt: 10_000, remaining: 0 }, 12_500), -2_500);
  assert.equal(remainingOf({ endsAt: null, remaining: -2_500 }, 12_500), -2_500);
  let state = initialState();
  state.timer.endsAt = 10_000;
  state = reducer(state, { type: "TIMER_FIRED", at: 10_000 });
  assert.equal(state.timer.endsAt, 10_000, "al dispararse la alarma el timer continúa avanzando");
});

test("Pukka envenena la primera noche y la víctima anterior muere en la segunda", () => {
  let state = game(["pukka", "godfather", "sailor", "fool", "chambermaid", "gossip", "goon", "grandmother"]);
  state = reducer(state, { type: "PUKKA_POISON", targetId: "p4" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "p4", sober: true } });
  assert.equal(state.players[3].poisoned, true);
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "p5" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "p5", sober: true } });
  assert.equal(deathCheck(state, "p4", "demonio").effect, "kill");
  state = reducer(state, { type: "RESOLVE_DEATH", id: "p4", cause: "demonio", effect: "kill", stepId: "pukka", key: "prev", after: { unpoison: "p4" } });
  assert.equal(state.players[3].alive, false);
  assert.equal(state.players[3].poisoned, false);
  assert.equal(state.players[4].poisoned, true);
});

test("el Cortesano suspende su efecto al emborracharse y lo reanuda al recuperar sobriedad", () => {
  let state = game(["po", "godfather", "courtier", "professor", "fool", "gossip", "goon", "grandmother"]);
  state = reducer(state, { type: "COURTIER_USE", courtierId: "p3", roleId: "professor" });
  assert.equal(isImpaired(state.players[3], state), true);
  state = reducer(state, { type: "DRUNK_ADD", id: "p3", source: "manual" });
  assert.equal(isImpaired(state.players[3], state), false);
  state = reducer(state, { type: "DRUNK_REMOVE", id: "p3", source: "manual" });
  assert.equal(isImpaired(state.players[3], state), true);
});

test("el veneno del Pukka desaparece si muere o cambia de rol", () => {
  let state = game(["pukka", "godfather", "sailor", "fool", "chambermaid", "gossip", "goon", "grandmother"]);
  state = reducer(state, { type: "PUKKA_POISON", targetId: "p3" });
  assert.equal(state.players[2].poisoned, true);
  state = reducer(state, { type: "KILL", id: "p1", cause: "manual" });
  assert.equal(state.players[2].poisoned, false);
  state = reducer(state, { type: "TOGGLE_ALIVE", id: "p1" });
  state = reducer(state, { type: "PUKKA_POISON", targetId: "p4" });
  state = reducer(state, { type: "CHANGE_ROLE", id: "p1", roleId: "po" });
  assert.equal(state.players[3].poisoned, false);
});

test("el Bufón evita su primera muerte y la Abuela muere cuando el Demonio mata a su nieto", () => {
  let state = game(["shabaloth", "godfather", "fool", "grandmother", "chambermaid", "gossip", "goon", "sailor"], { grandchildRole: "chambermaid" });
  assert.equal(deathCheck(state, "p3", "demonio").effect, "fool");
  state = reducer(state, { type: "RESOLVE_DEATH", id: "p3", cause: "demonio", effect: "fool", stepId: "shabaloth", key: "p1" });
  assert.equal(state.players[2].alive, true);
  assert.equal(deathCheck(state, "p3", "demonio").effect, "kill");
  state = reducer(state, { type: "RESOLVE_DEATH", id: "p5", cause: "demonio", effect: "kill", stepId: "shabaloth", key: "p2" });
  assert.equal(state.players[4].alive, false);
  assert.equal(state.players[3].alive, false);
});

test("la Mente Maestra permite el día extra y la partida termina si no hay ejecución", () => {
  let state = game(["po", "mastermind", "fool", "grandmother", "chambermaid", "gossip", "goon", "sailor"]);
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "p1", effect: "kill" });
  assert.equal(state.mastermind.day, 1);
  assert.equal(winCheck(state), null);
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  assert.equal(winCheck(state)?.team, "bien");
  const record = gameRecord({ ...state, result: winCheck(state) });
  assert.equal(record.script, "bad-moon-rising");
  assert.equal(record.deaths.some((death) => death.role === "po"), true);
});

test("el Zombuul muere dos veces, se anuncia la primera y ambas quedan en las métricas", () => {
  let state = game(["zombuul", "godfather", "sailor", "fool", "chambermaid", "gossip", "goon", "grandmother"]);
  state = reducer(state, { type: "RESOLVE_DEATH", id: "p1", cause: "demonio", effect: "zombuul", stepId: "zombuul" });
  assert.equal(state.players[0].alive, false);
  assert.equal(isAliveReally(state.players[0]), true);
  assert.equal(nightSteps(state, 1).find((step) => step.id === "_rose").active, true);
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "EXECUTE", id: "p1", effect: "kill" });
  assert.equal(isAliveReally(state.players[0]), false);
  const deaths = gameRecord(state).deaths.filter((event) => event.seat === 1);
  assert.deepEqual(deaths.map((event) => event.fake), [true, false]);
  assert.equal(winCheck(state)?.team, "bien");
});

test("deshacer un ataque revierte las muertes en cadena y sus logs", () => {
  let state = game(["shabaloth", "godfather", "fool", "grandmother", "chambermaid", "gossip", "goon", "sailor"], { grandchildRole: "chambermaid" });
  state = reducer(state, { type: "RESOLVE_DEATH", id: "p5", cause: "demonio", effect: "kill", stepId: "shabaloth", key: "p1" });
  assert.equal(state.players[3].alive, false);
  assert.equal(state.deathEvents.length, 2);
  state = reducer(state, { type: "UNDO_DEATH", id: "p5", effect: "kill", stepId: "shabaloth", key: "p1" });
  assert.equal(state.players[3].alive, true);
  assert.equal(state.players[4].alive, true);
  assert.equal(state.deathEvents.length, 0);
  assert.equal(state.log.some((entry) => entry.text.includes("asesinado por el Demonio")), false);
});

test("el Matón cambia de alineación y emborracha al primero que lo elige", () => {
  let state = game(["po", "godfather", "goon", "sailor", "chambermaid", "gossip", "fool", "grandmother"]);
  state = reducer(state, { type: "GOON_CHOSEN", goonId: "p3", stepId: "po", chooserIds: ["p1"] });
  assert.equal(state.players[2].alignment, "mal");
  assert.equal(isImpaired(state.players[0], state), true);
  assert.equal(state.alignmentChanges.length, 1);
  state = reducer(state, { type: "GOON_CHOSEN", goonId: "p3", stepId: "sailor", chooserIds: ["p4"] });
  assert.equal(state.players[2].alignment, "mal");
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  assert.equal(isImpaired(state.players[0], state), false);
});

test("la selección provisional del Matón no se activa hasta salir del paso nocturno", () => {
  let state = game(["po", "godfather", "goon", "sailor", "chambermaid", "gossip", "fool", "grandmother"]);
  const sailorIndex = nightSteps(state, 1).findIndex((step) => step.id === "sailor");
  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex, stepId: "sailor" });
  state = reducer(state, { type: "NIGHT_BEGIN_ACTION", stepId: "sailor", actorId: "p4", targetId: "p3", slot: "target" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "p3" } });
  assert.equal(state.nights[1].goon, undefined);
  assert.equal(isImpaired(state.players[3], state), false);

  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "p5", drunk: "p4" } });
  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex + 1, stepId: nightSteps(state, 1)[sailorIndex + 1].id });
  assert.equal(state.nights[1].goon, undefined);
  assert.equal(isImpaired(state.players[3], state), false);

  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex, stepId: "sailor" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "p3", drunk: "p4" } });
  state = reducer(state, { type: "NIGHT_GOTO", step: sailorIndex + 1, stepId: nightSteps(state, 1)[sailorIndex + 1].id });
  assert.equal(state.nights[1].goon.stepId, "sailor");
  assert.equal(isImpaired(state.players[3], state), true);
});

test("revivir crea una nueva instancia y programa la información de primera noche", () => {
  let state = game(["po", "godfather", "grandmother", "sailor", "chambermaid", "gossip", "goon", "fool"], { grandchildRole: "sailor" });
  const firstInstance = state.players[2].roleInstance;
  state = reducer(state, { type: "KILL", id: "p3", cause: "manual" });
  state = reducer(state, { type: "REVIVE", id: "p3" });
  assert.notEqual(state.players[2].roleInstance, firstInstance);
  assert.equal(state.grandchild, null);
  assert.equal(nightSteps(state, 1).find((step) => step.id === "_revived_first_night")?.active, true);
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "START_NIGHT" });
  state = reducer(state, { type: "KILL", id: "p3", cause: "manual" });
  state = reducer(state, { type: "REVIVE", id: "p3" });
  assert.equal(nightSteps(state, 2).find((step) => step.id === "_revived_first_night")?.active, true);
});

test("se registra quién despertó para la Sirvienta al avanzar de fase", () => {
  let state = game(["pukka", "godfather", "sailor", "courtier", "chambermaid", "gossip", "goon", "grandmother"]);
  const steps = nightSteps(state, 1);
  const sailor = steps.findIndex((step) => step.id === "sailor");
  state = reducer(state, { type: "NIGHT_GOTO", step: sailor, stepId: "sailor" });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "sailor", patch: { target: "p3", drunk: "p3" } });
  state = reducer(state, { type: "NIGHT_NEXT_ACTIVE", fromId: "sailor" });
  assert.deepEqual(state.nights[1].woke.sailor, ["p3"]);
  const record = gameRecord(state);
  assert.equal(record.script, "bad-moon-rising");
  assert.deepEqual(demonAttackCounts(record), { total: 0, withDeath: 0 });
  state = reducer(state, { type: "START_DAY" });
  state = reducer(state, { type: "GOSSIP_TRUE", value: true });
  state = reducer(state, { type: "START_NIGHT" });
  const gossip = nightSteps(state, 2).findIndex((step) => step.id === "gossip");
  state = reducer(state, { type: "NIGHT_GOTO", step: gossip, stepId: "gossip" });
  state = reducer(state, { type: "NIGHT_NEXT_ACTIVE", fromId: "gossip" });
  assert.equal(state.nights[2].woke?.gossip, undefined);
});

test("las elecciones del Lunático quedan en acciones nocturnas", () => {
  let state = game(["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"]);
  state = reducer(state, { type: "NIGHT_DATA", stepId: "_lunatic_info", patch: { m1: "p4", bluffs: ["gossip", "fool", "sailor"] } });
  state = reducer(state, { type: "NIGHT_DATA", stepId: "_lunatic_pukka", patch: { c1: "p5" } });
  const actions = gameRecord(state).nightActions.filter((action) => action.step === "lunatic");
  assert.deepEqual(actions.map((action) => action.target), [4, 5]);
  assert.equal(actions[0].actor, 3);
});

for (const demon of ["zombuul", "pukka", "shabaloth", "po"]) {
  test(`partida completa con ${demon}: noche, día, ataque, victoria y exportación`, () => {
    let state = game([demon, "godfather", "sailor", "fool", "chambermaid", "gossip", "goon", "grandmother"]);
    if (demon === "pukka") {
      state = reducer(state, { type: "PUKKA_POISON", targetId: "p3" });
      state = reducer(state, { type: "NIGHT_DATA", stepId: "pukka", patch: { target: "p3" } });
    }
    state = reducer(state, { type: "START_DAY" });
    state = reducer(state, { type: "START_NIGHT" });
    const step = nightSteps(state, 2).find((entry) => entry.id === demon);
    assert.equal(step?.active, true);
    if (demon === "pukka") {
      state = reducer(state, { type: "PUKKA_POISON", targetId: "p4" });
      state = reducer(state, { type: "NIGHT_DATA", stepId: demon, patch: { target: "p5" } });
      state = reducer(state, { type: "RESOLVE_DEATH", id: "p3", cause: "demonio", effect: "kill", stepId: demon, key: "prev", after: { unpoison: "p3" } });
    } else {
      for (const [key, targetId] of demon === "shabaloth" ? [["p1", "p3"], ["p2", "p4"]] : [["target", "p3"]]) {
        state = reducer(state, { type: "NIGHT_DATA", stepId: demon, patch: { [key]: targetId } });
        state = reducer(state, { type: "RESOLVE_DEATH", id: targetId, cause: "demonio", effect: "kill", stepId: demon, key });
      }
    }
    state = reducer(state, { type: "START_DAY" });
    state = reducer(state, { type: "EXECUTE", id: "p1", effect: "kill" });
    assert.equal(winCheck(state)?.team, "bien");
    state = reducer(state, { type: "FINISH_GAME" });
    const record = gameRecord(state);
    assert.equal(record.winner, "bien");
    assert.equal(record.script, "bad-moon-rising");
    assert.equal(record.phases.length, 4);
    assert.equal(record.deaths.some((death) => death.seat === 1), true);
    assert.ok(demonAttackCounts(record).total >= 1);
  });
}

test("las tarjetas BMR de primera noche, otras noches y día se renderizan", () => {
  let state = game(["pukka", "godfather", "lunatic", "grandmother", "chambermaid", "sailor", "courtier", "fool"], { grandchildRole: "chambermaid" });
  const previousStorage = globalThis.localStorage;
  let current = state;
  globalThis.localStorage = { getItem: () => JSON.stringify({ schema: 1, state: current }), setItem: () => {} };
  const renderNight = (stepId) => {
    const steps = nightSteps(current, current.night);
    const index = steps.findIndex((step) => step.id === stepId);
    assert.ok(index >= 0, `falta ${stepId}`);
    current.nights[current.night].step = index;
    current.nights[current.night].stepId = stepId;
    return renderToString(React.createElement(StoreProvider, null,
      React.createElement(NightAssistant, { setPicker: () => {}, onShow: () => {} })));
  };
  try {
    for (const stepId of ["_minions", "_lunatic_info", "_demon", "_demon_lunatic", "sailor", "courtier", "godfather", "_lunatic_pukka", "pukka", "grandmother", "chambermaid", "_dawn"]) {
      assert.ok(renderNight(stepId).length > 0);
    }
    current = reducer(current, { type: "START_DAY" });
    assert.ok(renderToString(React.createElement(StoreProvider, null,
      React.createElement(DayPanel, { setPicker: () => {}, exec: null, setExec: () => {},
        abilityPick: null, setAbilityPick: () => {}, abilityTarget: null, setAbilityTarget: () => {},
        ticker: { remaining: 300000, running: false, finished: false } }))).length > 0);
    current = reducer(current, { type: "START_NIGHT" });
    for (const stepId of ["_minstrel_cleanup", "_sailor_cleanup", "_courtier_tick", "sailor", "devilsadvocate", "gambler", "_lunatic_pukka", "pukka", "gossip", "tinker", "moonchild", "chambermaid", "_rose"]) {
      if (nightSteps(current, 2).some((step) => step.id === stepId)) assert.ok(renderNight(stepId).length > 0);
    }
    current = game(Object.keys(BMR_ROLES), { grandchildRole: "sailor" });
    for (const step of nightSteps(current, 1)) assert.ok(renderNight(step.id).length > 0);
    current = reducer(current, { type: "START_DAY" });
    current = reducer(current, { type: "START_NIGHT" });
    for (const step of nightSteps(current, 2)) assert.ok(renderNight(step.id).length > 0);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});
