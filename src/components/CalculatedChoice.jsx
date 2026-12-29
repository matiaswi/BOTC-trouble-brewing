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
    <label className="flex flex-col gap-1">
      <span className="text-sm font-bold">Elegí la información a mostrar:</span>
      <Select aria-label="Información mostrada al jugador" value={value ?? ""}
        frameClassName="bg-pink text-black"
        className="h-10 bg-pink text-black"
        onChange={(e) => {
          const select = e.currentTarget;
          dispatch({ type: "NIGHT_INFO_CHOICE", stepId, actorId, value: e.target.value });
          if (state.phase === "game") select.blur();
        }}>
        <option value="">- elegir -</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </Select>
    </label>
  );
}
