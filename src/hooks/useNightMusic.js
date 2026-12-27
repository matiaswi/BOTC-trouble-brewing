import { useCallback, useEffect, useRef, useState } from "react";

const FADE_IN_MS = 2000;
const FADE_OUT_MS = 3000;

export function useNightMusic(nightActive, prepare) {
  const audioRef = useRef(null);
  const frame = useRef(0);
  const transition = useRef(0);
  const [enabled, setEnabled] = useState(true);
  const [finished, setFinished] = useState(false);
  const [status, setStatus] = useState("idle");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const audio = new Audio();
    audio.loop = true;
    audio.volume = 0;
    audioRef.current = audio;
    return () => {
      transition.current++;
      cancelAnimationFrame(frame.current);
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!prepare) return;
    const audio = audioRef.current;
    if (!audio) return;
    setStatus("loading");
    const onReady = () => setStatus("ready");
    const onError = () => setStatus("error");
    audio.addEventListener("canplay", onReady);
    audio.addEventListener("error", onError);
    audio.preload = "auto";
    audio.src = `${import.meta.env.BASE_URL}audio/Noche%20Sonido.mp3`;
    audio.load();
    return () => {
      audio.removeEventListener("canplay", onReady);
      audio.removeEventListener("error", onError);
    };
  }, [prepare, attempt]);

  const fadeTo = useCallback((audio, target, done) => {
    cancelAnimationFrame(frame.current);
    const start = audio.volume;
    const started = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - started) / (target > start ? FADE_IN_MS : FADE_OUT_MS));
      audio.volume = Math.max(0, Math.min(1, start + (target - start) * progress));
      if (progress < 1) frame.current = requestAnimationFrame(tick);
      else done?.();
    };
    frame.current = requestAnimationFrame(tick);
  }, []);

  const stopNow = useCallback((reset = false) => {
    if (reset) setFinished(false);
    transition.current++;
    cancelAnimationFrame(frame.current);
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.volume = 0;
    if (reset && audio.readyState > 0) audio.currentTime = 0;
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!enabled) {
      stopNow();
      return;
    }
    if (!audio || status === "loading" || status === "error" || status === "idle") return;
    const token = ++transition.current;
    cancelAnimationFrame(frame.current);
    if (nightActive && enabled && !finished) {
      audio.play().then(() => {
        if (token === transition.current) {
          setStatus("ready");
          fadeTo(audio, 1);
        }
      }).catch(() => {
        if (token === transition.current) setStatus("blocked");
      });
    } else if (!audio.paused) {
      fadeTo(audio, 0, () => audio.pause());
    }
  }, [nightActive, enabled, finished, status, fadeTo, stopNow]);

  const toggle = () => {
    const audio = audioRef.current;
    if (finished) {
      setEnabled((value) => !value);
      return;
    }
    if (status === "error") {
      setAttempt((n) => n + 1);
      return;
    }
    if (status === "blocked" || !enabled) {
      if (!audio?.src) return;
      // play() se invoca dentro del clic para habilitar el audio del navegador.
      audio.play().then(() => {
        setEnabled(true);
        setStatus("ready");
        if (!nightActive) audio.pause();
      }).catch(() => setStatus("blocked"));
      return;
    }
    stopNow();
    setEnabled(false);
  };

  const resume = useCallback(() => setFinished(false), []);
  return { enabled, status, toggle, stopNow, finished, resume, finish: () => setFinished(true) };
}
