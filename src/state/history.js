// Historial de partidas terminadas (en este dispositivo), para exportarlas juntas.
// Se guarda aparte de la partida en curso: "Nueva partida" no lo borra.
import { winCheck } from "./logic.js";
import { gameRecord } from "./metrics.js";
import { clearBets } from "./bets.js";

const HISTORY_KEY = "botc-moderador:history:v1";
const MAX_GAMES = 200;
// localStorage suele tener ~5 MB por sitio: el historial no pasa de ~2 MB para dejar lugar a la partida en curso.
const MAX_CHARS = 2_000_000;

export function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(list) ? list.filter((g) => g?.id && Array.isArray(g.players)) : [];
  } catch {
    return [];
  }
}

/**
 * Guarda las últimas MAX_GAMES. Si no entran en MAX_CHARS o en el almacenamiento del navegador, descarta
 * las más viejas hasta que entren. Devuelve cuántas descartó por falta de espacio, o null si no pudo guardar ni una.
 */
function saveHistory(list) {
  let games = list.slice(-MAX_GAMES);
  let dropped = 0;
  for (;;) {
    const json = JSON.stringify(games);
    if (json.length > MAX_CHARS && games.length > 1) {
      games = games.slice(1);
      dropped++;
      continue;
    }
    try {
      localStorage.setItem(HISTORY_KEY, json);
      return dropped;
    } catch (e) {
      if (games.length <= 1) {
        console.error("No se pudo guardar el historial de partidas", e);
        return null;
      }
      games = games.slice(1);
      dropped++;
    }
  }
}

/** Guarda (o reemplaza, si ya estaba) una partida terminada. Devuelve lo mismo que saveHistory. */
export const saveGame = (record) => (record?.id ? saveHistory([...loadHistory().filter((g) => g.id !== record.id), record]) : null);

export const removeGame = (id) => saveHistory(loadHistory().filter((g) => g.id !== id));

export function clearHistory() {
  const clearedGames = saveHistory([]);
  if (clearedGames === null) return null;
  return clearBets() ? clearedGames : null;
}

/** Guarda una victoria apenas aparece y la quita si se deshace dentro de la misma partida. */
export function syncVictoryHistory(state, previous = null) {
  const victory = state.phase === "game" ? winCheck(state) : state.phase === "end" ? state.result : null;
  if (state.phase === "game" && victory && state.gameId) {
    const saved = saveGame(gameRecord({ ...state, result: victory }));
    return { gameId: state.gameId, won: true, saveFailed: saved === null };
  } else if (!victory && previous?.won && previous.gameId === state.gameId) {
    removeGame(state.gameId);
  }
  return { gameId: state.gameId, won: !!victory, saveFailed: false };
}
