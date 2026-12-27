import { useEffect, useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Progress, cn } from "@streamuilib/react";
import { Pause, Play, RotateCcw, Timer as TimerIcon } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { playAlarm, unlockAudio } from "../lib/sound.js";
import { winCheck } from "../state/logic.js";

export const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function remainingOf(timer, now = Date.now()) {
  return timer.endsAt ? Math.max(0, timer.endsAt - now) : Math.max(0, timer.remaining);
}

/** Reloj global: detecta el fin y suena (una sola vez, aunque se refresque la página). */
export function useTimerTicker() {
  const { state, dispatch } = useStore();
  const [now, setNow] = useState(Date.now());
  const t = state.timer;
  const gameEnded = !!winCheck(state);
  useEffect(() => {
    if (gameEnded && t.endsAt) dispatch({ type: "TIMER_PAUSE" });
  }, [gameEnded, t.endsAt, dispatch]);
  useEffect(() => {
    if (!t.endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [t.endsAt]);
  useEffect(() => {
    if (t.endsAt && now >= t.endsAt && t.firedAt !== t.endsAt) {
      dispatch({ type: "TIMER_FIRED", at: t.endsAt });
      playAlarm();
    }
  }, [now, t.endsAt, t.firedAt, dispatch]);
  return { remaining: remainingOf(t, now), running: !!t.endsAt, finished: !!t.firedAt && !t.endsAt };
}

const PRESETS = [3, 4, 5, 6, 8];

export default function TimerCard({ ticker, fullscreen = false, onEnterFullscreen, onShowBoard }) {
  const { state, dispatch } = useStore();
  const t = state.timer;
  const [mins, setMins] = useState(String(t.minutes));
  const { remaining, running, finished } = ticker;
  const total = t.minutes * 60000;
  const gameEnded = !!winCheck(state);

  useEffect(() => setMins(String(t.minutes)), [t.minutes]);

  return (
    <Card
        tone={finished && fullscreen ? "pink" : running ? "lime" : "paper"}
        className={fullscreen ? "w-full max-w-3xl" : ""}
      >
      <CardHeader className={fullscreen ? "pb-2" : "px-3 py-2"}>
        <CardTitle className={`flex items-center justify-center gap-2 ${fullscreen ? "text-2xl" : ""}`}>
          <TimerIcon className="size-5" /> Timer del día
        </CardTitle>
      </CardHeader>
      <CardContent className={cn("flex flex-col", fullscreen ? "gap-3" : "gap-2 p-3")}>
        <div className={cn(
          "border border-ink bg-paper-raised py-2.5 text-center font-mono font-black tabular-nums",
          fullscreen ? "text-8xl sm:text-9xl" : "text-5xl",
          finished && fullscreen && "timer-flash"
        )}>
          {finished ? "¡TIEMPO!" : fmt(remaining)}
        </div>
        <Progress value={total ? total - remaining : 0} max={total || 1} tone={finished && !fullscreen ? "paper" : finished ? "pink" : "lime"} aria-label="Tiempo transcurrido" />



        <div className="flex w-full gap-2">
          {running ? (
            <Button variant={gameEnded ? "secondary" : "primary"} disabled={gameEnded} className={cn("flex-[1.9] min-w-0", !fullscreen && "h-11")} onClick={() => dispatch({ type: "TIMER_PAUSE" })}>
              <Pause /> Pausar
            </Button>
          ) : (
            <Button
              variant={gameEnded ? "secondary" : "primary"}
              disabled={gameEnded}
              className={cn("flex-[1.9] min-w-0", !fullscreen && "h-11")}
              onClick={() => {
                unlockAudio();
                if (finished) dispatch({ type: "TIMER_RESET" });
                dispatch({ type: "TIMER_START" });
                onEnterFullscreen?.();
              }}
            >
              <Play /> {remaining < total && remaining > 0 ? "Seguir" : "Iniciar"}
            </Button>
          )}
          <Button variant="secondary" className={cn("flex-[1] min-w-0", !fullscreen && "h-11")} onClick={() => dispatch({ type: "TIMER_RESET" })}>
            <RotateCcw /> Reiniciar
          </Button>
          <Button variant="secondary" className={cn("flex-[0.6] min-w-0", !fullscreen && "h-11")} onClick={() => dispatch({ type: "TIMER_ADD", ms: 30000 })}>
            +30 s
          </Button>
        </div>


        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            dispatch({ type: "TIMER_SET", minutes: mins });
          }}
        >
          <label htmlFor="timer-min" className="text-sm font-semibold">
            Minutos
          </label>
          <Input id="timer-min" type="number" min="0.5" max="120" step="0.5" value={mins} onChange={(e) => setMins(e.target.value)} frameClassName="w-24" className="h-9" />
          <Button type="submit" size="sm" variant="secondary">
            Fijar
          </Button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((m) => (
            <Button key={m} size="sm" variant={t.minutes === m ? "blue" : "secondary"} onClick={() => dispatch({ type: "TIMER_SET", minutes: m })}>
              {m}′
            </Button>
          ))}
          <Button size="sm" variant="secondary" onClick={() => (unlockAudio(), playAlarm())} title="Probar sonido">
            🔔
          </Button>
        </div>
        {fullscreen && (
          <Button
            type="button"
            variant="secondary"
            className="mt-12 mx-auto w-fit px-8 bg-violet-600 text-lg font-black text-white hover:bg-violet-700"
            onClick={() => {
              console.log("MOSTRAR TABLERO: clic detectado");
              onShowBoard?.();
            }}
          >
            MOSTRAR TABLERO
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

