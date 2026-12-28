import { createContext, useContext, useEffect, useReducer, useRef } from "react";
import { ROLES } from "../data/roles.js";
import { enabledScriptId, scriptRoles } from "../data/scripts.js";
import { alignmentOf, byId, isImpaired, teamOf, alivePlayers, shuffle, lifeSnapshot, nightSteps, firstNightData, holdersOf, registrationRoles, winCheck } from "./logic.js";

// ---------------------------------------------------------------------------
// Estado inicial
// ---------------------------------------------------------------------------

const STORAGE_KEY = "botc-moderador:v1";
const SETTINGS_KEY = "botc-moderador:settings:v1";
const SCHEMA = 1;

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
  notes: "",
  death: null,
});

export function initialState(timerMinutes = 5) {
  return {
    phase: "seats", // seats → roles → game
    setupStep: "bag", // bag → assign → extras
    scriptId: "trouble-brewing",
    lastPlayedScriptId: "trouble-brewing",
    mayordomoTargetId: null,
    players: [],
    bag: [],
    drunkToken: null,
    assignIndex: 0,
    redHerring: null,
    redHerringPlayer: null,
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
    executions: [],
    phaseLog: [],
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
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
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
    const shownId = isImpaired(actorPlayer) ? selectedRole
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

function recordPreparedPing(s) {
  const night = s.nights[s.night];
  const id = night?.stepId;
  const data = night?.data?.[id];
  if (["lavandera", "bibliotecario", "investigador"].includes(id) && data) {
    syncNightDecision(s, id, data, { role: true });
  }
  if (id === "sepulturero") recordSepultureroReveal(s, id);
}

function recordSepultureroReveal(s, stepId) {
  if (stepId !== "sepulturero" || !nightSteps(s, s.night).some((step) => step.id === stepId && step.active)) return;
  const night = s.nights[s.night];
  const actor = holdersOf(s, stepId).find((p) => p.alive);
  const executed = byId(s, s.lastExecution?.id);
  if (night && actor && executed) {
    night.meta ??= {};
    const meta = night.meta[stepId] ??= { by: [{ id: actor.id, role: actor.role }], picks: {}, at: Date.now() };
    meta.executed ??= { id: executed.id, role: executed.role, alive: executed.alive, at: Date.now() };
    night.data[stepId] ??= {};
    night.data[stepId].sober ??= !isImpaired(actor);
  }
  syncNightDecision(s, stepId, s.nights[s.night]?.data?.[stepId] ?? {}, { shownRole: true });
}

function recordPreparedSelection(s, stepId) {
  if (!["lavandera", "bibliotecario", "investigador"].includes(stepId)) return;
  const night = s.nights[s.night];
  const data = night?.data?.[stepId];
  const actor = holdersOf(s, stepId).find((p) => p.alive);
  if (!data || !actor) return;
  night.meta ??= {};
  const meta = night.meta[stepId] ??= { by: [{ id: actor.id, role: actor.role }], picks: {}, at: Date.now() };
  data.sober ??= !isImpaired(actor);
  for (const key of ["p1", "p2"]) {
    const target = byId(s, data[key]);
    if (target && !meta.picks[key]) meta.picks[key] = { id: target.id, role: target.role, alive: target.alive, at: Date.now() };
  }
}

function alert(s, tone, title, text, actions, surfaceTone, cancelAction) {
  s.alerts.push({ id: uid(), tone, title, text, actions, surfaceTone, cancelAction });
}

function changePlayerRole(s, p, roleId, cause = "manual") {
  if (!p || p.role === roleId) return;
  const previousRole = p.role;
  if (previousRole === "mayordomo") s.mayordomoTargetId = null;
  clearRoleEffects(s, p);
  p.role = roleId;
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

const CAUSES = {
  ejecucion: "ejecutado",
  demonio: "asesinado por el Demonio",
  cazador: "abatido por el Cazador",
  virgen: "ejecutado por la habilidad de la Virgen",
  starpass: "se mató a sí mismo (Diablillo)",
  manual: "marcado manualmente como muerto",
};

function kill(s, id, cause = "manual") {
  const p = byId(s, id);
  if (!p || !p.alive) return;
  const previousLogIds = new Set(s.log.map((entry) => entry.id));
  const aliveBefore = alivePlayers(s).length;
  p.alive = false;
  if (p.role === "mayordomo") s.mayordomoTargetId = null;
  const when = s.isNight ? "noche" : "dia";
  const round = s.isNight ? s.night : s.day;
  const eventId = uid();
  const deathEvent = {
    id: eventId,
    playerId: p.id,
    playerName: p.name,
    roleId: p.role,
    roleName: ROLES[p.role]?.name ?? "sin rol",
    alignment: alignmentOf(p),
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

  if (cause === "ejecucion" || cause === "virgen") {
    s.lastExecution = { id, day: s.day };
    s.executions ??= [];
    s.executions.push({ id, day: s.day, effect: "kill", role: p.role, alignment: alignmentOf(p), at: Date.now() });
  }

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
  p.death.logIds = s.log.filter((entry) => !previousLogIds.has(entry.id)).map((entry) => entry.id);
}

function removeLogs(s, ids = []) {
  const removed = new Set(ids);
  s.log = s.log.filter((entry) => !removed.has(entry.id));
}

function removeDeathEvent(s, player) {
  if (!player?.death?.eventId) return;
  s.deathEvents = (s.deathEvents ?? []).filter((event) => event.id !== player.death.eventId);
}

function deathLogIds(s, player) {
  if (player?.death?.logIds) return player.death.logIds;
  if (!player?.death) return [];
  const entry = [...s.log].reverse().find((item) => item.text.startsWith(`💀 ${player.name} (`) && item.text.endsWith(`— ${CAUSES[player.death.cause] ?? player.death.cause}`));
  return entry ? [entry.id] : [];
}


function clearRoleEffects(s, p) {
  if (!p) return;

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
  if (["NIGHT_GOTO", "NIGHT_NEXT_ACTIVE", "START_DAY", "START_NIGHT", "RESUME_NIGHT", "RESUME_DAY", "TIMER_START"].includes(action.type) && winCheck(state)) {
    return state;
  }
  if (action.type === "HYDRATE") return action.state;
  const s = structuredClone(state);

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
      s.bag = s.bag.filter((role) => allowed.has(role));
      if (!s.bag.includes("borracho")) s.drunkToken = null;
      s.redHerring = null;
      s.redHerringPlayer = null;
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
      s[action.key] = action.value;
      return s;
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
      } else s.bag.push(action.roleId);
      return s;
    }

    case "LOAD_SETUP": {
      const allowed = new Set(scriptRoles(s.scriptId));
      if (![...action.roles, action.drunkAs].filter(Boolean).every((role) => allowed.has(role))) return state;
      s.bag = [...action.roles];
      s.drunkToken = action.drunkAs ?? null;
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
      p.drunkAs = action.roleId === "borracho" ? s.drunkToken : null;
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
          p.drunkAs = p.role === "borracho" ? s.drunkToken : null;
        }
      }
      if (s.players.every((p) => p.role)) s.assignIndex = null;
      return s;
    }

    case "START_GAME": {
      s.lastPlayedScriptId = s.scriptId;
      s.phase = "game";
      s.isNight = true;
      s.night = 1;
      s.day = 0;
      s.gameId = uid();
      s.startedAt = Date.now();
      s.endedAt = null;
      s.result = null;
      s.phaseLog = [{ night: true, n: 1, at: s.startedAt }];
      s.executions = [];
      for (const p of s.players) {
        p.startRole = p.role;
        p.startDrunkAs = p.drunkAs;
        p.startAlignment = alignmentOf(p);
      }
      s.nights = { 1: { step: 0, data: firstNightData(s), lifeStart: lifeSnapshot(s.players) } };
      s.log = [];
      log(s, `🎲 Comienza la partida con ${s.players.length} jugadores.`);
        log(s, "🌙 Noche 1: Anochecer");
      return s;
    }

    // ----- Noche -----
    case "NIGHT_GOTO":
      if (s.nights[s.night]?.stepId !== action.stepId) recordPreparedPing(s);
      s.nights[s.night] ??= { step: 0, data: {} };
      s.nights[s.night].step = action.step;
      s.nights[s.night].stepId = action.stepId ?? null;
      recordPreparedSelection(s, action.stepId);
      recordSepultureroReveal(s, action.stepId);
      if (action.stepId === "_dawn") {
        s.nights[s.night].lifeEnd = lifeSnapshot(s.players);
      }
      return s;
    case "NIGHT_NEXT_ACTIVE": {
      const steps = nightSteps(s, s.night);
      const index = steps.findIndex((step) => step.id === action.fromId);
      const next = steps.findIndex((step, i) => i > index && step.active);
      if (index < 0 || next < 0) return state;
      recordPreparedPing(s);
      s.nights[s.night] ??= { step: 0, data: {} };
      s.nights[s.night].step = next;
      s.nights[s.night].stepId = steps[next].id;
      recordPreparedSelection(s, steps[next].id);
      recordSepultureroReveal(s, steps[next].id);
      if (steps[next].id === "_dawn") s.nights[s.night].lifeEnd = lifeSnapshot(s.players);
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
      d[action.stepId] = { ...(d[action.stepId] ?? {}), ...action.patch };
      const night = s.nights[s.night];
      night.meta ??= {};
      const actor = holdersOf(s, action.stepId).find((p) => p.alive) ?? holdersOf(s, action.stepId)[0];
      const meta = night.meta[action.stepId] ??= { by: actor ? [{ id: actor.id, role: actor.role }] : [], picks: {}, at: Date.now() };
      if (actor && d[action.stepId].sober == null) d[action.stepId].sober = !isImpaired(actor);
      for (const [key, id] of Object.entries(action.patch)) {
        if (!/^(target|p[12])$/.test(key)) continue;
        const target = byId(s, id);
        if (target) meta.picks[key] = { id, role: target.role, alive: target.alive, at: Date.now() };
        else delete meta.picks[key];
      }
      if (action.stepId === "mayordomo" && "target" in action.patch) s.mayordomoTargetId = action.patch.target;
      if (action.stepId === "diablillo" && "target" in action.patch && action.patch.target !== previousTarget) {
        const target = byId(s, action.patch.target);
        d[action.stepId].targetWasDead = !!target && !target.alive;
      }
      syncNightDecision(s, action.stepId, d[action.stepId], action.patch);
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
        successor.role = successor.formerRole;
        successor.formerRole = null;
        s.roleChanges = (s.roleChanges ?? []).filter((change) => !(change.playerId === successor.id && change.roleId === "diablillo" && change.night === s.night));
      }
      night.data.diablillo = { ...attack, target: null, redirect: null, resolved: false, redirected: false, victim: null, text: null, newDemon: null };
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
        s.phaseLog.push({ night: false, n: s.day, at: Date.now() });
      }
      s.pendingNewDemon = null;
      s.timer = { ...s.timer, endsAt: null, remaining: s.timer.minutes * 60000, firedAt: null };
      log(s, `☀️ Día ${s.day}: Amanecer`);
      return s;
    }
    case "START_NIGHT": {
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
      if (!s.phaseLog.some((phase) => phase.night && phase.n === s.night)) {
        s.phaseLog.push({ night: true, n: s.night, at: Date.now() });
      }
      s.nights[s.night] = { step: 0, data: {}, lifeStart: lifeSnapshot(s.players) };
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
      if (!p.alive) {
        s.lastExecution = { id: p.id, day: s.day, alreadyDead: true };
        s.executions ??= [];
        s.executions.push({ id: p.id, day: s.day, effect: "none", role: p.role, alignment: alignmentOf(p), at: Date.now() });
        s.lastExecution.logIds = [log(s, `✖️ ${p.name} (${ROLES[p.role]?.name ?? "sin rol"}) fue ejecutado, pero ya estaba muerto.`)];
      } else kill(s, action.id, "ejecucion");
      return s;
    }
    case "UNDO_EXECUTION": {
      const ex = s.lastExecution;
      if (!ex || ex.day !== s.day) return state;
      const p = byId(s, ex.id);
      s.executions = (s.executions ?? []).filter((e) => !(e.id === ex.id && e.day === ex.day));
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
      s.virginUsed = true;
      const nominationLogId = log(s, `${ROLES.virgen.icon} ${nominator.name} (${ROLES[nominator.role]?.name ?? "sin rol"}) nominó a la Virgen (${virgin.name}).`);
      if (isImpaired(virgin)) {
        alert(s, "info", "Virgen envenenada", "Su habilidad no funciona: la nominación sigue normalmente.");
      } else if (teamOf(nominator) === "civil") {
        alert(s, "danger", "¡La Virgen es nominada!", `${nominator.name} es CIVIL: es ejecutado y el día termina inmediatamente.`, undefined, "blue");
        kill(s, nominator.id, "virgen");
        if (s.lastExecution) s.lastExecution.nominationLogId = nominationLogId;
      } else if (nominator.role === "espia") {
        alert(s, "warning", "Virgen nominada por el Espía", `${nominator.name} es el Espía: podría registrarse como Civil.`, [
          { label: "El Espía se registra como Civil y es ejecutado", variant: "pink", action: { type: "VIRGIN_EXECUTE", id: nominator.id, nominationLogId } },
          { label: "No pasa nada", variant: "secondary" },
        ], "blue", { type: "CANCEL_VIRGIN_NOMINATION", logId: nominationLogId });
      } else {
        alert(s, "info", "Virgen nominada", `${nominator.name} no es Civil: no ocurre nada.`);
      }
      return s;
    }
    case "VIRGIN_EXECUTE":
      kill(s, action.id, "virgen");
      if (s.lastExecution) s.lastExecution.nominationLogId = action.nominationLogId;
      return s;
    case "CANCEL_VIRGIN_NOMINATION":
      s.virginUsed = false;
      s.log = s.log.filter((entry) => entry.id !== action.logId);
      return s;
    case "SLAYER": {
      const slayer = byId(s, action.slayerId);
      const target = byId(s, action.targetId);
      s.slayerUsed = true;
      const shotLogId = log(s, `🏹 ${slayer.name} (${ROLES[slayer.role]?.name ?? "sin rol"}) disparó a ${target.name} (${ROLES[target.role]?.name ?? "sin rol"}).`);
      if (isImpaired(slayer)) {
        alert(s, "info", "Cazador", `${slayer.name} está ${slayer.role === "borracho" ? "borracho" : "envenenado"}: no ocurre nada.`);
      } else if (target.role === "diablillo") {
        alert(s, "success", "¡El Cazador le disparó al Demonio!", `${target.name} era el Diablillo y muere.`, undefined, "blue");
        kill(s, target.id, "cazador");
      } else if (target.role === "recluso") {
        alert(s, "warning", "Disparo al Recluso", `${target.name} es el Recluso: podría registrarse como Demonio.`, [
          { label: "El Recluso se registra como Demonio: muere", variant: "pink", action: { type: "KILL", id: target.id, cause: "cazador" } },
          { label: "No ocurre nada", variant: "secondary" },
        ], "blue", { type: "CANCEL_SLAYER_SHOT", logId: shotLogId });
      } else {
        alert(s, "info", "Cazador", `${target.name} no es el Demonio: no ocurre nada.`);
      }
      return s;
    }
    case "CANCEL_SLAYER_SHOT":
      s.slayerUsed = false;
      s.log = s.log.filter((entry) => entry.id !== action.logId);
      return s;

    // ----- Edición de jugadores -----
    case "SET_ALIGNMENT": {
      const p = byId(s, action.id);
      if (p && (action.alignment === "bien" || action.alignment === "mal") && alignmentOf(p) !== action.alignment) {
        p.alignment = action.alignment;
      }
      return s;
    }
    case "TOGGLE_ALIVE": {
      const p = byId(s, action.id);
      if (!p) return state;
      if (p.alive) kill(s, p.id, "manual");
      else {
        const event = (s.deathEvents ?? []).find((d) => d.id === p.death?.eventId);
        if (event) event.revived = { night: s.isNight, n: s.isNight ? s.night : s.day, at: Date.now() };
        p.alive = true;
        p.death = null;
        log(s, `↩️ ${p.name} fue revivido manualmente.`);
      }
      return s;
    }
    case "TOGGLE_POISON": {
      const p = byId(s, action.id);
      p.poisoned = !p.poisoned;
      if (!p.poisoned && s.poisonTarget === p.id) {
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
      p.drunkAs = action.roleId === "borracho" ? action.drunkAs ?? p.drunkAs : null;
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
      fresh.scriptId = fresh.lastPlayedScriptId;
      if (action.keepPlayers && s.players.length) {
        fresh.players = s.players.map((p) => newPlayer(p.name, p.id));
        fresh.phase = "roles";
      }
      return fresh;
    }
    case "FINISH_GAME":
      if (!winCheck(state)) return state;
      s.gameId ??= uid();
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
    return { ...base, ...env.state, scriptId: enabledScriptId(env.state.scriptId), lastPlayedScriptId: enabledScriptId(env.state.lastPlayedScriptId), timer: { ...base.timer, ...env.state.timer, minutes: 5, remaining: 300000, endsAt: null, firedAt: null } };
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

