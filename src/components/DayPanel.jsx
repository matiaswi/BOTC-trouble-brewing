import { useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, cn } from "@streamuilib/react";
import { Gavel, Moon, Undo2, X } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { alivePlayers, byId, holdersOf, roleName, votesNeeded } from "../state/logic.js";
import { PlayerSelect } from "./ui.jsx";
import TimerCard from "./Timer.jsx";

/** Marcas para la ronda durante el día: el jugador elegido para ejecutar. */
export function dayDecorations(state, exec) {
  const selected = {};
  if (exec?.target) selected[exec.target] = "⚖️";
  return { selected, highlight: [], marks: {} };
}

/**
 * Panel del día. La nominación y la votación se hacen en la mesa, sin la app:
 * acá solo se registra la ejecución, los votos de muertos y las habilidades de día.
 */
export default function DayPanel({ setPicker, ticker, exec, setExec }) {
  const { state, dispatch } = useStore();
  const alive = alivePlayers(state);
  const need = votesNeeded(state);
  const dead = state.players.filter((p) => !p.alive);
  const deadWithVote = dead.filter((p) => p.deadVote);
  const executedToday = state.lastExecution?.day === state.day ? byId(state, state.lastExecution.id) : null;

  // Con el modo ejecución activo, tocar la ronda elige a quién se ejecuta.
  useEffect(() => {
    if (exec && !executedToday) {
      setPicker(() => (id) => byId(state, id)?.alive && setExec({ target: id }));
    } else setPicker(null);
    return () => setPicker(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!exec, executedToday?.id, state.players]);

  const execute = (id) => {
    dispatch({ type: "EXECUTE", id });
    setExec(null);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Vivos" value={`${alive.length}/${state.players.length}`} />
        <Stat label="Votos para ejecutar" value={need} />
        <Stat label="Muertos con voto" value={deadWithVote.length} />
      </div>

      {/* Ejecución */}
      <Card tone={executedToday ? "pink" : "paper"}>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2">
            <Gavel className="size-5" /> Ejecución · Día {state.day}
          </CardTitle>
          {!executedToday && (
            <CardDescription>
              La nominación y la votación se hacen en la mesa. Hacen falta <b>{need}</b> votos o más, y un empate no ejecuta a nadie.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {executedToday ? (
            <>
              <p className="text-lg font-bold">
                💀 {executedToday.name} fue ejecutado <span className="font-normal">({roleName(executedToday.role)})</span>
              </p>
              <p className="text-sm">Solo hay 1 ejecución por día. Esta noche se despierta el Sepulturero, si está en juego.</p>
              <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "UNDO_EXECUTION" })}>
                <Undo2 /> Deshacer ejecución
              </Button>
            </>
          ) : !exec ? (
            <Button size="lg" variant="pink" onClick={() => setExec({ target: null })}>
              <Gavel /> Ejecutar a un jugador
            </Button>
          ) : (
            <>
              <p className="text-sm font-semibold">Tocá en la ronda o acá a quién ejecutan:</p>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {state.players.map((p, i) =>
                  p.alive ? (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setExec({ target: p.id })}
                      className={cn(
                        "cursor-pointer truncate border border-ink px-2 py-2 text-left text-sm font-semibold shadow-brutal-sm",
                        exec.target === p.id ? "bg-pink text-on-bright" : "bg-paper-raised",
                      )}
                    >
                      <span className="text-ink-muted">{i + 1}.</span> {p.name}
                    </button>
                  ) : null,
                )}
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

      <TimerCard ticker={ticker} />

      {/* Votos de muertos */}
      {dead.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle>🗳️ Votos de muertos</CardTitle>
            <CardDescription>Cada muerto tiene 1 solo voto en el resto de la partida. Tocá a los que votaron para marcarlo.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {dead.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={!p.deadVote}
                onClick={() => dispatch({ type: "TOGGLE_DEAD_VOTE", id: p.id })}
                title={p.deadVote ? "Tiene su voto: tocar si votó" : "Ya votó: tocar para devolverle el voto"}
                className={cn(
                  "cursor-pointer border border-ink px-2 py-1.5 text-sm font-semibold",
                  p.deadVote ? "bg-lime text-on-bright shadow-brutal-sm" : "bg-paper-sunken text-ink-muted line-through",
                )}
              >
                {p.deadVote ? "🗳️" : "🚫"} {p.name}
              </button>
            ))}
          </CardContent>
        </Card>
      )}

      <VirginCard />
      <SlayerCard />

      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => dispatch({ type: "RESUME_NIGHT" })} title="Volver a la noche anterior">
          <Undo2 /> Noche {state.night}
        </Button>
        <Button size="lg" className="flex-1" onClick={() => (setExec(null), dispatch({ type: "START_NIGHT" }))}>
          <Moon /> Iniciar Noche {state.day + 1}
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="border border-ink bg-paper-raised px-1 py-2 shadow-brutal-sm">
      <div className="text-2xl font-black">{value}</div>
      <div className="text-[11px] leading-tight font-semibold text-ink-muted uppercase">{label}</div>
    </div>
  );
}

/** La Virgen se dispara al ser nominada por primera vez: se indica quién la nominó. */
function VirginCard() {
  const { state, dispatch } = useStore();
  const [nominator, setNominator] = useState(null);
  const virgin = state.players.find((p) => p.role === "virgen" && p.alive);
  if (!virgin || state.virginUsed) return null;
  return (
    <Card tone="blue">
      <CardHeader className="pb-2">
        <CardTitle>🕊️ Virgen ({virgin.name})</CardTitle>
        <CardDescription>Si la nominan por primera vez, indicá quién la nominó: si es Civil, muere ejecutado al instante.</CardDescription>
      </CardHeader>
      <CardContent className="flex gap-2">
        <PlayerSelect
          state={state}
          label="Quién nominó a la Virgen"
          placeholder="— quién la nominó —"
          value={nominator}
          onChange={setNominator}
          filter={(p) => p.alive && p.id !== virgin.id}
          className="flex-1"
        />
        <Button disabled={!nominator} onClick={() => (dispatch({ type: "VIRGIN_NOMINATED", nominator }), setNominator(null))}>
          Resolver
        </Button>
      </CardContent>
    </Card>
  );
}

function SlayerCard() {
  const { state, dispatch } = useStore();
  const slayers = holdersOf(state, "cazador").filter((p) => p.alive);
  const [target, setTarget] = useState(null);
  if (!slayers.length) return null;
  if (state.slayerUsed) return <p className="text-sm text-ink-muted">🏹 El Cazador ya usó su disparo.</p>;
  const shooter = slayers[0];
  return (
    <Card tone="orange">
      <CardHeader className="pb-2">
        <CardTitle>🏹 Cazador ({shooter.name})</CardTitle>
        <CardDescription>1 vez por partida, si lo anuncia públicamente.</CardDescription>
      </CardHeader>
      <CardContent className="flex gap-2">
        <PlayerSelect state={state} label="Dispara a" placeholder="— dispara a —" value={target} onChange={setTarget} filter={(p) => p.id !== shooter.id} className="flex-1" />
        <Button variant="pink" disabled={!target} onClick={() => (dispatch({ type: "SLAYER", slayerId: shooter.id, targetId: target }), setTarget(null))}>
          Disparar
        </Button>
      </CardContent>
    </Card>
  );
}

