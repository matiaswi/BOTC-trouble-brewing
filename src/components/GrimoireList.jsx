import { cn } from "@streamuilib/react";
import { useStore } from "../state/store.jsx";
import { ROLES } from "../data/roles.js";
import { isEvil } from "../state/logic.js";

/** Vista en lista del grimorio con estados editables rápidos. */
export default function GrimoireList({ onOpen }) {
  const { state, dispatch } = useStore();
  return (
    <div className="flex flex-col gap-1.5">
      {state.players.map((p, i) => {
        const r = ROLES[p.role];
        return (
          <div
            key={p.id}
            className={cn(
              "flex items-center gap-2 border border-ink px-2 py-1.5 text-sm",
              !p.alive ? "bg-paper-sunken opacity-75" : isEvil(p) ? "bg-pink-soft" : "bg-blue-soft",
            )}
          >
            <span className="w-5 text-right font-bold text-ink-muted">{i + 1}</span>
            <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left" onClick={() => onOpen(p.id)}>
              <b className={cn(!p.alive && "line-through")}>{p.name}</b>{" "}
              <span className="text-ink-muted">
                {r?.icon} {r?.name}
                {p.role === "borracho" && p.drunkAs ? ` (cree ${ROLES[p.drunkAs].name})` : ""}
              </span>
              {p.notes && <span className="block truncate text-xs text-ink-muted">📝 {p.notes}</span>}
            </button>
            <IconToggle on={!p.alive} label={p.alive ? "Marcar muerto" : "Revivir"} onClick={() => dispatch({ type: "TOGGLE_ALIVE", id: p.id })}>
              💀
            </IconToggle>
            <IconToggle on={p.poisoned} label="Envenenado" onClick={() => dispatch({ type: "TOGGLE_POISON", id: p.id })}>
              🧪
            </IconToggle>
            <IconToggle
              on={!p.alive && p.deadVote}
              disabled={p.alive}
              label={p.deadVote ? "Tiene voto de muerto" : "Ya votó muerto"}
              onClick={() => dispatch({ type: "TOGGLE_DEAD_VOTE", id: p.id })}
            >
              {p.alive || p.deadVote ? "🗳️" : "🚫"}
            </IconToggle>
          </div>
        );
      })}
      <p className="pt-1 text-xs text-ink-muted">💀 vivo/muerto · 🧪 envenenado · 🗳️ voto de muerto disponible (🚫 ya votó)</p>
    </div>
  );
}

function IconToggle({ on, label, onClick, disabled, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid size-8 shrink-0 cursor-pointer place-items-center border border-ink text-base disabled:cursor-default disabled:opacity-25",
        on ? "bg-orange shadow-none" : "bg-paper-raised opacity-60 shadow-brutal-sm",
      )}
    >
      {children}
    </button>
  );
}

