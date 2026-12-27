import { ROLE_IDS, ROLES } from "./roles.js";

export const DEFAULT_SCRIPT = "trouble-brewing";
export const SCRIPTS = [
  { id: DEFAULT_SCRIPT, name: "Trouble Brewing + Buchón - Mayordomo", enabled: true, excluded: ["mayordomo"] },
  { id: "trouble-brewing-base", name: "Trouble Brewing", enabled: true, excluded: ["buchon"] },
  { id: "bad-moon-rising", name: "Bad Moon Rising", enabled: false, excluded: [] },
];

export const enabledScriptId = (id) =>
  SCRIPTS.some((script) => script.id === id && script.enabled) ? id : DEFAULT_SCRIPT;

export const scriptRoles = (id) => {
  const script = SCRIPTS.find((s) => s.id === enabledScriptId(id));
  return ROLE_IDS.filter((role) => !script.excluded.includes(role));
};

export const scriptRolesOfTeam = (id, team) => scriptRoles(id).filter((role) => ROLES[role].team === team);

export const setupMatchesScript = (setup, id) => {
  const allowed = new Set(scriptRoles(id));
  return [...setup.civiles, ...setup.forasteros, ...setup.minions, setup.demonio, setup.borrachoComo]
    .filter(Boolean).every((role) => allowed.has(role));
};
