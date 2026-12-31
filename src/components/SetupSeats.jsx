import { useState } from "react";
import { Button, Card, CardContent, CardHeader, CardTitle, CardDescription, Dialog, Input, Textarea, Alert } from "@streamuilib/react";
import { Trash2, UserPlus, ArrowRight, RotateCw, ClipboardList, Download } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { MAX_PLAYERS, MIN_PLAYERS } from "../data/roles.js";
import { clearHistory, loadHistory } from "../state/history.js";
import { loadBets } from "../state/bets.js";
import { downloadHistoryExport } from "../state/exportHistory.js";
import SeatCircle from "./SeatCircle.jsx";

export default function SetupSeats({ settings, setSettings }) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [bulk, setBulk] = useState("");
  const [showBulk, setShowBulk] = useState(false);
  const [historyCount, setHistoryCount] = useState(() => loadHistory().length);
  const [betCount, setBetCount] = useState(() => loadBets().length);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [historyDeleteFailed, setHistoryDeleteFailed] = useState(false);
  const count = state.players.length;
  const names = state.players.map((p) => p.name.trim().toLowerCase()).filter(Boolean);
  const hasDuplicateNames = new Set(names).size !== names.length;

  const add = (e) => {
    e?.preventDefault();
    if (!name.trim() || count >= MAX_PLAYERS) return;
    dispatch({ type: "ADD_PLAYERS", names: [name] });
    setName("");
  };
  const addBulk = () => {
    const names = bulk.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, MAX_PLAYERS - count);
    dispatch({ type: "ADD_PLAYERS", names });
    setBulk("");
    setShowBulk(false);
  };
  const deleteHistory = () => {
    if (clearHistory() === null) {
      setHistoryDeleteFailed(true);
      return;
    }
    setHistoryCount(loadHistory().length);
    setBetCount(loadBets().length);
    setHistoryDeleteFailed(false);
    setConfirmClearHistory(false);
  };
  const exportHistory = () => {
    const history = loadHistory();
    setHistoryCount(history.length);
    setBetCount(loadBets().length);
    downloadHistoryExport(history);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 lg:mt-5 lg:[&>div]:max-h-[calc(100dvh-100px)]">
        <SeatCircle
          state={state}
          showRoles={false}
          moveMode={settings.moveMode}
          onMove={(fromId, toId) => dispatch({ type: "MOVE_PLAYER", fromId, toId, mode: settings.moveMode })}
        >
          <div className="text-4xl font-black">{count}</div>
          <div className="text-sm text-ink-muted">jugadores</div>
          {count > 1 && <div className="mt-2 max-w-48 text-xs text-ink-muted">Arrastrá los asientos para reordenar la ronda.</div>}
        </SeatCircle>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex flex-nowrap justify-start gap-1">
          <Button
            size="sm"
            variant="secondary"
            className="order-1 whitespace-nowrap bg-transparent px-2 shadow-none hover:bg-transparent"
            disabled={historyCount === 0}
            onClick={exportHistory}
          >
            <Download /> Exportar historial ({historyCount} {historyCount === 1 ? "partida" : "partidas"}{betCount ? ` · ${betCount} ${betCount === 1 ? "apuesta" : "apuestas"}` : ""})
          </Button>
          <Button
            size="sm"
            variant="pink"
            className="order-2 whitespace-nowrap px-2"
            disabled={historyCount === 0 && betCount === 0}
            onClick={() => {
              setHistoryDeleteFailed(false);
              setConfirmClearHistory(true);
            }}
          >
            Eliminar historial
          </Button>
        </div>
        <Card>
          <CardHeader>
            <CardTitle as="h2">1 · Ronda de Jugadores</CardTitle>
            <CardDescription>Cargá a los jugadores en el orden en que están sentados (sentido horario).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <form onSubmit={add} className="flex gap-2">
              <Input
                aria-label="Nombre del jugador"
                placeholder="Nombre + ENTER…"
                value={name}
                onChange={(e) => setName(e.target.value)}
                frameClassName="flex-1"
                autoFocus
              />
              <Button type="submit" size="icon" aria-label="Agregar jugador" disabled={!name.trim() || count >= MAX_PLAYERS}>
                <UserPlus />
              </Button>
            </form>

            {showBulk ? (
              <div className="flex flex-col gap-2">
                <Textarea
                  aria-label="Lista de nombres"
                  placeholder={"Un nombre por línea\n(o separados por coma)"}
                  rows={5}
                  value={bulk}
                  onChange={(e) => setBulk(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button size="sm" onClick={addBulk} disabled={!bulk.trim()}>
                    Agregar todos
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setShowBulk(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setShowBulk(true)}>
                <ClipboardList /> Pegar lista de nombres
              </Button>
            )}

            <ol className="flex max-h-[38vh] flex-col gap-1.5 overflow-auto pr-1">
              {state.players.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2">
                  <span className="w-6 text-right text-sm font-bold text-ink-muted">{i + 1}</span>
                  <Input
                    aria-label={`Nombre del jugador ${i + 1}`}
                    value={p.name}
                    onChange={(e) => dispatch({ type: "RENAME", id: p.id, name: e.target.value })}
                    frameClassName="flex-1"
                    className="h-9"
                  />
                  <Button size="icon" variant="secondary" className="size-9" aria-label={`Quitar a ${p.name}`} onClick={() => dispatch({ type: "REMOVE_PLAYER", id: p.id })}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ol>

            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">Al soltar:</span>
              <Button size="sm" variant={settings.moveMode === "swap" ? "blue" : "secondary"} onClick={() => setSettings({ ...settings, moveMode: "swap" })}>
                Intercambiar
              </Button>
              <Button size="sm" variant={settings.moveMode === "insert" ? "blue" : "secondary"} onClick={() => setSettings({ ...settings, moveMode: "insert" })}>
                Insertar
              </Button>
              <Button size="sm" variant="secondary" aria-label="Rotar ronda" title="Rotar ronda (cambia quién es el asiento 1)" onClick={() => dispatch({ type: "ROTATE_SEATS" })}>
                <RotateCw />
              </Button>
            </div>
          </CardContent>
        </Card>

        {count < MIN_PLAYERS && <Alert tone="info">Se necesitan al menos {MIN_PLAYERS} jugadores.</Alert>}
        {count > 15 && <Alert tone="warning">ATENCIÓN: El juego base llega hasta 15 jugadores. (Por el momento este app NO tiene la posibilidad de agregar VIAJANTES.)</Alert>}

          <div className="flex flex-col items-center gap-3">
            <Button
              size="lg"
              className="w-full"
              disabled={count < MIN_PLAYERS || hasDuplicateNames}
              onClick={() => {
                if (hasDuplicateNames) return;
                dispatch({ type: "SET", key: "phase", value: "roles" });
                dispatch({ type: "SET", key: "setupStep", value: "bag" });
              }}
            >
              Siguiente<ArrowRight />
            </Button>

            {hasDuplicateNames && (
              <Alert tone="warning" className="w-full">
                <div className="w-full text-center font-semibold">
                  Hay nombres repetidos.
                  <div className="mt-1 text-sm font-normal">
                    Cada jugador debe tener un nombre diferente.
                  </div>
                </div>
              </Alert>
            )}
          </div>
      </div>
      <Dialog
        open={confirmClearHistory}
        onOpenChange={(open) => {
          setConfirmClearHistory(open);
          if (!open) setHistoryDeleteFailed(false);
        }}
        title="¿Eliminar todo el historial?"
        footer={
          <div className="flex w-full justify-center gap-4">
            <Button variant="secondary" onClick={() => setConfirmClearHistory(false)}>Cancelar</Button>
            <Button variant="pink" onClick={deleteHistory}>Sí, eliminar todo el historial</Button>
          </div>
        }
      >
        <p className="text-sm">
          {historyCount === 1 ? "Se eliminará la partida guardada" : `Se eliminarán las ${historyCount} partidas guardadas`} en este dispositivo.
          {betCount > 0 && <><br />También se eliminarán las {betCount} {betCount === 1 ? "apuesta guardada" : "apuestas guardadas"}.</>}
          <br /><br />
          ADVERTENCIA: Esta acción no se puede deshacer.
        </p>
        {historyDeleteFailed && <p className="mt-2 text-sm font-semibold">No se pudo borrar el historial en este navegador.</p>}
      </Dialog>
    </div>
  );
}



