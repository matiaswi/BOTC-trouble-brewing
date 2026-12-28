// Tarjetas del día para Bad Moon Rising.
import { useState } from "react";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@streamuilib/react";
import { useStore } from "../state/store.jsx";
import { ROLES } from "../data/roles.js";
import { byId, diedOnDay, holdersOf, isImpaired, nameOf } from "../state/logic.js";
import { devilsAdvocateProtection, survivedExecutionText } from "../state/BMR.js";
import { DeathResolver } from "./nightUi.jsx";
import { PlayerSelect } from "./ui.jsx";

/** Avisos y habilidades de día de BMR. */
export default function BmrDayCards() {
  const { state } = useStore();
  return (
    <>
      <StatusBanner />
      <MoonchildCard />
      <GossipCard />
      <TinkerCard />
    </>
  );
}

function StatusBanner() {
  const { state } = useStore();
  const notes = [];
  if (state.mastermind) {
    notes.push(
      state.day > state.mastermind.day
        ? "🧠 Día extra del Mastermind: si ejecutan a alguien, su equipo pierde. Si no hay ejecución, gana el Bien."
        : "🧠 El Mastermind mantiene viva la partida: se juega una noche y un día más.",
    );
  }
  if (state.minstrel) notes.push(`${ROLES.minstrel.icon} Todos menos el Juglar están borrachos hasta el atardecer${state.minstrel.day === state.day ? " de mañana" : ""}.`);
  const da = devilsAdvocateProtection(state, state.day);
  if (da) notes.push(`⚖️ Si hoy ejecutan a ${nameOf(state, da.target)}, no muere (Abogado del Diablo).`);
  const died = diedOnDay(state, state.day);
  if (died.length && (holdersOf(state, "zombuul").length || holdersOf(state, "godfather").length)) {
    notes.push(`☠️ Murió alguien hoy (${died.map((p) => p.name).join(", ")}): el Zombuul no despierta esta noche; si era Forastero, actúa el Padrino.`);
  }
  if (!notes.length) return null;
  return (
    <Alert tone="info" title="Bad Moon Rising">
      <ul className="list-disc pl-4">
        {notes.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </Alert>
  );
}

function MoonchildCard() {
  const { state, dispatch } = useStore();
  const [target, setTarget] = useState(null);
  const mc = state.moonchild;
  if (!mc) return null;
  const child = byId(state, mc.id);
  if (mc.target) {
    return (
      <p className="text-sm text-ink-muted">
        {ROLES.moonchild.icon} {child?.name} (Hija de la Luna) eligió a {nameOf(state, mc.target)}: se resuelve esta noche.{" "}
        <button type="button" className="cursor-pointer underline" onClick={() => dispatch({ type: "SET", key: "moonchild", value: { ...mc, target: null, good: null, day: null } })}>
          Cambiar
        </button>
      </p>
    );
  }
  return (
    <Card tone="violet">
      <CardHeader className="pb-2">
        <CardTitle>{ROLES.moonchild.icon} Hija de la Luna ({child?.name})</CardTitle>
        <CardDescription>Murió: debe elegir públicamente a un jugador vivo. Si es bueno, muere esta noche.</CardDescription>
      </CardHeader>
      <CardContent className="flex gap-2">
        <PlayerSelect state={state} label="Elige a" placeholder="— elige a —" value={target} onChange={setTarget} filter={(p) => p.alive} className="flex-1" />
        <Button disabled={!target} onClick={() => (dispatch({ type: "MOONCHILD_CHOOSE", targetId: target }), setTarget(null))}>
          Registrar
        </Button>
      </CardContent>
    </Card>
  );
}

function GossipCard() {
  const { state, dispatch } = useStore();
  const gossip = holdersOf(state, "gossip").find((p) => p.alive);
  if (!gossip) return null;
  const on = state.gossipTrue === state.day;
  return (
    <Card tone="orange">
      <CardHeader className="pb-2">
        <CardTitle>💬 Chismoso ({gossip.name})</CardTitle>
        <CardDescription>
          Si hoy hizo una declaración pública y es verdadera, esta noche muere un jugador (lo elegís vos). Tiene que ser clara y verificable.
          {isImpaired(gossip, state) && " Ahora está borracho/envenenado: lo que importa es cómo esté a la noche."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button variant={on ? "pink" : "secondary"} onClick={() => dispatch({ type: "GOSSIP_TRUE", value: !on })}>
          {on ? "✓ Dijo algo verdadero" : "Dijo algo verdadero"}
        </Button>
      </CardContent>
    </Card>
  );
}

function TinkerCard() {
  const { state } = useStore();
  const [open, setOpen] = useState(false);
  const tinker = holdersOf(state, "tinker").find((p) => p.alive);
  if (!tinker) return null;
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>🔧 Tinker ({tinker.name})</CardTitle>
        <CardDescription>Puede morir en cualquier momento, si querés. De día se anuncia enseguida. No lo mates si eso termina la partida.</CardDescription>
      </CardHeader>
      <CardContent>
        {open ? (
          <DeathResolver targetId={tinker.id} cause="hojalatero" />
        ) : (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Matar al Tinker ahora
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** Texto para anunciar una ejecución ya hecha. */
export function executionOutcomeText(effect) {
  if (effect === "none") return survivedExecutionText;
  if (effect === "fool") return `Bufón: ${survivedExecutionText}`;
  if (effect === "zombuul") return "Zombuul: anunciá que murió como cualquier ejecución, pero sigue vivo (cuenta como muerto).";
  return null;
}
