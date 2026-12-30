import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, Select, cn } from "@streamuilib/react";
import { ChevronLeft, ChevronRight, Eye, Minus, Plus, Sparkles, Sun, Undo2 } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { ROLES, TEAM_COLORS } from "../data/roles.js";
import { scriptRoles } from "../data/scripts.js";
import {
  aliveNeighbors,
  byId,
  chefResults,
  hasPendingNightChoice,
  diedThisNight,
  empathResults,
  fortuneResult,
  isGood,
  isAliveReally,
  isImpaired,
  lifeChanges,
  minionBluffsFor,
  sameBluffs,
  nameOf,
  nightSteps,
  registrationRoles,
  revealRoleOptions,
  roleName,
  suggestPingInfo,
  teamOf,
  winCheck,
} from "../state/logic.js";
import { PlayerSelect, RoleAbility, RoleChip, RoleSelect } from "./ui.jsx";
import { BmrDuskNotes, BmrStepBody, LunaticDemonInfo, bmrMarks, bmrSlots } from "./BMRNight.jsx";
import { statusMarks } from "../state/BMR.js";
import { CalculatedChoice } from "./CalculatedChoice.jsx";

const SLOTS = {
  envenenador: ["target"],
  monje: ["target"],
  mayordomo: ["target"],
  diablillo: ["target"],
  criador: ["target"],
  adivina: ["p1", "p2"],
  lavandera: ["p1", "p2"],
  bibliotecario: ["p1", "p2"],
  investigador: ["p1", "p2"],
};

const healthyLibraryZero = (state, data, receiver) => !!receiver && !isImpaired(receiver) && (
  data?.none || (!data?.role && !state.players.some((p) => teamOf(p) === "forastero" && p.id !== receiver.id))
);
const SLOT_LABEL = { target: "🎯", p1: "A", p2: "B" };
const PING_TEAM = { lavandera: "civil", bibliotecario: "forastero", investigador: "minion" };

export function useNight() {
  const { state } = useStore();
  const n = state.night;
  const steps = useMemo(() => nightSteps(state, n), [state, n]);
  const savedNight = state.nights[n];
  const savedStepIndex = savedNight?.stepId
    ? steps.findIndex((s) => s.id === savedNight.stepId)
    : -1;

  const idx = savedStepIndex >= 0
    ? savedStepIndex
    : Math.min(savedNight?.step ?? 0, Math.max(steps.length - 1, 0));

  const data = savedNight?.data ?? {};
  return { n, steps, idx, step: steps[idx], data };
  }


/** Marcas para la ronda durante la noche. */
export function nightDecorations(state, step, data) {
  const bmr = state.scriptId === "bad-moon-rising";
  const highlight =
    step?.id === "diablillo"
      ? state.players.filter((p) => p.role === "diablillo" && p.alive).map((p) => p.id)
      : step?.id === "_minions"
        ? [
            ...(step.holders ?? []),
            ...state.players.filter((p) => p.role === "diablillo" && p.alive).map((p) => p.id)
          ]
        : step?.holders ?? [];

  const selected = {};
  const marks = {};
  const add = (id, mark) => id && (marks[id] ??= []).push(mark);
  if (bmr) bmrMarks(state, state.night, add);
  if (bmr) for (const player of state.players) for (const mark of statusMarks(state, player)) add(player.id, mark);
  add(state.mayordomoTargetId, ["🛎️", "Amo elegido por el Mayordomo"]);
  const monkIds = nightSteps(state, state.night).find((s) => s.id === "monje")?.holders ?? [];
  const stepActor = (step?.holders ?? []).map((id) => byId(state, id)).find((p) => p?.alive) ??
    (step?.id === "criador" ? (step.holders ?? []).map((id) => byId(state, id)).find((p) => p?.death?.n === state.night) : null);
  const actorPoisoned = !!stepActor?.poisoned && step?.id !== "mayordomo";

  const stepSlots = bmr && step ? bmrSlots(state, step, data[step.id] ?? {}, state.night) : SLOTS[step?.id];
  if (step && stepSlots && !actorPoisoned) {
    for (const k of stepSlots) {
      const id = data[step.id]?.[k];
      if (id && !(step.id === "monje" && monkIds.includes(id))) selected[id] = selected[id] ? `${selected[id]}${SLOT_LABEL[k]}` : SLOT_LABEL[k];
    }
  }

  const monkActor = byId(state, state.nights?.[state.night]?.decisionActors?.monje) ??
    monkIds.map((id) => byId(state, id)).find((p) => p?.alive);
  if (monkActor && !isImpaired(monkActor) && !monkIds.includes(data.monje?.target)) {
    add(data.monje?.target, ["✝️", "Protegido por el Monje esta noche"]);
  }
  const demon = state.players.find((p) => p.role === "diablillo" && p.alive);
  if (!demon?.poisoned) add(data.diablillo?.redirect ?? data.diablillo?.target, ["😈", "Atacado por el Diablillo esta noche"]);

  const libraryZero = step?.id === "bibliotecario" && healthyLibraryZero(state, data.bibliotecario, stepActor);
  const slots = step?.active && state.isNight && !libraryZero ? stepSlots : null;
  const from = step?.id === "criador"
    ? highlight.find((id) => byId(state, id)?.death?.n === state.night) ?? highlight[0]
    : highlight.find((id) => byId(state, id)?.alive) ?? highlight[0];
  const targets = slots ? [...new Set(slots.map((key) => data[step.id]?.[key]).filter(Boolean))] : [];
  const arrows = targets.filter((to) => !!from && (step?.id !== "monje" || to !== from)).map((to) => ({
    from, to,
    noHead: step?.id === "diablillo" && !actorPoisoned && !!data.diablillo?.redirect && byId(state, to)?.role === "alcalde",
  }));
  if (step?.id === "diablillo" && step.active && state.isNight && !actorPoisoned) {
    const { target, redirect } = data.diablillo ?? {};
    if (byId(state, target)?.role === "alcalde" && redirect) arrows.push({ from: target, to: redirect });
  }
  if (step?.id === "espia" && step.active && state.isNight) {
    for (const spy of (step.holders ?? []).filter((id) => byId(state, id)?.alive)) {
      arrows.push({ fromCenter: true, to: spy, color: "var(--color-lime, #c6f23a)", strokeWidth: 12 });
    }
  }
  if (step?.id === "empatica" && step.active && state.isNight) {
    for (const empath of (step.holders ?? []).filter((id) => byId(state, id)?.alive)) {
      for (const neighbor of aliveNeighbors(state, empath)) arrows.push({ from: empath, to: neighbor.id });
    }
  }
  if (step?.id === "sepulturero" && step.active && state.isNight && from && state.lastExecution?.day === state.night - 1) {
    const executed = byId(state, state.lastExecution.id);
    if (executed && executed.id !== from) arrows.push({ from, to: executed.id });
  }

  return { highlight, selected, marks, arrows };
}

export default function NightAssistant({ setPicker, onShow }) {
  const { state, dispatch } = useStore();
  const gameEnded = !!winCheck(state);
  const panelRef = useRef(null);
  const { n, steps, idx, step, data } = useNight();
  const [slot, setSlot] = useState(null);
  const d = data[step?.id] ?? {};
  const libraryReceiver = step?.id === "bibliotecario" ? (step.holders ?? []).map((id) => byId(state, id)).find((p) => p?.alive) : null;
  const libraryZero = !!libraryReceiver && healthyLibraryZero(state, d, libraryReceiver);
  const pendingCalculatedChoice = hasPendingNightChoice(state, step?.id);
  const bmr = state.scriptId === "bad-moon-rising";
  const patch = (p) => dispatch({ type: "NIGHT_DATA", stepId: step.id, patch: p });
  const stepKeys = bmr && step ? bmrSlots(state, step, d, n) : SLOTS[step?.id];
  const stepKeysSignature = stepKeys?.join(",") ?? "";

  // Slot activo para elegir jugadores tocando la ronda
  useEffect(() => {
    const keys = stepKeys;
    if (!keys || !step.active || libraryZero) return setSlot(null);
    const invalid = step.id === "adivina" ? keys.filter((k) => step.holders?.includes(d[k])) : [];
    if (invalid.length) {
      dispatch({ type: "NIGHT_DATA", stepId: step.id, patch: Object.fromEntries(invalid.map((k) => [k, null])) });
    }
    const empty = keys.find((k) => !d[k] || invalid.includes(k));
    setSlot(empty ?? keys[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.id, step?.active, libraryZero, stepKeysSignature]);

  const choose = (key, id) => {
    if (libraryZero) return;
    if (["monje", "adivina", "mayordomo"].includes(step.id) && step.holders?.includes(id)) return;
    if (bmr && d[`res_${key}`]) return;
    if (bmr) {
      const target = byId(state, id);
      const actorId = step.holders?.[0];
      const previous = state.nights[n - 1]?.data?.[step.id]?.target;
      if (!target || (["sailor", "devilsadvocate"].includes(step.id) && !target.alive) ||
        (step.id === "devilsadvocate" && id === previous) ||
        (step.id === "exorcist" && id === previous) ||
        (step.id === "professor" && isAliveReally(target)) ||
        (step.id === "chambermaid" && (!target.alive || id === actorId)) ||
        (step.id === "_lunatic_info" && id === actorId) ||
        (step.id === "_revived_first_night" && state.nights[n]?.revivedRoles?.some((entry) =>
          entry.roleId === "lunatic" && entry.playerId === id)) ||
        (["innkeeper", "chambermaid", "shabaloth"].includes(step.id) && (key === "p1" ? d.p2 === id : d.p1 === id))) return;
    }
    if (step.id === "diablillo" && d.resolved) return;
    const actor = (step.holders ?? []).map((holderId) => byId(state, holderId)).find(isAliveReally);
    if (actor) dispatch({ type: "NIGHT_BEGIN_ACTION", stepId: step.id, actorId: actor.id, targetId: id, slot: key });
    // La selección es provisional mientras el paso siga abierto. Los efectos
    // persistentes se aplican al avanzar, con el último objetivo elegido.
    const sober = bmr && actor ? !isImpaired(actor, state) : undefined;
    const selection = step.id === "diablillo" && key === "target" && d.target !== id
      ? { [key]: id, redirect: null }
      : step.id === "criador" && key === "target" && d.target !== id
        ? { [key]: id, shownRole: null, shownFor: null }
        : { [key]: id };
    patch(sober === undefined ? selection : { ...selection, sober });
    const keys = bmr ? bmrSlots(state, step, d, n) : SLOTS[step.id];
    const next = keys[keys.indexOf(key) + 1];
    setSlot(next ?? key);
  };

  useEffect(() => {
    if (!slot || gameEnded) return setPicker(null);
    setPicker(() => (id) => choose(slot, id));
    return () => setPicker(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, step?.id, d.resolved, state.poisonTarget, gameEnded, state]);

  const go = (dir) => {
    if (gameEnded) return;
    if (dir > 0 && pendingCalculatedChoice) return;
    let j = idx + dir;
    while (j > 0 && j < steps.length - 1 && !steps[j].active) j += dir;
    j = Math.max(0, Math.min(steps.length - 1, j));
    dispatch({ type: "NIGHT_GOTO", step: j, stepId: steps[j].id });
  };

  // Atajos de teclado: ← →
  useEffect(() => {
    const onKey = (e) => {
      if (panelRef.current?.closest('[role="tabpanel"][hidden]')) return;
      const t = e.target;
      if (t.closest?.("input, select, textarea, dialog[open]")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!step) return null;
  const holders = (step.holders ?? []).map((id) => byId(state, id)).filter(Boolean);
  if (step.id === "diablillo") {
    holders.splice(0, holders.length, ...state.players.filter(
      (p) => p.role === "diablillo" && p.alive
    ));
  }
  if (step.id === "_minions") {
    const demon = state.players.find((p) => ROLES[p.role]?.team === "demonio" && p.alive);
    if (demon) {
      holders.unshift(demon);
    }
  }
  const isLast = idx === steps.length - 1;

  return (
    <div ref={panelRef} className="flex flex-col gap-3">
      {/* Línea de pasos */}
      <div className="flex flex-wrap gap-1.5" role="list" aria-label="Orden de la noche">
        {steps.map((s, i) => (
          <button
            key={s.id}
            role="listitem"
            type="button"
            disabled={gameEnded || (i > idx && steps.slice(idx, i).some((s) => s.active && hasPendingNightChoice(state, s.id)))}
            onClick={() => {
              if (i > idx && pendingCalculatedChoice) return;
              dispatch({ type: "NIGHT_GOTO", step: i, stepId: s.id });
            }}
            title={s.skipReason ?? s.title}
            className={cn(
              "flex cursor-pointer items-center gap-1 border border-ink px-1.5 py-0.5 text-xs font-semibold",
              i === idx ? "bg-lime text-on-bright shadow-brutal-sm" : i < idx ? "bg-paper-sunken" : "bg-paper-raised",
              !s.active && "line-through opacity-45",
            )}
          >
            <span aria-hidden>{s.icon}</span>
            {s.title}
            {i < idx && s.active && " ✓"}
          </button>
        ))}
      </div>

      <Card tone={step.active ? "paper" : "paper"} className={cn(!step.active && "opacity-70")}>
        <CardHeader className="pt-[10px] pb-2">
          <div className="flex items-start justify-between gap-2">
            <CardTitle as="h2" className="text-3xl">
              <span aria-hidden>{step.icon}</span> {step.title}
            </CardTitle>
            <Badge tone="violet">
              {idx + 1}/{steps.length}
            </Badge>
          </div>
          {holders.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {holders.map((p) => (
                <HolderTag key={p.id} p={p} stepRole={step.role} />
              ))}
            </div>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {step.id === "diablillo" && d.resolved ? (
            <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "UNDO_DEMON_ATTACK" })}>
              <Undo2 /> Deshacer
            </Button>
          ) : !step.active && step.id === "_rose" ? (
            <PhaseNotice title="Paso omitido">{step.skipReason}</PhaseNotice>
          ) : !step.active ? (
            <Alert tone="info" title={step.id === "_rose" ? "Paso omitido" : "No se despierta"}>
              {step.skipReason ?? "Este paso no aplica esta noche."}
            </Alert>
          ) : (
            <StepBody step={step} d={d} patch={patch} slot={slot} setSlot={setSlot} choose={choose} onShow={onShow} holders={holders} n={n} />
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        {step.id === "_dusk" && n > 1 && (
          <Button variant="secondary" size="lg" className="h-10" disabled={gameEnded} onClick={() => dispatch({ type: "RESUME_DAY" })}>
            <Undo2 /> Día {n - 1}
          </Button>
        )}
        <Button variant="secondary" size="lg" onClick={() => go(-1)} disabled={gameEnded || idx === 0} aria-label="Paso anterior">
          <ChevronLeft />
        </Button>
        {isLast ? (
          <Button size="lg" className="flex-1" variant={gameEnded ? "secondary" : "primary"} disabled={gameEnded || pendingCalculatedChoice} onClick={() => dispatch({ type: "START_DAY" })}>
            <Sun /> Comenzar Día {n}
          </Button>
        ) : (
          <Button size="lg" className="flex-1" variant={gameEnded ? "secondary" : "primary"} disabled={gameEnded || pendingCalculatedChoice} onClick={() => go(1)}>
            Siguiente <ChevronRight />
          </Button>
        )}
      </div>
    </div>
  );
}

function HolderTag({ p, stepRole }) {
  const drunkVersion = p.role === "borracho" && stepRole && p.drunkAs === stepRole;
  return (
    <span className={cn("inline-flex items-center gap-1 border border-ink px-2 py-0.5 text-sm font-bold", p.alive ? "bg-paper-raised" : "bg-paper-sunken line-through")}>
      {p.name}
      {drunkVersion && <Badge tone="violet" className="bg-orange text-on-bright">🍺 BORRACHO</Badge>}
      {p.poisoned && <Badge tone="lime" className="bg-orange text-on-bright">🧪 ENVENENADO</Badge>}
      {!p.alive && "💀"}
    </span>
  );
}

function ImpairedNote({ players }) {
  const bad = players.filter(isImpaired);
  if (!bad.length) return null;
  return (
    <Alert tone="warning" title="Habilidad sin efecto" className="bg-orange py-2 text-on-bright [&>span]:border-black [&>div>p]:text-lg [&>div>div]:text-base">
      {bad.map((p) => p.role === "borracho" ? `${p.name} es el Borracho.` : `${p.name} está envenenado.`).join(" ")}
    </Alert>
  );
}

function RegistrationNote({ state, playerIds = [], kinds = ["recluso", "espia"] }) {
  const notes = [];
  const selectedRoles = playerIds.map((id) => byId(state, id)?.role);
  if (kinds.includes("recluso") && selectedRoles.includes("recluso")) {
    notes.push(
      <>
        el <strong>Recluso</strong> puede registrarse como Minion/Demonio
      </>
    );
  }
  if (kinds.includes("espia") && selectedRoles.includes("espia")) {
    notes.push(
      <>
        el <strong>Espía</strong> puede registrarse como Civil/Forastero
      </>
    );
  }
  if (!notes.length) return null;
  return (
    <div className="text-xs text-ink-muted">
      {notes.map((note, index) => (
        <p key={index}>
          ℹ️ Recordá: {note}.
        </p>
      ))}
    </div>
  );
}

function Instruction({ children }) {
  return <p className="text-[15px] leading-snug font-medium">{children}</p>;
}

function NeighborRole({ player }) {
  const role = ROLES[player.role];
  const dual = player.role === "recluso" || player.role === "espia";
  const style = dual
    ? {
        backgroundImage: `linear-gradient(to bottom, ${TEAM_COLORS.bien} 50%, ${TEAM_COLORS.mal} 50%)`,
        backgroundClip: "text",
        WebkitBackgroundClip: "text",
        color: "transparent",
      }
    : { color: role ? (isGood(player) ? TEAM_COLORS.bien : TEAM_COLORS.mal) : undefined };
  return <b style={style}>{player.name} ({roleName(player.role)})</b>;
}

function PhaseNotice({ title, children }) {
  return (
    <div className="border border-ink bg-paper-sunken p-3 text-ink">
      {title && <p className="mb-1 font-bold">{title}</p>}
      {children}
    </div>
  );
}

function ShowButton({ onShow, content, label = "Mostrar al jugador" }) {
  return (
    <Button variant="blue" onClick={() => onShow(content)}>
      <Eye /> {label}
    </Button>
  );
}

function RevealRoleSelect({ actor, subject, value, onChange }) {
  const { state } = useStore();
  const roles = revealRoleOptions(state, actor, subject);
  if (!roles) return null;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-bold">Elegí el rol a mostrar:</span>
      <RoleSelect label="Elegí el rol a mostrar:" roles={roles} value={value} placeholder="- elegir rol -" onChange={onChange} className="bg-pink text-black" selectClassName="bg-pink text-black" />
    </div>
  );
}

function SlotPicker({ state, label, k, d, slot, setSlot, choose, filter, showRole = false, showRoleIcon = false, highlight = true, pinkInGame = true }) {
  const active = slot === k;
  return (
    <div className={cn("flex items-center gap-2", highlight && "border p-1.5", highlight && (active ? "border-ink bg-pink text-on-bright" : "border-transparent"))}>
      <button type="button" onClick={() => setSlot(k)} className="w-24 shrink-0 cursor-pointer text-left text-sm font-bold">
        {label} {active && <span className="text-xs font-normal">(tocá la ronda)</span>}
      </button>
        <PlayerSelect state={state} label={label} value={d[k]} onChange={(v) => v && choose(k, v)} filter={filter} className="flex-1" showRole={showRole} showRoleIcon={showRoleIcon} pinkInGame={pinkInGame} />
    </div>
  );
}

function NumberDial({ value, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <Button size="icon" variant="secondary" aria-label="Menos" onClick={() => onChange(Math.max(0, value - 1))}>
        <Minus />
      </Button>
      <span className="min-w-16 text-center text-5xl font-black">{value}</span>
      <Button size="icon" variant="secondary" aria-label="Más" onClick={() => onChange(value + 1)}>
        <Plus />
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function StepBody({ step, d, patch, slot, setSlot, choose, onShow, holders, n }) {
  const { state, dispatch } = useStore();
  const alive = holders.filter((p) => p.alive);
  const sp = { state, d, slot, setSlot, choose, pinkInGame: !["lavandera", "bibliotecario", "investigador", "adivina"].includes(step.id) };

  if (state.scriptId === "bad-moon-rising" && !step.roleChange && !step.alignmentChange && !["_dusk", "_minions", "_demon", "_rose", "_dawn"].includes(step.id)) {
    return <BmrStepBody step={step} d={d} patch={patch} sp={sp} onShow={onShow} holders={holders} n={n} />;
  }

  if (step.alignmentChange) {
    const player = byId(state, step.alignmentChange.playerId);
    const team = step.alignmentChange.alignment === "bien" ? "Bien" : "Mal";
    return <>
      <Instruction>Despertá a <b>{player?.name}</b> y avisale que ahora pertenece al equipo del <b>{team}</b>.</Instruction>
      <ShowButton onShow={onShow} content={{ title: "Tu alineación ahora es", big: team, lines: [] }} />
    </>;
  }

  if (step.roleChange) {
    const player = byId(state, step.roleChange.playerId);
    const role = ROLES[player?.role ?? step.roleChange.roleId];
    return (
      <>
        <Instruction>Despertá a <b>{player?.name}</b> y avisale que ahora es <b>{role?.name} {role?.icon}</b>.</Instruction>
        <ShowButton onShow={onShow} content={{ title: "Ahora sos", big: `${role?.icon ?? ""} ${role?.name ?? "—"}`, lines: [] }} />
      </>
    );
  }

  switch (step.id) {
    case "_dusk": {
      return (
        <>
          <Instruction>¡Todos los jugadores cierran los ojos!</Instruction>
          {n === 1 && <ul className="list-disc pl-5 text-sm"><li>1ª noche: No hay asesinatos.</li></ul>}
          {state.scriptId === "bad-moon-rising" && <ul className="list-disc pl-5 text-sm"><BmrDuskNotes state={state} /></ul>}
        </>
      );
    }

    case "_minions": {
      const demon = state.players.find((p) => ROLES[p.role]?.team === "demonio");
      const minions = holders;
      const bluffs = (state.minionBluffs ?? []).filter(Boolean);
      return (
        <>
          <Instruction>
            Despertá al Demonio (<b>{demon?.name}</b>) y a los Minions (<b>{minions.map((p) => p.name).join(", ")}</b>).<br />
            Que se reconozcan entre sí.
          </Instruction>
          {state.players.length < 7 && <p className="text-xs text-ink-muted">ℹ️ Regla oficial: con 5-6 jugadores este paso suele omitirse. Decidís vos.</p>}
        </>
      );
    }

    case "_demon": {
      const minions = state.players.filter((p) => teamOf(p) === "minion");
      const bluffs = state.demonBluffs ?? [];
      const setB = (i, v) => {
        const a = [...bluffs];
        a[i] = v;
        dispatch({ type: "SET", key: "demonBluffs", value: a });
      };
      return (
        <>
          <Instruction>
            Despertá al Demonio.<br />
            Mostrále 3 roles del Bien que no están en juego.
          </Instruction>
          {state.scriptId === "bad-moon-rising" && <LunaticDemonInfo state={state} />}
          <div className="grid gap-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center justify-between rounded-lg border border-border bg-surface-secondary px-3 py-2"
              >
                <span className="font-medium">
                  {bluffs[i] ? <RoleChip roleId={bluffs[i]} /> : "Sin definir"}
                </span>
                <span className="text-sm text-ink-muted">Bluff {i + 1}</span>
              </div>
            ))}
          </div>
          <ShowButton
            onShow={onShow}
            content={{
              title: "Roles que NO están en juego",
              big: bluffs.length
                ? bluffs.map(roleName).join(" · ")
                : "No se definieron los 3 bluffs",
              lines: [],
            }}
          />
        </>
      );
    }

    case "_minion_bluffs": {
      const minions = holders;
      const entries = minions.map((p) => ({ player: p, bluffs: minionBluffsFor(state, p.role) }));
      const shared = entries.length > 0 && entries.every((entry) => sameBluffs(entry.bluffs, entries[0].bluffs));
      const groups = shared ? [{ id: "shared", title: "Todos los Minions recibirán los mismos 3 bluffs:", bluffs: entries[0].bluffs }] :
        entries.map(({ player, bluffs }) => ({ id: player.id, title: <>Despertá a <b>{player.name}</b> y mostrále:</>, bluffs }));

      return (
        <>
          <Instruction>
            Despertá a cada Minion por separado.<br />
            Mostráles 3 roles del Bien que no están en juego.
          </Instruction>
          {groups.map(({ id, title, bluffs }) => (
            <div key={id} className="flex flex-col gap-2 border border-ink bg-paper-sunken p-3">
              <p className={shared ? "font-bold" : "font-normal"}>{title}</p>
              {bluffs.length ? (
                <ul className="list-disc pl-5">
                  {bluffs.map((r) => <li key={r}><RoleChip roleId={r} /></li>)}
                </ul>
              ) : <p>No se definieron los 3 bluffs.</p>}
              <ShowButton onShow={onShow} content={{
                title: "Roles que NO están en juego",
                big: bluffs.length === 3 ? bluffs.map(roleName).join(" · ") : "No se definieron los 3 bluffs",
                lines: [],
              }} />
            </div>
          ))}
        </>
      );
    }

    case "envenenador": {
      return (
        <>
          <Instruction>Despertá al Envenenador.</Instruction>
          <ImpairedNote players={alive} />
          <SlotPicker {...sp} label="Envenena a" k="target" showRole showRoleIcon />
        </>
      );
    }

    case "monje": {
      const monkIds = holders.map((p) => p.id);
      return (
        <>
          <Instruction>Despertá al Monje.</Instruction>
          <ImpairedNote players={alive} />
          <SlotPicker {...sp} label="Protege a" k="target" showRole showRoleIcon filter={(p) => !monkIds.includes(p.id)} />
        </>
      );
    }

    case "mayordomo":
      return (
        <>
          <Instruction>Despertá al Mayordomo.</Instruction>
          <SlotPicker {...sp} label="Elige a su Amo" k="target" showRole showRoleIcon filter={(p) => !holders.some((h) => h.id === p.id)} />
        </>
      );

    case "_newdemon": {
      const p = byId(state, state.pendingNewDemon);
      return (
        <>
          <Instruction>
            Despertá a <b>{p?.name}</b> y mostrale que ahora es el <b>Diablillo</b>.
          </Instruction>
          <ShowButton onShow={onShow} content={{ title: "Ahora sos", big: "😈 Diablillo", lines: [] }} />
        </>
      );
    }

    case "diablillo":
      return <ImpStep {...sp} d={d} patch={patch} holders={holders} onShow={onShow} n={n} />;

    case "criador": {
      const target = byId(state, d.target);
      const actor = holders.find((p) => p.death?.when === "noche" && p.death?.n === n) ?? alive[0];
      const hasSelector = !!revealRoleOptions(state, actor, target);
      return (
        <>
          <Instruction>El Criador de Cuervos murió esta noche: despertalo.</Instruction>
          <ImpairedNote players={holders} />
          <SlotPicker {...sp} label="Elige a" k="target" showRole showRoleIcon />
          {target && (
            <>
            <div className="text-center text-base">
              <span className={cn(!hasSelector && "inline-block border border-ink bg-pink px-2 py-1 text-on-bright")}>
                {hasSelector ? "Rol real:" : "Rol a mostrar:"} <RoleChip roleId={target.role} />
              </span>
            </div>
            <RevealRoleSelect actor={actor} subject={target} value={!d.shownFor || d.shownFor === target.id ? d.shownRole : null} onChange={(shownRole) => patch({ shownRole, shownFor: target.id })} />
            </>
          )}
          {!isImpaired(actor) && <RegistrationNote state={state} playerIds={[d.target]} />}
        </>
      );
    }

    case "empatica": {
      const empathNeighbors = holders.filter((p) => p.alive).flatMap((p) => aliveNeighbors(state, p.id).map((neighbor) => neighbor.id));
      return (
        <>
          <Instruction>Despertá a la Empática.</Instruction>
          <ImpairedNote players={alive} />
          {alive.map((p) => { 
            const nb = aliveNeighbors(state, p.id);
            return (
              <div key={p.id} className="flex flex-col gap-2 border border-ink bg-paper-sunken p-3">
                <div className="text-sm">
                  Vecinos vivos de {p.name}:
                  <ul className="list-disc pl-5">
                    {nb.map((x) => (
                      <li key={x.id}>
                        <NeighborRole player={x} />
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="self-center border border-ink bg-pink px-2 py-1 text-center text-base text-on-bright">
                  <b>Resultado calculado:</b> <b>{empathResults(state, p.id).join(" / ")}</b>
                </p>
                <CalculatedChoice stepId="empatica" actorId={p.id} />
              </div>
            );
          })}
          <RegistrationNote state={state} playerIds={empathNeighbors} />
        </>
      );
    }

    case "adivina": {
      const chosen = [d.p1, d.p2].filter(Boolean);
      const real = chosen.length === 2 ? fortuneResult(state, chosen) : null;
      const redHerringPlayers = state.players.filter(
        (p) =>
          chosen.includes(p.id) && (
          (state.redHerring && p.role === state.redHerring) ||
          p.id === state.redHerringPlayer
          )
      );
      return (
        <>
          <Instruction>Despertá a la Adivina.</Instruction>
          <ImpairedNote players={alive} />
          <div className="flex flex-col gap-2 border border-ink bg-paper-sunken p-3">
            <SlotPicker {...sp} label="Jugador A" k="p1" showRole showRoleIcon highlight={false} filter={(p) => !holders.some((holder) => holder.id === p.id)} />
            <SlotPicker {...sp} label="Jugador B" k="p2" showRole showRoleIcon highlight={false} filter={(p) => !holders.some((holder) => holder.id === p.id)} />
            {real !== null && <>
              <p className="mt-0.5 self-center border border-ink bg-pink px-2 py-1 text-center text-base text-on-bright"><b>Resultado calculado:</b> <b className="uppercase">{real}</b></p>
              {alive.map((p) => <CalculatedChoice key={p.id} stepId="adivina" actorId={p.id} />)}
            </>}
          </div>
          {redHerringPlayers.length > 0 && (
            <div className="flex flex-col gap-2 border border-ink bg-blue-soft p-3">
              <div className="text-sm">
                🔮 Falso positivo:
                {redHerringPlayers.map((p) => (
                  <div key={p.id}>
                    <b>{p.name} ({ROLES[p.role]?.icon} {roleName(p.role)})</b>
                  </div>
                ))}
              </div>
            </div>
          )}
          <RegistrationNote state={state} playerIds={chosen} kinds={["recluso"]} />
        </>
      );
    }

    case "sepulturero": {
      const ex = byId(state, state.lastExecution?.id);
      const hasSelector = !!revealRoleOptions(state, alive[0], ex);
      return (
        <>
          <Instruction>Despertá al Sepulturero. Mostrale la carta del rol del jugador{ex && <> (<b>{ex.name}</b>)</>} ejecutado hoy:</Instruction>
          <ImpairedNote players={alive} />
          {ex && (
            <>
            <div className="text-center text-base">
              <span className={cn(!hasSelector && "inline-block border border-ink bg-pink px-2 py-1 text-on-bright")}>
                {hasSelector ? "Rol real:" : "Rol a mostrar:"} <RoleChip roleId={ex.role} />
              </span>
            </div>
            <RevealRoleSelect actor={alive[0]} subject={ex} value={!d.shownFor || d.shownFor === ex.id ? d.shownRole : null} onChange={(shownRole) => patch({ shownRole, shownFor: ex.id })} />
            </>
          )}
          {!isImpaired(alive[0]) && <RegistrationNote state={state} playerIds={[ex?.id]} />}
        </>
      );
    }

    case "espia":
      return (
        <>
          <Instruction>Despertá al Espía y mostrale el tablero.</Instruction>
        </>
      );

    case "chef": {
      return (
        <>
          <Instruction>Despertá al Chef.</Instruction>
          <ImpairedNote players={alive} />
          <p className="self-center border border-ink bg-pink px-2 py-1 text-center text-base text-on-bright">
            <b>Resultado calculado:</b> <b>{chefResults(state).join(" / ")}</b>
          </p>
          {alive.map((p) => <CalculatedChoice key={p.id} stepId="chef" actorId={p.id} />)}
          <RegistrationNote state={state} playerIds={state.players.map((p) => p.id)} />
        </>
      );
    }

    case "lavandera":
    case "bibliotecario":
    case "investigador": {
      const team = PING_TEAM[step.id];
      const receiver = alive[0];
      const noneLib = step.id === "bibliotecario" && !isImpaired(receiver) && !state.players.some((p) => teamOf(p) === "forastero" && p.id !== receiver?.id) && !d.role;
      const roles = scriptRoles(state.scriptId).filter((r) => ROLES[r].team === team);
      const showZero = step.id === "bibliotecario" && (noneLib || d.none);
      const hideSelectors = step.id === "bibliotecario" && healthyLibraryZero(state, d, receiver);
      return (
        <>
          <Instruction>
              Despertá {step.id === "lavandera" ? "a la" : "al"} {ROLES[step.id].name} y {showZero ? "mostrale:" : "mostrale la carta:"}<br />
                <span className="mb-[3px] block text-center"><b className="mt-[7px] inline-block border border-ink bg-pink px-2 py-[5px] text-on-bright">{showZero ? "0 Forasteros" : d.role ? `${ROLES[d.role].icon} ${roleName(d.role)}` : "—"}</b></span>
          </Instruction>
          <ImpairedNote players={alive} />
          {noneLib && <Alert tone="info">No hay forasteros en juego: mostrale <b>0</b>.</Alert>}
          {!hideSelectors && <>
          <SlotPicker {...sp} label="Jugador A" k="p1" showRole highlight={false} filter={(p) => p.id !== receiver?.id} />
          <SlotPicker {...sp} label="Jugador B" k="p2" showRole highlight={false} filter={(p) => p.id !== receiver?.id} />
            <div className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-sm font-bold">Rol a mostrar</span>
              <RoleSelect label="Rol a mostrar" roles={roles} value={d.role} onChange={(v) => patch({ role: v })} className="flex-1" pinkInGame={false} />
            </div>
          </>}
          <ShowButton
            onShow={onShow}
            content={
              noneLib || d.none
                ? { title: "Forasteros en juego", big: "0", lines: [] }
                : { title: "Uno de ellos es", big: d.role ? `${ROLES[d.role].icon} ${roleName(d.role)}` : "—", lines: [[d.p1, d.p2].filter(Boolean).map((id) => nameOf(state, id)).join("  ·  ")] }
            }
          />
          {!hideSelectors && <RegistrationNote state={state} playerIds={[d.p1, d.p2]} kinds={step.id === "investigador" ? ["recluso"] : step.id === "lavandera" || step.id === "bibliotecario" ? ["espia"] : []} />}
        </>
      );
    }

    case "_rose": {
      const changes = lifeChanges(state.players, state.nights[n]?.lifeStart);
      const dead = changes?.died ?? diedThisNight(state, n);
      return (
        <>
          {!changes && <PhaseNotice title="Sin registro inicial">Se muestran las muertes registradas durante esta noche.</PhaseNotice>}
          {dead.length ? (
            <>
              <PhaseNotice title="🌹 Jugadores que murieron esta noche:">
                <ul className="list-disc pl-5">
                  {dead.map((p) => <li key={p.id}>{p.name}</li>)}
                </ul>
              </PhaseNotice>
            </>
          ) : (
            <PhaseNotice>Nadie murió esta noche. No hace falta colocar una rosa.</PhaseNotice>
          )}
        </>
      );
    }

    case "_dawn": {
      const changes = lifeChanges(state.players, state.nights[n]?.lifeStart);
      const dead = changes?.died ?? diedThisNight(state, n);
      const revived = changes?.revived ?? [];
      return (
        <>
          <Instruction>¡Pedí a todos que abran los ojos!</Instruction>
          {!changes && <PhaseNotice title="Sin registro inicial">Esta noche comenzó antes de guardar el estado inicial. No se pueden detectar las resurrecciones.</PhaseNotice>}
          {dead.length ? (
            <PhaseNotice title="💀 Murieron esta noche:">
              <ul className="list-disc pl-5">
                {dead.map((p) => <li key={p.id}>{p.name}</li>)}
              </ul>
            </PhaseNotice>
          ) : (
            <PhaseNotice>Nadie murió esta noche.</PhaseNotice>
          )}
          {revived.length > 0 && (
            <PhaseNotice title="✨ Revivieron esta noche:">
              <ul className="list-disc pl-5">
                {revived.map((p) => <li key={p.id}>{p.name}</li>)}
              </ul>
            </PhaseNotice>
          )}
        </>
      );
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------

function ImpStep({ state, d, slot, setSlot, choose, patch, holders, onShow, n }) {
  const { dispatch } = useStore();
  const imp = holders.find((p) => p.alive) ?? holders[0];
  const target = byId(state, d.target);
  const redirect = d.redirect ?? null;
  const setRedirect = (id) => patch({ redirect: id });
  const [newDemon, setNewDemon] = useState(null);

  if (!imp) return null;

  const monkData = state.nights[n]?.data?.monje;
  const monk = state.players.find((p) => p.role === "monje" && p.alive);
  const protectedByMonk = !!(target && monk && !isImpaired(monk) && monkData?.target === target.id);
  const attackBlockReason = (player) => {
    if (!player) return null;
    if (!player.alive) return "Este jugador ya está muerto.";
    if (monk && !isImpaired(monk) && monkData?.target === player.id) {
      return `Protegido por el ${ROLES.monje.icon} Monje (${monk.name}): no muere.`;
    }
    if (player.role === "soldado" && !player.poisoned) return "Es el Soldado: no muere.";
    return null;
  };
  const targetBlockReason = attackBlockReason(target);
  const redirected = byId(state, redirect);
  const redirectBlockReason = attackBlockReason(redirected);
  let suggestion = null;
  let canDie = true;
  if (target) {
    if (imp.poisoned) {
      suggestion = "El Diablillo está envenenado: nadie muere.";
      canDie = false;
    } else if (target.id === imp.id) {
      suggestion = null;
    } else if (targetBlockReason) {
      suggestion = targetBlockReason;
      canDie = false;
    } else if (target.role === "soldado" && target.poisoned) {
      suggestion = "El Soldado está envenenado: muere.";
    } else if (target.role === "alcalde" && !target.poisoned) {
      suggestion = "Es el Alcalde: podrías redirigir el ataque a otro jugador.";
    } else if (target.role === "alcalde" && target.poisoned) {
      suggestion = "El Alcalde está envenenado: muere.";
    } else {
      suggestion = `${target.name} muere.`;
    }
  }

  const resolve = (victimId, text, wasRedirected = false) => {
    patch({
      resolved: true,
      victim: victimId ?? null,
      text,
      redirected: wasRedirected,
      redirectVictimRoleAtResolution: wasRedirected && victimId
        ? state.players.find((player) => player.id === victimId)?.role ?? null
        : null,
      redirectTargetAliveAtResolution: wasRedirected ? !!redirected && isAliveReally(redirected) : null,
    });
    if (victimId) dispatch({ type: "KILL", id: victimId, cause: "demonio" });
    dispatch({ type: "NIGHT_NEXT_ACTIVE", fromId: "diablillo" });
  };

  if (d.resolved) return null;

  const minions = state.players.filter((p) => p.alive && teamOf(p) === "minion" && p.id !== imp.id);
  const sortedMinions = [...minions].sort((a, b) => (b.role === "mujer") - (a.role === "mujer"));
  const redirectedToSelf = redirected?.id === imp.id && !redirectBlockReason;
  const confirmPass = (wasRedirected = false) => {
    const nd = minions.length ? (newDemon ?? sortedMinions[0]?.id) : null;
    if (minions.length && !nd) return;
    patch({ resolved: true, victim: imp.id, newDemon: nd, redirected: wasRedirected,
      redirectVictimRoleAtResolution: wasRedirected ? imp.role : null,
      redirectTargetAliveAtResolution: wasRedirected ? !!redirected && isAliveReally(redirected) : null,
      text: nd ? `${imp.name} se atacó a sí mismo. ${nameOf(state, nd)} es el nuevo Diablillo.`
        : `${imp.name} se atacó a sí mismo. No hay ningún Minion vivo para convertirse en Diablillo.` });
    dispatch({ type: "STARPASS", impId: imp.id, newId: nd });
    dispatch({ type: "NIGHT_NEXT_ACTIVE", fromId: "diablillo" });
  };
  const passPicker = (wasRedirected = false) => (
    <div className="flex flex-col gap-2 border border-ink bg-pink-soft p-3">
      <span className="text-sm font-bold">¿Qué Minion se convierte en Diablillo?</span>
      {minions.length ? (
        <PlayerSelect state={state} label="Nuevo Diablillo" value={newDemon ?? sortedMinions[0]?.id} onChange={setNewDemon} filter={(p) => minions.includes(p)} showRole />
      ) : (
        <Select aria-label="Nuevo Diablillo" value="no-minion" frameClassName="bg-pink text-black" className="h-10 bg-pink text-black" onChange={() => {}}>
          <option value="no-minion">No hay ningún Minion vivo</option>
        </Select>
      )}
      <Button variant="pink" onClick={() => confirmPass(wasRedirected)}>
        {minions.length ? "Confirmar pase del Diablillo" : "Confirmar muerte del Diablillo"}
      </Button>
    </div>
  );

  return (
    <>
      <Instruction>Despertá al Diablillo.</Instruction>
      <SlotPicker state={state} d={d} slot={slot} setSlot={setSlot} choose={choose} label="Ataca a" k="target" showRole showRoleIcon />
      {suggestion && (!canDie || target?.role === "alcalde" || (target?.role === "soldado" && target.poisoned)) && <Alert tone="info">{suggestion}</Alert>}

      {target && target.id === imp.id && !imp.poisoned ? (
        passPicker()
      ) : (
        target && (
          <div className="flex flex-wrap gap-2">
            {canDie && target.alive && (
              <Button variant="pink" onClick={() => resolve(target.id, `${target.name} muere.`)}>
                💀 Muere {target.name}
              </Button>
            )}
            {!canDie && (
              <Button variant="pink" onClick={() => resolve(null, "Nadie muere esta noche.")}>
                {imp.poisoned ? "❌ Nadie muere" : "❌ No muere"}
              </Button>
            )}
          </div>
        )
      )}

      {target?.role === "alcalde" && target.alive && !target.poisoned && !imp.poisoned && !protectedByMonk && (
        <>
        <div className="flex items-center gap-2">
          <PlayerSelect state={state} label="Redirigir a" value={redirect} onChange={setRedirect} filter={(p) => p.id !== target.id} placeholder="— redirigir a —" className="flex-1 bg-pink text-black shadow-brutal" selectClassName={cn("h-11 bg-pink text-sm font-semibold text-black", !redirect && "font-bold")} showRole showRoleIcon deadIconFirst roleFirst />
          {!redirectedToSelf && <Button variant="pink" size="sm" disabled={!redirect} onClick={() => {
            if (!redirected) return;
            resolve(redirectBlockReason ? null : redirect, redirectBlockReason
              ? `Ataque al Alcalde redirigido a ${redirected.name}. ${redirectBlockReason}`
              : `Ataque al Alcalde redirigido: muere ${redirected.name}.`, true);
          }}>
            Redirigir
          </Button>}
        </div>
        {redirected && <Alert tone="info">{redirectedToSelf ? "El ataque es redirigido hacia el Diablillo." : redirectBlockReason ?? `${redirected.name} muere.`}</Alert>}
        {redirectedToSelf && passPicker(true)}
        </>
      )}
    </>
  );
}

