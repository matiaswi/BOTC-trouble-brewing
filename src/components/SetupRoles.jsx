import { useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Select } from "@streamuilib/react";
import { ArrowRight, BookOpen, Dices, Eraser, Play, Shuffle, Undo2 } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { ROLES, TEAM_COLORS, distribution, distributionsFor, godfatherDistribution, rolesOfTeam } from "../data/roles.js";
import { SCRIPTS, enabledScriptId, scriptRoles, scriptRolesOfTeam, setupMatchesScript } from "../data/scripts.js";
import { SETUPS, setupRoles } from "../data/setups.js";
import { goodRolesNotInPlay, isGood, pick, shuffle, isDrunkPing, pingShownRoles, pingTargetRoles, minionBluffsFor } from "../state/logic.js";
import SeatCircle from "./SeatCircle.jsx";
import { CountPill, PlayerSelect, RoleChip, RoleGrid, RoleSelect, TeamBadge } from "./ui.jsx";

const STEPS = [
  { id: "bag", label: "Set-up" },
  { id: "extras", label: "Preparar roles" },
  { id: "assign", label: "Asignar roles" },
];

const SETUP_CIVILS = [
  "lavandera", "adivina", "alcalde", "monje", "bibliotecario", "empatica",
  "cazador", "soldado", "investigador", "sepulturero", "criador", "virgen", "chef",
];
const BMR_SETUP_CIVILS = [
  "grandmother", "sailor", "gambler", "exorcist", "chambermaid", "pacifist", "gossip", "minstrel",
  "fool", "innkeeper", "courtier", "professor", "tealady",
];
const SETUP_ROLES = [...SETUP_CIVILS, ...Object.keys(ROLES).filter((id) => !SETUP_CIVILS.includes(id))];
const MODERATORS = ["Chino", "Juanma", "Luminat", "Matías Wi"];
const LOCATIONS = ["Casa de Luminat (Belgrano)", "Osi Oso"];

const PING_TEAMS = { lavandera: "civil", bibliotecario: "forastero", investigador: "minion" };
const ROLE_TEAMS = ["civil", "forastero", "minion", "demonio"];
function bagDistribution(state) {
  const counts = Object.fromEntries(ROLE_TEAMS.map((team) => [team, 0]));
  for (const role of state.bag) {
    const team = ROLES[role]?.team;
    if (ROLE_TEAMS.includes(team)) counts[team]++;
  }
  const n = state.players.length;
  const possible = state.bag.includes("godfather")
    ? [godfatherDistribution(n, [-1, 1].includes(state.godfatherShift) ? state.godfatherShift : 0)]
    : distributionsFor(n, state.bag);
  const match = possible.find((candidate) => candidate && ROLE_TEAMS.every((team) => counts[team] === candidate[team]));
  return { counts, dist: match ?? possible[0], matches: !!match };
}
const hasOutsiders = (bag) => bag.some((role) => ROLES[role]?.team === "forastero");
const validDrunkToken = (state) => ROLES[state.drunkToken]?.team === "civil" &&
  scriptRoles(state.scriptId).includes(state.drunkToken) && !state.bag.includes(state.drunkToken)
  ? state.drunkToken : null;
const hasPingRole = (state, id) => state.bag.includes(id) ||
  (state.bag.includes("borracho") && state.drunkToken === id);
const setupRoleName = (state, role) => role === "borracho" && ROLES[state.drunkToken]
  ? `Borracho (${ROLES[state.drunkToken].name})` : ROLES[role].name;

function firstNightPrepComplete(state, id, team) {
  const config = state.firstNightPrep?.[id];
  if (id === "bibliotecario" &&
    (((isDrunkPing(state, id) || config?.unrestricted) && config?.none === true) ||
      (!isDrunkPing(state, id) && !hasOutsiders(state.bag) && config?.none !== false))) return true;
  const targets = pingTargetRoles(state, id);
  if (!config || !pingShownRoles(state, team, id).includes(config.role)) return false;
  if (!isDrunkPing(state, id) && !config.unrestricted) return targets.includes(config.otherRole) && config.role !== config.otherRole;
  return targets.includes(config.target1) && targets.includes(config.target2) && config.target1 !== config.target2;
}

export default function SetupRoles({ settings, onNewGame }) {
  const { state, dispatch } = useStore();
  const step = state.setupStep;
  const set = (key, value) => dispatch({ type: "SET", key, value });
  const n = state.players.length;
  const needsDrunkToken = state.bag.includes("borracho") &&
    !validDrunkToken(state);
  const needsLunaticRole = state.bag.includes("lunatic") &&
    (ROLES[state.lunaticRole]?.team !== "demonio" || !scriptRoles(state.scriptId).includes(state.lunaticRole));
  const needsGodfatherShift = state.bag.includes("godfather") &&
    (![-1, 1].includes(state.godfatherShift) || state.bag.filter((role) => ROLES[role]?.team === "forastero").length !== godfatherDistribution(n, state.godfatherShift)?.forastero);

  const canProceedBag =
    state.bag.length === n &&
    bagDistribution(state).matches &&
    state.bag.some((role) => ROLES[role]?.team === "demonio") &&
    !needsDrunkToken &&
    !needsLunaticRole &&
    !needsGodfatherShift &&
    !!state.moderator?.trim() &&
    !!state.location?.trim();

  const hasFT = state.bag.includes("adivina");
  const hasBuchon = state.bag.includes("buchon");
  const minionRoles = state.bag.filter((r) => ROLES[r]?.team === "minion");
  const availableBluffs = new Set(goodRolesNotInPlay(state).filter((r) => r !== "borracho"));
  const validBluffs = (values = []) => values.length === 3 && new Set(values).size === 3 && values.every((r) => availableBluffs.has(r));
  const validRedHerring = state.bag.includes(state.redHerring) && state.redHerring !== "adivina" && isGood({ role: state.redHerring });
  const validGrandchild = state.bag.includes(state.grandchildRole) && state.grandchildRole !== "grandmother" && isGood({ role: state.grandchildRole });

  const missing = [];
  if (hasFT && !validRedHerring) missing.push("el falso positivo de la Adivina");
  if (state.bag.includes("grandmother") && !validGrandchild) missing.push("el nieto de la Abuela");
  if (!validBluffs(state.demonBluffs)) missing.push("los 3 roles para el Demonio");
  const hasMinionBluffs = minionRoles.some((r) => minionBluffsFor(state, r).length > 0);
  if ((hasBuchon || hasMinionBluffs) && (state.minionBluffMode === "individual"
    ? minionRoles.some((r) => !validBluffs(state.minionBluffsByRole?.[r]))
    : !validBluffs(state.minionBluffs))) missing.push("los 3 bluffs de cada Minion");
  for (const [id, team] of Object.entries(PING_TEAMS)) {
    if (hasPingRole(state, id) && !firstNightPrepComplete(state, id, team)) missing.push(ROLES[id].name);
  }

  const canAssign = missing.length === 0;

  const navigation = (
      <div className="flex flex-wrap items-center gap-2">
        <Button
  size="sm"
  variant="secondary"
  onClick={() => {
    if (step === "extras" || step === "assign") {
      onNewGame();
    } else {
      set("phase", "seats");
    }
  }}
>
  1 · Ronda de jugadores
</Button>

{STEPS.map((s, i) => (
  <Button
    key={s.id}
    size="sm"
    variant={step === s.id ? "primary" : "secondary"}
    disabled={
        (step === "bag" && s.id === "assign") ||
        (step === "bag" && s.id === "extras" && !canProceedBag) ||
        (s.id === "assign" && !canAssign)
      }
    onClick={() => {
      if (
        (step === "extras" || step === "assign") &&
        s.id === "bag"
      ) {
        onNewGame();
      } else if (step === "bag" && s.id === "extras") {
        dispatch({ type: "ADVANCE_SETUP" });
      } else {
        set("setupStep", s.id);
      }
    }}
  >
    {i + 2} · {s.label}
  </Button>
))}
      </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {step !== "bag" && navigation}
      {step === "bag" && <BagStep canProceed={canProceedBag} navigation={navigation} />}
      {step === "assign" && <AssignStep settings={settings} />}
      {step === "extras" && <ExtrasStep canAssign={canAssign} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function BagStep({ canProceed, navigation }) {
  const { state, dispatch } = useStore();
  const detailSelect = (label, icon, field, options) => {
    const value = state[field] ?? "";
    const selected = state[`${field}Option`] || (value ? (options.includes(value) ? value : "Otro") : "");
    return (
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={`game-${field}`}>{icon} {label}</label>
        <select
          id={`game-${field}`}
          className="w-full border border-ink bg-paper-raised px-2 py-1.5"
          value={selected}
          onChange={(e) => dispatch({ type: "SET_GAME_DETAIL", field, option: e.target.value })}
        >
          <option value="">- elegir {label.toLowerCase()} -</option>
          {options.map((option) => <option key={option} value={option}>{option}</option>)}
          <option value="Otro">Otro</option>
        </select>
        {selected === "Otro" && (
          <input
            aria-label={`Escribir ${label.toLowerCase()}`}
            className="border border-ink bg-paper-raised px-2 py-1.5"
            placeholder={field === "location" ? "Escribí el nombre del lugar" : "Escribí el nombre del moderador"}
            value={value}
            onChange={(e) => dispatch({ type: "SET", key: field, value: e.target.value })}
          />
        )}
      </div>
    );
  };
  const selectedScript = enabledScriptId(state.scriptId);
  const available = scriptRoles(selectedScript);
  const teamRoles = (team) => scriptRolesOfTeam(selectedScript, team);
  const n = state.players.length;
  const { counts, dist, matches: ok } = bagDistribution(state);
  const needsDrunkToken = state.bag.includes("borracho") && (!state.drunkToken || state.bag.includes(state.drunkToken));
  const civilsNotInBag = teamRoles("civil").filter((r) => !state.bag.includes(r));
  const drunkSelection = validDrunkToken(state);
  const demons = teamRoles("demonio");

  const randomBag = () => {
    const minions = shuffle(teamRoles("minion")).slice(0, distribution(n).minion);
    const shift = pick([-1, 1]);
    const d = minions.includes("godfather") ? godfatherDistribution(n, shift) : pick(distributionsFor(n, minions));
    const forasteros = shuffle(teamRoles("forastero")).slice(0, d.forastero);
    const civiles = shuffle(teamRoles("civil")).slice(0, d.civil);
    const bag = [pick(teamRoles("demonio")), ...minions, ...forasteros, ...civiles];
    dispatch({ type: "SET", key: "bag", value: bag });
    dispatch({ type: "SET", key: "godfatherShift", value: bag.includes("godfather") ? shift : null });
    const free = teamRoles("civil").filter((r) => !bag.includes(r));
    dispatch({ type: "SET", key: "drunkToken", value: bag.includes("borracho") ? pick(free) : null });
    dispatch({ type: "SET_LUNATIC_ROLE", roleId: bag.includes("lunatic") ? pick(demons) : null });
  };

  return (
    <>
    <SetupCatalog navigation={navigation} scriptCard={
      <Card className="self-start">
        <CardHeader className="py-[4px]">
          <CardTitle className="text-center text-[18px]">Script</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-2 py-[5px] sm:grid-cols-3">
          {SCRIPTS.map(({ id, name, enabled }) => (
            <Button key={id} variant="secondary" className={`h-auto min-h-8 w-full min-w-0 whitespace-normal px-2 py-1 text-xs border shadow-none ${selectedScript === id ? "border-ink/60 bg-[#c8cbd1] text-[#24242a]" : "border-ink/30"}`} disabled={!enabled} aria-pressed={selectedScript === id} onClick={() => dispatch({ type: "SELECT_SCRIPT", id })}>
              {name}
            </Button>
          ))}
        </CardContent>
      </Card>
    }>
      <Button variant="blue" size="sm" onClick={randomBag}>
        <Dices /> Set-up al azar
      </Button>
      <Button variant="secondary" size="sm" onClick={() => (dispatch({ type: "SET", key: "bag", value: [] }), dispatch({ type: "SET", key: "drunkToken", value: null }), dispatch({ type: "SET", key: "lunaticRole", value: null }), dispatch({ type: "SET", key: "godfatherShift", value: null }))}>
        <Eraser /> Vaciar
      </Button>
    </SetupCatalog>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="self-start">
        <CardHeader>
          <CardTitle as="h2">2 · Selección de roles</CardTitle>
          <CardDescription>
            Elegí los {n} roles que van a estar presentes. {selectedScript === "bad-moon-rising"
              ? "El Padrino modifica el set-up sumando o restando 1 FORASTERO."
              : "Con el Barón se agregan 2 FORASTEROS y se quitan 2 CIVILES."}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-[28px]">
          <RoleGrid
            roles={(selectedScript === "bad-moon-rising" ? [...BMR_SETUP_CIVILS, ...SETUP_ROLES.filter((r) => !BMR_SETUP_CIVILS.includes(r))] : SETUP_ROLES).filter((r) => available.includes(r))}
            isActive={(r) => state.bag.includes(r)}
            onPick={(r) => dispatch({ type: "BAG_TOGGLE", roleId: r })}
            subFor={(r) => r === "borracho" && drunkSelection ? `como ${ROLES[drunkSelection].name}`
              : r === "lunatic" && state.lunaticRole ? `como ${ROLES[state.lunaticRole].name}` : null}
          />
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4">
        <Card tone={ok ? "lime" : "paper"}>
          <CardHeader className="py-[18px]">
            <CardTitle className="text-center text-2xl">Set-Up para {n} jugadores</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 pb-[16px]">
            <div className="grid grid-cols-4 gap-2">
              <CountPill label="Civ" value={counts.civil} expected={dist.civil} />
              <CountPill label="For" value={counts.forastero} expected={dist.forastero} />
              <CountPill label="Min" value={counts.minion} expected={dist.minion} />
              <CountPill label="Dem" value={counts.demonio} expected={dist.demonio} />
            </div>
            <div className="text-sm text-ink-muted">
              Roles en la bolsa: {state.bag.length} / {n}
            </div>
          </CardContent>
        </Card>
        <Card className="-mt-[2px]">
          <CardHeader className="py-2"><CardTitle className="text-center">Datos de la partida</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 pt-2 pb-[10px]">
            {detailSelect("Moderador", "💻", "moderator", MODERATORS)}
            {detailSelect("Lugar", "📍", "location", LOCATIONS)}
          </CardContent>
        </Card>

        {state.bag.includes("godfather") && (
          <Card tone="pink">
            <CardHeader className="py-[15px]">
              <CardTitle>{ROLES.godfather.icon} Padrino</CardTitle>
              <CardDescription>Cantidad de Forasteros respecto al set-up base:</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-2">
                <Select aria-label="Cantidad de Forasteros respecto al set-up base" className="h-10" value={state.godfatherShift ?? ""}
                  onChange={(e) => dispatch({ type: "SET_GODFATHER_SHIFT", shift: Number(e.target.value) })}>
                  <option value="">— elegir —</option>
                  <option value={1}>+1 Forastero</option>
                  <option value={-1}>-1 Forastero</option>
                </Select>
              </div>
            </CardContent>
          </Card>
        )}
        {state.bag.includes("borracho") && (
          <Card tone="violet">
            <CardHeader className="py-[14px]">
              <CardTitle>🍺 Borracho</CardTitle>
              <CardDescription>¿Qué rol de CIVIL (que no está presente en el set-up) va a sacar el Borracho creyendo que es su rol?</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <RoleSelect
                label="Civil que cree ser el Borracho"
                roles={civilsNotInBag}
                value={drunkSelection}
                onChange={(v) => dispatch({ type: "SET", key: "drunkToken", value: v })}
                className="flex-1"
              />
              <Button size="icon" variant="blue" aria-label="Sugerir civil" onClick={() => dispatch({ type: "SET", key: "drunkToken", value: pick(civilsNotInBag) })}>
                <Shuffle />
              </Button>
            </CardContent>
          </Card>
        )}

        {state.bag.includes("lunatic") && (
          <Card tone="violet">
            <CardHeader className="py-[15px]">
              <CardTitle>🌀 Lunático</CardTitle>
              <CardDescription>¿Qué rol de DEMONIO cree ser el Lunático?</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <RoleSelect
                label="Demonio que cree ser el Lunático"
                roles={demons}
                value={state.lunaticRole}
                onChange={(roleId) => dispatch({ type: "SET_LUNATIC_ROLE", roleId })}
                className="flex-1"
              />
              <Button size="icon" variant="blue" aria-label="Sugerir demonio" onClick={() => dispatch({ type: "SET_LUNATIC_ROLE", roleId: pick(demons) })}>
                <Shuffle />
              </Button>
            </CardContent>
          </Card>
        )}

        <Button
        size="lg"
        disabled={!canProceed}
        onClick={() => dispatch({ type: "ADVANCE_SETUP" })}
      >
        Siguiente<ArrowRight />
      </Button>
      </div>
    </div>
    </>
  );
}

function SetupCatalog({ children, navigation, scriptCard }) {
  const { state, dispatch } = useStore();
  const [open, setOpen] = useState(false);
  const [matchingOnly, setMatchingOnly] = useState(true);
  const [allowAnyCount, setAllowAnyCount] = useState(false);
  const [filters, setFilters] = useState({ civiles: "", forasteros: "", minions: "", demonio: "", autor: "" });
  const count = state.players.length;
  const filterFields = [
    ["civiles", "Civiles", "civil"], ["forasteros", "Forasteros", "forastero"], ["minions", "Minions", "minion"],
    ["demonio", "Demonio", "demonio"], ["autor", "Autor"],
  ];
  const filterValues = (setup, key) => Array.isArray(setup[key]) ? setup[key] : [setup[key]];
  const compatible = SETUPS.filter((setup) => setupMatchesScript(setup, state.scriptId));
  const entries = compatible.filter((setup) => (!matchingOnly || setup.jugadores === count) &&
    filterFields.every(([key]) => !filters[key] || filterValues(setup, key).includes(filters[key])));
  if (!matchingOnly) entries.sort((a, b) => a.jugadores - b.jugadores);
  const hasModifiedFilters = Object.values(filters).some(Boolean);
  const clearFilters = () => {
    setFilters({ civiles: "", forasteros: "", minions: "", demonio: "", autor: "" });
  };
  const roleList = (ids) => ids.length ? ids.map((id, index) => (
    <span key={id}>
      {index > 0 && " · "}
      <span className="whitespace-nowrap">{ROLES[id].icon} {ROLES[id].name}</span>
    </span>
  )) : "—";
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex min-w-0 flex-col gap-4 lg:self-center">
          {navigation}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="blue" size="sm" onClick={() => setOpen(!open)} aria-expanded={open}>
              <BookOpen /> {open ? "Cerrar catálogo de set-ups" : "Consultar catálogo de set-ups"}
            </Button>
            {children}
          </div>
        </div>
        {scriptCard}
      </div>
      {open && (
        <Card className="mt-1">
          <CardHeader>
            <CardTitle>Catálogo de set-ups</CardTitle>
            <CardDescription>Podés modificar los roles después de cargar un determinado set-up.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={matchingOnly} onChange={(e) => setMatchingOnly(e.target.checked)} />
                Mostrar solo set-ups para {count} jugadores
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={allowAnyCount} onChange={(e) => setAllowAnyCount(e.target.checked)} />
                Permitir cargar set-ups con cualquier cantidad de jugadores
              </label>
            </div>
            <div className="flex items-center gap-3 overflow-x-auto pb-2">
              {filterFields.map(([key, label, team]) => {
                const values = [...new Set(compatible.flatMap((setup) => filterValues(setup, key)))];
                const display = (value) => key === "autor" ? value : `${ROLES[value].icon} ${ROLES[value].name}`;
                values.sort((a, b) => display(a).localeCompare(display(b), "es"));
                return (
                  <label key={key} className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm font-semibold">
                    {label}
                    <select className={`border border-ink bg-paper-raised p-2 font-normal text-ink ${team ? "w-56 shrink-0" : "min-w-0"}`} style={team ? { backgroundColor: TEAM_COLORS[team], color: "#171717" } : undefined} value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
                      <option value="">Todos</option>
                      {values.map((value) => <option key={value} value={value}>{display(value)}</option>)}
                    </select>
                  </label>
                );
              })}
              <Button size="sm" variant="secondary" className="shrink-0" disabled={!hasModifiedFilters} onClick={clearFilters}>Limpiar filtros</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm [&_th]:px-[6px] [&_td]:px-[6px]">
                <thead><tr>{["Cantidad de jugadores", "Civiles", "Forasteros", "Minions", "Demonio", "Autor", "Observaciones", ""].map((title) => <th key={title} className="border border-ink p-2 text-center">{title}</th>)}</tr></thead>
                <tbody>{entries.map((setup) => (
                  <tr key={setup.id}>
                    <td className="border border-ink p-2 text-center">{setup.jugadores}</td>
                    {[setup.civiles, setup.forasteros, setup.minions, [setup.demonio]].map((ids, i) => <td key={i} className={`border border-ink p-2 ${i > 0 ? "text-center" : ""}`}>{roleList(ids)}</td>)}
                    <td className="border border-ink p-2 text-center">{setup.autor}</td>
                    <td className="border border-ink p-2">{setup.observaciones}</td>
                    <td className="border border-ink p-2"><Button size="sm" className="min-w-[110px]" disabled={!allowAnyCount && setup.jugadores !== count} onClick={() => {
                      dispatch({ type: "LOAD_SETUP", roles: setupRoles(setup), drunkAs: setup.borrachoComo });
                      setOpen(false);
                    }}>Cargar</Button></td>
                  </tr>
                ))}</tbody>
              </table>
              {!entries.length && <p className="mt-4 py-2 text-sm font-bold">{Object.values(filters).some(Boolean) ? "No hay set-ups que coincidan con los filtros." : "No hay set-ups para esa cantidad de jugadores."}</p>}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function AssignStep({ settings }) {
  const { state, dispatch } = useStore();
  const current = state.assignIndex == null ? null : state.players[state.assignIndex] ?? null;
  const owner = (r) => state.players.find((p) => p.role === r);
  const assigned = state.players.filter((p) => p.role).length;
  const all = assigned === state.players.length;
  const hasFT = state.bag.includes("adivina");
  const redHerringCandidates = state.bag.filter(
    (r) => r !== "adivina" && isGood({ role: r })
  );
  const invalidRedHerring =
    hasFT && !redHerringCandidates.includes(state.redHerring);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_500px]">
      <div className="min-w-0 lg:mt-0 lg:[&>div]:max-h-[calc(100dvh-100px)]">
          <SeatCircle
            state={state}
            colorByTeam
            selected={current ? { [current.id]: "ahora" } : {}}
            onSeatClick={(id) => dispatch({ type: "SET", key: "assignIndex", value: state.players.findIndex((p) => p.id === id) })}
            onMove={(fromId, toId) => dispatch({ type: "MOVE_PLAYER", fromId, toId, mode: settings.moveMode })}
          >
          <div className="text-3xl font-black">
            {assigned}/{state.players.length}
          </div>
          <div className="text-sm text-ink-muted">roles asignados</div>
        </SeatCircle>
      </div>

      <div className="flex flex-col gap-4 lg:-mt-5">
        <Card tone="lime">
          <CardHeader>
            <CardTitle as="h2">
              {current ? `Asiento ${state.assignIndex + 1}: ${current.name}` : "Seleccioná un jugador"}
            </CardTitle>
            <CardDescription>
              {all
                ? "¡Roles asignados! Si es necesario, tocá un asiento para modificarlo."
                : "Al asignar un rol, se pasa al siguiente jugador de la ronda."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {current?.role && (
              <div className="flex items-center justify-between gap-2 border border-ink bg-paper-raised p-2">
                <span>
                  Tiene: <RoleChip roleId={current.role} />
                  {current.role === "borracho" && current.drunkAs && <span className="text-sm"> (cree ser {ROLES[current.drunkAs].name})</span>}
                  {current.role === "lunatic" && current.drunkAs && <span className="text-sm"> (cree ser {ROLES[current.drunkAs].name})</span>}
                </span>
                <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "UNASSIGN", playerId: current.id })}>
                  <Undo2 /> Quitar
                </Button>
              </div>
            )}
            <RoleGrid
              roles={state.bag}
              colorByTeam={true}
              isActive={(r) => current?.role === r}
              isDisabled={(r) => !current || (owner(r) && owner(r).id !== current.id)}
              onPick={(r) => current && dispatch({ type: "ASSIGN", playerId: current.id, roleId: r })}
              labelFor={(r) => r === "borracho" && state.drunkToken ? `Borracho (${ROLES[state.drunkToken].name})`
                : r === "lunatic" && state.lunaticRole ? `Lunático (${ROLES[state.lunaticRole].name})` : ROLES[r].name}
              subFor={(r) => (owner(r) ? `✓ ${owner(r).name}` : null)}
            />
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button variant="blue" onClick={() => dispatch({ type: "AUTO_ASSIGN" })} disabled={all}>
            <Dices /> Repartir el resto al azar
          </Button>
        </div>
        {invalidRedHerring && (
          <Alert tone="warning">
            {state.redHerring
              ? "El falso positivo seleccionado ya no es válido. Elegí otro rol:"
              : "Todavía no elegiste el falso positivo de la Adivina:"}
            <RoleSelect
              label="Falso positivo"
              roles={redHerringCandidates}
              value={state.redHerring}
              onChange={(v) => dispatch({ type: "SET", key: "redHerring", value: v })}
            />
          </Alert>
        )}

      <Button
        size="lg"
        disabled={!all || invalidRedHerring}
        onClick={() => dispatch({ type: "START_GAME" })}
      >
        <Play /> Comenzar partida (Noche 1)
      </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ExtrasStep({ canAssign }) {
  const { state, dispatch } = useStore();
  const set = (key, value) => dispatch({ type: "SET", key, value });
  const notInPlay = goodRolesNotInPlay(state);
  const grandchildCandidates = state.bag.filter((r) => r !== "grandmother" && isGood({ role: r }));
  const hasFT = state.bag.includes("adivina");
  const hasBuchon = state.bag.includes("buchon");
  const minionRoles = state.bag.filter((r) => ROLES[r]?.team === "minion");
  const redHerringCandidates = state.bag.filter(
    (r) => r !== "adivina" && isGood({ role: r })
  );

  const suggestBluffs = (key) => {
  const available = ["demonBluffs", "minionBluffs"].includes(key)
    ? notInPlay.filter((r) => r !== "borracho")
    : notInPlay;

  set(key, shuffle(available).slice(0, 3));
};
  const setBluff = (key, i, v) => {
    const arr = [...(state[key] ?? [])];
    arr[i] = v;
    set(key, arr);
  };

  const bluffEditor = (key, title, desc, tone) => (
    <Card tone={tone}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{desc}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <RoleSelect
            key={i}
            label={`${title} ${i + 1}`}
            roles={notInPlay.filter((r) => (!["demonBluffs", "minionBluffs"].includes(key) || r !== "borracho") && (r === state[key]?.[i] || !(state[key] ?? []).includes(r)))}
            value={state[key]?.[i]}
            onChange={(v) => setBluff(key, i, v)}
          />
        ))}
        <Button size="sm" variant="blue" onClick={() => suggestBluffs(key)}>
          <Shuffle /> Sugerir 3 al azar
        </Button>
      </CardContent>
    </Card>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-4">
        {bluffEditor("demonBluffs", "😈 Bluffs para el Demonio", "3 roles del equipo del Bien que NO están en juego.", "pink")}
        {minionRoles.length > 0 && (
          <Card tone="pink">
            <CardHeader>
              <CardTitle>🗣️ Bluffs para los Minions{hasBuchon ? " (efecto del Buchón)" : ""}</CardTitle>
              <CardDescription>{hasBuchon
                ? "Elegí los 3 roles del Bien que recibirá cada Minion la primera noche."
                : "Opcional. Si vas a mostrar bluffs a los Minions, elegí los 3 roles que recibirá cada uno."}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={state.minionBluffMode !== "individual" ? "primary" : "secondary"} onClick={() => set("minionBluffMode", "shared")}>Iguales para todos los Minions</Button>
                <Button size="sm" variant="secondary" disabled={(state.demonBluffs ?? []).filter(Boolean).length !== 3} onClick={() => {
                  set("minionBluffs", [...state.demonBluffs]);
                  set("minionBluffMode", "shared");
                }}>Mismos Bluffs que el Demonio</Button>
                <Button size="sm" variant={state.minionBluffMode === "individual" ? "primary" : "secondary"} onClick={() => set("minionBluffMode", "individual")}>Por Minion</Button>
              </div>
              {state.minionBluffMode !== "individual" ? (
                <>
                  {[0, 1, 2].map((i) => (
                    <RoleSelect key={i} label={`Bluff ${i + 1}`} roles={notInPlay.filter((r) => r !== "borracho" && (r === state.minionBluffs?.[i] || !(state.minionBluffs ?? []).includes(r)))} value={state.minionBluffs?.[i]} onChange={(v) => setBluff("minionBluffs", i, v)} />
                  ))}
                  <Button size="sm" variant="blue" onClick={() => suggestBluffs("minionBluffs")}><Shuffle /> Sugerir 3 al azar</Button>
                </>
              ) : minionRoles.map((roleId) => {
                const bluffs = state.minionBluffsByRole?.[roleId] ?? [];
                const update = (values) => set("minionBluffsByRole", { ...state.minionBluffsByRole, [roleId]: values });
                return (
                  <div key={roleId} className="flex flex-col gap-2 border border-ink p-3">
                    <h3 className="font-bold">{ROLES[roleId].name}</h3>
                    {[0, 1, 2].map((i) => (
                      <RoleSelect key={i} label={`Bluff ${i + 1}`} roles={notInPlay.filter((r) => r !== "borracho" && (r === bluffs[i] || !bluffs.includes(r)))} value={bluffs[i]} onChange={(v) => { const next = [...bluffs]; next[i] = v; update(next); }} />
                    ))}
                    <div className="grid grid-cols-2 gap-2">
                      <Button size="sm" variant="blue" className="min-w-0 whitespace-normal" onClick={() => update(shuffle(notInPlay.filter((r) => r !== "borracho")).slice(0, 3))}><Shuffle /> Sugerir 3 al azar</Button>
                      <Button size="sm" variant="secondary" className="min-w-0 whitespace-normal" disabled={(state.demonBluffs ?? []).filter(Boolean).length !== 3} onClick={() => update([...state.demonBluffs])}>Mismos Bluffs que el Demonio</Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}
      </div>

      <div className="flex flex-col gap-4">

      <Button
        size="lg"
        className="mb-4"
        disabled={!canAssign}
        onClick={() => dispatch({ type: "SET", key: "setupStep", value: "assign" })}
      >
        Siguiente<ArrowRight />
      </Button>
      {hasFT && (
        <Card tone="blue">
          <CardHeader>
            <CardTitle>🔮 Falso positivo de la Adivina</CardTitle>
            <CardDescription>Un jugador del equipo del Bien, que la Adivina verá como Falso Positivo toda la partida.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <div className="flex-1">
              <RoleSelect label="Falso positivo" roles={redHerringCandidates} value={state.redHerring} onChange={(v) => set("redHerring", v)} nameFor={(r) => r === "borracho" && ROLES[state.drunkToken] ? `Borracho (${ROLES[state.drunkToken].name})` : ROLES[r].name} />
            </div>
            <Button size="icon" variant="blue" aria-label="Elegir al azar" disabled={!redHerringCandidates.length} onClick={() => set("redHerring", pick(redHerringCandidates) ?? null)}><Shuffle /></Button>
          </CardContent>
        </Card>
      )}
      {state.bag.includes("grandmother") && (
        <Card tone="blue">
          <CardHeader>
            <CardTitle>👵 Nieto de la Abuela</CardTitle>
            <CardDescription>Elegí un jugador del Bien para que la Abuela conozca su identidad y rol.</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <div className="flex-1">
              <RoleSelect label="Nieto de la Abuela" roles={grandchildCandidates} value={state.grandchildRole} onChange={(v) => set("grandchildRole", v)} />
            </div>
            <Button size="icon" variant="blue" aria-label="Elegir nieto al azar" disabled={!grandchildCandidates.length} onClick={() => set("grandchildRole", pick(grandchildCandidates) ?? null)}><Shuffle /></Button>
          </CardContent>
        </Card>
      )}
      <FirstNightPrep />
    </div>
    </div>
  );
}

function FirstNightPrep() {
  const { state, dispatch } = useStore();
  const titles = {
    bibliotecario: "📚 Bibliotecario - Info de 1º Noche",
    investigador: "🔎 Investigador - Info de 1º Noche",
    lavandera: "🧺 Lavandera - Info de 1º Noche",
  };
  const roleLabels = {
    bibliotecario: "Elegí un rol de FORASTERO para mostrarle al Bibliotecario:",
    investigador: "Elegí un rol de MINION para mostrarle al Investigador:",
    lavandera: "Elegí un rol de CIVIL para mostrarle a la Lavandera:",
  };
  const prep = state.firstNightPrep ?? {};
  const update = (id, patch) => dispatch({
    type: "SET", key: "firstNightPrep",
    value: { ...prep, [id]: { ...prep[id], ...patch } },
  });

  return Object.entries(PING_TEAMS).filter(([id]) => hasPingRole(state, id)).map(([id, team]) => {
    const config = prep[id] ?? {};
    const drunk = isDrunkPing(state, id);
    const explicitTargets = drunk || !!config.unrestricted;
    const availableRoles = pingShownRoles(state, team, id);
    const targetRoles = pingTargetRoles(state, id);
    const selectors = [
      { key: "role", label: drunk ? `Elegí un rol de ${team.toUpperCase()} para mostrarle al Borracho (${ROLES[id].name}):` : roleLabels[id], roles: availableRoles },
      ...(explicitTargets ? [
        { key: "target1", label: "Uno de los roles que será señalado:", roles: targetRoles },
        { key: "target2", label: "El otro rol que también será señalado:", roles: targetRoles },
      ] : [{ key: "otherRole", label: "El otro rol que también será señalado:", roles: targetRoles }]),
    ];
    const canShowZero = id === "bibliotecario" && (drunk || !hasOutsiders(state.bag) || config.unrestricted);
    const showZero = canShowZero && (config.none === true || (!drunk && !hasOutsiders(state.bag) && config.none !== false));
    return (
      <Card key={id} tone="blue" style={drunk ? { backgroundColor: "color-mix(in oklab, var(--blue-soft) 85%, white)" } : undefined}>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>{drunk ? `${ROLES.borracho.icon} Borracho (${ROLES[id].icon} ${ROLES[id].name}) - Info de 1º Noche` : titles[id]}</CardTitle>
          {!drunk && <Button size="sm" variant="secondary" className="bg-gray-300 text-gray-900 dark:bg-gray-700 dark:text-gray-100" onClick={() => update(id, { unrestricted: !config.unrestricted, none: false })}>
            {config.unrestricted ? "Restaurar restricciones" : "Selección libre"}
          </Button>}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {canShowZero && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showZero} onChange={(e) => update(id, { none: e.target.checked })} /> Indicarle 0 forasteros</label>}
          {!showZero && <>
            {selectors.map(({ key, label, roles }) => (
              <div key={key} className="flex items-end gap-2">
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-base text-ink">
                  <span className="text-sm leading-relaxed text-ink-muted">{label}</span>
                  <RoleSelect label={label} roles={roles} value={roles.includes(config[key]) ? config[key] : null} onChange={(v) => update(id, { [key]: v })} nameFor={key !== "role" ? (r) => setupRoleName(state, r) : undefined} />
                </label>
                <Button size="icon" variant="blue" aria-label={"Sortear: " + label} disabled={!roles.length} onClick={() => update(id, { [key]: pick(roles) })}><Shuffle /></Button>
              </div>
            ))}
            {(explicitTargets ? config.target1 && config.target1 === config.target2 : config.role && config.role === config.otherRole) && <Alert tone="warning"><span className="text-base font-normal">Ambos roles corresponden al mismo jugador.</span></Alert>}
          </>}
        </CardContent>
      </Card>
    );
  });
}


