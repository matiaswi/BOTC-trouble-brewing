// Roles de Roles.pdf (Trouble Brewing, versión del grupo). No hay roles extra.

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
    ability:
      "1ª noche: sabe cuántos pares de jugadores del Mal están sentados juntos (3 malos seguidos = 2 pares).",
  },
  investigador: {
    name: "Investigador",
    team: "civil",
    icon: "🔎",
    ability: "1ª noche: se le señalan 2 jugadores y un rol de MINION. Uno de ellos lo tiene.",
  },
  lavandera: {
    name: "Lavandera",
    team: "civil",
    icon: "🧺",
    ability: "1ª noche: se le señalan 2 jugadores y un rol de CIVIL. Uno de ellos lo tiene.",
  },
  bibliotecario: {
    name: "Bibliotecario",
    team: "civil",
    icon: "📚",
    ability:
      "1ª noche: se le señalan 2 jugadores y un rol de FORASTERO. Uno de ellos lo tiene. Si no hay forasteros, se le indica 0.",
  },
  empatica: {
    name: "Empática",
    team: "civil",
    icon: "💞",
    ability: "Cada noche: cuántos de sus 2 vecinos vivos son del Mal. Actúa después del Demonio.",
  },
  adivina: {
    name: "Adivina",
    team: "civil",
    icon: "🔮",
    ability:
      "Cada noche elige 2 jugadores: se le dice si uno es el DEMONIO. Hay un falso positivo fijo (no Demonio) toda la partida.",
  },
  sepulturero: {
    name: "Sepulturero",
    team: "civil",
    icon: "⚰️",
    ability: "Cada noche (salvo la 1ª): si alguien fue ejecutado hoy, sabe qué rol tenía.",
  },
  alcalde: {
    name: "Alcalde",
    team: "civil",
    icon: "🎩",
    ability:
      "Si quedan 3 vivos (él incluido) y no hubo ejecución ese día, gana su equipo. Si muere de noche, el Moderador puede redirigir el ataque.",
  },
  monje: {
    name: "Monje",
    team: "civil",
    icon: "✝️",
    ability: "Cada noche (salvo la 1ª) protege a un jugador (no a sí mismo) del DEMONIO.",
  },
  cazador: {
    name: "Cazador",
    team: "civil",
    icon: "🏹",
    ability: "1 vez por partida, de día, señala públicamente a un jugador: si es el Demonio, muere.",
  },
  criador: {
    name: "Criador de Cuervos",
    team: "civil",
    icon: "🐦",
    ability: "Si muere de noche, esa noche se despierta, elige un jugador y aprende su rol.",
  },
  soldado: {
    name: "Soldado",
    team: "civil",
    icon: "🛡️",
    ability: "Está protegido del ataque del DEMONIO.",
  },
  virgen: {
    name: "Virgen",
    team: "civil",
    icon: "🙏",
    ability:
      "La 1ª vez que la nominan, si quien nomina es CIVIL, ese civil es ejecutado al instante y termina el día.",
  },

  // ---------- FORASTEROS ----------
  borracho: {
    name: "Borracho",
    team: "forastero",
    icon: "🍺",
    ability: "Cree que es un CIVIL, pero no lo es. Está borracho toda la partida.",
  },
  buchon: {
    name: "Buchón",
    team: "forastero",
    icon: "🗣️",
    ability:
      "Su presencia hace que, la 1ª noche, a cada MINION se le informen 3 roles buenos que no están en juego.",
  },
  recluso: {
    name: "Recluso",
    team: "forastero",
    icon: "🕯️",
    ability: "Podría registrarse como MINION o DEMONIO ante habilidades, incluso muerto.",
  },
  santo: {
    name: "Santo",
    team: "forastero",
    icon: "😇",
    ability: "Si es ejecutado, el equipo del Bien pierde inmediatamente.",
  },

  // ---------- MINIONS ----------
  baron: {
    name: "Barón",
    team: "minion",
    icon: "⚔️",
    ability: "[+2 FORASTEROS] (se agregan 2 forasteros y se quitan 2 civiles).",
  },
  envenenador: {
    name: "Envenenador",
    team: "minion",
    icon: "🧪",
    ability: "Cada noche envenena a un jugador: queda envenenado esa noche y el día siguiente.",
  },
  espia: {
    name: "Espía",
    team: "minion",
    icon: "🕵️",
    ability:
      "Cada noche ve el grimorio. Podría registrarse como CIVIL o FORASTERO, incluso muerto.",
  },
  mujer: {
    name: "Mujer Escarlata",
    team: "minion",
    icon: "💋",
    ability:
      "Si hay 5+ vivos y el DEMONIO muere, ella se convierte en el nuevo Demonio y la partida sigue.",
  },

  // ---------- DEMONIO ----------
  diablillo: {
    name: "Diablillo",
    team: "demonio",
    icon: "😈",
    ability:
      "Cada noche (salvo la 1ª) elige a alguien que muere. Si se elige a sí mismo, un MINION se vuelve Diablillo.",
  },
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
export function distribution(count, withBaron = false) {
  if (count < MIN_PLAYERS) return null;
  let row = TABLE[Math.min(count, 15)];
  let [civil, forastero, minion, demonio] = row;
  if (count > 15) civil += count - 15; // fuera de tabla: los extra van como civiles
  if (withBaron) {
    civil -= 2;
    forastero += 2;
  }
  return { civil, forastero, minion, demonio };
}
