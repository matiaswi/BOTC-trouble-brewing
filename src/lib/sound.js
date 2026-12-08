// Sonidos generados con Web Audio (sin archivos externos).
let ctx = null;

/** Llamar desde un gesto del usuario para habilitar el audio en el navegador. */
export function unlockAudio() {
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
  } catch {
    /* sin audio */
  }
}

function tone(freq, start, dur, type = "square", gain = 0.18) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + 0.01);
  g.gain.setValueAtTime(gain, start + dur - 0.03);
  g.gain.linearRampToValueAtTime(0, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

/** Alarma de fin de tiempo: campanadas de reloj + pitidos. */

/** Alarma de fin de tiempo: melodía breve y discreta. */
export function playAlarm() {
  unlockAudio();
  if (!ctx) return;

  const t = ctx.currentTime + 0.05;
  const notes = [
    [392.00, 0.45],
    [493.88, 0.45],
    [587.33, 0.45],
    [493.88, 0.45],
    [440.00, 0.45],
    [392.00, 0.45],
  ];

  let offset = 0;
  for (const [freq, dur] of notes) {
    tone(freq, t + offset, dur, "sine", 0.10);
    offset += dur + 0.04;
  }
}



export function playTick() {
  unlockAudio();
  if (!ctx) return;
  tone(660, ctx.currentTime + 0.01, 0.08, "sine", 0.12);
}
