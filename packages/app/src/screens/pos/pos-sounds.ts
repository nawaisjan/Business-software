import { usePosPrefs } from "./pos-prefs";

/** [frequency Hz, seconds] per note: a short high beep for "added", a low double buzz for a problem. */
const TONES = {
  ok: { wave: "sine", notes: [[1046, 0.07]] },
  error: { wave: "square", notes: [[196, 0.11], [165, 0.16]] },
} as const satisfies Record<string, { wave: OscillatorType; notes: readonly (readonly [number, number])[] }>;

let audio: AudioContext | null = null;

/**
 * The register's feedback sounds (plans/research/pos-ui.md), made with Web Audio so there are
 * no files to ship. Silent when switched off on this till, before the browser allows audio
 * (it needs a first click or key press), or on a device without audio. Never throws.
 */
export function playPosSound(kind: keyof typeof TONES): void {
  if (!usePosPrefs.getState().sounds) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume().catch(() => undefined);
    const { wave, notes } = TONES[kind];
    let at = audio.currentTime;
    for (const [frequency, seconds] of notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);
      osc.stop(at + seconds + 0.02);
      at += seconds;
    }
  } catch {
    // No audio on this device.
  }
}
