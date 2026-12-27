// Tiny synthesized sound effects (no files): blips, chimes, whooshes and a soft engine hum.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function unlockAudio(): void {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.3, slide = 0, delay = 0): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur: number, vol = 0.2, from = 800, to = 200): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

export const sfx = {
  click: () => tone(660, 0.08, 'triangle', 0.2),
  scanTick: () => tone(1200, 0.05, 'sine', 0.08),
  scanDone: () => {
    tone(880, 0.12, 'triangle', 0.25);
    tone(1320, 0.2, 'triangle', 0.25, 0, 0.1);
  },
  pickup: () => {
    tone(740, 0.08, 'square', 0.12);
    tone(1110, 0.14, 'square', 0.12, 0, 0.07);
  },
  mine: () => tone(300 + Math.random() * 200, 0.06, 'sawtooth', 0.06),
  jump: () => tone(320, 0.18, 'triangle', 0.2, 300),
  land: () => noise(0.5, 0.25, 600, 120),
  whoosh: () => noise(1.4, 0.3, 300, 2000),
  quest: () => {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.25, 0, i * 0.11));
  },
  deny: () => tone(200, 0.25, 'square', 0.12, -60),
  /** A new place: a short rising call. */
  discover: () => {
    [392, 523, 659].forEach((f, i) => tone(f, 0.35, 'sine', 0.22, 0, i * 0.12));
  },
  /** An echo stone: a soft bell with a long tail. */
  echo: () => {
    tone(784, 1.4, 'sine', 0.22);
    tone(1176, 1.1, 'sine', 0.12, 0, 0.05);
    tone(1568, 0.8, 'sine', 0.06, 0, 0.1);
  },
  bounce: () => tone(220, 0.35, 'sine', 0.3, 500),
  /** One of the singing flowers: a pentatonic note. */
  chime: (i: number) => {
    const f = [523, 587, 659, 784, 880, 1046, 1175, 1318][i % 8];
    tone(f, 0.8, 'sine', 0.2);
    tone(f * 2, 0.4, 'triangle', 0.05);
  },
  geyser: () => noise(0.9, 0.25, 1500, 400),
  splash: () => noise(0.45, 0.2, 1600, 500),
  ring: () => {
    tone(988, 0.12, 'triangle', 0.25);
    tone(1480, 0.18, 'triangle', 0.2, 0, 0.07);
  },
  medal: () => {
    [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'square', 0.12, 0, i * 0.09));
  },
  bump: () => {
    noise(0.3, 0.3, 500, 100);
    tone(110, 0.2, 'square', 0.15, -40);
  },
  lowAir: () => {
    tone(880, 0.1, 'square', 0.1);
    tone(660, 0.12, 'square', 0.1, 0, 0.14);
  },
  craft: () => {
    [392, 523, 659, 784].forEach((f, i) => tone(f, 0.18, 'triangle', 0.22, 0, i * 0.07));
    noise(0.25, 0.12, 3000, 800);
  },
  /** The glide board: on, off, down again, a full turn landed, and an edge that catches. */
  boardOn: () => tone(240, 0.3, 'triangle', 0.2, 320),
  boardOff: () => tone(520, 0.25, 'triangle', 0.16, -300),
  touch: () => noise(0.25, 0.16, 900, 250),
  spin: () => {
    tone(784, 0.12, 'triangle', 0.22);
    tone(1175, 0.22, 'triangle', 0.2, 0, 0.08);
  },
  skid: () => noise(0.45, 0.24, 2200, 600),
  wind: () => noise(2.5, 0.18, 400, 900),
  /** Knuckles on thick ice: two dull knocks. */
  knock: () => {
    tone(150, 0.12, 'triangle', 0.35, -40);
    tone(140, 0.12, 'triangle', 0.35, -40, 0.2);
  },
  /** The giant's bells: one note each. */
  bell: (i: number) => {
    const f = [392, 494, 587, 784][i];
    tone(f, 1.3, 'sine', 0.24);
    tone(f * 2.4, 0.5, 'sine', 0.06);
  },
  /** One of the jewels answers: lit, or not. */
  jewel: (on: boolean) => {
    if (on) [880, 1318].forEach((f, i) => tone(f, 0.5, 'triangle', 0.16, 0, i * 0.08));
    else tone(150, 0.35, 'triangle', 0.22, -60);
  },
  /** A firework far up. */
  burst: () => {
    noise(0.9, 0.16, 900, 140);
    tone(90, 0.35, 'sine', 0.2, -50);
  },
  /** The giant wakes: its whole song in deep, rising chords. */
  waking: () => {
    [130.8, 164.8, 196, 261.6, 329.6, 392, 523.3].forEach((f, i) => tone(f, 3.2, 'sine', 0.14, 0, i * 0.35));
    noise(2.5, 0.12, 300, 900);
  },
  /** The sleeping giant: a long, low, rumbling snore. */
  snore: () => {
    noise(1.8, 0.3, 260, 90);
    tone(62, 1.6, 'sawtooth', 0.07, 24);
  },
  /** Ice rushing past, the sun drawing breath, and the sun blowing. */
  icePast: () => noise(0.35, 0.16, 2600, 900),
  sunWarn: () => {
    [330, 330, 330].forEach((f, i) => tone(f, 0.22, 'triangle', 0.16, 60, i * 0.8));
    tone(82, 2.6, 'sine', 0.16, 120);
  },
  sunBlow: () => {
    noise(1.2, 0.36, 500, 2600);
    tone(70, 1.1, 'sine', 0.2, -20);
  },
  /** The sky whale sings: long, sliding, deep, and softer from far off. */
  whale: (near = 1) => {
    const v = 0.05 + 0.13 * near;
    tone(98, 2.6, 'sine', v, 62);
    tone(196, 2.4, 'sine', v * 0.45, 122, 0.15);
    tone(147, 2.2, 'sine', v * 0.8, -58, 2.1);
    tone(294, 1.8, 'sine', v * 0.3, -110, 2.3);
  },
  /** It has smelt stardust and is going down: two short, rising calls. */
  whaleDip: (near = 1) => {
    tone(165, 0.7, 'sine', 0.06 + 0.14 * near, 110);
    tone(196, 0.9, 'sine', 0.06 + 0.14 * near, 160, 0.6);
  },
  /** The three puffs before it blows: each a step higher, so the fourth beat can be felt coming. */
  whalePuff: (n: number, near = 1) => {
    noise(0.16, 0.05 + 0.13 * near, 700 + n * 260, 420);
    tone([0, 220, 262, 330][n], 0.2, 'triangle', 0.05 + 0.15 * near);
  },
  whaleBreath: (near = 1) => noise(1.1, 0.06 + 0.26 * near, 500, 1500),
  /** The sand serpent: sand rolling, its call before a leap, up out of the sand, and down into it. */
  serpentRoll: (near = 1) => noise(0.7, 0.02 + 0.13 * near, 260, 180),
  serpentCall: (near = 1) => {
    const v = 0.05 + 0.13 * near;
    tone(147, 0.5, 'triangle', v, 90);
    tone(220, 0.9, 'triangle', v, 150, 0.45);
    tone(110, 1.3, 'sine', v, 60, 0.1);
  },
  serpentLeap: (near = 1) => {
    noise(1.4, 0.05 + 0.25 * near, 400, 1600);
    tone(98, 1.6, 'sine', 0.05 + 0.12 * near, 120);
  },
  serpentDive: (near = 1) => {
    noise(1.1, 0.05 + 0.3 * near, 900, 120);
    tone(80, 0.6, 'sine', 0.05 + 0.2 * near, -40);
  },
  /** The hill that walks: a heavy step, a mild low call, and a sneeze (in, in, and out). */
  /** The lost probe calls: two short notes, as its ring runs past you. */
  probeCall: (near = 1) => {
    tone(1318, 0.09, 'square', 0.02 + 0.08 * near);
    tone(1760, 0.16, 'square', 0.02 + 0.08 * near, 0, 0.13);
  },
  hillStep: (near = 1) => tone(58, 0.22, 'sine', 0.05 + 0.2 * near, -18),
  hillCall: (near = 1) => {
    const v = 0.05 + 0.12 * near;
    tone(110, 1.1, 'triangle', v, -22);
    tone(82, 1.4, 'sine', v, 10, 0.2);
  },
  hillSniff: (near = 1) => {
    noise(0.45, 0.03 + 0.1 * near, 500, 1400);
    noise(0.6, 0.03 + 0.12 * near, 600, 2000);
    tone(140, 0.5, 'triangle', 0.04 + 0.08 * near, 60, 0.9);
    tone(165, 0.5, 'triangle', 0.04 + 0.08 * near, 90, 1.4);
  },
  hillSneeze: (near = 1) => {
    noise(0.7, 0.1 + 0.35 * near, 2200, 200);
    tone(230, 0.5, 'sawtooth', 0.04 + 0.08 * near, -150);
  },
  /** A little one is home: a happy squeak, higher for each. */
  littleHome: (n: number) => {
    tone(520 + n * 45, 0.12, 'triangle', 0.16, 180);
    tone(700 + n * 45, 0.16, 'triangle', 0.14, 220, 0.11);
  },
  /** The glimmer under the ice: a low, round call through the ice, a gasp, and its thanks. */
  deepCall: (near = 1) => {
    const v = 0.05 + 0.12 * near;
    tone(131, 0.8, 'sine', v, 40);
    tone(175, 1.3, 'sine', v, -50, 0.55);
    tone(350, 0.9, 'sine', v * 0.3, -90, 0.6);
  },
  deepGasp: (near = 1, left = 1) => {
    tone(150 - 50 * (1 - left), 0.28, 'sine', 0.04 + 0.14 * near, 60);
    noise(0.22, 0.02 + 0.05 * near, 500, 900);
  },
  deepThanks: () => {
    noise(1.5, 0.26, 700, 200);
    [262, 330, 392, 523].forEach((f, i) => tone(f, 0.7, 'sine', 0.13, 30, 0.5 + i * 0.16));
  },
  /** Ice: a tap, a crack, and all the way through. */
  iceCrack: (power: number) => {
    noise(0.12 + 0.3 * power, 0.12 + 0.2 * Math.min(1, power), 3200, 700);
    tone(520 - 260 * Math.min(1, power), 0.18, 'square', 0.05 + 0.06 * power, -200);
    if (power > 0.3) tone(90, 0.4, 'sine', 0.2 * Math.min(1, power), -40);
  },
  iceBreak: () => {
    noise(0.9, 0.4, 2600, 200);
    [1568, 1175, 1976, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.09, -300, i * 0.05));
    tone(70, 0.6, 'sine', 0.3, -30);
  },
  /** The sun disc spinning up: a bright rising run. */
  sunDisc: () => {
    [523, 659, 784, 988, 1175].forEach((f, i) => tone(f, 0.5, 'sine', 0.16, 0, i * 0.12));
  },
  /** A small creature pricks up its ears. */
  perk: () => tone(880, 0.16, 'sine', 0.2, 520),
  /** Something round rolls off. */
  roll: () => noise(0.7, 0.22, 700, 220),
  hop: () => tone(420, 0.2, 'triangle', 0.22, 260),
  /** Out of breath. */
  puff: () => {
    noise(0.18, 0.12, 900, 500);
    noise(0.18, 0.12, 900, 500);
    tone(300, 0.2, 'sine', 0.12, -60, 0.1);
  },
  ray: () => {
    [392, 494, 587, 740].forEach((f, i) => tone(f, 0.4, 'sine', 0.12, 40, i * 0.09));
  },
  /** Claws rattling: a warning. */
  rattle: () => {
    for (let i = 0; i < 7; i++) tone(i % 2 ? 1500 : 1150, 0.05, 'square', 0.08, 0, i * 0.09);
  },
  stuck: () => {
    tone(160, 0.18, 'square', 0.14, -50);
    tone(700, 0.5, 'sine', 0.12, -300, 0.12);
  },
  /** Tass: glad (up) or worried (down). */
  yip: (glad: boolean) => {
    tone(glad ? 620 : 700, 0.11, 'triangle', 0.24, glad ? 340 : -260);
    tone(glad ? 760 : 520, 0.13, 'triangle', 0.22, glad ? 420 : -200, 0.14);
  },
  munch: () => {
    for (let i = 0; i < 3; i++) tone(260 + i * 30, 0.07, 'sawtooth', 0.09, -90, i * 0.11);
    tone(784, 0.2, 'sine', 0.18, 120, 0.36);
  },
  dig: () => noise(1.4, 0.18, 900, 350),
  /** The engine: a hollow bump, a cough that rises, and off. */
  thud: (power: number) => {
    tone(130, 0.22, 'triangle', 0.1 + 0.22 * power, -50);
    noise(0.1, 0.05 + 0.1 * power, 1200, 400);
  },
  cough: () => {
    for (let i = 0; i < 7; i++) tone(95 + i * 16, 0.12, 'sawtooth', 0.12, 30, i * 0.21);
    tone(180, 1.6, 'sine', 0.12, 700);
  },
  kick: () => {
    noise(0.8, 0.34, 700, 180);
    tone(240, 0.5, 'sawtooth', 0.16, -170);
  },
  sand: () => noise(0.3, 0.1, 1800, 700),
  /** The way lamps, one note higher for each nearer home. */
  wayLamp: (n: number) => {
    const f = [392, 440, 523, 587, 659, 784][Math.min(5, Math.max(0, n))];
    tone(f, 0.6, 'triangle', 0.24);
    tone(f * 1.5, 0.8, 'sine', 0.16, 0, 0.12);
    tone(f * 2, 0.9, 'sine', 0.1, 0, 0.24);
  },
  lamp: () => {
    tone(523, 0.5, 'sine', 0.16, 130);
    tone(1046, 0.6, 'sine', 0.08, 0, 0.12);
  },
  moth: () => tone(988, 0.4, 'sine', 0.12, 90),
  mothLow: () => {
    [988, 1175, 1480].forEach((f, i) => tone(f, 0.5, 'sine', 0.13, 0, i * 0.1));
  },
  /** Ice giving way. */
  crack: () => {
    noise(0.12, 0.25, 2600, 1200);
    noise(0.35, 0.2, 900, 300);
  },
  /** A stone hitting the floor. */
  drop: () => {
    tone(110, 0.2, 'triangle', 0.3, -50);
    noise(0.2, 0.22, 700, 250);
  },
  star: () => {
    [784, 988, 1318].forEach((f, i) => tone(f, 0.35, 'triangle', 0.16, 0, i * 0.09));
  },
  /** An old engine trying to start. */
  sputter: () => {
    for (let i = 0; i < 5; i++) tone(90 + i * 12, 0.08, 'square', 0.1, 20, i * 0.11);
  },
  pop: () => {
    noise(0.35, 0.3, 2200, 300);
    tone(180, 0.25, 'triangle', 0.25, 260);
  },
};

let noiseBuf: AudioBuffer | null = null;
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

interface Hum {
  osc: OscillatorNode;
  osc2: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  rumble: GainNode;
  rumbleFilter: BiquadFilterNode;
  whine: OscillatorNode;
  whineGain: GainNode;
}
let engine: Hum | null = null;

/** Engine sound; level 0..1 (0 = silent). A warbling hum, a rumble of air and a whine on boost. */
export function setHum(level: number, boost: boolean): void {
  if (!ctx || !master) return;
  if (!engine) {
    const c = ctx;
    const osc = c.createOscillator();
    const osc2 = c.createOscillator();
    const gain = c.createGain();
    const filter = c.createBiquadFilter();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.value = 55;
    osc2.frequency.value = 82;
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    filter.Q.value = 4;
    gain.gain.value = 0;
    // a slow wobble makes it chug like a little toy rocket
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 7;
    lfoGain.gain.value = 4;
    lfo.connect(lfoGain).connect(osc.frequency);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(master);
    // rumble: filtered noise
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    src.loop = true;
    const rumbleFilter = c.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 400;
    const rumble = c.createGain();
    rumble.gain.value = 0;
    src.connect(rumbleFilter).connect(rumble).connect(master);
    // boost whine
    const whine = c.createOscillator();
    whine.type = 'square';
    whine.frequency.value = 330;
    const wf = c.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 900;
    const whineGain = c.createGain();
    whineGain.gain.value = 0;
    whine.connect(wf).connect(whineGain).connect(master);
    for (const o of [osc, osc2, lfo, whine]) o.start();
    src.start();
    engine = { osc, osc2, gain, filter, rumble, rumbleFilter, whine, whineGain };
  }
  const e = engine;
  const t = ctx.currentTime;
  e.gain.gain.setTargetAtTime(level * 0.11, t, 0.15);
  e.osc.frequency.setTargetAtTime(48 + level * 34 + (boost ? 26 : 0), t, 0.2);
  e.osc2.frequency.setTargetAtTime(72 + level * 50 + (boost ? 40 : 0), t, 0.2);
  e.filter.frequency.setTargetAtTime(240 + level * 420 + (boost ? 600 : 0), t, 0.2);
  e.rumble.gain.setTargetAtTime(level * (boost ? 0.16 : 0.07), t, 0.2);
  e.rumbleFilter.frequency.setTargetAtTime(300 + level * 500 + (boost ? 900 : 0), t, 0.2);
  e.whineGain.gain.setTargetAtTime(boost && level > 0 ? 0.025 : 0, t, 0.25);
  e.whine.frequency.setTargetAtTime(boost ? 520 : 300, t, 0.6);
}

let glide: { wind: GainNode; tone: BiquadFilterNode; hum: GainNode; osc: OscillatorNode } | null = null;

/** The glide board: wind that rises with speed (0..1) and a soft hum, deeper while you are heavy. */
export function setGlide(level: number, heavy: boolean, air: boolean): void {
  if (!ctx || !master || (!glide && level <= 0)) return;
  if (!glide) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    src.loop = true;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.Q.value = 0.8;
    const wind = ctx.createGain();
    wind.gain.value = 0;
    src.connect(tone).connect(wind).connect(master);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const hum = ctx.createGain();
    hum.gain.value = 0;
    osc.connect(hum).connect(master);
    src.start();
    osc.start();
    glide = { wind, tone, hum, osc };
  }
  const t = ctx.currentTime;
  glide.wind.gain.setTargetAtTime(level * level * 0.3, t, 0.12);
  glide.tone.frequency.setTargetAtTime(350 + level * 1500 + (air ? 350 : 0), t, 0.12);
  glide.hum.gain.setTargetAtTime(level > 0 ? (air ? 0.012 : 0.04) : 0, t, 0.1);
  glide.osc.frequency.setTargetAtTime((heavy ? 70 : 105) + level * 80, t, 0.1);
}

// ------------------------------------------------------------------ music
// Little synthesized loops per area: a soft pad, a bass, an arpeggio, a bell line and, for some
// areas, light drums. Each song is four bars of four chords (MIDI notes).

export type MusicArea = 'title' | 'feast' | 'space' | 'pebble' | 'bloom' | 'frost' | 'dune' | 'race';

interface Song {
  bpm: number;
  chords: number[][];
  arp: OscillatorType;
  pad: OscillatorType;
  drums: 0 | 1 | 2;
  bell: boolean;
  cutoff?: number;
}

const SONGS: Record<MusicArea, Song> = {
  title: { bpm: 80, chords: [[50, 57, 62, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 55, 60, 64]], arp: 'sine', pad: 'triangle', drums: 0, bell: true },
  feast: { bpm: 112, chords: [[48, 55, 60, 64], [43, 55, 59, 62], [45, 57, 60, 64], [41, 53, 57, 60]], arp: 'triangle', pad: 'triangle', drums: 1, bell: true },
  space: { bpm: 84, chords: [[50, 57, 62, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 55, 60, 64]], arp: 'sine', pad: 'sine', drums: 0, bell: true },
  pebble: { bpm: 100, chords: [[48, 55, 60, 64], [45, 52, 57, 60], [41, 53, 57, 60], [43, 55, 59, 62]], arp: 'triangle', pad: 'triangle', drums: 1, bell: true },
  bloom: { bpm: 116, chords: [[43, 55, 59, 62], [40, 52, 55, 59], [48, 55, 60, 64], [50, 57, 62, 66]], arp: 'square', pad: 'triangle', drums: 1, bell: false, cutoff: 1800 },
  frost: { bpm: 72, chords: [[45, 57, 60, 64], [41, 57, 60, 65], [48, 55, 60, 67], [43, 55, 59, 62]], arp: 'sine', pad: 'sine', drums: 0, bell: true },
  dune: { bpm: 92, chords: [[50, 57, 62, 65], [51, 58, 63, 67], [50, 57, 62, 65], [48, 55, 60, 63]], arp: 'sawtooth', pad: 'triangle', drums: 2, bell: false, cutoff: 1200 },
  race: { bpm: 140, chords: [[40, 52, 55, 59], [48, 55, 60, 64], [43, 55, 59, 62], [50, 57, 62, 66]], arp: 'square', pad: 'sawtooth', drums: 1, bell: false, cutoff: 2200 },
};

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

let musicOn = true;
let area: MusicArea | null = null;
let musicGain: GainNode | null = null;
let song: Song | null = null;
let nextStep = 0;
let stepIdx = 0;
let timer: number | null = null;

function note(dest: AudioNode, freq: number, at: number, dur: number, type: OscillatorType, vol: number, attack = 0.01, cutoff = 0): void {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  if (cutoff) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    o.connect(f).connect(g);
  } else o.connect(g);
  g.connect(dest);
  o.start(at);
  o.stop(at + dur + 0.05);
}

function drum(dest: AudioNode, at: number, kind: 'kick' | 'hat' | 'tom'): void {
  if (!ctx) return;
  if (kind === 'kick' || kind === 'tom') {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(kind === 'kick' ? 120 : 220, at);
    o.frequency.exponentialRampToValueAtTime(kind === 'kick' ? 45 : 110, at + 0.15);
    g.gain.setValueAtTime(kind === 'kick' ? 0.35 : 0.18, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + 0.25);
    return;
  }
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 6000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.06, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  src.connect(f).connect(g).connect(dest);
  src.start(at, Math.random());
  src.stop(at + 0.08);
}

// a fixed little bell melody pattern (chord tone index per 16th step, -1 = rest)
const BELL = [3, -1, -1, 2, -1, -1, 1, -1, 2, -1, -1, -1, 0, -1, 1, -1];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];

function schedule(): void {
  if (!ctx || !musicGain || !song) return;
  const sp = 60 / song.bpm / 4;
  while (nextStep < ctx.currentTime + 0.25) {
    const bar = Math.floor(stepIdx / 16) % 4;
    const st = stepIdx % 16;
    const ch = song.chords[bar];
    const at = nextStep;
    if (st === 0) for (const n of ch.slice(1)) note(musicGain, midi(n), at, sp * 16, song.pad, 0.035, 0.4, song.cutoff ?? 0);
    if (st === 0 || st === 8 || (song.drums && (st === 6 || st === 14))) note(musicGain, midi(ch[0] - 12), at, sp * 3, 'triangle', 0.12, 0.01);
    if (st % 2 === 0) note(musicGain, midi(ch[1 + (ARP[(st / 2) % 8] % 3)] + 12), at, sp * 1.8, song.arp, song.arp === 'sine' ? 0.05 : 0.025, 0.005, song.cutoff ?? 0);
    if (song.bell && BELL[st] >= 0 && bar % 2 === 1) note(musicGain, midi(ch[BELL[st]] + 24), at, sp * 6, 'sine', 0.04, 0.005);
    if (song.drums === 1) {
      if (st === 0 || st === 8) drum(musicGain, at, 'kick');
      if (st % 4 === 2) drum(musicGain, at, 'hat');
    } else if (song.drums === 2) {
      if (st === 0 || st === 10) drum(musicGain, at, 'tom');
      if (st === 4 || st === 12) drum(musicGain, at, 'hat');
    }
    nextStep += sp;
    stepIdx++;
  }
}

function startSong(): void {
  if (!ctx || !master) return;
  if (musicGain) {
    const old = musicGain;
    old.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.4);
    setTimeout(() => old.disconnect(), 2000);
    musicGain = null;
  }
  song = null;
  if (!musicOn || !area) return;
  musicGain = ctx.createGain();
  musicGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  musicGain.gain.exponentialRampToValueAtTime(0.5, ctx.currentTime + 1.5);
  musicGain.connect(master);
  song = SONGS[area];
  nextStep = ctx.currentTime + 0.1;
  stepIdx = 0;
  if (timer === null) timer = window.setInterval(schedule, 60);
}

/** Switches the background loop (null = silence). Safe to call every frame. */
export function setMusic(a: MusicArea | null): void {
  if (a === area && (musicGain || !ctx)) return;
  area = a;
  startSong();
}

export function setMusicOn(on: boolean): void {
  musicOn = on;
  startSong();
}
