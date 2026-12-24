"use client";

import type { EmoteId } from "@/shared/emotes";

/**
 * Emote sound effects, synthesised with the Web Audio API (no audio files).
 * Browsers only allow audio after a user gesture, so the context is created
 * lazily and resumed on the first pointer/key press.
 */

const MUTE_KEY = "aceydeucey:muted";
let ctx: AudioContext | null = null;
let master: GainNode | null = null;

function audio(): { ac: AudioContext; out: GainNode } | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ac: ctx, out: master! };
}

/** Call once on mount: unlocks audio on the first interaction. */
export function primeAudio(): () => void {
  const stop = () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  const unlock = () => {
    const a = audio();
    if (a) preloadSamples(a.ac);
    stop();
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  return stop;
}

export function isMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* ignore */
  }
}

// ───────────────────────────── building blocks ─────────────────────────────

type Wave = OscillatorType;

/** A tone with an attack/decay envelope and an optional pitch glide. */
function tone(
  ac: AudioContext,
  out: AudioNode,
  { at, dur, freq, to, type = "sine", vol = 0.4, attack = 0.01 }: {
    at: number;
    dur: number;
    freq: number;
    to?: number;
    type?: Wave;
    vol?: number;
    attack?: number;
  },
): OscillatorNode {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(out);
  osc.start(at);
  osc.stop(at + dur + 0.05);
  return osc;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(ac: AudioContext): AudioBuffer {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ac.sampleRate) {
    noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

/** A filtered noise burst. */
function burst(
  ac: AudioContext,
  out: AudioNode,
  { at, dur, freq, to, q = 1, type = "bandpass", vol = 0.5 }: {
    at: number;
    dur: number;
    freq: number;
    to?: number;
    q?: number;
    type?: BiquadFilterType;
    vol?: number;
  },
): void {
  const src = ac.createBufferSource();
  src.buffer = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, at);
  if (to !== undefined) f.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * 0.5);
  src.stop(at + dur + 0.05);
}

// ───────────────────────────── the sounds ─────────────────────────────

const SOUNDS: Record<EmoteId, (ac: AudioContext, out: AudioNode, t: number) => void> = {
  // Clown bulb horn: "honk honk HOOONK" — reedy, nasal, with a pitch scoop on each squeeze.
  clown: (ac, out, t) => {
    const honk = (at: number, dur: number, pitch: number, vol: number) => {
      // Nasal "horn" formants.
      const body = ac.createBiquadFilter();
      body.type = "bandpass";
      body.frequency.value = 1150;
      body.Q.value = 2.2;
      const bite = ac.createBiquadFilter();
      bite.type = "peaking";
      bite.frequency.value = 2400;
      bite.gain.value = 9;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
      g.gain.setValueAtTime(vol, at + dur * 0.75);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      body.connect(bite).connect(g).connect(out);

      // Two slightly detuned reeds, scooping up into the note then sagging as the bulb empties.
      for (const [type, detune] of [
        ["sawtooth", 0],
        ["square", 14],
      ] as const) {
        const osc = ac.createOscillator();
        osc.type = type;
        osc.detune.value = detune;
        osc.frequency.setValueAtTime(pitch * 0.7, at);
        osc.frequency.exponentialRampToValueAtTime(pitch, at + 0.04);
        osc.frequency.exponentialRampToValueAtTime(pitch * 0.92, at + dur);
        const wobble = ac.createOscillator();
        const wobbleGain = ac.createGain();
        wobble.frequency.value = 28;
        wobbleGain.gain.value = pitch * 0.02;
        wobble.connect(wobbleGain).connect(osc.frequency);
        osc.connect(body);
        osc.start(at);
        wobble.start(at);
        osc.stop(at + dur + 0.05);
        wobble.stop(at + dur + 0.05);
      }
      // Rubber-bulb squeak / air hiss on the squeeze.
      burst(ac, out, { at, dur: 0.06, freq: 3500, q: 3, vol: 0.12 });
    };
    honk(t, 0.16, 392, 0.5);
    honk(t + 0.22, 0.16, 392, 0.5);
    honk(t + 0.46, 0.42, 330, 0.55);
  },
  // Low, wobbly raspberry.
  poop: (ac, out, t) => {
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(95, t);
    osc.frequency.linearRampToValueAtTime(70, t + 0.55);
    const lfo = ac.createOscillator();
    const lfoGain = ac.createGain();
    lfo.frequency.value = 22;
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain).connect(osc.frequency);
    const f = ac.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 600;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.03);
    g.gain.setValueAtTime(0.5, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(f).connect(g).connect(out);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 0.65);
    lfo.stop(t + 0.65);
  },
  // Wet splat.
  tomato: (ac, out, t) => {
    burst(ac, out, { at: t, dur: 0.3, freq: 1200, to: 200, type: "lowpass", q: 2, vol: 0.8 });
    tone(ac, out, { at: t, dur: 0.12, freq: 160, to: 50, type: "sine", vol: 0.5 });
  },
  // "Ha-ha-ha-ha" falling in pitch.
  laugh: (ac, out, t) => {
    const f = ac.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 900;
    f.Q.value = 1.5;
    f.connect(out);
    for (let i = 0; i < 5; i++) {
      const p = 340 - i * 18;
      tone(ac, f, { at: t + i * 0.13, dur: 0.1, freq: p, to: p * 0.85, type: "sawtooth", vol: 0.6 });
    }
  },
  // Sad trombone: "wah wah wah waaah".
  sad: (ac, out, t) => {
    const f = ac.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 1100;
    f.connect(out);
    const notes = [293.66, 277.18, 261.63];
    notes.forEach((n, i) => tone(ac, f, { at: t + i * 0.32, dur: 0.3, freq: n, to: n * 0.97, type: "sawtooth", vol: 0.3, attack: 0.04 }));
    const last = tone(ac, f, { at: t + 0.96, dur: 0.9, freq: 246.94, to: 233, type: "sawtooth", vol: 0.3, attack: 0.05 });
    const vib = ac.createOscillator();
    const vibGain = ac.createGain();
    vib.frequency.value = 6;
    vibGain.gain.value = 6;
    vib.connect(vibGain).connect(last.frequency);
    vib.start(t + 1.1);
    vib.stop(t + 1.9);
  },
  // A short round of applause.
  clap: (ac, out, t) => {
    for (let i = 0; i < 6; i++) {
      burst(ac, out, { at: t + i * 0.11 + Math.random() * 0.03, dur: 0.07, freq: 1500 + Math.random() * 600, q: 1.2, vol: 0.7 });
    }
  },
  // Whoosh.
  fire: (ac, out, t) => {
    burst(ac, out, { at: t, dur: 0.7, freq: 300, to: 3000, q: 0.8, vol: 0.6 });
    burst(ac, out, { at: t + 0.05, dur: 0.6, freq: 150, to: 600, type: "lowpass", vol: 0.4 });
  },
  // Cash-register "cha-ching".
  money: (ac, out, t) => {
    burst(ac, out, { at: t, dur: 0.08, freq: 5000, type: "highpass", vol: 0.4 });
    for (const [f, d] of [
      [1568, 0.6],
      [2093, 0.7],
      [2637, 0.5],
    ] as const) {
      tone(ac, out, { at: t + 0.12, dur: d, freq: f, type: "triangle", vol: 0.22 });
    }
  },
  // Sparkly rising chime.
  heart: (ac, out, t) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ac, out, { at: t + i * 0.09, dur: 0.5, freq: f, type: "sine", vol: 0.25 }));
  },
};

// ───────────────────────────── recorded clips ─────────────────────────────

/**
 * Emotes that play a recorded clip from /public instead of a synthesised sound.
 * Candidates are tried in order; if none loads, the synthesised sound is used.
 */
const SAMPLES: Partial<Record<EmoteId, string[]>> = {
  clown: ["/sounds/clown.mp3", "/sounds/clown.wav"],
};

const sampleCache = new Map<EmoteId, Promise<AudioBuffer | null>>();

function loadSample(ac: AudioContext, id: EmoteId): Promise<AudioBuffer | null> {
  const urls = SAMPLES[id];
  if (!urls) return Promise.resolve(null);
  let p = sampleCache.get(id);
  if (!p) {
    p = (async () => {
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          return await ac.decodeAudioData(await res.arrayBuffer());
        } catch {
          /* try the next candidate */
        }
      }
      return null;
    })();
    sampleCache.set(id, p);
  }
  return p;
}

function preloadSamples(ac: AudioContext): void {
  for (const id of Object.keys(SAMPLES) as EmoteId[]) void loadSample(ac, id);
}

export function playEmoteSound(id: EmoteId): void {
  if (isMuted()) return;
  const a = audio();
  if (!a || a.ac.state !== "running") return;
  const { ac, out } = a;
  if (!SAMPLES[id]) {
    SOUNDS[id]?.(ac, out, ac.currentTime + 0.01);
    return;
  }
  void loadSample(ac, id).then((buffer) => {
    if (!buffer) {
      SOUNDS[id]?.(ac, out, ac.currentTime + 0.01);
      return;
    }
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.connect(out);
    src.start();
  });
}
