import { ROLES, TEAMS, rolesOfTeam } from "../data/roles.js";
import { scriptRoles, scriptRolesOfTeam } from "../data/scripts.js";
import { BMR_FIRST_NIGHT, BMR_OTHER_NIGHTS } from "../data/rolesBMR.js";

export const teamOf = (p) => (p?.role ? ROLES[p.role].team : null);
export const alignmentOf = (p) => p?.alignment === "bien" || p?.alignment === "mal" ? p.alignment :
  p?.role ? (TEAMS[teamOf(p)].good ? "bien" : "mal") : null;
export const isGood = (p) => alignmentOf(p) ? alignmentOf(p) === "bien" : null;
export const isEvil = (p) => alignmentOf(p) === "mal";
export const isDemon = (p) => teamOf(p) === "demonio";
export const demonsOf = (state) => state.players.filter(isDemon);
export const isAliveReally = (p) => !!p && (p.alive || p.fakeDead);
export function drunkSources(p, state, depth = 0) {
  if (!p) return [];
  const sources = p.role === "borracho" ? ["borracho"] : [];
  for (const effect of p.drunk ?? []) {
    if (effect.by && state && depth < 3) {
      const source = byId(state, effect.by);
      if (!source || !isAliveReally(source) || source.role !== effect.source ||
        (effect.instance && source.roleInstance !== effect.instance) || isImpaired(source, state, depth + 1)) continue;
    }
    sources.push(effect.source);
  }
  if (state?.minstrel && p.id !== state.minstrel.by) {
    const minstrel = byId(state, state.minstrel.by);
    if (minstrel?.alive && minstrel.role === "minstrel" && (depth >= 3 || !isImpaired(minstrel, state, depth + 1))) sources.push("minstrel");
  }
  return sources;
}
export const isDrunk = (p, state) => drunkSources(p, state).length > 0;
export const isPoisoned = (p, state, depth = 0) => {
  if (!p) return false;
  let poisoned = !!p.poisoned;
  if (poisoned && p.poisonedBy && state && depth < 3) {
    const source = byId(state, p.poisonedBy.id);
    poisoned = !!source && isAliveReally(source) && source.role === "pukka" &&
      source.roleInstance === p.poisonedBy.instance && !isImpaired(source, state, depth + 1);
  }
  return poisoned;
};
/** Borracho o envenenado: la habilidad no funciona y la info puede ser falsa. */
export const isImpaired = (p, state, depth = 0) =>
  !!p && (isPoisoned(p, state, depth) || drunkSources(p, state, depth).length > 0);

/** Estado efectivo al actuar. El rol Borracho se distingue de la embriaguez causada por una habilidad. */
export function actorStatus(p, state) {
  if (!p) return null;
  const roleDrunk = p.role === "borracho";
  const sources = drunkSources(p, state);
  const poisoned = isPoisoned(p, state);
  const drunk = (roleDrunk ? sources.slice(1) : sources).length > 0;
  return { poisoned, drunk, roleDrunk, sober: !poisoned && !drunk && !roleDrunk };
}
export const impairedLabel = (p, state) => {
  const drunk = isDrunk(p, state);
  return drunk && p.poisoned ? "borracho y envenenado" : drunk ? "borracho" : p?.poisoned ? "envenenado" : "sobrio";
};

/** Cartas con las que el Espía o el Recluso pueden registrarse. */
export function registrationRoles(player, scriptId) {
  const teams = player?.role === "espia" ? ["civil", "forastero"]
    : player?.role === "recluso" ? ["minion", "demonio"] : null;
  if (!teams) return null;
  return scriptRoles(scriptId).filter((id) => id === player.role || teams.includes(ROLES[id].team));
}

/** Roles ofrecidos por el selector de información del Criador y el Sepulturero. */
export function revealRoleOptions(state, actor, subject) {
  if (!subject) return null;
  if (isImpaired(actor, state)) return scriptRoles(state.scriptId);
  const roles = registrationRoles(subject, state.scriptId);
  return roles ? roles.filter((role) => scriptRoles(state.scriptId).includes(role)) : null;
}

export const byId = (state, id) => state.players.find((p) => p.id === id);
export const nameOf = (state, id) => byId(state, id)?.name ?? "—";
export const roleName = (id) => (id ? ROLES[id]?.name : "—");
export const alivePlayers = (state) => state.players.filter((p) => p.alive);
export const playersWithRole = (state, roleId) => state.players.filter((p) => p.role === roleId);
export const inPlay = (state, roleId) => state.players.some((p) => p.role === roleId);
export const nightData = (state, n, stepId) => state.nights?.[n]?.data?.[stepId] ?? {};
export const LUNATIC_PICKS = { zombuul: 1, pukka: 1, shabaloth: 2, po: 3 };
export const isRedHerring = (state, p) => state.redHerringPlayer === p.id;
export const diedOnDay = (state, day) => (state.deathEvents?.length
  ? state.deathEvents.filter((event) => event.phase === "dia" && event.round === day)
    .map((event) => ({ ...byId(state, event.playerId), role: event.roleId })).filter((player) => player.id)
  : state.players.filter((p) => p.death?.when === "dia" && p.death.n === day));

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

/** Información que correspondería si la habilidad funcionara normalmente. */
export function calculatedNightValues(state, stepId, actorId) {
  if (stepId === "chef") return chefResults(state).map(String);
  if (stepId === "empatica") return empathResults(state, actorId).map(String);
  if (stepId === "adivina") {
    const d = state.nights?.[state.night]?.data?.adivina ?? {};
    if (!d.p1 || !d.p2 || d.p1 === d.p2) return [];
    return fortuneResult(state, [d.p1, d.p2]).toUpperCase().split(" / ");
  }
  if (stepId === "chambermaid") {
    const d = state.nights?.[state.night]?.data?.chambermaid ?? {};
    if (!d.p1 || !d.p2 || d.p1 === d.p2) return [];
    const woke = Object.values(state.nights?.[state.night]?.woke ?? {});
    return [String([d.p1, d.p2].filter((id) => woke.some((ids) => ids.includes(id))).length)];
  }
  return [];
}

/** Opciones que puede comunicar el Moderador. */
export function calculatedNightOptions(state, stepId, actorId) {
  const calculated = calculatedNightValues(state, stepId, actorId);
  if (!calculated.length || !isImpaired(byId(state, actorId), state)) return calculated;
  if (stepId === "adivina") return ["SÍ", "NO"];
  if (stepId === "empatica" || stepId === "chambermaid") return ["0", "1", "2"];
  if (stepId === "chef") return Array.from({ length: state.players.filter(isEvil).length + 1 }, (_, i) => String(i));
  return calculated;
}

// Interruptor de desarrollo para las pruebas nocturnas.
// Cambialo a false para permitir avanzar aunque falten elecciones requeridas.
// En uso normal debe permanecer en true.
export const BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES = false;

export function hasPendingNightChoice(state, stepId) {
  if (!BLOCK_NIGHT_ADVANCE_WITH_PENDING_CHOICES) return false;
  if (!state.isNight) return false;
  const night = state.night;
  const step = nightSteps(state, night).find((s) => s.id === stepId);
  if (!step?.active) return false;
  const d = state.nights?.[night]?.data?.[stepId] ?? {};

  const baseSlots = {
    envenenador: ["target"], monje: ["target"], mayordomo: ["target"], diablillo: ["target"],
    criador: ["target"], adivina: ["p1", "p2"], lavandera: ["p1", "p2"],
    bibliotecario: ["p1", "p2"], investigador: ["p1", "p2"],
  };
  let requiredSlots = baseSlots[stepId] ?? [];

  if (state.scriptId === "bad-moon-rising") {
    const fixedSlots = {
      sailor: ["target"], innkeeper: ["p1", "p2"], gambler: ["target"],
      devilsadvocate: ["target"], exorcist: ["target"], zombuul: ["target"],
      pukka: ["target"], shabaloth: ["p1", "p2"],
      godfather: ["target"], gossip: ["target"],
      chambermaid: ["p1", "p2"],
    };
    requiredSlots = fixedSlots[stepId] ?? [];
    if (stepId === "po") {
      requiredSlots = d.mode === "none" ? [] : state.poCharged || d.wasCharged
        ? ["p1", "p2", "p3"] : ["target"];
    }
    if (stepId === "_lunatic_info") {
      const count = Math.max(1, state.players.filter((p) => teamOf(p) === "minion").length);
      requiredSlots = Array.from({ length: count }, (_, i) => `m${i + 1}`);
      if ((d.bluffs ?? []).filter(Boolean).length < 3) return true;
    } else if (stepId.startsWith("_lunatic_")) {
      const lunatic = byId(state, step.holders?.[0]);
      const count = lunatic?.drunkAs === "po"
        ? ((d.wasCharged ?? state.lunaticPoCharged) ? 3 : 1)
        : ({ zombuul: 1, pukka: 1, shabaloth: 2, po: 3 }[lunatic?.drunkAs] ?? 1);
      requiredSlots = d.mode === "none" ? [] : Array.from({ length: count }, (_, i) => `c${i + 1}`);
    }
    if (stepId === "_revived_first_night" && state.nights?.[night]?.revivedRoles?.some((entry) => entry.roleId === "lunatic")) {
      const count = Math.max(1, state.players.filter((p) => teamOf(p) === "minion").length);
      requiredSlots = Array.from({ length: count }, (_, i) => `m${i + 1}`);
      if ((d.bluffs ?? []).filter(Boolean).length < 3) return true;
    }
    if (stepId === "godfather" && night === 1) requiredSlots = [];
    if (stepId === "professor" && d.used) requiredSlots = [];

    if (["zombuul", "pukka", "shabaloth", "po"].includes(stepId)) {
      const exData = state.nights?.[night]?.data?.exorcist ?? {};
      const target = byId(state, exData.target);
      const exorcist = holdersOf(state, "exorcist").find((p) => isAliveReally(p) && !isImpaired(p, state));
      if (target && isDemon(target) && exorcist && exData.sober !== false) requiredSlots = [];
    }
  }

  if (stepId === "bibliotecario") {
    const receiver = holdersOf(state, stepId).find(isAliveReally);
    if (receiver && !isImpaired(receiver, state) && (d.none || (!d.role && !state.players.some((p) => teamOf(p) === "forastero" && p.id !== receiver.id)))) {
      requiredSlots = [];
    }
  }
  if (["lavandera", "bibliotecario", "investigador"].includes(stepId)) {
    const receiver = holdersOf(state, stepId).find(isAliveReally);
    const zeroLibrary = stepId === "bibliotecario" && receiver && !isImpaired(receiver, state) &&
      (d.none || (!d.role && !state.players.some((p) => teamOf(p) === "forastero" && p.id !== receiver.id)));
    if (!zeroLibrary && !d.role) return true;
  }
  if (requiredSlots.some((key) => !d[key])) return true;
  if (stepId === "diablillo" && d.target && !d.resolved) return true;

  if (state.scriptId === "bad-moon-rising") {
    if (stepId === "gambler" && !d.guess) return true;
    if (["sailor", "innkeeper"].includes(stepId)) {
      const actor = holdersOf(state, stepId).find(isAliveReally);
      if (actor && !isImpaired(actor, state)) {
        const hasTargets = stepId === "sailor" ? !!d.target : !!d.p1 && !!d.p2;
        const drunkTargetSelected = stepId === "sailor"
          ? d.drunk === actor.id || d.drunk === d.target
          : [d.p1, d.p2].includes(d.drunk);
        if (hasTargets && !drunkTargetSelected) return true;
      }
    }
    if (["zombuul", "shabaloth", "po", "assassin", "godfather", "gossip"].includes(stepId)) {
      const keys = stepId === "shabaloth" ? ["p1", "p2"]
        : stepId === "po" && (state.poCharged || d.wasCharged) ? ["p1", "p2", "p3"]
          : stepId === "po" && d.mode === "none" ? [] : ["target"];
      if (keys.some((key) => d[key] && !d[`res_${key}`])) return true;
    }
    if (stepId === "pukka" && d.prev && !holdersOf(state, "pukka").some((p) => isImpaired(p, state)) && !d.res_prev) return true;
    if (stepId === "professor" && d.target && !d.used) return true;
  }

  if (["criador", "sepulturero"].includes(stepId)) {
    const subject = byId(state, stepId === "criador" ? d.target : state.lastExecution?.id);
    const actors = holdersOf(state, stepId);
    const actor = stepId === "criador" ? actors.find((p) => p.death?.when === "noche" && p.death?.n === night) ?? actors.find(isAliveReally) : actors.find(isAliveReally);
    if (stepId === "criador" && actor && !subject) return true;
    const options = revealRoleOptions(state, actor, subject);
    return !!actor && !!options?.length && (!options.includes(d.shownRole) || (!!d.shownFor && d.shownFor !== subject?.id));
  }
  if (!["chef", "empatica", "adivina", "chambermaid"].includes(stepId)) return false;
  const choices = state.nights?.[night]?.infoChoices?.[stepId] ?? {};
  return holdersOf(state, stepId).filter(isAliveReally).some((p) => {
    const options = calculatedNightOptions(state, stepId, p.id);
    if (["adivina", "chambermaid"].includes(stepId) && !options.length) return true;
    const choice = choices[p.id];
    return options.length > 1 && (!choice || choice.options.join("|") !== options.join("|") || !options.includes(choice.value));
  });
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

const notificationStep = (change) => change.kind === "alignment"
  ? { id: `_alignmentchange_${change.id}`, title: "Cambio de Alineación", icon: "🎭",
    holders: [change.playerId], active: true, alignmentChange: change }
  : { id: `_rolechange_${change.id}`, title: "Cambio de Rol", icon: "🔄",
    holders: [change.playerId], active: true, roleChange: change };

const nightNotifications = (state, n) => [
  ...(state.roleChanges ?? []).filter((change) => change.night === n).map((change) => ({ ...change, kind: "role" })),
  ...(state.alignmentChanges ?? []).filter((change) => change.night === n).map((change) => ({ ...change, kind: "alignment" })),
];

function bmrNightSteps(state, n) {
  const order = n === 1 ? BMR_FIRST_NIGHT : BMR_OTHER_NIGHTS;
  const lunatic = playersWithRole(state, "lunatic")[0];
  const demon = demonsOf(state).find(isAliveReally);
  const steps = [];
  const special = {
    _dusk: ["Anochecer", "🌙"], _minions: ["Reconocimiento del equipo del Mal", "😈👥"],
    _lunatic_info: ["Bluffs del Lunático", "🌀"], _demon: ["Bluffs del Demonio", "😈"],
    _demon_lunatic: ["Informar al Demonio sobre el Lunático", "🌀"],
    _minstrel_cleanup: ["Quitar borrachera del Juglar", ROLES.minstrel.icon],
    _minstrel_check: ["Juglar: ejecución de un Minion", ROLES.minstrel.icon],
    _sailor_cleanup: ["Quitar borrachera del Marinero", "⚓"],
    _innkeeper_cleanup: ["Quitar borrachera del Posadero", "🛏️"],
    _goon_cleanup: ["Quitar borrachera del Matón", "🥊"],
    _courtier_tick: ["Avanzar borrachera del Cortesano", ROLES.courtier.icon],
    _lunatic_po: ["Lunático (Po)", "🌀"],
    _lunatic_pukka: ["Lunático (Pukka)", "🌀"],
    _lunatic_shabaloth: ["Lunático (Shabaloth)", "🌀"],
    _lunatic_zombuul: ["Lunático (Zombuul)", "🌀"],
    _revived_first_night: ["Roles revividos: habilidad de primera noche", "↩️"],
    _innkeeper_protection_cleanup: ["Quitar protección del Posadero", "🛏️"],
    _rose: ["Colocar Rosa", "🌹"], _dawn: ["Amanecer", "🌅"],
  };
  for (const id of order) {
    if (id in special) {
      if (id.startsWith("_lunatic_") && id !== "_lunatic_info" && (!lunatic || lunatic.drunkAs !== id.slice(9))) continue;
      if (["_lunatic_info", "_demon_lunatic"].includes(id) && !lunatic) continue;
      if (id === "_revived_first_night" && !state.nights?.[n]?.revivedRoles?.length) continue;
      if (id === "_demon" && !demon) continue;
      if (id === "_minions" && !state.players.some((p) => teamOf(p) === "minion")) continue;
      const roleForStep = { _minstrel_cleanup: "minstrel", _minstrel_check: "minstrel",
        _sailor_cleanup: "sailor", _innkeeper_cleanup: "innkeeper", _goon_cleanup: "goon",
        _courtier_tick: "courtier", _innkeeper_protection_cleanup: "innkeeper" }[id];
      if (roleForStep && !inPlay(state, roleForStep)) continue;
      const dead = lifeChanges(state.players, state.nights?.[n]?.lifeStart)?.died ?? [];
      const active = id === "_rose" ? dead.length > 0 : id === "_minstrel_check"
        ? diedOnDay(state, n - 1).some((p) => teamOf(p) === "minion")
        : id === "_revived_first_night" ? !!state.nights?.[n]?.revivedRoles?.length
        : id === "_lunatic_zombuul" && diedOnDay(state, n - 1).length ? false
        : id.startsWith("_lunatic_") ? !!lunatic && isAliveReally(lunatic) : true;
      steps.push({ id, title: special[id][0], icon: special[id][1],
        holders: id === "_demon" || id === "_demon_lunatic" ? [demon?.id].filter(Boolean)
          : id === "_minions" ? state.players.filter((p) => teamOf(p) === "minion").map((p) => p.id)
          : id === "_revived_first_night" ? (state.nights?.[n]?.revivedRoles ?? []).map((entry) => entry.playerId)
          : id.startsWith("_lunatic_") ? [lunatic?.id].filter(Boolean) : [],
        active, skipReason: active ? null : id === "_rose" ? "Nadie murió esta noche." : "No se cumple la condición." });
      continue;
    }
    const holders = holdersOf(state, id);
    if (!holders.length) continue;
    let active = holders.some(isAliveReally);
    let skipReason = active ? null : "Muerto: no se despierta";
    if (active && ["courtier", "professor", "assassin"].includes(id) && holders.every((p) => p.spent)) {
      active = false; skipReason = "Ya usó su habilidad";
    }
    if (active && id === "zombuul" && diedOnDay(state, n - 1).length) {
      active = false; skipReason = "Hoy murió alguien: no se despierta";
    }
    if (active && id === "godfather" && n > 1 && !diedOnDay(state, n - 1).some((p) => teamOf(p) === "forastero")) {
      active = false; skipReason = "Hoy no murió ningún Forastero";
    }
    if (active && id === "gossip" && state.gossipTrue !== n - 1) {
      active = false; skipReason = "Hoy no hizo una declaración verdadera";
    }
    if (active && id === "moonchild" && !state.moonchild?.target) {
      active = false; skipReason = "No hay elección pendiente";
    }
    if (id === "moonchild" && state.moonchild?.target) {
      active = true; skipReason = null;
    }
    steps.push({ id, role: id, title: ROLES[id].name, icon: ROLES[id].icon,
      holders: holders.map((p) => p.id), active, skipReason });
  }
  const changes = nightNotifications(state, n);
  const inserted = new Set();
  const result = [];
  const append = (step) => {
    result.push(step);
    for (const change of changes) {
      if (change.afterStepId !== step.id || inserted.has(change.id)) continue;
      inserted.add(change.id);
      result.push(notificationStep(change));
    }
  };
  for (const step of steps) {
    for (const change of changes) {
      if (inserted.has(change.id)) continue;
      const anchor = order.indexOf(change.afterStepId);
      if (anchor >= 0 && order.indexOf(step.id) > anchor) {
        inserted.add(change.id);
        result.push(notificationStep(change));
      }
    }
    append(step);
  }
  return result;
}

/**
 * Pasos de la noche n. Cada paso: { id, role, holders, title, active, skipReason }.
 * Los roles que no están en juego no aparecen; los que no despiertan se muestran tachados.
 */
export function nightSteps(state, n) {
  if (state.scriptId === "bad-moon-rising") return bmrNightSteps(state, n);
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
  const changes = nightNotifications(state, n).filter((c) => {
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
      append(notificationStep(change));
    }
  };
  for (const step of steps) {
    for (const change of changes) {
      const anchor = order.indexOf(change.afterStepId);
      const position = order.indexOf(step.id);
      // Si el rol de origen desapareció, conservar su posición en el orden nocturno.
      if (!inserted.has(change.id) && anchor >= 0 && position > anchor) {
        inserted.add(change.id);
        append(notificationStep(change));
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
  const demons = demonsOf(state);
  if (demons.length && demons.every((p) => !isAliveReally(p)) && !state.mastermind) {
    return { team: "bien", reason: "El Demonio está muerto." };
  }
  const alive = state.scriptId === "bad-moon-rising" ? state.players.filter(isAliveReally) : alivePlayers(state);
  if (alive.length <= 2 && alive.some((p) => state.scriptId === "bad-moon-rising" ? isDemon(p) : p.role === "diablillo")) {
    return { team: "mal", reason: "Quedan solo 2 jugadores vivos." };
  }
  return null;
}

export const phaseLabel = (state) =>
  state.phase !== "game" ? "Preparación" : state.isNight ? `Noche ${state.night}` : `Día ${state.day}`;
