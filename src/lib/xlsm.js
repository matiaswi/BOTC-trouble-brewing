import { makeZip } from "./zip.js";

const SHEETS = [
  "partidas", "jugadores", "fases", "muertes", "resurrecciones", "ejecuciones",
  "acciones_nocturnas", "acciones_diurnas", "eventos", "cambios_de_estado",
  "estados_por_fase", "cambios_de_roles_y_alineacion", "apuestas",
];

const xmlEscape = (value) => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const columnName = (number) => {
  let result = "";
  while (number > 0) {
    number -= 1;
    result = String.fromCharCode(65 + (number % 26)) + result;
    number = Math.floor(number / 26);
  }
  return result;
};

export function parseCsvRows(csv) {
  const source = String(csv ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === ";") {
      row.push(cell);
      cell = "";
    } else if (char === "\r" || char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (char === "\r" && source[index + 1] === "\n") index += 1;
    } else cell += char;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function entryText(entry) {
  if (entry.compressionMethod === 0) return new TextDecoder("utf-8").decode(entry.compressedData);
  if (typeof DecompressionStream !== "function") throw new Error("Este navegador no puede actualizar la plantilla macrohabilitada.");
  const stream = new Blob([entry.compressedData]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new TextDecoder("utf-8").decode(await new Response(stream).arrayBuffer());
}

/** Reads ZIP central-directory entries and keeps their compressed bytes intact. */
export function readZipEntries(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error("La plantilla Excel no parece ser un archivo ZIP válido.");
  if (view.getUint16(endOffset + 4, true) !== 0 || view.getUint16(endOffset + 6, true) !== 0) {
    throw new Error("La plantilla Excel usa varios volúmenes y no se puede procesar.");
  }
  const entryCount = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const decoder = new TextDecoder("utf-8");
  const entries = [];

  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error("El directorio de la plantilla Excel está dañado.");
    const compressionMethod = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (compressionMethod !== 0 && compressionMethod !== 8) throw new Error(`La plantilla usa un método ZIP no compatible en ${name}.`);
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error(`No se pudo leer la entrada ${name} de la plantilla.`);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    entries.push({
      name,
      compressedData: bytes.slice(dataOffset, dataOffset + compressedSize),
      compressionMethod,
      uncompressedSize,
      crc,
    });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function worksheetXml(rows, codeName) {
  const columnCount = Math.max(1, ...rows.map((row) => row.length));
  const rowCount = Math.max(1, rows.length);
  const lastCell = `${columnName(columnCount)}${rowCount}`;
  const widths = Array.from({ length: columnCount }, (_, col) => {
    const maxLength = Math.max(8, ...rows.slice(0, 40).map((row) => String(row[col] ?? "").length));
    return Math.min(48, maxLength + 2);
  });
  const colsXml = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("");
  const rowsXml = rows.map((row, rowIndex) => {
    const cells = Array.from({ length: columnCount }, (_, colIndex) => {
      const value = String(row[colIndex] ?? "");
      const ref = `${columnName(colIndex + 1)}${rowIndex + 1}`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join("");
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr codeName="${codeName}"/><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${colsXml}</cols><sheetData>${rowsXml}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`;
}

function blankWorksheetXml(codeName) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr codeName="${codeName}"/><dimension ref="A1"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData/></worksheet>`;
}

function filesBySheet(files) {
  const byName = new Map(files.map((file) => [file.name.toLowerCase(), file]));
  const sheetRows = new Map();
  for (const sheetName of SHEETS) {
    const file = byName.get(`${sheetName.toLowerCase()}.csv`);
    if (!file) throw new Error(`Falta ${sheetName}.csv en la exportación.`);
    sheetRows.set(sheetName, parseCsvRows(file.data));
  }
  return sheetRows;
}

function neutralCoreProperties(at) {
  const timestamp = new Date(at).toISOString();
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Estadísticas del historial</dc:title><dc:creator>Blood on the Clocktower</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified></cp:coreProperties>`;
}

async function replaceTemplateEntries(templateBytes, files, at, empty = false) {
  const entries = readZipEntries(templateBytes);
  const entryByName = new Map(entries.map((entry) => [entry.name, entry]));
  const worksheetEntries = SHEETS.map((_, index) => `xl/worksheets/sheet${index + 1}.xml`);
  const required = ["xl/vbaProject.bin", "xl/workbook.xml", "xl/sharedStrings.xml", ...worksheetEntries];
  for (const name of required) if (!entryByName.has(name)) throw new Error(`La plantilla no contiene ${name}.`);

  const rows = empty ? null : filesBySheet(files);
  const replacements = new Map();
  worksheetEntries.forEach((name, index) => {
    const codeName = `Hoja${index + 1}`;
    const data = empty ? blankWorksheetXml(codeName) : worksheetXml(rows.get(SHEETS[index]), codeName);
    replacements.set(name, data);
  });
  replacements.set("xl/sharedStrings.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>`);
  replacements.set("docProps/core.xml", neutralCoreProperties(at));
  // The supplied workbook has an absolute local path in workbook.xml. Remove it from the public template/output.
  const workbookEntry = entryByName.get("xl/workbook.xml");
  const workbookXml = await entryText(workbookEntry);
  replacements.set("xl/workbook.xml", workbookXml
    .replace(/<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/, "")
    .replace(/<sheet\b(?=[^>]*\bname="LEEME")[^>]*\/>/, ""));
  const relationshipsEntry = entryByName.get("xl/_rels/workbook.xml.rels");
  if (relationshipsEntry) {
    const relationshipsXml = await entryText(relationshipsEntry);
    replacements.set("xl/_rels/workbook.xml.rels", relationshipsXml
      .replace(/<Relationship\b(?=[^>]*\bTarget="worksheets\/sheet14\.xml")[^>]*\/>/, ""));
  }
  const contentTypesEntry = entryByName.get("[Content_Types].xml");
  if (contentTypesEntry) {
    const contentTypesXml = await entryText(contentTypesEntry);
    replacements.set("[Content_Types].xml", contentTypesXml
      .replace(/<Override\b(?=[^>]*\bPartName="\/xl\/worksheets\/sheet14\.xml")[^>]*\/>/, ""));
  }

  const outputEntries = entries.map((entry) => {
    if (entry.name === "xl/worksheets/sheet14.xml") return null;
    if (replacements.has(entry.name)) return { name: entry.name, data: replacements.get(entry.name) };
    return entry;
  }).filter(Boolean);
  return makeZip(outputEntries, new Date(at));
}

/** Creates a sanitized, empty static template while preserving the embedded VBA project. */
export async function sanitizeXlsmTemplate(templateBytes, at = Date.now()) {
  return replaceTemplateEntries(templateBytes, [], at, true);
}

/** Populates the prepared XLSM workbook, preserving its existing VBA project. */
export async function buildXlsmFromTemplate(templateBytes, files, at = Date.now()) {
  const blob = await replaceTemplateEntries(templateBytes, files, at, false);
  return new Blob([blob], { type: "application/vnd.ms-excel.sheet.macroEnabled.12" });
}
