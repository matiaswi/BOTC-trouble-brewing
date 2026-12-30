import { deathsOf, phaseStats, resurrectionsOf, roleLabel } from "./metrics.js";
import { ROLE_IDS, ROLES, TEAM_COLORS, TEAMS, TEAM_ORDER } from "../data/roles.js";
import { SCRIPTS } from "../data/scripts.js";
import { BMR_ROLES } from "../data/rolesBMR.js";

const pct = (value, total) => total ? Math.round(value * 100 / total) + "%" : "—";
const roleName = (id) => roleLabel(id) || "Sin dato";
const nameOf = (value) => String(value || "Sin nombre").trim();
const countBy = (values) => {
  const counts = new Map();
  values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
};
const playerWon = (game, player) => player.won != null
  ? !!player.won
  : player.finalGood != null && game.winner != null && player.finalGood === (game.winner === "bien");

/** Prepara métricas agregadas. Los nombres se agrupan literalmente, sin normalizarlos. */
export function aggregateHistory(records = []) {
  const roleGames = new Map();
  const everAppearedRoles = new Set();
  const playedScriptRoles = new Set();
  const roleTypeCounts = new Map(["civil", "forastero", "minion", "demonio"].map((team) => [team, 0]));
  const playerRows = new Map();
  let goodWins = 0;
  let evilWins = 0;

  for (const game of records) {
    const scriptId = game.script || SCRIPTS.find((script) => script.name === game.scriptName)?.id;
    const scriptConfig = SCRIPTS.find((script) => script.id === scriptId);
    if (scriptConfig) {
      const availableRoles = scriptConfig.roles ?? ROLE_IDS.filter((role) =>
        !Object.hasOwn(BMR_ROLES, role) && !(scriptConfig.excluded || []).includes(role));
      availableRoles.forEach((role) => playedScriptRoles.add(role));
    }
    const nightPhases = Array.isArray(game.phases) ? phaseStats(game).filter((phase) => phase.night) : [];
    if (game.winner === "bien") goodWins++;
    if (game.winner === "mal") evilWins++;
    const rolesInGame = new Set((game.players || []).map((p) => p.startRole).filter(Boolean));
    rolesInGame.forEach((role) => roleGames.set(role, (roleGames.get(role) || 0) + 1));
    (game.players || []).forEach((player) => {
      [player.startRole, player.finalRole].filter(Boolean).forEach((role) => everAppearedRoles.add(role));
    });
    (game.playerChanges || []).forEach((change) => {
      [change.fromRole, change.toRole].filter(Boolean).forEach((role) => everAppearedRoles.add(role));
    });
    (game.roleChanges || []).forEach((change) => {
      [change.from, change.to].filter(Boolean).forEach((role) => everAppearedRoles.add(role));
    });
    for (const player of game.players || []) {
      const type = ROLES[player.startRole]?.team;
      if (type) roleTypeCounts.set(type, (roleTypeCounts.get(type) || 0) + 1);
    }

    for (const player of game.players || []) {
      const name = nameOf(player.name);
      let summary = playerRows.get(name);
      if (!summary) {
        summary = {
          name, games: 0, wins: 0, alive: 0, executions: 0, deaths: 0,
          finalGoodGames: 0, finalEvilGames: 0,
          nightsPlayed: 0, nightsAwakened: 0, nightsImpaired: 0,
          initialRoles: new Map(), heldRoles: new Map(), roleWins: new Map(),
        };
        playerRows.set(name, summary);
      }
      summary.games++;
      const won = playerWon(game, player);
      if (won) summary.wins++;
      if (typeof player.finalGood === "boolean") {
        if (player.finalGood) summary.finalGoodGames++;
        else summary.finalEvilGames++;
      }
      if (player.alive) summary.alive++;
      const initialRole = player.startRole || player.finalRole;
      if (initialRole) {
        summary.initialRoles.set(initialRole, (summary.initialRoles.get(initialRole) || 0) + 1);
        summary.heldRoles.set(initialRole, (summary.heldRoles.get(initialRole) || 0) + 1);
        const roleResult = summary.roleWins.get(initialRole) || { games: 0, wins: 0 };
        roleResult.games++;
        if (won) roleResult.wins++;
        summary.roleWins.set(initialRole, roleResult);
      }
      const changedRoles = new Set();
      for (const change of game.playerChanges || []) {
        if (change.seat === player.seat && change.toRole && change.toRole !== initialRole) changedRoles.add(change.toRole);
      }
      changedRoles.forEach((role) => summary.heldRoles.set(role, (summary.heldRoles.get(role) || 0) + 1));
      summary.executions += (game.executions || []).filter((entry) => entry.seat === player.seat).length;
      summary.deaths += deathsOf(game).filter((entry) => entry.seat === player.seat && !entry.fake).length;
      const playedNightNumbers = new Set();
      const awakeNightNumbers = new Set();
      const impairedNightNumbers = new Set();
      for (const phase of nightPhases) {
        const nightNumber = Number(phase.n);
        if (phase.aliveAtStartSeats?.includes(player.seat)) playedNightNumbers.add(nightNumber);
        if ((phase.statusChecks || []).some((check) => check.seat === player.seat)) awakeNightNumbers.add(nightNumber);
        const statusAtStartOrEnd = [...(phase.statusAtStart || []), ...(phase.statusAtEnd || [])]
          .some((status) => status.seat === player.seat && (status.poisoned || status.drunk));
        const statusStartedInNight = (game.statusChanges || []).some((event) =>
          event.seat === player.seat && event.phase === "N" + nightNumber &&
          ["envenenado", "borracho"].includes(event.type) && ["comienzo", "aplicación", "aplicado"].includes(event.event));
        if (statusAtStartOrEnd || statusStartedInNight) impairedNightNumbers.add(nightNumber);
      }
      for (const wake of game.nightWakes || []) {
        if (wake.seat === player.seat) awakeNightNumbers.add(Number(wake.night));
      }
      for (const action of game.nightActions || []) {
        if (action.actor === player.seat && action.night != null) awakeNightNumbers.add(Number(action.night));
      }
      // En la primera noche, los Minions y el Demonio se despiertan para reconocerse.
      const startingTeam = ROLES[initialRole]?.team;
      if (["minion", "demonio"].includes(startingTeam) || initialRole === "lunatic") {
        if (nightPhases.some((phase) => Number(phase.n) === 1 && phase.aliveAtStartSeats?.includes(player.seat))) {
          awakeNightNumbers.add(1);
        }
      }
      summary.nightsPlayed += playedNightNumbers.size;
      summary.nightsAwakened += awakeNightNumbers.size;
      summary.nightsImpaired += impairedNightNumbers.size;
    }
  }

  const players = [...playerRows.values()]
    .map((player) => ({
      ...player,
      colorTeam: player.finalEvilGames > player.finalGoodGames ? "mal" : "bien",
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  const mvps = records.length >= 4
    ? players.filter((player) => player.games === records.length && player.wins === records.length).map((player) => player.name)
    : [];
  const featuredDefinitions = [
    {
      label: "Civil nominó a la Virgen y fue ejecutado",
      count: (game) => (game.dayActions || []).filter((action) =>
        action.step === "virgen" && action.result === "ejecutado" && ROLES[action.targetRole]?.team === "civil").length,
    },
    {
      label: "Diablillo se suicidó",
      count: (game) => deathsOf(game).filter((death) => death.cause === "starpass").length,
    },
    {
      label: "Cazador mató al Demonio",
      count: (game) => deathsOf(game).filter((death) =>
        death.cause === "cazador" && (death.roleType === "demonio" || ROLES[death.role]?.team === "demonio")).length,
    },
    {
      label: "Presencia del Borracho en la partida",
      count: (game) => (game.players || []).some((player) => player.startRole === "borracho") ? 1 : 0,
    },
    {
      label: "Mujer Escarlata se convirtió en Demonio luego de que éste fue ejecutado",
      count: (game) => {
        const demonWasExecuted = deathsOf(game).some((death) =>
          !death.fake && ["ejecucion", "virgen"].includes(death.cause) &&
          (death.roleType === "demonio" || ROLES[death.role]?.team === "demonio"));
        return demonWasExecuted
          ? (game.playerChanges || []).filter((change) =>
            change.fromRole === "mujer" && change.toRole === "diablillo" && change.cause === "mujer").length
          : 0;
      },
    },
    {
      label: "Muertes aparentes del Zombuul",
      count: (game) => deathsOf(game).filter((death) => death.fake && death.role === "zombuul").length,
    },
    {
      label: "Resurrecciones",
      count: (game) => resurrectionsOf(game).length,
    },
    {
      label: "Ejecuciones registradas",
      count: (game) => (game.executions || []).length,
    },
    {
      label: "Ejecución del Santo y subsiguiente victoria del Mal",
      count: (game) => game.winner === "mal"
        ? (game.executions || []).filter((execution) => execution.role === "santo" && execution.effect === "kill").length
        : 0,
    },
    {
      label: "Ataques del Demonio redirigidos por el Alcalde a otro jugador vivo",
      count: (game) => (game.nightActions || []).filter((action) =>
        action.step === "diablillo" && action.slot === "target" && (
          (action.redirected && action.redirectTargetAlive === true) ||
          (action.result === "redirigido" && /^muere\s/i.test(action.detail || ""))
        )).length,
    },
    {
      label: "Demonio ejecutado",
      count: (game) => (game.executions || []).filter((execution) => execution.effect === "kill" &&
        (execution.roleType === "demonio" || ROLES[execution.role]?.team === "demonio")).length,
    },
    {
      label: "Jugador ejecutado del equipo del Mal",
      count: (game) => (game.executions || []).filter((execution) => execution.effect === "kill" && execution.good === false).length,
    },
    {
      label: "Jugador ejecutado del equipo del Bien",
      count: (game) => (game.executions || []).filter((execution) => execution.effect === "kill" && execution.good === true).length,
    },
    {
      label: "Ataques del Demonio que NO causaron muerte (por tener protección)",
      count: (game) => (game.nightActions || []).filter((action) =>
        ["diablillo", "zombuul", "pukka", "shabaloth", "po"].includes(action.step) &&
        (action.step === "pukka" ? action.slot === "prev" : ["target", "p1", "p2", "p3"].includes(action.slot)) &&
        action.result === "no muere" && action.targetAlive === true).length,
    },
    {
      label: "Ataques del Demonio que NO causaron muerte (por atacar a jugador muerto)",
      count: (game) => (game.nightActions || []).filter((action) =>
        ["diablillo", "zombuul", "pukka", "shabaloth", "po"].includes(action.step) &&
        (action.step === "pukka" ? action.slot === "prev" : ["target", "p1", "p2", "p3"].includes(action.slot)) &&
        action.result === "no muere" && (action.targetAlive === false || /objetivo ya estaba muerto/i.test(action.detail || ""))).length,
    },
    {
      label: "Victoria del Bien a través de la habilidad del Alcalde",
      count: (game) => game.winner === "bien" &&
        /Quedaron 3 jugadores vivos al final del día sin ocurrir ninguna ejecución, siendo el Alcalde \(.+\) uno de ellos\./.test(game.reason || "") ? 1 : 0,
    },
  ];
  const featuredEvents = featuredDefinitions.map((definition) => {
    let count = 0;
    let gamesWithEvent = 0;
    records.forEach((game) => {
      const gameCount = definition.count(game);
      count += gameCount;
      if (gameCount > 0) gamesWithEvent++;
    });
    return {
      label: definition.label,
      count,
      gamesWithEvent,
      percentGames: pct(gamesWithEvent, records.length),
    };
  }).filter((event) => !["Muertes aparentes del Zombuul", "Resurrecciones"].includes(event.label) || event.count > 0)
    .sort((a, b) => b.count - a.count || b.gamesWithEvent - a.gamesWithEvent || a.label.localeCompare(b.label, "es"));
  return {
    totalGames: records.length,
    goodWins,
    evilWins,
    averageForasterosPerGame: records.length
      ? (roleTypeCounts.get("forastero") || 0) / records.length
      : null,
    rolePresence: [...roleGames.entries()].map(([role, games]) => ({ role, games }))
      .sort((a, b) => b.games - a.games || roleName(a.role).localeCompare(roleName(b.role), "es")),
    absentRoles: [...playedScriptRoles].filter((role) => !everAppearedRoles.has(role))
      .sort((a, b) => TEAM_ORDER.indexOf(ROLES[a]?.team) - TEAM_ORDER.indexOf(ROLES[b]?.team) || roleName(a).localeCompare(roleName(b), "es")),
    roleTypeCounts: [...roleTypeCounts.entries()].map(([team, count]) => ({ team, count })),
    players,
    mvps,
    mvpEligible: records.length >= 4,
    featuredEvents,
  };
}

const cleanPdfText = (text) => String(text || "")
  .replace(/[\u2010-\u2015]/g, "-").replace(/[\u2022\u00b7]/g, "-").replace(/\s+/g, " ").trim();

function wrap(text, max) {
  const words = cleanPdfText(text).split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!word) continue;
    if (line && (line + " " + word).length > max) {
      lines.push(line);
      line = word;
    } else line = line ? line + " " + word : word;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

const cp1252 = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87],
  [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c], [0x017d, 0x8e], [0x2018, 0x91],
  [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x02dc, 0x98],
  [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b], [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);
function pdfHex(text) {
  const bytes = [];
  for (const char of String(text)) {
    const code = char.codePointAt(0);
    bytes.push(cp1252.get(code) || (code <= 0xff ? code : 0x3f));
  }
  return "<" + bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase() + ">";
}

const pdfColor = (value) => {
  let rgb;
  const hex = /^#([0-9a-f]{6})$/i.exec(String(value));
  if (hex) {
    const packed = Number.parseInt(hex[1], 16);
    rgb = [(packed >> 16) & 255, (packed >> 8) & 255, packed & 255].map((n) => n / 255);
  } else {
    rgb = String(value).match(/\d+/g)?.slice(0, 3).map((n) => Math.max(0, Math.min(255, Number(n) || 0)) / 255) || [0, 0, 0];
  }
  return rgb.map((n) => n.toFixed(3)).join(" ");
};
const drawRect = (page, x, y, width, height, fill) => {
  page.push({ raw: pdfColor(fill) + " rg " + x + " " + y + " " + width + " " + height + " re f" });
};
const drawGoldMedal = (page, x, baseline) => {
  // Medalla vectorial para que se vea también con las fuentes PDF estándar.
  page.push({ raw: "0.72 0.16 0.16 rg " + (x + 1) + " " + (baseline - 6) + " m " + (x + 5) + " " + (baseline - 6) + " l " + (x + 4) + " " + (baseline + 1) + " l " + (x + 1) + " " + (baseline + 1) + " l h f" });
  page.push({ raw: "0.15 0.32 0.62 rg " + (x + 5) + " " + (baseline - 6) + " m " + (x + 9) + " " + (baseline - 6) + " l " + (x + 8) + " " + (baseline + 1) + " l " + (x + 5) + " " + (baseline + 1) + " l h f" });
  const cx = x + 5;
  const cy = baseline + 3;
  const radius = 4.5;
  const curve = radius * 0.5522847498;
  page.push({ raw: "0.965 0.765 0.267 rg 0.45 0.31 0.08 RG 0.7 w " +
    (cx + radius) + " " + cy + " m " +
    (cx + radius) + " " + (cy + curve) + " " + (cx + curve) + " " + (cy + radius) + " " + cx + " " + (cy + radius) + " c " +
    (cx - curve) + " " + (cy + radius) + " " + (cx - radius) + " " + (cy + curve) + " " + (cx - radius) + " " + cy + " c " +
    (cx - radius) + " " + (cy - curve) + " " + (cx - curve) + " " + (cy - radius) + " " + cx + " " + (cy - radius) + " c " +
    (cx + curve) + " " + (cy - radius) + " " + (cx + radius) + " " + (cy - curve) + " " + (cx + radius) + " " + cy + " c B" });
  page.push({ raw: "1 0.9 0.58 rg " + cx + " " + cy + " 1.1 1.1 re f" });
};
const addTextAt = (page, text, x, y, options = {}) => {
  const size = options.size || 9;
  const width = cleanPdfText(text).length * size * 0.52;
  const startX = options.align === "right" ? x - width : options.align === "center" ? x - width / 2 : x;
  const color = pdfColor(options.color || "#1F2937");
  page.push({ raw: color + " rg BT /" + (options.bold ? "F2" : "F1") + " " + size + " Tf 1 0 0 1 " + startX.toFixed(2) + " " + y.toFixed(2) + " Tm " + pdfHex(text) + " Tj ET" });
};
const drawPiePercentLabels = (page, centerX, centerY, radius, values) => {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (!total) return;
  let angle = -Math.PI / 2;
  values.forEach((value) => {
    if (value <= 0) return;
    const portion = Math.PI * 2 * value / total;
    if (portion >= 0.25) {
      const middle = angle + portion / 2;
      const labelX = centerX + Math.cos(middle) * radius * 0.58;
      const labelY = centerY + Math.sin(middle) * radius * 0.58;
      const label = Math.round(value * 100 / total) + "%";
      addTextAt(page, label, labelX - label.length * 3.7, labelY - 3, { size: 8, bold: true, color: "#FFFFFF" });
    }
    angle += portion;
  });
};
const drawPie = (page, centerX, centerY, radius, values, colors) => {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0);
  if (!total) {
    const fill = "#D1D5DB";
    const k = 0.5522847498 * radius;
    page.push({ raw: pdfColor(fill) + " rg " + centerX + " " + centerY + " m " +
      (centerX + radius) + " " + centerY + " " + (centerX + radius) + " " + (centerY + k) + " " + centerX + " " + (centerY + radius) + " c " +
      (centerX - k) + " " + (centerY + radius) + " " + (centerX - radius) + " " + (centerY + k) + " " + (centerX - radius) + " " + centerY + " c " +
      (centerX - radius) + " " + (centerY - k) + " " + (centerX - k) + " " + (centerY - radius) + " " + centerX + " " + (centerY - radius) + " c " +
      (centerX + k) + " " + (centerY - radius) + " " + (centerX + radius) + " " + (centerY - k) + " " + centerX + " " + centerY + " c h f" });
    return;
  }
  let angle = -Math.PI / 2;
  values.forEach((value, index) => {
    if (value <= 0) return;
    const end = angle + Math.PI * 2 * value / total;
    const segments = Math.max(1, Math.ceil((end - angle) / (Math.PI / 2)));
    const delta = (end - angle) / segments;
    let commands = pdfColor(colors[index]) + " rg " + centerX + " " + centerY + " m ";
    let px = centerX + radius * Math.cos(angle);
    let py = centerY + radius * Math.sin(angle);
    commands += px.toFixed(2) + " " + py.toFixed(2) + " l ";
    for (let segment = 0; segment < segments; segment++) {
      const a0 = angle + delta * segment;
      const a1 = a0 + delta;
      const factor = 4 / 3 * Math.tan(delta / 4) * radius;
      const x1 = centerX + radius * Math.cos(a0);
      const y1 = centerY + radius * Math.sin(a0);
      const x2 = centerX + radius * Math.cos(a1);
      const y2 = centerY + radius * Math.sin(a1);
      const c1x = x1 - factor * Math.sin(a0);
      const c1y = y1 + factor * Math.cos(a0);
      const c2x = x2 + factor * Math.sin(a1);
      const c2y = y2 - factor * Math.cos(a1);
      commands += c1x.toFixed(2) + " " + c1y.toFixed(2) + " " + c2x.toFixed(2) + " " + c2y.toFixed(2) + " " + x2.toFixed(2) + " " + y2.toFixed(2) + " c ";
    }
    commands += "h f";
    page.push({ raw: commands });
    angle = end;
  });
};

function buildPdf(pages) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalogId = add("");
  const pagesId = add("");
  const regularFontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const boldFontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds = [];
  pages.forEach((page) => {
    const commands = page.map((line) => {
      if (line.raw) return line.raw;
      const fontId = line.bold ? "F2" : "F1";
      return pdfColor(line.color || "#1F2937") + " rg BT /" + fontId + " " + (line.size || 9) + " Tf 1 0 0 1 " + (line.x ?? 48).toFixed(2) + " " + line.y.toFixed(2) + " Tm " + pdfHex(line.text) + " Tj ET";
    }).join("\n");
    const streamId = add("<< /Length " + commands.length + " >>\nstream\n" + commands + "\nendstream");
    pageIds.push(add("<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 " + regularFontId + " 0 R /F2 " + boldFontId + " 0 R >> >> /Contents " + streamId + " 0 R >>"));
  });
  objects[catalogId - 1] = "<< /Type /Catalog /Pages " + pagesId + " 0 R >>";
  objects[pagesId - 1] = "<< /Type /Pages /Kids [" + pageIds.map((id) => id + " 0 R").join(" ") + "] /Count " + pageIds.length + " >>";
  // Mantener el archivo ASCII evita que offsets del xref dependan de bytes UTF-8 multibyte.
  let output = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(output.length);
    output += (i + 1) + " 0 obj\n" + objects[i] + "\nendobj\n";
  }
  const xref = output.length;
  output += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) output += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  output += "trailer\n<< /Size " + (objects.length + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return new TextEncoder().encode(output);
}

/** PDF de resumen global y estadísticas por nombre de jugador. */
export function createHistoryPdf(records = [], generatedAt = Date.now()) {
  const summary = aggregateHistory(records);
  const pages = [];
  let page = [];
  let y = 790;
  let firstPage = true;
  const newPage = () => {
    page = [];
    pages.push(page);
    if (firstPage) {
      drawRect(page, 0, 772, 595, 70, "#1F2937");
      addTextAt(page, "ESTADÍSTICAS", 48, 795, { size: 18, bold: true, color: "#FFFFFF" });
      addTextAt(page, "Generado: " + new Date(generatedAt).toLocaleString("es-AR", { hourCycle: "h23" }), 547, 818, { size: 8, color: "#FFFFFF", align: "right" });
      y = 745;
      firstPage = false;
    } else {
      drawRect(page, 0, 794, 595, 48, "#1F2937");
      addTextAt(page, "ESTADÍSTICAS · CONTINUACIÓN", 48, 812, { size: 12, bold: true, color: "#FFFFFF" });
      y = 770;
    }
  };
  const section = (label, color = "#374151") => {
    y -= 14;
    drawRect(page, 48, y + 17, 499, 0.7, "#E5E7EB");
    drawRect(page, 48, y - 4, 4, 17, color);
    add(label, { size: 12, bold: true, gap: 9, x: 60 });
  };
  const add = (text, options = {}) => {
    const size = options.size || 9;
    const max = Math.max(35, Math.floor(500 / (size * 0.52)));
    for (const part of wrap(text, max)) {
      if (y < 52) newPage();
      const width = part.length * size * 0.52;
      const x = options.x ?? 48;
      page.push({ text: part, size, bold: !!options.bold, color: options.color, x: options.align === "right" ? x - width : x, y });
      y -= size * 1.42;
    }
    y -= options.gap == null ? 4 : options.gap;
  };
  newPage();
  drawRect(page, 48, y - 3, 4, 17, "#6F70FF");
  add("Resumen general", { size: 12, bold: true, gap: 5, x: 60 });
  const cardY = y - 38;
  const cardW = 156;
  const cards = [
    { x: 48, title: "PARTIDAS JUGADAS", value: String(summary.totalGames), fill: "#EEF2FF", ink: "#3730A3" },
    { x: 216, title: "VICTORIAS DEL BIEN", value: summary.goodWins + " (" + pct(summary.goodWins, summary.totalGames) + ")", fill: "#E8EEFF", ink: TEAM_COLORS.bien },
    { x: 384, title: "VICTORIAS DEL MAL", value: summary.evilWins + " (" + pct(summary.evilWins, summary.totalGames) + ")", fill: "#FCE9E6", ink: TEAM_COLORS.mal },
  ];
  cards.forEach((card) => {
    drawRect(page, card.x, cardY, cardW, 48, card.fill);
    drawRect(page, card.x, cardY, 4, 48, card.ink);
    addTextAt(page, card.title, card.x + 12, cardY + 32, { size: 8, bold: true, color: "#4B5563" });
    addTextAt(page, card.value, card.x + 12, cardY + 13, { size: 12, bold: true, color: card.ink });
  });
  y = cardY - 18;
  section("Distribución de resultados y roles", "#6F70FF");
  addTextAt(page, "Victorias por equipo", 56, y - 4, { size: 9, bold: true });
  addTextAt(page, "Roles iniciales por categoría", 310, y - 4, { size: 9, bold: true });
  const chartY = y - 58;
  drawPie(page, 112, chartY, 43, [summary.goodWins, summary.evilWins], [TEAM_COLORS.bien, TEAM_COLORS.mal]);
  drawPiePercentLabels(page, 112, chartY, 43, [summary.goodWins, summary.evilWins]);
  const victoryLegend = [
    { label: "Bien: " + summary.goodWins, color: TEAM_COLORS.bien },
    { label: "Mal: " + summary.evilWins, color: TEAM_COLORS.mal },
  ];
  victoryLegend.forEach((item, index) => {
    const itemY = chartY + 12 - index * 20;
    drawRect(page, 178, itemY - 2, 9, 9, item.color);
    addTextAt(page, item.label + " (" + pct(index === 0 ? summary.goodWins : summary.evilWins, summary.goodWins + summary.evilWins) + ")", 194, itemY, { size: 9, bold: true, color: item.color });
  });
  const typeCounts = summary.roleTypeCounts.map((entry) => entry.count);
  drawPie(page, 365, chartY, 43, typeCounts, summary.roleTypeCounts.map((entry) => TEAM_COLORS[entry.team]));
  drawPiePercentLabels(page, 365, chartY, 43, typeCounts);
  summary.roleTypeCounts.forEach((entry, index) => {
    const itemY = chartY + 24 - index * 15;
    drawRect(page, 423, itemY - 2, 8, 8, TEAM_COLORS[entry.team]);
    const totalRoles = typeCounts.reduce((sum, value) => sum + value, 0);
    addTextAt(page, TEAMS[entry.team].plural + ": " + entry.count + " (" + pct(entry.count, totalRoles) + ")", 437, itemY, { size: 9, bold: true, color: "#1F2937" });
  });
  const averageForasterosY = chartY - 116;
  const averageForasterosWidth = 250;
  const averageForasterosX = (48 + 547 - averageForasterosWidth) / 2;
  drawRect(page, averageForasterosX, averageForasterosY, averageForasterosWidth, 44, "#EAF5FC");
  drawRect(page, averageForasterosX, averageForasterosY, 4, 44, TEAM_COLORS.forastero);
  addTextAt(page, "Forasteros promedio por partida", averageForasterosX + averageForasterosWidth / 2, averageForasterosY + 28, { size: 9, bold: true, color: "#1F2937", align: "center" });
  const averageForasteros = summary.averageForasterosPerGame == null
    ? "—"
    : summary.averageForasterosPerGame.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  addTextAt(page, averageForasteros, averageForasterosX + averageForasterosWidth / 2, averageForasterosY + 9, { size: 11, bold: true, color: "#1F5F8B", align: "center" });
  y = averageForasterosY - 18;
  newPage();
  section("Roles más presentes", "#6F70FF");
  const drawRoleTableHeader = () => {
    drawRect(page, 48, y - 8, 499, 19, "#E5E7EB");
    addTextAt(page, "#", 57, y - 1, { size: 8, bold: true, color: "#374151" });
    addTextAt(page, "ROL", 96, y - 1, { size: 8, bold: true, color: "#374151" });
    addTextAt(page, "PARTIDAS", 398, y - 1, { size: 8, bold: true, color: "#374151" });
    addTextAt(page, "% PARTIDAS", 474, y - 1, { size: 8, bold: true, color: "#374151" });
    y -= 23;
  };
  if (!summary.rolePresence.length) {
    add("Sin datos de roles.", { x: 60 });
  } else {
    drawRoleTableHeader();
    summary.rolePresence.forEach((item, index) => {
      if (y < 65) {
        newPage();
        section("Roles más presentes · continuación", "#6F70FF");
        drawRoleTableHeader();
      }
      if (index % 2 === 1) drawRect(page, 48, y - 7, 499, 16, "#F9FAFB");
      const color = TEAM_COLORS[ROLES[item.role]?.team] || "#6B7280";
      drawRect(page, 96, y - 2, 5, 8, color);
      addTextAt(page, String(index + 1), 57, y, { size: 8, color: "#6B7280" });
      addTextAt(page, roleName(item.role), 108, y, { size: 8, color: "#1F2937" });
      addTextAt(page, String(item.games), 421, y, { size: 8, color: "#1F2937", align: "right" });
      addTextAt(page, pct(item.games, summary.totalGames), 532, y, { size: 8, color: "#1F2937", align: "right" });
      y -= 17;
    });
  }

  const absentRowsPerColumn = 24;
  const absentRowsNeeded = Math.ceil(summary.absentRoles.length / 2);
  if (summary.absentRoles.length && y - 70 - absentRowsNeeded * 16 < 65) newPage();
  y -= 12;
  section("Roles ausentes", "#6B7280");
  add("Roles de los scripts jugados que no estuvieron presentes en ninguna partida.", { size: 8, gap: 8, x: 60 });
  if (!summary.absentRoles.length) {
    add("Todos los roles de los scripts jugados aparecieron al menos una vez.", { x: 60 });
  } else {
    for (let start = 0; start < summary.absentRoles.length; start += absentRowsPerColumn * 2) {
      if (start > 0) {
        newPage();
        section("Roles ausentes · continuación", "#6B7280");
      }
      const batch = summary.absentRoles.slice(start, start + absentRowsPerColumn * 2);
      const listStartY = y;
      batch.forEach((role, index) => {
        const column = Math.floor(index / absentRowsPerColumn);
        const row = index % absentRowsPerColumn;
        const x = 60 + column * 245;
        const rowY = listStartY - row * 16;
        const color = TEAM_COLORS[ROLES[role]?.team] || "#6B7280";
        drawRect(page, x, rowY - 2, 5, 8, color);
        addTextAt(page, roleName(role), x + 12, rowY, { size: 8, color: "#1F2937" });
      });
      y = listStartY - Math.ceil(batch.length / 2) * 16 - 8;
    }
  }

  newPage();
  section("Eventos destacados", "#F4B942");
  const drawEventsTableHeader = () => {
    drawRect(page, 48, y - 8, 499, 19, "#FCEEC8");
    addTextAt(page, "EVENTO", 58, y - 1, { size: 8, bold: true, color: "#374151" });
    addTextAt(page, "CANTIDAD", 360, y - 1, { size: 8, bold: true, color: "#374151", align: "right" });
    addTextAt(page, "PARTIDAS DISTINTAS", 430, y - 1, { size: 8, bold: true, color: "#374151", align: "center" });
    addTextAt(page, "%", 532, y - 1, { size: 8, bold: true, color: "#374151", align: "right" });
    y -= 23;
  };
  drawEventsTableHeader();
  summary.featuredEvents.forEach((event, index) => {
    if (y < 65) {
      newPage();
      section("Eventos destacados · continuación", "#F4B942");
      drawEventsTableHeader();
    }
    if (index % 2 === 1) drawRect(page, 48, y - 7, 499, 16, "#FFFBF0");
    drawRect(page, 59, y - 2, 5, 8, event.count ? "#F4B942" : "#D1D5DB");
    addTextAt(page, event.label, 71, y, { size: 8, color: "#1F2937" });
    addTextAt(page, String(event.count), 360, y, { size: 8, color: "#1F2937", align: "right" });
    addTextAt(page, String(event.gamesWithEvent), 453, y, { size: 8, color: "#1F2937", align: "right" });
    addTextAt(page, event.percentGames, 532, y, { size: 8, color: "#1F2937", align: "right" });
    y -= 17;
  });

  if (y < 155) newPage();
  section("MVPs de la jornada", "#F4B942");
  if (!summary.mvpEligible) {
    add("No hay MVPs porque se jugaron menos de 4 partidas.", { gap: 12, x: 60 });
  } else if (!summary.mvps.length) {
    add("No hubo jugadores que participaran y ganaran todas las partidas incluidas.", { gap: 12, x: 60 });
  } else {
    summary.mvps.forEach((name) => {
      if (y < 52) newPage();
      drawGoldMedal(page, 61, y);
      add(name + " — jugó y ganó las " + summary.totalGames + " partidas.", { x: 76, color: "#166534" });
    });
    y -= 8;
  }

  if (summary.players.length) newPage();
  section("Estadísticas por jugador", "#374151");
  if (!summary.players.length) add("Sin jugadores en las partidas incluidas.");
  summary.players.forEach((player, playerIndex) => {
    const initial = countBy([...player.initialRoles.entries()].flatMap(([role, count]) => Array(count).fill(role)));
    const held = countBy([...player.heldRoles.entries()].flatMap(([role, count]) => Array(count).fill(role)));
    const profileHeight = 190 + (initial.length + held.length) * 12;
    if (y < profileHeight + 40) {
      newPage();
    }
    const playerColor = TEAM_COLORS[player.colorTeam] || "#6B7280";
    const top = y + 4;
    const bottom = top - profileHeight;
    const headerFill = player.colorTeam === "mal" ? "#FCE9E6" : "#EEF2FF";
    drawRect(page, 48, bottom, 499, profileHeight, "#F9FAFB");
    drawRect(page, 48, top - 25, 499, 25, headerFill);
    drawRect(page, 48, bottom, 4, profileHeight, playerColor);
    addTextAt(page, player.name, 61, top - 17, { size: 12, bold: true, color: "#1F2937" });

    const stats = [
      ["PARTIDAS", String(player.games)],
      ["VICTORIAS", String(player.wins) + " (" + pct(player.wins, player.games) + ")"],
      ["VIVO", String(player.alive) + " (" + pct(player.alive, player.games) + ")"],
      ["EJECUCIONES", String(player.executions)],
      ["MUERTES", String(player.deaths)],
    ];
    const statWidth = 91;
    stats.forEach(([label, value], index) => {
      const x = 58 + index * 96;
      const statTop = top - 32;
      drawRect(page, x, statTop - 34, statWidth, 34, "#FFFFFF");
      addTextAt(page, label, x + 5, statTop - 12, { size: 8, bold: true, color: "#6B7280" });
      addTextAt(page, value, x + 5, statTop - 27, { size: 9, bold: true, color: index === 1 ? playerColor : "#1F2937" });
    });

    const nightStats = [
      ["NOCHES JUGADAS", String(player.nightsPlayed)],
      ["NOCHES QUE SE DESPERTÓ", String(player.nightsAwakened)],
      ["NOCHES ENVENENADO / BORRACHO", String(player.nightsImpaired)],
    ];
    nightStats.forEach(([label, value], index) => {
      const x = 58 + index * 160;
      const statTop = top - 74;
      drawRect(page, x, statTop - 34, 155, 34, "#FFFFFF");
      addTextAt(page, label, x + 5, statTop - 12, { size: 8, bold: true, color: "#6B7280" });
      addTextAt(page, value, x + 5, statTop - 27, { size: 9, bold: true, color: index === 2 ? "#D4513E" : "#1F2937" });
    });

    let rowY = top - 124;
    addTextAt(page, "Roles iniciales", 60, rowY, { size: 9, bold: true, color: "#374151" });
    rowY -= 13;
    drawRect(page, 58, rowY - 5, 479, 15, "#E5E7EB");
    addTextAt(page, "ROL", 64, rowY, { size: 8, bold: true, color: "#4B5563" });
    addTextAt(page, "VECES", 366, rowY, { size: 8, bold: true, color: "#4B5563", align: "right" });
    addTextAt(page, "% PART.", 440, rowY, { size: 8, bold: true, color: "#4B5563", align: "right" });
    addTextAt(page, "VICTORIAS", 530, rowY, { size: 8, bold: true, color: "#4B5563", align: "right" });
    rowY -= 16;
    initial.forEach(([role, count], index) => {
      if (index % 2 === 1) drawRect(page, 58, rowY - 4, 479, 12, "#FFFFFF");
      drawRect(page, 64, rowY - 2, 5, 8, TEAM_COLORS[ROLES[role]?.team] || "#6B7280");
      addTextAt(page, roleName(role), 76, rowY, { size: 8, color: "#1F2937" });
      addTextAt(page, String(count), 366, rowY, { size: 8, color: "#1F2937", align: "right" });
      addTextAt(page, pct(count, player.games), 440, rowY, { size: 8, color: "#1F2937", align: "right" });
      const result = player.roleWins.get(role) || { wins: 0, games: count };
      addTextAt(page, result.wins + "/" + result.games + " (" + pct(result.wins, result.games) + ")", 530, rowY, { size: 8, color: "#1F2937", align: "right" });
      rowY -= 12;
    });

    rowY -= 5;
    addTextAt(page, "Roles que tuvo en algún momento", 60, rowY, { size: 9, bold: true, color: "#374151" });
    rowY -= 13;
    drawRect(page, 58, rowY - 5, 479, 15, "#E5E7EB");
    addTextAt(page, "ROL", 64, rowY, { size: 8, bold: true, color: "#4B5563" });
    addTextAt(page, "PARTIDAS", 440, rowY, { size: 8, bold: true, color: "#4B5563", align: "right" });
    addTextAt(page, "% PART.", 530, rowY, { size: 8, bold: true, color: "#4B5563", align: "right" });
    rowY -= 16;
    held.forEach(([role, count], index) => {
      if (index % 2 === 1) drawRect(page, 58, rowY - 4, 479, 12, "#FFFFFF");
      drawRect(page, 64, rowY - 2, 5, 8, TEAM_COLORS[ROLES[role]?.team] || "#6B7280");
      addTextAt(page, roleName(role), 76, rowY, { size: 8, color: "#1F2937" });
      addTextAt(page, String(count), 440, rowY, { size: 8, color: "#1F2937", align: "right" });
      addTextAt(page, pct(count, player.games), 530, rowY, { size: 8, color: "#1F2937", align: "right" });
      rowY -= 12;
    });

    if (playerIndex < summary.players.length - 1) y = bottom - 12;
  });
  return buildPdf(pages);
}
