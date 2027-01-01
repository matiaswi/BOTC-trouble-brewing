// CSV delimitado por punto y coma, con comillas dobles cuando hace falta y fin de línea CRLF.

const CSV_DELIMITER = ";";
const NEEDS_QUOTES = /[;"\r\n]|^\s|\s$/;
// Un texto que empieza así Excel y Google Sheets lo toman como fórmula (p. ej. un nombre "=HYPERLINK(…)").
const FORMULA_START = /^[=+\-@\t\r]/;

/** Va al principio de cada archivo: hace que Excel lea bien los acentos y la ñ. */
export const CSV_BOM = "\uFEFF";

export function csvCell(value) {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  // Estas dos etiquetas fijas del Padrino deben conservar su signo en el CSV.
  if (FORMULA_START.test(text) && !/^[+-]1 Forastero$/.test(text)) text = `'${text}`;
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (header, rows) => [header, ...rows].map((row) => row.map(csvCell).join(CSV_DELIMITER)).join("\r\n") + "\r\n";
