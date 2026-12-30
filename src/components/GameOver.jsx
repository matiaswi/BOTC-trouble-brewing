import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@streamuilib/react";
import { Download, Gavel } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { roleName } from "../state/logic.js";
const causeLabel = (cause) => ({ ejecucion: "ejecutado", demonio: "asesinado por el Demonio", cazador: "abatido por el Cazador", virgen: "ejecutado por la habilidad de la Virgen", starpass: "se mató a sí mismo (Diablillo)", manual: "marcado manualmente como muerto" })[cause] ?? cause ?? "";
import {
  deathsOf,
  demonAttackCounts,
  eventPhase,
  exportFileName,
  exportFiles,
  formatDuration,
  gameRecord,
  phaseName,
  phaseOrder,
  phaseStats,
} from "../state/metrics.js";
import { clearHistory, loadHistory, removeGame, saveGame } from "../state/history.js";
import { makeZip } from "../lib/zip.js";
import { downloadBlob } from "../lib/download.js";
import { createHistoryPdf } from "../state/historyPdf.js";
import { ROLES, TEAMS, TEAM_COLORS } from "../data/roles.js";


const teamStyle = (team) => ({ backgroundColor: TEAMS[team].color, color: "#171717" });

// Bien y Mal se pintan con los colores definidos para cada equipo.
const sideTeam = (good) => (good ? "civil" : "minion");
const sideLabel = (good) => (good ? "Bien" : "Mal");

/** Pantalla del final: resultado, métricas, exportación a CSV y nueva partida. */
export default function GameOver() {
  const { state, dispatch } = useStore();
  const record = useMemo(() => gameRecord(state), [state]);
  const [history, setHistory] = useState(loadHistory);
  const [confirmClear, setConfirmClear] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  // Partidas viejas que se borraron del historial por falta de espacio (null: esta no se pudo guardar).
  const [trimmed, setTrimmed] = useState(0);

  // Al entrar en estadísticas se actualiza el registro, incluidos el evento de finalización y los datos de la partida.
  const saved = useRef(null);
  useEffect(() => {
    if (state.historyExcluded) return;
    const key = JSON.stringify([record.id, record.endedAt, record.moderator, record.location]);
    if (saved.current === key) return;
    saved.current = key;
    setTrimmed(saveGame(record));
    setHistory(loadHistory());
  }, [record, state.historyExcluded]);

  const exportGame = () => {
    const at = Date.now();
    downloadBlob(exportFileName("partida-única", at), makeZip(exportFiles([record]), new Date(at)));
  };
  const exportHistory = () => {
    const at = Date.now();
    const pdf = createHistoryPdf(history, at);
    const pdfName = exportFileName("historial", at).replace("botc-historial-", "botc-historial-estadisticas-").replace(/\.zip$/, ".pdf");
    const files = [...exportFiles(history), { name: "estadisticas-historial.pdf", data: pdf }];
    downloadBlob(exportFileName("historial", at), makeZip(files, new Date(at)));
    // Separar el segundo clic de descarga ayuda a los navegadores a procesar ambos archivos.
    window.setTimeout(() => downloadBlob(pdfName, new Blob([pdf], { type: "application/pdf" })), 250);
  };
  const deleteHistory = (all) => {
    const result = all ? clearHistory() : removeGame(record.id);
    if (result === null) {
      setDeleteFailed(true);
      return;
    }
    dispatch({ type: "EXCLUDE_FROM_HISTORY" });
    setHistory(loadHistory());
    setConfirmClear(false);
    setDeleteFailed(false);
    setTrimmed(0);
  };
  const currentSaved = history.some((game) => game.id === record.id);
  return (
    <div className="grid gap-6 pb-8 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="flex min-w-0 flex-col gap-4">
        <ResultBanner record={record} />
        <KpiRow record={record} />
        <PlayersTable record={record} />
        <div className="grid gap-4 md:grid-cols-2">
          <PhaseDurations record={record} />
          <Timeline record={record} />
        </div>
        <EventLog record={record} />
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle as="h2">Exportar</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button size="lg" variant="primary" className="h-14" disabled={!history.length} onClick={exportHistory}>
              <Download /> Exportar historial ({history.length} {history.length === 1 ? "partida" : "partidas"})
            </Button>
            <Button size="lg" variant="secondary" className="h-10" onClick={exportGame}>
              <Download /> Exportar esta partida
            </Button>
            <p className="text-xs text-ink-muted">Las partidas finalizadas quedan guardadas en este dispositivo (las últimas 200).</p>
            {trimmed === null ? (
              <p className="text-xs font-semibold">⚠️ No hay espacio en el navegador: esta partida no quedó en el historial. Exportala ahora.</p>
            ) : (
              trimmed > 0 && (
                <p className="text-xs font-semibold">
                  ⚠️ El historial se quedó sin espacio: se borraron {trimmed === 1 ? "la partida más vieja" : `las ${trimmed} partidas más viejas`}. Exportalo
                  cada tanto para no perder datos.
                </p>
              )
            )}
            {deleteFailed && <p className="text-xs font-semibold">⚠️ No se pudo borrar el historial en este navegador.</p>}
            {history.length > 0 &&
              (confirmClear ? (
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="mb-1 w-full text-xs font-semibold">¿Qué querés eliminar?</span>
                  <Button size="sm" variant="secondary" className="min-w-[100px]" onClick={() => setConfirmClear(false)}>
                    Cancelar
                  </Button>
                  <Button size="sm" variant="pink" onClick={() => deleteHistory(true)}>Todo el historial</Button>
                  {currentSaved && <Button size="sm" variant="secondary" onClick={() => deleteHistory(false)}>Solo esta partida</Button>}
                </div>
              ) : (
                <button type="button" className="cursor-pointer self-start text-xs underline" onClick={() => setConfirmClear(true)}>
                  Eliminar historial…
                </button>
              ))}
          </CardContent>
        </Card>

      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------

function ResultBanner({ record }) {
  const good = record.winner === "bien";
  const day = record.endedAt ? new Date(record.endedAt).toLocaleDateString("es-AR") : null;
  const time = (ms) => (ms ? new Date(ms).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "?");
  const details = [
    day && `${day} · de ${time(record.startedAt)} a ${time(record.endedAt)}`,
    record.location && `📍 ${record.location}`,
    record.moderator && `💻 ${record.moderator}`,
    record.scriptName,
  ].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-1 border border-ink px-5 py-4 text-center shadow-brutal-sm" style={teamStyle(sideTeam(good))}>
      <h2 className="text-3xl font-black">🏆 ¡Ganó el {sideLabel(good)}!</h2>
      <p className="text-lg">{record.reason}</p>
      <p className="text-sm">{details}</p>
    </div>
  );
}

function StatTile({ label, value, detail }) {
  return (
    <div className="flex flex-col border border-ink bg-paper-raised px-3 py-2 shadow-brutal-sm first:px-2">
      <span className="text-sm text-ink-muted">{label}</span>
      <span className="text-3xl leading-tight font-black whitespace-nowrap">{value}</span>
      {detail && <span className="text-[13px] text-ink-muted">{detail}</span>}
    </div>
  );
}

function formatHoursMinutes(ms) {
  if (ms == null) return "—";
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  if (totalMinutes < 60) return `${totalMinutes} ${totalMinutes === 1 ? "minuto" : "minutos"}`;
  return `${Math.floor(totalMinutes / 60)} h ${totalMinutes % 60} min`;
}

function KpiRow({ record }) {
  const alive = record.players.filter((p) => p.alive).length;
  const died = record.executions.filter((e) => e.effect === "kill").length;
  const demonAttacks = demonAttackCounts(record);
  const deathsLabel = (count) => `(${count} ${count === 1 ? "muerte" : "muertes"})`;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-[minmax(10.5rem,1.35fr)_repeat(5,minmax(0,1fr))]">
      <StatTile label="Duración" value={formatHoursMinutes(record.durationMs)} />
      <StatTile label="Días" value={record.days} />
      <StatTile label="Noches" value={record.nights} />
      <StatTile label="Jugadores Vivos" value={`${alive}/${record.players.length}`} />
      <StatTile label="Ejecuciones" value={record.executions.length} detail={deathsLabel(died)} />
      <StatTile label="Ataques del Demonio" value={demonAttacks.total} detail={deathsLabel(demonAttacks.withDeath)} />
    </div>
  );
}

function SideTag({ good }) {
  if (good == null) return <span className="text-ink-muted">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block size-3 border border-ink" style={{ backgroundColor: TEAMS[sideTeam(good)].color }} aria-hidden />
      {sideLabel(good)}
    </span>
  );
}

const icon = (roleId) => ROLES[roleId]?.icon ?? "";

function PlayersTable({ record }) {
  const sides = [true, false].map((good) => {
    const list = record.players.filter((p) => p.finalGood === good);
    const alive = list.filter((p) => p.alive).length;
    return { good, total: list.length, alive };
  });
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle as="h2">Jugadores</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          {sides.map(({ good, total, alive }, index) => (
            <span key={String(good)} className="inline-flex items-center gap-1.5">
              <span className="inline-block size-3 border border-ink" style={{ backgroundColor: TEAM_COLORS[good ? "bien" : "mal"] }} aria-hidden />
              <strong className="font-bold text-ink">{sideLabel(good)}: {total}</strong>
              <span>({alive} {alive === 1 ? "vivo" : "vivos"})</span>
              {index === 0 && <span className="ml-1">·</span>}
            </span>
          ))}
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-ink text-left text-xs text-ink-muted uppercase">
              <th className="py-1.5 pr-2 font-semibold">#</th>
              <th className="py-1.5 pr-2 font-semibold">Jugador</th>
              <th className="py-1.5 pr-2 font-semibold">Rol</th>
              <th className="py-1.5 pr-2 font-semibold">Equipo</th>
              <th className="py-1.5 pr-2 font-semibold">Resultado</th>
              <th className="py-1.5 pr-2 font-semibold">Vivo / Muerto</th>
              <th className="py-1.5 font-semibold">Cómo murió</th>
            </tr>
          </thead>
          <tbody>
            {record.players.map((p) => (
              <tr key={p.seat} className="border-b border-ink/15 align-top">
                <td className="py-1.5 pr-2 text-ink-muted tabular-nums">{p.seat}</td>
                <td className="py-1.5 pr-2 font-semibold">{p.name}</td>
                <td className="py-1.5 pr-2">
                  {icon(p.startRole)} {roleName(p.startRole)}
                  {p.finalRole !== p.startRole && (
                    <>
                      {" → "}
                      {icon(p.finalRole)} {roleName(p.finalRole)}
                    </>
                  )}
                  {p.believedRole && <span className="text-ink-muted"> (creía ser {roleName(p.believedRole)})</span>}
                </td>
                <td className="py-1.5 pr-2">
                  <SideTag good={p.finalGood} />
                  {p.startGood != null && p.finalGood !== p.startGood && <span className="text-ink-muted"> (antes {sideLabel(p.startGood)})</span>}
                </td>
                <td className="py-1.5 pr-2 font-semibold">{p.won == null ? "—" : p.won ? "🏆 Ganó" : "Perdió"}</td>
                <td className="py-1.5 pr-2">{p.alive ? "Vivo" : "💀 Muerto"}</td>
                <td className="py-1.5">{!p.alive && p.death ? `${phaseName(p.death.night, p.death.n)}: ${causeLabel(p.death.cause)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

const shortMinutes = (ms) => (ms < 60000 ? "<1 min" : `${Math.round(ms / 60000)} min`);

/** Una barra por fase, en orden: cuánto duró cada noche y cada día, y cuántos murieron. */
function PhaseDurations({ record }) {
  const phases = phaseStats(record).filter((p) => p.ms != null);
  const max = Math.max(0, ...phases.map((p) => p.ms));
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle as="h2">Duración por fase</CardTitle>
        {phases.length > 0 && (
          <CardDescription>
            Noches: {formatDuration(record.nightsMs)} · Días: {formatDuration(record.daysMs)}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {!phases.length ? (
          <p className="text-sm text-ink-muted">Sin tiempos: la partida empezó antes de que la app los registrara.</p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {phases.map((ph) => {
              const names = ph.deaths.map((d) => record.players[d.seat - 1]?.name).join(", ");
              return (
                <li
                  key={`${ph.night}-${ph.n}`}
                  className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem_2.25rem] items-center gap-2 text-sm"
                  title={`${phaseName(ph.night, ph.n)}: ${formatDuration(ph.ms)}${names ? ` · murieron: ${names}` : ""}`}
                >
                  <span className="whitespace-nowrap">
                    <span aria-hidden>{ph.night ? "🌙" : "☀️"}</span> {phaseName(ph.night, ph.n)}
                  </span>
                  <span className="block h-3">
                    <span
                      className="block h-3 rounded-r-[4px] bg-blue"
                      style={{ width: `${max ? (ph.ms / max) * 100 : 0}%`, minWidth: ph.ms ? 2 : 0 }}
                    />
                  </span>
                  <span className="text-right tabular-nums">{shortMinutes(ph.ms)}</span>
                  <span className="text-right whitespace-nowrap tabular-nums">
                    {ph.deaths.length > 0 && (
                      <>
                        <span aria-hidden>💀</span>
                        <span className="sr-only">muertes: </span>
                        {ph.deaths.length}
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

const EXECUTION_NOTE = {
  fool: "no murió (Bufón)",
  zombuul: "«murió» pero sigue vivo (Zombuul)",
  none: "no murió",
};

/** Muertes y ejecuciones en orden: Noche 1, Día 1, Noche 2… (también las de quien después revivió). */
function Timeline({ record }) {
  const bySeat = (seat) => record.players[seat - 1];
  const events = [
    ...record.executions.map((e) => {
      const p = bySeat(e.seat);
      const note = EXECUTION_NOTE[e.effect];
      return {
        order: phaseOrder(false, e.day),
        at: e.at ?? 0,
        phase: phaseName(false, e.day),
        icon: <Gavel className="inline size-4 align-text-bottom" />,
        text: `${p?.name ?? "?"} (${roleName(e.role ?? p?.finalRole)}) fue ejecutado${note ? ` y ${note}` : ""}`,
      };
    }),
    // Las muertes por ejecución ya están arriba.
    ...deathsOf(record)
      .filter((d) => !["ejecucion", "virgen"].includes(d.cause))
      .map((d) => {
        const extra = d.fake ? " (sigue vivo: Zombuul)" : d.revived ? ` · revivió en la ${phaseName(d.revived.night, d.revived.n)}` : "";
        return {
          order: phaseOrder(d.night, d.n),
          at: d.at ?? 0,
          phase: phaseName(d.night, d.n),
          icon: d.fake ? "🧟" : "💀",
          text: `${bySeat(d.seat)?.name ?? "?"} (${roleName(d.role)}): ${causeLabel(d.cause)}${extra}`,
        };
      }),
  ].sort((a, b) => a.order - b.order || a.at - b.at);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle as="h2">Muertes y ejecuciones</CardTitle>
      </CardHeader>
      <CardContent>
        {!events.length ? (
          <p className="text-sm text-ink-muted">Nadie murió ni fue ejecutado.</p>
        ) : (
          <ol className="flex flex-col gap-1">
            {events.map((ev, i) => (
              <li key={i} className="flex gap-2 border-b border-ink/15 py-1 text-sm">
                <span className="w-16 shrink-0 font-semibold whitespace-nowrap">{ev.phase}</span>
                <span>
                  <span aria-hidden>{ev.icon}</span> {ev.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}

/** El Historial de la partida, desplegable (lo mismo que eventos.csv). */
function EventLog({ record }) {
  const [expanded, setExpanded] = useState(false);
  const events = record.events ?? [];
  if (!events.length) return null;
  return (
    <Card>
      <CardContent className="pt-4">
        <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
          <summary className="cursor-pointer text-lg font-black">Historial completo ({events.length} eventos)</summary>
          <ol className="mt-2 flex max-h-[60vh] flex-col gap-1 overflow-auto">
            {events.map((e, i) => (
              <li key={i} className="flex gap-2 border-b border-ink/15 py-1 text-sm">
                <span className="w-24 shrink-0 font-semibold whitespace-nowrap">{eventPhase(e)}</span>
                <span>{e.text}</span>
              </li>
            ))}
          </ol>
        </details>
      </CardContent>
    </Card>
  );
}
