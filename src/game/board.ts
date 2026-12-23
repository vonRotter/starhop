import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, dampFactor, wrapAngle } from '../core/math';
import { COLORS, basic, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import type { Surface } from './surface';

// The glide board: a way to cross a planet that is a game in itself. It hovers, so hardly anything
// slows it; hills do the work. Downhill it gains speed, uphill it pays it back, and over a crest it
// leaves the ground. Making yourself heavy (Shift) doubles the pull: hold it down the slope and let
// go up the next one, and you come out faster than you went in. Hold it at the wrong time and it
// costs you. Nothing else is needed to go fast, and nothing goes fast by itself.
//
// Gravity is the planet's own, and so is its roundness: at speed the ground curves away under you,
// so on little Pebble a fast jump goes on and on.

/** On the flat, pushing takes you this fast (a run on foot is 9.5). */
export const PUSH = 12;
/** How hard you push (m/s²), and the speed below which no slope is too steep to push up. */
const THRUST = 13;
const LOW = 5;
/** Nothing makes the board go faster than this (m/s). */
export const TOP = 30;
/** Running into something solid faster than this throws you off. */
export const CRASH = 11;
/** How high the deck floats. */
export const HOVER = 0.34;
/** The board floats, so a slope works on it harder than on a sledge. */
const SLOPE = 1.7;
/** How many times as heavy you are while you hold the button. */
const HEAVY = 2.6;
/** How fast it spins in the air (radians a second). */
const SPIN = 8.2;
/** How fast moving ground (the serpent's wave) takes the board along (per second); a heavy one ploughs through. */
const CARRY = 1.6;
const TAU = Math.PI * 2;

export interface RideInput {
  /** -1 left .. 1 right. */
  steer: number;
  /** -1 brake .. 1 push. */
  push: number;
  heavy: boolean;
  jump: boolean;
}

/** The rider: the same body that walks. Velocities are in the view frame (see Game.frameQ). */
export interface Rider {
  pos: THREE.Vector3;
  vx: number;
  vy: number;
  vz: number;
  onGround: boolean;
}

export interface RideWorld {
  surf: Surface;
  /** A view-frame vector in world space, and back. */
  wv: (x: number, y: number, z: number, out: THREE.Vector3) => THREE.Vector3;
  lv: (v: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3;
  /** Pulls here, in m/s². */
  gravity: number;
  /** Wind (world velocity) that carries the board along, or null. */
  wind: THREE.Vector3 | null;
  /** Other things in the way (the ship): moves the point out of them. */
  keepOut: (p: THREE.Vector3) => void;
}

export type RideEvent =
  | { kind: 'jump' }
  | { kind: 'crash'; at: THREE.Vector3; speed: number }
  | { kind: 'scrape' }
  /** Back on the ground: seconds in the air, full turns made, and how well it went. */
  | { kind: 'land'; air: number; turns: number; how: 'smooth' | 'flat' | 'sideways' };

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export class Board {
  readonly model = makeBoard();
  readonly trail = new Trail();
  on = false;
  /** The way it points, in the view frame (as Game.footYaw). */
  yaw = 0;
  /** How far round it has spun in the air. */
  spin = 0;
  heavy = false;
  /** Seconds in the air. */
  air = 0;
  /** Leaning into a turn, -1..1. */
  lean = 0;
  /** How fast the ground under it rises (m/s). */
  private rise = 0;
  /** The stick has been let go since it left the ground, so a turn is meant as a spin. */
  private armed = false;
  private readonly tilt = new THREE.Quaternion();
  /** Metres glided since the board was got (tests, and the first hint). */
  far = 0;

  get speed(): number {
    return this.v;
  }
  private v = 0;

  mount(yaw: number, p: Rider): void {
    this.on = true;
    this.yaw = yaw;
    this.spin = this.air = this.lean = this.rise = 0;
    this.armed = false;
    this.heavy = false;
    this.v = Math.hypot(p.vx, p.vz);
    this.tilt.identity();
    this.trail.clear();
  }

  off(): void {
    this.on = false;
    this.heavy = false;
    this.v = 0;
  }

  /** Slope of the ground at p, in the view frame: metres up per metre along x and along z. */
  private slope(p: THREE.Vector3, w: RideWorld): [number, number] {
    const h = (x: number, z: number): number => this.under(_a.copy(p).add(w.wv(x, 0, z, _b)), w.surf);
    const e = 1.1;
    return [(h(e, 0) - h(-e, 0)) / (2 * e), (h(0, e) - h(0, -e)) / (2 * e)];
  }

  /** The surface the board rides on: ground, or water. */
  private under(p: THREE.Vector3, surf: Surface, later = false): number {
    const g = later ? surf.globe.heightUnder(p) + surf.swell(p, true) : surf.heightUnder(p);
    const l = surf.waterAt(p);
    return l === null ? g : Math.max(g, l);
  }

  ride(dt: number, f: RideInput, p: Rider, w: RideWorld): RideEvent[] {
    const out: RideEvent[] = [];
    const { surf } = w;
    const R = surf.globe.r;
    this.heavy = f.heavy;
    let v = Math.hypot(p.vx, p.vz);
    // round a small world at speed, part of the pull goes into keeping you on the curve
    const g = Math.max(w.gravity * 0.35, w.gravity * (f.heavy ? HEAVY : 1) - (v * v) / R);
    const wasAir = !p.onGround;
    if (p.onGround) {
      this.yaw -= f.steer * (2.5 - Math.min(1.1, v * 0.045)) * dt;
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const [gx, gz] = this.slope(p.pos, w);
      const steep = gx * gx + gz * gz;
      const slip = surf.slippery(p.pos);
      const wet = surf.waterAt(p.pos) !== null;
      let vf = p.vx * fx + p.vz * fz;
      let vs = p.vx * fz - p.vz * fx;
      // the hill pulls
      const pull = (g * SLOPE) / (1 + steep);
      const up = gx * fx + gz * fz;
      let hill = pull * up;
      if (up > 0 && f.push > 0.1 && vf < PUSH) {
        // being heavy at the wrong time takes your speed, but never leaves you stuck: someone who
        // pushes gets up what they could get up without the weight, and from a standstill anything
        if (f.heavy) hill = Math.min(hill, ((w.gravity * SLOPE) / (1 + steep)) * up);
        if (vf < LOW) hill = Math.min(hill, Math.max(0, THRUST * f.push - 5));
      }
      vf -= hill * dt;
      vs -= pull * (gx * fz - gz * fx) * dt;
      // you push, or drag a foot
      if (f.push > 0.1 && vf < PUSH) vf = Math.min(PUSH, vf + THRUST * f.push * dt);
      else if (f.push < -0.1) vf = vf > 0.3 ? vf * Math.exp(-2.4 * dt) - 3 * dt : Math.max(-3, vf - 6 * dt);
      // the edge grips: what slides sideways turns into going forward, nearly all of it
      const keep = Math.exp(-(slip ? 1.1 : wet ? 3.5 : 7) * dt);
      const lost = vs * vs * (1 - keep * keep);
      vs *= keep;
      vf = Math.sign(vf || 1) * Math.sqrt(vf * vf + lost * 0.9);
      const drag = 0.05 + (wet ? 0.12 : 0) + (f.heavy ? 0.1 : 0) + (f.push > 0.1 ? 0 : 0.08);
      vf -= vf * drag * dt + Math.sign(vf) * 0.0022 * vf * vf * dt;
      // stopped on a gentle slope, it stays
      if (Math.abs(vf) < 0.8 && Math.abs(f.push) < 0.1 && !f.heavy && steep < 0.12) vf = vs = 0;
      p.vx = vf * fx + vs * fz;
      p.vz = vf * fz - vs * fx;
      const k = surf.serpent?.flow(p.pos, _b) ?? 0;
      if (k > 0) {
        const to = _b.length();
        const d = w.lv(_b.divideScalar(to), _c);
        const add = (to - p.vx * d.x - p.vz * d.z) * (1 - Math.exp(-CARRY * k * (f.heavy ? 0.2 : 1) * dt));
        p.vx += d.x * add;
        p.vz += d.z * add;
      }
      this.lean += (clamp(f.steer * Math.min(1, v / 9), -1, 1) - this.lean) * dampFactor(8, dt);
      if (f.jump) {
        p.vy = Math.max(0, this.rise) + 8.2;
        p.onGround = false;
        this.takeOff();
        out.push({ kind: 'jump' });
      }
    }
    if (!p.onGround) {
      if (!wasAir && !f.jump) this.takeOff();
      this.air += dt;
      p.vy -= g * dt;
      this.turnInAir(dt, f.steer);
      this.lean += (0 - this.lean) * dampFactor(5, dt);
    }
    if (w.wind) {
      const wd = w.lv(w.wind, _c);
      p.vx += wd.x * dt;
      p.vz += wd.z * dt;
    }
    v = Math.hypot(p.vx, p.vz);
    if (v > TOP) {
      p.vx *= TOP / v;
      p.vz *= TOP / v;
      v = TOP;
    }
    // along the ground, round whatever is solid
    const a0 = surf.alt(p.pos);
    p.pos.add(w.wv(p.vx * dt, 0, p.vz * dt, _a));
    surf.globe.setAlt(p.pos, a0 + (p.onGround ? 0 : p.vy * dt));
    const before = _n.copy(p.pos);
    surf.collideP(p.pos, 0.6, 1.8);
    w.keepOut(p.pos);
    const push = w.lv(_c.subVectors(p.pos, before), _c);
    const pl = Math.hypot(push.x, push.z);
    if (pl > 1e-4) {
      const nx = push.x / pl;
      const nz = push.z / pl;
      const into = -(p.vx * nx + p.vz * nz);
      if (into > CRASH) {
        out.push({ kind: 'crash', at: w.wv(-nx * 2, 0, -nz * 2, new THREE.Vector3()).add(p.pos), speed: into });
        return out;
      }
      if (into > 0) {
        // a glancing touch: along it, a little slower
        p.vx = (p.vx + nx * into) * 0.96;
        p.vz = (p.vz + nz * into) * 0.96;
        if (into > 3) out.push({ kind: 'scrape' });
      }
    }
    // up and down
    const pa = surf.alt(p.pos);
    const lvl = surf.waterAt(p.pos);
    const ground = Math.max(surf.groundAtP(p.pos, pa), lvl ?? -Infinity);
    if (p.onGround) {
      const r = clamp((ground - a0) / Math.max(dt, 1e-4), -20, 20);
      this.rise += (r - this.rise) * dampFactor(14, dt);
      // does the ground drop away faster than you would fall? then you fly
      const look = 0.2;
      const ahead = this.under(_a.copy(p.pos).add(w.wv(p.vx * look, 0, p.vz * look, _b)), surf, true);
      const fall = ground + this.rise * look - 0.5 * g * look * look;
      if (pa > ground + 0.7 || (v > 7 && fall > ahead + 0.24)) {
        p.onGround = false;
        p.vy = pa > ground + 0.7 ? Math.min(0, this.rise) : this.rise;
        this.takeOff();
      } else surf.globe.setAlt(p.pos, ground);
    } else if (pa <= ground) {
      surf.globe.setAlt(p.pos, ground);
      out.push(this.land(p, w));
    }
    this.far += v * dt;
    this.v = Math.hypot(p.vx, p.vz);
    return out;
  }

  private takeOff(): void {
    this.air = 0;
    this.spin = 0;
    this.armed = false;
  }

  /** Holding left or right in the air spins the board; let go and it comes round to straight by itself. */
  private turnInAir(dt: number, steer: number): void {
    const held = Math.abs(steer) > 0.4;
    if (!held) this.armed = true;
    if (held && this.armed) {
      this.spin -= Math.sign(steer) * SPIN * dt;
      return;
    }
    // on to the next full turn if it is well under way, else back
    const part = this.spin / TAU;
    const to = (Math.abs(part % 1) > 0.3 ? Math.trunc(part) + Math.sign(part) : Math.trunc(part)) * TAU;
    const d = to - this.spin;
    this.spin += clamp(d, -SPIN * 1.25 * dt, SPIN * 1.25 * dt);
  }

  private land(p: Rider, w: RideWorld): RideEvent {
    const v = Math.hypot(p.vx, p.vz);
    const [gx, gz] = this.slope(p.pos, w);
    const s = v > 0.5 ? clamp((gx * p.vx + gz * p.vz) / v, -1, 1) : 0;
    // what the fall gives along the slope: a landing on a down-slope keeps it as speed
    const along = (v + p.vy * s) / (1 + s * s);
    const hit = s * v - p.vy;
    let nv = v > 0.5 ? clamp(along, v * 0.72, v + 7) : v;
    const turns = Math.round(Math.abs(this.spin) / TAU);
    const askew = Math.abs(wrapAngle(this.spin));
    let how: 'smooth' | 'flat' | 'sideways' = hit < 6.5 && s < -0.08 && this.air > 0.45 ? 'smooth' : 'flat';
    if (askew > 0.85) {
      how = 'sideways';
      nv *= 0.5;
    } else nv = Math.min(TOP, nv + turns * 2.5);
    if (v > 0.5) {
      p.vx *= nv / v;
      p.vz *= nv / v;
    }
    const air = this.air;
    this.rise = s * nv;
    p.vy = 0;
    p.onGround = true;
    this.spin = 0;
    this.air = 0;
    return { kind: 'land', air, turns: how === 'sideways' ? 0 : turns, how };
  }

  /** Puts the model under the rider's feet, along the slope, and draws the trail. Returns the turn that tilts the rider with it. */
  pose(dt: number, time: number, p: Rider, w: RideWorld, frame: THREE.Quaternion, up: THREE.Vector3): THREE.Quaternion {
    let [gx, gz] = p.onGround ? this.slope(p.pos, w) : [0, 0];
    if (!p.onGround) {
      // in the air the nose follows the flight a little
      const v = Math.max(4, this.v);
      const k = clamp(p.vy / v, -0.7, 0.7) * 0.55;
      gx = (k * p.vx) / v;
      gz = (k * p.vz) / v;
    }
    const n = w.wv(-gx, 1, -gz, _n).normalize();
    _q.setFromUnitVectors(up, n);
    this.tilt.slerp(_q, dampFactor(p.onGround ? 14 : 5, dt));
    const g = this.model;
    const bob = Math.sin(time * 5) * 0.03;
    g.position.copy(p.pos).addScaledVector(up, HOVER * (this.heavy ? 0.45 : 1) + bob);
    g.quaternion
      .copy(this.tilt)
      .multiply(frame)
      .multiply(_q.setFromAxisAngle(_a.set(0, 1, 0), this.yaw + this.spin))
      .multiply(_q.setFromAxisAngle(_a.set(0, 0, 1), this.lean * 0.42));
    const glow = g.userData.glow as THREE.Mesh[];
    const lit = 0.8 + 0.25 * Math.sin(time * 11) + (this.heavy ? 0.5 : 0);
    for (const m of glow) m.scale.set(1, 1, lit);
    // the trail comes from the tail, as wide as the deck
    const back = _a.set(0, -0.05, -1).applyQuaternion(g.quaternion).add(g.position);
    const side = _b.set(1, 0, 0).applyQuaternion(g.quaternion);
    this.trail.add(dt, back, side, clamp((this.v - 5) / 12, 0, 1) * (p.onGround ? 1 : 0.7));
    return this.tilt;
  }
}

/** The board itself: a short, wide deck with turned-up ends, and two glowing pads it floats on. */
export function makeBoard(): THREE.Group {
  const g = new THREE.Group();
  const deck = toon(COLORS.coral, { rough: 0.35 });
  const cream = toon(0xfff3dc, { rough: 0.5 });
  const dark = toon(0x3b3860, { rough: 0.5 });
  g.add(mesh(sharedGeo('boardDeck', () => new RoundedBoxGeometry(0.66, 0.11, 1.35, 3, 0.05)), deck));
  g.add(mesh(sharedGeo('boardStripe', () => new RoundedBoxGeometry(0.2, 0.03, 1.3, 2, 0.012)), cream, 0, 0.055, 0));
  for (const s of [-1, 1]) {
    const tip = mesh(sharedGeo('boardTip', () => new THREE.CylinderGeometry(0.33, 0.33, 0.1, 20, 1, false, -Math.PI / 2, Math.PI)), deck, 0, 0.045, s * 0.63);
    tip.rotation.set(s > 0 ? -0.24 : 0.24, s > 0 ? 0 : Math.PI, 0, 'XYZ');
    g.add(tip);
    // where the boots go
    g.add(mesh(sharedGeo('boardGrip', () => new RoundedBoxGeometry(0.5, 0.025, 0.24, 2, 0.01)), dark, 0, 0.062, s * 0.3));
    const pad = mesh(sharedGeo('boardPad', () => new THREE.CylinderGeometry(0.2, 0.15, 0.09, 16)), dark, 0, -0.08, s * 0.4);
    g.add(pad);
  }
  const fin = mesh(sharedGeo('boardFin', () => new RoundedBoxGeometry(0.05, 0.2, 0.26, 2, 0.02)), cream, 0, 0.14, -0.72);
  fin.rotation.x = -0.35;
  g.add(fin);
  const glow: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    // light from the pads down to the ground
    const c = mesh(sharedGeo('boardGlow', () => new THREE.CylinderGeometry(0.15, 0.26, 0.24, 14, 1, true).translate(0, -0.2, 0)), basic(0x7ff4ff, { transparent: true, opacity: 0.5, additive: true }), 0, 0, s * 0.4);
    c.castShadow = false;
    glow.push(c);
    g.add(c);
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !glow.includes(o as THREE.Mesh)) o.castShadow = true;
  });
  g.userData.glow = glow;
  g.name = 'board';
  return g;
}

/** Colours the trail wins, one for each world ridden round. */
export const TRAIL: Record<string, number> = { pebble: 0xc9a8ff, bloom: 0x8dff8a, frost: 0x7fe8ff, dune: 0xffc56b };

/** A ribbon of light behind the board that fades out. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly n = 46;
  private readonly pts: { p: THREE.Vector3; s: THREE.Vector3; a: number; t: number }[] = [];
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private gap = 0;
  private readonly colors: THREE.Color[] = [new THREE.Color(0xffffff)];

  constructor() {
    const n = this.n;
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 8);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.name = 'trail';
  }

  /** The colours it runs through, tail to tip (white until a world has been ridden round). */
  paint(hex: number[]): void {
    this.colors.length = 0;
    for (const h of hex.length ? hex : [0xffffff]) this.colors.push(new THREE.Color(h));
  }

  clear(): void {
    this.pts.length = 0;
    this.write();
  }

  add(dt: number, p: THREE.Vector3, side: THREE.Vector3, strength: number): void {
    for (const q of this.pts) q.t += dt;
    while (this.pts.length && this.pts[0].t > 1.1) this.pts.shift();
    this.gap += dt;
    if (this.gap >= 1 / 40) {
      this.gap = 0;
      if (this.pts.length >= this.n) this.pts.shift();
      this.pts.push({ p: p.clone(), s: side.clone(), a: strength, t: 0 });
    }
    this.write();
  }

  private write(): void {
    const { pts, pos, col, n } = this;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const q = pts[Math.min(i, pts.length - 1)];
      const o = i * 6;
      const k = i * 8;
      if (!q) {
        col.fill(0, k, k + 8);
        continue;
      }
      const age = q.t / 1.1;
      const w = 0.3 * (1 - age * 0.6);
      pos.set([q.p.x - q.s.x * w, q.p.y - q.s.y * w, q.p.z - q.s.z * w, q.p.x + q.s.x * w, q.p.y + q.s.y * w, q.p.z + q.s.z * w], o);
      const u = age * (this.colors.length - 1);
      const j = Math.min(this.colors.length - 1, Math.floor(u));
      c.copy(this.colors[j]).lerp(this.colors[Math.min(this.colors.length - 1, j + 1)], u - j);
      const a = q.a * (1 - age) * 0.75;
      col.set([c.r, c.g, c.b, a, c.r, c.g, c.b, a], k);
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Turns +y to up and +z to fwd (for gates and the board on its stand). */
export function facing(up: THREE.Vector3, fwd: THREE.Vector3, out = new THREE.Quaternion()): THREE.Quaternion {
  const x = new THREE.Vector3().crossVectors(up, fwd).normalize();
  return out.setFromRotationMatrix(_m.makeBasis(x, up, new THREE.Vector3().crossVectors(x, up)));
}

/** A small glowing shape for the ghost of your best ride. */
export function makeGhost(): THREE.Group {
  const g = new THREE.Group();
  const m = basic(0xffffff, { transparent: true, opacity: 0.4 });
  const body = mesh(sphereGeo(0.42), m, 0, 1.15, 0);
  body.scale.set(1, 1.45, 1);
  const deck = mesh(sharedGeo('ghostDeck', () => new RoundedBoxGeometry(0.9, 0.12, 2, 2, 0.05)), m, 0, 0.35, 0);
  g.add(body, deck);
  g.name = 'ghost';
  return g;
}
