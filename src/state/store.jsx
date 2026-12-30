import { createContext, useContext, useEffect, useReducer, useRef } from "react";
import { ROLES } from "../data/roles.js";
import { enabledScriptId, scriptRoles } from "../data/scripts.js";
import { alignmentOf, byId, isAliveReally, isDemon, isGood, isImpaired, isPoisoned, actorStatus, teamOf, alivePlayers, shuffle, lifeSnapshot, nightSteps, firstNightData, holdersOf, registrationRoles, revealRoleOptions, winCheck, chefResults, empathResults, calculatedNightOptions, calculatedNightValues, hasPendingNightChoice } from "./logic.js";
import { deathCheck } from "./BMR.js";
import { loadHistory } from "./history.js";
import { createGameId } from "../lib/gameId.js";

// ---------------------------------------------------------------------------
// Estado inicial
// ---------------------------------------------------------------------------

const STORAGE_KEY = "botc-moderador:v1";
const SETTINGS_KEY = "botc-moderador:settings:v1";
const SCHEMA = 1;
const BMR_NON_WAKING = new Set(["gossip", "tinker", "moonchild"]);

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const newPlayer = (name, id = uid()) => ({
  id,
  name,
  role: null,
  alignment: null,
  drunkAs: null,
  formerRole: null,
  alive: true,
  poisoned: false,
  poisonedBy: null,
  drunk: [],
  spent: false,
  fakeDead: false,
  roleInstance: uid(),
  notes: "",
  death: null,
});

export function initialState(timerMinutes = 5) {
  return {
    phase: "seats", // seats → roles → game
    setupStep: "bag", // bag → assign → extras
    scriptId: "trouble-brewing",
    lastPlayedScriptId: "trouble-brewing",
    lastSetupScriptId: "trouble-brewing",
    mayordomoTargetId: null,
    players: [],
    bag: [],
    drunkToken: null,
    lunaticRole: null,
    godfatherShift: null,
    assignIndex: 0,
    redHerring: null,
    redHerringPlayer: null,
    grandchildRole: null,
    grandchild: null,
    pukkaTarget: null,
    poCharged: false,
    lunaticPoCharged: false,
    minstrel: null,
    gossipTrue: null,
    moonchild: null,
    mastermind: null,
    demonBluffs: [],
    minionBluffs: [],
    minionBluffMode: "shared",
    minionBluffsByRole: {},
    firstNightPrep: {},
    isNight: true,
    night: 0,
    day: 0,
    nights: {},
    deathEvents: [],
    resurrectionEvents: [],
    executions: [],
    dayActionLog: [],
    nextActionNumber: 1,
    phaseLog: [],
    statusEvents: [],
    nextStatusId: 1,
    gameId: null,
    startedAt: null,
    endedAt: null,
    result: null,
    historyExcluded: false,
    moderator: "",
    location: "",
    moderatorOption: "",
    locationOption: "",
    lastExecution: null,
    pendingNewDemon: null,
    roleChanges: [],
    alignmentChanges: [],
    playerChangeLog: [],
    poisonTarget: null,
    poisonerId: null,
    virginUsed: false,
    slayerUsed: false,
    winner: null,
    victoryLogId: null,
    alerts: [],
    log: [],
    timer: { minutes: timerMinutes, endsAt: null, remaining: timerMinutes * 60000, firedAt: null },
  };
}

// ---------------------------------------------------------------------------
// Helpers que mutan un borrador (el reducer clona el estado antes)
// ---------------------------------------------------------------------------

const stamp = (s) => (s.phase === "end" ? "Fin" : s.phase !== "game" ? "Prep" : s.isNight ? `N${s.night}` : `D${s.day}`);

function log(s, text) {
  const id = uid();
  s.log.push({ id, at: stamp(s), t: Date.now(), text });
  if (s.log.length > 500) s.log.splice(0, s.log.length - 500);
  return id;
}

// El artículo corresponde al nombre del rol, independientemente del jugador.
const FEMININE_ROLES = new Set(["lavandera", "empatica", "adivina", "virgen", "mujer"]);
function roleMention(roleId, name, preposition = false) {
  const role = ROLES[roleId];
  if (!role) return preposition ? `a ${name ?? "—"}` : (name ?? "—");
  const feminine = FEMININE_ROLES.has(roleId);
  const article = preposition ? (feminine ? "a la" : "al") : (feminine ? "la" : "el");
  const prefix = preposition ? article : article[0].toUpperCase() + article.slice(1);
  return `${prefix} ${role.name}${name ? ` (${name})` : ""}`;
}

function playerMention(s, id) {
  const p = byId(s, id);
  return p ? roleMention(p.role, p.name, true) : null;
}

function allocateActionId(s) {
  const number = s.nextActionNumber ?? 1;
  s.nextActionNumber = number + 1;
  return `A${String(number).padStart(4, "0")}`;
}

// Una acción puede tener varios objetivos y varias filas en el CSV.
function nightActionId(s, stepId, actor) {
  if (!actor) return null;
  const night = s.nights[s.night];
  if (!night) return null;
  night.actionIds ??= {};
  night.actionIds[stepId] ??= {};
  return night.actionIds[stepId][actor.id] ??= allocateActionId(s);
}

const actorSnapshot = (s, p) => ({ id: p.id, role: p.role, alignment: alignmentOf(p), status: actorStatus(p, s) });
const targetSnapshot = (p) => ({ id: p.id, role: p.role, alignment: alignmentOf(p), alive: isAliveReally(p), at: Date.now() });
const statusSnapshot = (player, state) => {
  const status = actorStatus(player, state);
  return {
    poisoned: status.poisoned,
    drunk: status.drunk,
    roleId: player.role ?? null,
    alignment: alignmentOf(player),
  };
};

function statusSnapshotByPlayer(state) {
  return Object.fromEntries(state.players.map((player) => [player.id, statusSnapshot(player, state)]));
}

const phaseStartSnapshot = (state) => {
  const aliveAtStartIds = state.players.filter(isAliveReally).map((player) => player.id);
  return {
    aliveAtStart: aliveAtStartIds.length,
    aliveAtStartIds,
    statusAtStart: statusSnapshotByPlayer(state),
    statusAtEnd: statusSnapshotByPlayer(state),
  };
};

function activeStatusInstances(state) {
  const active = new Map();
  const sourceDetails = (sourceId, fallbackRole = null) => {
    const source = byId(state, sourceId);
    return {
      sourceId: source?.id ?? null,
      sourceName: source?.name ?? null,
      sourceRole: source?.role ?? fallbackRole,
      sourceAlignment: source ? alignmentOf(source) : null,
    };
  };
  for (const player of state.players) {
    if (isPoisoned(player, state)) {
      const sourceId = player.poisonedBy?.id ?? (state.poisonTarget === player.id ? state.poisonerId : null);
      const source = byId(state, sourceId);
      const sourceRole = source?.role ?? null;
      const instance = player.poisonedBy?.instance ?? source?.roleInstance ?? null;
      const key = `envenenado|${player.id}|${sourceId ?? "manual"}|${instance ?? ""}`;
      active.set(key, {
        key, playerId: player.id, playerName: player.name, role: player.role, alignment: alignmentOf(player), type: "envenenado",
        durationUntilNight: sourceRole === "envenenador" ? state.night + 1 : null,
        ...sourceDetails(sourceId, sourceRole),
      });
    }

    for (const [index, effect] of (player.drunk ?? []).entries()) {
      const sourceId = effect.by ?? null;
      const source = byId(state, sourceId);
      if (sourceId && (!source || !isAliveReally(source) || source.role !== effect.source ||
        (effect.instance && source.roleInstance !== effect.instance) || isImpaired(source, state, 1))) continue;
      const sourceRole = source?.role ?? (effect.source === "manual" ? null : effect.source);
      const instance = effect.id ?? `${sourceId ?? "manual"}:${effect.instance ?? ""}:${effect.until ?? ""}:${index}`;
      const key = `borracho|${player.id}|${effect.source}|${instance}`;
      active.set(key, {
        key, playerId: player.id, playerName: player.name, role: player.role, alignment: alignmentOf(player), type: "borracho",
        durationUntilNight: effect.until ?? null,
        ...sourceDetails(sourceId, sourceRole),
      });
    }

    const minstrel = state.minstrel;
    if (minstrel && player.id !== minstrel.by) {
      const source = byId(state, minstrel.by);
      if (source?.alive && source.role === "minstrel" && !isImpaired(source, state, 1)) {
        const instance = `minstrel:${source.id}:${minstrel.day ?? ""}:${minstrel.until ?? ""}`;
        const key = `borracho|${player.id}|minstrel|${instance}`;
        active.set(key, {
          key, playerId: player.id, playerName: player.name, role: player.role, alignment: alignmentOf(player), type: "borracho",
          durationUntilNight: minstrel.until,
          ...sourceDetails(source.id, "minstrel"),
        });
      }
    }
  }
  return active;
}

const currentPhaseCode = (state) => state.phase === "game" ? `${state.isNight ? "N" : "D"}${state.isNight ? state.night : state.day}` : "";

function statusTransitionCause(action, transition, instance, previous, next) {
  const isStart = ["comienzo", "aplicación", "aplicado"].includes(transition);
  if (["TOGGLE_POISON", "TOGGLE_DRUNK"].includes(action.type)) {
    return isStart ? "marcado manualmente por el Moderador" : "retirado manualmente por el Moderador";
  }
  if (action.type === "POISON") return isStart ? "elección del Envenenador" : "el Envenenador cambió de objetivo";
  if (action.type === "NIGHT_COMMIT_STEP" && action.stepId === "envenenador") return isStart ? "elección del Envenenador" : "el Envenenador cambió de objetivo";
  if (action.type === "PUKKA_POISON") return isStart ? "elección del Pukka" : "el Pukka cambió de objetivo";
  if (action.type === "NIGHT_COMMIT_STEP" && action.stepId === "pukka") return isStart ? "elección del Pukka" : "el Pukka cambió de objetivo";
  if (action.type === "DRUNK_ADD") return isStart ? `efecto de ${instance.sourceRole ?? "un rol"}` : "se reemplazó el efecto";
  if (action.type === "DRUNK_REMOVE") return "efecto retirado por el Moderador";
  if (action.type === "GOON_CHOSEN") return isStart ? "habilidad del Matón" : "terminó el efecto del Matón";
  if (action.type === "NIGHT_COMMIT_STEP" && action.goonChosen) return isStart ? "habilidad del Matón" : "terminó el efecto del Matón";
  if (action.type === "COURTIER_USE") return isStart ? "habilidad del Cortesano" : "terminó la duración del efecto";
  if (!isStart && action.type === "START_NIGHT" && instance.durationUntilNight != null && instance.durationUntilNight <= next.night) {
    return "terminó la duración del efecto";
  }
  if (!isStart && instance.sourceId) {
    const beforeSource = byId(previous, instance.sourceId);
    const afterSource = byId(next, instance.sourceId);
    if (beforeSource && afterSource && isAliveReally(beforeSource) && !isAliveReally(afterSource)) return "murió la fuente del efecto";
    if (beforeSource && afterSource && beforeSource.role !== afterSource.role) return "la fuente cambió de rol";
    if (beforeSource && afterSource && !isImpaired(beforeSource, previous) && isImpaired(afterSource, next)) return "la fuente quedó borracha o envenenada";
    if (beforeSource && afterSource && isImpaired(beforeSource, previous) && !isImpaired(afterSource, next)) return "la fuente recuperó la sobriedad";
  }
  if (action.type === "START_NIGHT") return isStart ? "se reanudó al comenzar la noche" : "terminó durante los preparativos de la noche";
  if (action.type === "START_DAY") return isStart ? "se reanudó al comenzar el día" : "terminó al comenzar el día";
  if (action.type.startsWith("UNDO_") || action.type === "UNDO_EXECUTION" || action.type === "UNDO_DEATH") return "cambió al deshacer una acción";
  return isStart ? "se aplicó un efecto de juego" : "finalizó un efecto de juego";
}

const NIGHT_GOON_TRIGGER_STEPS = new Set([
  "sailor", "innkeeper", "gambler", "devilsadvocate", "exorcist", "zombuul", "pukka",
  "shabaloth", "po", "assassin", "godfather", "professor", "chambermaid",
]);

function applyGoonChoice(s, goonId, stepId) {
  const goon = byId(s, goonId);
  const night = s.nights[s.night];
  if (!goon || night?.goon || isImpaired(goon, s)) return false;
  const chooserIds = holdersOf(s, stepId).filter(isAliveReally).map((player) => player.id);
  night.goon = { stepId, by: chooserIds };
  const choosers = chooserIds.map((id) => byId(s, id)).filter(Boolean);
  for (const chooser of choosers) {
    chooser.drunk.push({ id: uid(), source: "goon", until: s.night + 1, by: goon.id, instance: goon.roleInstance });
  }
  if (choosers[0]) {
    const before = alignmentOf(goon);
    goon.alignment = alignmentOf(choosers[0]);
    log(s, `🥊 ${choosers[0].name} eligió al Matón (${goon.name}): queda borracho. El Matón pasa al equipo del ${goon.alignment === "bien" ? "Bien" : "Mal"}.`);
    if (before !== goon.alignment) queueAlignmentChange(s, goon, before, "goon");
  }
  return true;
}

// Las selecciones se pueden corregir mientras el paso está abierto. Sus efectos
// persistentes se aplican una sola vez al abandonar el paso.
function commitNightStep(s, stepId) {
  if (!s.isNight || !stepId) return false;
  const night = s.nights[s.night];
  const data = night?.data?.[stepId] ?? {};
  if (!night) return false;
  night.committedSteps ??= {};
  const signature = JSON.stringify({
    target: data.target ?? null, p1: data.p1 ?? null, p2: data.p2 ?? null,
    p3: data.p3 ?? null, mode: data.mode ?? null, sober: data.sober ?? null,
  });
  if (night.committedSteps[stepId] === signature) return false;
  night.committedSteps[stepId] = signature;

  if (stepId === "envenenador" && data.target) {
    if (s.poisonTarget && s.poisonTarget !== data.target) {
      const previous = byId(s, s.poisonTarget);
      if (previous) previous.poisoned = false;
    }
    const poisoner = holdersOf(s, stepId).find((player) => player.alive && player.role === "envenenador");
    s.poisonTarget = data.target;
    s.poisonerId = poisoner?.id ?? null;
    const target = byId(s, data.target);
    if (target) target.poisoned = true;
  }

  let goonChosen = false;
  if (s.scriptId === "bad-moon-rising" && NIGHT_GOON_TRIGGER_STEPS.has(stepId)) {
    const keys = stepId === "innkeeper" || stepId === "shabaloth" ? ["p1", "p2"] : ["target"];
    const goon = keys.map((key) => byId(s, data[key])).find((player) =>
      player?.role === "goon" && player.alive && !isImpaired(player, s));
    if (goon) goonChosen = applyGoonChoice(s, goon.id, stepId);
  }

  if (!goonChosen && s.scriptId === "bad-moon-rising" && stepId === "pukka" && data.target && data.sober) {
    const actor = holdersOf(s, "pukka").find(isAliveReally);
    const target = byId(s, data.target);
    const previous = byId(s, s.pukkaTarget);
    const before = s.pukkaTarget;
    if (previous && previous.id !== target?.id) {
      previous.poisoned = false;
      previous.poisonedBy = null;
    }
    if (target) {
      snapshotPukkaChoice(s, actor, target);
      if (data.pukkaChoice) data.pukkaChoice.result = "envenenado";
      target.poisoned = true;
      target.poisonedBy = { id: actor?.id, instance: actor?.roleInstance };
      s.pukkaTarget = target.id;
      log(s, `🐍 El Pukka envenenó a ${target.name} (${ROLES[target.role]?.name}).`);
    }
  }

  if (s.scriptId === "bad-moon-rising" && stepId === "po") {
    const actor = holdersOf(s, "po").find((player) => player.alive);
    rememberNightAction(s, "po", actor);
    if (!("wasCharged" in data)) data.wasCharged = !!s.poCharged;
    data.mode = data.mode === "none" ? "none" : data.target ? (data.wasCharged ? "three" : "one") : data.mode;
    s.poCharged = data.mode === "none";
  }
  syncNightDecision(s, stepId, data, {
    target: true, p1: true, p2: true, p3: true, role: true,
    none: true, resolved: true, shownRole: true, redirect: true,
  });
  if (s.scriptId === "bad-moon-rising") {
    const actor = holdersOf(s, stepId).find(isAliveReally) ?? holdersOf(s, stepId)[0];
    syncBmrDecision(s, stepId, data, actor);
  }
  return goonChosen;
}

function recordStatusTransitions(previous, next, action) {
  if (!previous.startedAt || previous.gameId !== next.gameId || !["game", "end"].includes(next.phase)) return;
  next.statusEvents ??= [];
  const before = activeStatusInstances(previous);
  const after = activeStatusInstances(next);
  const open = new Map();
  for (const event of next.statusEvents) {
    if (["comienzo", "aplicación", "aplicado"].includes(event.event)) open.set(event.instanceKey, event);
    else if (["fin", "finalización", "finalizado"].includes(event.event)) open.delete(event.instanceKey);
  }
  const phase = currentPhaseCode(next) || currentPhaseCode(previous);
  const append = (transition, instance, statusId) => {
    const row = {
      order: next.statusEvents.length + 1,
      statusId,
      instanceKey: instance.key,
      playerId: instance.playerId,
      playerName: instance.playerName,
      role: instance.role,
      alignment: instance.alignment,
      type: instance.type,
      event: transition,
      phase,
      sourceId: instance.sourceId,
      sourceName: instance.sourceName,
      sourceRole: instance.sourceRole,
      sourceAlignment: instance.sourceAlignment,
      cause: statusTransitionCause(action, transition, instance, previous, next),
    };
    next.statusEvents.push(row);
    return row;
  };
  for (const [key, instance] of before) {
    if (after.has(key)) continue;
    const opened = open.get(key);
    if (opened) {
      const affectedPlayer = byId(next, instance.playerId);
      append("fin", {
        ...instance, playerName: opened.playerName,
        role: affectedPlayer?.role ?? instance.role,
        alignment: affectedPlayer ? alignmentOf(affectedPlayer) : instance.alignment,
        sourceName: opened.sourceName,
        sourceRole: opened.sourceRole, sourceAlignment: opened.sourceAlignment,
      }, opened.statusId);
      open.delete(key);
    }
  }
  for (const [key, instance] of after) {
    if (before.has(key)) continue;
    const statusId = `E${String(next.nextStatusId ?? 1).padStart(4, "0")}`;
    next.nextStatusId = (next.nextStatusId ?? 1) + 1;
    open.set(key, append("comienzo", instance, statusId));
  }
}

function recordNightStatusCheck(state, stepId) {
  if (!state.isNight || !stepId) return;
  const night = state.nights?.[state.night];
  const step = nightSteps(state, state.night).find((item) => item.id === stepId);
  if (!night || !step?.active || !step.role) return;
  night.statusChecks ??= {};
  night.statusChecks[stepId] ??= {};
  for (const playerId of step.holders ?? []) {
    const player = byId(state, playerId);
    if (player && isAliveReally(player) && !night.statusChecks[stepId][playerId]) {
      night.statusChecks[stepId][playerId] = statusSnapshot(player, state);
    }
  }
}

// Registro estadístico separado de "woke", que se usa en la lógica de la Camarera.
function recordNightWakeMetrics(state, snapshot, nightNumber, fromIndex, toIndex, steps) {
  const night = state.nights?.[nightNumber];
  if (!night) return;
  night.statsWakes ??= {};
  for (let index = fromIndex; index < toIndex; index++) {
    const step = steps[index];
    if (!step?.active || !step.holders?.length) continue;
    if (state.scriptId === "bad-moon-rising" && step.role && BMR_NON_WAKING.has(step.role)) continue;
    if (step.role && isDemon({ role: step.role }) &&
      night.data?.exorcist?.target === step.holders[0]) continue;
    const awake = step.holders.filter((id) => isAliveReally(byId(snapshot, id)));
    if (!awake.length) continue;
    night.statsWakes[step.id] = [...new Set([...(night.statsWakes[step.id] ?? []), ...awake])];
  }
}

function snapshotPukkaChoice(s, actor, target) {
  const night = s.nights[s.night];
  if (!night || !actor || !target) return;
  const data = night.data.pukka ??= {};
  if (data.pukkaChoice?.target.id === target.id) return;
  data.pukkaChoice = { actor: actorSnapshot(s, actor), target: targetSnapshot(target), result: "sin efecto" };
}

function snapshotPukkaResolution(s, actor, target, effect) {
  const night = s.nights[s.night];
  if (!night || !actor || !target) return;
  night.pukkaResolution = {
    actionId: nightActionId(s, "pukka:resolution", actor),
    actor: actorSnapshot(s, actor), target: targetSnapshot(target), effect,
  };
}

function recordBlockedPukka(s, stepId) {
  if (stepId !== "pukka" || s.night <= 1) return;
  const night = s.nights[s.night];
  if (!night || night.pukkaResolution) return;
  const actor = holdersOf(s, "pukka").find(isAliveReally);
  const previousId = "prev" in (night.data.pukka ?? {}) ? night.data.pukka.prev : s.pukkaTarget;
  const previous = byId(s, previousId);
  if (actor && previous && isImpaired(actor, s)) {
    night.data.pukka ??= {};
    snapshotPukkaResolution(s, actor, previous, "blocked");
  }
}

function rememberNightAction(s, stepId, actor) {
  if (!actor || !s.isNight) return;
  const night = s.nights[s.night];
  if (!night) return;
  nightActionId(s, stepId, actor);
  night.meta ??= {};
  night.meta[stepId] ??= { by: [actorSnapshot(s, actor)], picks: {}, at: Date.now() };
  night.data[stepId] ??= {};
  night.data[stepId].sober ??= !isImpaired(actor, s);
}

// Guardar una foto de la decisión evita que cambios posteriores alteren los CSV.
function recordDayAction(s, step, actor, target, values = {}) {
  if (!actor || s.isNight) return null;
  const entry = {
    id: uid(), actionId: allocateActionId(s), day: s.day, step, actor: actor.id, actorRole: actor.role,
    actorAlignment: alignmentOf(actor), status: actorStatus(actor, s), sober: !isImpaired(actor, s),
    target: target?.id ?? null, targetRole: target?.role ?? null,
    targetAlignment: target ? alignmentOf(target) : null,
    targetAlive: target ? isAliveReally(target) : null, ...values,
  };
  (s.dayActionLog ??= []).push(entry);
  return entry.id;
}

function removeDayAction(s, id) {
  if (id) s.dayActionLog = (s.dayActionLog ?? []).filter((entry) => entry.id !== id);
}

function updateDayAction(s, id, values) {
  const entry = s.dayActionLog?.find((item) => item.id === id);
  if (entry) Object.assign(entry, values);
}

// Una entrada por decisión y noche. Corregir una selección actualiza su entrada.
function syncNightDecision(s, stepId, data, patch) {
  if (!s.isNight) return;
  const target = playerMention(s, data.target);
  const a = playerMention(s, data.p1);
  const b = playerMention(s, data.p2);
  const relevant = ["target", "p1", "p2", "role", "none", "resolved", "shownRole"].some((key) => key in patch);
  if (!relevant) return;

  const night = s.nights[s.night];
  night.decisionActors ??= {};
  const holders = holdersOf(s, stepId);
  const holder = stepId === "criador"
    ? holders.find((p) => p.death?.when === "noche" && p.death?.n === s.night) ?? holders.find((p) => p.alive)
    : holders.find((p) => p.alive) ?? holders.find((p) => p.death?.n === s.night);
  if (!night.decisionActors[stepId] && holder) night.decisionActors[stepId] = holder.id;
  const actorPlayer = byId(s, night.decisionActors[stepId]);
  const drunkActor = actorPlayer?.role === "borracho";
  const actor = drunkActor
    ? `El Borracho (creyéndose ${ROLES[stepId]?.name ?? stepId})${actorPlayer.name ? ` (${actorPlayer.name})` : ""}`
    : roleMention(stepId, actorPlayer?.name);
  const actorIcon = drunkActor ? ROLES.borracho.icon : ROLES[stepId]?.icon;

  let text = null;
  if (stepId === "mayordomo" && target) text = `${actorIcon} ${actor} eligió como Amo ${target}.`;
  if (stepId === "envenenador" && target) text = `${actorIcon} ${actor} envenenó ${target}.`;
  if (stepId === "monje" && target) text = `${actorIcon} ${actor} protegió ${target}.`;
  if (stepId === "criador" && target) text = `${actorIcon} ${actor} eligió ${target}.`;
  if (stepId === "adivina" && a && b) text = `${actorIcon} ${actor} señaló ${a} y ${b}.`;
  if (stepId === "diablillo" && target) {
    text = `${actorIcon} ${actor} atacó ${target}${data.targetWasDead ? ", pero ya estaba muerto" : ""}.`;
  }
  if (["lavandera", "bibliotecario", "investigador"].includes(stepId)) {
    const role = ROLES[data.role];
    if (stepId === "bibliotecario" && data.none) text = `${actorIcon} ${actor} recibió la información de que hay 0 Forasteros.`;
    else if (a && b && role) {
      const playerWithRole = (id) => {
        const p = byId(s, id);
        return `${p.name} (${ROLES[p.role]?.name ?? "sin rol"})`;
      };
      text = `${actorIcon} ${drunkActor ? actor : roleMention(stepId)} vió la carta de ${role.name} y se le señaló a ${playerWithRole(data.p1)} y ${playerWithRole(data.p2)}.`;
    }
  }
  if (actorPlayer?.poisoned && stepId !== "mayordomo") text = null;

  night.decisionLogs ??= {};
  const id = night.decisionLogs[stepId];
  const entry = s.log.find((item) => item.id === id);
  if (!text) {
    if (entry) s.log = s.log.filter((item) => item.id !== id);
    delete night.decisionLogs[stepId];
  } else if (entry) {
    entry.text = text;
  } else {
    log(s, text);
    night.decisionLogs[stepId] = s.log[s.log.length - 1].id;
  }

  if (stepId === "criador" || stepId === "sepulturero") {
    const revealedPlayer = stepId === "criador" ? byId(s, data.target)
      : s.lastExecution?.day === s.night - 1 ? byId(s, s.lastExecution.id) : null;
    const selectedRole = !data.shownFor || data.shownFor === revealedPlayer?.id ? data.shownRole : null;
    const possibleRoles = registrationRoles(revealedPlayer, s.scriptId);
    const shownId = isImpaired(actorPlayer, s) ? selectedRole
      : possibleRoles ? (possibleRoles.includes(selectedRole) ? selectedRole : null) : revealedPlayer?.role;
    const shown = revealedPlayer && actorPlayer ? ROLES[shownId] : null;
    const subject = revealedPlayer ? `${revealedPlayer.name} (${ROLES[revealedPlayer.role]?.name ?? "sin rol"})` : null;
    const revealText = shown && subject
      ? `${actorIcon} ${actor} vio la carta de ${shown.icon} ${shown.name} ante ${stepId === "sepulturero" ? " " : ""}${subject}.`
      : null;
    night.revealLogs ??= {};
    const revealId = night.revealLogs[stepId];
    const revealEntry = s.log.find((item) => item.id === revealId);
    if (!revealText) {
      if (revealEntry) s.log = s.log.filter((item) => item.id !== revealId);
      delete night.revealLogs[stepId];
    } else if (revealEntry) {
      revealEntry.text = revealText;
    } else {
      night.revealLogs[stepId] = log(s, revealText);
    }
  }

  if (stepId === "diablillo") {
    const mayor = byId(s, data.target);
    const destination = playerMention(s, data.redirect);
    const redirectText = data.resolved && data.redirected && mayor?.role === "alcalde" && destination
      ? `${ROLES.alcalde.icon} ${roleMention("alcalde", mayor.name)} redirigió el ataque ${destination}.`
      : null;
    const redirectEntry = s.log.find((item) => item.id === night.redirectLogId);
    if (!redirectText) {
      if (redirectEntry) s.log = s.log.filter((item) => item.id !== night.redirectLogId);
      delete night.redirectLogId;
    } else if (redirectEntry) {
      redirectEntry.text = redirectText;
    } else {
      night.redirectLogId = log(s, redirectText);
    }
  }
}

function syncBmrDecision(s, stepId, data, actor) {
  if (s.scriptId !== "bad-moon-rising" || !actor) return;
  const picked = ["target", "p1", "p2", "p3", "c1", "c2", "c3"]
    .map((key) => data[key]).filter(Boolean).map((id) => byId(s, id))
    .filter(Boolean).map((player) => `${player.name} (${ROLES[player.role]?.name ?? "sin rol"})`);
  const night = s.nights[s.night];
  night.decisionLogs ??= {};
  const prior = night.decisionLogs[stepId];
  const entry = s.log.find((item) => item.id === prior);
  const roleId = stepId.startsWith("_lunatic_") ? "lunatic" : stepId;
  const role = ROLES[roleId];
  const text = picked.length && role
    ? `${role.icon} ${role.name} (${actor.name}) señaló a ${picked.join(" y ")}.`
    : null;
  if (entry && text) entry.text = text;
  else if (entry) {
    s.log = s.log.filter((item) => item.id !== prior);
    delete night.decisionLogs[stepId];
  } else if (text) night.decisionLogs[stepId] = log(s, text);
}

function recordPreparedPing(s) {
  const night = s.nights[s.night];
  const id = night?.stepId;
  const data = night?.data?.[id];
  if (["lavandera", "bibliotecario", "investigador"].includes(id) && data) {
    syncNightDecision(s, id, data, { role: true });
  }
  if (id === "sepulturero") recordSepultureroReveal(s, id);
}

function recordAutomaticNightChoice(s, stepId) {
  if (!s.isNight || !["chef", "empatica", "adivina", "chambermaid"].includes(stepId)) return;
  const night = s.nights[s.night];
  if (!night) return;
  for (const actor of holdersOf(s, stepId).filter(isAliveReally)) {
    const options = calculatedNightOptions(s, stepId, actor.id);
    const prior = night.infoChoices?.[stepId]?.[actor.id];
    if (options.length === 1) {
      night.infoChoices ??= {};
      night.infoChoices[stepId] ??= {};
      night.infoChoices[stepId][actor.id] = {
        value: options[0], options, calculated: calculatedNightValues(s, stepId, actor.id),
        role: actor.role, alignment: alignmentOf(actor), sober: !isImpaired(actor, s), status: actorStatus(actor, s), at: prior?.at ?? Date.now(),
      };
    } else if (prior && prior.options.join("|") !== options.join("|")) {
      delete night.infoChoices[stepId][actor.id];
    }
  }
}

// Guardar el cálculo mientras se muestra el paso, antes de que cambie la ronda.
function recordNightNumber(s, stepId) {
  recordAutomaticNightChoice(s, stepId);
  if (!s.isNight || !["chef", "empatica"].includes(stepId)) return;
  const night = s.nights[s.night];
  if (!night) return;
  const actors = holdersOf(s, stepId).filter(isAliveReally);
  if (!actors.length) return;
  night.infoResults ??= {};
  night.infoResults[stepId] = actors.map((p) => ({
    id: p.id, actionId: nightActionId(s, stepId, p), role: p.role, alignment: alignmentOf(p), sober: !isImpaired(p, s), status: actorStatus(p, s),
    numbers: stepId === "chef" ? chefResults(s) : empathResults(s, p.id),
    at: Date.now(),
  }));
}

function recordSepultureroReveal(s, stepId) {
  if (stepId !== "sepulturero" || !nightSteps(s, s.night).some((step) => step.id === stepId && step.active)) return;
  const night = s.nights[s.night];
  const actor = holdersOf(s, stepId).find((p) => p.alive);
  const executed = byId(s, s.lastExecution?.id);
  if (night && actor && executed) {
    nightActionId(s, stepId, actor);
    night.meta ??= {};
    const meta = night.meta[stepId] ??= { by: [actorSnapshot(s, actor)], picks: {}, at: Date.now() };
    meta.executed ??= targetSnapshot(executed);
    night.data[stepId] ??= {};
    night.data[stepId].sober ??= !isImpaired(actor, s);
  }
  recordRevealOptions(s, stepId);
  syncNightDecision(s, stepId, s.nights[s.night]?.data?.[stepId] ?? {}, { shownRole: true });
}

function recordRevealOptions(s, stepId) {
  if (!["criador", "sepulturero"].includes(stepId)) return;
  const night = s.nights?.[s.night];
  if (!night) return;
  const holders = holdersOf(s, stepId);
  const actor = stepId === "criador"
    ? holders.find((p) => p.death?.when === "noche" && p.death?.n === s.night) ?? holders.find((p) => p.alive)
    : holders.find((p) => p.alive);
  const subject = byId(s, stepId === "criador" ? night.data?.criador?.target : s.lastExecution?.id);
  const roles = revealRoleOptions(s, actor, subject);
  night.revealOptions ??= {};
  if (actor && subject) night.revealOptions[stepId] = {
    subjectId: subject.id, roles: [...(roles ?? [])],
    calculated: registrationRoles(subject, s.scriptId) ?? [subject.role],
  };
  else delete night.revealOptions[stepId];
}

function recordPreparedSelection(s, stepId) {
  if (!["lavandera", "bibliotecario", "investigador"].includes(stepId)) return;
  const night = s.nights[s.night];
  const data = night?.data?.[stepId];
  const actor = holdersOf(s, stepId).find((p) => p.alive);
  if (!data || !actor) return;
  nightActionId(s, stepId, actor);
  night.meta ??= {};
  const meta = night.meta[stepId] ??= { by: [actorSnapshot(s, actor)], picks: {}, at: Date.now() };
  data.sober ??= !isImpaired(actor, s);
  for (const key of ["p1", "p2"]) {
    const target = byId(s, data[key]);
    if (target && !meta.picks[key]) meta.picks[key] = targetSnapshot(target);
  }
}

function alert(s, tone, title, text, actions, surfaceTone, cancelAction) {
  s.alerts.push({ id: uid(), tone, title, text, actions, surfaceTone, cancelAction });
}

function recordPlayerChange(s, p, beforeRole, beforeAlignment, cause) {
  if (s.phase !== "game") return;
  const afterAlignment = alignmentOf(p);
  const roleChanged = beforeRole !== p.role;
  const alignmentChanged = beforeAlignment !== afterAlignment;
  if (!roleChanged && !alignmentChanged) return;
  (s.playerChangeLog ??= []).push({
    id: uid(), playerId: p.id, night: s.isNight, n: s.isNight ? s.night : s.day,
    kind: roleChanged && alignmentChanged ? "rol_y_alineacion" : roleChanged ? "rol" : "alineacion",
    fromRole: beforeRole, toRole: p.role, fromAlignment: beforeAlignment, toAlignment: afterAlignment, cause,
  });
}

function removeRoleChangeRecord(s, playerId, role, cause) {
  const log = s.playerChangeLog ?? [];
  const index = log.findLastIndex((entry) => entry.playerId === playerId && entry.toRole === role && entry.cause === cause);
  if (index >= 0) log.splice(index, 1);
}

function changePlayerRole(s, p, roleId, cause = "manual") {
  if (!p || p.role === roleId) return;
  const previousRole = p.role;
  const previousAlignment = alignmentOf(p);
  if (previousRole === "mayordomo") s.mayordomoTargetId = null;
  clearRoleEffects(s, p);
  p.role = roleId;
  p.roleInstance = uid();
  p.spent = false;
  p.fakeDead = false;
  p.drunk = [];
  recordPlayerChange(s, p, previousRole, previousAlignment, cause);
  if (s.scriptId === "bad-moon-rising" && s.phase === "game" && s.isNight && ["grandmother", "godfather", "lunatic"].includes(roleId)) {
    (s.nights[s.night].revivedRoles ??= []).push({ playerId: p.id, roleId });
  }
  if (s.phase !== "game" || !previousRole || !roleId) return;
  const currentStep = s.nights?.[s.night]?.stepId;
  const afterStepId = s.isNight ? (currentStep ?? "_dusk") : "_dusk";
  s.roleChanges ??= [];
  if (!s.isNight) {
    const pending = s.roleChanges.find((c) => c.playerId === p.id && c.night === s.day + 1 && c.afterStepId === "_dusk");
    if (pending) {
      pending.roleId = roleId;
      return;
    }
  }
  s.roleChanges.push({
    id: uid(), playerId: p.id, roleId, previousRole,
    night: s.isNight ? s.night : s.day + 1,
    afterStepId, at: Date.now(), cause,
  });
}

function queueAlignmentChange(s, player, previousAlignment, cause = "manual") {
  if (s.phase !== "game") return;
  recordPlayerChange(s, player, player.role, previousAlignment, cause);
  const night = s.isNight ? s.night : s.day + 1;
  const afterStepId = s.isNight ? (s.nights?.[s.night]?.stepId ?? "_dusk") : "_dusk";
  s.alignmentChanges ??= [];
  const pending = s.alignmentChanges.find((change) => change.playerId === player.id && change.night === night && change.afterStepId === "_dusk");
  if (pending) pending.alignment = alignmentOf(player);
  else s.alignmentChanges.push({ id: uid(), playerId: player.id, alignment: alignmentOf(player), night, afterStepId });
}

const CAUSES = {
  ejecucion: "ejecutado",
  demonio: "asesinado por el Demonio",
  cazador: "abatido por el Cazador",
  virgen: "ejecutado por la habilidad de la Virgen",
  starpass: "se mató a sí mismo (Diablillo)",
  manual: "marcado manualmente como muerto",
  asesino: "asesinado por el Asesino",
  padrino: "asesinado por el Padrino",
  chismoso: "muerto por el Chismoso",
  apostador: "perdió su apuesta (Apostador)",
  hijoLuna: "elegido por la Hija de la Luna",
  hojalatero: "murió (Tinker)",
  abuela: "murió junto a su nieto (Abuela)",
};

function kill(s, id, cause = "manual") {
  const p = byId(s, id);
  if (!p || (!p.alive && !(s.scriptId === "bad-moon-rising" && p.fakeDead))) return;
  const roleAtDeath = p.role;
  const roleTypeAtDeath = ROLES[roleAtDeath]?.team ?? null;
  const alignmentAtDeath = alignmentOf(p);
  const previousLogIds = new Set(s.log.map((entry) => entry.id));
  const aliveBefore = alivePlayers(s).length;
  p.alive = false;
  p.fakeDead = false;
  if (p.role === "mayordomo") s.mayordomoTargetId = null;
  const when = s.isNight ? "noche" : "dia";
  const round = s.isNight ? s.night : s.day;
  const eventId = uid();
  const deathEvent = {
    id: eventId,
    playerId: p.id,
    playerName: p.name,
    roleId: roleAtDeath,
    roleType: roleTypeAtDeath,
    roleName: ROLES[roleAtDeath]?.name ?? "sin rol",
    alignment: alignmentAtDeath,
    causeCode: cause,
    cause: CAUSES[cause] ?? cause,
    phase: when,
    round,
    night: when === "noche" ? round : null,
    day: when === "dia" ? round : null,
    recordedAt: Date.now(),
  };
  s.deathEvents ??= [];
  s.deathEvents.push(deathEvent);
  p.death = { when, n: round, cause, eventId };
  log(s, `💀 ${deathEvent.playerName} (${deathEvent.roleName}) — ${deathEvent.cause}`);

  if (cause === "ejecucion" || cause === "virgen") s.lastExecution = { id, day: s.day };

  clearRoleEffects(s, p);

  if (p.role === "diablillo" && cause !== "starpass") {
    const sw = s.players.find((x) => x.alive && x.role === "mujer");
    if (sw && aliveBefore >= 5) {
      if (sw.poisoned) {
        alert(s, "warning", "¡La Mujer Escarlata está envenenada!", `La Mujer Escarlata (${sw.name}) está envenenada: NO se convierte en el nuevo Demonio.`);
      } else {
        sw.formerRole = "mujer";
        changePlayerRole(s, sw, "diablillo", "mujer");
        if (!s.isNight) s.pendingNewDemon = sw.id;
        log(s, `💋 ${sw.name} (Mujer Escarlata) es el nuevo Diablillo.`);
        alert(
          s,
          "info",
          "La Mujer Escarlata es el nuevo Demonio",
          `${sw.name} (Mujer Escarlata) se convierte en Diablillo y la partida continúa.` +
          (s.isNight ? " Se le avisará del cambio de rol en la fase Cambio de Rol." : "\nSe le avisará del cambio de rol la próxima noche."),
        );
      }
    }
  }

  if (p.role === "santo" && (cause === "ejecucion" || cause === "virgen")) {
    if (isImpaired(p)) {
      alert(s, "warning", "El Santo es ejecutado… ¡pero está envenenado!", `El Santo (${p.name}) está envenenado: al ser ejecutado muere, y la partida continúa.`);
    } else {
      s.winner = { team: "mal", reason: `El Santo (${p.name}) fue ejecutado.` };
    }
  }
  if (s.scriptId === "bad-moon-rising") afterDeathBmr(s, p, cause);
  p.death.logIds = s.log.filter((entry) => !previousLogIds.has(entry.id)).map((entry) => entry.id);
}

// Guardar la identidad del ejecutado antes de aplicar cualquier efecto.
function recordExecution(s, p, cause, effect, noDeathCause = "") {
  const entry = {
    id: p.id, day: s.day, effect, role: p.role, roleType: ROLES[p.role]?.team ?? null,
    alignment: alignmentOf(p), cause, noDeathCause, at: Date.now(),
  };
  (s.executions ??= []).push(entry);
  return entry;
}

function executeByVirgin(s, id) {
  const p = byId(s, id);
  if (!p || !isAliveReally(p)) return;
  recordExecution(s, p, "virgen", "kill");
  kill(s, id, "virgen");
}

function removeLastExecution(s, id, day) {
  const entries = s.executions ?? [];
  const index = entries.findLastIndex((entry) => entry.id === id && entry.day === day);
  if (index >= 0) entries.splice(index, 1);
}

function afterDeathBmr(s, p, cause) {
  if (cause === "demonio" && s.grandchild === p.id) {
    for (const gm of holdersOf(s, "grandmother").filter((player) => player.alive && !isImpaired(player, s))) {
      const outcome = deathCheck(s, gm.id, "abuela");
      applyBmrDeath(s, gm.id, "abuela", outcome.effect);
    }
  }
  if (cause === "ejecucion" && teamOf(p) === "minion") {
    const minstrel = holdersOf(s, "minstrel").find((player) => player.alive && !isImpaired(player, s));
    if (minstrel) s.minstrel = { until: s.day + 2, by: minstrel.id, day: s.day };
  }
  if (cause === "ejecucion" && isDemon(p) && !s.mastermind) {
    const mastermind = holdersOf(s, "mastermind").find((player) => player.alive && !isImpaired(player, s));
    if (mastermind && !s.players.some((player) => player.id !== p.id && isDemon(player) && isAliveReally(player))) {
      s.mastermind = { day: s.day, by: mastermind.id };
    }
  }
  if (p.role === "moonchild") s.moonchild = { id: p.id, target: null, good: null, day: null };
}

function applyBmrDeath(s, id, cause, effect) {
  const p = byId(s, id);
  if (!p) return;
  if (effect === "kill") return kill(s, id, cause);
  if (effect === "fool") {
    p.spent = true;
    log(s, `🃏 ${p.name} (Bufón) no muere y pierde su habilidad.`);
  } else if (effect === "zombuul") {
    const eventId = uid();
    const roleAtDeath = p.role;
    const roleTypeAtDeath = ROLES[roleAtDeath]?.team ?? null;
    const alignmentAtDeath = alignmentOf(p);
    p.alive = false;
    p.fakeDead = true;
    p.spent = true;
    p.death = { when: s.isNight ? "noche" : "dia", n: s.isNight ? s.night : s.day, cause, fake: true, eventId };
    s.deathEvents.push({ id: eventId, playerId: p.id, playerName: p.name, roleId: roleAtDeath, roleType: roleTypeAtDeath,
      roleName: ROLES[roleAtDeath]?.name, alignment: alignmentAtDeath, causeCode: cause,
      cause: CAUSES[cause] ?? cause, phase: s.isNight ? "noche" : "dia",
      round: s.isNight ? s.night : s.day, recordedAt: Date.now(), fake: true });
    log(s, `🧟 ${p.name} (Zombuul) «muere»: sigue vivo y cuenta como muerto.`);
  } else {
    log(s, `🛡️ ${p.name} no muere.`);
  }
}

function recordRevival(s, p, death, cause) {
  const revived = { night: s.isNight, n: s.isNight ? s.night : s.day, at: Date.now() };
  if (death) death.revived = revived;
  (s.resurrectionEvents ??= []).push({
    id: uid(), playerId: p.id, deathId: death?.id ?? null, ...revived,
    role: p.role, roleType: ROLES[p.role]?.team ?? null, alignment: alignmentOf(p), cause,
  });
}

function reviveBmr(s, id, message, cause = "manual") {
  const p = byId(s, id);
  if (!p || isAliveReally(p)) return;
  const event = (s.deathEvents ?? []).find((death) => death.id === p.death?.eventId);
  clearRoleEffects(s, p);
  p.alive = true;
  p.fakeDead = false;
  p.death = null;
  p.spent = false;
  p.roleInstance = uid();
  p.drunk = [];
  p.poisoned = false;
  p.poisonedBy = null;
  recordRevival(s, p, event, cause);
  if (s.isNight && ["grandmother", "godfather", "lunatic"].includes(p.role)) {
    (s.nights[s.night].revivedRoles ??= []).push({ playerId: p.id, roleId: p.role });
  }
  if (message) log(s, message);
}

function removeLogs(s, ids = []) {
  const removed = new Set(ids);
  s.log = s.log.filter((entry) => !removed.has(entry.id));
}

function removeDeathEvent(s, player) {
  if (!player?.death?.eventId) return;
  s.deathEvents = (s.deathEvents ?? []).filter((event) => event.id !== player.death.eventId);
}

function bmrUndoPoint(s) {
  return { players: structuredClone(s.players), deathIds: new Set((s.deathEvents ?? []).map((event) => event.id)),
    revivalIds: new Set((s.resurrectionEvents ?? []).map((event) => event.id)),
    changeIds: new Set((s.playerChangeLog ?? []).map((entry) => entry.id)),
    logIds: new Set(s.log.map((entry) => entry.id)), grandchild: s.grandchild,
    minstrel: structuredClone(s.minstrel), mastermind: structuredClone(s.mastermind),
    moonchild: structuredClone(s.moonchild), pukkaTarget: s.pukkaTarget,
    lastExecution: s.lastExecution ? structuredClone({ ...s.lastExecution, undo: undefined }) : null,
    executions: structuredClone(s.executions) };
}

function bmrUndoChanges(s, before) {
  return {
    players: before.players.filter((player, index) => JSON.stringify(player) !== JSON.stringify(s.players[index])),
    deathIds: (s.deathEvents ?? []).filter((event) => !before.deathIds.has(event.id)).map((event) => event.id),
    revivalIds: (s.resurrectionEvents ?? []).filter((event) => !before.revivalIds.has(event.id)).map((event) => event.id),
    changeIds: (s.playerChangeLog ?? []).filter((entry) => !before.changeIds.has(entry.id)).map((entry) => entry.id),
    logIds: s.log.filter((entry) => !before.logIds.has(entry.id)).map((entry) => entry.id),
    grandchild: before.grandchild, minstrel: before.minstrel, mastermind: before.mastermind,
    moonchild: before.moonchild, pukkaTarget: before.pukkaTarget,
    lastExecution: before.lastExecution, executions: before.executions,
  };
}

function restoreBmrUndo(s, undo) {
  if (!undo) return;
  for (const player of undo.players) {
    const index = s.players.findIndex((current) => current.id === player.id);
    if (index >= 0) s.players[index] = player;
  }
  const deathIds = new Set(undo.deathIds);
  const revivalIds = new Set(undo.revivalIds ?? []);
  const undoneRevivals = (s.resurrectionEvents ?? []).filter((event) => revivalIds.has(event.id));
  for (const revival of undoneRevivals) {
    const death = (s.deathEvents ?? []).find((event) => event.id === revival.deathId);
    if (death) delete death.revived;
  }
  s.resurrectionEvents = (s.resurrectionEvents ?? []).filter((event) => !revivalIds.has(event.id));
  const logIds = new Set(undo.logIds);
  const changeIds = new Set(undo.changeIds ?? []);
  s.playerChangeLog = (s.playerChangeLog ?? []).filter((entry) => !changeIds.has(entry.id));
  s.deathEvents = (s.deathEvents ?? []).filter((event) => !deathIds.has(event.id));
  s.log = s.log.filter((entry) => !logIds.has(entry.id));
  s.grandchild = undo.grandchild;
  s.minstrel = undo.minstrel;
  s.mastermind = undo.mastermind;
  s.moonchild = undo.moonchild;
  s.pukkaTarget = undo.pukkaTarget;
  s.lastExecution = undo.lastExecution;
  s.executions = undo.executions;
  s.winner = null;
}

function deathLogIds(s, player) {
  if (player?.death?.logIds) return player.death.logIds;
  if (!player?.death) return [];
  const entry = [...s.log].reverse().find((item) => item.text.startsWith(`💀 ${player.name} (`) && item.text.endsWith(`— ${CAUSES[player.death.cause] ?? player.death.cause}`));
  return entry ? [entry.id] : [];
}


function clearRoleEffects(s, p) {
  if (!p) return;

  for (const player of s.players) {
    player.drunk = (player.drunk ?? []).filter((effect) => effect.by !== p.id);
  }
  if (p.role === "pukka" && s.pukkaTarget) {
    const target = byId(s, s.pukkaTarget);
    if (target) { target.poisoned = false; target.poisonedBy = null; }
    s.pukkaTarget = null;
  }
  if (p.role === "grandmother") s.grandchild = null;
  if (p.role === "minstrel" && s.minstrel?.by === p.id) s.minstrel = null;
  if (p.role === "po") s.poCharged = false;
  if (p.role === "lunatic") s.lunaticPoCharged = false;
  if (p.role === "gossip") s.gossipTrue = null;
  if (p.role === "moonchild" && s.moonchild?.id === p.id) s.moonchild = null;
  if (p.role === "mastermind" && s.mastermind?.by === p.id) s.mastermind = null;

  // El veneno pertenece al jugador que lo aplicó, incluso si luego cambia de rol.
  if (s.poisonerId === p.id) {
    const target = byId(s, s.poisonTarget);
    if (target) target.poisoned = false;
    s.poisonTarget = null;
    s.poisonerId = null;
  }

  const clearEffects = {
    monje: () => {
      const monkData = s.nights?.[s.night]?.data?.monje;
      if (!monkData?.target) return;

      monkData.target = null;
    },
  };

  clearEffects[p.role]?.();
}


// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function reduceState(state, action) {
  const currentNight = state.nights?.[state.night];
  const currentStep = currentNight?.stepId;
  const movingForward = action.type === "START_DAY" || action.type === "NIGHT_NEXT_ACTIVE" ||
    (action.type === "NIGHT_GOTO" && action.step > (currentNight?.step ?? 0));
  if (movingForward && hasPendingNightChoice(state, currentStep)) return state;
  if (state.isNight && action.type === "NIGHT_GOTO" && action.step > (currentNight?.step ?? 0)) {
    const crossed = nightSteps(state, state.night).slice(currentNight?.step ?? 0, action.step);
    if (crossed.some((step) => step.active && hasPendingNightChoice(state, step.id))) return state;
  }
  if (["NIGHT_GOTO", "NIGHT_NEXT_ACTIVE", "START_DAY", "START_NIGHT", "RESUME_NIGHT", "RESUME_DAY", "TIMER_START"].includes(action.type) && winCheck(state)) {
    return state;
  }
  if (action.type === "HYDRATE") return action.state;
  const s = structuredClone(state);
  const leavingStepId = action.type === "NIGHT_NEXT_ACTIVE" ? action.fromId : currentStep;
  const advancesNightStep = state.isNight && (
    action.type === "START_DAY" || action.type === "NIGHT_NEXT_ACTIVE" ||
    (action.type === "NIGHT_GOTO" && action.step > (currentNight?.step ?? 0))
  );
  if (advancesNightStep && leavingStepId) {
    const priorGoon = s.nights?.[s.night]?.goon;
    const goonChosen = commitNightStep(s, leavingStepId);
    s._statusTransitionAction = { type: "NIGHT_COMMIT_STEP", stepId: leavingStepId, goonChosen: goonChosen && !priorGoon };
  }

  switch (action.type) {
    // ----- Ronda -----
    case "ADD_PLAYERS": {
      for (const name of action.names) {
        const n = name.trim();
        if (n) s.players.push(newPlayer(n));
      }
      return s;
    }
    case "REMOVE_PLAYER":
      s.players = s.players.filter((p) => p.id !== action.id);
      return s;
    case "RENAME": {
      const p = byId(s, action.id);
      if (p) p.name = action.name;
      return s;
    }
    case "MOVE_PLAYER": {
      const from = s.players.findIndex((p) => p.id === action.fromId);
      const to = s.players.findIndex((p) => p.id === action.toId);
      if (from < 0 || to < 0 || from === to) return state;
      if (action.mode === "insert") {
        const [p] = s.players.splice(from, 1);
        s.players.splice(to, 0, p);
      } else {
        [s.players[from], s.players[to]] = [s.players[to], s.players[from]];
      }
      return s;
    }
    case "ROTATE_SEATS": {
      if (s.players.length) s.players.unshift(s.players.pop());
      return s;
    }

    // ----- Setup genérico -----
    case "SELECT_SCRIPT": {
      const id = enabledScriptId(action.id);
      if (s.phase !== "roles" || id !== action.id || id === s.scriptId) return state;
      const allowed = new Set(scriptRoles(id));
      s.scriptId = id;
      s.lastSetupScriptId = id;
      s.bag = s.bag.filter((role) => allowed.has(role));
      if (!s.bag.includes("borracho")) s.drunkToken = null;
      s.lunaticRole = null;
      s.godfatherShift = null;
      s.redHerring = null;
      s.redHerringPlayer = null;
      s.grandchildRole = null;
      s.grandchild = null;
      s.demonBluffs = [];
      s.minionBluffs = [];
      s.minionBluffMode = "shared";
      s.minionBluffsByRole = {};
      s.firstNightPrep = {};
      s.players.forEach((p) => { p.role = null; p.drunkAs = null; });
      s.assignIndex = 0;
      return s;
    }
    case "SET":
      if (action.key === "moonchild" && !action.value?.target) removeDayAction(s, s.moonchild?.dayActionId);
      s[action.key] = action.value;
      return s;
    case "ADVANCE_SETUP":
      if (s.phase !== "roles" || s.setupStep !== "bag") return state;
      s.lastSetupScriptId = enabledScriptId(s.scriptId);
      s.setupStep = "extras";
      return s;
    case "SET_LUNATIC_ROLE": {
      const roleId = action.roleId || null;
      if (s.phase !== "roles" || (roleId && !s.bag.includes("lunatic"))) return state;
      if (roleId && (ROLES[roleId]?.team !== "demonio" || !scriptRoles(s.scriptId).includes(roleId))) return state;
      s.lunaticRole = roleId;
      for (const player of s.players) if (player.role === "lunatic") player.drunkAs = roleId;
      return s;
    }
    case "SET_GODFATHER_SHIFT": {
      if (s.phase !== "roles" || !s.bag.includes("godfather") || ![-1, 1].includes(action.shift)) return state;
      s.godfatherShift = action.shift;
      return s;
    }
    case "SET_GAME_DETAIL":
      if (!["moderator", "location"].includes(action.field)) return state;
      s[`${action.field}Option`] = action.option;
      s[action.field] = action.option === "Otro" ? "" : action.option;
      return s;
    case "EXCLUDE_FROM_HISTORY":
      if (s.phase !== "end") return state;
      s.historyExcluded = true;
      return s;

    case "BAG_TOGGLE": {
      if (!scriptRoles(s.scriptId).includes(action.roleId)) return state;
      const i = s.bag.indexOf(action.roleId);
      if (i >= 0) {
        s.bag.splice(i, 1);
        if (action.roleId === "borracho") s.drunkToken = null;
        if (action.roleId === "lunatic") s.lunaticRole = null;
        if (action.roleId === "godfather") s.godfatherShift = null;
      } else {
        s.bag.push(action.roleId);
        if (action.roleId === s.drunkToken) s.drunkToken = null;
      }
      return s;
    }

    case "LOAD_SETUP": {
      const allowed = new Set(scriptRoles(s.scriptId));
      if (![...action.roles, action.drunkAs].filter(Boolean).every((role) => allowed.has(role))) return state;
      s.bag = [...action.roles];
      s.drunkToken = action.drunkAs ?? null;
      s.lunaticRole = action.lunaticAs ?? null;
      s.godfatherShift = null;
      s.redHerring = null;
      s.demonBluffs = [];
      s.minionBluffs = [];
      s.minionBluffsByRole = {};
      s.minionBluffMode = "shared";
      s.firstNightPrep = {};
      return s;
    }

    case "ASSIGN": {
      for (const p of s.players) {
        if (p.role === action.roleId) {
          p.role = null;
          p.drunkAs = null;
        }
      }
      const p = byId(s, action.playerId);
      p.role = action.roleId;
      p.drunkAs = action.roleId === "borracho" ? s.drunkToken
        : action.roleId === "lunatic" ? s.lunaticRole : null;
      const idx = s.players.findIndex((x) => x.id === action.playerId);
      const n = s.players.length;
      let next = null;
      for (let k = 1; k <= n; k++) {
        const j = (idx + k) % n;
        if (!s.players[j].role) {
          next = j;
          break;
        }
      }
      s.assignIndex = next;
      return s;
    }
    case "UNASSIGN": {
      const p = byId(s, action.playerId);
      if (p) {
        p.role = null;
        p.drunkAs = null;
      }
      return s;
    }
    case "AUTO_ASSIGN": {
      const used = new Set(s.players.map((p) => p.role).filter(Boolean));
      const left = shuffle(s.bag.filter((r) => !used.has(r)));
      for (const p of s.players) {
        if (!p.role && left.length) {
          p.role = left.pop();
          p.drunkAs = p.role === "borracho" ? s.drunkToken
            : p.role === "lunatic" ? s.lunaticRole : null;
        }
      }
      if (s.players.every((p) => p.role)) s.assignIndex = null;
      return s;
    }

    case "START_GAME": {
      if (s.bag.includes("lunatic") &&
        (!s.lunaticRole || ROLES[s.lunaticRole]?.team !== "demonio" || !scriptRoles(s.scriptId).includes(s.lunaticRole))) return state;
      s.lastPlayedScriptId = s.scriptId;
      s.phase = "game";
      s.isNight = true;
      s.night = 1;
      s.day = 0;
      s.startedAt = Date.now();
      s.gameId = createGameId(s.startedAt, [...loadHistory().map((game) => game.id), s.gameId]);
      s.endedAt = null;
      s.result = null;
      s.phaseLog = [{ night: true, n: 1, at: s.startedAt, ...phaseStartSnapshot(s) }];
      s.playerChangeLog = [];
      s.resurrectionEvents = [];
      s.executions = [];
      s.dayActionLog = [];
      s.nextActionNumber = 1;
      for (const p of s.players) {
        p.startRole = p.role;
        p.startDrunkAs = p.drunkAs;
        p.startAlignment = alignmentOf(p);
      }
      s.grandchild = s.players.find((p) => p.role === s.grandchildRole)?.id ?? null;
      s.nights = { 1: { step: 0, data: firstNightData(s), lifeStart: lifeSnapshot(s.players) } };
      s.log = [];
      log(s, `🎲 Comienza la partida con ${s.players.length} jugadores.`);
        log(s, "🌙 Noche 1: Anochecer");
      return s;
    }

    // ----- Noche -----
    case "NIGHT_GOTO":
      if (s.nights[s.night]?.stepId !== action.stepId) {
        recordBlockedPukka(s, s.nights[s.night]?.stepId);
        recordNightNumber(s, s.nights[s.night]?.stepId);
        recordPreparedPing(s);
      }
      s.nights[s.night] ??= { step: 0, data: {} };
      if (s.scriptId === "bad-moon-rising") {
        const steps = nightSteps(state, s.night);
        const from = Math.max(0, steps.findIndex((step) => step.id === s.nights[s.night].stepId));
        const to = Math.min(action.step, steps.length);
        recordNightWakeMetrics(s, state, s.night, from, to, steps);
        const woke = s.nights[s.night].woke ??= {};
        for (let index = from; index < to; index++) {
          const step = steps[index];
          if (step?.active && step.role && !BMR_NON_WAKING.has(step.role) &&
            !(isDemon({ role: step.role }) && s.nights[s.night].data.exorcist?.target === step.holders?.[0])) {
            woke[step.id] = step.holders.filter((id) => isAliveReally(byId(state, id)));
          }
        }
      } else {
        const steps = nightSteps(state, s.night);
        const from = Math.max(0, steps.findIndex((step) => step.id === s.nights[s.night].stepId));
        const to = Math.min(action.step, steps.length);
        recordNightWakeMetrics(s, state, s.night, from, to, steps);
      }
      s.nights[s.night].step = action.step;
      s.nights[s.night].stepId = action.stepId ?? null;
      recordNightStatusCheck(s, action.stepId);
      recordPreparedSelection(s, action.stepId);
      recordSepultureroReveal(s, action.stepId);
      recordNightNumber(s, action.stepId);
      if (action.stepId === "_dawn") {
        s.nights[s.night].lifeEnd = lifeSnapshot(s.players);
      }
      return s;
    case "NIGHT_NEXT_ACTIVE": {
      const steps = nightSteps(s, s.night);
      const index = steps.findIndex((step) => step.id === action.fromId);
      const next = steps.findIndex((step, i) => i > index && step.active);
      if (index < 0 || next < 0) return state;
      recordBlockedPukka(s, action.fromId);
      recordNightNumber(s, action.fromId);
      recordPreparedPing(s);
      s.nights[s.night] ??= { step: 0, data: {} };
      if (s.scriptId === "bad-moon-rising") {
        const leaving = steps[index];
        recordNightWakeMetrics(s, state, s.night, index, next, steps);
        if (leaving?.active && leaving.role && !BMR_NON_WAKING.has(leaving.role) &&
          !(isDemon({ role: leaving.role }) && s.nights[s.night].data.exorcist?.target === leaving.holders?.[0])) {
          const woke = s.nights[s.night].woke ??= {};
          woke[leaving.id] = leaving.holders.filter((id) => isAliveReally(byId(s, id)));
        }
      } else {
        recordNightWakeMetrics(s, state, s.night, index, next, steps);
      }
      s.nights[s.night].step = next;
      s.nights[s.night].stepId = steps[next].id;
      recordNightStatusCheck(s, steps[next].id);
      recordPreparedSelection(s, steps[next].id);
      recordSepultureroReveal(s, steps[next].id);
      recordNightNumber(s, steps[next].id);
      if (steps[next].id === "_dawn") s.nights[s.night].lifeEnd = lifeSnapshot(s.players);
      return s;
    }
    case "NIGHT_BEGIN_ACTION": {
      if (!s.isNight) return state;
      const actor = byId(s, action.actorId);
      const night = s.nights[s.night];
      if (!actor || !night) return state;
      // La primera elección congela el estado antes de aplicar veneno o embriaguez.
      const alreadyRecorded = !!night.actionIds?.[action.stepId]?.[actor.id];
      nightActionId(s, action.stepId, actor);
      night.meta ??= {};
      if (!alreadyRecorded) {
        const meta = night.meta[action.stepId] ??= { picks: {}, at: Date.now() };
        meta.by = [actorSnapshot(s, actor)];
        night.data[action.stepId] ??= {};
        night.data[action.stepId].sober ??= !isImpaired(actor, s);
      }
      const target = byId(s, action.targetId);
      if (action.stepId === "pukka" && target) snapshotPukkaChoice(s, actor, target);
      if (target && /^(target|p\d|m\d|c\d)$/.test(action.slot ?? "")) {
        const meta = night.meta[action.stepId] ??= { by: [actorSnapshot(s, actor)], picks: {}, at: Date.now() };
        meta.picks ??= {};
        if (meta.picks[action.slot]?.id !== target.id) meta.picks[action.slot] = targetSnapshot(target);
      }
      return s;
    }
    case "NIGHT_INFO_CHOICE": {
      const { stepId, actorId, value } = action;
      const night = s.nights[s.night];
      const actor = byId(s, actorId);
      if (!s.isNight || night?.stepId !== stepId || !actor || !isAliveReally(actor) ||
        !holdersOf(s, stepId).some((p) => p.id === actorId)) return state;
      const options = calculatedNightOptions(s, stepId, actorId);
      if (!options.includes(value)) return state;
      night.infoChoices ??= {};
      night.infoChoices[stepId] ??= {};
      nightActionId(s, stepId, actor);
      night.infoChoices[stepId][actorId] = { value, options, calculated: calculatedNightValues(s, stepId, actorId), role: actor.role, alignment: alignmentOf(actor), sober: !isImpaired(actor, s), status: actorStatus(actor, s), at: Date.now() };
      return s;
    }
    case "NIGHT_DATA": {
      if (action.stepId === "mayordomo" && "target" in action.patch) {
        const target = byId(s, action.patch.target);
        if (!target || holdersOf(s, "mayordomo").some((p) => p.id === target.id)) return state;
      }
      s.nights[s.night] ??= { step: 0, data: {} };
      const d = s.nights[s.night].data;
      const previousTarget = d[action.stepId]?.target;
      if (action.stepId === "adivina" && ["p1", "p2"].some((key) => key in action.patch && action.patch[key] !== d.adivina?.[key])) {
        delete s.nights[s.night].infoChoices?.adivina;
      }
      if (action.stepId === "chambermaid" && ["p1", "p2"].some((key) => key in action.patch && action.patch[key] !== d.chambermaid?.[key])) {
        delete s.nights[s.night].infoChoices?.chambermaid;
      }
      d[action.stepId] = { ...(d[action.stepId] ?? {}), ...action.patch };
      if (action.stepId === "_lunatic_po" && action.patch.c1) {
        if (!("wasCharged" in d[action.stepId])) d[action.stepId].wasCharged = !!s.lunaticPoCharged;
        s.lunaticPoCharged = false;
      }
      const night = s.nights[s.night];
      night.meta ??= {};
      const stepHolders = nightSteps(s, s.night).find((step) => step.id === action.stepId)?.holders ?? [];
      const actors = stepHolders.map((id) => byId(s, id)).filter(Boolean);
      const actor = actors.find((p) => p.alive) ?? actors[0];
      if (action.stepId === "pukka" && action.patch.target && actor) {
        snapshotPukkaChoice(s, actor, byId(s, action.patch.target));
      }
      if (actor && action.patch.regurgitated) nightActionId(s, "shabaloth:regurgita", actor);
      if (actor && Object.keys(action.patch).some((key) => /^(target|p\d|m\d|c\d|role|none|mode|guess)$/.test(key) && action.patch[key] != null)) {
        nightActionId(s, action.stepId, actor);
      }
      const meta = night.meta[action.stepId] ??= { by: actor ? [actorSnapshot(s, actor)] : [], picks: {}, at: Date.now() };
      if (actor && d[action.stepId].sober == null) d[action.stepId].sober = !isImpaired(actor, s);
      for (const [key, id] of Object.entries(action.patch)) {
        if (!/^(target|p\d|m\d|c\d)$/.test(key)) continue;
        const target = byId(s, id);
        if (target && meta.picks[key]?.id !== id) meta.picks[key] = targetSnapshot(target);
        else if (!target) delete meta.picks[key];
      }
      if (action.stepId === "mayordomo" && "target" in action.patch) s.mayordomoTargetId = action.patch.target;
      if (action.stepId === "diablillo" && "target" in action.patch && action.patch.target !== previousTarget) {
        const target = byId(s, action.patch.target);
        d[action.stepId].targetWasDead = !!target && !target.alive;
      }
      if (["criador", "sepulturero"].includes(action.stepId)) recordRevealOptions(s, action.stepId);
      if (["adivina", "chambermaid"].includes(action.stepId)) recordAutomaticNightChoice(s, action.stepId);
      return s;
    }

    case "POISON": {
      if (s.poisonTarget && s.poisonTarget !== action.targetId) {
        const prev = byId(s, s.poisonTarget);
        if (prev) prev.poisoned = false;
      }

      const poisoner = s.players.find(
        (p) => p.alive && p.role === "envenenador"
      );

      s.poisonTarget = action.targetId ?? null;
      s.poisonerId = poisoner?.id ?? null;

      const t = byId(s, action.targetId);
      if (t) {
        t.poisoned = true;
      }
      return s;
    }

    case "KILL":
      kill(s, action.id, action.cause);
      return s;

    // ----- Bad Moon Rising -----
    case "RESOLVE_DEATH": {
      if (s.scriptId !== "bad-moon-rising") return state;
      const { id, cause, effect, stepId, key = "target", after = {} } = action;
      const target = byId(s, id);
      if (!target) return state;
      if (stepId && s.isNight) {
        const actor = stepId === "moonchild" ? byId(s, s.moonchild?.id)
          : stepId === "tinker" ? target
            : holdersOf(s, stepId).find((p) => p.alive) ?? holdersOf(s, stepId)[0];
        rememberNightAction(s, stepId, actor);
        if (stepId === "pukka" && key === "prev") snapshotPukkaResolution(s, actor, target, effect);
      }
      const before = bmrUndoPoint(s);
      const dayActionId = !s.isNight && cause === "hojalatero"
        ? recordDayAction(s, "tinker", target, target, { choice: "propio", result: effect === "kill" ? "muere" : "no muere" })
        : null;
      applyBmrDeath(s, id, cause, effect);
      if (after.spend) {
        const spent = byId(s, after.spend);
        if (spent) spent.spent = true;
      }
      if (after.unpoison) {
        const previous = byId(s, after.unpoison);
        if (previous) { previous.poisoned = false; previous.poisonedBy = null; }
        if (after.clearPukka && s.pukkaTarget === after.unpoison) s.pukkaTarget = null;
      }
      if (after.clearMoonchild) s.moonchild = null;
      if (stepId) {
        s.nights[s.night] ??= { step: 0, data: {} };
        const d = s.nights[s.night].data[stepId] ??= {};
        d[`res_${key}`] = { id, effect, text: action.text ?? null, undo: bmrUndoChanges(s, before) };
      } else {
        s.bmrLocalUndo = { id, effect, dayActionId, undo: bmrUndoChanges(s, before) };
      }
      return s;
    }
    case "UNDO_DEATH": {
      if (s.scriptId !== "bad-moon-rising") return state;
      const target = byId(s, action.id);
      if (!target) return state;
      const saved = action.stepId ? s.nights?.[s.night]?.data?.[action.stepId]?.[`res_${action.key}`]
        : s.bmrLocalUndo;
      if (saved?.undo) {
        removeDayAction(s, saved.dayActionId);
        restoreBmrUndo(s, saved.undo);
        if (action.stepId) delete s.nights?.[s.night]?.data?.[action.stepId]?.[`res_${action.key}`];
        if (action.stepId === "pukka" && action.key === "prev") {
          delete s.nights[s.night].pukkaResolution;
          delete s.nights[s.night].actionIds?.["pukka:resolution"];
        }
        else s.bmrLocalUndo = null;
        return s;
      }
      if (action.effect === "kill" && !target.alive) {
        removeLogs(s, deathLogIds(s, target));
        removeDeathEvent(s, target);
        target.alive = true;
        target.death = null;
      } else if (action.effect === "fool") target.spent = false;
      else if (action.effect === "zombuul") {
        target.alive = true;
        target.fakeDead = false;
        target.spent = false;
        target.death = null;
      }
      if (action.stepId) delete s.nights?.[s.night]?.data?.[action.stepId]?.[`res_${action.key}`];
      return s;
    }
    case "REVIVE":
      if (s.scriptId !== "bad-moon-rising") return state;
      if (s.isNight && action.cause === "shabaloth") {
        const night = s.nights[s.night];
        const target = byId(s, action.id);
        const actor = holdersOf(s, "shabaloth").find((p) => p.alive);
        if (night && target && actor) {
          nightActionId(s, "shabaloth:regurgita", actor);
          night.specialTargets ??= {};
          night.specialTargets.regurgita = targetSnapshot(target);
        }
      }
      reviveBmr(s, action.id, action.text ?? `✨ ${byId(s, action.id)?.name} vuelve a la vida.`, action.cause ?? "manual");
      return s;
    case "SPEND": {
      const player = byId(s, action.id);
      if (player) player.spent = action.value ?? true;
      return s;
    }
    case "DRUNK_ADD": {
      const player = byId(s, action.id);
      if (!player) return state;
      player.drunk = (player.drunk ?? []).filter((effect) => effect.source !== action.source);
      const source = action.by ? byId(s, action.by) : s.players.find((p) => p.role === action.source);
      player.drunk.push({ id: uid(), source: action.source, until: action.until ?? null,
        by: action.by ?? source?.id ?? null, instance: source?.roleInstance ?? null });
      return s;
    }
    case "DRUNK_REMOVE": {
      const player = byId(s, action.id);
      if (player) player.drunk = (player.drunk ?? []).filter((effect) => effect.source !== action.source);
      return s;
    }
    case "TOGGLE_DRUNK": {
      const player = byId(s, action.id);
      if (!player) return state;
      player.drunk ??= [];
      if (player.drunk.some((effect) => effect.source === "manual")) {
        player.drunk = player.drunk.filter((effect) => effect.source !== "manual");
      } else player.drunk.push({ id: uid(), source: "manual", until: null, by: null });
      return s;
    }
    case "GOON_CHOSEN": {
      if (s.scriptId !== "bad-moon-rising" || !s.isNight) return state;
      const goon = byId(s, action.goonId);
      const night = s.nights[s.night];
      if (!goon || night?.goon || isImpaired(goon, s)) return state;
      night.goon = { stepId: action.stepId, by: action.chooserIds };
      const choosers = action.chooserIds.map((id) => byId(s, id)).filter(Boolean);
      for (const chooser of choosers) chooser.drunk.push({ id: uid(), source: "goon", until: s.night + 1, by: goon.id, instance: goon.roleInstance });
      if (choosers[0]) {
        const before = alignmentOf(goon);
        goon.alignment = alignmentOf(choosers[0]);
        log(s, `🥊 ${choosers[0].name} eligió al Matón (${goon.name}): queda borracho. El Matón pasa al equipo del ${goon.alignment === "bien" ? "Bien" : "Mal"}.`);
        if (before !== goon.alignment) queueAlignmentChange(s, goon, before, "goon");
      }
      return s;
    }
    case "PUKKA_POISON": {
      const actor = holdersOf(s, "pukka").find(isAliveReally);
      rememberNightAction(s, "pukka", actor);
      const data = s.nights[s.night].data.pukka ??= {};
      if (!("prev" in data)) data.prev = s.pukkaTarget ?? null;
      const previous = byId(s, s.pukkaTarget);
      if (previous && previous.id !== data.prev && previous.id !== action.targetId) { previous.poisoned = false; previous.poisonedBy = null; }
      const target = byId(s, action.targetId);
      if (target) {
        snapshotPukkaChoice(s, actor, target);
        if (data.pukkaChoice) data.pukkaChoice.result = "envenenado";
        target.poisoned = true;
        target.poisonedBy = { id: s.players.find((p) => p.role === "pukka")?.id, instance: s.players.find((p) => p.role === "pukka")?.roleInstance };
        s.pukkaTarget = target.id;
        log(s, `🐍 El Pukka envenenó a ${target.name} (${ROLES[target.role]?.name}).`);
      }
      return s;
    }
    case "PO_ACT": {
      rememberNightAction(s, "po", holdersOf(s, "po").find((p) => p.alive));
      const data = s.nights[s.night].data.po ??= {};
      if (!("wasCharged" in data)) data.wasCharged = !!s.poCharged;
      data.mode = action.mode;
      s.poCharged = action.mode === "none";
      return s;
    }
    case "LUNATIC_PO_PASS": {
      if (s.scriptId !== "bad-moon-rising") return state;
      rememberNightAction(s, "_lunatic_po", holdersOf(s, "lunatic").find((p) => p.alive));
      const data = s.nights[s.night].data._lunatic_po ??= {};
      data.mode = "none";
      s.lunaticPoCharged = true;
      return s;
    }
    case "COURTIER_USE": {
      if (!s.isNight || !s.nights?.[s.night]) return state;
      const courtier = byId(s, action.courtierId);
      if (!courtier || courtier.spent || !scriptRoles(s.scriptId).includes(action.roleId)) return state;
      rememberNightAction(s, "courtier", courtier);
      const night = s.nights[s.night];
      const data = night.data.courtier ??= {};
      const target = s.players.find((p) => p.role === action.roleId);
      const sober = !isImpaired(courtier, s);
      // La selección del personaje puede haberse hecho antes de confirmar.
      // Capturar aquí, antes de aplicar la habilidad, incluso si elige su propio rol.
      night.meta.courtier.by = [actorSnapshot(s, courtier)];
      data.sober = sober;
      data.role = action.roleId;
      data.used = true;
      data.courtierSnapshot = {
        role: action.roleId,
        target: target ? { ...targetSnapshot(target), alive: isAliveReally(target) } : null,
        result: !target ? "no está en juego" : !sober ? "sin efecto" : "el jugador señalado queda borracho",
      };
      night.specialTargets ??= {};
      night.specialTargets.personaje = data.courtierSnapshot.target;
      courtier.spent = true;
      if (target && sober) {
        target.drunk.push({ id: uid(), source: "courtier", until: s.night + 3, by: courtier.id, instance: courtier.roleInstance });
        log(s, `${ROLES.courtier.icon} El Cortesano (${courtier.name}) emborrachó a ${target.name} (${ROLES[target.role].name}) por 3 noches y 3 días.`);
      }
      return s;
    }
    case "PROFESSOR_USE": {
      const professor = byId(s, action.professorId);
      const target = byId(s, action.targetId);
      if (!professor || !target || professor.spent) return state;
      rememberNightAction(s, "professor", professor);
      professor.spent = true;
      const data = s.nights[s.night].data.professor ??= {};
      data.used = true;
      data.target = target.id;
      if (!isImpaired(professor, s) && teamOf(target) === "civil" && !isAliveReally(target)) {
        reviveBmr(s, target.id, `${ROLES.professor.icon} El Profesor (${professor.name}) revivió a ${target.name} (${ROLES[target.role].name}).`, "professor");
        data.revived = target.id;
      }
      return s;
    }
    case "MOONCHILD_CHOOSE": {
      const target = byId(s, action.targetId);
      if (!target || !s.moonchild) return state;
      const child = byId(s, s.moonchild.id);
      removeDayAction(s, s.moonchild.dayActionId);
      s.moonchild.dayActionId = recordDayAction(s, "moonchild", child, target, {
        choice: "objetivo", result: "jugador elegido",
      });
      s.moonchild.target = target.id;
      s.moonchild.good = isGood(target);
      s.moonchild.day = s.day;
      log(s, `${ROLES.moonchild.icon} La Hija de la Luna señaló a ${target.name} (${ROLES[target.role]?.name}).`);
      return s;
    }
    case "GOSSIP_TRUE": {
      s.dayActionLog = (s.dayActionLog ?? []).filter((entry) => !(entry.step === "gossip" && entry.day === s.day));
      if (action.value) {
        const gossip = holdersOf(s, "gossip").find((p) => p.alive);
        recordDayAction(s, "gossip", gossip, null, { choice: "declaración", result: "declaración verdadera" });
      }
      s.gossipTrue = action.value ? s.day : null;
      return s;
    }

    case "STARPASS": {
      kill(s, action.impId, "starpass");
      const np = byId(s, action.newId);

      if (np) {
        np.formerRole = np.role;
        changePlayerRole(s, np, "diablillo", "starpass");
        const logId = log(s, `😈 ${np.name} (${ROLES[np.formerRole]?.name}) es el nuevo Diablillo.`);
        byId(s, action.impId)?.death?.logIds?.push(logId);
      }
      return s;
    }

    case "UNDO_DEMON_ATTACK": {
      const night = s.nights[s.night];
      const attack = night?.data?.diablillo;
      if (!attack?.resolved) return state;
      const victim = byId(s, attack.victim);
      if (victim?.death?.cause === "demonio" || victim?.death?.cause === "starpass") {
        removeLogs(s, deathLogIds(s, victim));
        removeDeathEvent(s, victim);
        victim.alive = true;
        victim.death = null;
      }
      const successor = byId(s, attack.newDemon);
      if (successor?.role === "diablillo" && successor.formerRole) {
        removeRoleChangeRecord(s, successor.id, "diablillo", "starpass");
        successor.role = successor.formerRole;
        successor.formerRole = null;
        s.roleChanges = (s.roleChanges ?? []).filter((change) => !(change.playerId === successor.id && change.roleId === "diablillo" && change.night === s.night));
      }
      night.data.diablillo = { ...attack, target: null, redirect: null, resolved: false, redirected: false, redirectTargetAliveAtResolution: null, redirectVictimRoleAtResolution: null, victim: null, text: null, newDemon: null };
      delete night.actionIds?.diablillo;
      delete night.meta?.diablillo;
      syncNightDecision(s, "diablillo", night.data.diablillo, { target: null, resolved: false });
      return s;
    }


    case "START_DAY": {
      s.nights[s.night] ??= { step: 0, data: {} };
      s.nights[s.night].lifeEnd = lifeSnapshot(s.players);
      s.isNight = false;
      s.day = s.night;
      s.phaseLog ??= [];
      if (!s.phaseLog.some((phase) => !phase.night && phase.n === s.day)) {
        s.phaseLog.push({ night: false, n: s.day, at: Date.now(), ...phaseStartSnapshot(s) });
      }
      s.pendingNewDemon = null;
      s.timer = { ...s.timer, endsAt: null, remaining: s.timer.minutes * 60000, firedAt: null };
      log(s, `☀️ Día ${s.day}: Amanecer`);
      return s;
    }
    case "START_NIGHT": {
      if (s.scriptId === "bad-moon-rising" && s.mastermind && s.day >= s.mastermind.day + 1 && s.lastExecution?.day !== s.day) {
        s.winner = { team: "bien", reason: "Nadie fue ejecutado en el día extra del Mastermind." };
        return s;
      }
      const alive = alivePlayers(s);
      const mayor = alive.find((p) => p.role === "alcalde");
      const executedToday = s.lastExecution?.day === s.day;
      if (!s.winner && alive.length === 3 && mayor && !executedToday) {
        if (isImpaired(mayor)) {
          alert(s, "warning", `¡El Alcalde (${mayor.name}) está envenenado!`, `Quedan 3 jugadores vivos y hoy no hubo ejecución, pero el Alcalde (${mayor.name}) está envenenado/borracho: entonces la partida continúa.`);
        } else {
          s.winner = { team: "bien", reason: `Quedaron 3 jugadores vivos al final del día sin ocurrir ninguna ejecución, siendo el Alcalde (${mayor.name}) uno de ellos.` };
          alert(s, "success", "¡Ganó el equipo del Bien!", s.winner.reason);
          return s;
        }
      }
      if (s.poisonTarget) {
        const poisonedByPoisoner = byId(s, s.poisonTarget);
        if (poisonedByPoisoner) poisonedByPoisoner.poisoned = false;
      }
      s.poisonTarget = null;
      s.poisonerId = null;
      s.isNight = true;
      s.night = s.day + 1;
      s.phaseLog ??= [];
      s.nights[s.night] = { step: 0, data: {}, lifeStart: lifeSnapshot(s.players) };
      if (s.scriptId === "bad-moon-rising") {
        s.nights[s.night].revivedRoles = (s.roleChanges ?? [])
          .filter((change) => change.night === s.night && change.afterStepId === "_dusk" &&
            ["grandmother", "godfather", "lunatic"].includes(change.roleId))
          .map((change) => ({ playerId: change.playerId, roleId: change.roleId }));
        for (const player of s.players) {
          player.drunk = (player.drunk ?? []).filter((effect) => effect.until == null || effect.until > s.night);
        }
        if (s.minstrel?.until <= s.night) s.minstrel = null;
      }
      if (!s.phaseLog.some((phase) => phase.night && phase.n === s.night)) {
        s.phaseLog.push({ night: true, n: s.night, at: Date.now(), ...phaseStartSnapshot(s) });
      }
      s.timer = { ...s.timer, endsAt: null, remaining: s.timer.minutes * 60000, firedAt: null };
      log(s, `🌙 Noche ${s.night}: Anochecer`);
      return s;
    }
    case "RESUME_NIGHT":
      s.isNight = true;
      return s;
    case "RESUME_DAY":
      s.isNight = false;
      s.day = Math.max(0, s.night - 1);
      s.timer = { ...s.timer, endsAt: null, remaining: s.timer.minutes * 60000, firedAt: null };
      return s;

    // ----- Día: ejecución (nominaciones y votos se hacen fuera de la app) -----
    case "EXECUTE": {
      const p = byId(s, action.id);
      if (!p) return state;
      if (s.scriptId === "bad-moon-rising") {
        const before = bmrUndoPoint(s);
        const previousLogIds = new Set(s.log.map((entry) => entry.id));
        const wasAlive = isAliveReally(p);
        const check = deathCheck(s, p.id, "ejecucion");
        const effect = wasAlive ? action.effect ?? check.effect : "none";
        const noDeathCause = !wasAlive ? "Ya estaba muerto"
          : effect === "fool" ? "Habilidad del Bufón"
          : effect === "zombuul" ? "Muerte aparente del Zombuul"
          : effect === "none" ? (check.verdict === "survives" || check.verdict === "maybe" ? check.reason : "Decisión del Moderador")
          : "";
        recordExecution(s, p, "votacion", effect, noDeathCause);
        if (s.mastermind && s.day >= s.mastermind.day + 1) {
          s.winner = { team: isGood(p) ? "mal" : "bien", reason: `Mastermind: ejecutaron a ${p.name} en el día extra.` };
        }
        if (wasAlive) applyBmrDeath(s, p.id, "ejecucion", effect);
        else log(s, `✖️ ${p.name} (${ROLES[p.role]?.name}) fue ejecutado, pero ya estaba muerto.`);
        s.lastExecution = { id: p.id, day: s.day, effect, alreadyDead: !wasAlive,
          logIds: s.log.filter((entry) => !previousLogIds.has(entry.id)).map((entry) => entry.id) };
        s.lastExecution.undo = bmrUndoChanges(s, before);
        return s;
      }
      recordExecution(s, p, "votacion", p.alive ? "kill" : "none", p.alive ? "" : "Ya estaba muerto");
      if (!p.alive) {
        s.lastExecution = { id: p.id, day: s.day, alreadyDead: true };
        s.lastExecution.logIds = [log(s, `✖️ ${p.name} (${ROLES[p.role]?.name ?? "sin rol"}) fue ejecutado, pero ya estaba muerto.`)];
      } else kill(s, action.id, "ejecucion");
      return s;
    }
    case "UNDO_EXECUTION": {
      const ex = s.lastExecution;
      if (!ex || ex.day !== s.day) return state;
      const p = byId(s, ex.id);
      if (s.scriptId === "bad-moon-rising") {
        if (ex.undo) {
          restoreBmrUndo(s, ex.undo);
          return s;
        }
        removeLogs(s, ex.logIds);
        if (ex.effect === "kill" && p && !p.alive) {
          removeDeathEvent(s, p);
          p.alive = true;
          p.death = null;
        } else if (ex.effect === "fool" && p) p.spent = false;
        else if (ex.effect === "zombuul" && p) {
          p.alive = true; p.fakeDead = false; p.spent = false; p.death = null;
        }
        if (s.minstrel?.day === s.day) s.minstrel = null;
        if (s.mastermind?.day === s.day) s.mastermind = null;
        s.winner = null;
        removeLastExecution(s, ex.id, ex.day);
        s.lastExecution = null;
        return s;
      }
      removeLastExecution(s, ex.id, ex.day);
      removeDayAction(s, ex.dayActionId);
      const oldExecutionLog = ex.alreadyDead && !ex.logIds
        ? [...s.log].reverse().find((entry) => entry.text.startsWith(`✖️ ${p?.name} (`) && entry.at === `D${ex.day}`)
        : null;
      removeLogs(s, ex.logIds ?? (oldExecutionLog ? [oldExecutionLog.id] : deathLogIds(s, p)));
      if (p?.death?.cause === "virgen") {
        if (ex.nominationLogId) removeLogs(s, [ex.nominationLogId]);
        s.virginUsed = false;
      }
      if (p && !p.alive && !ex.alreadyDead) {
        removeDeathEvent(s, p);
        p.alive = true;
        p.death = null;
      }
      // Revertir la conversión de la Mujer Escarlata provocada por esta ejecución.
      const sw = byId(s, s.pendingNewDemon);
      if (!ex.alreadyDead && p?.role === "diablillo" && sw?.formerRole === "mujer") {
        removeRoleChangeRecord(s, sw.id, "diablillo", "mujer");
        sw.role = "mujer";
        sw.formerRole = null;
        s.roleChanges = (s.roleChanges ?? []).filter((change) => !(change.playerId === sw.id && change.roleId === "diablillo" && change.night === s.day + 1));
        s.pendingNewDemon = null;
      }
      if (!ex.alreadyDead && s.winner?.reason?.includes(p?.name)) s.winner = null;
      s.lastExecution = null;
      return s;
    }
    case "VIRGIN_NOMINATED": {
      const nominator = byId(s, action.nominator);
      const virgin = s.players.find((p) => p.role === "virgen");
      if (!nominator || !virgin || s.virginUsed) return state;
      const dayActionId = recordDayAction(s, "virgen", virgin, nominator, {
        choice: "nominador", result: "no ocurre nada",
      });
      s.virginUsed = true;
      const nominationLogId = log(s, `${ROLES.virgen.icon} ${nominator.name} (${ROLES[nominator.role]?.name ?? "sin rol"}) nominó a la Virgen (${virgin.name}).`);
      if (isImpaired(virgin, s)) {
        updateDayAction(s, dayActionId, { result: "no ocurre nada" });
        alert(s, "info", "Virgen envenenada", "Su habilidad no funciona: la nominación sigue normalmente.");
      } else if (teamOf(nominator) === "civil") {
        alert(s, "danger", "¡La Virgen es nominada!", `${nominator.name} es CIVIL: es ejecutado, muere y el día termina inmediatamente.`, undefined, "blue");
        executeByVirgin(s, nominator.id);
        updateDayAction(s, dayActionId, { result: "ejecutado" });
        if (s.lastExecution) Object.assign(s.lastExecution, { nominationLogId, dayActionId });
      } else if (nominator.role === "espia") {
        updateDayAction(s, dayActionId, { possible: "ejecutado|no ocurre nada" });
        alert(s, "warning", "Virgen nominada por el Espía", `${nominator.name} es el Espía: podría registrarse como Civil.`, [
          { label: "El Espía se registra como Civil y es ejecutado", variant: "pink", action: { type: "VIRGIN_EXECUTE", id: nominator.id, nominationLogId, dayActionId } },
          { label: "No pasa nada", variant: "secondary" },
        ], "blue", { type: "CANCEL_VIRGIN_NOMINATION", logId: nominationLogId, dayActionId });
      } else {
        alert(s, "info", "Virgen nominada", `${nominator.name} no es Civil: no ocurre nada.`);
      }
      return s;
    }
    case "VIRGIN_EXECUTE":
      executeByVirgin(s, action.id);
      updateDayAction(s, action.dayActionId, { result: "ejecutado" });
      if (s.lastExecution) Object.assign(s.lastExecution, { nominationLogId: action.nominationLogId, dayActionId: action.dayActionId });
      return s;
    case "CANCEL_VIRGIN_NOMINATION":
      s.virginUsed = false;
      removeDayAction(s, action.dayActionId);
      s.log = s.log.filter((entry) => entry.id !== action.logId);
      return s;
    case "SLAYER": {
      const slayer = byId(s, action.slayerId);
      const target = byId(s, action.targetId);
      if (!slayer || slayer.role !== "cazador" || !target) return state;
      const dayActionId = recordDayAction(s, "cazador", slayer, target, {
        choice: "objetivo", result: "no muere",
      });
      s.slayerUsed = true;
      const shotLogId = log(s, `🏹 ${slayer.name} (${ROLES[slayer.role]?.name ?? "sin rol"}) disparó a ${target.name} (${ROLES[target.role]?.name ?? "sin rol"}).`);
      if (isImpaired(slayer, s)) {
        updateDayAction(s, dayActionId, { result: "no muere" });
        alert(s, "info", "Cazador", `${slayer.name} está ${slayer.role === "borracho" ? "borracho" : "envenenado"}: no ocurre nada.`);
      } else if (target.role === "diablillo") {
        updateDayAction(s, dayActionId, { result: "muere" });
        alert(s, "success", "¡El Cazador le disparó al Demonio!", `${target.name} era el Diablillo y muere.`, undefined, "blue");
        kill(s, target.id, "cazador");
      } else if (target.role === "recluso") {
        updateDayAction(s, dayActionId, { possible: "muere|no muere" });
        alert(s, "warning", "Disparo al Recluso", `${target.name} es el Recluso: podría registrarse como Demonio.`, [
          { label: "El Recluso se registra como Demonio: muere", variant: "pink", action: { type: "SLAYER_KILL", id: target.id, dayActionId } },
          { label: "No ocurre nada", variant: "secondary" },
        ], "blue", { type: "CANCEL_SLAYER_SHOT", logId: shotLogId, dayActionId });
      } else {
        alert(s, "info", "Cazador", `${target.name} no es el Demonio: no ocurre nada.`);
      }
      return s;
    }
    case "SLAYER_KILL":
      updateDayAction(s, action.dayActionId, { result: "muere" });
      kill(s, action.id, "cazador");
      return s;
    case "CANCEL_SLAYER_SHOT":
      s.slayerUsed = false;
      removeDayAction(s, action.dayActionId);
      s.log = s.log.filter((entry) => entry.id !== action.logId);
      return s;

    // ----- Edición de jugadores -----
    case "SET_ALIGNMENT": {
      const p = byId(s, action.id);
      if (p && (action.alignment === "bien" || action.alignment === "mal") && alignmentOf(p) !== action.alignment) {
        const before = alignmentOf(p);
        p.alignment = action.alignment;
        queueAlignmentChange(s, p, before);
      }
      return s;
    }
    case "TOGGLE_ALIVE": {
      const p = byId(s, action.id);
      if (!p) return state;
      if (isAliveReally(p)) kill(s, p.id, "manual");
      else if (s.scriptId === "bad-moon-rising") reviveBmr(s, p.id, `↩️ ${p.name} fue revivido manualmente.`);
      else {
        const event = (s.deathEvents ?? []).find((d) => d.id === p.death?.eventId);
        p.alive = true;
        p.death = null;
        recordRevival(s, p, event, "manual");
        log(s, `↩️ ${p.name} fue revivido manualmente.`);
      }
      return s;
    }
    case "TOGGLE_POISON": {
      const p = byId(s, action.id);
      p.poisoned = !p.poisoned;
      p.poisonedBy = null;
      if (s.poisonTarget === p.id) {
        s.poisonTarget = null;
        s.poisonerId = null;
      }
      return s;
    }
    case "SET_NOTE": {
      const p = byId(s, action.id);
      p.notes = action.notes;
      return s;
    }

    case "CHANGE_ROLE": {
      if (action.roleId && !scriptRoles(s.scriptId).includes(action.roleId)) return state;
      const p = byId(s, action.id);
      if (!p) return state;
      const previousRole = p.role;

      changePlayerRole(s, p, action.roleId);
      p.drunkAs = action.roleId === "borracho" ? action.drunkAs ?? p.drunkAs
        : action.roleId === "lunatic" ? action.drunkAs ?? s.lunaticRole ?? s.bag.find((role) => ROLES[role]?.team === "demonio") : null;
      const change = s.roleChanges?.at(-1);
      if (previousRole !== action.roleId && s.phase === "game" && s.isNight && change?.playerId === p.id && change.roleId === action.roleId) {
        const night = s.nights[s.night];
        const steps = nightSteps(s, s.night);
        if (night?.stepId === "_dawn" || !steps.some((step) => step.id === change.afterStepId)) {
          const id = `_rolechange_${change.id}`;
          night.stepId = id;
          night.step = steps.findIndex((step) => step.id === id);
        }
      }
      return s;
    }

    case "SET_DRUNK_AS": {
      const p = byId(s, action.id);
      p.drunkAs = action.roleId;
      return s;
    }

    // ----- Otros -----
    case "SET_WINNER":
      s.winner = action.winner;
      return s;
    case "DISMISS_ALERT":
      s.alerts = s.alerts.filter((a) => a.id !== action.id);
      return s;
    case "LOG":
      log(s, action.text);
      return s;

    // ----- Timer -----
    case "TIMER_SET": {
      const m = Math.max(0.5, Math.min(120, Number(action.minutes) || 1));
      s.timer = { minutes: m, endsAt: null, remaining: m * 60000, firedAt: null };
      return s;
    }
    case "TIMER_START":
      if (s.timer.endsAt) return state;
      s.timer.endsAt = Date.now() + (s.timer.remaining > 0 ? s.timer.remaining : s.timer.minutes * 60000);
      s.timer.firedAt = null;
      return s;
    case "TIMER_PAUSE":
      if (!s.timer.endsAt) return state;
      s.timer.remaining = Math.max(0, s.timer.endsAt - Date.now());
      s.timer.endsAt = null;
      return s;
    case "TIMER_RESET":
      s.timer = { ...s.timer, endsAt: null, remaining: s.timer.minutes * 60000, firedAt: null };
      return s;
    case "TIMER_ADD":
      if (s.timer.endsAt) s.timer.endsAt = Math.max(Date.now(), s.timer.endsAt) + action.ms;
      else s.timer.remaining = Math.max(0, s.timer.remaining) + action.ms;
      s.timer.firedAt = null;
      return s;
    case "TIMER_FIRED":
      s.timer.firedAt = action.at;
      s.timer.endsAt = null;
      s.timer.remaining = 0;
      return s;

    case "NEW_GAME": {
      const fresh = initialState(s.timer.minutes);
      fresh.lastPlayedScriptId = s.lastPlayedScriptId ?? fresh.lastPlayedScriptId;
      fresh.lastSetupScriptId = enabledScriptId(s.lastSetupScriptId ?? fresh.lastPlayedScriptId);
      fresh.scriptId = fresh.lastSetupScriptId;
      if (action.keepPlayers && s.players.length) {
        fresh.players = s.players.map((p) => newPlayer(p.name, p.id));
        fresh.phase = "roles";
      }
      return fresh;
    }
    case "FINISH_GAME":
      if (!winCheck(state)) return state;
      s.gameId ??= createGameId(s.startedAt ?? Date.now(), loadHistory().map((game) => game.id));
      s.result = winCheck(state);
      s.endedAt ??= Date.now();
      s.phase = "end";
      log(s, `🏁 Fin de la partida: ganó el equipo del ${s.result.team === "bien" ? "Bien" : "Mal"}. ${s.result.reason}`);
      return s;
    default:
      console.warn("Acción desconocida", action);
      return state;
  }
}

export function reducer(state, action) {
  const next = reduceState(state, action);
  if (next !== state && action.type !== "HYDRATE") {
    const statusAction = next._statusTransitionAction ?? action;
    delete next._statusTransitionAction;
    recordStatusTransitions(state, next, statusAction);
    if (state.phase === "game" && ["START_DAY", "START_NIGHT"].includes(action.type)) {
      const previousPhase = next.phaseLog?.findLast((phase) => phase.night === state.isNight && phase.n === (state.isNight ? state.night : state.day));
      if (previousPhase) previousPhase.statusAtEnd = statusSnapshotByPlayer(state);
    }
    if (next.phase === "game" || next.phase === "end") {
      const currentPhase = next.phaseLog?.at(-1);
      if (currentPhase) currentPhase.statusAtEnd = statusSnapshotByPlayer(next);
    }
  }
  // Guardar el conteo directo de la fase actual. Al avanzar, el valor de la
  // fase anterior queda fijado en phaseLog.
  if (next !== state && action.type !== "HYDRATE" && next.phase === "game" && next.phaseLog?.length) {
    next.phaseLog[next.phaseLog.length - 1].aliveAtEnd = next.players.filter(isAliveReally).length;
  }
  if (["HYDRATE", "FINISH_GAME"].includes(action.type) || next === state) return next;
  const winner = winCheck(next);
  if (winner && !winCheck(state)) {
    next.endedAt = Date.now();
    next.victoryLogId = log(next, winner.team === "bien" ? "🔵 ¡Ganó el equipo del Bien! 🔵" : "🔴 ¡Ganó el equipo del Mal! 🔴");
  } else if (!winner && winCheck(state)) {
    next.endedAt = null;
    const victoryId = state.victoryLogId ?? [...next.log].reverse().find((entry) => /^([🔵🔴]) ¡Ganó el equipo del (Bien|Mal)! [🔵🔴]$/.test(entry.text))?.id;
    if (victoryId) removeLogs(next, [victoryId]);
    next.victoryLogId = null;
  }
  return next;
}

// ---------------------------------------------------------------------------
// Persistencia: localStorage con esquema versionado, escritura inmediata,
// flush en pagehide, recuperación ante datos corruptos y sincronía entre pestañas.
// ---------------------------------------------------------------------------

function loadState() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const env = JSON.parse(raw);
    if (env?.schema !== SCHEMA || typeof env.state !== "object") throw new Error("schema");
    // Se completan campos faltantes con los valores por defecto.
    const base = initialState(5);
    return { ...base, ...env.state, scriptId: enabledScriptId(env.state.scriptId), lastPlayedScriptId: enabledScriptId(env.state.lastPlayedScriptId), lastSetupScriptId: enabledScriptId(env.state.lastSetupScriptId ?? env.state.lastPlayedScriptId), timer: { ...base.timer, ...env.state.timer, minutes: 5, remaining: 300000, endsAt: null, firedAt: null } };
  } catch (e) {
    try {
      localStorage.setItem(`${STORAGE_KEY}:corrupt:${Date.now()}`, raw);
    } catch {
      /* sin espacio */
    }
    console.error("No se pudo leer la partida guardada; se empieza de cero.", e);
    return null;
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: SCHEMA, savedAt: Date.now(), state }));
    return true;
  } catch (e) {
    console.error("No se pudo guardar la partida", e);
    return false;
  }
}

export function loadSettings() {
  try {
    return { dark: false, moveMode: "swap", ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { dark: false, moveMode: "swap" };
  }
}
export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* noop */
  }
}

// ---------------------------------------------------------------------------
// Contexto
// ---------------------------------------------------------------------------

const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, () => loadState() ?? initialState());
  const latest = useRef(state);
  // Último estado que ya está en localStorage (leído o escrito): evita reescrituras
  // innecesarias y que una pestaña pise datos más nuevos de otra.
  const persisted = useRef(state);

  useEffect(() => {
    latest.current = state;
    if (state === persisted.current) return;
    if (saveState(state)) persisted.current = state;
  }, [state]);

  useEffect(() => {
    const flush = () => {
      if (latest.current !== persisted.current && saveState(latest.current)) persisted.current = latest.current;
    };
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      const next = loadState();
      if (next) {
        persisted.current = next;
        dispatch({ type: "HYDRATE", state: next });
      }
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return <StoreContext.Provider value={{ state, dispatch }}>{children}</StoreContext.Provider>;
}

export const useStore = () => useContext(StoreContext);

