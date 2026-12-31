import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Dialog, Tabs } from "@streamuilib/react";
import { Moon, RefreshCcw, Sun, Volume2, VolumeX } from "lucide-react";
import { useStore, loadSettings, saveSettings } from "./state/store.jsx";
import { alivePlayers, isEvil, phaseLabel, votesNeeded, winCheck } from "./state/logic.js";
import SetupSeats from "./components/SetupSeats.jsx";
import SetupRoles from "./components/SetupRoles.jsx";
import SeatCircle from "./components/SeatCircle.jsx";
import NightAssistant, { nightDecorations, useNight } from "./components/NightAssistant.jsx";
import DayPanel, { dayDecorations } from "./components/DayPanel.jsx";
import { AlertsDialog, PlayerDialog, ShowCard } from "./components/Overlays.jsx";
import TimerCard, { useTimerTicker } from "./components/Timer.jsx";
import { ROLES, TEAM_COLORS } from "./data/roles.js";
import { SCRIPTS, enabledScriptId } from "./data/scripts.js";
import { useNightMusic } from "./hooks/useNightMusic.js";
import GameOver from "./components/GameOver.jsx";
import BetsPage from "./components/BetsPage.jsx";
import { syncVictoryHistory } from "./state/history.js";
import { unlockAudio } from "./lib/sound.js";

export default function App() {
  const { state } = useStore();
  const [settings, setSettingsRaw] = useState(loadSettings);
  const [timerFullscreen, setTimerFullscreen] = useState(false);
  const [confirmBoardReturn, setConfirmBoardReturn] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [showBetsPage, setShowBetsPage] = useState(false);
  const setSettings = (s) => {
    setSettingsRaw(s);
    saveSettings(s);
  };
  const ticker = useTimerTicker();
  const music = useNightMusic(state.phase === "game" && state.isNight, state.phase !== "seats");
  const gameEnded = !!winCheck(state);
  const wasGameEnded = useRef(gameEnded);
  const previousVictory = useRef({ gameId: state.gameId, won: gameEnded || !!state.result });
  const [victorySaveFailed, setVictorySaveFailed] = useState(false);

  useLayoutEffect(() => {
    previousVictory.current = syncVictoryHistory(state, previousVictory.current);
    setVictorySaveFailed(previousVictory.current.saveFailed);
  }, [state]);

  useEffect(() => {
    if (wasGameEnded.current && !gameEnded && state.phase === "game") {
      music.resume();
    }
    wasGameEnded.current = gameEnded;
  }, [gameEnded, state.phase, music.resume]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", !!settings.dark);
  }, [settings.dark]);

    return (
    <div className="min-h-dvh bg-paper text-ink">
      {timerFullscreen ? (
        <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8">
          <div className="w-full max-w-3xl">
            <h2 className="mb-4 text-center text-3xl font-black">
              <span className="inline-flex items-center justify-center gap-2">
                ☀️ {phaseLabel(state)}
              </span>
            </h2>

            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="border border-ink bg-[#39205F] text-white px-3 py-3 shadow-brutal-sm">
                <div className="text-3xl font-black">
                  {alivePlayers(state).length}/{state.players.length}
                </div>
                <div className="text-sm font-semibold uppercase text-white/80">
                  Vivos
                </div>
              </div>

              <div className="border border-ink bg-[#39205F] text-white px-3 py-3 shadow-brutal-sm">
                <div className="text-3xl font-black">
                  {votesNeeded(state)}
                </div>
                <div className="text-sm font-semibold uppercase text-white/80">
                  Votos para ejecutar
                </div>
              </div>
            </div>
          </div>

          <TimerCard
            ticker={ticker}
            fullscreen
            onShowBoard={() => setConfirmBoardReturn(true)}
          />
          <Dialog
            open={confirmBoardReturn}
            title="Tablero principal"
            onOpenChange={setConfirmBoardReturn}
          >
            <div className="flex flex-col gap-5">
              <p>¿Querés volver al tablero principal?</p>
              <div className="flex justify-center gap-4">
                <Button
                  variant="primary"
                  className="w-28"
                  onClick={() => {
                    setConfirmBoardReturn(false);
                    setTimerFullscreen(false);
                  }}
                >
                  OK
                </Button>
                <Button variant="secondary" className="w-28" onClick={() => setConfirmBoardReturn(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          </Dialog>
        </div>
      ) : (
        <>
          <Header
            settings={settings}
            setSettings={setSettings}
            music={music}
            confirm={confirm}
            setConfirm={setConfirm}
            canOpenBets={state.phase === "seats" || state.phase === "roles"}
            onOpenBets={() => setShowBetsPage(true)}
          />
          <main className="mx-auto max-w-[1600px] px-3 pt-4 pb-0 sm:px-5">
            {showBetsPage ? (
              <BetsPage onBack={() => setShowBetsPage(false)} />
            ) : (
              <>
                {state.phase === "seats" && <SetupSeats settings={settings} setSettings={setSettings} />}
                {state.phase === "roles" && (
                  <SetupRoles settings={settings} onNewGame={() => setConfirm(true)} />
                )}
                {state.phase === "game" && (
                  <Game
                    settings={settings}
                    ticker={ticker}
                    music={music}
                    victorySaveFailed={victorySaveFailed}
                    onEnterTimerFullscreen={() => setTimerFullscreen(true)}
                  />
                )}
                {state.phase === "end" && <GameOver />}
              </>
            )}
          </main>
          <AlertsDialog />
        </>
      )}
    </div>
  );
  }

// ---------------------------------------------------------------------------

function Header({ settings, setSettings, music, confirm, setConfirm, canOpenBets, onOpenBets }) {
  const { state, dispatch } = useStore();
  const [unfinishedGameWarning, setUnfinishedGameWarning] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b-2 border-ink bg-paper-raised">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-2 px-3 py-2 sm:px-5">
        <div className="mr-auto flex items-center gap-2">
          <span className="text-2xl" aria-hidden>
            🕰️
          </span>
          <div className="leading-tight">
            <h1 className="text-base font-black sm:text-lg">Blood on the Clocktower</h1>
            <div className="text-xs text-ink-muted">{SCRIPTS.find((s) => s.id === enabledScriptId(state.scriptId))?.name}</div>
          </div>
        </div>
        <div
          className="flex max-w-full flex-wrap items-center justify-end gap-2"
          style={{
            transform: `translateX(calc(clamp(0px, calc((100vw - 1500px) / 2), 50px) + ${state.phase === "game" || state.phase === "end" ? "32px" : "0px"}))`,
          }}
        >
          {canOpenBets && (
            <Button size="sm" variant="secondary" onClick={onOpenBets}>
              Apuestas
            </Button>
          )}
          <Button size="sm" variant={music.status === "blocked" ? "pink" : "secondary"} disabled={music.status === "loading"} onClick={music.toggle} aria-pressed={music.enabled}>
            {music.status === "blocked" ? <span aria-hidden="true">🔊</span> : music.enabled ? <Volume2 /> : <VolumeX />}
            {music.status === "loading" ? "Cargando música…" : music.status === "error" ? "Reintentar música" : music.status === "blocked" ? "Activar música automática" : "Música"}
          </Button>
          <Button size="icon" variant="secondary" className="size-9" aria-label="Modo oscuro" onClick={() => setSettings({ ...settings, dark: !settings.dark })}>
            {settings.dark ? <Sun /> : <Moon />}
          </Button>
          <Button size="sm" variant={state.phase === "end" ? "pink" : "secondary"} onClick={() => {
            if (state.phase === "game" && state.startedAt && !winCheck(state)) setUnfinishedGameWarning(true);
            else setConfirm(true);
          }}>
            <RefreshCcw /> Nueva partida
          </Button>
        </div>
      </div>

      <Dialog
        open={unfinishedGameWarning}
        title="⚠️ Partida sin finalizar ⚠️"
        onOpenChange={setUnfinishedGameWarning}
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            <p>La partida aún no está terminada y sus estadísticas no han sido guardadas.</p>
            <p>Al comenzar una nueva partida, se perderá todo el historial de esta partida.</p>
          </div>
          <div className="flex justify-center gap-4">
            <Button
              variant="primary"
              className="w-28"
              onClick={() => {
                setUnfinishedGameWarning(false);
                setConfirm(true);
              }}
            >
              Continuar
            </Button>
            <Button variant="secondary" className="w-28" onClick={() => setUnfinishedGameWarning(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Empezar una nueva partida?"
        footer={
              <div className="flex w-full justify-center gap-2">
                <Button
                  className="min-w-[200px]"
                  disabled={!state.players.length}
                  onClick={() => {
                    music.stopNow(true);
                    dispatch({ type: "NEW_GAME", keepPlayers: true });
                    setConfirm(false);
                  }}
                >
                  Misma ronda
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    music.stopNow(true);
                    dispatch({ type: "NEW_GAME", keepPlayers: false });
                    setConfirm(false);
                  }}
                >
                  Borrar todo
                </Button>
                <Button variant="secondary" onClick={() => setConfirm(false)}>
                  Cancelar
                </Button>
              </div>
            }
      >
        <p className="text-sm">
        <b>Misma ronda</b> conserva los nombres de los jugadores y el orden de asientos (después podés reacomodarlos).
        <br /><br />
        <b>Borrar todo</b> vuelve a cargar la ronda desde cero.
      </p>
      </Dialog>
    </header>
  );
}

// ---------------------------------------------------------------------------

function Game({ settings, ticker, music, victorySaveFailed, onEnterTimerFullscreen }) {
  const { state, dispatch } = useStore();
  const [picker, setPicker] = useState(null);
  const [openPlayer, setOpenPlayer] = useState(null);
  const [show, setShow] = useState(null);
  const [exec, setExec] = useState(null);
  const [dayAbilityPick, setDayAbilityPick] = useState(null);
  const [dayAbilityTarget, setDayAbilityTarget] = useState(null);
  const night = useNight();
  const winner = winCheck(state);
  const gameEnded = !!winner;

  const startDayAndTimer = () => {
    dispatch({ type: "START_DAY" });
    unlockAudio();
    if (!ticker.running) {
      if (ticker.finished) dispatch({ type: "TIMER_RESET" });
      dispatch({ type: "TIMER_START" });
    }
    onEnterTimerFullscreen();
  };

  useEffect(() => {
    if (!gameEnded) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  }, [gameEnded]);

  const deco = state.isNight ? nightDecorations(state, night.step, night.data) : dayDecorations(state, exec, dayAbilityPick, dayAbilityTarget);
  const alive = alivePlayers(state);
  const evilAlive = alive.filter(isEvil).length;

  const onSeatClick = (id) => {
    if (picker && !gameEnded) picker(id);
    else setOpenPlayer(id);
  };

  const tabs = [
    {
      id: "phase",
      label: state.isNight ? `🌙 Noche ${state.night}` : `☀️ Día ${state.day}`,
      content: state.isNight ? (
        <NightAssistant setPicker={setPicker} onShow={setShow} onStartDay={startDayAndTimer} />
      ) : (
        <DayPanel
          setPicker={setPicker}
          ticker={ticker}
          exec={exec}
          setExec={setExec}
          abilityPick={dayAbilityPick}
          setAbilityPick={setDayAbilityPick}
          abilityTarget={dayAbilityTarget}
          setAbilityTarget={setDayAbilityTarget}
          onEnterTimerFullscreen={onEnterTimerFullscreen}
        />
      ),
    },
    { id: "log", label: "🕮 Historial", content: <LogList /> },
  ];

  return (
    <div className="flex flex-col gap-4">
      {winner && (
        <Alert
          tone={winner.team === "bien" ? "success" : "danger"}
          icon={null}
          className="[&>div>p]:text-center [&>div>p]:text-lg [&>div>div]:text-center [&>div>div]:text-base"
          style={{ "--victory-team": winner.team === "mal" ? "#ef4444" : "#93c5fd", backgroundColor: TEAM_COLORS[winner.team], color: winner.team === "mal" ? "#000" : undefined }}
          title={winner.team === "bien" ? "¡Ganó el equipo del Bien!" : "¡Ganó el equipo del Mal!"}
        >
          <div className="flex flex-col items-center gap-3">
            <span>{winner.reason}</span>
            <Button variant="pink" disabled={music.finished} onClick={() => { music.finish(); dispatch({ type: "FINISH_GAME" }); }}>
              <span aria-hidden="true">🏁</span> Finalizar partida y ver métricas
            </Button>
            {victorySaveFailed && <span className="text-sm font-semibold">⚠️ No se pudo guardar esta partida en el historial. Exportala desde métricas antes de iniciar otra.</span>}
          </div>
        </Alert>
      )}

      <div className="grid gap-6 lg:translate-x-5 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 lg:-mt-5">
          <SeatCircle
            state={state}
            draggable={false}
            colorByTeam={true}
            showRoles={!settings.hideRoles}
            moveMode={settings.moveMode}
            onMove={(fromId, toId) => dispatch({ type: "MOVE_PLAYER", fromId, toId, mode: settings.moveMode })}
            onSeatClick={onSeatClick}
            picking={!gameEnded && !!picker}
            highlight={deco.highlight}
            selected={deco.selected}
            marks={deco.marks}
            arrows={deco.arrows}
          >
            <div className="text-3xl leading-none sm:text-4xl" aria-hidden>
              {state.isNight ? "🌙" : "☀️"}
            </div>
            <div className="text-xl font-black sm:text-2xl">{phaseLabel(state)}</div>
            <div className="text-sm text-ink-muted">
              {alive.length} vivos · {state.players.length - alive.length} muertos
            </div>
            {!settings.hideRoles && (
              <div className="mt-1 flex gap-1.5">
                <Badge style={{ backgroundColor: TEAM_COLORS.bien, color: "#171717" }}>
                  Bien {alive.length - evilAlive}
                </Badge>
                <Badge style={{ backgroundColor: TEAM_COLORS.mal, color: "#171717" }}>
                  Mal {evilAlive}
                </Badge>
              </div>
            )}
            {picker && <div className="mt-2 text-xs font-semibold">Tocá un asiento para elegir</div>}
          </SeatCircle>
        </div>

        <aside className="min-w-0 lg:translate-x-3">
          <ModeratorTabs items={tabs} />
        </aside>
      </div>

      {openPlayer && <PlayerDialog playerId={openPlayer} onClose={() => setOpenPlayer(null)} />}
      <ShowCard content={show} onClose={() => setShow(null)} />
    </div>
  );
}

function ModeratorTabs({ items }) {
  const panelRef = useRef(null);
  useEffect(() => {
    const blockHistoryArrows = (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      const activeTab = panelRef.current?.querySelector('[role="tab"][aria-selected="true"]');
      if (!activeTab?.getAttribute("aria-controls")?.endsWith("-panel-log")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", blockHistoryArrows, true);
    return () => window.removeEventListener("keydown", blockHistoryArrows, true);
  }, []);
  return (
    <div
      ref={panelRef}
      onClickCapture={(event) => {
        const tab = event.target.closest?.('[role="tab"]');
        if (!tab?.getAttribute("aria-controls")?.endsWith("-panel-phase")) return;
        requestAnimationFrame(() => {
          panelRef.current?.querySelector('[role="tabpanel"]:not([hidden])')?.focus({ preventScroll: true });
        });
      }}
      onKeyDownCapture={(event) => {
        if (event.target.closest?.('[role="tablist"]') && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <Tabs items={items} label="Panel del moderador" className="[&>div:first-child>button]:flex-1 [&>div:first-child>button]:text-base" />
    </div>
  );
}

function LogList() {
  const { state } = useStore();
  const entries = [...state.log].reverse();
  if (!entries.length) return <p className="text-sm text-ink-muted">Todavía no pasó nada.</p>;
  return (
    <ol className="flex max-h-[70vh] flex-col gap-1 overflow-auto">
      {entries.map((e) => (
        <li key={e.id} className="flex gap-2 border-b border-ink/15 py-1 text-sm">
          <span className="w-9 shrink-0 font-mono text-xs font-bold text-ink-muted">{e.at}</span>
          <span>{e.text}</span>
        </li>
      ))}
    </ol>
  );
}

