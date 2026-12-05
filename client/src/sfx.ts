import { useEffect } from 'react';
import { getPrefs } from './prefs';

/*
 * Effets sonores et musique d'ambiance, synthétisés avec Web Audio (aucun fichier à télécharger).
 * Tout est silencieux si les sons / la musique sont coupés dans les Paramètres de jeu.
 */

let ctx: AudioContext | null = null;
function audio() {
  if (!ctx) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
  }
  ctx.resume().catch(() => {});
  return ctx;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.12) {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  const t = a.currentTime + start;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const SOUNDS: Record<string, () => void> = {
  click: () => tone(660, 0, 0.06, 'triangle', 0.06),
  flip: () => tone(520, 0, 0.08, 'triangle', 0.07),
  ok: () => {
    tone(660, 0, 0.12);
    tone(880, 0.09, 0.16);
  },
  bad: () => tone(180, 0, 0.22, 'sawtooth', 0.06),
  win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.11, 0.25)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.14, 0.3, 'triangle')),
};

export function sfx(name: keyof typeof SOUNDS) {
  if (!getPrefs().sound) return;
  try {
    SOUNDS[name]?.();
  } catch {
    /* audio indisponible */
  }
}

/* ---------- musique d'ambiance douce (boucle d'arpèges) ---------- */
let musicTimer: number | undefined;
let musicGain: GainNode | null = null;
const CHORDS = [
  [261.6, 329.6, 392.0],
  [220.0, 261.6, 329.6],
  [174.6, 220.0, 261.6],
  [196.0, 246.9, 293.7],
];

function startMusic() {
  const a = audio();
  if (!a || musicTimer) return;
  musicGain = a.createGain();
  musicGain.gain.value = 0.035;
  musicGain.connect(a.destination);
  let step = 0;
  const play = () => {
    if (!musicGain || !ctx) return;
    const chord = CHORDS[Math.floor(step / 4) % CHORDS.length];
    const f = chord[step % 3] * (step % 4 === 3 ? 2 : 1);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    o.connect(g).connect(musicGain);
    o.start(t);
    o.stop(t + 1.3);
    step++;
  };
  play();
  musicTimer = window.setInterval(play, 450);
}

function stopMusic() {
  window.clearInterval(musicTimer);
  musicTimer = undefined;
  musicGain?.disconnect();
  musicGain = null;
}

/** Musique d'ambiance pendant une partie (si activée dans les Paramètres). */
export function useMusic(active: boolean, enabled: boolean) {
  useEffect(() => {
    if (active && enabled) startMusic();
    else stopMusic();
    return () => stopMusic();
  }, [active, enabled]);
}
