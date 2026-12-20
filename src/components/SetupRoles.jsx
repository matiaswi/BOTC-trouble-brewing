import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@streamuilib/react";
import { ArrowRight, Dices, Eraser, Play, Shuffle, Undo2 } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { ROLES, distribution, rolesOfTeam } from "../data/roles.js";
import { goodRolesNotInPlay, isGood, pick, shuffle } from "../state/logic.js";
import SeatCircle from "./SeatCircle.jsx";
import { CountPill, PlayerSelect, RoleChip, RoleGrid, RoleSelect, TeamBadge } from "./ui.jsx";

const STEPS = [
  { id: "bag", label: "Set-up" },
  { id: "extras", label: "Preparar roles" },
  { id: "assign", label: "Asignar roles" },
];

export default function SetupRoles({ settings, onNewGame }) {
  const { state, dispatch } = useStore();
  const step = state.setupStep;
  const set = (key, value) => dispatch({ type: "SET", key, value });
  const n = state.players.length;
  const needsDrunkToken = state.bag.includes("borracho") &&
    (!state.drunkToken || state.bag.includes(state.drunkToken));

  const canProceedBag =
    state.bag.length === n &&
    state.bag.includes("diablillo") &&
    !needsDrunkToken;

  const hasFT = state.bag.includes("adivina");
  const hasBuchon = state.bag.includes("buchon");
  const minionRoles = state.bag.filter((r) => ROLES[r]?.team === "minion");

  const missing = [];
  if (hasFT && !state.redHerring) missing.push("el falso positivo de la Adivina");
  if ((state.demonBluffs ?? []).filter(Boolean).length < 3) missing.push("los 3 roles para el Demonio");
  if (hasBuchon && (state.minionBluffMode === "individual"
    ? minionRoles.some((r) => (state.minionBluffsByRole?.[r] ?? []).filter(Boolean).length < 3)
    : (state.minionBluffs ?? []).filter(Boolean).length < 3)) missing.push("los 3 bluffs de cada Minion");

  const canAssign = missing.length === 0;

  return (
    <div className="flex flex-col gap-4">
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
        (step === "extras" && s.id === "assign" && !canAssign)
      }
    onClick={() => {
      if (
        (step === "extras" || step === "assign") &&
        s.id === "bag"
      ) {
        onNewGame();
      } else {
        set("setupStep", s.id);
      }
    }}
  >
    {i + 2} · {s.label}
  </Button>
))}
      </div>
      {step === "bag" && <BagStep />}
      {step === "assign" && <AssignStep settings={settings} />}
      {step === "extras" && <ExtrasStep canAssign={canAssign} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function BagStep() {
  const { state, dispatch } = useStore();
  const n = state.players.length;
  const hasBaron = state.bag.includes("baron");
  const dist = distribution(n, hasBaron);
  const counts = { civil: 0, forastero: 0, minion: 0, demonio: 0 };
  for (const r of state.bag) counts[ROLES[r].team]++;
  const ok = Object.keys(counts).every((t) => counts[t] === dist[t]);
  const needsDrunkToken = state.bag.includes("borracho") && (!state.drunkToken || state.bag.includes(state.drunkToken));
  const civilsNotInBag = rolesOfTeam("civil").filter((r) => !state.bag.includes(r));

  const randomBag = () => {
    const minions = shuffle(rolesOfTeam("minion")).slice(0, distribution(n).minion);
    const d = distribution(n, minions.includes("baron"));
    const forasteros = shuffle(rolesOfTeam("forastero")).slice(0, d.forastero);
    const civiles = shuffle(rolesOfTeam("civil")).slice(0, d.civil);
    const bag = ["diablillo", ...minions, ...forasteros, ...civiles];
    dispatch({ type: "SET", key: "bag", value: bag });
    const free = rolesOfTeam("civil").filter((r) => !bag.includes(r));
    dispatch({ type: "SET", key: "drunkToken", value: bag.includes("borracho") ? pick(free) : null });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <CardHeader>
          <CardTitle as="h2">2 · Selección de roles</CardTitle>
          <CardDescription>
            Elegí los {n} roles que van a estar presentes. Con el Barón se agregan 2 FORASTEROS y se quitan 2 CIVILES.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RoleGrid
            isActive={(r) => state.bag.includes(r)}
            onPick={(r) => dispatch({ type: "BAG_TOGGLE", roleId: r })}
            subFor={(r) => (r === "borracho" && state.drunkToken ? `como ${ROLES[state.drunkToken].name}` : null)}
          />
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4">
        <Card tone={ok ? "lime" : "paper"}>
          <CardHeader>
            <CardTitle>Set-Up para {n} jugadores</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="grid grid-cols-4 gap-2">
              <CountPill label="Civ" value={counts.civil} expected={dist.civil} />
              <CountPill label="For" value={counts.forastero} expected={dist.forastero} />
              <CountPill label="Min" value={counts.minion} expected={dist.minion} />
              <CountPill label="Dem" value={counts.demonio} expected={dist.demonio} />
            </div>
            <div className="text-sm text-ink-muted">
              En la bolsa: {state.bag.length} / {n}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="blue" size="sm" onClick={randomBag}>
                <Dices /> Bolsa al azar
              </Button>
              <Button variant="secondary" size="sm" onClick={() => (dispatch({ type: "SET", key: "bag", value: [] }), dispatch({ type: "SET", key: "drunkToken", value: null }))}>
                <Eraser /> Vaciar
              </Button>
            </div>
          </CardContent>
        </Card>

        {state.bag.includes("borracho") && (
          <Card tone="violet">
            <CardHeader>
              <CardTitle>🍺 Borracho</CardTitle>
              <CardDescription>¿Qué rol de CIVIL (que no está presente en el set-up) va a sacar el Borracho creyendo que es su rol?</CardDescription>
            </CardHeader>
            <CardContent className="flex gap-2">
              <RoleSelect
                label="Civil que cree ser el Borracho"
                roles={civilsNotInBag}
                value={state.drunkToken}
                onChange={(v) => dispatch({ type: "SET", key: "drunkToken", value: v })}
                className="flex-1"
              />
              <Button size="icon" variant="secondary" aria-label="Sugerir civil" onClick={() => dispatch({ type: "SET", key: "drunkToken", value: pick(civilsNotInBag) })}>
                <Shuffle />
              </Button>
            </CardContent>
          </Card>
        )}

        {state.bag.length === n && !ok && <Alert tone="warning">La bolsa no coincide con la tabla. Podés seguir igual si es a propósito.</Alert>}

        <Button
        size="lg"
        disabled={state.bag.length !== n || !state.bag.includes("diablillo") || needsDrunkToken}
        onClick={() => dispatch({ type: "SET", key: "setupStep", value: "extras" })}
      >
        Siguiente<ArrowRight />
      </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function AssignStep({ settings }) {
  const { state, dispatch } = useStore();
  const current = state.players[state.assignIndex] ?? state.players[0];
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
              Asiento {state.assignIndex + 1}: {current?.name}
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
              isDisabled={(r) => owner(r) && owner(r).id !== current?.id}
              onPick={(r) => current && dispatch({ type: "ASSIGN", playerId: current.id, roleId: r })}
              labelFor={(r) => (r === "borracho" && state.drunkToken ? `Borracho (${ROLES[state.drunkToken].name})` : ROLES[r].name)}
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
        {bluffEditor("demonBluffs", "😈 Roles (bluffs) para el Demonio", "3 roles del equipo del Bien que NO están en juego. Se muestran al Demonio la 1ª noche.", "pink")}
        {hasBuchon && (
          <Card tone="pink">
            <CardHeader>
              <CardTitle>🗣️ Bluffs para los Minions (efecto del Buchón)</CardTitle>
              <CardDescription>Elegí los 3 roles del Bien que recibirá cada Minion la primera noche.</CardDescription>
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
              <RoleSelect label="Falso positivo" roles={redHerringCandidates} value={state.redHerring} onChange={(v) => set("redHerring", v)} />
            </div>
            <Button size="icon" variant="blue" aria-label="Elegir al azar" disabled={!redHerringCandidates.length} onClick={() => set("redHerring", pick(redHerringCandidates) ?? null)}><Shuffle /></Button>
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
  const present = new Set(state.bag);
  const teams = { lavandera: "civil", bibliotecario: "forastero", investigador: "minion" };
  const titles = {
    bibliotecario: "📚 Bibliotecario (Info de 1º Noche)",
    investigador: "🔎 Investigador (Info de 1º Noche)",
    lavandera: "🧺 Lavandera (Info de 1º Noche)",
  };
  const prep = state.firstNightPrep ?? {};
  const update = (id, patch) => dispatch({
    type: "SET", key: "firstNightPrep",
    value: { ...prep, [id]: { ...prep[id], ...patch } },
  });

  return Object.entries(teams).filter(([id]) => present.has(id)).map(([id, team]) => {
    const config = prep[id] ?? {};
    const targets = state.bag.filter((r) => r !== id && !(state.drunkToken === id && r === "borracho"));
    const setTarget = (i, value) => {
      const next = [...(config.targets ?? [])];
      next[i] = value;
      update(id, { targets: next, none: false });
    };
    const suggest = () => {
      const actual = pick(targets.filter((r) => ROLES[r]?.team === team));
      if (!actual) {
        if (id === "bibliotecario") update(id, { none: true, targets: [], role: null });
        return;
      }
      const other = pick(targets.filter((r) => r !== actual));
      update(id, { targets: shuffle([actual, other].filter(Boolean)), role: actual, none: false });
    };
    return (
      <Card key={id} tone="blue">
        <CardHeader>
          <CardTitle>{titles[id]}</CardTitle>
          <CardDescription>Elegí el rol que se le mostrará la primera noche, entre 2 roles posibles.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {id === "bibliotecario" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!config.none} onChange={(e) => update(id, { none: e.target.checked })} /> Mostrar 0 forasteros</label>}
          {!config.none && <>
            {[0, 1].map((i) => <RoleSelect key={i} label={`Jugador ${i === 0 ? "A" : "B"} (por rol real)`} roles={targets.filter((r) => r !== config.targets?.[1 - i])} value={config.targets?.[i]} onChange={(v) => setTarget(i, v)} />)}
            <RoleSelect label="Rol a mostrar" roles={Object.keys(ROLES).filter((r) => ROLES[r].team === team)} value={config.role} onChange={(v) => update(id, { role: v })} />
          </>}
          <Button size="sm" variant="blue" onClick={suggest}><Shuffle /> Sugerir información</Button>
        </CardContent>
      </Card>
    );
  });
}


