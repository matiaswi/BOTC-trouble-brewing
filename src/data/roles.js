// Roles de Trouble Brewing y Bad Moon Rising.
import { BMR_ROLES } from "./rolesBMR.js";

export const TEAM_COLORS = {
  civil: "rgb(113, 113, 255)",
  forastero: "rgb(162, 207, 240)",
  minion: "rgb(243, 116, 90)",
  demonio: "rgb(243, 58, 21)",
};

TEAM_COLORS.bien = TEAM_COLORS.civil;
TEAM_COLORS.mal = TEAM_COLORS.minion;

export const TEAMS = {
  civil: {
    label: "Civil",
    plural: "Civiles",
    good: true,
    color: TEAM_COLORS.civil,
  },
  forastero: {
    label: "Forastero",
    plural: "Forasteros",
    good: true,
    color: TEAM_COLORS.forastero,
  },
  minion: {
    label: "Minion",
    plural: "Minions",
    good: false,
    color: TEAM_COLORS.minion,
  },
  demonio: {
    label: "Demonio",
    plural: "Demonios",
    good: false,
    color: TEAM_COLORS.demonio,
  },
};

export const TEAM_ORDER = ["civil", "forastero", "minion", "demonio"];

export const ROLES = {
  // ---------- CIVILES ----------
  chef: {
    name: "Chef",
    team: "civil",
    icon: "👨‍🍳",
    ability: "La primera noche, se le informa cuántos pares de jugadores del equipo del Mal hay sentados juntos. Un par consiste en 2 jugadores, y a la vez un jugador puede formar parte de más de un par. (Por ejemplo: 2 jugadores del equipo del Mal sentados uno al lado del otro, formarían un solo par. Pero 3 jugadores del equipo del Mal sentados uno al lado del otro, formarían dos pares).",
  },
  investigador: {
    name: "Investigador",
    team: "civil",
    icon: "🔎",
    ability: "La primera noche se le señalarán 2 jugadores y un determinado rol de MINION. Uno de esos 2 jugadores señalados tendrá ese rol de MINION.",
  },
  lavandera: {
    name: "Lavandera",
    team: "civil",
    icon: "🧺",
    ability: "La primera noche se le señalarán 2 jugadores y un determinado rol de CIVIL. Uno de esos 2 jugadores señalados tendrá ese rol de CIVIL.",
  },
  bibliotecario: {
    name: "Bibliotecario",
    team: "civil",
    icon: "📚",
    ability: "La primera noche se le señalarán 2 jugadores y un determinado rol de FORASTERO. Uno de esos 2 jugadores señalados tendrá ese rol de FORASTERO. Si no hay ningún FORASTERO en juego (o ningún jugador se registra como tal), al Bibliotecario se le indicará 0.",
  },
  empatica: {
    name: "Empática",
    team: "civil",
    icon: "💞",
    ability: "Cada noche, se le informa qué cantidad de sus vecinos vivos son del equipo del Mal. Se considera vecinos vivos a las primeras personas vivas que se encuentran tanto a la izquierda como la derecha del jugador. (La Empática actúa después que el Demonio ataca por la noche, por lo que su información obtenida es precisa luego del amanecer).",
  },
  adivina: {
    name: "Adivina",
    team: "civil",
    icon: "🔮",
    ability: "Cada noche, elige a dos jugadores. Se le informará si al menos uno de ellos es el DEMONIO. (La Adivina NO puede elegirse a sí misma). Hay un jugador del equipo del Bien (designado por el Moderador al inicio de la partida y distinto de la Adivina) que aparece como un falso positivo para la Adivina. Este jugador falso positivo será fijo durante toda la partida.",
  },
  sepulturero: {
    name: "Sepulturero",
    team: "civil",
    icon: "⚰️",
    ability: "Si un jugador muere durante el día por ejecución, a la noche siguiente se le informa al Sepulturero qué rol tenía ese jugador ejecutado.",
  },
  alcalde: {
    name: "Alcalde",
    team: "civil",
    icon: "🎩",
    ability: "Si al final del día quedan únicamente 3 jugadores vivos (siendo el Alcalde uno de ellos) y si no ocurrió ninguna ejecución durante ese día, entonces la partida termina inmediatamente y el equipo del Alcalde gana. Si el Alcalde muere de noche, el Moderador podría elegir redirigir el ataque y que otro jugador muera en su lugar (y el Alcalde permanecería vivo).",
  },
  monje: {
    name: "Monje",
    team: "civil",
    icon: "✝️",
    ability: "Cada noche (salvo la 1er noche) elige a un jugador para proteger del DEMONIO. Si esa noche el jugador elegido es atacado por el DEMONIO, entonces el ataque queda sin ningún tipo de efecto y el jugador sobrevive. El Monje NO puede elegir protegerse a sí mismo.",
  },
  cazador: {
    name: "Cazador",
    team: "civil",
    icon: "🏹",
    ability: "Una vez por partida, durante la fase de día, puede intentar matar al Demonio públicamente. Para ello, en cualquier momento del día, puede proclamar que es el Cazador, que quiere usar su habilidad especial y señalar al jugador sospechado de ser el Demonio. Si el jugador señalado es el Demonio, entonces muere inmediatamente.",
  },
  criador: {
    name: "Criador de Cuervos",
    team: "civil",
    icon: "🐦",
    ability: "Si muere durante la noche, esa misma noche el Criador de Cuervos se despierta y elige a un jugador: se le informará el rol de esa persona.",
  },
  soldado: {
    name: "Soldado",
    team: "civil",
    icon: "🛡️",
    ability: "Está protegido del ataque del DEMONIO durante la noche.",
  },
  virgen: {
    name: "Virgen",
    team: "civil",
    icon: "🙏",
    ability: "La primera vez en la partida que la Virgen es nominada, si la persona que la nomina es un CIVIL entonces ese CIVIL es ejecutado inmediatamente y muere (sin votación), mientras que a la Virgen no le sucederá nada. Dado que sólo puede haber una ejecución por día, ese día termina inmediatamente y se pasa a la fase noche.",
  },

  // ---------- FORASTEROS ----------
  borracho: {
    name: "Borracho",
    team: "forastero",
    icon: "🍺",
    ability: "El Borracho cree que es un determinado rol de CIVIL, pero en realidad es el Borracho (es decir, es un FORASTERO) y no tiene habilidad. (El rol que el Borracho cree tener NO estará en juego y tampoco podrá ser mostrado al DEMONIO como posible bluff).",
  },
  buchon: {
    name: "Buchón",
    team: "forastero",
    icon: "🗣️",
    ability: "La presencia del Buchón en la partida hace que, durante la primera noche, a cada MINION se le informen 3 roles del equipo del Bien (CIVILES o FORASTEROS) que no están en juego.",
  },
  mayordomo: {
    name: "Mayordomo",
    team: "forastero",
    icon: "🛎️",
    ability: `Cada noche deberá elegir a un jugador (distinto de sí mismo), que será su Amo. Durante el día siguiente, en cada una de las votaciones, el Mayordomo podrá levantar la mano para votar únicamente en estos 2 casos:
- Si su Amo ya votó positivamente: es decir, si el voto del Amo fue computado.
- Si su Amo aún no votó pero tiene la mano levantada. Si el Amo tiene la mano levantada pero en un determinado momento la baja, el Mayordomo deberá inmediatamente bajar también la mano.
El Mayordomo nunca está obligado a votar, pero depende de su Amo para poder hacerlo.
(La habilidad del Mayordomo continúa funcionando incluso si el jugador está borracho o envenenado).`,
  },
  recluso: {
    name: "Recluso",
    team: "forastero",
    icon: "🕯️",
    ability: "Podría registrarse ante la habilidad de otro personaje como un MINION o como un DEMONIO, incluso si está muerto.",
  },
  santo: {
    name: "Santo",
    team: "forastero",
    icon: "😇",
    ability: "Si es ejecutado durante el día, el equipo del Bien pierde inmediatamente.",
  },

  // ---------- MINIONS ----------
  baron: {
    name: "Barón",
    team: "minion",
    icon: "⚔️",
    ability: "[+2 FORASTEROS]",
  },
  envenenador: {
    name: "Envenenador",
    team: "minion",
    icon: "🧪",
    ability: "Cada noche elije a un jugador para envenenar. Ese jugador permanecerá envenenado durante toda esa noche y el día siguiente.",
  },
  espia: {
    name: "Espía",
    team: "minion",
    icon: "🕵️",
    ability: "Cada noche observa el tablero completo, con los roles de todos los jugadores y sus estados (borrachos, envenenados, etc). El Espía podría registrarse ante la habilidad de otro personaje como un CIVIL o como un FORASTERO, incluso si está muerto.",
  },
  mujer: {
    name: "Mujer Escarlata",
    team: "minion",
    icon: "💋",
    ability: "Si hay 5 o más jugadores vivos (sin contar a los Viajantes) y el DEMONIO muere (es decir, si quedan 4 o más jugadores vivos después de que muere el DEMONIO) entonces la Mujer Escarlata se convierte inmediatamente en el nuevo DEMONIO (mismo rol que el recién muerto), y la partida continúa.",
  },

  // ---------- DEMONIO ----------
  diablillo: {
    name: "Diablillo",
    team: "demonio",
    icon: "😈",
    ability: "Cada noche (salvo la 1er noche) elige a un jugador: ese jugador muere inmediatamente. Si el Diablillo se mata a sí mismo de esta manera, inmediatamente un MINION al azar se convierte en el nuevo Diablillo (el MINION perderá su rol de MINION y tomará rol de Diablillo).",
  },
  ...BMR_ROLES,
};

export const ROLE_IDS = Object.keys(ROLES);

export const rolesOfTeam = (team) => ROLE_IDS.filter((id) => ROLES[id].team === team);

/** Tabla de distribución de Reglas.pdf. */
const TABLE = {
  5: [3, 0, 1, 1],
  6: [3, 1, 1, 1],
  7: [5, 0, 1, 1],
  8: [5, 1, 1, 1],
  9: [5, 2, 1, 1],
  10: [7, 0, 2, 1],
  11: [7, 1, 2, 1],
  12: [7, 2, 2, 1],
  13: [9, 0, 3, 1],
  14: [9, 1, 3, 1],
  15: [9, 2, 3, 1],
};

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 20;

/** Cantidades esperadas por equipo. Con Barón: +2 forasteros, −2 civiles. */
export function distribution(count, withBaron = false, godfatherShift = 0) {
  if (count < MIN_PLAYERS) return null;
  let row = TABLE[Math.min(count, 15)];
  let [civil, forastero, minion, demonio] = row;
  if (count > 15) civil += count - 15; // fuera de tabla: los extra van como civiles
  const outsiderShift = (withBaron ? 2 : 0) + Math.max(-forastero - (withBaron ? 2 : 0), godfatherShift);
  civil -= outsiderShift;
  forastero += outsiderShift;
  return { civil, forastero, minion, demonio };
}

/** El Padrino permite sumar o restar un Forastero en la bolsa. */
export function distributionsFor(count, bag = []) {
  const baron = bag.includes("baron");
  if (!bag.includes("godfather")) return [distribution(count, baron)];
  return [-1, 1].map((shift) => distribution(count, baron, shift))
    .filter((candidate) => candidate.civil >= 0 && candidate.forastero >= 0);
}

/** Cantidad de Forasteros con la elección del Padrino, con mínimo cero. */
export function godfatherDistribution(count, shift) {
  return distribution(count, false, shift === -1 ? -1 : shift === 1 ? 1 : 0);
}
