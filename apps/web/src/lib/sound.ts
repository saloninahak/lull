import { isSfxOn } from './prefs';

/**
 * tiny, soft, tactile sounds (readme 3.6): a wooden tick for a piece, a
 * pencil scratch for a line, a gentle chime for a box or a win. all made
 * with the web audio api, so there are no files and no dependency. under
 * 200ms, low volume, off by default. nothing here ever blocks play.
 */

export type Cue =
  | 'tick'   // a piece placed, a disc dropped
  | 'line'   // a line or stroke drawn (squares, sim, zip, word search)
  | 'chime'  // a box, a mill, a word found, a cell filled
  | 'turn'   // the turn comes to you
  | 'win'    // you won
  | 'lose'   // you lost
  | 'pop'    // a small ui press
  | 'cross'  // an x, two quick pencil strokes
  | 'ring'   // an o, one pencil loop
  | 'strike' // a line struck through a win
  | 'erase'  // a mark rubbed out
  | 'stamp'  // a sticker pressed on: a box taken, a number daubed, a tile set down
  | 'pip';   // a letter turning up

let ctx: AudioContext | null = null;
let bus: GainNode | null = null;
let busyUntil = 0;

type AudioWindow = typeof window & { webkitAudioContext?: typeof AudioContext };

function audio(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    bus = ctx.createGain();
    bus.gain.value = 0.5;
    bus.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/**
 * call on the first pointer/key event. creates the AudioContext and
 * resumes it so the very first cue is heard.
 */
export function primeSound(): void {
  const c = audio();
  if (c && c.state === 'suspended') void c.resume();
}

function note(
  c: AudioContext,
  at: number,
  type: OscillatorType,
  from: number,
  to: number,
  dur: number,
  peak: number,
) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(bus!);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** noise through a band that slides from `from` to `to`: a pencil on paper, a hand rubbing out */
type Rub = { rub: true; from: number; to: number; q: number; dur: number; peak: number; at?: number };
type Tone = { type: OscillatorType; from: number; to: number; dur: number; peak: number; at?: number };
type Voice = Tone | Rub;

let grain: AudioBuffer | null = null;

/** a second of white noise, made once and reused */
function noise(c: AudioContext): AudioBuffer {
  if (grain && grain.sampleRate === c.sampleRate) return grain;
  const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  grain = buffer;
  return buffer;
}

function rub(c: AudioContext, at: number, v: Rub) {
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.Q.value = v.q;
  band.frequency.setValueAtTime(v.from, at);
  band.frequency.exponentialRampToValueAtTime(v.to, at + v.dur);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(v.peak, at + Math.min(0.015, v.dur * 0.3));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + v.dur);
  src.connect(band).connect(gain).connect(bus!);
  // start somewhere different in the noise each time, so no two strokes are the same
  src.start(at, Math.random() * 0.5);
  src.stop(at + v.dur + 0.02);
}

const CUES: Record<Cue, Voice[]> = {
  tick:  [{ type: 'triangle', from: 320, to: 180, dur: 0.07, peak: 0.16 }],
  line:  [{ type: 'sawtooth', from: 220, to: 160, dur: 0.1,  peak: 0.05 }],
  chime: [
    { type: 'sine', from: 660, to: 660, dur: 0.12, peak: 0.12 },
    { type: 'sine', from: 988, to: 988, dur: 0.14, peak: 0.1, at: 0.06 },
  ],
  turn: [{ type: 'sine', from: 520, to: 520, dur: 0.13, peak: 0.09 }],
  win: [
    { type: 'sine', from: 523, to: 523, dur: 0.16, peak: 0.13 },
    { type: 'sine', from: 659, to: 659, dur: 0.16, peak: 0.12, at: 0.1 },
    { type: 'sine', from: 784, to: 784, dur: 0.22, peak: 0.12, at: 0.2 },
  ],
  lose: [
    { type: 'sine', from: 392, to: 392, dur: 0.16, peak: 0.1 },
    { type: 'sine', from: 294, to: 294, dur: 0.2,  peak: 0.09, at: 0.1 },
  ],
  pop: [{ type: 'triangle', from: 440, to: 440, dur: 0.05, peak: 0.08 }],
  // two quick strokes, then the pencil tip settling on the page
  cross: [
    { rub: true, from: 4300, to: 3000, q: 1.5, dur: 0.07, peak: 0.3 },
    { rub: true, from: 4700, to: 3200, q: 1.5, dur: 0.07, peak: 0.27, at: 0.095 },
    { type: 'triangle', from: 250, to: 150, dur: 0.05, peak: 0.06, at: 0.17 },
  ],
  // one longer loop
  ring: [
    { rub: true, from: 3700, to: 2300, q: 1.3, dur: 0.17, peak: 0.3 },
    { type: 'triangle', from: 240, to: 150, dur: 0.05, peak: 0.06, at: 0.18 },
  ],
  // a long, quick stroke across the whole row
  strike: [{ rub: true, from: 5400, to: 2600, q: 1.1, dur: 0.3, peak: 0.34 }],
  // a hand rubbing back and forth, lower and softer than a pencil
  erase: [
    { rub: true, from: 1600, to: 1000, q: 0.7, dur: 0.12, peak: 0.26 },
    { rub: true, from: 1400, to: 900, q: 0.7, dur: 0.12, peak: 0.22, at: 0.13 },
  ],
  // a thumb pressing a sticker down: a low, soft knock and a breath of paper
  stamp: [
    { type: 'triangle', from: 210, to: 105, dur: 0.08, peak: 0.13 },
    { rub: true, from: 1300, to: 700, q: 0.9, dur: 0.05, peak: 0.1 },
  ],
  // one small, bright note
  pip: [{ type: 'sine', from: 1180, to: 1320, dur: 0.06, peak: 0.05 }],
};

/**
 * play a cue if sound is on. also primes the context on the calling
 * gesture, so the very first cue after turning sound on is heard.
 */
export function play(cue: Cue): void {
  if (!isSfxOn()) return;
  primeSound();
  const c = audio();
  if (!c || !bus || c.state !== 'running') return;
  const start = Math.max(c.currentTime, busyUntil - 0.04);
  let end = start;
  for (const v of CUES[cue]) {
    const at = start + (v.at ?? 0);
    if ('rub' in v) rub(c, at, v);
    else note(c, at, v.type, v.from, v.to, v.dur, v.peak);
    end = Math.max(end, at + v.dur);
  }
  busyUntil = end;
}
