import { Select } from "@streamuilib/react";
import { useStore } from "../state/store.jsx";
import { calculatedNightOptions } from "../state/logic.js";

export function CalculatedChoice({ stepId, actorId }) {
  const { state, dispatch } = useStore();
  const options = calculatedNightOptions(state, stepId, actorId);
  const choice = state.nights[state.night]?.infoChoices?.[stepId]?.[actorId];
  if (options.length < 2) return null;
  const value = choice?.options.join("|") === options.join("|") ? choice.value : "";
  return (
    <label className="flex flex-col gap-1 text-sm">
      Información mostrada al jugador:
      <Select aria-label="Información mostrada al jugador" value={value ?? ""}
        onChange={(e) => dispatch({ type: "NIGHT_INFO_CHOICE", stepId, actorId, value: e.target.value })}>
        <option value="">- elegir -</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </Select>
    </label>
  );
}
