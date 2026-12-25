import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from "@streamuilib/react";
import { Gavel, Moon, Undo2, X } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { alivePlayers, byId, holdersOf, roleName, votesNeeded } from "../state/logic.js";
import { PlayerSelect } from "./ui.jsx";
import TimerCard from "./Timer.jsx";

/** Marcas para la ronda durante el día: el jugador elegido para ejecutar. */
export function dayDecorations(state, exec, abilityPick, abilityTarget) {
  const selected = {};
  if (exec?.target) selected[exec.target] = "⚖️";
  if (abilityTarget && abilityPick) selected[abilityTarget] = abilityPick === "slayer" ? "🏹" : "🕊️";
  const actor = abilityPick === "slayer"
    ? holdersOf(state, "cazador").find((p) => p.alive)?.id
    : abilityPick === "virgin"
      ? state.players.find((p) => p.role === "virgen")?.id
      : null;
  const arrows = actor && abilityTarget
    ? [{ from: abilityPick === "virgin" ? abilityTarget : actor, to: abilityPick === "virgin" ? actor : abilityTarget }]
    : [];
  return { selected, highlight: [], marks: {}, arrows };
}

/**
 * Panel del día. La nominación y la votación se hacen en la mesa, sin la app:
 * acá solo se registra la ejecución y las habilidades de día.
 */
export default function DayPanel({ setPicker, ticker, exec, setExec, abilityPick, setAbilityPick, abilityTarget, setAbilityTarget, onEnterTimerFullscreen }) {
  const { state, dispatch } = useStore();
  const panelRef = useRef(null);
  const [showAbilities, setShowAbilities] = useState(false);
  const alive = alivePlayers(state);
  const need = votesNeeded(state);
  const executedToday = state.lastExecution?.day === state.day ? byId(state, state.lastExecution.id) : null;
  const hasAbilities = state.players.some((p) => p.role === "virgen") || holdersOf(state, "cazador").length > 0;

  useEffect(() => {
    const onKey = (event) => {
      if (panelRef.current?.closest('[role="tabpanel"][hidden]') || !hasAbilities) return;
      if (event.target.closest?.("input, select, textarea, dialog[open], [role='tablist']")) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        setShowAbilities(event.key === "ArrowRight");
        if (event.key === "ArrowLeft") setAbilityPick(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasAbilities]);

  // Con el modo ejecución activo, tocar la ronda elige a quién se ejecuta.
  useEffect(() => {
    if (exec && !executedToday) {
      setPicker(() => (id) => byId(state, id) && setExec({ target: id }));
    } else if (abilityPick) {
      setPicker(() => (id) => {
        const player = byId(state, id);
        if (!player) return;
        if (abilityPick === "virgin") {
          if (!player.alive) return;
          setAbilityTarget(player.id);
        } else if (abilityPick === "slayer") {
          const shooter = holdersOf(state, "cazador").find((p) => p.alive);
          if (player.id === shooter?.id) return;
          setAbilityTarget(player.id);
        }
      });
    } else setPicker(null);
    return () => setPicker(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!exec, executedToday?.id, state.players, abilityPick]);

  const execute = (id) => {
    dispatch({ type: "EXECUTE", id });
    setExec(null);
  };

  return (
    <div ref={panelRef} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 w-full text-center">
        <Stat label="Vivos" value={`${alive.length}/${state.players.length}`} />
        <Stat label="Votos para ejecutar" value={need} />
      </div>


      {/* Ejecución */}
      <Card tone={executedToday ? "pink" : "paper"}> 
        <CardContent className="flex flex-col gap-3">
          {executedToday ? (
            <>
              <p className="text-lg font-bold">
                💀 {executedToday.name} fue ejecutado <span className="font-normal">({roleName(executedToday.role)})</span>
              </p>
              <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "UNDO_EXECUTION" })}>
                <Undo2 /> Deshacer ejecución
              </Button>
            </>
          ) : !exec ? (
            <Button size="lg" variant="pink" className="text-lg" onClick={() => setExec({ target: null })}>
              <Gavel /> Ejecutar a un jugador
            </Button>
          ) : (
            <>
              <p className="text-sm font-semibold">Tocá en la ronda (o acá) a quién ejecutar:</p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {state.players.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setExec({ target: p.id })}
                      className={cn(
                        "cursor-pointer truncate border-2 border-ink px-2 py-2 text-left text-sm font-semibold shadow-brutal-sm",
                        exec.target === p.id ? "bg-pink text-on-bright" : "bg-paper-raised",
                      )}
                    >
                     {!p.alive && "💀 "}{p.name}
                    </button>
                  ))}
              </div>
              <div className="flex gap-2">
                <Button variant="pink" className="flex-1" disabled={!exec.target} onClick={() => execute(exec.target)}>
                  <Gavel /> {exec.target ? `Ejecutar a ${byId(state, exec.target)?.name}` : "Elegí un jugador"}
                </Button>
                <Button variant="secondary" onClick={() => setExec(null)}>
                  <X /> Cancelar
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      {showAbilities && hasAbilities ? (
        <div className="day-panel-slide-in flex flex-col gap-3">
          <VirginCard onPick={setAbilityPick} abilityPick={abilityPick} nominator={abilityTarget} setNominator={setAbilityTarget} />
          <SlayerCard onPick={setAbilityPick} target={abilityTarget} setTarget={setAbilityTarget} abilityPick={abilityPick} />
          <Button size="sm" variant="secondary" onClick={() => (setShowAbilities(false), setAbilityPick(null))}>← Volver al timer</Button>
        </div>
      ) : (
        <div className="day-panel-slide-in flex flex-col gap-2">
          <TimerCard ticker={ticker} onEnterFullscreen={onEnterTimerFullscreen} />
          {hasAbilities && <Button size="sm" variant="secondary" onClick={() => setShowAbilities(true)}>Habilidades del día →</Button>}
        </div>
      )}

      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => (setAbilityPick(null), setAbilityTarget(null), dispatch({ type: "RESUME_NIGHT" }))} title="Volver a la noche anterior">
          <Undo2 /> Noche {state.night}
        </Button>
        <Button size="lg" className="flex-1" onClick={() => (setExec(null), setAbilityPick(null), setAbilityTarget(null), dispatch({ type: "START_NIGHT" }))}>
          <Moon /> Iniciar Noche {state.day + 1}
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="flex flex-col items-center justify-center text-center border border-ink bg-[#39205F] text-white px-1 py-2 shadow-brutal-sm">
      <div className="text-3xl font-black">{value}</div>
      <div className="text-sm leading-tight font-semibold text-white/80 uppercase">{label}</div>
    </div>
  );
}

/** La Virgen se dispara al ser nominada por primera vez: se indica quién la nominó. */
function VirginCard({ onPick, abilityPick, nominator, setNominator }) {
  const { state, dispatch } = useStore();
  const [nominated, setNominated] = useState(null);
  useEffect(() => {
    if (abilityPick === "slayer") setNominated(false);
  }, [abilityPick]);
  const virgin = state.players.find((p) => p.role === "virgen");
  if (!virgin) return null;
  return (
    <Card tone="blue">
      <CardHeader className="pb-2">
        <CardTitle>🕊️ Virgen ({virgin.name})</CardTitle>
        
      </CardHeader>
      {state.virginUsed || !virgin.alive ? (
        <CardContent>{state.virginUsed ? "Ya se registró su primera nominación." : "La Virgen está muerta."}</CardContent>
      ) : <CardContent className="flex flex-col gap-2">
        <p className="text-sm">¿Fue nominada por primera vez?</p>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" variant="pink" onClick={() => (setNominated(true), onPick("virgin"))}>Sí</Button>
          <Button size="sm" className="flex-1" variant="secondary" onClick={() => (setNominated(false), onPick(null))}>No</Button>
        </div>
        {nominated && <div className="flex gap-2">
        <PlayerSelect
          state={state}
          label="Quién nominó a la Virgen"
          placeholder="— quién la nominó —"
          value={nominator}
          onChange={setNominator}
          filter={(p) => p.alive}
          className="flex-1"
          showRole
        />
        <Button variant="pink" disabled={!nominator} onClick={() => (dispatch({ type: "VIRGIN_NOMINATED", nominator }), setNominator(null), onPick(null))}>
          Resolver
        </Button>
        </div>}
      </CardContent>}
    </Card>
  );
}

function SlayerCard({ onPick, target, setTarget, abilityPick }) {
  const { state, dispatch } = useStore();
  const slayers = holdersOf(state, "cazador");
  const [used, setUsed] = useState(null);
  useEffect(() => {
    if (abilityPick === "virgin") setUsed(false);
  }, [abilityPick]);
  if (!slayers.length) return null;
  const shooter = slayers[0];
  return (
    <Card tone="blue">
      <CardHeader className="pb-2">
        <CardTitle>🏹 Cazador ({shooter.name})</CardTitle>
      </CardHeader>
      {state.slayerUsed || !shooter.alive ? (
        <CardContent>{state.slayerUsed ? "El Cazador ya usó su habilidad." : "El Cazador está muerto."}</CardContent>
      ) : <CardContent className="flex flex-col gap-2">
        <p className="text-sm">¿Decidió usar su habilidad?</p>
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" variant="pink" onClick={() => (setUsed(true), onPick("slayer"))}>Sí</Button>
          <Button size="sm" className="flex-1" variant="secondary" onClick={() => (setUsed(false), onPick(null))}>No</Button>
        </div>
        {used && <div className="flex gap-2">
        <PlayerSelect state={state} label="Dispara a" placeholder="— dispara a —" value={target} onChange={setTarget} filter={(p) => p.id !== shooter.id} className="flex-1" showRole />
        <Button variant="pink" disabled={!target} onClick={() => (dispatch({ type: "SLAYER", slayerId: shooter.id, targetId: target }), setTarget(null), onPick(null))}>
          Disparar
        </Button>
        </div>}
      </CardContent>}
    </Card>
  );
}

