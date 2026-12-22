import * as THREE from 'three';
import { SeededRandom, clamp } from '../core/math';
import { faceted, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import type { MapFrame } from './globe';
import { PLACES } from './places';
import type { Surface } from './surface';

// The giant's song: one mystery across all four planets. Something huge sleeps in the ice on Frost,
// with four bells in front of it and three dark jewels over it. The song that wakes it has three
// parts of three notes. Each part is kept at a place with a sign cut in stone:
//
//   sun     Dune    turn the sun disc, and the dark glass in the Glass Field lights up
//   flower  Bloom   the Singing Ring sings to those who stand quite still
//   snow    Frost   the giant's own eye, when it stays open on the third knock
//   stars   Pebble  the telescope: a sleeping giant drawn in stars, with the three signs and the
//                   dots one, two, three, which is the order of the parts
//
// No marker points at any of it. The notes are different in every new game. A wrong try is answered
// honestly: a jewel stays lit only if its own three notes were right. The log keeps what you have
// seen, not what it means, and gives hints only when asked.

export type Sign = 'sun' | 'flower' | 'snow';
export const SIGNS: Sign[] = ['sun', 'flower', 'snow'];
export type Clue = Sign | 'stars' | 'bells';

export interface SongState {
  /** Makes this game's own song. */
  seed: number;
  /** What has been seen so far. */
  seen: Clue[];
  /** Hints asked for. */
  hints: number;
  done: boolean;
  /** Tries at the bells. */
  tries: number;
}

export const newSong = (): SongState => ({ seed: 1 + Math.floor(Math.random() * 1e6), seen: [], hints: 0, done: false, tries: 0 });

/** The four notes: a shape and a colour each (never colour alone). */
export const NOTES = [
  { shape: 'circle', color: '#ff5d73' },
  { shape: 'triangle', color: '#ffc93c' },
  { shape: 'square', color: '#4cc9f0' },
  { shape: 'star', color: '#3ddc97' },
] as const;

export interface Song {
  /** The signs in the order they are played. */
  order: Sign[];
  parts: Record<Sign, number[]>;
  /** All nine notes. */
  notes: number[];
}

const songs = new Map<number, Song>();
export function songOf(seed: number): Song {
  let s = songs.get(seed);
  if (s) return s;
  const rng = new SeededRandom(seed * 13 + 5);
  const order = [...SIGNS];
  for (let i = 2; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const parts = {} as Record<Sign, number[]>;
  const used = new Set<string>();
  for (const k of SIGNS) {
    let p: number[];
    // no part all of one note, and no two parts alike
    do p = [0, 1, 2].map(() => Math.floor(rng.next() * 4));
    while (new Set(p).size < 2 || used.has(p.join()));
    used.add(p.join());
    parts[k] = p;
  }
  s = { order, parts, notes: order.flatMap((k) => parts[k]) };
  songs.set(seed, s);
  return s;
}

// ------------------------------------------------------------------ pictures

function path(c: CanvasRenderingContext2D, what: string, r: number): void {
  c.beginPath();
  if (what === 'circle') c.arc(0, 0, r, 0, 7);
  else if (what === 'square') c.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7);
  else {
    const n = what === 'triangle' ? 3 : 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const q = what === 'star' && i % 2 ? r * 0.5 : r * 1.12;
      c.lineTo(Math.cos(a) * q, Math.sin(a) * q + (what === 'triangle' ? r * 0.15 : 0));
    }
  }
  c.closePath();
}

function drawNote(c: CanvasRenderingContext2D, i: number, r: number): void {
  path(c, NOTES[i].shape, r);
  c.fillStyle = NOTES[i].color;
  c.lineJoin = 'round';
  c.lineWidth = r * 0.24;
  c.strokeStyle = '#ffffff';
  c.stroke();
  c.fill();
}

function drawSign(c: CanvasRenderingContext2D, k: Sign, r: number, color: string): void {
  c.strokeStyle = c.fillStyle = color;
  c.lineWidth = r * 0.17;
  c.lineCap = 'round';
  if (k === 'sun') {
    c.beginPath();
    c.arc(0, 0, r * 0.42, 0, 7);
    c.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.beginPath();
      c.moveTo(Math.cos(a) * r * 0.65, Math.sin(a) * r * 0.65);
      c.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
      c.stroke();
    }
  } else if (k === 'flower') {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.52;
      c.beginPath();
      c.ellipse(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.36, r * 0.24, a, 0, 7);
      c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, r * 0.22, 0, 7);
    c.fill();
  } else {
    for (let i = 0; i < 6; i++) {
      c.save();
      c.rotate((i / 6) * Math.PI * 2);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -r * 0.95);
      c.moveTo(-r * 0.24, -r * 0.84);
      c.lineTo(0, -r * 0.58);
      c.lineTo(r * 0.24, -r * 0.84);
      c.stroke();
      c.restore();
    }
  }
}

const texes = new Map<string, THREE.CanvasTexture>();
function pic(key: string, draw: (c: CanvasRenderingContext2D) => void, w = 128, h = 128): THREE.CanvasTexture {
  let t = texes.get(key);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  c.translate(w / 2, h / 2);
  draw(c);
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  texes.set(key, t);
  return t;
}
const noteTex = (i: number): THREE.CanvasTexture => pic(`n${i}`, (c) => drawNote(c, i, 46));
const signTex = (k: Sign, color: string): THREE.CanvasTexture => pic(`s${k}${color}`, (c) => drawSign(c, k, 58, color));

/** Pictures of the notes and signs for the log (data URLs). */
const urls = new Map<string, string>();
export function songPic(k: Sign | number): string {
  const key = String(k);
  let u = urls.get(key);
  if (!u) {
    u = (typeof k === 'number' ? noteTex(k) : signTex(k, '#2a2140')).image.toDataURL() as string;
    urls.set(key, u);
  }
  return u;
}

function noteSprite(i: number, size: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTex(i), depthWrite: false, transparent: true, fog: false, toneMapped: false }));
  s.scale.setScalar(size);
  return s;
}

/** A low stone with a sign cut into its sloping face. */
function signStone(k: Sign): THREE.Group {
  const g = new THREE.Group();
  const st = mesh(sharedGeo('signStone', () => faceted(new THREE.BoxGeometry(1.7, 1.5, 0.5).translate(0, 0.65, 0))), toon(0x6a6288));
  st.rotation.x = -0.35;
  st.castShadow = true;
  const face = new THREE.Mesh(sharedGeo('signFace', () => new THREE.PlaneGeometry(1.15, 1.15)), new THREE.MeshBasicMaterial({ map: signTex(k, '#ffe9a8'), transparent: true, depthWrite: false }));
  face.position.set(0, 0.7, 0.27);
  st.add(face);
  g.add(st);
  return g;
}

// ------------------------------------------------------------------ the constellation

const STARS: [number, number, number][] = [
  // the sleeping giant's back, head, ear, nose and paws (x, y, size)
  [-150, -30, 1], [-120, 35, 1.2], [-60, 78, 1.4], [10, 82, 1.1], [62, 52, 1.3], [84, 76, 0.8], [104, 58, 1], [150, 34, 1.5], [158, 2, 1.6], [120, -26, 1.1], [60, -34, 1], [-20, -44, 1.1], [-90, -46, 1],
];

/** A sleeping giant drawn in stars, with the three signs in it and their dots. It hangs in the sky round every planet. */
export function makeConstellation(song: Song, awake: boolean): THREE.Group {
  const g = new THREE.Group();
  const star = (x: number, y: number, s: number, color = 0xfff6d8): void => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    m.scale.setScalar(s);
    m.position.set(x, y, 0);
    m.renderOrder = -8;
    g.add(m);
  };
  for (const [x, y, s] of STARS) star(x, y, 17 * s);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([...STARS, STARS[0]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
    new THREE.LineBasicMaterial({ color: 0xbfd0ff, transparent: true, opacity: 0.4, depthWrite: false }),
  );
  line.renderOrder = -8;
  g.add(line);
  // the eye: a shut line, or (woken) a bright star
  if (awake) star(122, 32, 34, 0x9ff6ff);
  else for (let i = -1; i <= 1; i++) star(122 + i * 7, 28 - Math.abs(i) * -3, 7);
  // inside it, scattered: the signs, each with its number of dots. Read by the dots, not left to right
  const at: Record<Sign, [number, number]> = { sun: [18, 26], flower: [-92, 0], snow: [-36, 14] };
  song.order.forEach((k, i) => {
    const [x, y] = at[k];
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTex(k, '#ffe9a8'), depthWrite: false, transparent: true }));
    s.scale.setScalar(36);
    s.position.set(x, y, 0);
    s.renderOrder = -7;
    g.add(s);
    for (let d = 0; d <= i; d++) star(x + (d - i / 2) * 13, y - 28, 15, 0xffffff);
  });
  return g;
}

/** Where the constellation hangs, seen from anywhere. */
export const STARS_DIR = new THREE.Vector3(-0.35, 0.62, 0.7).normalize();

// ------------------------------------------------------------------ on the planets

export interface SongEvent {
  kind: 'ring' | 'note' | 'seen' | 'wrong' | 'part' | 'fade' | 'solved';
  note?: number;
  clue?: Clue;
  /** How many jewels stayed lit. */
  right?: number;
}

export interface SongPlayer {
  foot: boolean;
  pos: THREE.Vector3;
  /** How loud: 0 is quite still. */
  noise: number;
}

/** Seconds the glass keeps the sun disc's light. */
const GLOW = 150;
const STILL = 2.6;
const BEAT = 1.05;

interface Bell {
  g: THREE.Group;
  body: THREE.Object3D;
  pos: THREE.Vector3;
  note: number;
  swing: number;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

export class SongPlace {
  readonly song: Song;
  readonly bells: Bell[] = [];
  /** The nine notes rung so far. */
  readonly rung: number[] = [];
  private quiet = 0;
  private readonly jewels: { m: THREE.Mesh; glow: THREE.Sprite; dots: THREE.Sprite[]; at: THREE.Vector3 }[] = [];
  /** Judging a try: which jewels were right, and how long it has been going on. */
  private verdict: { right: boolean[]; t: number } | null = null;
  // the singing ring
  private ringAt: THREE.Vector3 | null = null;
  private still = 0;
  private sung = -1;
  private bubble: THREE.Sprite[] = [];
  // the glass
  private glass: { m: THREE.Mesh; s: THREE.Sprite; glow: THREE.Sprite }[] = [];
  private glassAt: THREE.Vector3 | null = null;
  charge = 0;
  private glassSeen = 0;
  // the eye
  private eyeSprites: THREE.Sprite[] = [];
  private eyeAt = -1;
  // the waking
  wake = -1;
  private beast: THREE.Object3D | null = null;
  private ice: THREE.Object3D | null = null;
  private moon: THREE.Group | null = null;
  readonly giant: THREE.Vector3 | null = null;

  constructor(
    private readonly surf: Surface,
    readonly state: SongState,
  ) {
    this.song = songOf(state.seed);
    const p = surf.def.id;
    if (p === 'bloom') this.buildRing();
    if (p === 'dune') this.buildGlass();
    if (p === 'frost') this.buildBells();
  }

  private frame(id: string): MapFrame {
    const d = PLACES.find((q) => q.id === id)!;
    const g = this.surf.globe;
    return g.frameAt(g.pad, d.x, d.z);
  }

  private at(f: MapFrame, x: number, z: number, h = 0): THREE.Vector3 {
    const g = this.surf.globe;
    const p = g.toWorld(f, f.cx + x, 0, f.cz + z);
    return g.setAlt(p, g.heightUnder(p) + h);
  }

  /** Stands an object at a world point, turned so that its front (+z) looks along `to`. */
  private stand(o: THREE.Object3D, p: THREE.Vector3, to?: THREE.Vector3): void {
    const up = this.surf.up(p, _v);
    o.position.copy(p);
    if (to) {
      const z = _w.subVectors(to, p);
      z.addScaledVector(up, -z.dot(up)).normalize();
      const x = new THREE.Vector3().crossVectors(up, z);
      o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up.clone(), z));
    } else o.quaternion.setFromUnitVectors(Y, up);
    this.surf.scene.add(o);
  }

  // ---- Bloom: the ring that sings when you are still

  private buildRing(): void {
    const f = this.frame('singingring');
    this.ringAt = this.at(f, 0, 0);
    // near the edge, so it is seen on the way in
    const st = signStone('flower');
    this.stand(st, this.at(f, -5.2, -1.6), this.ringAt);
    this.song.parts.flower.forEach((n) => {
      const s = noteSprite(n, 1.9);
      s.position.copy(this.surf.lift(this.ringAt!, 4.6, _v));
      s.visible = false;
      this.surf.scene.add(s);
      this.bubble.push(s);
    });
  }

  private updateRing(dt: number, pl: SongPlayer): SongEvent | null {
    const c = this.ringAt!;
    const inside = pl.foot && this.surf.ground(pl.pos, c) < 6.2;
    if (!inside || pl.noise > 0) {
      this.still = 0;
      this.sung = -1;
      for (const s of this.bubble) s.visible = false;
      return null;
    }
    this.still += dt;
    // something is listening: pollen rises round you, more and more
    if (this.still < STILL && Math.random() < dt * 22 * this.still) {
      const a = Math.random() * 6.28;
      this.surf.fx.emit(_v.copy(pl.pos).add(_w.set(Math.cos(a) * 1.6, 0.3, Math.sin(a) * 1.6)), _w.copy(this.surf.up(c, _w)).multiplyScalar(1.6), 0xffe9a8, 0.8, 1.2);
    }
    const t = this.still - STILL;
    if (t < 0) return null;
    // three notes, a rest, and again
    const beat = Math.floor((t % (BEAT * 5)) / BEAT);
    const k = (t % BEAT) / BEAT;
    this.bubble.forEach((s, i) => {
      s.visible = i <= beat && beat < 4;
      // side by side, as you look at them
      s.position.copy(this.surf.lift(c, 4.4 + (i === beat ? Math.sin(k * 3.1) * 0.3 : 0), _v)).addScaledVector(_w.copy(this.surf.viewRight), (i - 1) * 2.2);
      s.scale.setScalar(i === beat ? 1.9 + Math.sin(k * 3.1) * 0.5 : 1.9);
    });
    const n = Math.floor(t / BEAT);
    if (n === this.sung) return null;
    this.sung = n;
    if (beat < 3) {
      const note = this.song.parts.flower[beat];
      // two of the flowers nod
      for (let i = note; i < this.surf.chimes.length; i += 4) this.surf.chimes[i].head.scale.setScalar(1.35);
      return { kind: 'note', note };
    }
    return beat === 3 ? { kind: 'seen', clue: 'flower' } : null;
  }

  // ---- Dune: the glass that holds the light of the sun disc

  private buildGlass(): void {
    const f = this.frame('glassfield');
    this.glassAt = this.at(f, 0, 0);
    const front = this.at(f, 0, 12);
    this.song.parts.sun.forEach((n, i) => {
      const p = this.at(f, (i - 1) * 3.4, -10.5 - (i === 1 ? 0.8 : 0));
      const m = mesh(sharedGeo('songGlass', () => faceted(new THREE.CylinderGeometry(0.75, 1.15, 5.4, 6).translate(0, 2.4, 0))), toon(0x3a3048, { transparent: true, opacity: 0.92, rough: 0.15 }).clone());
      m.castShadow = true;
      this.stand(m, p, front);
      const g = this.surf.globe;
      this.surf.colliders.push({ d: g.up(p), r: 1, top: g.alt(p) + 5, bottom: g.alt(p) - 1 });
      const s = noteSprite(n, 1.7);
      // in front of the glass, so it reads from where you come
      s.position.copy(this.surf.lift(p, 3.2, new THREE.Vector3())).addScaledVector(_w.subVectors(front, p).normalize(), 1.2);
      s.visible = false;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: NOTES[n].color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 }));
      glow.scale.setScalar(6);
      glow.position.copy(s.position);
      glow.visible = false;
      this.surf.scene.add(s, glow);
      this.glass.push({ m, s, glow });
    });
    this.stand(signStone('sun'), this.at(f, 6.6, -8.6), front);
    // the same sign at the disc: they belong together
    const sf = this.frame('sunstones');
    this.stand(signStone('sun'), this.at(sf, -5.4, 2.6), this.at(sf, -14, 0));
  }

  private updateGlass(dt: number, time: number, pl: SongPlayer): SongEvent | null {
    const disc = this.surf.uses.find((u) => u.kind === 'sundisc');
    if (disc && disc.t > 0 && disc.stage > 0) this.charge = GLOW;
    else if (this.charge > 0) this.charge = Math.max(0, this.charge - dt);
    const on = this.charge > 0;
    this.glass.forEach((g, i) => {
      g.s.visible = g.glow.visible = on;
      const m = g.m.material as THREE.MeshToonMaterial;
      m.emissive.setHex(on ? 0x6a5a2a : 0x000000);
      if (on) (g.glow.material as THREE.SpriteMaterial).opacity = (0.5 + Math.sin(time * 2 + i) * 0.15) * Math.min(1, this.charge / 8);
      if (on) (g.s.material as THREE.SpriteMaterial).opacity = Math.min(1, this.charge / 8);
    });
    if (!on || !pl.foot || this.surf.ground(pl.pos, this.glassAt!) > 16) {
      this.glassSeen = 0;
      return null;
    }
    // seen once you have been there with it lit for a moment
    const was = this.glassSeen;
    this.glassSeen += dt;
    return was < 1.5 && this.glassSeen >= 1.5 ? { kind: 'seen', clue: 'sun' } : null;
  }

  // ---- Frost: the giant, its eye, the bells and the jewels

  private buildBells(): void {
    const f = this.frame('giant');
    const g = this.surf.globe;
    // the giant looks this way
    const face = (r: number, s: number, h = 0): THREE.Vector3 => this.at(f, Math.cos(0.4) * r + Math.sin(0.4) * s, -Math.sin(0.4) * r + Math.cos(0.4) * s, h);
    (this as { giant: THREE.Vector3 | null }).giant = this.at(f, 0, 0);
    const look = face(30, 0);
    [-4.8, -1.6, 1.6, 4.8].forEach((s, i) => {
      const p = face(12, s);
      const b = new THREE.Group();
      const wood = toon(0x7a86b8);
      for (const x of [-0.75, 0.75]) b.add(mesh(sharedGeo('bellPost', () => new THREE.CylinderGeometry(0.09, 0.12, 2.5, 6).translate(0, 1.25, 0)), wood, x, 0, 0));
      b.add(mesh(sharedGeo('bellBar', () => new THREE.CylinderGeometry(0.09, 0.09, 1.9, 6).rotateZ(Math.PI / 2)), wood, 0, 2.5, 0));
      const brass = toon(parseInt(NOTES[i].color.slice(1), 16), { rough: 0.3 }).clone();
      brass.side = THREE.DoubleSide;
      const body = new THREE.Group();
      body.position.y = 2.4;
      const cup = mesh(
        sharedGeo('bellCup', () => new THREE.LatheGeometry([[0.05, 0], [0.3, -0.08], [0.42, -0.5], [0.62, -1.05], [0.66, -1.12]].map(([x, y]) => new THREE.Vector2(x, y)), 16)),
        brass,
      );
      cup.castShadow = true;
      body.add(cup, mesh(sphereGeo(0.14, 8, 6), toon(0xfff2d0), 0, -1.15, 0));
      b.add(body);
      this.stand(b, p, look);
      const sp = noteSprite(i, 0.85);
      sp.position.copy(this.surf.lift(p, 3.2, _v));
      this.surf.scene.add(sp);
      this.surf.colliders.push({ d: g.up(p), r: 0.45, top: g.alt(p) + 2.4, bottom: g.alt(p) - 1 });
      this.bells.push({ g: b, body, pos: p, note: i, swing: 0 });
    });
    // three jewels on an arch of ice over its head; the eye's notes show under them
    for (let i = 0; i < 3; i++) {
      const p = face(5.4, (i - 1) * 3, 0);
      g.setAlt(p, g.heightAt(f.d) + 9 + (i === 1 ? 0.8 : 0));
      const m = mesh(sharedGeo('jewel', () => faceted(new THREE.OctahedronGeometry(0.8).scale(1, 1.2, 0.7))), toon(0x4a4668, { rough: 0.2 }).clone());
      this.stand(m, p, look);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd23f, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      glow.scale.setScalar(5);
      glow.position.copy(p);
      glow.visible = false;
      this.surf.scene.add(glow);
      // the notes you ring for it, side by side under it
      const dots: THREE.Sprite[] = [];
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: noteTex(0), depthWrite: false, transparent: true, fog: false, toneMapped: false }));
        s.scale.setScalar(0.75);
        s.position.copy(face(6, (i - 1) * 3 + (k - 1) * 0.85));
        g.setAlt(s.position, g.heightAt(f.d) + 7.9 + (i === 1 ? 0.8 : 0));
        s.visible = false;
        this.surf.scene.add(s);
        dots.push(s);
      }
      this.jewels.push({ m, glow, dots, at: p });
    }
    const sign = signStone('snow');
    this.stand(sign, face(7.4, -4.2), look);
    this.song.parts.snow.forEach((n, i) => {
      const s = noteSprite(n, 1.8);
      s.position.copy(face(7.6, (i - 1) * 2.1));
      g.setAlt(s.position, g.heightAt(f.d) + 5.6);
      s.visible = false;
      this.surf.scene.add(s);
      this.eyeSprites.push(s);
    });
    const knock = this.surf.uses.find((u) => u.kind === 'knock')!;
    this.beast = knock.parts.body.parent;
    this.ice = this.surf.giantIce;
    if (this.state.done) this.setAwake();
  }

  /** The giant's eye is open: what it shows, `since` seconds after it opened. */
  eye(since: number): SongEvent | null {
    const i = since < 0 ? -1 : Math.floor(since / BEAT);
    this.eyeSprites.forEach((s, k) => (s.visible = since >= 0 && k <= i && i < 5));
    if (i === this.eyeAt) return null;
    this.eyeAt = i;
    if (i < 0) return null;
    if (i < 3) return { kind: 'note', note: this.song.parts.snow[i] };
    return i === 3 ? { kind: 'seen', clue: 'snow' } : null;
  }

  /** The bell within reach of p. */
  bellNear(p: THREE.Vector3): Bell | null {
    if (this.wake >= 0) return null;
    return this.bells.find((b) => this.surf.ground(b.pos, p) < 1.6 && b.pos.distanceTo(p) < 3) ?? null;
  }

  /** Rings a bell. */
  ring(b: Bell): SongEvent[] {
    b.swing = 1;
    const out: SongEvent[] = [{ kind: 'ring', note: b.note }];
    // awake, or while the jewels are answering: only the sound
    if (this.state.done || this.verdict) return out;
    const at = this.rung.length;
    this.rung.push(b.note);
    this.quiet = 0;
    const s = this.jewels[Math.floor(at / 3)].dots[at % 3];
    (s.material as THREE.SpriteMaterial).map = noteTex(b.note);
    s.visible = true;
    if (this.rung.length === 9) {
      const right = [0, 1, 2].map((k) => [0, 1, 2].every((j) => this.rung[k * 3 + j] === this.song.notes[k * 3 + j]));
      this.verdict = { right, t: 0 };
      this.state.tries++;
    }
    return out;
  }

  private light(i: number, on: boolean): void {
    const j = this.jewels[i];
    j.glow.visible = on;
    const m = j.m.material as THREE.MeshToonMaterial;
    m.color.setHex(on ? 0xffd23f : 0x4a4668);
    m.emissive.setHex(on ? 0x8a6a00 : 0x000000);
  }

  private hush(): void {
    this.rung.length = 0;
    this.verdict = null;
    for (let i = 0; i < 3; i++) {
      this.light(i, false);
      for (const d of this.jewels[i].dots) d.visible = false;
    }
  }

  private updateBells(dt: number, time: number): SongEvent | null {
    for (const b of this.bells) {
      b.swing = Math.max(0, b.swing - dt * 0.8);
      b.body.rotation.x = Math.sin(time * 9) * 0.5 * b.swing;
    }
    if (this.wake >= 0) return this.updateWake(dt, time);
    if (this.verdict) {
      const v = this.verdict;
      const was = v.t;
      v.t += dt;
      // the jewels answer one by one, then stay as they are for a while
      for (let i = 0; i < 3; i++) {
        const at = 0.8 + i * 0.8;
        if (was < at && v.t >= at) {
          this.light(i, v.right[i]);
          if (!v.right[i]) for (const d of this.jewels[i].dots) d.visible = false;
          return { kind: 'part', right: v.right[i] ? 1 : 0 };
        }
      }
      const all = v.right.every(Boolean);
      if (all && v.t > 3.2) {
        this.verdict = null;
        this.wake = 0;
        this.state.done = true;
        return { kind: 'solved' };
      }
      if (!all && was < 3.2 && v.t >= 3.2) return { kind: 'wrong', right: v.right.filter(Boolean).length };
      if (v.t > 7) this.hush();
      return null;
    }
    if (this.rung.length) {
      this.quiet += dt;
      if (this.quiet > 14) {
        this.hush();
        return { kind: 'fade' };
      }
    }
    return null;
  }

  /** Eleven seconds: the ice cracks and melts, the giant opens its eyes, rises, and lifts a moon into the sky. */
  private updateWake(dt: number, time: number): SongEvent | null {
    if (this.wake > 14) return null;
    const was = this.wake;
    this.wake += dt;
    const t = this.wake;
    const up = this.surf.up(this.giant!, _v).clone();
    if (this.ice) {
      const k = clamp(1 - (t - 1) / 3, 0, 1);
      this.ice.scale.set(1, Math.max(0.01, k), 1);
      this.iceAt ??= this.ice.position.clone();
      this.ice.position.copy(this.iceAt).addScaledVector(up, -3.7 * (1 - k));
      this.ice.visible = k > 0.01;
      if (k > 0 && k < 1 && Math.random() < dt * 60) this.surf.fx.emit(_v.copy(this.giant!).addScaledVector(up, Math.random() * 7), _w.set((Math.random() - 0.5) * 12, Math.random() * 6, (Math.random() - 0.5) * 12), 0xbfe9ff, 1.6, 1.4, { g: 6 });
    }
    if (t > 3 && was <= 3) this.setEyes(true);
    if (this.beast) this.rise(clamp((t - 3.5) / 2.5, 0, 1), time);
    if (t > 5.5) {
      if (!this.moon) {
        this.moon = makeMoon(2.2);
        this.surf.scene.add(this.moon);
      }
      // up out of its paws, and away into the sky
      const k = clamp((t - 5.5) / 7, 0, 1);
      this.moon.position.copy(this.giant!).addScaledVector(up, 8 * (1 - k * k) + 6 * k).addScaledVector(this.surf.moonDir(_w), k * k * 230);
      this.moon.scale.setScalar(1 + k * k * 3.8);
      if (Math.random() < dt * 30) this.surf.fx.emit(this.moon.position, _w.set((Math.random() - 0.5) * 6, -3, (Math.random() - 0.5) * 6), 0xfff6c8, 2, 1.6);
      if (k >= 1 && this.moon.visible) {
        this.moon.visible = false;
        this.surf.addMoon();
      }
    }
    if (this.wake > 14) this.setAwake();
    return null;
  }

  private setEyes(open: boolean): void {
    const u = this.surf.uses.find((q) => q.kind === 'knock')!;
    u.parts.eye.visible = open;
    u.parts.lid.visible = !open;
    let two = this.beast?.getObjectByName('eye2');
    if (!two && this.beast) {
      two = u.parts.eye.clone();
      two.name = 'eye2';
      two.position.z *= -1;
      this.beast.add(two);
    }
    if (two) two.visible = open;
    // the other shut lid
    const lid2 = this.beast?.children.find((c) => c !== u.parts.lid && c.position.z < -0.5 && Math.abs(c.position.y - 3.4) < 0.01 && c.name !== 'eye2');
    if (lid2) lid2.visible = !open;
  }

  private iceAt: THREE.Vector3 | null = null;
  private base: THREE.Vector3 | null = null;
  private rise(k: number, time: number): void {
    const b = this.beast!;
    this.base ??= b.position.clone();
    const e = k * k * (3 - 2 * k);
    b.position.copy(this.base).addScaledVector(this.surf.up(this.giant!, _v), e * 0.9 + e * Math.sin(time * 1.6) * 0.12);
    b.scale.setScalar(1 + e * 0.15);
  }

  private setAwake(): void {
    if (this.ice) this.ice.visible = false;
    // no ice, no wall of ice: only the giant itself is in the way
    const d = this.surf.up(this.giant!, _v);
    for (const c of this.surf.colliders) {
      if (c.r < 5 || this.surf.globe.arc(c.d, d) > 1) continue;
      c.top -= 1.6;
      c.r = 3.7;
    }
    this.setEyes(true);
    this.rise(1, 0);
    for (let i = 0; i < 3; i++) this.light(i, true);
    for (const j of this.jewels) for (const d of j.dots) d.visible = false;
    this.wake = 99;
    this.surf.addMoon();
  }

  /** Seconds since it began to wake (below 0: asleep). */
  get wakeTime(): number {
    return this.wake;
  }

  get awake(): boolean {
    return this.wake > 14;
  }

  /** While the giant wakes the camera shows it: its face first, then over its back to where the moon goes. */
  shot(pos: THREE.Vector3, look: THREE.Vector3): boolean {
    if (this.wake < 0 || this.wake > 14 || !this.giant) return false;
    const t = this.wake;
    const up = this.surf.up(this.giant, _v);
    if (t < 6.6) {
      // from between the bells, a little to the side of the giant's nose
      pos.copy(this.bells[2].pos).lerp(this.bells[3].pos, 0.5).sub(this.giant).multiplyScalar(0.86 + t * 0.012).add(this.giant).addScaledVector(up, 2.6);
      look.copy(this.giant).addScaledVector(up, 3.2 + clamp((t - 4) / 2, 0, 1) * 2);
    } else {
      const d = this.surf.moonDir(look);
      const flat = _w.copy(d).addScaledVector(up, -d.dot(up)).normalize();
      pos.copy(this.giant).addScaledVector(flat, -26).addScaledVector(up, 5);
      look.copy(pos).addScaledVector(flat, 40).addScaledVector(up, 4 + clamp((t - 7) / 4, 0, 1) * 7);
    }
    const g = this.surf.heightUnder(pos) + 1.2;
    if (this.surf.alt(pos) < g) this.surf.globe.setAlt(pos, g);
    return true;
  }

  // ----

  update(dt: number, time: number, pl: SongPlayer): SongEvent | null {
    if (this.ringAt) return this.updateRing(dt, pl);
    if (this.glassAt) return this.updateGlass(dt, time, pl);
    if (this.giant) {
      if (this.awake) this.rise(1, time);
      return this.updateBells(dt, time);
    }
    return null;
  }

  /** What shows right now (tests). */
  view(): Record<string, unknown> {
    return {
      song: this.song,
      rung: [...this.rung],
      judging: !!this.verdict,
      lit: this.jewels.map((j) => j.glow.visible),
      gold: this.jewels.map((j) => (j.m.material as THREE.MeshStandardMaterial).color.getHex() === 0xffd23f),
      eye: this.eyeSprites.map((s) => s.visible),
      sung: this.bubble.map((s) => s.visible),
      glass: this.glass.map((g) => g.s.visible),
      charge: this.charge,
      wake: this.wake,
      bells: this.bells.map((b) => b.pos.toArray()),
      giant: this.giant?.toArray() ?? null,
      ring: this.ringAt?.toArray() ?? null,
      glassAt: this.glassAt?.toArray() ?? null,
    };
  }
}

/** The giant's moon: small, pale gold, with a few craters. */
export function makeMoon(r: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'moon';
  const m = mesh(sphereGeo(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false }));
  m.scale.setScalar(r);
  g.add(m);
  for (const [x, y, s] of [[-0.35, 0.3, 0.2], [0.3, -0.1, 0.26], [-0.1, -0.45, 0.16], [0.35, 0.45, 0.12]]) {
    const c = mesh(sphereGeo(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe6d39a, fog: false }));
    const z = Math.sqrt(1 - x * x - y * y);
    c.position.set(x, y, z).multiplyScalar(r * 0.93);
    c.scale.setScalar(s * r);
    g.add(c);
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffedb0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
  glow.scale.setScalar(r * 5);
  g.add(glow);
  return g;
}

/** The hints, from vague to plain: first what this is about, then a nudge for each part not yet seen, last the order. */
export function songHints(s: SongState): string[] {
  const out = ['songHint1', 'songHint2'];
  for (const k of ['sun', 'flower', 'snow', 'stars'] as const) if (!s.seen.includes(k)) out.push(`songHint_${k}`);
  out.push('songHint3', 'songHint4');
  return out;
}
