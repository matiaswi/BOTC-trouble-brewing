import { exportFileName, exportFiles } from "./metrics.js";
import { createHistoryPdf } from "./historyPdf.js";
import { downloadBlob } from "../lib/download.js";
import { loadBets } from "./bets.js";
import { buildXlsmFromTemplate } from "../lib/xlsm.js";
import { makeZip } from "../lib/zip.js";

/** Descarga un ZIP con el XLSM de datos y el PDF de estadísticas del historial. */
export async function downloadHistoryExport(history, at = Date.now()) {
  const games = history ?? [];
  const bets = loadBets();
  if (!games.length && !bets.length) return false;
  const files = exportFiles(games, bets);
  const pdf = games.length ? createHistoryPdf(games, at) : null;
  try {
    const templateUrl = `${import.meta.env.BASE_URL}Plantilla_Exportacion_CSVs.xlsm`;
    const response = await fetch(templateUrl);
    if (!response.ok) throw new Error("No se pudo cargar la plantilla macrohabilitada.");
    const workbook = await buildXlsmFromTemplate(await response.arrayBuffer(), files, at);
    // El XLSM ya contiene los datos de todas las tablas y la macro genera los CSV.
    // LEEME queda como TXT porque la macro omite esa hoja al exportar.
    const zipEntries = files
      .filter(({ name }) => name.toLowerCase() === "leeme.txt")
      .map(({ name, data }) => ({ name, data }));
    zipEntries.push({ name: "CSVs/", data: new Uint8Array() });
    zipEntries.push({
      name: "botc-historial-datos.xlsm",
      data: new Uint8Array(await workbook.arrayBuffer()),
    });
    if (pdf) zipEntries.push({ name: "botc-historial-estadisticas.pdf", data: pdf });
    downloadBlob(exportFileName("historial", at), makeZip(zipEntries, new Date(at)));
    if (pdf) {
      const pdfName = exportFileName("historial", at)
        .replace("botc-historial-", "botc-historial-estadisticas-")
        .replace(/\.zip$/i, ".pdf");
      window.setTimeout(() => {
        downloadBlob(pdfName, new Blob([pdf], { type: "application/pdf" }));
      }, 300);
    }
    return true;
  } catch (error) {
    console.error("No se pudo preparar el ZIP del historial", error);
    window.alert("No se pudo preparar el ZIP del historial. Revisá la conexión y volvé a intentar.");
    return false;
  }
}
