import test from "node:test";
import assert from "node:assert/strict";
import { scriptRoles, setupMatchesScript, enabledScriptId } from "../src/data/scripts.js";
import { SETUPS } from "../src/data/setups.js";
import { nightSteps } from "../src/state/logic.js";

test("los scripts separan al Buchón y al Mayordomo", () => {
  assert.equal(enabledScriptId(null), "trouble-brewing");
  assert.equal(enabledScriptId("bad-moon-rising"), "bad-moon-rising");
  assert.ok(scriptRoles("trouble-brewing-base").includes("mayordomo"));
  assert.ok(!scriptRoles("trouble-brewing-base").includes("buchon"));
  assert.ok(!scriptRoles("trouble-brewing").includes("mayordomo"));
  assert.ok(scriptRoles("bad-moon-rising").includes("pukka"));
  assert.ok(!scriptRoles("bad-moon-rising").includes("diablillo"));
  assert.ok(!scriptRoles("trouble-brewing").includes("pukka"));
  for (const setup of SETUPS.filter((s) => s.forasteros.includes("buchon"))) {
    assert.equal(setupMatchesScript(setup, "trouble-brewing-base"), false);
  }
  assert.ok(SETUPS.some((s) => setupMatchesScript(s, "trouble-brewing-base")));
});

test("el Mayordomo se despierta cada noche incluso envenenado", () => {
  const state = {
    scriptId: "trouble-brewing-base",
    players: [{ id: "b", role: "mayordomo", alive: true, poisoned: true }],
  };
  for (const night of [1, 2]) {
    assert.ok(nightSteps(state, night).some((s) => s.id === "mayordomo" && s.active));
  }
});

test("los bluffs de los Minions solo se programan cuando está el Buchón", () => {
  const state = {
    scriptId: "trouble-brewing",
    players: [
      { id: "d", role: "diablillo", alive: true },
      { id: "m", role: "envenenador", alive: true },
    ],
    minionBluffs: ["chef", "virgen", "monje"],
  };
  assert.equal(nightSteps(state, 1).some((step) => step.id === "_minion_bluffs"), false);
  state.players.push({ id: "b", role: "buchon", alive: true });
  assert.equal(nightSteps(state, 1).some((step) => step.id === "_minion_bluffs"), true);
});
