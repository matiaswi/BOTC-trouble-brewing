import { useEffect, useRef, useState } from "react";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog } from "@streamuilib/react";
import { Gavel, Moon, Undo2, X } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { alivePlayers, byId, roleName, votesNeeded, winCheck } from "../state/logic.js";
import { PlayerSelect } from "./ui.jsx";
import { ROLES } from "../data/roles.js";
import TimerCard from "./Timer.jsx";
import BmrDayCards, { executionOutcomeText } from "./BMRDay.jsx";
import { deathCheck, statusMarks } from "../state/BMR.js";

/** Marcas para la ronda durante el día: el jugador elegido para ejecutar. */
export function dayDecorations(state, exec, abilityPick, abilityTarget) {
  const selected = {};
  const marks = {};
  if (state.scriptId === "bad-moon-rising") {
    for (const player of state.players) {
      const playerMarks = statusMarks(state, player);
      if (playerMarks.length) marks[player.id] = playerMarks;
    }
  }
  if (state.mayordomoTargetId) marks[state.mayordomoTargetId] = [["🛎️", "Amo elegido por el Mayordomo"]];
  if (exec?.target) selected[exec.target] = "⚖️";
  if (abilityTarget && abilityPick) selected[abilityTarget] = abilityPick === "slayer" ? "🏹" : "🕊️";
  const actor = abilityPick === "slayer"
    ? state.players.find((p) => p.role === "cazador" && p.alive)?.id
    : abilityPick === "virgin"
      ? state.players.find((p) => p.role === "virgen")?.id
      : null;
  const arrows = actor && abilityTarget
    ? [{ from: abilityPick === "virgin" ? abilityTarget : actor, to: abilityPick === "virgin" ? actor : abilityTarget }]
    : [];
  return { selected, highlight: [], marks, arrows };
}

/**
 * Panel del día. La nominación y la votación se hacen en la mesa, sin la app:
 * acá solo se registra la ejecución y las habilidades de día.
 */
export default function DayPanel({ setPicker, ticker, exec, setExec, abilityPick, setAbilityPick, abilityTarget, setAbilityTarget, onEnterTimerFullscreen }) {
  const { state, dispatch } = useStore();
  const gameEnded = !!winCheck(state);
  const panelRef = useRef(null);
  const [showAbilities, setShowAbilities] = useState(false);
  const [confirmStartNight, setConfirmStartNight] = useState(false);
  const alive = alivePlayers(state);
  const need = votesNeeded(state);
  const executedToday = state.lastExecution?.day === state.day ? byId(state, state.lastExecution.id) : null;
  const bmr = state.scriptId === "bad-moon-rising";
  const executionTarget = byId(state, exec?.target);
  const executionCheck = bmr && executionTarget && (executionTarget.alive || executionTarget.fakeDead)
    ? deathCheck(state, executionTarget.id, "ejecucion") : null;
  const hasAbilities = state.players.some((p) => ["virgen", "mayordomo", "cazador"].includes(p.role));
  const executionHappenedToday = (state.executions ?? []).some((execution) => execution.day === state.day);

  const startNight = () => {
    setConfirmStartNight(false);
    setExec(null);
    setAbilityPick(null);
    setAbilityTarget(null);
    dispatch({ type: "START_NIGHT" });
  };

  useEffect(() => {
    const onKey = (event) => {
      if (gameEnded || panelRef.current?.closest('[role="tabpanel"][hidden]')) return;
      if (event.target.closest?.("input, select, textarea, dialog[open], [role='tablist']")) return;
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        setShowAbilities(event.key === "ArrowRight");
        if (event.key === "ArrowLeft") setAbilityPick(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gameEnded]);

  // Con el modo ejecución activo, tocar la ronda elige a quién se ejecuta.
  useEffect(() => {
    if (gameEnded) setPicker(null);
    else if (exec && !executedToday) {
      setPicker(() => (id) => byId(state, id) && setExec({ target: id }));
    } else if (abilityPick) {
      setPicker(() => (id) => {
        const player = byId(state, id);
        if (!player) return;
        if (abilityPick === "virgin") {
          if (!player.alive) return;
          setAbilityTarget(player.id);
        } else if (abilityPick === "slayer") {
          const shooter = state.players.find((p) => p.role === "cazador" && p.alive);
          if (player.id === shooter?.id) return;
          setAbilityTarget(player.id);
        }
      });
    } else setPicker(null);
    return () => setPicker(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!exec, executedToday?.id, state.players, abilityPick, gameEnded]);

  const execute = (id, effect) => {
    dispatch({ type: "EXECUTE", id, effect });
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
              {bmr && executionOutcomeText(state.lastExecution?.effect) && <Alert tone="info">{executionOutcomeText(state.lastExecution.effect)}</Alert>}
              <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "UNDO_EXECUTION" })}>
                <Undo2 /> Deshacer ejecución
              </Button>
            </>
          ) : !exec ? (
              <Button size="lg" variant="pink" className="text-lg" disabled={gameEnded} onClick={() => setExec({ target: null })}>
              <Gavel /> Ejecutar a un jugador
            </Button>
          ) : (
            <>
              <p className="text-sm font-semibold">Tocá en la ronda a quién ejecutar.</p>
              <PlayerSelect state={state} label="Quién ejecutar" value={exec.target} onChange={(target) => setExec({ target })} placeholder="— elegir jugador —" showRole showRoleIcon deadIconFirst />
              {executionCheck && executionCheck.verdict !== "dies" && <Alert tone={executionCheck.verdict === "maybe" ? "warning" : "info"}>{executionCheck.reason}</Alert>}
              <div className="flex gap-2">
                <Button variant="pink" className="flex-1" disabled={!exec.target} onClick={() => execute(exec.target, executionCheck?.effect)}>
                  <Gavel /> {exec.target ? `Ejecutar a ${byId(state, exec.target)?.name}` : "Elegí un jugador"}
                </Button>
                {executionCheck?.verdict === "maybe" && <Button variant="secondary" onClick={() => execute(exec.target, "none")}>{ROLES.pacifist.icon} Sobrevive</Button>}
                {executionCheck?.verdict === "survives" && <Button variant="secondary" onClick={() => execute(exec.target, "kill")}>Forzar: muere</Button>}
                <Button variant="secondary" onClick={() => setExec(null)}>
                  <X /> Cancelar
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
      {showAbilities ? (
        <div className="day-panel-slide-in flex flex-col gap-3">
          {hasAbilities ? (
            <>
              <VirginCard onPick={setAbilityPick} abilityPick={abilityPick} nominator={abilityTarget} setNominator={setAbilityTarget} />
              <SlayerCard onPick={setAbilityPick} target={abilityTarget} setTarget={setAbilityTarget} abilityPick={abilityPick} />
              <ButlerCard />
            </>
          ) : (
            <Card tone="blue">
            <CardContent className="py-3">No hay ningún rol en juego que tenga habilidades de día.</CardContent>
            </Card>
          )}
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => (setShowAbilities(false), setAbilityPick(null))}>← Volver al timer</Button>
        </div>
      ) : (
        <div className="day-panel-slide-in flex flex-col gap-2">
          <TimerCard ticker={ticker} onEnterFullscreen={onEnterTimerFullscreen} />
          <Button size="sm" variant="secondary" disabled={gameEnded} onClick={() => setShowAbilities(true)}>Habilidades de día</Button>
        </div>
      )}
      {bmr && <BmrDayCards />}

      <div className="flex gap-2">
        <Button variant="secondary" disabled={gameEnded} onClick={() => (setAbilityPick(null), setAbilityTarget(null), dispatch({ type: "RESUME_NIGHT" }))} title="Volver a la noche anterior">
          <Undo2 /> Noche {state.night}
        </Button>
        <Button size="lg" className="flex-1" variant={gameEnded ? "secondary" : "primary"} disabled={gameEnded} onClick={() => {
          if (executionHappenedToday) startNight();
          else setConfirmStartNight(true);
        }}>
          <Moon /> Iniciar Noche {state.day + 1}
        </Button>
      </div>

      <Dialog
        open={confirmStartNight}
        title="No hubo ninguna ejecución este día. ¿Es correcto?"
        onOpenChange={setConfirmStartNight}
      >
        <div className="flex flex-col gap-5">
          <p>¿Querés iniciar la noche de todos modos?</p>
          <div className="flex justify-center gap-4">
            <Button variant="primary" className="w-28" onClick={startNight}>OK</Button>
            <Button variant="secondary" className="w-28" onClick={() => setConfirmStartNight(false)}>Cancelar</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function ButlerCard() {
  const { state } = useStore();
  const butler = state.players.find((p) => p.role === "mayordomo");
  if (!butler) return null;
  const master = byId(state, state.mayordomoTargetId);
  return (
    <Card tone="blue">
      <CardHeader className="py-3">
        <CardTitle>🛎️ Mayordomo ({butler.name})</CardTitle>
      </CardHeader>
      <CardContent className="py-3">
        {!butler.alive
          ? "El Mayordomo está muerto."
          : master
          ? <>Su Amo es <b>{master.name}</b> ({ROLES[master.role]?.icon} {roleName(master.role)}).</>
          : "No eligió a su Amo."}
      </CardContent>
    </Card>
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
      <CardHeader className="py-3">
        <CardTitle>🕊️ Virgen ({virgin.name})</CardTitle>
        
      </CardHeader>
      {state.virginUsed || !virgin.alive ? (
        <CardContent className="py-3">{state.virginUsed ? "Ya se registró su primera nominación." : "La Virgen está muerta."}</CardContent>
      ) : <CardContent className="flex flex-col gap-2 py-3">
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
  const slayers = state.players.filter((p) => p.role === "cazador");
  const [used, setUsed] = useState(null);
  useEffect(() => {
    if (abilityPick === "virgin") setUsed(false);
  }, [abilityPick]);
  if (!slayers.length) return null;
  const shooter = slayers[0];
  return (
    <Card tone="blue">
      <CardHeader className="py-3">
        <CardTitle>🏹 Cazador ({shooter.name})</CardTitle>
      </CardHeader>
      {state.slayerUsed || !shooter.alive ? (
        <CardContent className="py-3">{state.slayerUsed ? "El Cazador ya usó su habilidad." : "El Cazador está muerto."}</CardContent>
      ) : <CardContent className="flex flex-col gap-2 py-3">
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

