import * as THREE from 'three';
import { basic, darken, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Globe } from './globe';
import { bake } from './models';
import type { Surface } from './surface';

// The sky whale of Pebble. Now and then it comes down and drifts round the whole little planet,
// high over the ground, and dips low where stardust lies on the ground to skim it up. In Pebble's
// low gravity a jump reaches its back just then, and it carries you round the world.
//
// It asks for one thing: read where it is going, be there first, and jump when it is low. On its
// back the blowhole is a second game: its breath throws you up to the stardust that trails over it,
// and you steer yourself back down onto a moving back. Falling off costs nothing but the ride.
//
// The breath has a beat: puff, puff, puff, and it blows on the fourth, while a ring of light closes
// round the hole. Whoever just stands there is lifted; whoever jumps on the beat is thrown half as
// high again. When all the stardust is caught a new swarm comes, higher and swinging wider, and what is
// caught in one flight counts for more each time: how much one ride can bring is up to you.
//
// The back you see is the back you stand on: one function (`backY`) makes both.

/** Metres a second, drifting and skimming. */
const FAST = 7;
const SLOW = 4.4;
/** Belly over the highest thing below it, when it drifts. */
const CLEAR = 7;
/** Times round the planet in one visit (more if somebody is on its back). */
const ROUNDS = 2;
const NOSE = 10;
const TAIL = -10;
const BELLY = 1.4;
const BACK = 1.2;
const WIDE = 3.4;
/** Where the tail begins to swing. */
const JOINT = -6;
const HOLE = new THREE.Vector3(0, 0, 5.2);
/**
 * Stardust over its back, in its own frame: (across, up, along), how far it swings to each side, and
 * how many seconds a swing takes. Two are within a jump. Three can only be reached on its breath,
 * and swing out past its sides: you have to meet them, and still come down on its back.
 */
export interface Star {
  x: number;
  y: number;
  z: number;
  swing: number;
  secs: number;
}
export const DUST: readonly Star[] = [
  { x: -0.6, y: 4.2, z: -3.6, swing: 0, secs: 1 },
  { x: 1.2, y: 4.3, z: 1, swing: 0, secs: 1 },
  { x: 0, y: 7.6, z: -0.5, swing: 2.5, secs: 5.5 },
  { x: 0, y: 8.8, z: 8.6, swing: 2.8, secs: 6.5 },
  { x: 0, y: 10.3, z: 4.4, swing: 3.6, secs: 5 },
];
/** The swarms after that: the upper ones hang where only a jump on the beat takes you. */
const SWARMS: readonly (readonly Star[])[] = [
  DUST,
  [
    { x: 0, y: 4.3, z: -2, swing: 2.4, secs: 5 },
    { x: 0, y: 9.4, z: 0.5, swing: 3.4, secs: 5 },
    { x: 0, y: 10.8, z: 7.4, swing: 3, secs: 5.8 },
    { x: 0, y: 15.6, z: 3, swing: 3.4, secs: 6 },
    { x: 0, y: 16.6, z: -1.5, swing: 3, secs: 5.2 },
  ],
  [
    { x: 0, y: 10, z: 8, swing: 4.2, secs: 4.4 },
    { x: 0, y: 11.8, z: -2.6, swing: 4.2, secs: 4.8 },
    { x: 0, y: 15.4, z: 6.6, swing: 4.5, secs: 5 },
    { x: 0, y: 16.2, z: 0, swing: 4.8, secs: 4.8 },
    { x: 0, y: 17.2, z: 3.6, swing: 5, secs: 4.5 },
  ],
];
/** Seconds from one puff to the next, and how far off the beat a jump may be. */
const BEAT = 0.65;
const ON_BEAT = 0.1;
/** How fast the breath throws you up: standing there, and jumping on the beat. */
export const LIFT = { stand: 17, beat: 21.5 };
const CATCH = 1.25;

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;

/** How full the body is at z: 1 in the middle, less towards the nose and the tail. */
const front = (z: number, p: number): number => Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (z - 4) / (NOSE - 4)), p)), 0.5);
const rear = (z: number): number => smooth(z, TAIL - 2, 3);
export const halfWidth = (z: number): number => WIDE * front(z, 2.4) * lerp(0.14, 1, rear(z));
const thick = (z: number): number => front(z, 3) * lerp(0.28, 1, rear(z));
/** Height of the back at (x, z) in its own frame: flat enough to walk on, round at the sides. */
export const backY = (x: number, z: number): number => {
  const w = halfWidth(z);
  return BACK * thick(z) * Math.cbrt(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / Math.max(0.01, w)), 3)));
};

export type WhaleEvent =
  | { kind: 'song'; dist: number }
  | { kind: 'dip'; dist: number }
  | { kind: 'breath'; dist: number }
  /** One of the three puffs before it blows. */
  | { kind: 'puff'; n: number; dist: number }
  | { kind: 'launch'; beat: boolean }
  /** Stardust: how much of this swarm, what this ride has brought, and how many in one flight; and a new swarm. */
  | { kind: 'dust'; n: number; all: boolean; haul: number; flight: number }
  | { kind: 'swarm' };

export interface WhaleSees {
  foot: boolean;
  pos: THREE.Vector3;
  /** On its back (or in the air over it, after standing there). */
  aboard: boolean;
  /** A race or a trial is on: it keeps high, out of the way. */
  busy: boolean;
  /** Standing, and whether jump was pressed just now. */
  grounded: boolean;
  jumped: boolean;
  /** Above 1 for a player who wants more time. */
  slow: number;
}

/** The lights along its sides (its own material: they brighten as it goes down for stardust). */
let lights: THREE.MeshStandardMaterial | null = null;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);
const SEGS = 40;

export class Whale {
  readonly group = new THREE.Group();
  state: 'away' | 'coming' | 'here' | 'going' = 'away';
  /** Seconds until it comes (while away). */
  wait = 75;
  /** Metres along its way round, and how many metres it has done this visit. */
  s = 0;
  gone = 0;
  /** Stardust left over its back. */
  readonly dust: boolean[] = DUST.map(() => true);
  /** Which swarm hangs over it, and how much stardust this ride has brought. */
  swarm = 0;
  haul = 0;
  /** Caught since you last stood on its back: the second in one flight counts two, the third three. */
  private flight = 0;
  private fresh = 1;
  private nextSwarm = 0;
  /** Where the stardust lies on the ground (metres along its way). */
  readonly dips: number[] = [];
  /** How far down it is for a dip: 0 high, 1 skimming. */
  low = 0;
  speed = FAST;
  readonly round: number;
  private readonly start: THREE.Vector3;
  private readonly along: THREE.Vector3;
  private readonly n: number;
  private readonly skim: Float32Array;
  private readonly cruise: Float32Array;
  /** How far up in the sky it still is, 0..1. */
  private sky = 1;
  private lift = 0;
  private alt = 60;
  private pitch = 0;
  private wary = 0;
  private breath = 6;
  /** Seconds to the blow when jump was pressed (negative: after it), and whether this breath has lifted somebody. */
  private pressed = 99;
  private blown = false;
  private sing = 3;
  private told = -1;
  readonly mat = new THREE.Matrix4();
  readonly inv = new THREE.Matrix4();
  /** What moved it this step: carries whoever stands on it. */
  readonly moved = new THREE.Matrix4();
  private readonly tail = new THREE.Group();
  private readonly flukes = new THREE.Group();
  private readonly fins: THREE.Group[] = [];
  private readonly motes: THREE.Object3D[] = [];
  private readonly patches: { d: THREE.Vector3; at: number }[] = [];

  constructor(private readonly surf: Surface) {
    const g = surf.globe;
    this.round = Math.PI * 2 * g.r;
    this.n = Math.round(this.round / 1.5);
    const way = this.findWay();
    this.start = way.start;
    this.along = way.along;
    this.dips = way.dips;
    this.cruise = this.spread(way.tops, 17, 9).map((h) => h + CLEAR + BELLY);
    this.skim = this.spread(way.tops, 7.5, 2.5).map((h) => h + 0.5 + BELLY);
    this.build();
    this.beatRing = this.ring(0x9ff6ff);
    this.landRing = this.ring(0xffe47a);
    this.group.visible = false;
    this.group.name = 'whale';
    surf.scene.add(this.group);
    this.dips.forEach((at) => this.patch(at));
  }

  /** The direction from the planet's centre, s metres along its way. */
  dirAt(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.surf.globe.step(this.start, this.along, s, out);
  }

  private aheadAt(s: number, out: THREE.Vector3): THREE.Vector3 {
    const th = s / this.surf.globe.r;
    return out.copy(this.start).multiplyScalar(-Math.sin(th)).addScaledVector(this.along, Math.cos(th)).normalize();
  }

  /** The great circle with the most open ground for dips, and nothing tall under it. */
  private findWay(): { start: THREE.Vector3; along: THREE.Vector3; tops: Float32Array; dips: number[] } {
    const { surf } = this;
    const g = surf.globe;
    const pad = new THREE.Vector3(0, 1, 0);
    const gates = surf.lap.gates.map((x) => x.d);
    let best: { score: number; start: THREE.Vector3; along: THREE.Vector3; tops: Float32Array; dips: number[] } | null = null;
    const d = new THREE.Vector3();
    for (const off of [26, 36, 46])
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * Math.PI * 2;
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const start = g.step(pad, out, off);
        const along = new THREE.Vector3().crossVectors(out, pad).normalize();
        const tops = new Float32Array(this.n);
        const open: boolean[] = [];
        let tall = 0;
        for (let i = 0; i < this.n; i++) {
          g.step(start, along, (i / this.n) * this.round, d);
          let h = g.heightAt(d);
          let clear = true;
          for (const c of surf.colliders) {
            const far = (c.r + 5) / g.r;
            if (d.distanceToSquared(c.d) > far * far) continue;
            clear = false;
            if (c.top > h) h = c.top;
          }
          for (const q of gates) if (d.distanceToSquared(q) < (8 / g.r) ** 2) ((clear = false), (h = Math.max(h, g.heightAt(q) + 6)));
          tops[i] = h;
          open.push(clear && surf.isOpen(d, 4));
          tall = Math.max(tall, h);
        }
        // where it can dip: open, and near enough level for the whole body
        const reach = Math.round(17 / 1.5);
        const can: { i: number; rough: number }[] = [];
        for (let i = 0; i < this.n; i++) {
          let hi = -99;
          let lo = 99;
          let ok = true;
          for (let j = -reach; j <= reach && ok; j++) {
            const q = (i + j + this.n) % this.n;
            ok = open[q];
            hi = Math.max(hi, tops[q]);
            lo = Math.min(lo, tops[q]);
          }
          if (ok) can.push({ i, rough: hi - lo });
        }
        can.sort((x, y) => x.rough - y.rough);
        const dips: number[] = [];
        let rough = 0;
        for (const c of can) {
          const s = (c.i / this.n) * this.round;
          if (dips.length >= 3 || dips.some((q) => Math.abs(this.gap(q, s)) < this.round / 4.6)) continue;
          dips.push(s);
          rough += c.rough;
        }
        const score = dips.length * 30 - rough * 4 - Math.max(0, tall - 9) * 2;
        if (!best || score > best.score) best = { score, start, along, tops, dips };
      }
    best!.dips.sort((x, y) => x - y);
    return best!;
  }

  /** Metres from b to a along its way, the short way round. */
  private gap(a: number, b: number): number {
    const r = this.round;
    return ((((a - b) % r) + r * 1.5) % r) - r / 2;
  }

  /** The highest within `wide` metres, then rounded off over `soft` metres. */
  private spread(tops: Float32Array, wide: number, soft: number): Float32Array {
    const n = this.n;
    const at = (a: Float32Array, i: number): number => a[((i % n) + n) % n];
    const w = Math.round((wide + soft) / 1.5);
    const f = Math.round(soft / 1.5);
    const hi = tops.map((_, i) => {
      let h = -99;
      for (let j = -w; j <= w; j++) h = Math.max(h, at(tops, i + j));
      return h;
    });
    return hi.map((_, i) => {
      let h = 0;
      for (let j = -f; j <= f; j++) h += at(hi, i + j);
      return h / (2 * f + 1);
    });
  }

  private read(a: Float32Array, s: number): number {
    const x = (((s / this.round) % 1) + 1) % 1 * this.n;
    const i = Math.floor(x);
    return lerp(a[i % this.n], a[(i + 1) % this.n], x - i);
  }

  // ------------------------------------------------------------------ standing on it

  /** World point p in its own frame. */
  local(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).applyMatrix4(this.inv);
  }

  /** Height (over the base radius) of its back under p, when p is on it or above it; or null. */
  backAt(p: THREE.Vector3, step = 0.65): number | null {
    if (!this.group.visible) return null;
    const l = this.local(p, _a);
    if (l.z < JOINT + 0.4 || l.z > 8.8 || Math.abs(l.x) > halfWidth(l.z) * 0.94) return null;
    const y = backY(l.x, l.z);
    if (l.y < y - step) return null;
    return this.surf.alt(_b.set(l.x, y, l.z).applyMatrix4(this.mat));
  }

  /**
   * p goes along with it: on its back, or anywhere in the air about it. How far out you dare is your own
   * affair: it is a fall when you come down past its side, not before.
   */
  over(p: THREE.Vector3): boolean {
    const l = this.local(p, _a);
    return this.group.visible && l.y > -1 && l.y < 40 && l.z > TAIL - 5 && l.z < NOSE + 6 && Math.abs(l.x) < WIDE + 7;
  }

  /** Somebody standing in its way is moved aside, gently, never through the ground. */
  nudge(p: THREE.Vector3, dt: number): void {
    if (!this.group.visible) return;
    const l = this.local(p, _a);
    if (l.z < TAIL || l.z > NOSE || l.y > backY(l.x, l.z) - 0.65 || l.y < -BELLY - 1.9) return;
    const w = halfWidth(l.z) + 0.4;
    if (Math.abs(l.x) >= w) return;
    const a = this.surf.alt(p);
    l.x += Math.sign(l.x || 1) * Math.min(w - Math.abs(l.x), 9 * dt);
    this.surf.globe.setAlt(p.copy(l).applyMatrix4(this.mat), a);
  }

  /** Keeps the camera out of its body. */
  keepCamera(c: THREE.Vector3): void {
    if (!this.group.visible) return;
    const l = this.local(c, _a);
    if (l.z < TAIL || l.z > NOSE + 0.5 || Math.abs(l.x) > halfWidth(l.z) + 0.6 || l.y < -BELLY - 0.5) return;
    const y = backY(l.x, l.z) + 0.8;
    if (l.y < y) c.copy(l.setY(y)).applyMatrix4(this.mat);
  }

  // ------------------------------------------------------------------ living

  /** Comes now, from `before` metres back along its way (tests, and the first time). */
  come(at: number): void {
    this.state = 'coming';
    this.s = at;
    this.gone = 0;
    this.sky = 1;
    this.startOver();
    this.dust.fill(true);
    this.told = -1;
    this.breath = 6;
    this.sing = 1;
    this.alt = this.read(this.cruise, at) + 90;
    this.pose(0);
    this.moved.identity();
  }

  /** A ride is over: the count starts from nothing, and so do the swarms. */
  startOver(): void {
    this.haul = 0;
    this.nextSwarm = 0;
    if (this.swarm === 0) return;
    this.swarm = 0;
    this.fresh = 0;
    this.dust.fill(true);
  }

  /** The stardust on the ground it is going down for next: where, and in how many seconds. */
  nextDip(): { d: THREE.Vector3; secs: number } | null {
    if (this.state !== 'here') return null;
    let best: { d: THREE.Vector3; secs: number } | null = null;
    for (const p of this.patches) {
      const ahead = (((p.at - this.s) % this.round) + this.round) % this.round;
      if (!best || ahead / FAST < best.secs) best = { d: p.d, secs: ahead / FAST };
    }
    return best;
  }

  /** For somebody on the hole: how much of the count to the blow is left (1 to 0), or null. */
  countdown(p: THREE.Vector3): number | null {
    const l = this.local(p, _a);
    if (Math.hypot(l.x - HOLE.x, l.z - HOLE.z) > 1.5 || this.breath > BEAT * 3 || this.breath < -ON_BEAT) return null;
    return Math.max(0, this.breath / (BEAT * 3));
  }

  /** How far it is along its way from being right over p's side of the planet. */
  nearest(p: THREE.Vector3): number {
    const d = this.surf.globe.up(p, _p);
    return ((Math.atan2(d.dot(this.along), d.dot(this.start)) * this.surf.globe.r) + this.round) % this.round;
  }

  update(dt: number, time: number, see: WhaleSees): WhaleEvent[] {
    const evs: WhaleEvent[] = [];
    this.moved.identity();
    if (dt <= 0) return evs;
    if (this.state === 'away') {
      this.shimmer(dt, time, 0);
      if (!see.busy) this.wait -= dt;
      // it comes in a third of the way round from you, so you hear it before you see it
      if (this.wait <= 0) this.come(this.nearest(see.pos) - this.round * 0.36);
      return evs;
    }
    const dist = this.group.position.distanceTo(see.pos);
    // down for the stardust, unless something is going on below
    this.wary += ((see.busy ? 1 : 0) - this.wary) * Math.min(1, dt * 1.2);
    let want = 0;
    let next = Infinity;
    this.dips.forEach((q, i) => {
      const ahead = this.gap(q, this.s);
      want = Math.max(want, 1 - smooth(Math.abs(ahead), 9, 27));
      if (ahead > -8 && ahead < next) next = ahead;
      if (ahead > 0 && ahead < 34 && this.told !== i && this.state === 'here' && !see.busy) {
        this.told = i;
        evs.push({ kind: 'dip', dist });
      }
    });
    this.low = want * (1 - this.wary) * (1 - this.sky);
    this.speed = lerp(FAST, SLOW, this.low);
    this.s = (this.s + this.speed * dt) % this.round;
    this.gone += this.speed * dt;
    if (this.state === 'coming') {
      this.sky = Math.max(0, this.sky - dt / 9);
      if (this.sky <= 0) this.state = 'here';
    } else if (this.state === 'here') {
      // it does not leave with somebody on its back, or in the middle of a dip
      if (this.gone > this.round * ROUNDS && !see.aboard && this.low < 0.05) this.state = 'going';
    } else {
      this.sky = Math.min(1, this.sky + dt / 9);
      if (this.sky >= 1) {
        this.state = 'away';
        this.wait = 150 + Math.random() * 60;
        this.group.visible = false;
        return evs;
      }
    }
    // with a rider it goes higher, for the view
    this.lift += ((see.aboard ? 6 : 0) - this.lift) * Math.min(1, dt * 0.35);
    this.pose(dt);
    this.animate(dt, time);
    this.shimmer(dt, time, next);

    this.sing -= dt;
    if (this.sing <= 0) {
      this.sing = 13 + Math.random() * 6;
      evs.push({ kind: 'song', dist });
    }
    this.breathe(dt, see, dist, evs);
    if (see.grounded) this.flight = 0;
    if (see.aboard) this.gather(see, evs);
    if (this.nextSwarm > 0 && (this.nextSwarm -= dt) <= 0) {
      this.swarm++;
      this.fresh = 0;
      this.dust.fill(true);
      evs.push({ kind: 'swarm' });
    }
    this.fresh = Math.min(1, this.fresh + dt / 1.4);
    this.under(see);
    return evs;
  }

  private pose(dt: number): void {
    const g = this.surf.globe;
    const ease = this.sky * this.sky * (3 - 2 * this.sky);
    const high = this.read(this.cruise, this.s) + this.lift;
    const want = lerp(high, this.read(this.skim, this.s), this.low) + ease * 90;
    const was = this.alt;
    this.alt = want;
    const slope = dt > 0 ? (this.alt - was) / Math.max(0.01, this.speed * dt) : 0;
    this.pitch += (THREE.MathUtils.clamp(slope, -0.5, 0.5) * 0.55 - this.pitch) * Math.min(1, dt * 2.5);
    const d = this.dirAt(this.s, _p);
    const f = this.aheadAt(this.s, _b);
    const up = d.clone();
    const fwd = f.clone().multiplyScalar(Math.cos(this.pitch)).addScaledVector(up, Math.sin(this.pitch)).normalize();
    up.addScaledVector(fwd, -fwd.dot(up)).normalize();
    Globe.basis(up, fwd, _q);
    this.group.position.copy(g.c).addScaledVector(d, g.r + this.alt);
    this.group.quaternion.copy(_q);
    this.group.visible = true;
    _m.copy(this.inv);
    this.mat.compose(this.group.position, this.group.quaternion, ONE);
    this.inv.copy(this.mat).invert();
    this.moved.multiplyMatrices(this.mat, _m);
  }

  private animate(dt: number, time: number): void {
    const t = time * (0.8 + this.low * 0.5);
    this.tail.rotation.x = Math.sin(t * 1.5) * 0.11;
    this.flukes.rotation.x = Math.sin(t * 1.5 - 0.9) * 0.32;
    this.fins.forEach((f, i) => (f.rotation.z = (i ? -1 : 1) * (Math.sin(t * 1.5 + 1) * 0.2 + 0.06 - this.low * 0.16)));
    const k = 0.16 + this.low * 0.6 + Math.sin(time * 1.7) * 0.06;
    lights!.emissive.setHex(0x8ff5ff).multiplyScalar(k);
    this.motes.forEach((m, i) => {
      m.visible = this.dust[i];
      const q = this.star(i);
      // (a new swarm rises out of the hole)
      const f = 1 - (1 - this.fresh) ** 3;
      m.position.set(lerp(HOLE.x, q.x + Math.sin((time / q.secs) * Math.PI * 2 + i * 2) * q.swing, f), lerp(1, q.y + Math.sin(time * 1.6 + i * 1.9) * 0.18, f), lerp(HOLE.z, q.z, f));
      m.rotation.y = time * 1.2 + i;
    });
    void dt;
  }

  /** Star i of the swarm there is now. After the last swarm they only get quicker. */
  private star(i: number): Star {
    const q = SWARMS[Math.min(this.swarm, SWARMS.length - 1)][i];
    const more = Math.max(0, this.swarm - SWARMS.length + 1);
    return more ? { ...q, secs: q.secs * Math.max(0.6, 0.88 ** more) } : q;
  }

  /** It breathes out through the hole in its back: three puffs on the beat, and on the fourth it blows. */
  private breathe(dt: number, see: WhaleSees, dist: number, evs: WhaleEvent[]): void {
    const was = this.breath;
    // (in seconds of its own: they last longer for a player who wants more time)
    this.breath -= dt / see.slow;
    const b = this.breath;
    const fx = this.surf.fx;
    const hole = _p.set(HOLE.x, backY(HOLE.x, HOLE.z) + 0.1, HOLE.z).applyMatrix4(this.mat);
    const l = this.local(see.pos, _b);
    const near = see.aboard && Math.hypot(l.x - HOLE.x, l.z - HOLE.z) < 1.5;
    const up = l.y - backY(l.x, l.z);
    if (see.jumped && near) this.pressed = b;
    this.closing(b);
    if (b > BEAT * 3) return;
    for (let n = 3; n >= 1; n--)
      if (was > BEAT * n && b <= BEAT * n) {
        evs.push({ kind: 'puff', n: 4 - n, dist });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * 6.283;
          fx.emit(hole, _a.set(Math.cos(a) * 1.4, 1.6 + (3 - n) * 1.1, Math.sin(a) * 1.4), 0xdffaff, 0.8 + (3 - n) * 0.25, 0.7, { grow: 1, drag: 1.6 });
        }
      }
    if (b > 0) return;
    if (b > -0.9) {
      if (was > 0) evs.push({ kind: 'breath', dist });
      for (let i = 0; i < 4; i++) fx.emit(hole, _a.set((Math.random() - 0.5) * 2.4, 11 + Math.random() * 6, (Math.random() - 0.5) * 2.4), i % 2 ? 0xffffff : 0x9ff0ff, 1.5, 1.3, { g: 8, grow: 1.4, drag: 0.5 });
      if (near && !this.blown && b > -0.6 && up < 2.4) {
        // on the beat, just before it or just after it; or lifted where you stand
        const beat = Math.abs(this.pressed) <= ON_BEAT;
        if (beat || b < -ON_BEAT) {
          this.blown = true;
          this.breath = -0.6;
          evs.push({ kind: 'launch', beat });
        }
      }
      return;
    }
    this.breath = 5.2;
    this.pressed = 99;
    this.blown = false;
  }

  private gather(see: WhaleSees, evs: WhaleEvent[]): void {
    if (this.fresh < 1) return; // (not while a new swarm rises past you)
    const l = this.local(see.pos, _b);
    this.motes.forEach((m, i) => {
      if (!this.dust[i] || Math.hypot(l.x - m.position.x, l.y + 1 - m.position.y, l.z - m.position.z) > CATCH) return;
      this.dust[i] = false;
      m.visible = false;
      _p.copy(m.position).applyMatrix4(this.mat);
      for (let k = 0; k < 16; k++) this.surf.fx.emit(_p, _a.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6), k % 2 ? 0xffe47a : 0xffffff, 0.8, 0.9, { drag: 1.5 });
      const n = this.dust.filter((x) => !x).length;
      const all = n === DUST.length;
      this.haul += ++this.flight;
      if (all) this.nextSwarm = 2.6;
      evs.push({ kind: 'dust', n, all, haul: this.haul, flight: this.flight });
    });
  }

  // ------------------------------------------------------------------ rings of light on its back

  private readonly beatRing: THREE.Mesh;
  private readonly landRing: THREE.Mesh;

  private ring(color: number): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGS + 1) * 6), 3));
    const idx: number[] = [];
    for (let i = 0; i < SEGS; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.frustumCulled = false;
    m.visible = false;
    m.renderOrder = 2;
    this.group.add(m);
    return m;
  }

  /** Lays a ring on its back round (x, z): it follows the round of the back. */
  private lay(m: THREE.Mesh, x: number, z: number, r: number, wide: number, color: number, alpha: number): void {
    m.visible = alpha > 0.01;
    if (!m.visible) return;
    const p = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i <= SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2;
      for (let k = 0; k < 2; k++) {
        const q = r + (k ? wide : 0);
        const px = x + Math.cos(a) * q;
        const pz = z + Math.sin(a) * q;
        p.setXYZ(i * 2 + k, px, backY(px, pz) + 0.1, pz);
      }
    }
    p.needsUpdate = true;
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = alpha;
  }

  /** The ring that closes round the hole: when it is shut, it blows. */
  private closing(b: number): void {
    const k = b / (BEAT * 3);
    if (k > 1.15 || b < -0.35) {
      this.beatRing.visible = false;
      return;
    }
    const now = Math.abs(b) <= ON_BEAT;
    // it goes in steps, one to each puff
    const step = Math.ceil(Math.max(0, k) * 3) - Math.max(0, k) * 3;
    const r = 0.78 + Math.max(0, k) * 1.75;
    this.lay(this.beatRing, HOLE.x, HOLE.z, r, now ? 0.5 : 0.16 + 0.2 * (1 - step), now ? 0xffe14d : 0xd8fbff, b < 0 ? 0.95 * (1 + b / 0.35) : Math.min(1, (1.15 - k) * 6) * 0.9);
  }

  /** Where you will come down, while you are in the air over it: gold on its back, red past the edge. */
  private under(see: WhaleSees): void {
    if (!see.aboard || see.grounded) {
      this.landRing.visible = false;
      return;
    }
    const l = this.local(see.pos, _b);
    const z = THREE.MathUtils.clamp(l.z, JOINT + 0.9, 8.3);
    const w = halfWidth(z) * 0.86;
    const x = THREE.MathUtils.clamp(l.x, -w, w);
    const safe = Math.abs(x - l.x) < 0.05 && Math.abs(z - l.z) < 0.05;
    const up = Math.min(1, Math.max(0, l.y - backY(x, z)) / 9);
    this.lay(this.landRing, x, z, 0.55 + up * 0.5, 0.2, safe ? 0xffe14d : 0xff4f5e, 0.9);
  }

  /** The stardust on the ground: it twinkles, and streams up into the whale as it passes. */
  private shimmer(dt: number, time: number, next: number): void {
    const near = Math.abs(next) < 45 ? 1 - Math.abs(next) / 45 : 0;
    const fx = this.surf.fx;
    for (const p of this.patches) {
      const here = this.group.visible && Math.abs(this.gap(p.at, this.s)) < 45;
      if (Math.random() > dt * (here ? 8 + near * 26 : 3)) continue;
      const a = Math.random() * 7;
      const r = Math.sqrt(Math.random()) * 5.5;
      const g = this.surf.globe;
      const t = _a.set(Math.cos(a), 0, Math.sin(a));
      t.addScaledVector(p.d, -t.dot(p.d)).normalize();
      const d = g.step(p.d, t, r, _b);
      const at = _p.copy(g.c).addScaledVector(d, g.r + g.heightAt(d) + 0.2);
      fx.emit(at, _a.set(0, here ? 1.2 + near * 2.6 : 0.5, 0), a < 3.5 ? 0xffe47a : 0x9ff0ff, 0.5 + near * 0.35, 1.8, { drag: 0.2 });
    }
    void time;
  }

  // ------------------------------------------------------------------ building

  /** Part of the body between two z: rings round its axis, violet over, pale under. */
  private skin(z0: number, z1: number, rings: number): THREE.BufferGeometry {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const M = 24;
    const top = new THREE.Color(0x6a62d2);
    const rim = new THREE.Color(0xa79cf4);
    const pale = new THREE.Color(0xf6efff);
    const c = new THREE.Color();
    for (let i = 0; i <= rings; i++) {
      // closer together towards the nose, where it rounds off
      const u = i / rings;
      const z = z1 > 5 ? lerp(z0, z1, 1 - Math.pow(1 - u, 1.6)) : lerp(z0, z1, u);
      const w = Math.max(0.02, halfWidth(z));
      for (let k = 0; k <= M; k++) {
        const a = (k / M) * Math.PI * 2;
        const x = Math.cos(a) * w;
        const s = Math.sin(a);
        const y = s >= 0 ? backY(x, z) : -BELLY * thick(z) * Math.pow(-s, 0.75);
        pos.push(x, y, z);
        if (s > 0.25) c.copy(rim).lerp(top, smooth(s, 0.25, 0.75));
        else c.copy(pale).lerp(rim, smooth(s, -0.12, 0.25));
        // throat grooves
        if (s < -0.25 && z > 0 && k % 2) c.multiplyScalar(0.84);
        col.push(c.r, c.g, c.b);
        if (i < rings && k < M) {
          const q = i * (M + 1) + k;
          idx.push(q, q + 1, q + M + 1, q + 1, q + M + 2, q + M + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** A fin: a swept wing, thick at the root and thin at the tip, along +x. */
  private wing(len: number, root: number, sweep: number): THREE.BufferGeometry {
    const pos: number[] = [];
    const idx: number[] = [];
    const N = 9;
    const M = 10;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const chord = root * Math.sqrt(Math.max(0.0004, 1 - Math.pow(u, 2.4)));
      const mid = -sweep * u * u;
      for (let k = 0; k <= M; k++) {
        const a = (k / M) * Math.PI * 2;
        pos.push(u * len, Math.sin(a) * lerp(0.26, 0.05, u) + Math.sin(u * 2.2) * 0.25, mid + Math.cos(a) * chord * 0.5);
        if (i < N && k < M) {
          const q = i * (M + 1) + k;
          idx.push(q, q + M + 1, q + 1, q + 1, q + M + 1, q + M + 2);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private build(): void {
    const skin = toon(0xffffff, { vertexColors: true, rough: 0.5 });
    lights ??= toon(0x8ff5ff, { emissive: 0x2a8a9a, rough: 0.3 }).clone();
    const fin = toon(0x8278e2, { rough: 0.5 });
    const body = mesh(sharedGeo('whaleBody', () => this.skin(JOINT - 0.6, NOSE, 26)), skin);
    this.group.add(body);
    // the tail swings from its root
    this.tail.position.set(0, 0, JOINT);
    const back = mesh(sharedGeo('whaleTail', () => this.skin(TAIL - 1, JOINT + 0.5, 8)), skin, 0, 0, -JOINT);
    this.tail.add(back);
    this.flukes.position.set(0, 0, TAIL - 0.6 - JOINT);
    for (const s of [-1, 1]) {
      const f = mesh(sharedGeo('whaleFluke', () => this.wing(3.3, 1.7, 1.5)), fin);
      f.scale.x = s;
      f.userData.keep = true; // (mirrored: merging would turn it inside out)
      this.flukes.add(f);
      const side = new THREE.Group();
      side.position.set(s * 2.9, -0.35, 3);
      const wing = mesh(sharedGeo('whaleWing', () => this.wing(7.2, 3.1, 3.4)), fin);
      wing.scale.x = s;
      wing.userData.keep = true;
      side.add(wing);
      this.fins.push(side);
      this.group.add(side);
      // eyes: small, dark, and kind, with a pale lid
      const z = 6.9;
      const x = halfWidth(z) * 0.95;
      this.group.add(mesh(sphereGeo(0.34, 14, 10), toon(0xe9e0ff, { rough: 0.5 }), s * (x - 0.06), 0.1, z));
      this.group.add(mesh(sphereGeo(0.25, 14, 10), toon(0x1c1636, { rough: 0.1 }), s * (x + 0.08), 0.08, z + 0.08));
      this.group.add(mesh(sphereGeo(0.07, 8, 6), basic(0xffffff), s * (x + 0.27), 0.2, z + 0.18));
      // the line of its mouth, turned up at the end
      const smile = sharedGeo('whaleMouth', () => {
        const pts = [9.75, 9.3, 8.6, 7.9, 7.3].map((q, i) => new THREE.Vector3(halfWidth(q) * 0.99 + 0.02, [-0.42, -0.46, -0.52, -0.5, -0.36][i], q));
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.045, 6);
      });
      const lip = mesh(smile, toon(0x3a3280, { rough: 0.6 }));
      lip.scale.x = s;
      lip.userData.keep = true;
      this.group.add(lip);
      // two rows of lights along the side
      for (let i = 0; i < 9; i++) {
        const zz = 5.6 - i * 1.45;
        const w = halfWidth(zz);
        this.group.add(mesh(sphereGeo(0.15, 8, 6), lights, s * w * 0.985, 0.18 * Math.sin(i * 1.3), zz));
        if (i % 2 && i < 8) {
          const xx = w * 0.7;
          this.group.add(mesh(sphereGeo(0.12, 8, 6), lights, s * xx, backY(xx, zz) - 0.03, zz));
        }
      }
    }
    this.tail.add(this.flukes);
    this.group.add(this.tail);
    // the blowhole
    const rim = mesh(sharedGeo('whaleHole', () => new THREE.TorusGeometry(0.62, 0.16, 8, 20).rotateX(Math.PI / 2)), toon(0x7f74d8, { rough: 0.5 }), HOLE.x, backY(0, HOLE.z) + 0.01, HOLE.z);
    this.group.add(rim, mesh(sharedGeo('whaleHoleIn', () => new THREE.CircleGeometry(0.6, 20).rotateX(-Math.PI / 2)), basic(0x2b2355), HOLE.x, backY(0, HOLE.z) + 0.03, HOLE.z));
    // a small garden along the spine: moss and crystals that have settled there over the years
    const moss = toon(0x58b79a, { rough: 0.9 });
    const gem = toon(0x9ff0ff, { emissive: darken(0x9ff0ff, 0.35), rough: 0.15 });
    for (const [x, z, r] of [[1.5, -1.4, 0.7], [-1.7, 0.2, 0.9], [1.9, 3.1, 0.6], [-0.9, -3.4, 0.6], [-1.6, 5, 0.5]] as const) {
      const m = mesh(sphereGeo(1, 12, 8), moss, x, backY(x, z) - 0.05, z);
      m.scale.set(r, 0.13, r * 1.2);
      this.group.add(m);
      for (let k = 0; k < 2; k++) {
        const c = mesh(sharedGeo('whaleGem', () => new THREE.OctahedronGeometry(0.16).scale(1, 2, 1)), gem, x + (k ? -0.3 : 0.25) * r, backY(x, z) + 0.2, z + (k ? 0.3 : -0.2) * r);
        c.rotation.z = k ? 0.35 : -0.3;
        this.group.add(c);
      }
    }
    // stardust trailing over it
    const star = toon(0xffe47a, { emissive: 0xb88a20, rough: 0.2 });
    for (const q of DUST) {
      const o = new THREE.Group();
      o.position.set(q.x, q.y, q.z);
      o.add(mesh(sharedGeo('whaleDust', () => new THREE.IcosahedronGeometry(0.26, 0)), star));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe9a0, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(2);
      o.add(halo);
      this.motes.push(o);
      this.group.add(o);
    }
    bake(this.group, 'whale');
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m === body || m === back || m.material === fin)) m.castShadow = m.receiveShadow = true;
    });
  }

  /** Stardust on the ground where it dips: so you can see where to wait. */
  private patch(at: number): void {
    const { surf } = this;
    const g = surf.globe;
    const d = this.dirAt(at);
    this.patches.push({ d, at });
    const N = 34;
    const im = new THREE.InstancedMesh(sharedGeo('whaleGrain', () => new THREE.IcosahedronGeometry(0.13, 0)), toon(0xffe47a, { emissive: 0xa87a18, rough: 0.3 }), N);
    const u = g.towards(d, this.dirAt(at + 1));
    const v = new THREE.Vector3().crossVectors(d, u);
    for (let i = 0; i < N; i++) {
      const a = i * 2.4;
      const r = Math.sqrt((i + 0.5) / N) * 5.6;
      const e = g.step(d, _a.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)).normalize(), r);
      const k = 0.55 + ((i * 37) % 10) / 11;
      _m.compose(_b.copy(g.c).addScaledVector(e, g.r + g.heightAt(e) + 0.05), _q.setFromAxisAngle(e, i), _p.setScalar(k));
      im.setMatrixAt(i, _m);
    }
    im.frustumCulled = false;
    surf.scene.add(im);
  }

  /** Tests. */
  view(): Record<string, unknown> {
    return { state: this.state, wait: this.wait, s: this.s, gone: this.gone, low: this.low, round: this.round, dips: this.dips, alt: this.alt, breath: this.breath, swarm: this.swarm, haul: this.haul, dust: [...this.dust], stars: this.motes.map((m) => m.position.toArray()), visible: this.group.visible, pos: this.group.position.toArray(), speed: this.speed };
  }
}
