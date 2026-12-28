// Métricas de una partida terminada: el resumen que se muestra al final, se guarda en el historial y se exporta.
import { ROLES, TEAMS } from "../data/roles.js";
import { SCRIPTS } from "../data/scripts.js";
import { isGood, FIRST_NIGHT, OTHER_NIGHTS } from "./logic.js";
import { BMR_FIRST_NIGHT, BMR_OTHER_NIGHTS } from "../data/rolesBMR.js";
import { CSV_BOM, toCsv } from "../lib/csv.js";

const scriptOf = (state) => state.scriptId;
const causeLabel = (cause) => ({ ejecucion: "ejecutado", demonio: "asesinado por el Demonio", cazador: "abatido por el Cazador", virgen: "ejecutado por la habilidad de la Virgen", starpass: "se mató a sí mismo (Diablillo)", manual: "marcado manualmente como muerto" })[cause] ?? cause ?? "";
const wokeTonight = (state, n, id) => Object.entries(state.nights?.[n]?.woke ?? {})
  .filter(([, players]) => players.includes(id)).map(([step]) => step);

/** v2: suma muertes (con las de quien resucitó), cambios de rol, acciones de la noche, eventos y preparación. */
export const RECORD_VERSION = 2;

const teamOfRole = (roleId) => (roleId ? (ROLES[roleId]?.team ?? null) : null);
const goodOfRole = (roleId) => (teamOfRole(roleId) ? TEAMS[teamOfRole(roleId)].good : null);
const isDemonRole = (roleId) => teamOfRole(roleId) === "demonio";

/** Orden cronológico de las fases: Noche 1 < Día 1 < Noche 2 < … */
export const phaseOrder = (night, n) => n * 2 - (night ? 1 : 0);
export const phaseName = (night, n) => `${night ? "Noche" : "Día"} ${n}`;

/** Duración de cada fase a partir de cuándo empezó cada una; la última dura hasta el final de la partida. */
function phaseDurations(phaseLog = [], endedAt) {
  return phaseLog.map((ph, i) => {
    const end = phaseLog[i + 1]?.at ?? endedAt;
    return { night: ph.night, n: ph.n, at: ph.at ?? null, ms: end && ph.at ? Math.max(0, end - ph.at) : null };
  });
}

/** "N2" → Noche 2, "D1" → Día 1; "Prep" y "Fin" no son fases. */
function parseStamp(at) {
  const m = /^([ND])(\d+)$/.exec(at ?? "");
  return m ? { night: m[1] === "N", n: Number(m[2]) } : null;
}

// ---------------------------------------------------------------------------
// Acciones de la noche: quién eligió a quién
// ---------------------------------------------------------------------------

/** Claves de los datos de un paso que guardan a un jugador elegido (como en el store). */
const PICK_KEY = /^(target|p\d|m\d|c\d)$/;
const KEY_RANK = { target: 0, p: 1, m: 2, c: 3, prev: 4 };
const keyRank = (k) => (KEY_RANK[k] ?? KEY_RANK[k[0]] ?? 9) * 10 + (Number(k.slice(1)) || 0);

const EFFECT_RESULT = { kill: "muere", none: "no muere", fool: "no muere (Bufón)", zombuul: "«muere» (Zombuul)" };

export const DEMON_STEPS = new Set(["diablillo", "zombuul", "pukka", "shabaloth", "po"]);
const POISON_STEPS = new Set(["envenenador", "pukka"]);
const PROTECT_STEPS = new Set(["monje", "innkeeper", "devilsadvocate"]);

/**
 * Una fila por jugador elegido en cada paso de cada noche (más alguna sin jugador: el Po que no elige,
 * el personaje del Cortesano). Sale de state.nights: data (lo que cargó el Moderador) y meta (quién actuó
 * y qué rol tenía cada elegido en ese momento; ver noteStep en el store).
 */
function collectNightActions(state, seatOf) {
  const script = state.scriptId === "bad-moon-rising"
    ? { firstNight: BMR_FIRST_NIGHT, otherNights: BMR_OTHER_NIGHTS }
    : { firstNight: FIRST_NIGHT, otherNights: OTHER_NIGHTS };
  const byId = (id) => state.players.find((p) => p.id === id);
  const nameOf = (id) => byId(id)?.name ?? "?";
  const roleLabel = (r) => ROLES[r]?.name ?? r ?? "";
  const rows = [];
  const nights = Object.keys(state.nights ?? {})
    .map(Number)
    .filter((n) => n >= 1)
    .sort((a, b) => a - b);

  for (const n of nights) {
    const night = state.nights[n] ?? {};
    const data = night.data ?? {};
    const meta = night.meta ?? {};
    const order = n === 1 ? script.firstNight : script.otherNights;
    const stepIds = Object.keys(data)
      .filter((id) => ROLES[id] || (state.scriptId === "bad-moon-rising" && id.startsWith("_lunatic_")))
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));

    for (const stepId of stepIds) {
      const recordedStep = stepId.startsWith("_lunatic_") ? "lunatic" : stepId;
      const d = data[stepId] ?? {};
      const m = meta[stepId] ?? {};
      if (["lavandera", "bibliotecario", "investigador"].includes(stepId) && !meta[stepId]) continue;
      // Partidas empezadas antes de que se guardara quién actuó: quien tiene (o cree tener) el rol.
      const holder = state.players.find((p) => p.role === recordedStep || (p.role === "borracho" && p.drunkAs === recordedStep));
      const actor = m.by?.[0] ?? (holder ? { id: holder.id, role: holder.role } : null);
      const base = {
        night: n,
        order: order.indexOf(stepId) + 1,
        step: recordedStep,
        actor: seatOf(actor?.id),
        actorRole: actor?.role ?? null,
        sober: typeof d.sober === "boolean" ? d.sober : null,
      };
      const add = (slot, id, extra = {}) => {
        const pick = m.picks?.[slot];
        rows.push({
          ...base,
          slot,
          target: seatOf(id),
          targetRole: id ? (pick?.role ?? byId(id)?.role ?? null) : null,
          targetAlive: pick ? pick.alive : null,
          result: "",
          detail: "",
          at: pick?.at ?? m.at ?? null,
          ...extra,
        });
      };

      // Si al actor se le terminó el efecto (p. ej. murió el Monje), los datos ya no tienen la elección: queda en meta.
      const cancelled = (k) => !d[k] && !!m.picks?.[k]?.id;
      const keys = [
        ...new Set([
          ...Object.keys(d).filter((k) => PICK_KEY.test(k) && d[k]),
          ...Object.keys(m.picks ?? {}).filter(cancelled),
          ...Object.keys(d)
            .filter((k) => k.startsWith("res_") && d[k]?.id)
            .map((k) => k.slice(4)),
        ]),
      ]
        .filter((k) => !(stepId === "gambler" && k === "self")) // el Apostador que muere va en el detalle
        .sort((a, b) => keyRank(a) - keyRank(b));

      for (const k of keys) {
        if (cancelled(k)) {
          add(k, m.picks[k].id, { result: "sin efecto", detail: "efecto cancelado" });
          continue;
        }
        const id = d[k] ?? d[`res_${k}`]?.id;
        const targetRole = m.picks?.[k]?.role ?? byId(id)?.role ?? null;
        const failed = d.sober === false;
        const res = d[`res_${k}`];
        let result = res ? (EFFECT_RESULT[res.effect] ?? res.effect) : "";
        let detail = "";
        switch (recordedStep) {
          case "diablillo":
            if (d.newDemon && id === actor?.id) {
              result = "pase del Demonio";
              detail = `nuevo Diablillo: ${nameOf(d.newDemon)}`;
            } else if (d.resolved) {
              result = d.victim === id ? "muere" : d.victim ? "redirigido" : "no muere";
              if (d.victim && d.victim !== id) detail = `muere ${nameOf(d.victim)}`;
            }
            break;
          case "envenenador":
            result = failed ? "sin efecto" : d.sober === true ? "envenenado" : "";
            break;
          case "pukka":
            if (k === "prev") detail = "envenenado la noche anterior";
            else result = failed ? "sin efecto" : "envenenado";
            break;
          case "monje":
          case "devilsadvocate":
            result = failed ? "sin efecto" : d.sober === true ? "protegido" : "";
            break;
          case "innkeeper":
            result = failed || d.drunk === actor?.id ? "sin efecto" : d.drunk === id ? "protegido y borracho" : "protegido";
            if (d.drunk) detail = `borracho: ${nameOf(d.drunk)}`;
            break;
          case "sailor":
            result = failed ? "sin efecto" : d.drunk === id ? "borracho" : d.drunk ? "el Marinero queda borracho" : "";
            break;
          case "gambler":
            if (d.guess) {
              result = targetRole === d.guess ? "acertó" : "falló";
              detail = `adivinó: ${roleLabel(d.guess)}`;
            }
            if (d.res_self) detail += `${detail ? "; " : ""}el Apostador ${EFFECT_RESULT[d.res_self.effect] ?? d.res_self.effect}`;
            break;
          case "exorcist":
            result = failed ? "sin efecto" : isDemonRole(targetRole) ? "eligió al Demonio" : "";
            break;
          case "professor":
            result = d.revived === id ? "revive" : d.used ? "no revive" : "";
            break;
          case "lunatic":
            if (n > 1) result = "sin efecto (Lunático)";
            else if ((d.bluffs ?? []).some(Boolean)) detail = `bluffs: ${d.bluffs.filter(Boolean).map(roleLabel).join(" · ")}`;
            break;
          case "lavandera":
          case "bibliotecario":
          case "investigador":
            if (d.role) detail = `mostró: ${roleLabel(d.role)}`;
            break;
          case "criador":
            if (d.shownRole) detail = `vio: ${roleLabel(d.shownRole)}`;
            else if (d.sober === true && targetRole && !["espia", "recluso"].includes(targetRole)) detail = `vio: ${roleLabel(targetRole)}`;
            break;
          case "adivina":
            if (state.redHerringPlayer && state.redHerringPlayer === id) detail = "falso positivo";
            break;
          case "chambermaid": {
            const picks = [d.p1, d.p2].filter(Boolean);
            const real = picks.filter((pid) => wokeTonight(state, n, pid).length).length;
            result = wokeTonight(state, n, id).length ? "se despertó" : "no se despertó";
            detail = `mostró: ${d.override ?? real}`;
            break;
          }
          default:
            break;
        }
        add(k, id, { result, detail });
      }

      if (stepId === "sepulturero" && m.executed) {
        const shownRole = (!d.shownFor || d.shownFor === m.executed.id ? d.shownRole : null) ??
          (d.sober === true && !["espia", "recluso"].includes(m.executed.role) ? m.executed.role : null);
        add("ejecutado", m.executed.id, {
          targetRole: m.executed.role, targetAlive: m.executed.alive,
          detail: shownRole ? `vio: ${roleLabel(shownRole)}` : "",
          at: m.executed.at,
        });
      }

      // Elecciones que no son un jugador.
      if (stepId === "po" && d.mode === "none") add("nadie", null, { result: "no elige (la próxima elige a 3)" });
      if (stepId === "_lunatic_po" && d.mode === "none") add("nadie", null, { result: "no elige (Lunático)" });
      if (stepId === "shabaloth" && d.regurgitated) add("regurgita", d.regurgitated, { result: "revive" });
      if (stepId === "courtier" && d.used && d.role) {
        const t = state.players.find((p) => p.role === d.role);
        add("personaje", t?.id ?? null, { targetRole: d.role, result: t ? "" : "no está en juego", detail: `eligió: ${roleLabel(d.role)}` });
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Registro de la partida
// ---------------------------------------------------------------------------

/**
 * Resumen de la partida terminada (state.phase === "end"). Es un objeto plano y estable:
 * se guarda tal cual en el historial, así que no debe depender de cómo está armado el estado.
 * Los jugadores se referencian por asiento (1…n).
 */
export function gameRecord(state) {
  const winner = state.result?.team ?? null;
  const script = scriptOf(state);
  const executions = state.executions ?? [];
  const phases = phaseDurations(state.phaseLog, state.endedAt);
  const sum = (night) => phases.filter((p) => p.night === night && p.ms != null).reduce((t, p) => t + p.ms, 0);
  const seatOf = (id) => {
    const i = id ? state.players.findIndex((p) => p.id === id) : -1;
    return i >= 0 ? i + 1 : null;
  };

  const players = state.players.map((p, i) => {
    // Partidas empezadas antes de que existieran las métricas: el rol inicial se deduce.
    const startRole = p.startRole ?? p.formerRole ?? p.role;
    const finalGood = isGood(p);
    const alive = p.alive || !!p.fakeDead;
    const executed = executions.find((e) => e.id === p.id);
    return {
      seat: i + 1,
      name: p.name,
      startRole,
      finalRole: p.role,
      believedRole: p.startDrunkAs ?? p.drunkAs ?? null, // Borracho y Lunático: el rol que creían tener
      startGood: p.startAlignment ? p.startAlignment === "bien" : goodOfRole(startRole),
      finalGood,
      won: winner && finalGood != null ? finalGood === (winner === "bien") : null,
      alive,
      death: !alive && p.death ? { night: p.death.when === "noche", n: p.death.n, cause: p.death.cause } : null,
      executedDay: executed?.day ?? null,
    };
  });

  // Todas las muertes, también las de quien después resucitó y la «muerte» del Zombuul.
  const deaths = Array.isArray(state.deathEvents) ? state.deathEvents.map((d) => ({
    seat: seatOf(d.playerId), night: d.phase === "noche", n: d.round, cause: d.causeCode,
    role: d.roleId, good: d.alignment ? d.alignment === "bien" : null, at: d.recordedAt ?? null, fake: !!d.fake, revived: d.revived ?? null,
  })).filter((d) => d.seat) : state.players
    .flatMap((p, i) =>
      [...(p.pastDeaths ?? []), !p.alive && p.death ? p.death : null].filter(Boolean).map((d) => ({
        seat: i + 1,
        night: d.when === "noche",
        n: d.n,
        cause: d.cause,
        role: d.role ?? p.role,
        at: d.at ?? null,
        fake: !!d.fake,
        revived: d.revived ? { night: d.revived.night, n: d.revived.n, at: d.revived.at ?? null } : null,
      })),
    )
    .sort((a, b) => phaseOrder(a.night, a.n) - phaseOrder(b.night, b.n) || (a.at ?? 0) - (b.at ?? 0));

  const events = (state.log ?? []).map((e) => {
    const ph = parseStamp(e.at);
    const kind = e.kind ?? (/^💀/.test(e.text) ? "muerte" : /^[☀️🌙🎲]/u.test(e.text) ? "fase" : "otro");
    return { night: ph?.night ?? null, n: ph?.n ?? null, stage: ph ? null : e.at, at: e.t ?? null, kind, text: e.text };
  });

  return {
    v: RECORD_VERSION,
    id: state.gameId,
    script,
    scriptName: SCRIPTS.find((s) => s.id === script)?.name ?? script,
    moderator: state.moderator?.trim() || null,
    location: state.location?.trim() || null,
    startedAt: state.startedAt ?? null,
    endedAt: state.endedAt ?? null,
    durationMs: state.startedAt && state.endedAt ? state.endedAt - state.startedAt : null,
    nightsMs: phases.length ? sum(true) : null,
    daysMs: phases.length ? sum(false) : null,
    nights: state.night,
    days: state.day,
    winner,
    reason: state.result?.reason ?? "",
    setup: {
      redHerring: seatOf(state.redHerringPlayer ?? state.players.find((p) => p.role === state.redHerring)?.id),
      grandchild: seatOf(state.grandchild),
      demonBluffs: (state.demonBluffs ?? []).filter(Boolean),
      minionBluffs: state.players.some((p) => p.role === "buchon") ? (state.minionBluffs ?? []).filter(Boolean) : [],
    },
    executions: executions.map((e) => ({ day: e.day, seat: seatOf(e.id), effect: e.effect, role: e.role ?? null, good: e.alignment ? e.alignment === "bien" : null, at: e.at ?? null })),
    roleChanges: (state.roleChanges ?? [])
      .map((c) => ({ seat: seatOf(c.playerId), from: c.previousRole, to: c.roleId, night: c.afterStepId !== "_dusk", n: c.afterStepId === "_dusk" ? c.night - 1 : c.night, at: c.at ?? null, cause: c.cause }))
      .filter((c) => c.seat),
    phases,
    players,
    deaths,
    nightActions: collectNightActions(state, seatOf),
    events,
  };
}

// ---------------------------------------------------------------------------
// Datos derivados (para la pantalla del final y los CSV). Funcionan también con registros v1.
// ---------------------------------------------------------------------------

export function demonAttackCounts(g) {
  const resolved = new Set(["muere", "no muere", "redirigido", "pase del Demonio"]);
  const attacks = (g.nightActions ?? []).filter((a) => {
    if (!DEMON_STEPS.has(a.step)) return false;
    if (a.step === "pukka") return a.slot === "prev" && resolved.has(a.result);
    return ["target", "p1", "p2", "p3"].includes(a.slot) && resolved.has(a.result);
  });
  return { total: attacks.length, withDeath: attacks.filter((a) => ["muere", "«muere» (Zombuul)", "redirigido", "pase del Demonio"].includes(a.result)).length };
}

/** Muertes del registro; en los v1 se deducen de los jugadores (sin hora ni resurrecciones). */
export function deathsOf(g) {
  if (g.deaths) return g.deaths;
  return g.players
    .filter((p) => p.death)
    .map((p) => ({ seat: p.seat, night: p.death.night, n: p.death.n, cause: p.death.cause, role: p.finalRole, at: null, fake: false, revived: null }))
    .sort((a, b) => phaseOrder(a.night, a.n) - phaseOrder(b.night, b.n));
}

/** ¿Estaba vivo el jugador al empezar la fase? (la «muerte» del Zombuul cuenta como muerte). */
function aliveAtStart(deaths, seat, order) {
  const changes = deaths
    .filter((d) => d.seat === seat)
    .flatMap((d) => [
      { order: phaseOrder(d.night, d.n), at: d.at ?? 0, alive: false },
      ...(d.revived ? [{ order: phaseOrder(d.revived.night, d.revived.n), at: d.revived.at ?? 0, alive: true }] : []),
    ])
    .filter((c) => c.order < order)
    .sort((a, b) => a.order - b.order || a.at - b.at);
  return changes.length ? changes.at(-1).alive : true;
}

/** Una entrada por fase: duración, vivos al empezar, muertes, ejecuciones, eventos y acciones nocturnas. */
export function phaseStats(g) {
  const deaths = deathsOf(g);
  const actions = g.nightActions ?? [];
  const events = g.events ?? [];
  return g.phases.map((ph, i) => {
    const order = phaseOrder(ph.night, ph.n);
    return {
      ...ph,
      index: i + 1,
      order,
      aliveAtStart: g.players.filter((p) => aliveAtStart(deaths, p.seat, order)).length,
      deaths: deaths.filter((d) => !d.fake && phaseOrder(d.night, d.n) === order),
      executions: ph.night ? [] : g.executions.filter((e) => e.day === ph.n),
      events: events.filter((e) => e.night === ph.night && e.n === ph.n).length,
      actions: ph.night ? actions.filter((a) => a.night === ph.n).length : null,
    };
  });
}

/** Contadores por jugador a partir de las acciones nocturnas. */
function nightCounts(g) {
  const counts = new Map(g.players.map((p) => [p.seat, { chosen: 0, attacked: 0, poisoned: 0, protected: 0 }]));
  for (const a of g.nightActions ?? []) {
    const c = counts.get(a.target);
    if (!c) continue;
    c.chosen++;
    if (a.slot === "prev") continue; // el envenenado anterior del Pukka: ya se contó la noche en que lo eligió
    if (DEMON_STEPS.has(a.step) && a.target !== a.actor) c.attacked++;
    if (POISON_STEPS.has(a.step) && a.result === "envenenado") c.poisoned++;
    if (PROTECT_STEPS.has(a.step) && a.result.startsWith("protegido")) c.protected++;
  }
  return counts;
}

/** El Demonio al final: el último que pasó a ser Demonio, o el inicial. */
function finalDemonSeats(g) {
  const last = (g.roleChanges ?? []).filter((c) => isDemonRole(c.to)).at(-1);
  if (last) return [last.seat];
  return g.players.filter((p) => isDemonRole(p.startRole)).map((p) => p.seat);
}

// ---------------------------------------------------------------------------
// Formato
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");

/** "2026-12-22 21:35" en hora local: lo entienden Excel, Google Sheets y pandas. */
export function isoLocal(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** "2026-12-22 21:35:08" */
const isoLocalSec = (ms) => (ms ? `${isoLocal(ms)}:${pad(new Date(ms).getSeconds())}` : "");

export const minutesOf = (ms) => (ms == null ? null : Math.round(ms / 60000));
const secondsOf = (ms) => (ms == null ? null : Math.round(ms / 1000));
const sinceStart = (g, at) => (at && g.startedAt ? secondsOf(at - g.startedAt) : null);

/** "1 h 05 min", "48 min" o "—". */
export function formatDuration(ms) {
  if (ms == null) return "—";
  const total = Math.round(ms / 60000);
  const h = Math.floor(total / 60);
  return h ? `${h} h ${pad(total % 60)} min` : `${total} min`;
}

const yesNo = (v) => (v == null ? "" : v ? 1 : 0);
const goodLabel = (good) => (good == null ? "" : good ? "Bien" : "Mal");
export const roleLabel = (roleId) => (roleId ? (ROLES[roleId]?.name ?? roleId) : "");
const typeLabel = (roleId) => (teamOfRole(roleId) ? TEAMS[teamOfRole(roleId)].label : "");
const seatName = (g, seat) => (seat ? (g.players[seat - 1]?.name ?? "") : "");
const seatNames = (g, seats) => seats.map((s) => seatName(g, s)).join(", ");
const nightLabel = (night) => (night == null ? "" : night ? "Noche" : "Día");
const STAGE_LABEL = { Prep: "Preparación", Fin: "Fin" };
export const eventPhase = (e) => (e.n != null ? phaseName(e.night, e.n) : (STAGE_LABEL[e.stage] ?? e.stage ?? ""));

const ROLE_CHANGE_CAUSE = { starpass: "pase del Diablillo", mujer: "Mujer Escarlata", manual: "cambio manual" };
export const roleChangeCause = (c) => ROLE_CHANGE_CAUSE[c] ?? c ?? "";

const SLOT_LABEL = { target: "objetivo", p1: "A", p2: "B", p3: "C", prev: "anterior" };
export const slotLabel = (k) => SLOT_LABEL[k] ?? (/^m\d$/.test(k) ? `«minion» ${k.slice(1)}` : /^c\d$/.test(k) ? `elección ${k.slice(1)}` : k);

// ---------------------------------------------------------------------------
// CSV: varias tablas unidas por partida_id (y asiento). Cada fila es una observación:
// una partida, un jugador, una fase, una muerte, una elección nocturna o un evento.
// ---------------------------------------------------------------------------

const GAME_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["guion", (g) => g.scriptName],
  ["moderador", (g) => g.moderator ?? ""],
  ["lugar", (g) => g.location ?? ""],
  ["inicio", (g) => isoLocal(g.startedAt)],
  ["fin", (g) => isoLocal(g.endedAt)],
  ["duracion_min", (g) => minutesOf(g.durationMs)],
  ["duracion_noches_min", (g) => minutesOf(g.nightsMs)],
  ["duracion_dias_min", (g) => minutesOf(g.daysMs)],
  ["jugadores", (g) => g.players.length],
  ["civiles", (g) => g.players.filter((p) => teamOfRole(p.startRole) === "civil").length],
  ["forasteros", (g) => g.players.filter((p) => teamOfRole(p.startRole) === "forastero").length],
  ["minions", (g) => g.players.filter((p) => teamOfRole(p.startRole) === "minion").length],
  ["demonios", (g) => g.players.filter((p) => teamOfRole(p.startRole) === "demonio").length],
  ["noches", (g) => g.nights],
  ["dias", (g) => g.days],
  ["ejecuciones", (g) => g.executions.length],
  ["ejecutados_buenos", (g) => g.executions.filter((e) => (e.good ?? g.players[e.seat - 1]?.finalGood) === true).length],
  ["ejecutados_malos", (g) => g.executions.filter((e) => (e.good ?? g.players[e.seat - 1]?.finalGood) === false).length],
  ["muertes", (g, _, x) => x.deaths.filter((d) => !d.fake).length],
  ["muertes_noche", (g, _, x) => x.deaths.filter((d) => !d.fake && d.night).length],
  ["muertes_dia", (g, _, x) => x.deaths.filter((d) => !d.fake && !d.night).length],
  ["vivos_al_final", (g) => g.players.filter((p) => p.alive).length],
  ["equipo_ganador", (g) => (g.winner ? goodLabel(g.winner === "bien") : "")],
  ["motivo_fin", (g) => g.reason],
  ["demonio_inicial", (g) => g.players.filter((p) => isDemonRole(p.startRole)).map((p) => roleLabel(p.startRole)).join(", ")],
  ["demonio_inicial_jugador", (g) => g.players.filter((p) => isDemonRole(p.startRole)).map((p) => p.name).join(", ")],
  ["demonio_final_jugador", (g) => seatNames(g, finalDemonSeats(g))],
  ["cambios_de_demonio", (g) => (g.roleChanges ?? []).filter((c) => isDemonRole(c.to)).length],
  ["primer_muerto", (g, _, x) => seatName(g, x.deaths.find((d) => !d.fake)?.seat)],
  ["falso_positivo", (g) => seatName(g, g.setup?.redHerring)],
  ["nieto", (g) => seatName(g, g.setup?.grandchild)],
  ["bluffs_demonio", (g) => (g.setup?.demonBluffs ?? []).map(roleLabel).join(" · ")],
  ["bluffs_minions", (g) => (g.setup?.minionBluffs ?? []).map(roleLabel).join(" · ")],
];

// Los datos de la partida se repiten en cada jugador para poder filtrar y agrupar sin cruzar tablas.
const PLAYER_COLUMNS = [
  ...GAME_COLUMNS.slice(0, 10), // partida_id … jugadores
  ["noches", (g) => g.nights],
  ["dias", (g) => g.days],
  ["ejecuciones", (g) => g.executions.length],
  ["equipo_ganador", (g) => (g.winner ? goodLabel(g.winner === "bien") : "")],
  ["motivo_fin", (g) => g.reason],
  ["asiento", (g, p) => p.seat],
  ["jugador", (g, p) => p.name],
  ["rol_inicial", (g, p) => roleLabel(p.startRole)],
  ["tipo_inicial", (g, p) => typeLabel(p.startRole)],
  ["rol_final", (g, p) => roleLabel(p.finalRole)],
  ["tipo_final", (g, p) => typeLabel(p.finalRole)],
  ["creia_ser", (g, p) => roleLabel(p.believedRole)],
  ["equipo_inicial", (g, p) => goodLabel(p.startGood)],
  ["equipo_final", (g, p) => goodLabel(p.finalGood)],
  ["gano", (g, p) => yesNo(p.won)],
  ["vivo_al_final", (g, p) => yesNo(p.alive)],
  ["murio_en", (g, p) => (p.death ? phaseName(p.death.night, p.death.n) : "")],
  ["causa_muerte", (g, p) => (p.death ? causeLabel(p.death.cause) : "")],
  ["ejecutado_dia", (g, p) => p.executedDay ?? ""],
  ["revivio", (g, p, x) => yesNo(g.deaths ? x.deaths.some((d) => d.seat === p.seat && d.revived) : null)],
  ["cambio_rol_en", (g, p) => {
    const c = (g.roleChanges ?? []).filter((r) => r.seat === p.seat).at(-1);
    return c ? phaseName(c.night, c.n) : "";
  }],
  ["causa_cambio_rol", (g, p) => roleChangeCause((g.roleChanges ?? []).filter((r) => r.seat === p.seat).at(-1)?.cause)],
  ["veces_elegido_noche", (g, p, x) => (g.nightActions ? x.counts.get(p.seat)?.chosen : "")],
  ["veces_atacado_demonio", (g, p, x) => (g.nightActions ? x.counts.get(p.seat)?.attacked : "")],
  ["veces_envenenado", (g, p, x) => (g.nightActions ? x.counts.get(p.seat)?.poisoned : "")],
  ["veces_protegido", (g, p, x) => (g.nightActions ? x.counts.get(p.seat)?.protected : "")],
];

const PHASE_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden", (g, ph) => ph.index],
  ["fase", (g, ph) => phaseName(ph.night, ph.n)],
  ["tipo_fase", (g, ph) => nightLabel(ph.night)],
  ["numero_fase", (g, ph) => ph.n],
  ["inicio", (g, ph) => isoLocalSec(ph.at)],
  ["fin", (g, ph) => isoLocalSec(ph.at && ph.ms != null ? ph.at + ph.ms : null)],
  ["duracion_seg", (g, ph) => secondsOf(ph.ms)],
  ["vivos_al_inicio", (g, ph) => ph.aliveAtStart],
  ["muertes", (g, ph) => ph.deaths.length],
  ["muertos", (g, ph) => seatNames(g, ph.deaths.map((d) => d.seat))],
  ["ejecutado", (g, ph) => seatNames(g, ph.executions.map((e) => e.seat))],
  ["acciones_nocturnas", (g, ph) => ph.actions ?? ""],
  ["eventos", (g, ph) => (g.events ? ph.events : "")],
];

const DEATH_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden", (g, d) => d.index],
  ["fase", (g, d) => phaseName(d.night, d.n)],
  ["tipo_fase", (g, d) => nightLabel(d.night)],
  ["numero_fase", (g, d) => d.n],
  ["hora", (g, d) => isoLocalSec(d.at)],
  ["seg_desde_inicio", (g, d) => sinceStart(g, d.at)],
  ["asiento", (g, d) => d.seat],
  ["jugador", (g, d) => seatName(g, d.seat)],
  ["rol", (g, d) => roleLabel(d.role)],
  ["tipo_rol", (g, d) => typeLabel(d.role)],
  ["equipo", (g, d) => goodLabel(d.good ?? goodOfRole(d.role))],
  ["causa", (g, d) => causeLabel(d.cause)],
  ["falsa", (g, d) => yesNo(d.fake)], // el Zombuul «muere» pero sigue vivo
  ["revivio_en", (g, d) => (d.revived ? phaseName(d.revived.night, d.revived.n) : "")],
];

const ACTION_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["noche", (g, a) => a.night],
  ["orden_paso", (g, a) => a.order],
  ["paso", (g, a) => roleLabel(a.step)],
  ["hora", (g, a) => isoLocalSec(a.at)],
  ["seg_desde_inicio", (g, a) => sinceStart(g, a.at)],
  ["actor_asiento", (g, a) => a.actor ?? ""],
  ["actor", (g, a) => seatName(g, a.actor)],
  ["actor_rol", (g, a) => roleLabel(a.actorRole)],
  ["actor_equipo", (g, a) => goodLabel(goodOfRole(a.actorRole))],
  ["actor_sobrio", (g, a) => yesNo(a.sober)],
  ["eleccion", (g, a) => slotLabel(a.slot)],
  ["objetivo_asiento", (g, a) => a.target ?? ""],
  ["objetivo", (g, a) => seatName(g, a.target)],
  ["objetivo_rol", (g, a) => roleLabel(a.targetRole)],
  ["objetivo_tipo", (g, a) => typeLabel(a.targetRole)],
  ["objetivo_equipo", (g, a) => goodLabel(goodOfRole(a.targetRole))],
  ["objetivo_vivo", (g, a) => yesNo(a.targetAlive)],
  ["resultado", (g, a) => a.result],
  ["detalle", (g, a) => a.detail],
];

const EVENT_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden", (g, e) => e.index],
  ["fase", (g, e) => eventPhase(e)],
  ["tipo_fase", (g, e) => nightLabel(e.night)],
  ["numero_fase", (g, e) => e.n ?? ""],
  ["hora", (g, e) => isoLocalSec(e.at)],
  ["seg_desde_inicio", (g, e) => sinceStart(g, e.at)],
  ["tipo", (g, e) => e.kind],
  ["texto", (g, e) => e.text],
];

const numbered = (list) => list.map((item, i) => ({ ...item, index: i + 1 }));

/** Tablas del ZIP, en el orden en que conviene leerlas. */
const TABLES = [
  { file: "partidas.csv", columns: GAME_COLUMNS, rows: (g) => [g], description: "Una fila por partida: script, moderador, lugar, tiempos, resultado, cantidades, Demonio y bluffs." },
  { file: "jugadores.csv", columns: PLAYER_COLUMNS, rows: (g) => g.players, description: "Una fila por jugador y partida: asiento, roles y equipos inicial/final, victoria, vida, ejecución y contadores personales." },
  { file: "fases.csv", columns: PHASE_COLUMNS, rows: (g, x) => x.phases, description: "Una fila por noche o día: inicio, fin, duración, vivos al comienzo, muertes, ejecuciones, acciones y eventos." },
  { file: "muertes.csv", columns: DEATH_COLUMNS, rows: (g, x) => numbered(x.deaths), description: "Una fila por muerte: jugador, fase, hora, rol, equipo, causa, muerte falsa y posible resurrección. Un jugador puede figurar más de una vez." },
  { file: "acciones_nocturnas.csv", columns: ACTION_COLUMNS, rows: (g) => g.nightActions ?? [], description: "Una fila por elección u objetivo nocturno: actor, sobriedad, objetivo, resultado y detalle. Puede incluir acciones sin efecto o sin objetivo." },
  { file: "eventos.csv", columns: EVENT_COLUMNS, rows: (g) => numbered(g.events ?? []), description: "Una fila por mensaje del historial, en orden cronológico: fase, hora, tipo y texto." },
];

/** Seis CSV y una guía de texto para una o varias partidas. */
export function exportFiles(records) {
  const derived = records.map((g) => ({ g, x: { deaths: deathsOf(g), phases: phaseStats(g), counts: nightCounts(g) } }));
  const csvFiles = TABLES.map((t) => {
    const header = t.columns.map(([name]) => name);
    const rows = derived.flatMap(({ g, x }) => t.rows(g, x).map((row) => t.columns.map(([, get]) => get(g, row, x))));
    return { name: t.file, data: CSV_BOM + toCsv(header, rows), rowCount: rows.length, columns: header, description: t.description };
  });
  const guide = [
    "GUÍA DE LOS DATOS EXPORTADOS",
    "",
    `Partidas incluidas: ${records.length}. Archivos CSV: ${csvFiles.length}.`,
    "Los CSV están en UTF-8 con BOM, separados por comas y con encabezados en la primera fila.",
    "",
    "CÓMO RELACIONAR LOS ARCHIVOS",
    "partida_id identifica una partida y permite cruzar las seis tablas.",
    "Para cruzar jugadores, usá partida_id + asiento; el nombre por sí solo no es una clave única.",
    "Para identificar una fase, usá partida_id + tipo_fase + numero_fase.",
    "Un campo vacío puede indicar que no aplica o que no se registró. Los indicadores booleanos usan 1 = sí y 0 = no.",
    "En partidas.csv las horas de inicio y fin se muestran hasta el minuto y las duraciones se redondean a minutos.",
    "En fases.csv, duracion_seg está en segundos; hora y seg_desde_inicio de otras tablas también permiten ordenar hechos.",
    "",
    "CONTENIDO DE CADA CSV",
    ...csvFiles.flatMap((file) => [
      "",
      `${file.name} — ${file.rowCount} ${file.rowCount === 1 ? "fila de datos" : "filas de datos"}`,
      file.description,
      `Columnas: ${file.columns.join(", ")}`,
    ]),
    "",
  ].join("\r\n");
  return [...csvFiles.map(({ name, data }) => ({ name, data })), { name: "LEEME.txt", data: guide }];
}

/** Nombre del ZIP según la hora local del clic: botc-partida-única-2026-12-22--21_35_08.zip */
export function exportFileName(kind, at = Date.now()) {
  const stamp = isoLocalSec(at).replace(" ", "--").replaceAll(":", "_");
  return `botc-${kind}-${stamp}.zip`;
}
