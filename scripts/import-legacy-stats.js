import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportFiles } from "../src/state/metrics.js";
import { ROLES } from "../src/data/roles.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const input = path.resolve(process.argv[2] ?? "C:/Users/MBW/Desktop/Estadisticas_2026-11-22_204054.csv");
const output = path.resolve(process.argv[3] ?? path.join(root, "conversion_estadisticas_legacy"));

function parseSemicolonCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ";") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, "")); rows.push(row); }
  const [header, ...data] = rows;
  return data.filter((r) => r.some((v) => v.trim())).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

function roleId(label) {
  const normalized = label.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const found = Object.entries(ROLES).find(([, role]) => role.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === normalized);
  if (!found) throw new Error(`Rol no reconocido: ${label}`);
  return found[0];
}

function dateMs(value) {
  const match = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(value.trim());
  if (!match) throw new Error(`Fecha no reconocida: ${value}`);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6])).getTime();
}

const bytes = await readFile(input);
// El CSV heredado está guardado en Windows-1252, sin BOM.
const text = new TextDecoder("windows-1252").decode(bytes);
const sourceRows = parseSemicolonCsv(text);
const byGame = new Map();
for (const row of sourceRows) {
  const number = row.Nro_de_Partida.trim();
  if (!number) continue;
  if (!byGame.has(number)) byGame.set(number, []);
  byGame.get(number).push(row);
}

const games = [...byGame.entries()].map(([number, rows]) => {
  const first = rows[0];
  const expected = ["Script", "Moderador", "Hora_Inicio", "Hora_Fin", "Lugar", "Equipo_Ganador", "Bluff_Demonio_1", "Bluff_Demonio_2", "Bluff_Demonio_3"];
  for (const key of expected) if (rows.some((row) => row[key] !== first[key])) throw new Error(`Datos inconsistentes en partida ${number}, campo ${key}`);
  const startedAt = dateMs(first.Hora_Inicio), endedAt = dateMs(first.Hora_Fin);
  const players = rows.map((row, index) => {
    const apparentStartRole = roleId(row.Rol_INICIAL);
    const finalRole = roleId(row.Rol_FINAL);
    const isDrunkAtStart = row.Borracho_Forastero_INICIAL.trim().toUpperCase() === "SI";
    const startRole = isDrunkAtStart ? "borracho" : apparentStartRole;
    const isDrunkAtEnd = row.Borracho_Forastero_FINAL.trim().toUpperCase() === "SI";
    const finalGood = row.Equipo_FINAL.trim().toUpperCase() === "BIEN";
    return {
      seat: index + 1, name: row.Jugador.trim(), startRole, finalRole: isDrunkAtEnd ? "borracho" : finalRole,
      believedRole: isDrunkAtStart ? apparentStartRole : null,
      startGood: isDrunkAtStart ? true : row.Equipo_INICIAL.trim().toUpperCase() === "BIEN",
      finalGood,
      won: finalGood === (first.Equipo_Ganador.trim().toUpperCase() === "BIEN"),
      alive: row.Vivo_o_Muerto.trim().toUpperCase() === "VIVO",
      death: null, executedDay: null,
    };
  });
  const demonBluffs = [first.Bluff_Demonio_1, first.Bluff_Demonio_2, first.Bluff_Demonio_3].filter((x) => x.trim()).map(roleId);
  const scriptName = first.Script.trim();
  return {
    v: 2,
    id: `legacy-2026-11-22-${String(number).padStart(2, "0")}`,
    script: "trouble-brewing",
    scriptName,
    moderator: first.Moderador.trim() || null,
    location: first.Lugar.trim() || null,
    startedAt, endedAt, durationMs: endedAt - startedAt,
    nightsMs: null, daysMs: null, nights: null, days: null,
    winner: first.Equipo_Ganador.trim().toUpperCase() === "BIEN" ? "bien" : "mal",
    reason: "",
    setup: { demonBluffs, minionBluffs: [], minionRecipients: [] },
    executions: [], roleChanges: [], playerChanges: [], statusChanges: [], resurrections: [], phases: [],
    nightWakes: [], players, deaths: [], nightActions: [], dayActions: [], events: [],
  };
});

const files = exportFiles(games);
await mkdir(output, { recursive: true });
for (const file of files) {
  let data = file.data;
  if (file.name === "partidas.csv") {
    const lines = data.split("\r\n");
    const columns = lines[0].replace(/^\uFEFF/, "").split(";");
    const unavailable = new Set(["noches", "dias", "ejecuciones", "ejecutados_buenos", "ejecutados_malos", "muertes", "muertes_noche", "muertes_dia"]);
    const moderatorNames = new Map([...byGame].map(([number, rows]) => [`legacy-2026-11-22-${String(number).padStart(2, "0")}`, rows[0].Moderador_Normalizado]));
    data = [lines[0], ...lines.slice(1).filter(Boolean).map((line) => {
      const values = line.split(";");
      for (const column of unavailable) values[columns.indexOf(column)] = "";
      values[columns.indexOf("moderador_normalizado")] = moderatorNames.get(values[columns.indexOf("partida_id")]) ?? "";
      return values.join(";");
    }), ""].join("\r\n");
  } else if (file.name === "jugadores.csv") {
    const lines = data.split("\r\n");
    const columns = lines[0].replace(/^\uFEFF/, "").split(";");
    const normalizedNames = new Map();
    for (const [number, rows] of byGame) {
      const id = `legacy-2026-11-22-${String(number).padStart(2, "0")}`;
      rows.forEach((row, index) => normalizedNames.set(`${id}|${index + 1}`, row.Jugador_Normalizado));
    }
    data = [lines[0], ...lines.slice(1).filter(Boolean).map((line) => {
      const values = line.split(";");
      const key = `${values[columns.indexOf("partida_id")]}|${values[columns.indexOf("asiento")]}`;
      values[columns.indexOf("jugador_normalizado")] = normalizedNames.get(key) ?? "";
      return values.join(";");
    }), ""].join("\r\n");
  }
  await writeFile(path.join(output, file.name), data, "utf8");
}
console.log(JSON.stringify({ output, games: games.length, players: games.reduce((n, g) => n + g.players.length, 0), files: files.map((f) => ({ name: f.name })) }, null, 2));
