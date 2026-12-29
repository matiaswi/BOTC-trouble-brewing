// Pasos de la noche de Bad Moon Rising.
import { Alert, Button } from "@streamuilib/react";
import { Shuffle } from "lucide-react";
import { useStore } from "../state/store.jsx";
import { ROLES } from "../data/roles.js";
import { scriptRoles } from "../data/scripts.js";
import {
  LUNATIC_PICKS,
  byId,
  demonsOf,
  diedOnDay,
  goodRolesNotInPlay,
  holdersOf,
  impairedLabel,
  isAliveReally,
  isDemon,
  isGood,
  isImpaired,
  nameOf,
  nightData,
  roleName,
  shuffle,
  teamOf,
} from "../state/logic.js";
import { exorcistBlocks, innkeeperSafe, outsidersInPlay, wokeTonight } from "../state/BMR.js";
import { DeathResolver, ImpairedNote, Instruction, ShowButton, SlotPicker } from "./nightUi.jsx";
import { CalculatedChoice } from "./CalculatedChoice.jsx";
import { PlayerSelect, RoleChip, RoleSelect } from "./ui.jsx";

export const BMR_DEMONS = ["zombuul", "pukka", "shabaloth", "po"];
const scriptRoleIds = () => scriptRoles("bad-moon-rising");

/** Pasos donde un jugador elige a otro con su habilidad: si elige al Matón, se dispara el Matón. */
export const GOON_TRIGGER_STEPS = new Set([
  "sailor",
  "innkeeper",
  "gambler",
  "devilsadvocate",
  "exorcist",
  "zombuul",
  "pukka",
  "shabaloth",
  "po",
  "assassin",
  "godfather",
  "professor",
  "chambermaid",
]);

const FIXED_SLOTS = {
  sailor: ["target"],
  innkeeper: ["p1", "p2"],
  gambler: ["target"],
  devilsadvocate: ["target"],
  exorcist: ["target"],
  zombuul: ["target"],
  pukka: ["target"],
  shabaloth: ["p1", "p2"],
  assassin: ["target"],
  godfather: ["target"],
  gossip: ["target"],
  professor: ["target"],
  chambermaid: ["p1", "p2"],
};

/** ¿El Po elige a 3 esta noche? (se congela al actuar, para que deshacer sea estable). */
export const poCharged = (state, d) => ("wasCharged" in d ? d.wasCharged : !!state.poCharged);

/** Slots (jugadores a elegir tocando la ronda) del paso, según el estado. */
export function bmrSlots(state, step, d, n) {
  const id = step.id;
  if (BMR_DEMONS.includes(id) && exorcistBlocks(state, n)) return [];
  if (id === "po") return poCharged(state, d) ? ["p1", "p2", "p3"] : ["target"];
  if (id === "_revived_first_night" && state.nights[n]?.revivedRoles?.some((entry) => entry.roleId === "lunatic")) {
    const minions = state.players.filter((p) => teamOf(p) === "minion").length;
    return Array.from({ length: Math.max(1, minions) }, (_, i) => `m${i + 1}`);
  }
  if (id === "_lunatic_info" || id.startsWith("_lunatic_")) {
    if (id === "_lunatic_info") {
      const minions = state.players.filter((p) => teamOf(p) === "minion").length;
      return Array.from({ length: Math.max(1, minions) }, (_, i) => `m${i + 1}`);
    }
    if (id === "_lunatic_po" && d.mode === "none") return [];
    const lun = byId(state, step.holders?.[0]);
    const count = lun?.drunkAs === "po" ? ((d.wasCharged ?? state.lunaticPoCharged) ? 3 : 1) : LUNATIC_PICKS[lun?.drunkAs] ?? 1;
    return Array.from({ length: count }, (_, i) => `c${i + 1}`);
  }
  if (id === "godfather" && n === 1) return [];
  if (id === "professor" && d.used) return [];
  return FIXED_SLOTS[id] ?? [];
}

/** Marcas en la ronda durante la noche de BMR. */
export function bmrMarks(state, n, add) {
  const data = state.nights[n]?.data ?? {};
  for (const id of innkeeperSafe(state, n)) add(id, ["🛏️", "Protegido por el Posadero esta noche"]);
  add(data.exorcist?.target, [ROLES.exorcist.icon, "Elegido por el Exorcista"]);
  add(data.devilsadvocate?.target, ["⚖️", "Elegido por el Abogado del Diablo"]);
  add(data.sailor?.target, ["⚓", "Elegido por el Marinero"]);
  for (const k of ["target", "p1", "p2", "p3"]) {
    add(data.zombuul?.[k], ["😈", "Atacado por el Demonio"]);
    add(data.shabaloth?.[k], ["😈", "Atacado por el Demonio"]);
    add(data.po?.[k], ["😈", "Atacado por el Demonio"]);
  }
  add(data.assassin?.target, ["🗡️", "Atacado por el Asesino"]);
  add(data.godfather?.target, ["🔫", "Atacado por el Padrino"]);
}

// ---------------------------------------------------------------------------

export function BmrStepBody({ step, d, patch, sp, onShow, holders, n }) {
  const { state } = useStore();
  const alive = holders.filter(isAliveReally);
  const holder = alive[0] ?? holders[0];
  const props = { step, d, patch, sp, onShow, holders, alive, holder, n, state };
  if (step.id === "_lunatic_info") return <LunaticFirstNight {...props} />;
  if (step.id.startsWith("_lunatic_")) return <LunaticStep {...props} />;
  if (step.id === "_demon_lunatic") return <LunaticDemonInfo state={state} />;
  if (step.id === "_revived_first_night") {
    const revived = state.nights[n]?.revivedRoles ?? [];
    return <div className="flex flex-col gap-3">
      {revived.map(({ playerId, roleId }) => {
        const player = byId(state, playerId);
        if (!player || !isAliveReally(player) || player.role !== roleId) return null;
        return <div key={`${playerId}-${roleId}`} className="border border-ink p-2">
          <BmrStepBody step={{ id: roleId === "lunatic" ? "_lunatic_info" : roleId, holders: [playerId] }}
            d={d} patch={patch} sp={sp} onShow={onShow} holders={[player]} n={1} />
        </div>;
      })}
    </div>;
  }
  if (step.id.startsWith("_") ) return <Instruction>{step.title}.</Instruction>;
  switch (step.id) {
    case "sailor":
      return <SailorStep {...props} />;
    case "courtier":
      return <CourtierStep {...props} />;
    case "innkeeper":
      return <InnkeeperStep {...props} />;
    case "gambler":
      return <GamblerStep {...props} />;
    case "devilsadvocate":
      return <DevilsAdvocateStep {...props} />;
    case "exorcist":
      return <ExorcistStep {...props} />;
    case "zombuul":
    case "pukka":
    case "shabaloth":
    case "po":
      return <DemonStep {...props} />;
    case "assassin":
      return <AssassinStep {...props} />;
    case "godfather":
      return <GodfatherStep {...props} />;
    case "gossip":
      return <GossipStep {...props} />;
    case "professor":
      return <ProfessorStep {...props} />;
    case "tinker":
      return <TinkerStep {...props} />;
    case "moonchild":
      return <MoonchildStep {...props} />;
    case "grandmother":
      return <GrandmotherStep {...props} />;
    case "chambermaid":
      return <ChambermaidStep {...props} />;
    default:
      return null;
  }
}

/** La habilidad falla: borracho/envenenado al elegir (o elegido el Matón). */
const failed = (state, d, holder) => d.sober === false || (d.sober === undefined && isImpaired(holder, state));

function FailNote({ state, d, holder, text = "su habilidad no funciona esta noche" }) {
  if (!holder || !failed(state, d, holder)) return null;
  return (
    <Alert tone="warning" title="Habilidad sin efecto">
      {holder.name} está {isImpaired(holder, state) ? impairedLabel(holder, state) : "borracho"}: {text}.
    </Alert>
  );
}

const lastNight = (state, n, stepId) => nightData(state, n - 1, stepId);

// ---------------------------------------------------------------------------
// Civiles

function SailorStep({ state, d, sp, holder, n }) {
  const { dispatch } = useStore();
  const target = byId(state, d.target);
  const setDrunk = (id) => {
    if (d.drunk && d.drunk !== id) dispatch({ type: "DRUNK_REMOVE", id: d.drunk, source: "sailor" });
    dispatch({ type: "DRUNK_ADD", id, source: "sailor", until: n + 1 });
    dispatch({ type: "NIGHT_DATA", stepId: "sailor", patch: { drunk: id } });
  };
  const suggested = !target ? null : target.id === holder.id || teamOf(target) !== "civil" ? holder.id : target.id;
  return (
    <>
      <Instruction>Despertá al Marinero. Que señale a un jugador vivo: él o el Marinero queda borracho hasta el atardecer.</Instruction>
      <SlotPicker {...sp} label="Elige a" k="target" filter={(p) => p.alive} />
      {target && !failed(state, d, holder) && (
        <div className="flex flex-col gap-2 border border-ink bg-paper-sunken p-2">
          <span className="text-sm">
            ¿Quién queda borracho? Sugerido: <b>{nameOf(state, suggested)}</b>
            {target.id !== holder.id && (teamOf(target) === "civil" ? " (elegiste a un Civil)" : " (no es Civil: conviene que sea el Marinero)")}.
          </span>
          <div className="flex flex-wrap gap-2">
            {[...new Set([holder.id, target.id])].map((id) => (
              <Button key={id} variant={d.drunk === id ? "primary" : "secondary"} onClick={() => setDrunk(id)}>
                🍺 {nameOf(state, id)}
              </Button>
            ))}
          </div>
          {d.drunk === holder.id && <p className="text-xs text-ink-muted">Mientras el Marinero esté borracho, puede morir.</p>}
        </div>
      )}
      <FailNote state={state} d={d} holder={holder} text="nadie queda borracho por su habilidad (y puede morir)" />
    </>
  );
}

function CourtierStep({ state, d, patch, holder }) {
  const { dispatch } = useStore();
  if (d.used) {
    const t = state.players.find((p) => p.role === d.role);
    return (
      <Alert tone="info" title="Cortesano: habilidad usada">
        Eligió <RoleChip roleId={d.role} />. {t ? `${t.name} queda borracho 3 noches y 3 días (si el Cortesano estaba sobrio).` : "No está en juego: no pasa nada."}
      </Alert>
    );
  }
  const pickHolder = state.players.find((p) => p.role === d.pick);
  return (
    <>
      <Instruction>Despertá al Cortesano. Puede negar con la cabeza o señalar un personaje de la hoja (1 vez por partida).</Instruction>
      <RoleSelect label="Personaje elegido" roles={scriptRoleIds("bmr")} value={d.pick} onChange={(v) => patch({ pick: v })} />
      {d.pick && <p className="text-sm">{pickHolder ? `En juego: ${pickHolder.name} quedaría borracho 3 noches y 3 días.` : "No está en juego: no pasa nada, pero gasta la habilidad."}</p>}
      {d.pick === "goon" && <p className="text-xs text-ink-muted">ℹ️ Elegir al personaje Matón no cuenta como elegir al jugador Matón.</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!d.pick} onClick={() => dispatch({ type: "COURTIER_USE", courtierId: holder.id, roleId: d.pick })}>
          Usar habilidad
        </Button>
        <span className="self-center text-sm text-ink-muted">o pasá al siguiente si negó con la cabeza.</span>
      </div>
      <ImpairedNote players={[holder]} />
    </>
  );
}

function InnkeeperStep({ state, d, sp, holder, n }) {
  const { dispatch } = useStore();
  const picks = [d.p1, d.p2].filter(Boolean);
  const setDrunk = (id) => {
    if (d.drunk && d.drunk !== id) dispatch({ type: "DRUNK_REMOVE", id: d.drunk, source: "innkeeper" });
    dispatch({ type: "DRUNK_ADD", id, source: "innkeeper", until: n + 1 });
    dispatch({ type: "NIGHT_DATA", stepId: "innkeeper", patch: { drunk: id } });
  };
  const safe = innkeeperSafe(state, n);
  return (
    <>
      <Instruction>Despertá al Posadero. Que señale a 2 jugadores: no pueden morir esta noche, pero uno (lo elegís vos) queda borracho hasta el atardecer.</Instruction>
      <SlotPicker {...sp} label="Jugador A" k="p1" />
      <SlotPicker {...sp} label="Jugador B" k="p2" />
      {picks.length === 2 && !failed(state, d, holder) && (
        <div className="flex flex-col gap-2 border border-ink bg-paper-sunken p-2">
          <span className="text-sm">¿Cuál queda borracho?{picks.includes(holder.id) && " Si eligió al Posadero, conviene que sea él (y entonces nadie queda protegido)."}</span>
          <div className="flex flex-wrap gap-2">
            {picks.map((id) => (
              <Button key={id} variant={d.drunk === id ? "primary" : "secondary"} onClick={() => setDrunk(id)}>
                🍺 {nameOf(state, id)}
              </Button>
            ))}
          </div>
          <p className="text-sm">🛏️ Protegidos esta noche: {safe.length ? safe.map((id) => nameOf(state, id)).join(", ") : "nadie"}</p>
        </div>
      )}
      <FailNote state={state} d={d} holder={holder} text="nadie queda protegido ni borracho" />
    </>
  );
}

function GamblerStep({ state, d, patch, sp, holder }) {
  const target = byId(state, d.target);
  const right = target && d.guess ? target.role === d.guess : null;
  return (
    <>
      <Instruction>Despertá al Apostador. Que señale a un jugador (vivo o muerto) y un personaje de la hoja. Si se equivoca, muere (no se le dice nada).</Instruction>
      <SlotPicker {...sp} label="Elige a" k="target" />
      <RoleSelect label="Personaje que adivina" roles={scriptRoleIds("bmr")} value={d.guess} onChange={(v) => patch({ guess: v })} />
      {target && <p className="text-xs text-ink-muted">Rol real de {target.name}: {roleName(target.role)}</p>}
      {right === true && <Alert tone="success">Acertó: no pasa nada.</Alert>}
      {right === false &&
        (failed(state, d, holder) ? (
          <Alert tone="info">Se equivocó, pero está {impairedLabel(holder, state)}: no muere.</Alert>
        ) : (
          <DeathResolver targetId={holder.id} cause="apostador" stepId="gambler" k="self" title="Se equivocó" />
        ))}
    </>
  );
}

function DevilsAdvocateStep({ state, d, sp, holder, n }) {
  const prev = lastNight(state, n, "devilsadvocate").target;
  return (
    <>
      <Instruction>Despertá al Abogado del Diablo. Que señale a un jugador vivo (distinto al de anoche): si mañana lo ejecutan, no muere.</Instruction>
      <SlotPicker {...sp} label="Protege a" k="target" filter={(p) => p.alive && p.id !== prev} />
      {prev && <p className="text-xs text-ink-muted">Anoche eligió a {nameOf(state, prev)}: no puede repetir.</p>}
      {d.target && !failed(state, d, holder) && <Alert tone="success">⚖️ Si mañana ejecutan a {nameOf(state, d.target)}, no muere.</Alert>}
      <FailNote state={state} d={d} holder={holder} text="su protección no funciona" />
    </>
  );
}

function ExorcistStep({ state, d, sp, holder, n }) {
  const prev = lastNight(state, n, "exorcist").target;
  const target = byId(state, d.target);
  return (
    <>
      <Instruction>Despertá al Exorcista. Que señale a un jugador (distinto al de anoche).</Instruction>
      <SlotPicker {...sp} label="Elige a" k="target" filter={(p) => p.id !== prev} />
      {prev && <p className="text-xs text-ink-muted">Anoche eligió a {nameOf(state, prev)}: no puede repetir.</p>}
      {target &&
        (failed(state, d, holder) ? (
          <Alert tone="info">Está {impairedLabel(holder, state)}: no pasa nada.</Alert>
        ) : isDemon(target) ? (
          <Alert tone="success" title="¡Eligió al Demonio!">
            En el paso del Demonio, despertalo, mostrale la ficha del Exorcista y señalale a {holder.name}. Esta noche el Demonio no actúa.
          </Alert>
        ) : target.role === "lunatic" ? (
          <Alert tone="info">Es el Lunático: no es el Demonio. Si querés sostener su mentira, podés mostrarle al Exorcista igual que a un Demonio.</Alert>
        ) : (
          <Alert tone="info">No es el Demonio: no pasa nada.</Alert>
        ))}
    </>
  );
}

function ProfessorStep({ state, d, sp, holder }) {
  const { dispatch } = useStore();
  if (d.used) {
    return (
      <Alert tone={d.revived ? "success" : "info"} title="Profesor: habilidad usada">
        {d.revived ? `${nameOf(state, d.revived)} vuelve a la vida. Al amanecer anunciá que alguien revivió (sin decir quién ni por qué).` : `Eligió a ${nameOf(state, d.target)}: no revive.`}
      </Alert>
    );
  }
  const target = byId(state, d.target);
  const willRevive = target && !failed(state, d, holder) && teamOf(target) === "civil";
  return (
    <>
      <Instruction>Despertá al Profesor. Puede negar con la cabeza o señalar a un jugador muerto (1 vez por partida): si es Civil, revive.</Instruction>
      <SlotPicker {...sp} label="Elige a" k="target" filter={(p) => !p.alive && !p.fakeDead} />
      {target && (
        <>
          <Alert tone={willRevive ? "success" : "info"}>
            {target.name} es <RoleChip roleId={target.role} />: {willRevive ? "revive y recupera su habilidad." : failed(state, d, holder) ? "el Profesor está borracho/envenenado, no revive." : "no es Civil, no revive."} Igual gasta la habilidad.
          </Alert>
          <Button onClick={() => dispatch({ type: "PROFESSOR_USE", professorId: holder.id, targetId: target.id })}>Confirmar</Button>
        </>
      )}
      <FailNote state={state} d={d} holder={holder} />
    </>
  );
}

function GossipStep({ state, sp, holder }) {
  const impaired = isImpaired(holder, state);
  return (
    <>
      <Instruction>El Chismoso dijo algo verdadero hoy (no se despierta). Elegí a un jugador que muera: conviene alguien que realmente pueda morir.</Instruction>
      <SlotPicker {...sp} label="Muere" k="target" />
      <DeathResolver
        targetId={sp.d.target}
        cause="chismoso"
        stepId="gossip"
        blockedReason={impaired ? `El Chismoso está ${impairedLabel(holder, state)}: nadie muere.` : null}
      />
    </>
  );
}

function GrandmotherStep({ state, onShow, holder }) {
  const { dispatch } = useStore();
  const gc = byId(state, state.grandchild);
  return (
    <>
      <Instruction>Despertá a la Abuela. Señalale a su nieto y mostrale su personaje.</Instruction>
      <PlayerSelect
        state={state}
        label="Nieto"
        placeholder="— elegir nieto —"
        value={state.grandchild}
        onChange={(v) => dispatch({ type: "SET", key: "grandchild", value: v })}
        filter={(p) => p.id !== holder.id && isGood(p)}
      />
      {gc && (
        <div className="flex items-center justify-between gap-2">
          <span>
            {gc.name}: <RoleChip roleId={gc.role} />
          </span>
          <ShowButton onShow={onShow} content={{ title: "Tu nieto es", big: gc.name, lines: [`${ROLES[gc.role].icon} ${roleName(gc.role)}`] }} label="Mostrar" />
        </div>
      )}
      <p className="text-xs text-ink-muted">Si el Demonio mata al nieto, la Abuela muere también (la app lo hace sola).</p>
      <ImpairedNote players={[holder]} />
    </>
  );
}

function ChambermaidStep({ state, d, patch, sp, onShow, holder, n }) {
  const picks = [d.p1, d.p2].filter(Boolean);
  const detail = picks.map((id) => ({ id, steps: wokeTonight(state, n, id) }));
  const real = detail.filter((x) => x.steps.length).length;
  const value = state.nights[n]?.infoChoices?.chambermaid?.[holder.id]?.value;
  return (
    <>
      <Instruction>Despertá a la Sirvienta. Que señale a 2 jugadores vivos (no a ella). Mostrale con los dedos cuántos se despertaron esta noche por su propia habilidad.</Instruction>
      <SlotPicker {...sp} label="Jugador A" k="p1" filter={(p) => p.alive && p.id !== holder.id} />
      <SlotPicker {...sp} label="Jugador B" k="p2" filter={(p) => p.alive && p.id !== holder.id} />
      {picks.length === 2 && (
        <>
          <ul className="list-disc pl-5 text-sm">
            {detail.map((x) => (
              <li key={x.id}>
                {nameOf(state, x.id)}: {x.steps.length ? `se despertó (${x.steps.map((s) => ROLES[s]?.name ?? s).join(", ")})` : "no se despertó"}
              </li>
            ))}
          </ul>
          <p className="self-center border border-ink bg-pink px-2 py-1 text-center text-base text-on-bright"><b>Resultado calculado:</b> <b>{real}</b></p>
          <CalculatedChoice stepId="chambermaid" actorId={holder.id} />
          {value != null && <ShowButton onShow={onShow} content={{ title: "Se despertaron", big: String(value), lines: [] }} label="Mostrar" />}
          <p className="text-xs text-ink-muted">No cuentan la info de Minions/Demonio ni el Demonio despertado por el Exorcista.</p>
        </>
      )}
      <ImpairedNote players={[holder]} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Forasteros

function LunaticFirstNight({ state, d, patch, sp, onShow, holder }) {
  const keys = bmrSlots(state, { id: "_lunatic_info", holders: [holder.id] }, d, 1);
  const bluffs = d.bluffs ?? [];
  const goodRoles = goodRolesNotInPlay(state);
  const suggest = () => {
    const others = shuffle(state.players.filter((p) => p.id !== holder.id)).slice(0, keys.length);
    const b = shuffle(goodRolesNotInPlay(state)).slice(0, 3);
    patch({ ...Object.fromEntries(keys.map((k, i) => [k, others[i]?.id ?? null])), bluffs: b });
  };
  const fakeMinions = keys.map((k) => d[k]).filter(Boolean);
  const demonRole = holder.drunkAs;
  return (
    <>
      <Instruction>
        Despertá al Lunático como si fuera el Demonio ({roleName(demonRole)}). Señalale {keys.length} jugador(es) como sus «Minions» (cualquiera) y mostrale 3 personajes buenos.
      </Instruction>
      <Button size="sm" variant="secondary" onClick={suggest}>
        <Shuffle /> Sugerir al azar
      </Button>
      {keys.map((k, i) => (
        <SlotPicker key={k} {...sp} label={`«Minion» ${i + 1}`} k={k} filter={(p) => p.id !== holder.id} />
      ))}
      {[0, 1, 2].map((i) => (
        <RoleSelect
          key={i}
          label={`Personaje ${i + 1}`}
          roles={goodRoles}
          value={bluffs[i]}
          onChange={(v) => {
            const b = [...bluffs];
            b[i] = v;
            patch({ bluffs: b });
          }}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        <ShowButton onShow={onShow} content={{ title: "Sos el Demonio", big: `${ROLES[demonRole]?.icon ?? "😈"} ${roleName(demonRole)}`, lines: [] }} label="Mostrar ficha" />
        <ShowButton
          onShow={onShow}
          content={{ title: "Tus Minions", big: fakeMinions.map((id) => nameOf(state, id)).join(" · ") || "—", lines: ["No están en juego:", ...bluffs.filter(Boolean).map(roleName)] }}
        />
      </div>
      <p className="text-xs text-ink-muted">Después, el Demonio real se entera de quién es el Lunático.</p>
    </>
  );
}

function LunaticStep({ state, d, sp, holder, step, n }) {
  const { dispatch } = useStore();
  const believed = holder.drunkAs;
  const keys = bmrSlots(state, step, d, n);
  return (
    <>
      <Instruction>
        Despertá al Lunático como si fuera el {roleName(believed)}. Que elija como lo haría el Demonio. Sus elecciones no tienen efecto: después se las mostrás al Demonio real.
      </Instruction>
      {keys.map((k, i) => (
        <SlotPicker key={k} {...sp} label={`Elige ${keys.length > 1 ? i + 1 : ""}`} k={k} />
      ))}
      {believed === "po" && !d.c1 && !d.mode && keys.length === 1 && (
        <Button variant="secondary" onClick={() => dispatch({ type: "LUNATIC_PO_PASS" })}>🙅 No elige a nadie</Button>
      )}
      {believed === "po" && d.mode === "none" && <Alert tone="info">No eligió a nadie: la próxima vez cree que puede elegir a 3.</Alert>}
      {believed === "po" && <p className="text-xs text-ink-muted">Cree ser el Po: puede no elegir a nadie, o a 3 si la vez anterior no eligió a nadie.</p>}
      {believed === "shabaloth" && <p className="text-xs text-ink-muted">Cree ser el Shabaloth: elige a 2.</p>}
      <p className="text-xs text-ink-muted">Si elige a alguien muerto en tu anuncio del amanecer, no lo menciones: nadie muere por el Lunático.</p>
      {d.c1 && <p className="text-sm">Eligió: {keys.map((k) => d[k]).filter(Boolean).map((id) => nameOf(state, id)).join(", ")}</p>}
    </>
  );
}

function TinkerStep({ state, d, patch, holder }) {
  return (
    <>
      <Instruction>El Tinker no se despierta. Si querés, puede morir ahora (lo anunciás al amanecer). No lo mates si eso termina la partida.</Instruction>
      {!d.kill ? (
        <Button variant="secondary" onClick={() => patch({ kill: true })}>
          🔧 Matar al Tinker esta noche
        </Button>
      ) : (
        <DeathResolver targetId={holder.id} cause="hojalatero" stepId="tinker" />
      )}
    </>
  );
}

function MoonchildStep({ state, holder }) {
  const { dispatch } = useStore();
  const mc = state.moonchild;
  const target = byId(state, mc?.target);
  if (!target) return null;
  const impaired = isImpaired(holder, state);
  return (
    <>
      <Instruction>
        La Hija de la Luna ({holder.name}) eligió a <b>{target.name}</b>, que {mc.good ? "era bueno" : "era malvado"} cuando lo eligió. No se despierta nadie.
      </Instruction>
      {mc.good ? (
        <DeathResolver
          targetId={target.id}
          cause="hijoLuna"
          stepId="moonchild"
          after={{ clearMoonchild: true }}
          blockedReason={impaired ? `La Hija de la Luna está ${impairedLabel(holder, state)}: no muere nadie.` : null}
        />
      ) : (
        <>
          <Alert tone="info">Es malvado: no pasa nada.</Alert>
          <Button variant="secondary" onClick={() => dispatch({ type: "SET", key: "moonchild", value: null })}>
            Listo
          </Button>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Minions

function AssassinStep({ state, d, sp, holder }) {
  const blocked = failed(state, d, holder) ? `El Asesino está ${impairedLabel(holder, state)}: no muere nadie (y gasta su habilidad).` : null;
  return (
    <>
      <Instruction>Despertá al Asesino. Puede negar con la cabeza o señalar a un jugador (1 vez por partida): muere aunque esté protegido.</Instruction>
      <SlotPicker {...sp} label="Mata a" k="target" />
      <DeathResolver targetId={d.target} cause="asesino" stepId="assassin" blockedReason={blocked} after={{ spend: holder.id }} />
      {!d.target && <p className="text-sm text-ink-muted">Si negó con la cabeza, pasá al siguiente: no gasta la habilidad.</p>}
    </>
  );
}

function GodfatherStep({ state, d, sp, onShow, holder, n }) {
  if (n === 1) {
    const outs = outsidersInPlay(state);
    return (
      <>
        <Instruction>Despertá al Padrino. Mostrale las fichas de los Forasteros en juego.</Instruction>
        <p className="text-sm">{outs.length ? outs.map((p) => `${ROLES[p.role].icon} ${roleName(p.role)}`).join(" · ") : "No hay Forasteros en juego."}</p>
        <ShowButton onShow={onShow} content={{ title: "Forasteros en juego", big: outs.length ? outs.map((p) => roleName(p.role)).join(" · ") : "Ninguno", lines: [] }} />
        <ImpairedNote players={[holder]} />
      </>
    );
  }
  const outs = diedOnDay(state, n - 1).filter((p) => teamOf(p) === "forastero");
  const blocked = failed(state, d, holder) ? `El Padrino está ${impairedLabel(holder, state)}: no muere nadie.` : null;
  return (
    <>
      <Instruction>Hoy murió un Forastero ({outs.map((p) => p.name).join(", ")}). Despertá al Padrino: que señale a un jugador. Muere.</Instruction>
      <SlotPicker {...sp} label="Mata a" k="target" />
      <DeathResolver targetId={d.target} cause="padrino" stepId="godfather" blockedReason={blocked} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Demonios

function DemonStep({ step, state, d, sp, onShow, holder, n }) {
  const { dispatch } = useStore();
  const id = step.id;
  const blockedByExorcist = exorcistBlocks(state, n);
  const exorcist = holdersOf(state, "exorcist")[0];
  const impaired = failed(state, d, holder);
  const blockReason = impaired ? `El Demonio está ${impairedLabel(holder, state)}: nadie muere por su ataque.` : null;
  const lunatic = holdersOf(state, "lunatic").find((p) => p.alive);
  const lunData = nightData(state, n, `_lunatic_${lunatic?.drunkAs}`);
  const lunChoices = ["c1", "c2", "c3"].map((k) => lunData[k]).filter(Boolean);

  const lunaticInfo = lunatic && n > 1 && (
    <div className="flex flex-wrap items-center justify-between gap-2 border border-ink bg-paper-sunken p-2 text-sm">
      <span>
        🌀 Primero señalale al Lunático (<b>{lunatic.name}</b>) y a quién eligió: <b>{lunChoices.map((x) => nameOf(state, x)).join(", ") || "nadie"}</b>.
      </span>
      <ShowButton
        onShow={onShow}
        content={{ title: "El Lunático es", big: lunatic.name, lines: [`Eligió: ${lunChoices.map((x) => nameOf(state, x)).join(", ") || "nadie"}`] }}
        label="Mostrar"
      />
    </div>
  );

  const zombuulNote = holder.fakeDead && <p className="text-xs text-ink-muted">🧟 El Zombuul cuenta como muerto: la próxima vez que muera, muere de verdad.</p>;

  // Pukka: el envenenado anterior muere (aunque el Exorcista lo bloquee, si el Pukka está sobrio).
  const pukkaPrev = id === "pukka" ? ("prev" in d ? d.prev : state.pukkaTarget) : null;
  const pukkaPrevBlock = pukkaPrev && isImpaired(holder, state) ? `El Pukka está ${impairedLabel(holder, state)}: ${nameOf(state, pukkaPrev)} no muere y sigue envenenado.` : null;
  const pukkaResolver = id === "pukka" && n > 1 && (
    pukkaPrev ? (
      pukkaPrevBlock ? (
        <Alert tone="info">{pukkaPrevBlock}</Alert>
      ) : (
        <DeathResolver
          title={`Envenenado anterior: ${nameOf(state, pukkaPrev)}`}
          targetId={pukkaPrev}
          cause="demonio"
          stepId="pukka"
          k="prev"
          after={{ unpoison: pukkaPrev, clearPukka: blockedByExorcist }}
        />
      )
    ) : (
      <p className="text-sm text-ink-muted">No había nadie envenenado por el Pukka.</p>
    )
  );

  if (blockedByExorcist) {
    return (
      <>
        {lunaticInfo}
        <Alert tone="success" title="El Exorcista eligió al Demonio">
          Despertá al {roleName(id)} ({holder.name}), mostrale la ficha del Exorcista y señalale a {exorcist?.name}. Esta noche no actúa.
          {id === "po" && " Si la última vez no eligió a nadie, la próxima noche sigue eligiendo a 3."}
        </Alert>
        <ShowButton onShow={onShow} content={{ title: "Te eligió el Exorcista", big: exorcist?.name ?? "—", lines: [] }} />
        {id === "shabaloth" && <Regurgitate state={state} n={n} />}
        {pukkaResolver}
      </>
    );
  }

  return (
    <>
      {lunaticInfo}
      {id === "zombuul" && (
        <>
          <Instruction>Hoy no murió nadie: despertá al Zombuul ({holder.name}). Que señale a un jugador: muere.</Instruction>
          {zombuulNote}
          <SlotPicker {...sp} label="Ataca a" k="target" />
          <DeathResolver targetId={d.target} cause="demonio" stepId="zombuul" blockedReason={blockReason} />
        </>
      )}

      {id === "pukka" && (
        <>
          <Instruction>Despertá al Pukka ({holder.name}). Que señale a un jugador: queda envenenado{n > 1 ? " y el envenenado anterior muere" : ""}.</Instruction>
          <SlotPicker {...sp} label="Envenena a" k="target" />
          {d.target && !impaired && <Alert tone="success">🐍 {nameOf(state, d.target)} queda envenenado: muere la próxima noche, después de que el Pukka vuelva a elegir.</Alert>}
          {d.target && impaired && <Alert tone="info">{blockReason} Tampoco envenena a nadie nuevo.</Alert>}
          {(d.target || isImpaired(holder, state)) && pukkaResolver}
        </>
      )}

      {id === "shabaloth" && (
        <>
          <Regurgitate state={state} n={n} />
          <Instruction>Despertá al Shabaloth ({holder.name}). Que señale a 2 jugadores, uno por vez: mueren.</Instruction>
          <SlotPicker {...sp} label="Ataca a (1)" k="p1" />
          <SlotPicker {...sp} label="Ataca a (2)" k="p2" />
          <DeathResolver targetId={d.p1} cause="demonio" stepId="shabaloth" k="p1" blockedReason={blockReason} />
          <DeathResolver targetId={d.p2} cause="demonio" stepId="shabaloth" k="p2" blockedReason={blockReason} />
        </>
      )}

      {id === "po" &&
        (poCharged(state, d) ? (
          <>
            <Instruction>La última vez el Po no eligió a nadie: despertalo ({holder.name}) y que señale a 3 jugadores, uno por vez. Mueren.</Instruction>
            {["p1", "p2", "p3"].map((k, i) => (
              <SlotPicker key={k} {...sp} label={`Ataca a (${i + 1})`} k={k} />
            ))}
            {["p1", "p2", "p3"].map((k) => (
              <DeathResolver key={k} targetId={d[k]} cause="demonio" stepId="po" k={k} blockedReason={blockReason} />
            ))}
          </>
        ) : (
          <>
            <Instruction>Despertá al Po ({holder.name}). Puede señalar a un jugador (muere) o negar con la cabeza (la próxima vez elige a 3).</Instruction>
            <SlotPicker {...sp} label="Ataca a" k="target" />
            {d.mode === "none" ? (
              <Alert tone="warning">🔥 No eligió a nadie: la próxima noche elige a 3.</Alert>
            ) : (
              !d.target && (
                <Button variant="secondary" onClick={() => dispatch({ type: "NIGHT_DATA", stepId: "po", patch: { mode: "none" } })}>
                  🙅 No elige a nadie
                </Button>
              )
            )}
            {d.mode !== "none" && <DeathResolver targetId={d.target} cause="demonio" stepId="po" blockedReason={blockReason} />}
          </>
        ))}
    </>
  );
}

/** Shabaloth: puede regurgitar a un muerto que eligió anoche. */
function Regurgitate({ state, n }) {
  const { dispatch } = useStore();
  const d = nightData(state, n, "shabaloth");
  const prev = lastNight(state, n, "shabaloth");
  const candidates = [prev.p1, prev.p2].map((id) => byId(state, id)).filter((p) => p && !p.alive && !p.fakeDead);
  if (d.regurgitated) {
    return <Alert tone="success">🤮 {nameOf(state, d.regurgitated)} fue regurgitado: vuelve a la vida. Al amanecer anunciá que alguien revivió.</Alert>;
  }
  if (!candidates.length) return null;
  return (
    <div className="flex flex-col gap-1.5 border border-dashed border-ink p-2 text-sm">
      <span>Opcional (usalo poco): regurgitar a un muerto que eligió anoche. Revive y recupera su habilidad.</span>
      <div className="flex flex-wrap gap-2">
        {candidates.map((p) => (
          <Button
            key={p.id}
            size="sm"
            variant="secondary"
            onClick={() => {
              dispatch({ type: "REVIVE", id: p.id, cause: "shabaloth", text: `🤮 El Shabaloth regurgita a ${p.name}: vuelve a la vida.` });
              dispatch({ type: "NIGHT_DATA", stepId: "shabaloth", patch: { regurgitated: p.id } });
            }}
          >
            🤮 Regurgitar a {p.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pasos generales con agregados de BMR

/** Info extra para «Info del Demonio» cuando hay Lunático. */
export function LunaticDemonInfo({ state }) {
  const lun = holdersOf(state, "lunatic")[0];
  if (!lun) return null;
  return (
    <Alert tone="info" title="🌀 Lunático en juego">
      Mostrale también al Demonio la ficha del Lunático y señalale a <b>{lun.name}</b>.
    </Alert>
  );
}

/** Resumen para el anochecer de BMR. */
export function BmrDuskNotes({ state }) {
  const drunk = state.players.filter((p) => (p.drunk ?? []).length > 0);
  const demons = demonsOf(state);
  return (
    <>
      {state.minstrel && <li>{ROLES.minstrel.icon} Todos (menos el Juglar) siguen borrachos esta noche.</li>}
      {drunk.length > 0 && <li>Borrachos: {drunk.map((p) => p.name).join(", ")}</li>}
      {state.mastermind && <li>🧠 Día extra del Mastermind: el Demonio está muerto y no ataca.</li>}
      {state.pukkaTarget && <li>🐍 Envenenado por el Pukka: {nameOf(state, state.pukkaTarget)}</li>}
      {demons.some((p) => p.fakeDead) && <li>🧟 El Zombuul cuenta como muerto pero sigue vivo.</li>}
    </>
  );
}

/** Avisos para el amanecer de BMR. */
export function BmrDawnNotes({ state, n }) {
  const data = state.nights[n]?.data ?? {};
  const revived = [data.professor?.revived, data.shabaloth?.regurgitated].filter(Boolean);
  const fake = state.players.filter((p) => p.fakeDead && p.death?.when === "noche" && p.death?.n === n);
  return (
    <>
      {revived.length > 0 && (
        <Alert tone="info" title="Alguien revivió">
          Anunciá que alguien volvió a la vida, sin decir quién ni por qué ({revived.map((id) => nameOf(state, id)).join(", ")}).
        </Alert>
      )}
      {fake.length > 0 && <p className="text-xs text-ink-muted">🧟 Anunciá la muerte de {fake.map((p) => p.name).join(", ")} como cualquier otra.</p>}
    </>
  );
}
