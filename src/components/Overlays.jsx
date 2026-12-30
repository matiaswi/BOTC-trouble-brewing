import { useEffect, useRef } from "react";
import { Alert, Badge, Button, Dialog, Input, Switch, Textarea } from "@streamuilib/react";
import { useStore } from "../state/store.jsx";
import { ROLES, TEAM_COLORS } from "../data/roles.js";
import { scriptRoles, scriptRolesOfTeam } from "../data/scripts.js";
import { alignmentOf, byId, inPlay, isDrunk, isEvil, isGood } from "../state/logic.js";
import { RoleSelect, TeamBadge } from "./ui.jsx";

/** Pantalla completa con letra grande para mostrarle info a un jugador de noche. */
export function ShowCard({ content, onClose }) {
  useEffect(() => {
    if (!content) return;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [content, onClose]);
  if (!content) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={content.title}
      onClick={onClose}
      className="fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center gap-6 bg-black p-6 text-center text-white"
    >
      <div className="text-2xl font-semibold opacity-80 sm:text-4xl">{content.title}</div>
      <div className="max-w-[95vw] text-6xl leading-tight font-black break-words sm:text-8xl">{content.big}</div>
      {content.lines?.map((l, i) => (
        <div key={i} className="text-2xl font-semibold sm:text-4xl">
          {l}
        </div>
      ))}
      <div className="absolute bottom-4 text-sm opacity-50">Tocá para cerrar</div>
    </div>
  );
}

/** Alertas del motor de reglas (Virgen, Santo, Torre, Mujer Escarlata…). */
export function AlertsDialog() {
  const { state, dispatch } = useStore();
  if (!state.alerts.length) return null;
  return (
    <Dialog
      open
      title="Recordatorio"
      dismissible={!state.alerts[0]?.cancelAction}
      onOpenChange={(open) => {
        if (open) return;
        const current = state.alerts[0];
        if (current.cancelAction) dispatch(current.cancelAction);
        dispatch({ type: "DISMISS_ALERT", id: current.id });
      }}
    >
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
        {state.alerts.map((item) => (
          <Alert
            key={item.id}
            tone={item.tone}
            icon={null}
            title={item.title}
            style={{ backgroundColor: "var(--blue-soft)" }}
            action={item.actions?.length ? item.actions.map((act, i) => (
              <Button
                key={i}
                variant={act.variant ?? "primary"}
                onClick={() => {
                  if (act.action) dispatch(act.action);
                  dispatch({ type: "DISMISS_ALERT", id: item.id });
                }}
              >
                {act.label}
              </Button>
            )) : (
              <Button
                className="relative mx-auto mt-2"
                aria-label="OK"
                onClick={() => dispatch({ type: "DISMISS_ALERT", id: item.id })}
              >
                <span aria-hidden="true" className="invisible">Entendido</span>
                <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">OK</span>
              </Button>
            )}
          >
            <span className="whitespace-pre-line">{item.text}</span>
          </Alert>
        ))}
      </div>
    </Dialog>
  );
}

/** Ficha de un jugador: rol, estados y notas. */
export function PlayerDialog({ playerId, onClose }) {
  const { state, dispatch } = useStore();
  const alignmentPointer = useRef(null);
  const p = byId(state, playerId);
  if (!p) return null;
  const seat = state.players.indexOf(p) + 1;
  const role = p.role ? ROLES[p.role] : null;
  const civils = scriptRolesOfTeam(state.scriptId, "civil");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${seat}. ${p.name}`} description={role ? <span className={p.role === "mayordomo" ? "whitespace-pre-line" : undefined}>{role.ability}</span> : "Sin rol asignado"} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {role && <TeamBadge team={role.team} />}
          {role && (
            <Badge style={{ backgroundColor: isEvil(p) ? TEAM_COLORS.mal : TEAM_COLORS.bien }}>
              {isEvil(p) ? "Equipo del Mal" : "Equipo del Bien"}
            </Badge>
          )}
          {p.formerRole && <Badge tone="paper">antes: {ROLES[p.formerRole].name}</Badge>}
          {!p.alive && <Badge tone="paper">💀 MUERTO</Badge>}
          {state.scriptId === "bad-moon-rising" && p.fakeDead && <Badge tone="paper">🧟 Zombuul: primera muerte</Badge>}
          {state.scriptId === "bad-moon-rising" && isDrunk(p, state) && <Badge tone="violet">🍺 BORRACHO</Badge>}
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Nombre
          <Input value={p.name} onChange={(e) => dispatch({ type: "RENAME", id: p.id, name: e.target.value })} className="h-10" />
        </label>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Rol
            <RoleSelect label="Rol" roles={scriptRoles(state.scriptId)} value={p.role} onChange={(v) => dispatch({ type: "CHANGE_ROLE", id: p.id, roleId: v })} pinkInGame={false} className="bg-transparent" selectClassName="bg-transparent" />
          </label>
          {p.role === "borracho" && (
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Cree que es
              <RoleSelect label="Cree que es" roles={civils} value={p.drunkAs} onChange={(v) => dispatch({ type: "SET_DRUNK_AS", id: p.id, roleId: v })} pinkInGame={false} className="bg-transparent" selectClassName="bg-transparent" />
            </label>
          )}
          {p.role === "lunatic" && (
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Cree que es
              <RoleSelect label="Demonio que cree ser" roles={scriptRolesOfTeam(state.scriptId, "demonio")} value={p.drunkAs} onChange={(v) => dispatch({ type: "SET_DRUNK_AS", id: p.id, roleId: v })} pinkInGame={false} className="bg-transparent" selectClassName="bg-transparent" />
            </label>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span id="player-alignment" className="text-lg font-semibold">🎭 Alineación</span>
            <div className="relative h-10 w-44 overflow-hidden rounded-full border-2 border-ink focus-within:ring-2 focus-within:ring-ink">
              <div aria-hidden className="pointer-events-none absolute inset-0 flex text-sm font-semibold">
                {[["bien", "BIEN"], ["mal", "MAL"]].map(([value, label]) => {
                  const selected = alignmentOf(p) === value;
                  return <span key={value} className="flex flex-1 items-center justify-center transition-colors"
                    style={{ backgroundColor: selected ? TEAM_COLORS[value] : `color-mix(in oklab, ${TEAM_COLORS[value]} 30%, var(--paper-raised))`, color: selected ? "#171717" : "var(--ink)" }}>
                    {label}
                  </span>;
                })}
              </div>
              <input type="range" min="0" max="1" step="1" className="alignment-slider absolute inset-0 h-full w-full cursor-pointer"
                aria-labelledby="player-alignment" aria-valuetext={alignmentOf(p) === "mal" ? "MAL" : "BIEN"}
                value={alignmentOf(p) === "mal" ? 1 : 0}
                onPointerDown={(e) => { alignmentPointer.current = { x: e.clientX, alignment: alignmentOf(p), moved: false }; }}
                onPointerMove={(e) => {
                  if (alignmentPointer.current && Math.abs(e.clientX - alignmentPointer.current.x) > 5) alignmentPointer.current.moved = true;
                }}
                onClick={(e) => {
                  const pointer = alignmentPointer.current;
                  if (e.detail && pointer && !pointer.moved) {
                    dispatch({ type: "SET_ALIGNMENT", id: p.id, alignment: pointer.alignment === "mal" ? "bien" : "mal" });
                  }
                  alignmentPointer.current = null;
                }}
                onChange={(e) => dispatch({ type: "SET_ALIGNMENT", id: p.id, alignment: e.target.value === "1" ? "mal" : "bien" })} />
            </div>
          </div>
          <Toggle
            id="sw-alive"
            label="🟢 Vivo"
            checked={p.alive}
            onChange={() => dispatch({ type: "TOGGLE_ALIVE", id: p.id })}
          />

          <Toggle
            id="sw-poison"
            label="🧪 Envenenado"
            checked={p.poisoned}
            onChange={() => dispatch({ type: "TOGGLE_POISON", id: p.id })}
          />
          {state.scriptId === "bad-moon-rising" && <>
            <Toggle id="sw-drunk" label="🍺 Borracho por efecto" checked={(p.drunk ?? []).some((effect) => effect.source === "manual")}
              onChange={() => dispatch({ type: "TOGGLE_DRUNK", id: p.id })} />
            {["fool", "courtier", "professor", "assassin", "zombuul"].includes(p.role) &&
              <Toggle id="sw-spent" label="⛔ Habilidad usada" checked={!!p.spent}
                onChange={() => dispatch({ type: "SPEND", id: p.id, value: !p.spent })} />}
          </>}

          {isGood(p) && inPlay(state, "adivina") && (
            <Toggle
              id="sw-rh"
              label="🔮 Falso positivo de la Adivina"
              checked={state.redHerringPlayer === p.id || state.redHerring === p.role}
              onChange={(v) => {
                if (v) {
                  dispatch({ type: "SET", key: "redHerring", value: null });
                  dispatch({ type: "SET", key: "redHerringPlayer", value: p.id });
                } else {
                  if (state.redHerringPlayer === p.id) {
                    dispatch({ type: "SET", key: "redHerringPlayer", value: null });
                  }
                  if (state.redHerring === p.role) {
                    dispatch({ type: "SET", key: "redHerring", value: null });
                  }
                }
              }}
            />
          )}
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Notas (qué dice ser, qué info recibió…)
          <Textarea rows={3} value={p.notes} onChange={(e) => dispatch({ type: "SET_NOTE", id: p.id, notes: e.target.value })} />
        </label>
      </div>
    </Dialog>
  );
}

function Toggle({ id, label, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="text-lg font-semibold">
        {label}
      </span>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

