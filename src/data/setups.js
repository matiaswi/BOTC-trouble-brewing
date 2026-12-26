// Ejemplos ficticios para consultar y cargar desde Set-up.
export const SETUPS = [
  {
    id: "demo-8-informacion", jugadores: 8,
    civiles: ["empatica", "adivina", "criador", "cazador", "alcalde"],
    forasteros: ["santo"], minions: ["envenenador"], demonio: "diablillo",
    autor: "Demostración", observaciones: "Información nocturna y decisiones del Cazador.",
  },
  {
    id: "demo-8-registros", jugadores: 8,
    civiles: ["lavandera", "bibliotecario", "investigador", "monje", "soldado"],
    forasteros: ["recluso"], minions: ["espia"], demonio: "diablillo",
    autor: "Demostración", observaciones: "El Espía y el Recluso pueden alterar los registros.",
  },
  {
    id: "demo-9-borracho", jugadores: 9,
    civiles: ["chef", "empatica", "adivina", "sepulturero", "virgen"],
    forasteros: ["borracho", "buchon"], minions: ["mujer"], demonio: "diablillo",
    autor: "Demostración", observaciones: "Incluye al Borracho y al Buchón, que permite preparar bluffs por Minion.",
  },
  {
    id: "demo-10-votacion", jugadores: 10,
    civiles: ["lavandera", "adivina", "alcalde", "monje", "cazador", "virgen", "chef"],
    forasteros: [], minions: ["envenenador", "espia"], demonio: "diablillo",
    autor: "Demostración", observaciones: "Sin Forasteros; el Espía puede consultar el tablero.",
  },
  {
    id: "demo-13-informacion", jugadores: 13,
    civiles: ["lavandera", "bibliotecario", "investigador", "adivina", "empatica", "chef", "sepulturero", "monje", "soldado"],
    forasteros: [], minions: ["envenenador", "espia", "mujer"], demonio: "diablillo",
    autor: "Demostración", observaciones: "Mucha información inicial. El Espía puede registrarse como parte del Bien.",
  },
  {
    id: "demo-13-decisiones", jugadores: 13,
    civiles: ["alcalde", "virgen", "cazador", "criador", "adivina", "empatica", "monje", "sepulturero", "lavandera"],
    forasteros: [], minions: ["envenenador", "espia", "mujer"], demonio: "diablillo",
    autor: "Demostración", observaciones: "Habilidades públicas y defensivas. El Criador puede revelar información al morir.",
  },
  {
    id: "demo-13-baron", jugadores: 13,
    civiles: ["lavandera", "adivina", "empatica", "chef", "cazador", "monje", "virgen"],
    forasteros: ["borracho", "recluso"], minions: ["baron", "envenenador", "espia"], demonio: "diablillo",
    autor: "Demostración", observaciones: "El Barón agrega dos Forasteros. El Recluso puede alterar registros.",
  },
  {
    id: "demo-13-buchon", jugadores: 13,
    civiles: ["bibliotecario", "investigador", "alcalde", "soldado", "criador", "sepulturero", "chef"],
    forasteros: ["buchon", "santo"], minions: ["baron", "espia", "mujer"], demonio: "diablillo",
    autor: "Demostración", observaciones: "El Barón suma Forasteros y el Buchón permite preparar bluffs para los Minions.",
  },
];

export const setupRoles = (setup) => [
  ...setup.civiles, ...setup.forasteros, ...setup.minions, setup.demonio,
];
