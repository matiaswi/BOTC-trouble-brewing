// Roles de Bad Moon Rising. Orden y descripciones: Roles.pdf proporcionado por el usuario.
// Los ids están en inglés (código); los nombres y textos, en español (UI).

export const BMR_ROLES = {
  // ---------- CIVIL ----------
  grandmother: {
    name: "Abuela",
    team: "civil",
    icon: "👵",
    ability: "La primera noche se le señalará un jugador del equipo del Bien (el nieto) y se le indicará el rol de ese jugador. Si ese jugador muere atacado por el DEMONIO, la Abuela muere inmediatamente a continuación.",
  },
  chambermaid: {
    name: "Sirvienta",
    team: "civil",
    icon: "🧹",
    ability: "Cada noche, elige 2 jugadores vivos. Se le informará cuántos de ellos se despertaron esa noche debido a su propia habilidad. La Sirvienta NO puede elegirse a sí misma.",
  },
  fool: {
    name: "Bufón",
    team: "civil",
    icon: "🃏",
    ability: "La primera vez que el Bufón muere (por el motivo que sea), simplemente no lo hace y sigue vivo.",
  },
  tealady: {
    name: "Dama del Té",
    team: "civil",
    icon: "☕",
    ability: "Si tus 2 vecinos vivos son jugadores del equipo del Bien, entonces ninguno de ellos puede morir.",
  },
  sailor: {
    name: "Marinero",
    team: "civil",
    icon: "⚓",
    ability: "Cada noche elige a un jugador vivo: el Marinero o ese jugador elegido estará borracho durante el resto de la noche y todo el día siguiente. El Marinero NO puede morir.",
  },
  pacifist: {
    name: "Pacifista",
    team: "civil",
    icon: "🕊️",
    ability: "Los jugadores del equipo del Bien que sean ejecutados podrían no morir.",
  },
  innkeeper: {
    name: "Posadero",
    team: "civil",
    icon: "🛏️",
    ability: "Cada noche (salvo la 1er noche) elige a 2 jugadores para proteger: esos jugadores NO pueden morir durante esa noche, pero uno de ellos pasará a estar borracho durante el resto de la noche y todo el día siguiente.",
  },
  gambler: {
    name: "Apostador",
    team: "civil",
    icon: "🎲",
    ability: "Cada noche (salvo la 1er noche) elige a un jugador y señala un rol de la hoja de roles, intentando adivinar quién es ese jugador. Si acierta, no ocurre nada. Si se equivoca, el Apostador muere inmediatamente.",
  },
  gossip: {
    name: "Chismoso",
    team: "civil",
    icon: "💬",
    ability: "Cada día, puede hacer una declaración pública (chisme). Para ello, en cualquier momento del día, puede proclamar que es el Chismoso y que va a hacer su declaración pública. Durante la siguiente noche (en el momento en que actúa el Chismoso, según el orden nocturno) si la declaración era verdadera (en el momento en que fue dicha) entonces un jugador al azar muere.",
  },
  courtier: {
    name: "Cortesano",
    team: "civil",
    icon: "🍷",
    ability: "Una vez por partida, en cualquier noche, puede elegir un rol de la hoja de roles. Si ese rol está efectivamente en juego, el jugador que lo posee pasa inmediatamente a estar borracho durante 3 noches y 3 días consecutivos.",
  },
  exorcist: {
    name: "Exorcista",
    team: "civil",
    icon: "💼",
    ability: "Cada noche (salvo la 1er noche) elige a un jugador. Si el jugador elegido es el DEMONIO, entonces ese jugador no se despertará esa noche para elegir a quien atacar durante su habilidad de DEMONIO (cualquier otro efecto de dicha habilidad que no involucre el despertar del jugador sí seguirá ocurriendo y llevándose a cabo). Además, ese jugador será inmediatamente despertado y se le indicará quién sos y tu rol de Exorcista. El Exorcista NO puede elegir al mismo jugador que eligió la noche anterior.",
  },
  minstrel: {
    name: "Juglar",
    team: "civil",
    icon: "🎻",
    ability: "Cuando un MINION muere por ejecución, todos los jugadores (excepto el Juglar y los VIAJANTES) pasan a estar inmediatamente borrachos durante toda esa noche y el día siguiente.",
  },
  professor: {
    name: "Profesor",
    team: "civil",
    icon: "⚛️",
    ability: "Una vez por partida, en cualquier noche (salvo la 1er noche) puede elegir a un jugador muerto: si ese jugador es un CIVIL, entonces revive.",
  },

  // ---------- FORASTERO ----------
  moonchild: {
    name: "Hija de la Luna",
    team: "forastero",
    icon: "🌘",
    ability: "Cuando el Moderador informa que moriste, tenés obligatoriamente y de forma inmediata que anunciar públicamente tu rol. Se te concederá un breve tiempo para discutir con el grupo, y tendrás que elegir a un jugador vivo. En la siguiente noche (cuando actúa la Hija de la Luna, según el orden nocturno) si el jugador señalado era del equipo del Bien (cuando fue señalado) ese jugador morirá.",
  },
  lunatic: {
    name: "Lunático",
    team: "forastero",
    icon: "🌌",
    ability: "El Lunático cree que es un determinado rol de DEMONIO, pero en realidad es el Lunático (es decir, es un FORASTERO y pertenece al equipo del Bien) y no tiene la habilidad de DEMONIO que cree tener. En la primera noche, el DEMONIO será despertado: se le indicará quién sos, tu rol de Lunático y qué DEMONIO crees ser. Cada noche, si te despertaste para elegir a quién(es) atacar y seleccionaste uno o más jugadores, el DEMONIO será despertado y se le informará qué jugador(es) elegiste (y en qué orden).",
  },
  goon: {
    name: "Matón",
    team: "forastero",
    icon: "🥊",
    ability: "Cada noche, el primer jugador (y únicamente el primer jugador) que al despertarse te elija con su habilidad (aunque esté envenenado o borracho, o tenga una habilidad distinta de la que cree), pasará inmediatamente a estar borracho durante toda esa noche y el día siguiente (y por ende su habilidad no tendrá ningún efecto sobre ti). Al mismo tiempo, el Matón pasa a tener su misma alineación.",
  },
  tinker: {
    name: "Tinker",
    team: "forastero",
    icon: "🔧",
    ability: "Podría morir en cualquier momento de la partida. (Tinker no puede morir si está protegido por roles como la Dama del Té, el Posadero, etc.)",
  },

  // ---------- MINION ----------
  devilsadvocate: {
    name: "Abogado del Diablo",
    team: "minion",
    icon: "⚖️",
    ability: "Cada noche, elige a un jugador vivo al que proteger de la ejecución. Si al día siguiente ese jugador es ejecutado, simplemente no ocurre nada y el jugador sigue vivo. El Abogado del Diablo NO puede elegir defender al mismo jugador que eligió la noche anterior.",
  },
  assassin: {
    name: "Asesino",
    team: "minion",
    icon: "🗡️",
    ability: "Una vez por partida, en cualquier noche (salvo la 1er noche) puede elegir un jugador: ese jugador muere inmediatamente, incluso si por alguna otra razón u habilidad no pudiera morir.",
  },
  mastermind: {
    name: "Mastermind",
    team: "minion",
    icon: "🧠",
    ability: "Si el Demonio muere por ejecución provocando el final de la partida, la partida continuará un día más (es decir, luego de la ejecución del Demonio se pasa a la fase de noche y luego se continúa jugando hasta el final del día siguiente). Si ese último día un jugador es ejecutado (aunque la ejecución no provoque su muerte), el equipo al que pertenece ese jugador pierde la partida.",
  },
  godfather: {
    name: "Padrino",
    team: "minion",
    icon: "🥀",
    ability: "[-1 ó +1 FORASTERO] La primera noche, se despierta y se le informa qué roles de FORASTEROS están en juego. (Si no hay FORASTEROS en juego, se le indica 0). Si durante el día muere un FORASTERO, esa noche el Padrino se despertará y elegirá a un jugador: ese jugador muere inmediatamente.",
  },

  // ---------- DEMONIO ----------
  po: {
    name: "Po",
    team: "demonio",
    icon: "👹",
    ability: "Cada noche (salvo la 1er noche) puede elegir a un jugador: ese jugador muere inmediatamente; o puede elegir no atacar y cargar su poder. Si lo último que eligió el Po fue cargar su poder, entonces ahora elegirá a 3 jugadores en vez de uno solo: esos 3 jugadores morirán en el orden en que fueron señalados.",
  },
  pukka: {
    name: "Pukka",
    team: "demonio",
    icon: "🐉",
    ability: "Cada noche elige a un jugador: ese jugador es envenenado. Tras elegir a este jugador, el jugador que había sido envenenado (por el Pukka) la noche anterior muere y luego (inmediatamente después) deja de estar envenenado.",
  },
  shabaloth: {
    name: "Shabaloth",
    team: "demonio",
    icon: "👾",
    ability: "Cada noche (salvo la 1er noche) elige a 2 jugadores: esos 2 jugadores morirán en el orden en que fueron señalados. Cada noche, antes de despertarse el Shabaloth, uno de los 2 jugadores que fueron elegidos la noche anterior podría ser regurgitado y revivir.",
  },
  zombuul: {
    name: "Zombuul",
    team: "demonio",
    icon: "🧟",
    ability: "Cada noche (salvo la 1er noche), si nadie murió en el día de hoy, el Zombuul se despierta y elige a un jugador: ese jugador muere inmediatamente. La primera vez que el Zombuul muere, simplemente no lo hace y permanece vivo pero pasa a registrarse como muerto ante las habilidades de otros roles y reglas generales del juego, excepto para las condiciones de victoria de ambos equipos.",
  },

};

// Orden de despertar solicitado para este proyecto. Los pasos con "_" son del Moderador.
export const BMR_FIRST_NIGHT = [
  "_dusk",
  "_minions",
  "_lunatic_info",
  "_demon",
  "_demon_lunatic",
  "sailor",
  "courtier",
  "godfather",
  "devilsadvocate",
  "_lunatic_pukka",
  "pukka",
  "grandmother",
  "chambermaid",
  "_revived_first_night",
  "_rose",
  "_dawn",
];

export const BMR_OTHER_NIGHTS = [
  "_dusk",
  "_minstrel_cleanup",
  "_minstrel_check",
  "_sailor_cleanup",
  "_innkeeper_cleanup",
  "_goon_cleanup",
  "_courtier_tick",
  "sailor",
  "innkeeper",
  "courtier",
  "devilsadvocate",
  "gambler",
  "exorcist",
  "_lunatic_po",
  "_lunatic_pukka",
  "_lunatic_shabaloth",
  "_lunatic_zombuul",
  "zombuul",
  "pukka",
  "shabaloth",
  "po",
  "assassin",
  "godfather",
  "professor",
  "gossip",
  "tinker",
  "moonchild",
  "_revived_first_night",
  "chambermaid",
  "_innkeeper_protection_cleanup",
  "_rose",
  "_dawn",
];
