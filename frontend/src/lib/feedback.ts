"use client";

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

const STORAGE_KEY = "fg_sound_enabled";

export interface FeedbackContextValue {
  soundEnabled: boolean;
  toggleSound: () => void;
  setSoundEnabled: (enabled: boolean) => void;
  playTap: () => void;
  playTick: () => void;
  playAdmit: () => void;
  playConfirm: () => void;
  playError: () => void;
}

const noop = () => {};

const fallbackFeedback: FeedbackContextValue = {
  soundEnabled: true,
  toggleSound: noop,
  setSoundEnabled: noop,
  playTap: noop,
  playTick: noop,
  playAdmit: noop,
  playConfirm: noop,
  playError: noop,
};

const SoundContext = createContext<FeedbackContextValue>(fallbackFeedback);

type AudioContextCtor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;
const soundListeners = new Set<() => void>();

function subscribeSound(listener: () => void): () => void {
  soundListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      soundListeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    soundListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function getSoundSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

function getSoundServerSnapshot(): boolean {
  return true;
}

function emitSoundChange() {
  for (const listener of soundListeners) {
    listener();
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function vibrate(pattern: number | number[]) {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  if (prefersReducedMotion()) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore blocked vibration calls
  }
}

function getAudioContextConstructor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === "suspended") {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const soundEnabled = useSyncExternalStore(
    subscribeSound,
    getSoundSnapshot,
    getSoundServerSnapshot
  );

  // Unlock AudioContext cleanly on first user pointer/touch/keyboard gesture
  useEffect(() => {
    if (typeof window === "undefined") return;
    const unlock = () => {
      const ctx = ensureAudioContext();
      if (ctx && ctx.state === "running") {
        window.removeEventListener("pointerdown", unlock);
        window.removeEventListener("touchstart", unlock);
        window.removeEventListener("keydown", unlock);
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchstart", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage write errors
    }
    emitSoundChange();
  }, []);

  /** 10ms subtle hardware click + 8ms haptic pulse */
  const playTap = useCallback(() => {
    vibrate(8);
    if (!getSoundSnapshot()) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gainScale = prefersReducedMotion() ? 0.35 : 1;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.01);
      gain.gain.setValueAtTime(0.065 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.012);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.014);

      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = "sine";
      clickOsc.frequency.setValueAtTime(920, now);
      clickOsc.frequency.exponentialRampToValueAtTime(280, now + 0.007);
      clickGain.gain.setValueAtTime(0.025 * gainScale, now);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.008);
      clickOsc.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickOsc.start(now);
      clickOsc.stop(now + 0.009);
    } catch {
      // Ignore synthesis failures
    }
  }, []);

  /** Soft muted tick + 6ms vibrate */
  const playTick = useCallback(() => {
    vibrate(6);
    if (!getSoundSnapshot() || prefersReducedMotion()) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.009);
      gain.gain.setValueAtTime(0.028, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.011);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.012);
    } catch {
      // Ignore synthesis failures
    }
  }, []);

  /** Subtle two-note harmonic gate-unlock chime + [15, 40, 25] vibrate */
  const playAdmit = useCallback(() => {
    vibrate([15, 40, 25]);
    if (!getSoundSnapshot()) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gainScale = prefersReducedMotion() ? 0.45 : 1;
      const notes = [
        { freq: 587.33, start: 0, dur: 0.22, vol: 0.055 }, // D5
        { freq: 880.0, start: 0.085, dur: 0.3, vol: 0.06 }, // A5
        { freq: 1174.66, start: 0.095, dur: 0.28, vol: 0.022 }, // D6 shimmer
      ];

      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.001, now + n.start);
        gain.gain.linearRampToValueAtTime(n.vol * gainScale, now + n.start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.02);
      }
    } catch {
      // Ignore synthesis failures
    }
  }, []);

  /** Subtle confirmation chord + [20, 50, 30] vibrate */
  const playConfirm = useCallback(() => {
    vibrate([20, 50, 30]);
    if (!getSoundSnapshot()) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gainScale = prefersReducedMotion() ? 0.45 : 1;
      const chord = [
        { freq: 523.25, delay: 0, dur: 0.36, vol: 0.048 }, // C5
        { freq: 659.25, delay: 0.032, dur: 0.38, vol: 0.045 }, // E5
        { freq: 783.99, delay: 0.064, dur: 0.4, vol: 0.042 }, // G5
        { freq: 1174.66, delay: 0.096, dur: 0.44, vol: 0.026 }, // D6
      ];

      for (const note of chord) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(note.freq, now + note.delay);
        gain.gain.setValueAtTime(0.001, now + note.delay);
        gain.gain.linearRampToValueAtTime(note.vol * gainScale, now + note.delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + note.delay + note.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + note.delay);
        osc.stop(now + note.delay + note.dur + 0.02);
      }
    } catch {
      // Ignore synthesis failures
    }
  }, []);

  /** Soft low double-thud + [30, 30] vibrate */
  const playError = useCallback(() => {
    vibrate([30, 30]);
    if (!getSoundSnapshot()) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gainScale = prefersReducedMotion() ? 0.45 : 1;
      const thuds = [
        { start: 0, f0: 145, f1: 84, dur: 0.064 },
        { start: 0.09, f0: 126, f1: 72, dur: 0.08 },
      ];

      for (const t of thuds) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(t.f0, now + t.start);
        osc.frequency.exponentialRampToValueAtTime(t.f1, now + t.start + t.dur);
        gain.gain.setValueAtTime(0.072 * gainScale, now + t.start);
        gain.gain.exponentialRampToValueAtTime(0.001, now + t.start + t.dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + t.start);
        osc.stop(now + t.start + t.dur + 0.015);
      }
    } catch {
      // Ignore synthesis failures
    }
  }, []);

  const toggleSound = useCallback(() => {
    const next = !getSoundSnapshot();
    setSoundEnabled(next);
    if (next) {
      ensureAudioContext();
      playTap();
    } else {
      vibrate(6);
    }
  }, [playTap, setSoundEnabled]);

  const value = useMemo<FeedbackContextValue>(
    () => ({
      soundEnabled,
      toggleSound,
      setSoundEnabled,
      playTap,
      playTick,
      playAdmit,
      playConfirm,
      playError,
    }),
    [soundEnabled, toggleSound, setSoundEnabled, playTap, playTick, playAdmit, playConfirm, playError]
  );

  return createElement(SoundContext.Provider, { value }, children);
}

export function useFeedback(): FeedbackContextValue {
  return useContext(SoundContext);
}
