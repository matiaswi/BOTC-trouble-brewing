// Métricas de una partida terminada: el resumen que se muestra al final, se guarda en el historial y se exporta.
import { ROLES, TEAMS } from "../data/roles.js";
import { SCRIPTS } from "../data/scripts.js";
import { isGood, FIRST_NIGHT, OTHER_NIGHTS, minionBluffsFor } from "./logic.js";
import { BMR_FIRST_NIGHT, BMR_OTHER_NIGHTS } from "../data/rolesBMR.js";
import { CSV_BOM, toCsv } from "../lib/csv.js";

const scriptOf = (state) => state.scriptId;
// En los CSV, preferir "|" para listas dentro de una misma celda.
const CSV_LIST_SEPARATOR = "|";
const causeLabel = (cause) => ({ ejecucion: "ejecutado", demonio: "asesinado por el Demonio", cazador: "abatido por el Cazador", virgen: "ejecutado por la habilidad de la Virgen", starpass: "se mató a sí mismo (Diablillo)", manual: "marcado manualmente como muerto" })[cause] ?? cause ?? "";
const wokeTonight = (state, n, id) => Object.entries(state.nights?.[n]?.woke ?? {})
  .filter(([, players]) => players.includes(id)).map(([step]) => step);

/** v2: suma muertes (con las de quien resucitó), cambios de rol, acciones de la noche, eventos y preparación. */
export const RECORD_VERSION = 2;

const teamOfRole = (roleId) => (roleId ? (ROLES[roleId]?.team ?? null) : null);
const isDemonRole = (roleId) => teamOfRole(roleId) === "demonio";

/** Orden cronológico de las fases: Noche 1 < Día 1 < Noche 2 < … */
export const phaseOrder = (night, n) => n * 2 - (night ? 1 : 0);
export const phaseName = (night, n) => `${night ? "Noche" : "Día"} ${n}`;

/** Duración de cada fase a partir de cuándo empezó cada una; la última dura hasta el final de la partida. */
function snapshotRows(snapshot = {}, seatOf = () => null) {
  return Object.entries(snapshot ?? {}).map(([id, status]) => ({ seat: seatOf(id), ...status }))
    .filter((entry) => entry.seat != null);
}

function phaseDurations(phaseLog = [], endedAt, seatOf = () => null, nights = {}) {
  return phaseLog.map((ph, i) => {
    const end = phaseLog[i + 1]?.at ?? endedAt;
    const statusChecks = ph.night
      ? Object.entries(nights?.[ph.n]?.statusChecks ?? {}).flatMap(([stepId, holders]) =>
        Object.entries(holders ?? {}).map(([id, status]) => ({ stepId, seat: seatOf(id), ...status })).filter((entry) => entry.seat != null))
      : [];
    return {
      night: ph.night, n: ph.n, at: ph.at ?? null,
      aliveAtStart: ph.aliveAtStart ?? null,
      aliveAtStartSeats: Array.isArray(ph.aliveAtStartIds) ? ph.aliveAtStartIds.map(seatOf).filter(Boolean) : null,
      aliveAtEnd: ph.aliveAtEnd ?? null,
      statusAtStart: snapshotRows(ph.statusAtStart, seatOf),
      statusAtEnd: snapshotRows(ph.statusAtEnd, seatOf),
      statusChecks,
      ms: end && ph.at ? Math.max(0, end - ph.at) : null,
    };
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
const FEMININE_ROLE_IDS = new Set(["lavandera", "empatica", "adivina", "virgen", "mujer", "grandmother", "chambermaid", "tealady", "moonchild"]);
const roleWithArticle = (roleId, roleName) => {
  const label = roleName || ROLES[roleId]?.name || roleId || "rol desconocido";
  return `${FEMININE_ROLE_IDS.has(roleId) ? "la" : "el"} ${label}`;
};

const INFORMATION_ROLES = new Set(["chef", "empatica", "lavandera", "bibliotecario", "investigador", "criador", "sepulturero"]);
function informationResult(step, result, detail) {
  if (result || !INFORMATION_ROLES.has(step) || !detail) return result;
  return /^(se le mostró (el rol|el número):|mostró:|vio:)/.test(detail) ? "información mostrada" : result;
}

function normalizeNightResult(result, detail) {
  const changes = {
    "no muere (Bufón)": ["no muere", "habilidad del Bufón"],
    "«muere» (Zombuul)": ["muerte aparente", "habilidad del Zombuul"],
    "sin efecto (Lunático)": ["sin efecto", "Lunático"],
    "borracho": ["el jugador señalado queda borracho", ""],
    "no elige (la próxima elige a 3)": ["no elige", ""],
    "no elige (Lunático)": ["no elige", ""],
  };
  const [normalized, note] = changes[result] ?? [result, ""];
  return { result: normalized, detail: [detail, note].filter(Boolean).join(CSV_LIST_SEPARATOR) };
}

export const DEMON_STEPS = new Set(["diablillo", "zombuul", "pukka", "shabaloth", "po"]);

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
    const stepIds = [...new Set([...Object.keys(data), ...Object.keys(night.infoResults ?? {})])]
      .filter((id) => ROLES[id] || (state.scriptId === "bad-moon-rising" && id.startsWith("_lunatic_")))
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));

    for (const stepId of stepIds) {
      if (["chef", "empatica"].includes(stepId)) {
        for (const info of night.infoResults?.[stepId] ?? []) {
          const choice = night.infoChoices?.[stepId]?.[info.id];
          rows.push({
            night: n, order: order.indexOf(stepId) + 1, step: stepId,
            actionId: info.actionId ?? night.actionIds?.[stepId]?.[info.id] ?? null,
            actor: seatOf(info.id), actorRole: info.role, actorAlignment: info.alignment ?? choice?.alignment ?? null,
            sober: info.sober, status: info.status ?? choice?.status,
            slot: "información", target: null, targetRole: null, targetAlive: null,
            result: choice ? "información mostrada" : "",
            detail: choice ? `se le mostró el número: ${choice.value}` : "",
            calculatedValues: choice?.calculated ?? info.numbers.map(String),
            possibleValues: choice?.options ?? info.numbers.map(String), at: choice?.at ?? info.at,
          });
        }
        continue;
      }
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
        actionId: night.actionIds?.[stepId]?.[actor?.id] ?? null,
        actor: seatOf(actor?.id),
        actorRole: actor?.role ?? null,
        actorAlignment: actor?.alignment ?? night.infoChoices?.[recordedStep]?.[actor?.id]?.alignment ?? null,
        sober: typeof d.sober === "boolean" ? d.sober : null,
        status: actor?.status ?? night.infoChoices?.[recordedStep]?.[actor?.id]?.status ?? null,
      };
      const snapshotFields = (snapshot) => ({
        actor: seatOf(snapshot.actor.id), actorRole: snapshot.actor.role,
        actorAlignment: snapshot.actor.alignment, sober: snapshot.actor.status.sober,
        status: snapshot.actor.status,
        targetRole: snapshot.target.role, targetAlignment: snapshot.target.alignment,
        targetAlive: snapshot.target.alive, at: snapshot.target.at,
      });
      const add = (slot, id, extra = {}) => {
        const pick = slot === "regurgita" ? night.specialTargets?.regurgita
          : slot === "personaje" ? night.specialTargets?.personaje
            : slot === "prev" && stepId === "pukka" ? state.nights?.[n - 1]?.meta?.pukka?.picks?.target
              : m.picks?.[slot];
        let { result = "", detail = "" } = extra;
        const choice = ["adivina", "chambermaid"].includes(recordedStep) ? night.infoChoices?.[recordedStep]?.[actor?.id] : null;
        const reveal = night.revealOptions?.[stepId];
        const revealValues = reveal && reveal.subjectId === id ? reveal.roles.map(roleLabel) : [];
        const revealCalculated = reveal && reveal.subjectId === id ? (reveal.calculated ?? []).map(roleLabel) : [];
        if (recordedStep === "adivina") detail = "";
        if (choice) {
          if (recordedStep === "adivina") result = "información mostrada";
          detail = recordedStep === "adivina" ? `se le mostró: ${choice.value}` : `se le mostró el número: ${choice.value}`;
        }
        rows.push({
          ...base,
          actionId: slot === "regurgita" ? night.actionIds?.["shabaloth:regurgita"]?.[actor?.id] ?? null
            : slot === "prev" && stepId === "pukka"
              ? Object.values(state.nights?.[n - 1]?.actionIds?.pukka ?? {})[0] ?? null
              : base.actionId,
          slot,
          target: seatOf(id),
          redirected: recordedStep === "diablillo" && !!d.redirected,
          redirectTarget: recordedStep === "diablillo" ? seatOf(d.redirect) : null,
          redirectTargetAlive: recordedStep === "diablillo" && typeof d.redirectTargetAliveAtResolution === "boolean"
            ? d.redirectTargetAliveAtResolution : null,
          targetRole: id ? (pick?.role ?? byId(id)?.role ?? null) : null,
          targetAlignment: pick?.alignment ?? null,
          targetAlive: pick ? pick.alive : null,
          result: "",
          detail: "",
          at: pick?.at ?? m.at ?? null,
          ...extra,
          calculatedValues: choice?.calculated ?? revealCalculated,
          possibleValues: choice?.options ?? revealValues,
          ...normalizeNightResult(informationResult(recordedStep, result, detail), detail),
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
        if (stepId === "pukka" && k === "prev" && night.pukkaResolution) continue;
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
              detail = `nuevo Diablillo: asiento ${seatOf(d.newDemon) ?? "?"}`;
            } else if (d.resolved) {
              result = d.victim === id ? "muere" : d.victim ? "redirigido" : "no muere";
              if (d.victim && d.victim !== id) {
                const victimRole = d.redirectVictimRoleAtResolution ?? byId(d.victim)?.role;
                detail = `muere ${roleWithArticle(victimRole, roleLabel(victimRole))}`;
              }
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
            if (d.drunk) detail = `borracho: asiento ${seatOf(d.drunk) ?? "?"}`;
            break;
          case "sailor":
            result = failed ? "sin efecto" : d.drunk === id ? "borracho" : d.drunk ? "el Marinero queda borracho" : "";
            break;
          case "gambler":
            if (d.guess) {
              result = targetRole === d.guess ? "acertó la apuesta" : "falló la apuesta";
              detail = `rol apostado: ${roleLabel(d.guess)}`;
            }
            if (d.res_self) detail += `${detail ? CSV_LIST_SEPARATOR : ""}el Apostador ${EFFECT_RESULT[d.res_self.effect] ?? d.res_self.effect}`;
            break;
          case "exorcist":
            result = failed ? "sin efecto" : isDemonRole(targetRole) ? "eligió al Demonio" : "";
            break;
          case "professor":
            result = d.revived === id ? "revive" : d.used ? "no revive" : "";
            break;
          case "lunatic":
            if (n > 1) result = "sin efecto (Lunático)";
            else if ((d.bluffs ?? []).some(Boolean)) detail = `bluffs: ${d.bluffs.filter(Boolean).map(roleLabel).join(CSV_LIST_SEPARATOR)}`;
            break;
          case "lavandera":
          case "bibliotecario":
          case "investigador":
            if (d.role) detail = `se le mostró el rol: ${roleLabel(d.role)}`;
            break;
          case "criador":
            if (d.shownRole) detail = `se le mostró el rol: ${roleLabel(d.shownRole)}`;
            else if (d.sober === true && targetRole && !["espia", "recluso"].includes(targetRole)) detail = `se le mostró el rol: ${roleLabel(targetRole)}`;
            break;
          case "adivina":
            if (state.redHerringPlayer && state.redHerringPlayer === id) detail = "falso positivo";
            break;
          case "chambermaid": {
            const picks = [d.p1, d.p2].filter(Boolean);
            const real = picks.filter((pid) => wokeTonight(state, n, pid).length).length;
            result = wokeTonight(state, n, id).length ? "se despertó" : "no se despertó";
            detail = `se le mostró el número: ${d.override ?? real}`;
            break;
          }
          default:
            break;
        }
        if (stepId === "pukka" && k === "target" && d.pukkaChoice) {
          add(k, d.pukkaChoice.target.id, { ...snapshotFields(d.pukkaChoice), result: d.pukkaChoice.result, detail: "" });
        } else {
          add(k, id, { result, detail });
        }
      }

      if (stepId === "pukka" && d.pukkaChoice && !keys.includes("target")) {
        add("target", d.pukkaChoice.target.id, {
          ...snapshotFields(d.pukkaChoice), result: d.pukkaChoice.result,
        });
      }

      if (stepId === "pukka" && night.pukkaResolution) {
        const resolution = night.pukkaResolution;
        add("prev", resolution.target.id, {
          ...snapshotFields(resolution), actionId: resolution.actionId,
          result: resolution.effect === "blocked" ? "no muere" : (EFFECT_RESULT[resolution.effect] ?? resolution.effect),
          detail: resolution.effect === "blocked" ? "Pukka borracho o envenenado" : "envenenado la noche anterior",
        });
      }

      if (stepId === "sepulturero" && m.executed) {
        const shownRole = (!d.shownFor || d.shownFor === m.executed.id ? d.shownRole : null) ??
          (d.sober === true && !["espia", "recluso"].includes(m.executed.role) ? m.executed.role : null);
        add("ejecutado", m.executed.id, {
          targetRole: m.executed.role, targetAlive: m.executed.alive, targetAlignment: m.executed.alignment ?? null,
          detail: shownRole ? `se le mostró el rol: ${roleLabel(shownRole)}` : "",
          at: m.executed.at,
        });
      }

      // Elecciones que no son un jugador.
      if (stepId === "po" && d.mode === "none") add("nadie", null, { result: "no elige (la próxima elige a 3)" });
      if (stepId === "_lunatic_po" && d.mode === "none") add("nadie", null, { result: "no elige (Lunático)" });
      if (stepId === "shabaloth" && d.regurgitated) add("regurgita", d.regurgitated, { result: "revive" });
      if (stepId === "courtier" && d.used && d.role) {
        // Nunca buscar al titular actual del rol para reconstruir una elección pasada.
        const snapshot = d.courtierSnapshot;
        const target = snapshot?.target ?? (snapshot ? null : night.specialTargets?.personaje ?? null);
        add("personaje", target?.id ?? null, {
          targetRole: snapshot?.role ?? d.role,
          result: snapshot?.result ?? "",
          detail: `eligió el rol: ${roleLabel(snapshot?.role ?? d.role)}`,
        });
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
  const seatOf = (id) => {
    const i = id ? state.players.findIndex((p) => p.id === id) : -1;
    return i >= 0 ? i + 1 : null;
  };
  const phases = phaseDurations(state.phaseLog, state.endedAt, seatOf, state.nights);
  const sum = (night) => phases.filter((p) => p.night === night && p.ms != null).reduce((t, p) => t + p.ms, 0);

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
      startGood: p.startAlignment === "bien" ? true : p.startAlignment === "mal" ? false : null,
      finalGood,
      won: winner && finalGood != null ? finalGood === (winner === "bien") : null,
      alive,
      death: !alive && p.death ? { night: p.death.when === "noche", n: p.death.n, cause: p.death.cause } : null,
      executedDay: executed?.day ?? null,
    };
  });

  // Todas las muertes, también las de quien después resucitó y la «muerte» del Zombuul.
  const deaths = Array.isArray(state.deathEvents) ? state.deathEvents.map((d) => ({
    id: d.id, seat: seatOf(d.playerId), night: d.phase === "noche", n: d.round, cause: d.causeCode,
    role: d.roleId, roleType: d.roleType ?? null, good: d.alignment ? d.alignment === "bien" : null, at: d.recordedAt ?? null, fake: !!d.fake, revived: d.revived ?? null,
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
      redHerringRole: state.redHerring ?? null,
      grandchildRole: state.grandchildRole ?? null,
      godfatherShift: [-1, 1].includes(state.godfatherShift) ? state.godfatherShift : null,
      demonBluffs: (state.demonBluffs ?? []).filter(Boolean),
      minionBluffs: (state.minionBluffs ?? []).filter(Boolean),
      minionRecipients: players.filter((p) => teamOfRole(p.startRole) === "minion")
        .map((p) => ({ seat: p.seat, role: p.startRole, bluffs: state.players.some((player) => player.startRole === "buchon")
          ? minionBluffsFor(state, p.startRole) : [] })),
    },
    executions: executions.map((e) => ({
      day: e.day, seat: seatOf(e.id), effect: e.effect, role: e.role ?? null, roleType: e.roleType ?? null,
      good: e.alignment ? e.alignment === "bien" : null, cause: e.cause ?? null,
      noDeathCause: e.noDeathCause ?? "", at: e.at ?? null,
    })),
    roleChanges: (state.roleChanges ?? [])
      .map((c) => ({ seat: seatOf(c.playerId), from: c.previousRole, to: c.roleId, night: c.afterStepId !== "_dusk", n: c.afterStepId === "_dusk" ? c.night - 1 : c.night, at: c.at ?? null, cause: c.cause }))
      .filter((c) => c.seat),
    playerChanges: (state.playerChangeLog ?? []).map((c) => ({
      seat: seatOf(c.playerId), night: c.night, n: c.n, kind: c.kind,
      fromRole: c.fromRole, toRole: c.toRole,
      fromAlignment: c.fromAlignment, toAlignment: c.toAlignment, cause: c.cause,
    })).filter((c) => c.seat),
    statusChanges: (state.statusEvents ?? []).map((event) => ({
      order: event.order, statusId: event.statusId, seat: seatOf(event.playerId), playerName: event.playerName,
      role: event.role, alignment: event.alignment, type: event.type,
      event: ["aplicado", "aplicación"].includes(event.event) ? "comienzo"
        : ["finalizado", "finalización"].includes(event.event) ? "fin" : event.event,
      phase: event.phase,
      sourceSeat: seatOf(event.sourceId), sourceName: event.sourceName, sourceRole: event.sourceRole,
      sourceAlignment: event.sourceAlignment,
      cause: event.cause,
    })).filter((event) => event.seat),
    resurrections: (state.resurrectionEvents ?? []).map((r) => ({
      seat: seatOf(r.playerId), deathId: r.deathId, night: r.night, n: r.n, at: r.at,
      role: r.role, roleType: r.roleType, alignment: r.alignment, cause: r.cause,
    })).filter((r) => r.seat),
    phases,
    nightWakes: Object.entries(state.nights ?? {}).flatMap(([night, data]) =>
      Object.entries({ ...(data?.woke ?? {}), ...(data?.statsWakes ?? {}) }).flatMap(([step, playerIds]) =>
        (playerIds ?? []).map((id) => ({ night: Number(night), step, seat: seatOf(id) }))))
      .filter((wake) => wake.seat),
    players,
    deaths,
    nightActions: collectNightActions(state, seatOf),
    dayActions: (state.dayActionLog ?? []).map((a) => ({
      actionId: a.actionId ?? null, day: a.day, step: a.step, actor: seatOf(a.actor), actorRole: a.actorRole,
      actorAlignment: a.actorAlignment, sober: a.sober, status: a.status ?? null, choice: a.choice,
      target: seatOf(a.target), targetRole: a.targetRole, targetAlignment: a.targetAlignment,
      targetAlive: a.targetAlive, result: a.result, detail: a.detail ?? "",
      calculated: a.calculated ?? "", possible: a.possible ?? "",
    })),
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

/** Incluye las resurrecciones antiguas vinculadas a muertes, si existen. */
export function resurrectionsOf(g) {
  const deaths = deathsOf(g);
  const recorded = g.resurrections ?? [];
  const linked = new Set(recorded.map((r) => r.deathId).filter(Boolean));
  const rows = recorded.map((r) => ({
    ...r, deathOrder: r.deathId ? (deaths.findIndex((d) => d.id === r.deathId) + 1 || null) : null,
  }));
  deaths.forEach((d, i) => {
    if (d.fake || !d.revived || (d.id && linked.has(d.id))) return;
    rows.push({ seat: d.seat, deathOrder: i + 1, ...d.revived });
  });
  return rows.sort((a, b) => phaseOrder(a.night, a.n) - phaseOrder(b.night, b.n) || (a.at ?? 0) - (b.at ?? 0));
}

function uniqueNightActionCount(actions) {
  const keys = new Set();
  let ungrouped = 0;
  for (const action of actions) {
    if (action.actionId != null && action.actionId !== "") {
      keys.add(`id:${action.actionId}`);
    } else if (action.actor != null) {
      const kind = action.step === "pukka" && action.slot === "prev" ? "resolucion" : "decision";
      keys.add(`fallback:${action.step}:${action.actor}:${kind}`);
    } else {
      ungrouped++;
    }
  }
  return keys.size + ungrouped;
}

/** Respaldo para partidas antiguas sin captura. La muerte aparente del Zombuul no lo quita del conteo de vivos. */
function aliveAtStart(deaths, seat, order) {
  const changes = deaths
    .filter((d) => d.seat === seat && !d.fake)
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
  const resurrections = resurrectionsOf(g);
  const actions = g.nightActions ?? [];
  const events = g.events ?? [];
  return g.phases.map((ph, i) => {
    const order = phaseOrder(ph.night, ph.n);
    const aliveAtStartSeats = ph.aliveAtStartSeats ??
      g.players.filter((p) => aliveAtStart(deaths, p.seat, order)).map((p) => p.seat);
    return {
      ...ph,
      index: i + 1,
      order,
      aliveAtStartSeats,
      aliveAtStart: ph.aliveAtStart ?? aliveAtStartSeats.length,
      aliveAtEnd: ph.aliveAtEnd ?? g.players.filter((p) => aliveAtStart(deaths, p.seat, order + 1)).length,
      deaths: deaths.filter((d) => !d.fake && phaseOrder(d.night, d.n) === order),
      revivals: resurrections.filter((r) => phaseOrder(r.night, r.n) === order).length,
      executions: ph.night ? [] : g.executions.filter((e) => e.day === ph.n),
      events: events.filter((e) => e.night === ph.night && e.n === ph.n).length,
      actions: ph.night ? uniqueNightActionCount(actions.filter((a) => a.night === ph.n)) : null,
    };
  });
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
// En registros antiguos no se puede deducir la causa de un actor no sobrio.
const actorFlag = (a, key) => {
  if (a.status) return yesNo(a.status[key]);
  if (key === "roleDrunk") return a.actorRole ? yesNo(a.actorRole === "borracho") : "";
  return a.sober === true ? 0 : "";
};
const goodLabel = (good) => (good == null ? "" : good ? "Bien" : "Mal");
const alignmentLabel = (alignment) => alignment === "bien" ? "Bien" : alignment === "mal" ? "Mal" : "";
export const roleLabel = (roleId) => (roleId ? (ROLES[roleId]?.name ?? roleId) : "");
const typeLabel = (roleId) => (teamOfRole(roleId) ? TEAMS[teamOfRole(roleId)].label : "");
const seatName = (g, seat) => (seat ? (g.players[seat - 1]?.name ?? "") : "");
const seatNames = (g, seats) => seats.map((s) => seatName(g, s)).join(CSV_LIST_SEPARATOR);
const seatNumbers = (seats) => seats.filter((seat) => Number.isInteger(seat) && seat > 0).join(CSV_LIST_SEPARATOR);
const nightLabel = (night) => (night == null ? "" : night ? "Noche" : "Día");
const STAGE_LABEL = { Prep: "Preparación", Fin: "Fin" };
export const eventPhase = (e) => (e.n != null ? phaseName(e.night, e.n) : (STAGE_LABEL[e.stage] ?? e.stage ?? ""));

const ROLE_CHANGE_CAUSE = { starpass: "suicidio del Diablillo", mujer: "habilidad de la Mujer Escarlata", manual: "cambio manual", goon: "habilidad del Matón" };
export const roleChangeCause = (c) => ROLE_CHANGE_CAUSE[c] ?? c ?? "";

const SLOT_LABEL = { target: "objetivo", prev: "anterior" };
export const slotLabel = (k) => SLOT_LABEL[k] ?? (/^[pc]\d$/.test(k) ? `objetivo ${k.slice(1)}` : /^m\d$/.test(k) ? `minion mostrado ${k.slice(1)}` : k);

// ---------------------------------------------------------------------------
// CSV: varias tablas unidas por partida_id (y asiento). Cada fila es una observación:
// una partida, un jugador, una fase, una muerte, una elección nocturna o un evento.
// ---------------------------------------------------------------------------

// En los CSV se omiten los nombres personales del motivo de victoria.
function csvEndReason(g) {
  const reason = g.reason ?? "";
  if (/^El Santo \(.+\) fue ejecutado\.$/.test(reason)) return "El Santo fue ejecutado.";
  if (/^Quedaron 3 jugadores vivos al final del día sin ocurrir ninguna ejecución, siendo el Alcalde \(.+\) uno de ellos\.$/.test(reason)) {
    return "Quedaron 3 jugadores vivos al final del día sin ocurrir ninguna ejecución, siendo el Alcalde uno de ellos.";
  }
  if (/^Mastermind: ejecutaron a .+ en el día extra\.$/.test(reason) && ["bien", "mal"].includes(g.winner)) {
    return `Mastermind: ejecutaron a un jugador del equipo del ${g.winner === "bien" ? "Mal" : "Bien"} en el día extra.`;
  }
  return reason;
}

function minionRecipientsOf(g) {
  const recipients = g.setup?.minionRecipients;
  if (Array.isArray(recipients)) return recipients;
  // Los registros anteriores solo conservaban la selección compartida.
  const shared = g.setup?.minionBluffs ?? [];
  if (!shared.length) return [];
  return g.players.filter((p) => teamOfRole(p.startRole) === "minion")
    .map((p) => ({ seat: p.seat, role: p.startRole, bluffs: shared }));
}

function minionColumns(count) {
  return Array.from({ length: count }, (_, i) => {
    const recipient = (g) => minionRecipientsOf(g)[i];
    const prefix = `minion_${i + 1}`;
    return [
      [`${prefix}_rol`, (g) => roleLabel(recipient(g)?.role)],
      ...[0, 1, 2].map((b) => [`${prefix}_bluff_${b + 1}`, (g) => roleLabel(recipient(g)?.bluffs?.[b])]),
    ];
  }).flat();
}

const GAME_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["script", (g) => g.scriptName],
  ["moderador", (g) => g.moderator ?? ""],
  ["moderador_normalizado", () => ""],
  ["lugar", (g) => g.location ?? ""],
  ["inicio", (g) => isoLocalSec(g.startedAt)],
  ["fin", (g) => isoLocalSec(g.endedAt)],
  ["duracion_seg", (g) => secondsOf(g.durationMs)],
  ["duracion_noches_seg", (g) => secondsOf(g.nightsMs)],
  ["duracion_dias_seg", (g) => secondsOf(g.daysMs)],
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
  ["motivo_fin", (g) => csvEndReason(g)],
  ...[0, 1, 2].map((i) => [`bluff_demonio_nro_${i + 1}`, (g) => roleLabel(g.setup?.demonBluffs?.[i])]),
];

// Los datos generales se relacionan con partidas.csv mediante partida_id.
const PLAYER_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["asiento", (g, p) => p.seat],
  ["jugador", (g, p) => p.name],
  ["jugador_normalizado", () => ""],
  ["rol_inicial", (g, p) => roleLabel(p.startRole)],
  ["tipo_inicial", (g, p) => typeLabel(p.startRole)],
  ["equipo_inicial", (g, p) => goodLabel(p.startGood)],
  ["rol_final", (g, p) => roleLabel(p.finalRole)],
  ["tipo_final", (g, p) => typeLabel(p.finalRole)],
  ["equipo_final", (g, p) => goodLabel(p.finalGood)],
  ["ADIVINA_falso_positivo", (g, p) => p.startRole === "adivina"
    ? roleLabel(g.setup?.redHerringRole ?? g.players[(g.setup?.redHerring ?? 0) - 1]?.startRole) : ""],
  ["BORRACHO_creia_ser", (g, p) => p.startRole === "borracho" ? roleLabel(p.believedRole) : ""],
  ["ABUELA_nieto", (g, p) => p.startRole === "grandmother"
    ? roleLabel(g.setup?.grandchildRole ?? g.players[(g.setup?.grandchild ?? 0) - 1]?.startRole) : ""],
  ["LUNATICO_creia_ser", (g, p) => p.startRole === "lunatic" ? roleLabel(p.believedRole) : ""],
  ["PADRINO_modificacion_forasteros", (g, p) => p.startRole !== "godfather" ? "" :
    g.setup?.godfatherShift === 1 ? "+1 Forastero" : g.setup?.godfatherShift === -1 ? "-1 Forastero" : ""],
  ["vivo_al_final", (g, p) => yesNo(p.alive)],
];

const PHASE_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_fase", (g, ph) => ph.index],
  ["fase", (g, ph) => `${ph.night ? "N" : "D"}${ph.n}`],
  ["tipo_fase", (g, ph) => nightLabel(ph.night)],
  ["numero_fase", (g, ph) => ph.n],
  ["inicio", (g, ph) => isoLocalSec(ph.at)],
  ["fin", (g, ph) => isoLocalSec(ph.at && ph.ms != null ? ph.at + ph.ms : null)],
  ["duracion_seg", (g, ph) => secondsOf(ph.ms)],
  ["vivos_al_inicio", (g, ph) => ph.aliveAtStart],
  ["jugadores_vivos_al_inicio_asientos", (g, ph) => seatNumbers(ph.aliveAtStartSeats ?? [])],
  ["vivos_al_final", (g, ph) => ph.aliveAtEnd],
  ["cantidad_muertes", (g, ph) => ph.deaths.length],
  ["cantidad_resurrecciones", (g, ph) => ph.revivals],
  ["jugadores_muertos_asientos", (g, ph) => seatNumbers(ph.deaths.map((d) => d.seat))],
  ["jugadores_ejecutados_asientos", (g, ph) => seatNumbers(ph.executions.map((e) => e.seat))],
  ["cantidad_acciones_nocturnas", (g, ph) => ph.actions ?? ""],
  ["cantidad_eventos", (g, ph) => (g.events ? ph.events : "")],
];

function statusRowsByPhase(g, phases) {
  const rows = [];
  for (const phase of phases) {
    const phaseCode = `${phase.night ? "N" : "D"}${phase.n}`;
    for (const player of g.players) {
      const atStart = phase.statusAtStart.find((entry) => entry.seat === player.seat);
      const atEnd = phase.statusAtEnd.find((entry) => entry.seat === player.seat);
      const nightChecks = phase.night ? phase.statusChecks.filter((entry) => entry.seat === player.seat) : [];
      const phaseEvents = (g.statusChanges ?? []).filter((event) => event.seat === player.seat && event.phase === phaseCode);
      const during = (key, type) => {
        if (!atStart && !atEnd && !phaseEvents.length) return null;
        return atStart?.[key] === true || atEnd?.[key] === true ||
          phaseEvents.some((event) => event.type === type && ["comienzo", "aplicación", "aplicado"].includes(event.event));
      };
      const atNightStep = (key) => nightChecks.length ? nightChecks.some((check) => check[key] === true) : null;
      rows.push({
        phase: phaseCode,
        seat: player.seat,
        name: player.name,
        role: atStart?.roleId ?? null,
        alignment: atStart?.alignment ?? null,
        roleAtEnd: atEnd?.roleId ?? null,
        alignmentAtEnd: atEnd?.alignment ?? null,
        poisonedStart: atStart?.poisoned ?? null,
        poisonedDuring: during("poisoned", "envenenado"),
        poisonedAtNightStep: atNightStep("poisoned"),
        poisonedEnd: atEnd?.poisoned ?? null,
        drunkStart: atStart?.drunk ?? null,
        drunkDuring: during("drunk", "borracho"),
        drunkAtNightStep: atNightStep("drunk"),
        drunkEnd: atEnd?.drunk ?? null,
      });
    }
  }
  return rows;
}

const STATUS_EVENT_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_evento_estado", (g, event) => event.order],
  ["estado_id", (g, event) => event.statusId],
  ["fase", (g, event) => event.phase],
  ["asiento", (g, event) => event.seat],
  ["rol", (g, event) => roleLabel(event.role)],
  ["equipo", (g, event) => alignmentLabel(event.alignment)],
  ["estado_tipo", (g, event) => event.type],
  ["estado_hito", (g, event) => event.event],
  ["fuente_asiento", (g, event) => event.sourceSeat ?? ""],
  ["fuente_rol", (g, event) => roleLabel(event.sourceRole)],
  ["fuente_equipo", (g, event) => alignmentLabel(event.sourceAlignment)],
  ["causa", (g, event) => event.cause ?? ""],
];

const STATUS_PHASE_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["fase", (g, row) => row.phase],
  ["asiento", (g, row) => row.seat],
  ["rol_al_inicio_de_fase", (g, row) => roleLabel(row.role)],
  ["equipo_al_inicio_de_fase", (g, row) => alignmentLabel(row.alignment)],
  ["rol_al_final_de_fase", (g, row) => roleLabel(row.roleAtEnd)],
  ["equipo_al_final_de_fase", (g, row) => alignmentLabel(row.alignmentAtEnd)],
  ["envenenado_al_inicio", (g, row) => yesNo(row.poisonedStart)],
  ["envenenado_en_algun_momento_de_la_fase", (g, row) => yesNo(row.poisonedDuring)],
  ["envenenado_en_despertar_nocturno", (g, row) => yesNo(row.poisonedAtNightStep)],
  ["envenenado_al_final", (g, row) => yesNo(row.poisonedEnd)],
  ["borracho_al_inicio", (g, row) => yesNo(row.drunkStart)],
  ["borracho_en_algun_momento_de_la_fase", (g, row) => yesNo(row.drunkDuring)],
  ["borracho_en_despertar_nocturno", (g, row) => yesNo(row.drunkAtNightStep)],
  ["borracho_al_final", (g, row) => yesNo(row.drunkEnd)],
];

const DEATH_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_muerte", (g, d) => d.index],
  ["fase", (g, d) => `${d.night ? "N" : "D"}${d.n}`],
  ["asiento", (g, d) => d.seat],
  ["rol_al_morir", (g, d) => roleLabel(d.role)],
  ["tipo_rol_al_morir", (g, d) => TEAMS[d.roleType]?.label ?? typeLabel(d.role)],
  ["equipo_al_morir", (g, d) => goodLabel(d.good)],
  ["causa", (g, d) => causeLabel(d.cause)],
  ["muerte_falsa", (g, d) => yesNo(d.fake)], // el Zombuul «muere» pero sigue vivo
];

const RESURRECTION_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_resurreccion", (g, r) => r.index],
  ["orden_muerte_resucitada", (g, r) => r.deathOrder ?? ""],
  ["asiento", (g, r) => r.seat],
  ["fase", (g, r) => `${r.night ? "N" : "D"}${r.n}`],
  ["rol_al_resucitar", (g, r) => roleLabel(r.role)],
  ["tipo_rol_al_resucitar", (g, r) => TEAMS[r.roleType]?.label ?? typeLabel(r.role)],
  ["equipo_al_resucitar", (g, r) => r.alignment === "bien" ? "Bien" : r.alignment === "mal" ? "Mal" : ""],
  ["causa", (g, r) => r.cause === "manual" ? "Manual" : roleLabel(r.cause)],
];

const EXECUTION_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_ejecucion", (g, e) => e.index],
  ["fase", (g, e) => `D${e.day}`],
  ["asiento", (g, e) => e.seat],
  ["rol_al_ejecutar", (g, e) => roleLabel(e.role)],
  ["tipo_rol_al_ejecutar", (g, e) => TEAMS[e.roleType]?.label ?? typeLabel(e.role)],
  ["equipo_al_ejecutar", (g, e) => goodLabel(e.good)],
  ["causa_ejecucion", (g, e) => ({ votacion: "Votación", virgen: "Habilidad de la Virgen" })[e.cause] ?? e.cause ?? ""],
  ["murio", (g, e) => e.effect == null ? "" : yesNo(e.effect === "kill")],
  ["causa_de_la_no_muerte", (g, e) => e.noDeathCause ?? ""],
];

const ACTION_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["accion_id", (g, a) => a.actionId ?? ""],
  ["noche", (g, a) => a.night == null ? "" : `N${a.night}`],
  ["orden_despertar_nocturno", (g, a) => a.order],
  ["rol_que_origina_la_accion", (g, a) => roleLabel(a.step)],
  ["actor_asiento", (g, a) => a.actor ?? ""],
  ["actor_rol", (g, a) => roleLabel(a.actorRole)],
  ["actor_tipo", (g, a) => typeLabel(a.actorRole)],
  ["actor_equipo", (g, a) => alignmentLabel(a.actorAlignment)],
  ["actor_envenenado", (g, a) => actorFlag(a, "poisoned")],
  ["actor_borracho", (g, a) => actorFlag(a, "drunk")],
  ["actor_rol_borracho", (g, a) => actorFlag(a, "roleDrunk")],
  ["actor_sobrio", (g, a) => yesNo(a.status?.sober ?? a.sober)],
  ["eleccion", (g, a) => ["lavandera", "investigador", "bibliotecario"].includes(a.step) && /^p\d$/.test(a.slot)
    ? `señalado ${a.slot.slice(1)}` : slotLabel(a.slot)],
  ["objetivo_asiento", (g, a) => a.target ?? ""],
  ["objetivo_rol", (g, a) => roleLabel(a.targetRole)],
  ["objetivo_tipo", (g, a) => typeLabel(a.targetRole)],
  ["objetivo_equipo", (g, a) => alignmentLabel(a.targetAlignment)],
  ["objetivo_vivo", (g, a) => yesNo(a.targetAlive)],
  ["resultado", (g, a) => informationResult(a.step, a.result, a.detail)],
  ["detalle", (g, a) => a.step === "adivina"
    ? (a.detail === "falso positivo" ? "" : (a.detail ?? "").replace(/^se le mostró el resultado: /, "se le mostró: ").replace(/\|falso positivo$/, ""))
    : a.detail],
  ["valor_calculado", (g, a) => (a.calculatedValues ?? []).join(CSV_LIST_SEPARATOR)],
  ["valores_posibles", (g, a) => {
    const possible = a.possibleValues ?? [];
    if (possible.length) return possible.join(CSV_LIST_SEPARATOR);
    const calculated = a.calculatedValues ?? [];
    const actorSober = a.status?.sober ?? a.sober;
    return actorSober === true && a.actorRole !== "borracho" && calculated.length === 1
      ? calculated[0] : "";
  }],
];

const DAY_ACTION_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["accion_id", (g, a) => a.actionId ?? ""],
  ["dia", (g, a) => a.day == null ? "" : `D${a.day}`],
  ["orden_accion_diurna", (g, a) => a.index],
  ["rol_que_origina_la_accion", (g, a) => roleLabel(a.step)],
  ["actor_asiento", (g, a) => a.actor ?? ""],
  ["actor_rol", (g, a) => roleLabel(a.actorRole)],
  ["actor_tipo", (g, a) => typeLabel(a.actorRole)],
  ["actor_equipo", (g, a) => alignmentLabel(a.actorAlignment)],
  ["actor_envenenado", (g, a) => actorFlag(a, "poisoned")],
  ["actor_borracho", (g, a) => actorFlag(a, "drunk")],
  ["actor_rol_borracho", (g, a) => actorFlag(a, "roleDrunk")],
  ["actor_sobrio", (g, a) => yesNo(a.status?.sober ?? a.sober)],
  ["eleccion", (g, a) => a.choice ?? ""],
  ["objetivo_asiento", (g, a) => a.target ?? ""],
  ["objetivo_rol", (g, a) => roleLabel(a.targetRole)],
  ["objetivo_tipo", (g, a) => typeLabel(a.targetRole)],
  ["objetivo_equipo", (g, a) => alignmentLabel(a.targetAlignment)],
  ["objetivo_vivo", (g, a) => yesNo(a.targetAlive)],
  ["resultado", (g, a) => a.result ?? ""],
  ["detalle", (g, a) => a.detail ?? ""],
  ["valor_calculado", (g, a) => a.calculated ?? ""],
  ["valores_posibles", (g, a) => a.possible ?? ""],
];

const EVENT_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden_evento", (g, e) => e.index],
  ["fase", (g, e) => eventPhase(e)],
  ["tipo_fase", (g, e) => nightLabel(e.night)],
  ["texto", (g, e) => e.text],
];

const PLAYER_CHANGE_COLUMNS = [
  ["partida_id", (g) => g.id],
  ["orden", (g, c) => c.index],
  ["asiento", (g, c) => c.seat],
  ["tipo_cambio", (g, c) => c.kind],
  ["fase", (g, c) => `${c.night ? "N" : "D"}${c.n}`],
  ["rol_anterior", (g, c) => roleLabel(c.fromRole)],
  ["rol_nuevo", (g, c) => roleLabel(c.toRole)],
  ["alineacion_anterior", (g, c) => c.fromAlignment === "bien" ? "Bien" : c.fromAlignment === "mal" ? "Mal" : ""],
  ["alineacion_nueva", (g, c) => c.toAlignment === "bien" ? "Bien" : c.toAlignment === "mal" ? "Mal" : ""],
  ["causa", (g, c) => roleChangeCause(c.cause)],
];

const numbered = (list) => list.map((item, i) => ({ ...item, index: i + 1 }));

/** Tablas del ZIP, en el orden en que conviene leerlas. */
const TABLES = [
  { file: "partidas.csv", columns: GAME_COLUMNS, rows: (g) => [g], description: "Una fila por partida: script, moderador, lugar, tiempos, resultado, cantidades, Demonio y bluffs." },
  { file: "jugadores.csv", columns: PLAYER_COLUMNS, rows: (g) => g.players, description: "Una fila por jugador y partida: asiento, roles, tipos de rol y alineaciones iniciales y finales, datos de preparación y si terminó vivo." },
  { file: "fases.csv", columns: PHASE_COLUMNS, rows: (g, x) => x.phases, description: "Una fila por noche o día: inicio, fin, duración, vivos al comienzo y al final, muertes, ejecuciones, acciones y eventos." },
  { file: "muertes.csv", columns: DEATH_COLUMNS, rows: (g, x) => numbered(x.deaths), description: "Una fila por muerte: asiento, fase, rol, equipo, causa y muerte falsa. Un asiento puede figurar más de una vez." },
  { file: "resurrecciones.csv", columns: RESURRECTION_COLUMNS, rows: (g, x) => numbered(x.resurrections), description: "Una fila por resurrección: muerte vinculada, asiento, fase, rol, tipo y equipo al resucitar, y causa." },
  { file: "ejecuciones.csv", columns: EXECUTION_COLUMNS, rows: (g) => numbered(g.executions ?? []), description: "Una fila por ejecución, incluso si el jugador no muere. Incluye el asiento, su rol, tipo y equipo antes de ejecutar, y el resultado." },
  { file: "acciones_nocturnas.csv", columns: ACTION_COLUMNS, rows: (g) => g.nightActions ?? [], description: "Una fila por elección u objetivo nocturno: actor, sobriedad, objetivo, resultado y detalle. Puede incluir acciones sin efecto o sin objetivo." },
  { file: "acciones_diurnas.csv", columns: DAY_ACTION_COLUMNS, rows: (g) => numbered(g.dayActions ?? []), description: "Una fila por acción de habilidad de día: Cazador, Virgen, Hija de la Luna, Chismoso y Tinker cuando se registran. Conserva el estado del actor y del objetivo al decidir." },
  { file: "eventos.csv", columns: EVENT_COLUMNS, rows: (g) => numbered(g.events ?? []), description: "Una fila por mensaje del historial, en orden cronológico: fase y texto." },
  { file: "cambios_de_estado.csv", columns: STATUS_EVENT_COLUMNS, rows: (g) => numbered(g.statusChanges ?? []), description: "Una fila por comienzo o fin de veneno o embriaguez. Registra el rol del jugador afectado en cada transición. Estado activo al terminar la partida queda sin fila de fin." },
  { file: "estados_por_fase.csv", columns: STATUS_PHASE_COLUMNS, rows: (g, x) => x.statusesByPhase, description: "Una fila por jugador y fase con estados al inicio, durante y al final. En roles con paso nocturno, durante se evalúa al llegar ese paso." },
  { file: "cambios_de_roles_y_alineacion.csv", columns: PLAYER_CHANGE_COLUMNS, rows: (g) => numbered(g.playerChanges ?? []), description: "Una fila por cambio efectivo de rol o alineación, en orden de ocurrencia. Incluye el estado anterior y nuevo y la causa." },
];

/** CSV y una guía de texto para una o varias partidas. Si se pasa bets, se agrega apuestas.csv. */
export function exportFiles(records, bets = null) {
  const derived = records.map((g) => {
    const phases = phaseStats(g);
    return { g, x: { deaths: deathsOf(g), resurrections: resurrectionsOf(g), phases,
      statusesByPhase: statusRowsByPhase(g, phases) } };
  });
  const minionCount = Math.max(3, ...records.map((g) => minionRecipientsOf(g).length));
  const gameColumns = [
    ...GAME_COLUMNS,
    ...minionColumns(minionCount),
    ["TAG", () => ""],
  ];
  const csvFiles = TABLES.map((t) => {
    const columns = t.file === "partidas.csv" ? gameColumns : t.columns;
    const header = columns.map(([name]) => name);
    const rows = derived.flatMap(({ g, x }) => t.rows(g, x).map((row) => columns.map(([, get]) => get(g, row, x))));
    return { name: t.file, data: CSV_BOM + toCsv(header, rows), rowCount: rows.length, columns: header, description: t.description };
  });
  if (Array.isArray(bets)) {
    const columns = [
      ["orden_apuesta", (bet) => bet.order],
      ["fecha_hora", (bet) => bet.dateTime ?? ""],
      ["nombre", (bet) => bet.name ?? ""],
      ["nombre_normalizado", (bet) => bet.normalizedName ?? ""],
      ["texto_de_la_apuesta", (bet) => bet.text ?? ""],
    ];
    csvFiles.push({
      name: "apuestas.csv",
      data: CSV_BOM + toCsv(columns.map(([name]) => name), bets.map((bet) => columns.map(([, get]) => get(bet)))),
      rowCount: bets.length,
      columns: columns.map(([name]) => name),
      description: "Una fila por apuesta confirmada. orden_apuesta es consecutivo y global entre las apuestas guardadas. fecha_hora usa la hora local e incluye segundos. nombre_normalizado queda vacío para completar manualmente. Se incluye al exportar el historial, no en la exportación de una partida única. Eliminar todo el historial también elimina las apuestas; eliminar solo una partida no las elimina porque no tienen partida_id.",
    });
  }
  const guide = [
    "GUÍA DE LOS DATOS EXPORTADOS",
    "",
    `Partidas incluidas: ${records.length}. Archivos CSV: ${csvFiles.length}.`,
    "Los CSV están en UTF-8 con BOM, separados por punto y coma y con encabezados en la primera fila.",
    "",
    "",
    "CÓMO RELACIONAR LOS ARCHIVOS",
    "",
    `partida_id identifica una partida y permite cruzar las ${csvFiles.length} tablas.`,
    "Para cruzar jugadores, usá partida_id + asiento.",
    "Para relacionar muertes con fases, usá partida_id + fase.",
    "Los indicadores booleanos usan 1 = sí y 0 = no.",
    "",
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
