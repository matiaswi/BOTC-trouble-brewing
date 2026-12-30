// Piezas de UI compartidas por los pasos de la noche (TB y BMR).
import { useState } from "react";
import { Alert, Button, cn } from "@streamuilib/react";
import { Eye, Minus, Plus, Undo2 } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { byId, impairedLabel, isImpaired, nightData } from "../state/logic.js";
import { deathCheck } from "../state/BMR.js";
import { ROLES } from "../data/roles.js";
import { PlayerSelect } from "./ui.jsx";

export function Instruction({ children }) {
  return <p className="text-[15px] leading-snug font-medium">{children}</p>;
}

export function ShowButton({ onShow, content, label = "Mostrar al jugador" }) {
  return (
    <Button variant="blue" onClick={() => onShow(content)}>
      <Eye /> {label}
    </Button>
  );
}

export function SlotPicker({ state, label, k, d, slot, setSlot, choose, filter, pinkInGame = true }) {
  const active = slot === k;
  return (
    <div className={cn("flex items-center gap-2 border p-1.5", active ? "border-ink bg-lime-soft" : "border-transparent")}>
      <button type="button" onClick={() => setSlot(k)} className="w-24 shrink-0 cursor-pointer text-left text-sm font-bold">
        {label} {active && <span className="text-xs font-normal">(tocá la ronda)</span>}
      </button>
      <PlayerSelect state={state} label={label} value={d[k]} onChange={(v) => v && choose(k, v)} filter={filter} className="flex-1" pinkInGame={pinkInGame} />
    </div>
  );
}

export function NumberDial({ value, onChange }) {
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

/** Aviso de que quien actúa está borracho o envenenado. */
export function ImpairedNote({ players }) {
  const { state } = useStore();
  const bad = players.filter((p) => isImpaired(p, state));
  if (!bad.length) return null;
  return (
    <Alert tone="warning" title="Habilidad sin efecto">
      {bad.map((p) => `${p.name} (${impairedLabel(p, state)})`).join(", ")}: su habilidad no funciona.
    </Alert>
  );
}

const EFFECT_LABEL = {
  kill: (name) => `💀 Muere ${name}`,
  fool: () => "🃏 No muere (Bufón)",
  zombuul: () => "🧟 «Muere» (Zombuul)",
  none: () => "🛡️ No muere",
};

/**
 * Resuelve un intento de muerte teniendo en cuenta las protecciones de BMR (ver deathCheck).
 * Sugiere el resultado y el Moderador confirma (o elige el otro).
 * Con stepId el resultado queda guardado en los datos de la noche; sin stepId (de día), en estado local.
 */
export function DeathResolver({ targetId, cause, stepId, k = "target", blockedReason, after, title }) {
  const { state, dispatch } = useStore();
  const [localRes, setLocalRes] = useState(null);
  const res = stepId ? nightData(state, state.night, stepId)[`res_${k}`] : localRes;
  const target = byId(state, targetId);

  if (res) {
    const who = byId(state, res.id);
    return (
      <div className="flex items-center justify-between gap-2 border border-ink bg-paper-sunken p-2 text-sm">
        <span>
          {title && <b>{title}: </b>}
          {res.text ?? `${who?.name}: ${res.effect === "kill" ? "muere" : "no muere"}`}
        </span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            dispatch({ type: "UNDO_DEATH", id: res.id, effect: res.effect, stepId, key: k });
            setLocalRes(null);
          }}
        >
          <Undo2 /> Deshacer
        </Button>
      </div>
    );
  }
  if (!target) return null;

  const check = blockedReason ? { verdict: "survives", effect: "none", reason: blockedReason } : deathCheck(state, targetId, cause);
  const suggested = check.effect;
  const alt = check.verdict === "dies" || (check.verdict === "maybe" && suggested !== "none") ? "none" : "kill";
  const resolve = (effect) => {
    const text =
      effect === "kill"
        ? `💀 ${target.name} muere.`
        : effect === "fool"
          ? `🃏 ${target.name} (Bufón) no muere y pierde su habilidad.`
          : effect === "zombuul"
            ? `🧟 ${target.name} «muere»: sigue vivo y cuenta como muerto.`
            : `🛡️ ${target.name} no muere.`;
    dispatch({ type: "RESOLVE_DEATH", id: target.id, cause, effect, stepId, key: k, text, after });
    if (!stepId) setLocalRes({ id: target.id, effect, text });
  };

  return (
    <div className="flex flex-col gap-2 border border-ink p-2">
      {title && <span className="text-sm font-bold">{title}</span>}
      <Alert tone={check.verdict === "dies" ? "danger" : check.verdict === "maybe" ? "warning" : "info"}>{check.reason}</Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant={suggested === "kill" ? "pink" : "primary"} onClick={() => resolve(suggested)}>
          {EFFECT_LABEL[suggested](target.name)}
        </Button>
        {check.verdict !== "survives" || !blockedReason ? (
          <Button variant="secondary" onClick={() => resolve(alt)}>
            {alt === "kill" ? "Forzar: muere" : check.verdict === "maybe" ? `${ROLES.pacifist.icon} Sobrevive` : "No muere"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
