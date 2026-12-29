// Identificador legible basado en la fecha y hora local de inicio.
export function formatGameId(timestamp) {
  const date = new Date(timestamp);
  const pad = (value, length = 2) => String(value).padStart(length, "0");
  return `${date.getFullYear()}_${pad(date.getMonth() + 1)}_${pad(date.getDate())}__${pad(date.getHours())}_${pad(date.getMinutes())}_${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
}

// Si el reloj repite un instante, evitar IDs presentes en el historial local.
export function createGameId(startedAt, existingIds = []) {
  const used = new Set(existingIds);
  let candidateTime = startedAt;
  while (used.has(formatGameId(candidateTime))) candidateTime++;
  return formatGameId(candidateTime);
}
