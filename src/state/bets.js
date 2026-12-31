const BETS_KEY = "botc-moderador:bets:v1";

function localDateTime(timestamp) {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function loadBets() {
  try {
    const bets = JSON.parse(localStorage.getItem(BETS_KEY) || "[]");
    return Array.isArray(bets) ? bets.filter((bet) => Number.isInteger(bet?.order) && bet.order > 0) : [];
  } catch {
    return [];
  }
}

/** Conserva las apuestas en este dispositivo y asigna un orden global consecutivo. */
export function saveBet({ name, text, at = Date.now() }) {
  const current = loadBets();
  const order = current.reduce((max, bet) => Math.max(max, bet.order), 0) + 1;
  const bet = {
    order,
    dateTime: localDateTime(at),
    name: String(name ?? "").trim(),
    normalizedName: "",
    text: String(text ?? "").trim(),
  };
  try {
    localStorage.setItem(BETS_KEY, JSON.stringify([...current, bet]));
    return bet;
  } catch {
    return null;
  }
}

export function clearBets() {
  try {
    localStorage.removeItem(BETS_KEY);
    return true;
  } catch {
    return false;
  }
}
