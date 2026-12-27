import { ROLES, TEAMS, rolesOfTeam } from "../data/roles.js";
import { scriptRoles, scriptRolesOfTeam } from "../data/scripts.js";

export const teamOf = (p) => (p?.role ? ROLES[p.role].team : null);
export const alignmentOf = (p) => p?.alignment === "bien" || p?.alignment === "mal" ? p.alignment :
  p?.role ? (TEAMS[teamOf(p)].good ? "bien" : "mal") : null;
export const isGood = (p) => alignmentOf(p) ? alignmentOf(p) === "bien" : null;
export const isEvil = (p) => alignmentOf(p) === "mal";
export const isDrunk = (p) => p?.role === "borracho";
/** Borracho o envenenado: la habilidad no funciona y la info puede ser falsa. */
export const isImpaired = (p) => !!p && (p.poisoned || isDrunk(p));

/** Cartas con las que el Espía o el Recluso pueden registrarse. */
export function registrationRoles(player, scriptId) {
  const teams = player?.role === "espia" ? ["civil", "forastero"]
    : player?.role === "recluso" ? ["minion", "demonio"] : null;
  if (!teams) return null;
  return scriptRoles(scriptId).filter((id) => id === player.role || teams.includes(ROLES[id].team));
}

export const byId = (state, id) => state.players.find((p) => p.id === id);
export const nameOf = (state, id) => byId(state, id)?.name ?? "—";
export const roleName = (id) => (id ? ROLES[id]?.name : "—");
export const alivePlayers = (state) => state.players.filter((p) => p.alive);
export const playersWithRole = (state, roleId) => state.players.filter((p) => p.role === roleId);
export const inPlay = (state, roleId) => state.players.some((p) => p.role === roleId);

/** Jugadores que "creen" tener ese rol: el titular real o el Borracho que cree serlo. */
export const holdersOf = (state, roleId) =>
  state.players.filter((p) => p.role === roleId || (p.role === "borracho" && p.drunkAs === roleId));

/** Rol que el jugador cree tener (el Borracho cree que es su civil). */
export const believedRole = (p) => (p?.role === "borracho" && p.drunkAs ? p.drunkAs : p?.role);

/** Opciones de los selectores de información de la primera noche. */
export const pingDisplayRoles = (team) => rolesOfTeam(team);
export const isDrunkPing = (state, id) => state.bag.includes("borracho") && state.drunkToken === id && !state.bag.includes(id);
export const pingShownRoles = (state, team, id) => scriptRolesOfTeam(state.scriptId, team)
  .filter((role) => isDrunkPing(state, id) || state.firstNightPrep?.[id]?.unrestricted || (role !== id && state.bag.includes(role)));
export const pingTargetRoles = (state, actor) => state.bag.filter((role) =>
  role !== actor && !(role === "borracho" && state.drunkToken === actor));

/** Convierte las elecciones de preparación en jugadores al terminar la asignación. */
export function firstNightData(state) {
  const data = {};
  for (const id of ["bibliotecario", "investigador", "lavandera"]) {
    const config = state.firstNightPrep?.[id];
    const receiver = state.players.find((p) => believedRole(p) === id);
    if (!receiver) continue;
    const noOutsiders = !state.bag.some((role) => ROLES[role]?.team === "forastero");
    if (id === "bibliotecario" &&
      (((isDrunkPing(state, id) || config?.unrestricted) && config?.none === true) ||
        (!isDrunkPing(state, id) && noOutsiders && config?.none !== false))) {
      data[id] = { none: true };
      continue;
    }
    if (!config) continue;
    const team = { lavandera: "civil", bibliotecario: "forastero", investigador: "minion" }[id];
    const allowed = pingTargetRoles(state, id);
    if (!pingShownRoles(state, team, id).includes(config.role)) continue;
    const drunk = isDrunkPing(state, id);
    const others = state.players.filter((p) => p.id !== receiver.id);
    let targets;
    if (drunk || config.unrestricted) {
      if (config.target1 === config.target2 || !allowed.includes(config.target1) || !allowed.includes(config.target2)) continue;
      targets = [config.target1, config.target2].map((role) => others.find((p) => p.role === role)?.id);
    } else {
      if (!allowed.includes(config.otherRole) || config.role === config.otherRole) continue;
      const second = others.find((p) => p.role === config.otherRole);
      if (!second) continue;
      const candidates = others.filter((p) => p.id !== second.id);
      const registrationRole = team === "minion" ? "recluso" : "espia";
      const first = candidates.find((p) => p.role === config.role) ??
        candidates.find((p) => p.role === registrationRole) ?? candidates[0];
      targets = [first?.id, second.id];
    }
    if (targets.every(Boolean) && targets[0] !== targets[1]) {
      data[id] = { p1: targets[0], p2: targets[1], role: config.role };
    }
  }
  return data;
}

export const votesNeeded = (state) => Math.ceil(alivePlayers(state).length / 2);

/** Pares de jugadores malvados sentados juntos (ronda circular, vivos o muertos). */
export function chefPairs(state) {
  const ps = state.players;
  const n = ps.length;
  if (n < 2) return 0;
  let pairs = 0;
  for (let i = 0; i < n; i++) {
    if (isEvil(ps[i]) && isEvil(ps[(i + 1) % n])) pairs++;
  }
  return pairs;
}

/** Cada pareja puede registrar al Recluso o al Espía de forma independiente. */
export function chefResults(state) {
  const players = state.players;
  if (players.length < 2) return [0];
  const flexible = (p) => p.role === "recluso" || p.role === "espia";
  let results = new Set([0]);
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    const b = players[(i + 1) % players.length];
    const canCount = (flexible(a) || isEvil(a)) && (flexible(b) || isEvil(b));
    const mustCount = !flexible(a) && !flexible(b) && isEvil(a) && isEvil(b);
    const next = new Set();
    for (const count of results) {
      if (!mustCount) next.add(count);
      if (canCount) next.add(count + 1);
    }
    results = next;
  }
  return [...results].sort((a, b) => a - b);
}

/** Vecinos vivos más cercanos a cada lado. */
export function aliveNeighbors(state, id) {
  const ps = state.players;
  const n = ps.length;
  const i = ps.findIndex((p) => p.id === id);
  if (i < 0) return [];
  const found = [];
  for (let k = 1; k < n; k++) {
    const p = ps[(i - k + n) % n];
    if (p.alive && p.id !== id) {
      found.push(p);
      break;
    }
  }
  for (let k = 1; k < n; k++) {
    const p = ps[(i + k) % n];
    if (p.alive && p.id !== id) {
      if (!found.some((f) => f.id === p.id)) found.push(p);
      break;
    }
  }
  return found;
}

export function empathCount(state, id) {
  return aliveNeighbors(state, id).filter(isEvil).length;
}

/** Cantidades posibles si el Recluso o el Espía se registran como Bien o Mal. */
export function empathResults(state, id) {
  const neighbors = aliveNeighbors(state, id);
  const flexible = neighbors.filter((p) => p.role === "recluso" || p.role === "espia").length;
  const fixed = neighbors.filter((p) => p.role !== "recluso" && p.role !== "espia" && isEvil(p)).length;
  return Array.from({ length: flexible + 1 }, (_, i) => fixed + i);
}

export function fortuneResult(state, ids) {
  const isPositive = (id) => {
    const p = byId(state, id);
    return p && (
      p.role === "diablillo" ||
      state.redHerring === p.role ||
      state.redHerringPlayer === id
    );
  };
  const recluse = ids.find((id) => byId(state, id)?.role === "recluso");
  if (recluse) {
    const other = ids.find((id) => id !== recluse);
    return other && isPositive(other) ? "Sí" : "Sí / No";
  }
  return ids.some(isPositive) ? "Sí" : "No";
}

export const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const minionBluffsFor = (state, roleId) =>
  (state.minionBluffMode === "individual" ? state.minionBluffsByRole?.[roleId] ?? [] : state.minionBluffs ?? []).filter(Boolean);

export function sameBluffs(a, b) {
  return a.length === 3 && b.length === 3 && new Set(a).size === 3 &&
    new Set(b).size === 3 && a.every((role) => b.includes(role));
}

/** Roles buenos que no están en la bolsa ni como falso rol del Borracho. */
export function goodRolesNotInPlay(state) {
  const used = new Set([...state.bag, state.drunkToken].filter(Boolean));
  return [...scriptRolesOfTeam(state.scriptId, "civil"), ...scriptRolesOfTeam(state.scriptId, "forastero")].filter((r) => !used.has(r));
}

/**
 * Sugerencia para Lavandera / Bibliotecario / Investigador.
 * Si quien recibe la info está borracho/envenenado se sugiere info falsa.
 */
export function suggestPingInfo(state, team, receiverId) {
  const receiver = byId(state, receiverId);
  const others = state.players.filter((p) => p.id !== receiverId);
  const impaired = isImpaired(receiver);
  const targets = others.filter((p) => teamOf(p) === team);
  if (!impaired) {
    if (!targets.length) return { none: true };
    const t = pick(targets);
    const decoy = pick(others.filter((p) => p.id !== t.id));
    const pair = shuffle([t.id, decoy?.id].filter(Boolean));
    return { p1: pair[0], p2: pair[1], role: t.role };
  }
  // Info falsa: un rol del equipo y 2 jugadores que no lo tienen.
  const role = pick(scriptRolesOfTeam(state.scriptId, team));
  const pair = shuffle(others.filter((p) => p.role !== role)).slice(0, 2);
  return { p1: pair[0]?.id, p2: pair[1]?.id, role, fake: true };
}

// ---------------------------------------------------------------------------
// Orden de la noche
// ---------------------------------------------------------------------------

export const FIRST_NIGHT = [
  "_dusk",
  "_minions",
  "_demon",
  "_minion_bluffs",
  "envenenador",
  "espia",
  "lavandera",
  "bibliotecario",
  "investigador",
  "chef",
  "empatica",
  "adivina",
  "mayordomo",
  "_rose",
  "_dawn",
];

export const OTHER_NIGHTS = [
  "_dusk",
  "envenenador",
  "monje",
  "espia",
  "_newdemon",
  "diablillo",
  "criador",
  "sepulturero",
  "empatica",
  "adivina",
  "mayordomo",
  "_rose",
  "_dawn",
];

export const diedThisNight = (state, n) =>
  state.players.filter((p) => !p.alive && p.death?.when === "noche" && p.death?.n === n);

/** Estado de vida por identificador, independiente del orden de los asientos. */
export const lifeSnapshot = (players) =>
  Object.fromEntries(players.map((p) => [p.id, p.alive]));

export function lifeChanges(players, before, after = lifeSnapshot(players)) {
  if (!before) return null;
  return {
    revived: players.filter((p) => before[p.id] === false && after[p.id] === true),
    died: players.filter((p) => before[p.id] === true && after[p.id] === false),
  };
}

/**
 * Pasos de la noche n. Cada paso: { id, role, holders, title, active, skipReason }.
 * Los roles que no están en juego no aparecen; los que no despiertan se muestran tachados.
 */
export function nightSteps(state, n) {
  const order = n === 1 ? FIRST_NIGHT : OTHER_NIGHTS;
  const steps = [];
  const evil = state.players.filter(isEvil);

  for (const id of order) {
    if (id === "_dusk") {
      steps.push({ id, title: "Anochecer", icon: "🌙", active: true });
      continue;
    }
    if (id === "_dawn") {
      steps.push({ id, title: "Amanecer", icon: "🌅", active: true });
      continue;
    }
    if (id === "_rose") {
      const changes = lifeChanges(state.players, state.nights?.[n]?.lifeStart);
      const dead = changes?.died ?? diedThisNight(state, n);
      steps.push({
        id,
        title: "Colocar Rosa",
        icon: "🌹",
        active: dead.length > 0,
        skipReason: dead.length ? null : "Nadie murió esta noche: no hace falta colocar una rosa.",
      });
      continue;
    }
    if (id === "_minions") {
      const minions = state.players.filter((p) => teamOf(p) === "minion");
      if (!minions.length) continue;
      steps.push({
        id,
        title: "Reconocimiento del equipo del Mal",
        icon: "😈👥",
        holders: minions.map((p) => p.id),
        active: true,
      });
      continue;
    }
    if (id === "_demon") {
      const demons = playersWithRole(state, "diablillo");
      if (!demons.length) continue;
      steps.push({
        id,
        title: "Bluffs del Demonio",
        icon: "😈",
        holders: demons.map((p) => p.id),
        active: true,
      });
      continue;
    }
    
    if (id === "_minion_bluffs") {
      const minions = state.players.filter((p) => teamOf(p) === "minion");
      if (!minions.length || !inPlay(state, "buchon")) continue;

      steps.push({
        id,
        title: "Bluffs de los Minions",
        icon: "👥",
        holders: minions.map((p) => p.id),
        active: true,
      });
      continue;
    }

    if (id === "_newdemon") {
      if (!state.pendingNewDemon) continue;
      if (state.roleChanges?.some((c) => c.night === n && c.playerId === state.pendingNewDemon && c.roleId === "diablillo")) continue;
      steps.push({
        id,
        title: "Nuevo Demonio",
        icon: "💋",
        holders: [state.pendingNewDemon],
        active: true,
      });
      continue;
    }

    // Pasos de rol
    const holders = holdersOf(state, id);
    if (!holders.length) continue;
    const role = ROLES[id];
    let active = holders.some((p) => p.alive);
    let skipReason = active ? null : "Muerto: no se despierta";

    if (id === "criador") {
      const died = holders.some((p) => !p.alive && p.death?.when === "noche" && p.death?.n === n);
      active = died;
      skipReason = died ? null : "Solo se despierta si murió esta noche.";
    }
    if (id === "sepulturero" && active) {
      const ex = state.lastExecution;
      if (!ex || ex.day !== n - 1) {
        active = false;
        skipReason = "Hoy no hubo ejecución.";
      }
    }
    if (id === "diablillo" && evil.length === 0) active = false;

    steps.push({
      id,
      role: id,
      title: role.name,
      icon: role.icon,
      holders: holders.map((p) => p.id),
      active,
      skipReason,
    });
  }
  const duskPlayers = new Set();
  const changes = (state.roleChanges ?? []).filter((c) => {
    if (c.night !== n) return false;
    if (c.afterStepId !== "_dusk") return true;
    if (duskPlayers.has(c.playerId)) return false;
    duskPlayers.add(c.playerId);
    return true;
  });
  const inserted = new Set();
  const result = [];
  const append = (step) => {
    result.push(step);
    for (const change of changes) {
      if (change.afterStepId !== step.id || inserted.has(change.id)) continue;
      inserted.add(change.id);
      append({
        id: `_rolechange_${change.id}`, title: "Cambio de Rol", icon: "🔄",
        holders: [change.playerId], active: true, roleChange: change,
      });
    }
  };
  for (const step of steps) {
    for (const change of changes) {
      const anchor = order.indexOf(change.afterStepId);
      const position = order.indexOf(step.id);
      // Si el rol de origen desapareció, conservar su posición en el orden nocturno.
      if (!inserted.has(change.id) && anchor >= 0 && position > anchor) {
        inserted.add(change.id);
        append({
          id: `_rolechange_${change.id}`, title: "Cambio de Rol", icon: "🔄",
          holders: [change.playerId], active: true, roleChange: change,
        });
      }
    }
    append(step);
  }
  return result;
}

/** Condiciones de victoria derivadas del estado (además de las que disparan alertas). */
export function winCheck(state) {
  if (state.phase !== "game") return null;
  if (state.winner) return state.winner;
  const demons = playersWithRole(state, "diablillo");
  if (demons.length && demons.every((p) => !p.alive)) {
    return { team: "bien", reason: "El Demonio está muerto." };
  }
  const alive = alivePlayers(state);
  if (alive.length <= 2 && alive.some((p) => p.role === "diablillo")) {
    return { team: "mal", reason: "Quedan solo 2 jugadores vivos." };
  }
  return null;
}

export const phaseLabel = (state) =>
  state.phase !== "game" ? "Preparación" : state.isNight ? `Noche ${state.night}` : `Día ${state.day}`;
