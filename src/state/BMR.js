// Reglas de Bad Moon Rising: protecciones, muertes y marcas del grimorio.
// Funciones puras sobre el estado: las usan el reducer y la UI.
import { ROLES, TEAMS } from "../data/roles.js";
import {
  aliveNeighbors,
  byId,
  drunkSources,
  holdersOf,
  isAliveReally,
  isDemon,
  isGood,
  isImpaired,
  isRedHerring,
  nightData,
  teamOf,
} from "./logic.js";

/** Habilidad funcionando: vivo, sobrio y sano. */
export const working = (state, p) => !!p && p.alive && !isImpaired(p, state);
const workingHolder = (state, roleId) => holdersOf(state, roleId).find((p) => working(state, p)) ?? null;

/** La Dama del Té que protege a este jugador (sus 2 vecinos vivos son buenos), si hay. */
export function teaLadyProtector(state, id) {
  for (const tl of holdersOf(state, "tealady")) {
    if (!working(state, tl)) continue;
    const nb = aliveNeighbors(state, tl.id);
    if (nb.length === 2 && nb.every(isGood) && nb.some((p) => p.id === id)) return tl;
  }
  return null;
}

/** Jugadores protegidos por el Posadero en la noche n (vacío si su habilidad falló). */
export function innkeeperSafe(state, n) {
  const d = nightData(state, n, "innkeeper");
  const inn = holdersOf(state, "innkeeper")[0];
  if (!working(state, inn) || d.sober === false || !d.p1) return [];
  // Si el Posadero se eligió a sí mismo y quedó borracho, la protección no funciona.
  if (d.drunk && d.drunk === inn.id) return [];
  return [d.p1, d.p2].filter(Boolean);
}

/** Protección del Abogado del Diablo para la ejecución del día `day` (elegido la noche `day`). */
export function devilsAdvocateProtection(state, day) {
  const d = nightData(state, day, "devilsadvocate");
  if (!d.target || d.sober === false) return null;
  const da = holdersOf(state, "devilsadvocate").find((p) => working(state, p));
  if (!da) return null;
  return { target: d.target, by: da };
}

/** El Exorcista eligió al Demonio esta noche (con la habilidad funcionando). */
export function exorcistBlocks(state, n) {
  const d = nightData(state, n, "exorcist");
  const t = byId(state, d.target);
  const exorcist = holdersOf(state, "exorcist").find((p) => working(state, p));
  return !!t && !!exorcist && isDemon(t) && d.sober !== false;
}

export const isProtectedTonight = (state, id) => state.isNight && innkeeperSafe(state, state.night).includes(id);

/**
 * ¿Muere este jugador si lo intentan matar por `cause`?
 * Devuelve { verdict: "dies" | "survives" | "maybe", effect: "kill" | "fool" | "zombuul" | "none", reason }.
 *  - effect "fool": el Bufón no muere y pierde su habilidad.
 *  - effect "zombuul": el Zombuul "muere" (se anuncia), pero sigue vivo y cuenta como muerto.
 *  - verdict "maybe": decide el Moderador (Pacifista).
 */
export function deathCheck(state, id, cause) {
  const p = byId(state, id);
  const r = (verdict, effect, reason) => ({ verdict, effect, reason });
  if (!p) return r("survives", "none", "—");
  if (!isAliveReally(p)) return r("survives", "none", `${p.name} ya está muerto.`);

  const zombuulFirst = p.role === "zombuul" && !p.spent && !p.fakeDead && !isImpaired(p, state);
  const zombuulMsg = `Es el Zombuul y es su 1ª muerte: anunciá que murió, pero sigue vivo (cuenta como muerto).`;

  if (cause === "asesino") {
    if (zombuulFirst) return r("dies", "zombuul", zombuulMsg);
    return r("dies", "kill", `${p.name} muere: el Asesino ignora toda protección.`);
  }

  if (p.role === "sailor" && !isImpaired(p, state)) return r("survives", "none", "Es el Marinero y está sobrio: no puede morir.");
  const tl = teaLadyProtector(state, id);
  if (tl) return r("survives", "none", `Es vecino de la Dama del Té (${tl.name}) y sus 2 vecinos son buenos: no puede morir.`);
  if (isProtectedTonight(state, id)) return r("survives", "none", "El Posadero lo protegió esta noche: no puede morir.");

  let effect = "kill";
  let reason = `${p.name} muere.`;
  if (p.role === "fool" && !p.spent && !isImpaired(p, state)) {
    effect = "fool";
    reason = "Es la 1ª muerte del Bufón: no muere y pierde su habilidad. Si lo ejecutaron, anunciá que fue ejecutado pero sigue vivo.";
  } else if (zombuulFirst) {
    effect = "zombuul";
    reason = zombuulMsg;
  }

  if (cause === "ejecucion") {
    const da = devilsAdvocateProtection(state, state.day);
    if (da?.target === id) return r("survives", "none", `El Abogado del Diablo (${da.by.name}) lo eligió anoche: es ejecutado pero no muere.`);
    const pac = workingHolder(state, "pacifist");
    if (pac && isGood(p) && effect === "kill")
      return r("maybe", effect, `Es bueno y la Pacifista (${pac.name}) está en juego: podés decidir que sobreviva (no abuses, ~1 vez por partida).`);
  }
  return r(effect === "kill" ? "dies" : "survives", effect, reason);
}

/** Texto para anunciar el resultado de una ejecución sin revelar el motivo. */
export const survivedExecutionText = "Anunciá: «fue ejecutado, pero no muere». No digas por qué.";

/** Jugadores que despertaron esta noche por su propia habilidad (para la Mucama). */
export function wokeTonight(state, n, id) {
  const woke = state.nights?.[n]?.woke ?? {};
  return Object.entries(woke)
    .filter(([, ids]) => ids.includes(id))
    .map(([stepId]) => stepId);
}

/** Forasteros en juego (para el Padrino en la 1ª noche). */
export const outsidersInPlay = (state) => state.players.filter((p) => teamOf(p) === "forastero");

/** Marcas (ícono, descripción) que se ven en la ronda y en el grimorio. */
export function statusMarks(state, p, showRoles = true) {
  const items = [];
  if (!showRoles) return items;
  if (p.poisoned) items.push(["🧪", state.pukkaTarget === p.id ? "Envenenado por el Pukka" : "Envenenado"]);
  const sources = drunkSources(p, state).filter((s) => s !== "minstrel");
  if (sources.length) items.push(["🍺", `Borracho (${sources.map(drunkSourceLabel).join(", ")})`]);
  if (isRedHerring(state, p)) items.push(["🔮", "Falso positivo de la Adivina"]);
  if (state.grandchild === p.id) items.push(["👶", "Nieto de la Abuela"]);
  if (p.fakeDead) items.push(["🧟", "Zombuul: cuenta como muerto pero está vivo"]);
  if (p.spent && p.role && ["fool", "courtier", "professor", "assassin", "zombuul"].includes(p.role)) items.push(["⛔", "Ya usó su habilidad"]);
  if (p.alignment && p.role) {
    const def = isGoodByTeam(p);
    if ((p.alignment === "bien") !== def) items.push(["🔄", p.alignment === "bien" ? "Ahora es Bueno" : "Ahora es Malvado"]);
  }
  if (p.alive && teaLadyProtector(state, p.id)) items.push(["☕", "No puede morir (Dama del Té)"]);
  if (isProtectedTonight(state, p.id)) items.push(["🛏️", "Protegido por el Posadero esta noche"]);
  if (!state.isNight) {
    const da = devilsAdvocateProtection(state, state.day);
    if (da?.target === p.id) items.push(["🛡️", "Si lo ejecutan hoy, no muere (Abogado del Diablo)"]);
  }
  if (p.role === "po" && state.poCharged) items.push(["⚡", "El Po elige a 3 la próxima vez"]);
  if (state.moonchild?.target === p.id) items.push([ROLES.moonchild.icon, "Elegido por el Hijo de la Luna"]);
  return items;
}

const isGoodByTeam = (p) => !!TEAMS[ROLES[p.role]?.team]?.good;

export const DRUNK_LABELS = {
  borracho: "Borracho",
  sailor: "Marinero",
  innkeeper: "Posadero",
  goon: "Matón",
  courtier: "Cortesano",
  minstrel: "Juglar",
  manual: "manual",
};
export const drunkSourceLabel = (s) => DRUNK_LABELS[s] ?? s;
