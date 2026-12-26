import * as THREE from 'three';
import { basic, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { groundMaterial } from './ground';
import { Globe } from './globe';
import type { Surface } from './surface';

// The sand serpent of Dune. When a sandstorm has blown over it comes up and swims round the planet
// just under the sand, and pushes a wave of sand along in front of it. The wave is ground like any
// other, except that it moves: on the glide board you can ride down its front for as long as you
// stay on it, faster than you could ever push.
//
// As with any wave you have to be moving when it reaches you. Then it is a matter of reading: the
// serpent weaves, and its long feelers show which way it goes next. And three times on its way
// round it leaps, right over your head: the wave is gone until it has dived again, and only the
// speed you took down the wave carries you on to where it comes back. The first leap of a ride is
// short, the next one longer, and from the third on it leaps as far as it can.
//
// It says what it is about to do in good time (`advice`), and lights lie on the sand all the way to
// where the wave comes back. Whoever loses the wave is told why, and a pennant stands where the best
// ride so far ended.
//
// `swell` is the wave: the board, the walker, the camera, and the drawn sand all ask it.

/** Metres a second: alone (so it catches whoever sets off early), with a rider, and at the end of a whole ride. */
const ALONE = 15.5;
const SLOW = 13.5;
const FAST = 20.5;
const ROUNDS = 2;
/** The wave: height, how far it reaches ahead and behind, and to the sides. */
const HIGH = 3;
const AHEAD = 15;
const BEHIND = 13;
const FLAT = 4.5;
const WIDE = 9.5;
/** The leap: from where it leaves the sand to where it dives (the first of a ride, the second, and all after that), how high for its length, and how far to the side. */
const LEAPS = [34, 60, 100];
const LEAP = LEAPS[2];
const peak = (len: number): number => 5.6 + len * 0.075;
const ASIDE = 8.5;
/** From the dive on, the wave is back after this far; it swims slower till then, so that you can catch up (the first time a good deal, from the third leap on not at all: it hurries). */
const REST = 24;
const WAITS = [0.74, 0.9, 1.15];
/** How much faster it goes in the air. */
const FASTER = 1.55;
/** Its way is open and straight for this far where it leaps (metres): the longest leap, and most of the way to where the wave is back; the lights show the rest. */
const STRAIGHT = 104;
/** How far ahead of a leap to be heavy, and how far in front of the wave to get going (metres). */
const HEAVY = 21;
const CATCH = 31;
/** Nearer the crest than this the wave is steep: from there the weight gives speed. How far off the leap may leave you. */
const CLOSE = 9;
const FAR = 48;
/** The lights on the sand ahead of it: how many on each side, and how far they reach (far enough to turn in good time, even for somebody who needs a moment). */
const LIGHTS = 17;
const REACH = 38;
/** The body: rings, and metres between them. */
const RINGS = 32;
const GAP = 1.05;
const SIDES = 10;
const STEP = 3;

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

export type SerpentEvent =
  | { kind: 'comes' | 'call' | 'rumble' | 'leap' | 'dive'; dist: number }
  /** You: on the wave, and all the way round. */
  | { kind: 'on' | 'whole' }
  /** Lost it: why, and the share of the way round it had carried you. */
  | { kind: 'lost'; why: Why; share: number }
  /** Past the pennant: further than ever. */
  | { kind: 'best' }
  /** Through a leap: how many in a row. */
  | { kind: 'under'; n: number };

/** Why the wave was lost: thrown off the board, too slow for the leap, off its side, left behind, or too far in front. */
export type Why = 'off' | 'leap' | 'side' | 'behind' | 'ahead';

/** What to do right now, and how much of the time for it is left (1 to 0). */
export interface Advice {
  kind: 'board' | 'wait' | 'go' | 'soon' | 'close' | 'heavy' | 'loose' | 'left' | 'right' | 'push' | 'brake';
  left: number;
}

export interface SerpentSees {
  pos: THREE.Vector3;
  /** On the glide board. */
  riding: boolean;
  /** A race or a trial is on: it keeps away. */
  busy: boolean;
  /** Where the ship stands: the sand stays calm round it. */
  ship: THREE.Vector3;
}

interface Head {
  d: THREE.Vector3;
  f: THREE.Vector3;
  s: THREE.Vector3;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _col = new THREE.Color();

export class Serpent {
  state: 'away' | 'coming' | 'here' | 'going' = 'away';
  /** Metres along its way, and how many it has done this visit. */
  s = 0;
  gone = 0;
  speed = SLOW;
  readonly round: number;
  /** Where on its way it leaps. */
  readonly leaps: number[] = [];
  /** You are on its wave (or under its leap), for this many metres without a break. */
  riding = false;
  carried = 0;
  under = 0;
  /** Where you are from its head: to its left, and ahead. */
  readonly at = { x: 0, z: 99 };
  private touch = 9;
  private onFor = 0;
  told = false;
  advice: Advice | null = null;
  /** Your best ride so far, as a share of the way round (set by the game), and where its end is marked on this ride. */
  best = 0;
  private flagAt = -1;
  private readonly flag = new THREE.Group();
  /** How long each leap is this time. */
  private readonly long = [LEAPS[0], LEAPS[0], LEAPS[0]];
  /** How far up it is: 0 deep down, 1 pushing its wave. */
  private up = 0;
  private amp = 0;
  private storms = 0;
  private wasStorm = false;
  private rumble = 0;
  private lastX = 0;
  private wait = -1;
  /** Its way round: directions, STEP metres apart. */
  private readonly way: THREE.Vector3[];
  private readonly now: Head = { d: new THREE.Vector3(), f: new THREE.Vector3(), s: new THREE.Vector3() };
  private readonly soon: Head = { d: new THREE.Vector3(), f: new THREE.Vector3(), s: new THREE.Vector3() };
  private readonly ship = new THREE.Vector3(0, 9999, 0);

  readonly group = new THREE.Group();
  private readonly body: THREE.Mesh;
  readonly head = new THREE.Group();
  private readonly spines: THREE.InstancedMesh;
  private readonly feelers: THREE.InstancedMesh;
  private readonly tips: THREE.Object3D[] = [];
  private readonly sand: THREE.Mesh;
  private readonly NX = 25;
  private readonly NZ = 32;
  /** Where the middle of each ring of its body is (world), and how far it is over the ground. */
  private readonly rings: { p: THREE.Vector3; y: number; r: number }[] = [];

  constructor(private readonly surf: Surface) {
    this.way = this.findWay();
    this.round = this.way.length * STEP;
    for (let k = 0; k < RINGS; k++) {
      const u = k / (RINGS - 1);
      this.rings.push({ p: new THREE.Vector3(), y: -9, r: 1.45 * Math.sqrt(smooth(u, -0.06, 0.16)) * (1 - 0.94 * smooth(u, 0.3, 1)) });
    }
    this.body = this.makeBody();
    this.spines = new THREE.InstancedMesh(sharedGeo('serpentSpine', () => new THREE.ConeGeometry(0.34, 1, 5).scale(0.4, 1, 1.25).translate(0, 0.42, 0)), toon(0xffc94a, { emissive: 0x5a3500, rough: 0.35 }), RINGS);
    this.feelers = new THREE.InstancedMesh(sphereGeo(0.17, 8, 6), toon(0xffe27a, { emissive: 0xb87a10, rough: 0.3 }), LIGHTS * 2);
    this.makeHead();
    this.sand = this.makeSand();
    this.makeFlag();
    for (const o of [this.body, this.spines, this.feelers, this.sand]) o.frustumCulled = false;
    this.body.castShadow = this.spines.castShadow = true;
    this.group.add(this.body, this.spines, this.feelers, this.head, this.sand, this.flag);
    this.group.visible = false;
    this.group.name = 'serpent';
    surf.scene.add(this.group);
  }

  // ------------------------------------------------------------------ its way round

  /**
   * A great circle where the ground is open, with three straight stretches for the leaps and bends
   * in between. Whatever stands in the way is gone round in good time.
   */
  private findWay(): THREE.Vector3[] {
    const { surf } = this;
    const g = surf.globe;
    const n = Math.round((Math.PI * 2 * g.r) / STEP);
    const pad = new THREE.Vector3(0, 1, 0);
    const things: { d: THREE.Vector3; r: number }[] = [];
    // (what is low the wave covers at its crest, but not at its foot, where you ride)
    for (const c of surf.colliders) things.push({ d: c.d, r: c.r + (c.top - g.heightAt(c.d) > 1.5 ? 6.5 : 4) });
    for (const k of surf.keepOut) things.push({ d: k.d, r: k.r * 0.8 + 6 });
    for (const w of surf.waters) things.push({ d: w.d, r: w.r + 6 });
    for (const q of surf.lap.gates) things.push({ d: q.d, r: 8 });
    const O = 19;
    const off = (j: number): number => (j - (O - 1) / 2) * 2;
    let best: { cost: number; dirs: THREE.Vector3[]; leaps: number[] } | null = null;
    const need = Math.round(STRAIGHT / STEP);
    for (const from of [30, 42, 54, 68])
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const start = g.step(pad, out, from);
        const along = new THREE.Vector3().crossVectors(out, pad).normalize();
        const side = new THREE.Vector3().crossVectors(start, along);
        const near = things.filter((q) => Math.abs(Math.asin(clamp(q.d.dot(side), -1, 1))) * g.r < q.r + 20);
        const block = new Float32Array(n * O);
        const d = new THREE.Vector3();
        const e = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
          g.step(start, along, i * STEP, d);
          for (let j = 0; j < O; j++) {
            g.step(d, side, off(j), e);
            let c = 0;
            for (const q of near) {
              const far = e.distanceTo(q.d) * g.r;
              if (far < q.r) c += 60 + (q.r - far) * 20;
            }
            block[i * O + j] = c;
          }
        }
        // the three most open straight stretches, well apart
        const mid = (O - 1) / 2;
        const free = Array.from({ length: n }, (_, i) => {
          let c = 0;
          for (let m = 0; m < need; m++) for (let j = -2; j <= 2; j++) c += block[((i + m) % n) * O + mid + j];
          return { i, c };
        }).sort((x, y) => x.c - y.c);
        const sites: number[] = [];
        let cost = 0;
        for (const f of free) {
          if (sites.length >= 3) break;
          if (sites.some((q) => Math.min((q - f.i + n) % n, (f.i - q + n) % n) < n / 3.9)) continue;
          sites.push(f.i);
          cost += f.c;
        }
        if (sites.length < 3) continue;
        sites.sort((x, y) => x - y);
        // the bends it would like: from side to side, straight where it leaps
        const like = new Float32Array(n);
        for (let q = 0; q < 3; q++) {
          const s0 = sites[q] + need;
          const len = (sites[(q + 1) % 3] - s0 + n * 2) % n;
          const waves = Math.max(1, Math.round((len * STEP) / 84));
          for (let m = 0; m < len; m++) like[(s0 + m) % n] = 7.5 * Math.sin((m / len) * Math.PI * 2 * waves) * (q % 2 ? -1 : 1);
        }
        // the cheapest way through, from the first stretch round to itself
        const t0 = sites[0];
        let c = new Float32Array(O).fill(1e6);
        c[mid] = 0;
        const by: Int8Array[] = [];
        for (let m = 1; m <= n; m++) {
          const i = (t0 + m) % n;
          const cn = new Float32Array(O);
          const b = new Int8Array(O);
          for (let j = 0; j < O; j++) {
            let lo = 1e9;
            for (let v = -1; v <= 1; v++) {
              if (j + v < 0 || j + v >= O) continue;
              const w = c[j + v] + (v ? 1.2 : 0);
              if (w < lo) (lo = w), (b[j] = v);
            }
            cn[j] = lo + block[i * O + j] + (off(j) - like[i]) ** 2 * 0.12;
          }
          by.push(b);
          c = cn;
        }
        cost += c[mid];
        if (best && cost >= best.cost) continue;
        const o = new Float32Array(n);
        let j = mid;
        for (let m = n; m >= 1; m--) {
          o[(t0 + m) % n] = off(j);
          j += by[m - 1][j];
        }
        // rounded off, twice
        let r = o;
        for (let pass = 0; pass < 3; pass++) {
          const w = r;
          r = w.map((_, i) => (w[(i + n - 2) % n] + w[(i + n - 1) % n] * 2 + w[i] * 2 + w[(i + 1) % n] * 2 + w[(i + 2) % n]) / 8);
        }
        const dirs = Array.from({ length: n }, (_, i) => g.step(g.step(start, along, i * STEP), side, r[i]));
        best = { cost, dirs, leaps: sites.map((q) => q * STEP) };
      }
    // even steps along the bent line, and the leaps moved with them
    const b = best!;
    const far = [0];
    for (let i = 0; i < b.dirs.length; i++) far.push(far[i] + g.arc(b.dirs[i], b.dirs[(i + 1) % b.dirs.length]));
    const all = far[far.length - 1];
    const count = Math.round(all / STEP);
    const way: THREE.Vector3[] = [];
    for (let k = 0, i = 0; k < count; k++) {
      const want = (k / count) * all;
      while (far[i + 1] < want) i++;
      way.push(b.dirs[i].clone().lerp(b.dirs[(i + 1) % b.dirs.length], (want - far[i]) / (far[i + 1] - far[i])).normalize());
    }
    for (const q of b.leaps) this.leaps.push((far[Math.round(q / STEP)] / all) * count * STEP + 24);
    return way;
  }

  /** Metres from b to a along its way, the short way round. */
  gap(a: number, b: number): number {
    const r = this.round;
    return ((((a - b) % r) + r * 1.5) % r) - r / 2;
  }

  /** How far past the start of the nearest leap station q is (from -60 on; or null). */
  private leapAt(q: number): { x: number; i: number; len: number } | null {
    let tail: { x: number; i: number; len: number } | null = null;
    for (let i = 0; i < this.leaps.length; i++) {
      const x = this.gap(q, this.leaps[i]);
      const len = this.long[i];
      if (x > -60 && x < len + REST + 3) return { x, i, len };
      // (the next leap may begin to count before the long one before it is quite forgotten)
      if (x > 0 && x < len + REST + 40) tail = { x, i, len };
    }
    return tail;
  }

  /** The line itself, without the sidestep of a leap. */
  private lineAt(q: number, out: THREE.Vector3): THREE.Vector3 {
    const n = this.way.length;
    const u = (((q / STEP) % n) + n) % n;
    const i = Math.floor(u);
    return out.copy(this.way[i % n]).lerp(this.way[(i + 1) % n], u - i).normalize();
  }

  /** Direction, heading, and left at station q (q goes on past the end). */
  headAt(q: number, out: Head, side = 0, leaning = true): Head {
    this.lineAt(q - 2, _e);
    this.lineAt(q + 2, out.f);
    out.f.sub(_e);
    // (the mean of a few points: no kinks at the joints)
    this.lineAt(q - 1.5, out.d).add(this.lineAt(q + 1.5, _e)).add(this.lineAt(q, _e)).normalize();
    out.f.addScaledVector(out.d, -out.f.dot(out.d)).normalize();
    out.s.crossVectors(out.d, out.f);
    const l = leaning ? this.leapAt(q) : null;
    const lean = l && l.x > 0 && l.x < l.len + REST ? (l.i % 2 ? -1 : 1) * ASIDE * (l.x < l.len ? smooth(l.x, 0, l.len * 0.85) : 1 - smooth(l.x, l.len, l.len + REST)) : 0;
    if (lean + side !== 0) this.surf.globe.step(out.d, out.s, lean + side, out.d);
    return out;
  }

  // ------------------------------------------------------------------ the wave

  private shape(x: number, z: number): number {
    const c = z + (x * x) / 24;
    const f = c >= 0 ? c / AHEAD : -c / BEHIND;
    if (f >= 1) return 0;
    const w = 1 - smooth(Math.abs(x), FLAT, WIDE);
    // steep under the crest, with a long gentle foot: there the board finds its place by itself
    return (c >= 0 ? (1 - f) ** 3 * (1 + 1.6 * f) : 0.5 + 0.5 * Math.cos(f * Math.PI)) * w;
  }

  /** How high the wave lifts the sand under world point p, now or a moment later (0 or LOOK). */
  swell(p: THREE.Vector3, later = false): number {
    if (this.amp < 0.02) return 0;
    const h = later ? this.soon : this.now;
    const d = this.surf.globe.up(p, _a).sub(h.d).multiplyScalar(this.surf.globe.r);
    if (d.lengthSq() > 330) return 0;
    const v = this.amp * this.shape(d.dot(h.s), d.dot(h.f));
    return v <= 0 ? 0 : v * smooth(p.distanceTo(this.ship), 5, 13);
  }

  /** The sand of the wave moves along with it, and takes a board with it: how hard (0..1), and where to (m/s). */
  flow(p: THREE.Vector3, out: THREE.Vector3): number {
    const k = Math.min(1, this.swell(p) / 0.7);
    if (k > 0) out.copy(this.now.f).multiplyScalar(this.speed);
    return k;
  }

  // ------------------------------------------------------------------ living

  /** Comes up now, at station q. */
  come(q: number): void {
    this.state = 'coming';
    this.s = q;
    this.gone = this.carried = this.under = this.up = 0;
    this.riding = this.told = false;
    this.wait = -1;
    this.speed = SLOW;
  }

  /** 0..1: it is in the air over you (the camera looks up). */
  get overhead(): number {
    const l = this.riding ? this.leapAt(this.s) : null;
    return l ? smooth(l.x, -4, 8) * (1 - smooth(l.x, l.len - 6, l.len + 10)) : 0;
  }

  /** Metres from p to its head. */
  near(p: THREE.Vector3): number {
    return this.head.position.distanceTo(p);
  }

  /** The station nearest to p. */
  nearest(p: THREE.Vector3): number {
    const d = this.surf.globe.up(p, _p);
    let hi = -2;
    let at = 0;
    this.way.forEach((w, i) => {
      const q = w.dot(d);
      if (q > hi) (hi = q), (at = i);
    });
    return at * STEP;
  }

  update(dt: number, time: number, see: SerpentSees): SerpentEvent[] {
    const evs: SerpentEvent[] = [];
    if (dt <= 0) return evs;
    this.ship.copy(see.ship);
    const st = this.surf.storm;
    if (this.state === 'away') {
      // the storm loosens the sand: after the first one, and then every other, it comes
      if (st) {
        const on = st.phase === 'storm';
        if (this.wasStorm && !on && this.storms++ % 2 === 0) this.wait = 3;
        this.wasStorm = on;
      }
      if (this.wait >= 0 && !see.busy) {
        this.wait -= dt;
        if (this.wait < 0) {
          this.come(this.nearest(see.pos) - this.round * 0.24);
          evs.push({ kind: 'comes', dist: 60 });
        }
      }
      return evs;
    }
    // no storm while it is up: you need to see where it goes
    if (st && st.phase === 'calm') st.t = Math.max(st.t, 12);
    const l = this.leapAt(this.s);
    const x = l ? l.x : -99;
    // the first leap over you is short, and each one after it longer (settled well before it, while all of it is still in the sand)
    if (l && x < -40) this.long[l.i] = l.len = LEAPS[this.riding ? Math.min(this.leapt, LEAPS.length - 1) : 0];
    if (x > -40 && x < 0) this.waits = WAITS[this.riding ? Math.min(this.leapt, WAITS.length - 1) : 0];
    const len = l ? l.len : LEAP;
    const most = this.riding ? lerp(SLOW, FAST, Math.min(1, this.carried / this.round)) : ALONE;
    const want = most * (x > 0 && x < len ? FASTER : x >= len && x < len + REST ? this.waits : 1);
    this.speed += (want - this.speed) * Math.min(1, dt * (x > -2 && x < len + REST + 2 ? 9 : 1.5));
    this.s += this.speed * dt;
    this.gone += this.speed * dt;
    if (this.state === 'coming') {
      this.up = Math.min(1, this.up + dt / 4);
      if (this.up >= 1) this.state = 'here';
    } else if (this.state === 'here') {
      const calm = x < -45 || x > len + REST;
      if (calm && (see.busy || (!this.riding && this.gone > this.round * ROUNDS) || this.carried > this.round + 30)) this.state = 'going';
    } else {
      this.up = Math.max(0, this.up - dt / 3);
      if (this.up <= 0) {
        this.state = 'away';
        this.amp = 0;
        this.riding = false;
        this.group.visible = false;
        this.wasStorm = false;
        return evs;
      }
    }
    // the wave heaves before a leap, falls away while it is in the air, and comes back after the dive
    const heave = 1 + 0.4 * smooth(x, -30, -6);
    const there = x < 0 ? 1 : x < len ? 1 - smooth(x, 0, 9) : smooth(x, len + REST * 0.55, len + REST);
    this.amp = HIGH * smooth(this.up, 0, 1) * (x > 0 ? (x < len ? 1.4 : 1) : heave) * there;
    this.headAt(this.s, this.now);
    this.headAt(this.s + this.speed * 0.2, this.soon);

    const at = _p.copy(this.surf.globe.c).addScaledVector(this.now.d, this.surf.globe.r + this.surf.globe.heightAt(this.now.d));
    const dist = at.distanceTo(see.pos);
    const past = (q: number): boolean => this.lastX < q && x >= q && x - this.lastX < 5;
    if (past(-30)) evs.push({ kind: 'call', dist });
    if (past(1)) (evs.push({ kind: 'leap', dist }), this.burst(at, 26));
    if (past(len)) (evs.push({ kind: 'dive', dist }), this.burst(at, 34));
    this.rumble -= dt;
    if (this.rumble <= 0 && this.amp > 0.5) {
      this.rumble = 0.45;
      evs.push({ kind: 'rumble', dist });
    }
    this.judge(dt, x, len, see, evs);
    this.advise(x, len, see);
    this.lastX = x;
    this.draw(time, dt);
    return evs;
  }

  /** Are you on it? */
  private judge(dt: number, x: number, len: number, see: SerpentSees, evs: SerpentEvent[]): void {
    const d = this.surf.globe.up(see.pos, _a).sub(this.now.d).multiplyScalar(this.surf.globe.r);
    this.at.x = d.dot(this.now.s);
    this.at.z = d.lengthSq() > 3600 ? 99 : d.dot(this.now.f);
    const on = see.riding && this.swell(see.pos) > 0.12 && this.at.z > -2.5;
    const leaping = x > 0 && x < len + REST;
    // (right at its foot the sand hardly rises, but that is where the wave carries you best)
    const foot = see.riding && this.at.z > 0 && this.at.z < 20 && Math.abs(this.at.x) < 9;
    this.touch = on || foot || leaping ? 0 : this.touch + dt; // (there is no wave to be on while it leaps)
    if (this.touch === 0) (this.leftX = this.at.x), (this.leftZ = this.at.z);
    if (!this.riding) {
      this.onFor = on ? this.onFor + dt : 0;
      // (in front of the crest: somebody the wave is just slipping away under is not riding it)
      if (this.onFor > 1.1 && this.at.z > 0) {
        this.riding = true;
        this.carried = this.under = this.leapt = 0;
        this.told = this.over = false;
        this.plant(this.best > 0.05 && this.best < 1 ? this.s + this.best * this.round : -1);
        evs.push({ kind: 'on' });
      }
      return;
    }
    this.carried += this.speed * dt;
    if (!see.riding || this.at.z === 99 || (leaping ? Math.hypot(this.at.x, this.at.z) > FAR : this.touch > (this.at.z > 2 && Math.abs(this.at.x) < 11 ? 5 : 1.4))) {
      this.riding = false;
      this.onFor = 0;
      this.plant(-1);
      const why: Why = !see.riding ? 'off' : x > 0 && x < len + REST + 38 && this.leftZ < 2 ? 'leap' : this.leftZ < -1.5 ? 'behind' : Math.abs(this.leftX) > 6 ? 'side' : this.leftZ < 2 ? 'behind' : 'ahead'; // (judged by where you left it: a moment later whoever steered off its side is behind it too)
      evs.push({ kind: 'lost', why, share: this.carried / this.round });
      return;
    }
    if (this.flagAt > 0 && this.s > this.flagAt) {
      this.flagAt = -1;
      evs.push({ kind: 'best' });
    }
    if (x > 1 && x < len) {
      if (!this.over) this.leapt++;
      this.over = true;
    }
    else if (on && this.over && (x > len || x < 0)) {
      this.over = false;
      evs.push({ kind: 'under', n: ++this.under });
    }
    if (!this.told && this.carried > this.round) {
      this.told = true;
      evs.push({ kind: 'whole' });
    }
  }
  /** It has leapt over you, and you are not back on its wave yet. */
  private over = false;
  /** Leaps met on this ride. */
  private leapt = 0;
  /** Where on the wave you were last. */
  private leftX = 0;
  private leftZ = 0;
  private waits = WAITS[0];

  /** What somebody on the wave, or waiting for it, had better do now. */
  private advise(x: number, len: number, see: SerpentSees): void {
    const { at } = this;
    this.advice = null;
    if (this.state === 'going' || see.busy) return;
    if (!this.riding) {
      // it is on its way to you, and you stand where its wave will pass
      const far = this.gap(this.nearest(see.pos), this.s);
      const beside = this.lineAt(this.nearest(see.pos), _e).distanceTo(this.surf.globe.up(see.pos, _c)) * this.surf.globe.r;
      if (far < 3 || far > 78 || beside > 10 || this.up < 0.5) return;
      this.advice = !see.riding ? { kind: 'board', left: far / 78 } : far > CATCH ? { kind: 'wait', left: (far - CATCH) / (78 - CATCH) } : { kind: 'go', left: 0 };
      return;
    }
    if (x > -40 && x < -HEAVY) this.advice = { kind: at.z > CLOSE ? 'close' : 'soon', left: (-x - HEAVY) / (40 - HEAVY) };
    else if (x >= -HEAVY && x < 2) this.advice = { kind: 'heavy', left: (2 - x) / (HEAVY + 2) };
    else if (x >= 2 && x < len + REST && at.z > 26) this.advice = { kind: 'brake', left: 0 };
    else if (x >= 2 && x < len + REST * 0.7) this.advice = { kind: 'loose', left: 1 - x / (len + REST * 0.7) };
    else if (Math.abs(at.x) > 4.5) this.advice = { kind: at.x > 0 ? 'right' : 'left', left: 0 };
    else if (at.z < 0.5) this.advice = { kind: 'push', left: 0 };
    else if (at.z > 18) this.advice = { kind: 'brake', left: 0 };
  }

  /** Seconds until its wave reaches p (or null: it is not about, or p lies far off its way). */
  comesIn(p: THREE.Vector3): number | null {
    if (this.state !== 'here' && this.state !== 'coming') return null;
    const q = this.nearest(p);
    if (this.lineAt(q, _e).distanceTo(this.surf.globe.up(p, _c)) * this.surf.globe.r > 40) return null;
    return ((((q - this.s) % this.round) + this.round) % this.round) / ALONE;
  }

  /** The pennant where the best ride ended: across its way at station q (below 0: put away). */
  private plant(q: number): void {
    this.flagAt = q;
    this.flag.visible = q > 0;
    if (q <= 0) return;
    const g = this.surf.globe;
    const h: Head = { d: new THREE.Vector3(), f: new THREE.Vector3(), s: new THREE.Vector3() };
    this.headAt(q, h);
    this.flag.position.copy(g.c).addScaledVector(h.d, g.r + g.heightAt(h.d));
    Globe.basis(h.d, h.f, this.flag.quaternion);
  }

  /** Two poles with a string of pennants between them, high enough for the wave to go under. */
  private makeFlag(): void {
    const pole = toon(0xfff3dc, { rough: 0.5 });
    const gold = toon(0xffc94a, { emissive: 0x8a5a00, rough: 0.35 });
    const teal = toon(0x1fa7a0, { emissive: 0x0a4a48, rough: 0.45 });
    const W = 10.5;
    const high = 8.4;
    for (const s of [-1, 1]) {
      this.flag.add(mesh(sharedGeo('serpentPole', () => new THREE.CylinderGeometry(0.13, 0.2, 10, 8)), pole, s * W, 4, 0));
      this.flag.add(mesh(sphereGeo(0.42, 14, 10), gold, s * W, 9.1, 0));
    }
    const sag = (u: number): number => high - 1.5 * (1 - u * u);
    this.flag.add(mesh(sharedGeo('serpentRope', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => new THREE.Vector3((i / 6 - 1) * W, sag(i / 6 - 1), 0))), 30, 0.05, 5)), pole));
    const tri = sharedGeo('serpentPennant', () => new THREE.ConeGeometry(0.62, 1.5, 3).scale(1, -1, 0.12).translate(0, -0.75, 0));
    for (let i = 0; i < 11; i++) {
      const u = (i - 5) / 5.6;
      this.flag.add(mesh(tri, i % 2 ? teal : gold, u * W, sag(u), 0));
    }
    this.flag.visible = false;
  }

  /** Somebody up against its body where it goes in or out of the sand is moved aside. */
  nudge(p: THREE.Vector3, dt: number): void {
    if (!this.group.visible) return;
    const g = this.surf.globe;
    const a = g.alt(p);
    for (const r of this.rings) {
      if (r.r < 0.4 || r.y < 0.5) continue;
      const up = g.alt(r.p) - a;
      if (up > 1.8 + r.r || up < -r.r) continue;
      const v = _b.subVectors(p, r.p);
      const u = g.up(p, _c);
      v.addScaledVector(u, -v.dot(u));
      const l = v.length();
      const need = r.r + 0.6;
      if (l >= need) continue;
      if (l < 0.01) v.copy(this.now.s);
      p.addScaledVector(v.normalize(), Math.min(need - l, 14 * dt));
      g.setAlt(p, a);
      return;
    }
  }

  /** The camera beside its body, never in it. */
  keepCamera(c: THREE.Vector3): void {
    if (!this.group.visible) return;
    for (const r of this.rings) {
      const v = _b.subVectors(c, r.p);
      const l = v.length();
      const need = r.r + 1.3;
      if (r.y > 0.5 && l < need) {
        c.addScaledVector(l > 0.05 ? v.divideScalar(l) : v.copy(this.now.s), need - l);
        return;
      }
    }
  }

  // ------------------------------------------------------------------ what you see

  private burst(at: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 7;
      const v = 2 + Math.random() * 5;
      this.surf.fx.emit(at, _b.set(Math.cos(a) * v, 4 + Math.random() * 8, Math.sin(a) * v), i % 3 ? 0xf7d59a : 0xe9a35e, 1.6, 1.4, { g: 12, grow: 1.2, drag: 0.6 });
    }
  }

  private draw(time: number, dt: number): void {
    const { surf } = this;
    const g = surf.globe;
    this.group.visible = true;
    const h: Head = { d: _tmp[0], f: _tmp[1], s: _tmp[2] };
    // the middle of each ring: in the wave, or up in the leap
    const deep = lerp(-4.5, 0, smooth(this.up, 0, 1));
    this.rings.forEach((r, k) => {
      const q = this.s - k * GAP;
      this.headAt(q, h);
      const gh = g.heightAt(h.d);
      _p.copy(g.c).addScaledVector(h.d, g.r + gh);
      const l = this.leapAt(q);
      const u = l ? l.x / l.len : -1;
      let y = this.swell(_p) * 0.82 - r.r * 0.55 + Math.sin(k * 0.55 - time * 4) * 0.16 + deep;
      if (u > 0 && u < 1) y = Math.max(y, -1.9 + (peak(l!.len) + 1.9) * 4 * u * (1 - u));
      else if (l && l.x < l.len + 4 && l.x > -4) y = Math.min(y, -1.9 + Math.max(0, Math.abs(l.x - l.len / 2) - l.len / 2) * 0.4);
      r.y = y;
      r.p.copy(g.c).addScaledVector(h.d, g.r + gh + y);
    });
    this.skin();
    // the head looks where it goes
    const r0 = this.rings[0];
    const t = _f.subVectors(r0.p, this.rings[2].p).normalize();
    const up = g.up(r0.p, _c);
    up.addScaledVector(t, -up.dot(t)).normalize();
    this.head.quaternion.copy(Globe.basis(up, t, _q));
    this.head.position.copy(r0.p).addScaledVector(t, 0.3);
    const glowing = this.leapAt(this.s);
    // its feelers glide over the sand ahead, along the way it is going to take
    // (while it is in the air they lie on the sand, all the way to where the wave will come back)
    const air = glowing ? smooth(glowing.x, -1, 5) * (1 - smooth(glowing.x, glowing.len + REST * 0.5, glowing.len + REST * 0.9)) : 0;
    const calm = Math.max(clamp(this.amp / HIGH, 0, 1), air);
    const flash = glowing && glowing.x > -40 && glowing.x < 0 ? 1.35 + 0.45 * Math.sin(time * (glowing.x > -HEAVY ? 24 : 12)) : 1 + 0.5 * air;
    let i = 0;
    for (const side of [-1, 1]) {
      for (let k = 0; k < LIGHTS; k++) {
        let q = this.s + 2 + (k / (LIGHTS - 1)) * (REACH - 2);
        let wide = 2.2 + Math.min(2.6, k * 0.3);
        if (air > 0 && glowing) {
          const end = this.s - glowing.x + glowing.len + REST * 0.85;
          const n = LIGHTS - 1;
          q = lerp(q, end - (n - k) * Math.min(4, Math.max(0.5, (end - this.s) / n)), air);
          wide = lerp(wide, 3.1, air);
        }
        this.headAt(q, h, side * (wide + Math.sin(time * 3 + k * 0.5) * 0.25));
        _p.copy(g.c).addScaledVector(h.d, g.r + g.heightAt(h.d));
        _p.addScaledVector(h.d, this.swell(_p) + 0.3 + Math.sin(time * 5 - k * 0.7) * 0.1);
        const z = calm * flash * (1.15 - k * 0.025);
        this.feelers.setMatrixAt(i++, _m.compose(_p, _q.identity(), _s.setScalar(Math.max(0.001, z))));
        if (k === LIGHTS - 1) {
          const tip = this.tips[side < 0 ? 0 : 1];
          tip.position.copy(_p).addScaledVector(h.d, 1.5); // (up on its feeler, clear of the sand)
          tip.scale.setScalar(Math.max(0.001, calm * flash));
        }
      }
    }
    this.feelers.instanceMatrix.needsUpdate = true;
    this.heap();
    // sand thrown off the crest and the two shoulders
    if (this.amp > 0.4)
      for (let k = 0; k < 3; k++) {
        if (Math.random() > dt * 22) continue;
        const sx = (Math.random() * 2 - 1) * 8;
        const e = g.step(this.now.d, this.now.s, sx, _e);
        g.step(e, this.now.f, -(sx * sx) / 24 - 0.5, e);
        _p.copy(g.c).addScaledVector(e, g.r + g.heightAt(e));
        _p.addScaledVector(e, this.swell(_p) + 0.1);
        surf.fx.emit(_p, _b.set((Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3), 0xfbe3b4, 1, 1, { g: 5, grow: 1.6, drag: 1 });
      }
  }

  /** The tube of its body round the rings. */
  private skin(): void {
    const pos = this.body.geometry.getAttribute('position') as THREE.BufferAttribute;
    const nrm = this.body.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const g = this.surf.globe;
    const n = this.rings.length;
    for (let k = 0; k < n; k++) {
      const r = this.rings[k];
      const t = _f.subVectors(this.rings[Math.max(0, k - 1)].p, this.rings[Math.min(n - 1, k + 1)].p).normalize();
      const up = g.up(r.p, _c);
      up.addScaledVector(t, -up.dot(t)).normalize();
      const side = _b.crossVectors(up, t);
      for (let j = 0; j <= SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        _e.copy(side).multiplyScalar(c).addScaledVector(up, s);
        nrm.setXYZ(k * (SIDES + 1) + j, _e.x, _e.y, _e.z);
        // (a little broader than high)
        _p.copy(r.p).addScaledVector(side, c * r.r * 1.12).addScaledVector(up, s * r.r * 0.92);
        pos.setXYZ(k * (SIDES + 1) + j, _p.x, _p.y, _p.z);
      }
      const z = k < 2 ? 0.001 : r.r * (k % 2 ? 0.72 : 1);
      Globe.basis(up, t, _q);
      this.spines.setMatrixAt(k, _m.compose(_p.copy(r.p).addScaledVector(up, r.r * 0.86), _q, _s.set(z, z, z)));
    }
    pos.needsUpdate = nrm.needsUpdate = this.spines.instanceMatrix.needsUpdate = true;
  }

  /** The heaped-up sand. */
  private heap(): void {
    this.sand.visible = this.amp > 0.03;
    if (!this.sand.visible) return;
    const { NX, NZ, surf } = this;
    const g = surf.globe;
    const pos = this.sand.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.sand.geometry.getAttribute('color') as THREE.BufferAttribute;
    const e = _e;
    for (let j = 0; j < NZ; j++) {
      const z = lerp(-BEHIND - 2.5, AHEAD + 0.4, j / (NZ - 1));
      for (let i = 0; i < NX; i++) {
        const x = lerp(-WIDE - 0.4, WIDE + 0.4, i / (NX - 1));
        e.copy(this.now.d).multiplyScalar(g.r).addScaledVector(this.now.s, x).addScaledVector(this.now.f, z).normalize();
        const gh = g.heightAt(e);
        _p.copy(g.c).addScaledVector(e, g.r + gh);
        const w = this.swell(_p);
        _p.addScaledVector(e, w - 0.12 * (1 - Math.min(1, w / 0.14)));
        const q = j * NX + i;
        pos.setXYZ(q, _p.x, _p.y, _p.z);
        surf.groundTint(e, gh, 0, _col);
        // fresh sand from below is lighter at the crest, and the back lies churned
        const k = Math.min(1, w / HIGH);
        _col.lerp(FRESH, k * k * 0.75);
        if (z < -1) _col.multiplyScalar(1 - 0.1 * k * (0.5 + 0.5 * Math.sin(z * 2.2 + Math.abs(x) * 1.1)));
        col.setXYZ(q, _col.r, _col.g, _col.b);
      }
    }
    pos.needsUpdate = col.needsUpdate = true;
    this.sand.geometry.computeVertexNormals();
  }

  private makeSand(): THREE.Mesh {
    const { NX, NZ } = this;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NX * NZ * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(NX * NZ * 3), 3));
    const idx: number[] = [];
    for (let j = 0; j < NZ - 1; j++)
      for (let i = 0; i < NX - 1; i++) {
        const q = j * NX + i;
        idx.push(q, q + NX, q + 1, q + 1, q + NX, q + NX + 1);
      }
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, groundMaterial('dune', this.surf.globe.c));
    m.receiveShadow = true;
    return m;
  }

  private makeBody(): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    const n = RINGS * (SIDES + 1);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const col = new Float32Array(n * 3);
    const idx: number[] = [];
    const back = new THREE.Color(0x1fa7a0);
    const band = new THREE.Color(0x14787f);
    const belly = new THREE.Color(0xffe9c4);
    for (let k = 0; k < RINGS; k++)
      for (let j = 0; j <= SIDES; j++) {
        const s = Math.sin((j / SIDES) * Math.PI * 2);
        _col.copy(k % 4 === 3 ? band : back).lerp(belly, 1 - smooth(s, -0.35, 0.05));
        col.set([_col.r, _col.g, _col.b], (k * (SIDES + 1) + j) * 3);
        if (k < RINGS - 1 && j < SIDES) {
          const q = k * (SIDES + 1) + j;
          idx.push(q, q + SIDES + 1, q + 1, q + 1, q + SIDES + 1, q + SIDES + 2);
        }
      }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    return new THREE.Mesh(geo, toon(0xffffff, { vertexColors: true, rough: 0.45 }));
  }

  private makeHead(): void {
    const skin = toon(0x1fa7a0, { rough: 0.45 });
    const pale = toon(0xffe9c4, { rough: 0.6 });
    const gold = toon(0xffc94a, { emissive: 0x5a3500, rough: 0.35 });
    const h = this.head;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh => {
      const m = mesh(geo, mat, x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      h.add(m);
      return m;
    };
    // a broad, shovel-shaped head: made to push sand
    add(sphereGeo(1, 20, 14), skin, 0, 0.12, 0.5, 1.45, 0.92, 1.9);
    add(sphereGeo(1, 18, 12), skin, 0, -0.02, 1.75, 1.15, 0.6, 1.25);
    add(sphereGeo(1, 18, 10), pale, 0, -0.32, 0.9, 1.3, 0.62, 2);
    for (const s of [-1, 1]) {
      add(sphereGeo(0.42, 14, 10), skin, s * 0.86, 0.72, 1);
      add(sphereGeo(0.34, 14, 10), toon(0xfff6d8, { rough: 0.25 }), s * 0.98, 0.78, 1.16);
      add(sphereGeo(0.19, 12, 8), toon(0x2a1c10, { rough: 0.1 }), s * 1.12, 0.82, 1.4);
      add(sphereGeo(0.06, 8, 6), basic(0xffffff), s * 1.12, 0.93, 1.53);
      add(sphereGeo(0.09, 8, 6), toon(0x14787f), s * 0.36, 0.4, 2.72);
      // horns, swept back
      const horn = add(sharedGeo('serpentHorn', () => {
        const pts = [0, 0.3, 0.6, 1].map((u) => new THREE.Vector3(u * u * 0.7, u * 0.95, -u * 2.1));
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.24, 7);
        const p = tube.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          const u = Math.floor(i / 8) / 10;
          const c = new THREE.CatmullRomCurve3(pts).getPoint(u);
          const k = 1 - 0.92 * u;
          p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k);
        }
        tube.computeVertexNormals();
        return tube;
      }), gold, s * 0.72, 0.7, 0.1);
      horn.scale.x = s;
      // the lights at the ends of its feelers
      const tip = new THREE.Group();
      tip.add(mesh(sphereGeo(0.3, 12, 8), basic(0xfff0b0)));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd76a, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(2.4);
      tip.add(halo);
      this.tips.push(tip);
      this.group.add(tip);
    }
    // the line of its mouth
    const smile = sharedGeo('serpentMouth', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-1.28, 0.02, 1.1], [-1.05, -0.2, 2.1], [-0.5, -0.24, 2.85], [0, -0.22, 3.02], [0.5, -0.24, 2.85], [1.05, -0.2, 2.1], [1.28, 0.02, 1.1]].map((q) => new THREE.Vector3(...(q as [number, number, number])))), 24, 0.05, 6));
    h.add(mesh(smile, toon(0x0d4b52)));
  }

  /** Tests. */
  view(): Record<string, unknown> {
    const l = this.leapAt(this.s);
    return { state: this.state, s: this.s, gone: this.gone, round: this.round, speed: this.speed, up: this.up, amp: this.amp, leaps: [...this.leaps], x: l?.x ?? null, riding: this.riding, carried: this.carried, under: this.under, at: { ...this.at }, wait: this.wait, advice: this.advice && { ...this.advice }, long: [...this.long], flag: this.flagAt, visible: this.group.visible, head: this.head.position.toArray(), peak: Math.max(...this.rings.map((r) => r.y)) };
  }
}

const FRESH = new THREE.Color(0xffeec4);
const _tmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
