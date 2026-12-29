import { Badge, Select, cn } from "@streamuilib/react";
import { ROLES, TEAMS, TEAM_ORDER, ROLE_IDS } from "../data/roles.js";
import { useStore } from "../state/store.jsx";

export function RoleAbility({ roleId }) {
  return <div className="whitespace-pre-line text-sm">{ROLES[roleId]?.ability}</div>;
}

export function TeamBadge({ team, className }) {
  if (!team) return null;

  return (
    <Badge
      className={className}
      style={{
        backgroundColor: TEAMS[team].color,
        color: "#171717",
      }}
    >
      {TEAMS[team].label}
    </Badge>
  );
}

export function RoleChip({ roleId, className, showTeam = false }) {
  if (!roleId) return <span className="text-ink-muted">—</span>;
  const r = ROLES[roleId];
  return (
    <span className={cn("inline-flex items-center gap-1 font-semibold", className)}>
      <span aria-hidden>{r.icon}</span>
      {r.name}
      {showTeam && <TeamBadge team={r.team} className="ml-1" />}
    </span>
  );
}

export function PlayerSelect({ state, value, onChange, label, filter = () => true, placeholder = "— elegir jugador —", className, showRole = false, showRoleIcon = false, selectClassName, deadIconFirst = false, roleFirst = false, pinkInGame = true }) {
  const usePink = pinkInGame && (state.phase === "game" || state.phase === "end");
  return (
    <Select
      aria-label={label}
      value={value ?? ""}
      onChange={(e) => {
        const select = e.currentTarget;
        onChange(e.target.value || null);
        if (state.phase === "game") select.blur();
      }}
      frameClassName={cn(className, usePink && "bg-pink text-black")}
      className={cn("h-10", selectClassName, usePink && "bg-pink text-black")}
    >
      <option value="">{placeholder}</option>
      {state.players.filter(filter).map((p) => (
        <option key={p.id} value={p.id}>
          {!p.alive && deadIconFirst ? "💀 " : ""}
          {roleFirst && showRole && p.role
            ? `${showRoleIcon && (p.alive || !deadIconFirst) && ROLES[p.role]?.icon ? `${ROLES[p.role].icon} ` : ""}${ROLES[p.role]?.name ?? p.role} (${p.name})`
            : `${p.name}${showRole && p.role ? ` (${showRoleIcon && ROLES[p.role]?.icon ? `${ROLES[p.role].icon} ` : ""}${ROLES[p.role]?.name ?? p.role})` : ""}`}
          {!p.alive && !deadIconFirst ? " 💀" : ""}
        </option>
      ))}
    </Select>
  );
}

export function RoleSelect({ value, onChange, label, roles = ROLE_IDS, placeholder = "— elegir rol —", className, selectClassName, nameFor, pinkInGame = true }) {
  const { state } = useStore();
  const usePink = pinkInGame && (state.phase === "game" || state.phase === "end");
  return (
    <Select aria-label={label} value={value ?? ""} onChange={(e) => {
      const select = e.currentTarget;
      onChange(e.target.value || null);
      if (state.phase === "game") select.blur();
    }} frameClassName={cn(className, usePink && "bg-pink text-black")} className={cn("h-10", selectClassName, usePink && "bg-pink text-black")}>
      <option value="">{placeholder}</option>
      {TEAM_ORDER.map((t) => {
        const list = roles.filter((r) => ROLES[r].team === t);
        if (!list.length) return null;
        return (
          <optgroup key={t} label={TEAMS[t].plural}>
            {list.map((r) => (
              <option key={r} value={r}>
                {ROLES[r].icon} {nameFor ? nameFor(r) : ROLES[r].name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </Select>
  );
}

/** Grilla de botones de rol, agrupada por equipo. */
export function RoleGrid({ roles = ROLE_IDS, isActive, isDisabled, onPick, labelFor, subFor, colorByTeam = false }) {
  return (
    <div className="flex flex-col gap-3">
      {TEAM_ORDER.map((t) => {
        const list = roles.filter((r) => ROLES[r].team === t);
        if (!list.length) return null;
        return (
          <div key={t}>
            <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
              <TeamBadge team={t} />
            </div>
            <div className="grid grid-cols-4 gap-2">
              {list.map((r) => {
                const active = isActive?.(r);
                const disabled = isDisabled?.(r);
                return (
                  <button
                    key={r}
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(r)}
                    title={ROLES[r].ability}
                    className={cn(
                                  "flex min-h-12 cursor-pointer flex-col items-start justify-center border border-ink px-2 py-1.5 text-left text-sm font-semibold shadow-brutal-sm transition-[translate,box-shadow] duration-100",
                                  "hover:-translate-x-px hover:-translate-y-px hover:shadow-brutal active:translate-x-0.5 active:translate-y-0.5 active:shadow-none",
                                  "disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none disabled:hover:translate-0",
                                  colorByTeam ? "text-black" : active ? "text-[#171717]" : "bg-paper-raised",
                                )}
                                style={active || colorByTeam ? { backgroundColor: TEAMS[t].color } : undefined}
                  >
                    <span>
                      <span aria-hidden>{ROLES[r].icon}</span> {labelFor ? labelFor(r) : ROLES[r].name}
                    </span>
                    {subFor?.(r) && <span className="text-xs font-normal opacity-75">{subFor(r)}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Contador "actual / esperado" con color. */
export function CountPill({ label, value, expected, tone }) {
  const ok = value === expected;
  return (
    <div className={cn("flex flex-col items-center border border-ink px-3 py-1.5 shadow-brutal-sm", ok ? "bg-emerald-600 text-white" : "bg-orange-200 text-orange-950")}>
      <span className="text-xs font-bold uppercase">{label}</span>
      <span className="text-xl font-black">
        {value}
        <span className="text-sm font-semibold">/{expected}</span>
      </span>
    </div>
  );
}

