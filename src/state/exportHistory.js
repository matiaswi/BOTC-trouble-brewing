import { exportFileName, exportFiles } from "./metrics.js";
import { createHistoryPdf } from "./historyPdf.js";
import { makeZip } from "../lib/zip.js";
import { downloadBlob } from "../lib/download.js";
import { loadBets } from "./bets.js";

/** Descarga los CSV del historial en un ZIP y el PDF tanto dentro como fuera del ZIP. */
export function downloadHistoryExport(history, at = Date.now()) {
  const games = history ?? [];
  const bets = loadBets();
  if (!games.length && !bets.length) return false;
  const files = exportFiles(games, bets);
  const pdf = games.length ? createHistoryPdf(games, at) : null;
  if (pdf) files.push({ name: "estadisticas-historial.pdf", data: pdf });
  downloadBlob(exportFileName("historial", at), makeZip(files, new Date(at)));
  if (pdf) {
    const pdfName = exportFileName("historial", at)
      .replace("botc-historial-", "botc-historial-estadisticas-")
      .replace(/\.zip$/, ".pdf");
    // Separar la segunda descarga ayuda a los navegadores a procesar ambos archivos.
    window.setTimeout(() => downloadBlob(pdfName, new Blob([pdf], { type: "application/pdf" })), 250);
  }
  return true;
}
