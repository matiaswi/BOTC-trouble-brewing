import { useEffect, useState } from "react";
import { Alert, Button, Card, CardContent, Input, Textarea } from "@streamuilib/react";
import { saveBet } from "../state/bets.js";

export default function BetsPage({ onBack }) {
  const [name, setName] = useState("");
  const [bet, setBet] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmationFading, setConfirmationFading] = useState(false);
  const [confirmationCycle, setConfirmationCycle] = useState(0);
  const canConfirm = !!name.trim() && !!bet.trim();

  useEffect(() => {
    if (!confirmed) return undefined;
    const fadeTimer = setTimeout(() => setConfirmationFading(true), 3000);
    const removeTimer = setTimeout(() => setConfirmed(false), 3500);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
    };
  }, [confirmed, confirmationCycle]);

  return (
    <div className="mx-auto mt-6 w-full max-w-5xl">
      <Card tone="blue">
        <CardContent className="flex flex-col gap-6 p-5 sm:p-8">
          <label className="flex flex-col gap-2 text-2xl font-bold sm:text-3xl">
            Nombre
            <Input
              aria-label="Nombre"
              value={name}
              frameClassName="focus-within:outline-none focus-within:outline-0 focus-within:outline-offset-0"
              onChange={(event) => {
                setName(event.target.value);
                setConfirmed(false);
                setSaveFailed(false);
                setConfirmationFading(false);
              }}
              className="h-16 text-2xl sm:text-3xl"
            />
          </label>
          <label className="flex flex-col gap-2 text-5xl font-bold sm:text-6xl">
            Apuesto que...
            <Textarea
              aria-label="Apuesto que..."
              value={bet}
              frameClassName="focus-within:outline-none focus-within:outline-0 focus-within:outline-offset-0"
              onChange={(event) => {
                setBet(event.target.value);
                setConfirmed(false);
                setSaveFailed(false);
                setConfirmationFading(false);
              }}
              rows={7}
              className="min-h-56 text-2xl font-normal sm:text-3xl"
            />
          </label>
          {confirmed && (
            <div className={`transition-opacity duration-500 ease-out ${confirmationFading ? "opacity-0" : "opacity-100"}`}>
              <Alert tone="success" title="Apuesta confirmada" />
            </div>
          )}
          {saveFailed && <Alert tone="danger" title="No se pudo guardar la apuesta" />}
          <div className="flex flex-wrap justify-center gap-4 pt-2">
            <Button size="lg" className="h-14 min-w-52 text-xl" disabled={!canConfirm} onClick={() => {
              const saved = saveBet({ name, text: bet });
              if (!saved) {
                setSaveFailed(true);
                return;
              }
              setConfirmationFading(false);
              setConfirmed(true);
              setConfirmationCycle((cycle) => cycle + 1);
              setSaveFailed(false);
              setName("");
              setBet("");
            }}>
              Confirmar apuesta
            </Button>
            <Button size="lg" variant="secondary" className="h-14 min-w-52 text-xl" onClick={onBack}>
              Volver atrás
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
