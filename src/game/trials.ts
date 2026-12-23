import * as THREE from 'three';
import { SeededRandom } from '../core/math';
import { COLORS, basic, darken, faceted, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Globe, type MapFrame } from './globe';
import type { Collider, Surface } from './surface';
import type { PlanetId } from './planets';

// The star trials: six places that ask for skill in moving, one for each way of moving. The danger
// can be seen before you are in it, failing costs you the climb or one thing from your bag (never
// more), and nobody has to do them. A star waits at the end. Those who come back can go for gold.
//
//   hops    Pebble  low gravity: you float far, and the stones sink under you
//   arches  Bloom   flying low through seven stone rings; three dents and the ship must land
//   drips   Bloom   the cave: stones shake loose from the roof
//   bridge  Frost   the jetpack: ice that breaks up under you, on one tank of fuel at a time
//   perch   Frost   landing by hand on top of a tower, in the wind
//   heavy   Dune    a patch of heavy ground, where jumps are short and iron arms sweep round

export type TrialId = 'hops' | 'arches' | 'drips' | 'bridge' | 'perch' | 'heavy';

export interface TrialDef {
  id: TrialId;
  planet: PlanetId;
  icon: string;
  /** Seconds for the gold star. */
  par: number;
  /** Middle (map coordinates round the pad); the cave's own is worked out from the cave. */
  at: [number, number];
}

export const TRIALS: TrialDef[] = [
  { id: 'hops', planet: 'pebble', icon: '🪨', par: 9, at: [-15, -37] },
  { id: 'arches', planet: 'bloom', icon: '🚀', par: 17, at: [0, 0] },
  { id: 'drips', planet: 'bloom', icon: '🦇', par: 4, at: [-112, 8] },
  { id: 'bridge', planet: 'frost', icon: '🎒', par: 16, at: [-24, 98] },
  { id: 'perch', planet: 'frost', icon: '🛬', par: 9, at: [-85, -6] },
  { id: 'heavy', planet: 'dune', icon: '🧲', par: 9, at: [86, 92] },
];
export const trialsOn = (p: PlanetId): TrialDef[] => TRIALS.filter((t) => t.planet === p);

/** What happened in a trial this step. */
export interface TrialEvent {
  id: TrialId;
  kind: 'start' | 'done' | 'over' | 'step';
  time: number;
}

/** What the trials need to know about the player each step. */
export interface TrialPlayer {
  foot: boolean;
  /** On the glide board: a trial's ring is only a ring on the ground then. */
  ride: boolean;
  /** The astronaut's feet, or the ship. */
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  slow: number;
  hit: (from: THREE.Vector3, force: number) => void;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

/** A floating star: silver-white until it is won, then a ghost of itself until you start again. */
function makeStar(): THREE.Group {
  const g = new THREE.Group();
  const star = mesh(
    sharedGeo('trialStar', () => {
      const sh = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        const r = i % 2 ? 0.42 : 0.95;
        if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      sh.closePath();
      return new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 1 }).translate(0, 0, -0.11);
    }),
    toon(0xffd23f, { emissive: 0x7a5a00, rough: 0.3 }),
  );
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd23f, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
  glow.scale.setScalar(4.5);
  g.add(star, glow);
  return g;
}

abstract class Trial {
  running = false;
  time = 0;
  /** Where the marker points: the start, or the next thing to reach. */
  abstract mark(): THREE.Vector3;
  /** The start, for "you are near a trial". */
  abstract readonly start: THREE.Vector3;
  star: THREE.Group | null = null;
  protected readonly starAt = new THREE.Vector3();
  private starUp = new THREE.Vector3(0, 1, 0);
  won = false;
  protected gate: THREE.Mesh | null = null;

  constructor(
    readonly def: TrialDef,
    protected readonly surf: Surface,
  ) {}

  /** Pulls harder (or less hard) at world point p. */
  pull(_p: THREE.Vector3): number {
    return 1;
  }

  /** What becomes of the jetpack at p: 'off' where it will not light, 'small' where it has only its first tank. */
  jet(_p: THREE.Vector3): 'off' | 'small' | null {
    return null;
  }

  text(): string | null {
    return this.running ? `⏱ ${this.time.toFixed(1)} s<small>🌟 ${this.def.par} s</small>` : null;
  }

  abstract update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null;

  protected ev(kind: TrialEvent['kind']): TrialEvent {
    return { id: this.def.id, kind, time: this.time };
  }

  protected frame(): MapFrame {
    const g = this.surf.globe;
    return g.frameAt(g.pad, this.def.at[0], this.def.at[1]);
  }

  /** Hangs the star `h` metres over world point p. */
  protected hang(p: THREE.Vector3, h: number): void {
    this.surf.globe.up(p, this.starUp);
    this.starAt.copy(p).addScaledVector(this.starUp, h);
    this.star = makeStar();
    this.star.position.copy(this.starAt);
    this.surf.scene.add(this.star);
  }

  protected spinStar(time: number): void {
    if (!this.star) return;
    this.star.quaternion.setFromUnitVectors(Y, this.starUp).multiply(_q.setFromAxisAngle(Y, time * 1.4));
    this.star.position.copy(this.starAt).addScaledVector(this.starUp, Math.sin(time * 2) * 0.12);
    this.star.scale.setScalar(this.won ? 0.35 : 1);
  }

  /** A glowing ring on the ground: step out of it and the clock runs. */
  protected ring(p: THREE.Vector3, r = 1.7): THREE.Mesh {
    const m = mesh(sharedGeo(`trialGate${r}`, () => new THREE.TorusGeometry(r, 0.12, 8, 32).rotateX(Math.PI / 2)), basic(0xffd23f));
    m.position.copy(this.surf.lift(p, 0.12, _v));
    m.quaternion.setFromUnitVectors(Y, this.surf.up(p, _w));
    this.surf.scene.add(m);
    this.gate = m;
    return m;
  }

  /** The clock of a trial on foot: stand in the ring, step out, reach the star. */
  protected footClock(dt: number, pl: TrialPlayer, start: THREE.Vector3, far: number): TrialEvent | null {
    if (!pl.foot || pl.ride) {
      if (!this.running) return null;
      this.running = false;
      return this.ev('over');
    }
    const g = this.surf.globe;
    const ds = this.surf.ground(start, pl.pos);
    const inRing = ds < 1.8 && Math.abs(g.alt(pl.pos) - g.alt(start)) < 1.5;
    if (inRing) {
      this.time = 0;
      this.won = false;
      if (!this.running) {
        this.running = true;
        return this.ev('start');
      }
    } else if (this.running) {
      this.time += dt;
      if (ds > far || this.time > 180) {
        this.running = false;
        return this.ev('over');
      }
    }
    if (!this.won && this.star && this.starAt.distanceTo(this.surf.lift(pl.pos, 1, _v)) < 1.9) {
      this.won = true;
      const t = this.running ? this.time : 999;
      this.running = false;
      this.time = t;
      return this.ev('done');
    }
    return null;
  }
}

/** A stone you can stand on that moves up and down: the mesh, its collider and how it is doing. */
interface Step {
  m: THREE.Object3D;
  c: Collider;
  d: THREE.Vector3;
  top: number;
  at: number;
  t: number;
}

// ------------------------------------------------------------------ hops: low gravity

class Hops extends Trial {
  readonly start: THREE.Vector3;
  private readonly steps: Step[] = [];

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const g = surf.globe;
    const f = this.frame();
    const y = g.heightAt(f.d);
    // a spiral of floating stones, each gap wider than the last: walk, then run, then dare
    const gaps = [4.6, 5.2, 6.2, 7.4, 8.4, 9.2, 9.6];
    let a = 2.6;
    let r = 10;
    this.start = g.toWorld(f, f.cx + Math.cos(a) * r, 0, f.cz + Math.sin(a) * r);
    g.setAlt(this.start, g.heightUnder(this.start));
    this.ring(this.start);
    gaps.forEach((gap, i) => {
      a += gap / r;
      r -= 0.35;
      const top = y + 0.7 + i * 0.95;
      const rad = 1.5 - i * 0.07;
      const m = new THREE.Group();
      const rock = mesh(sharedGeo('hopRock', () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(i % 2 ? 0x8d7fc4 : 0xa898dc));
      rock.scale.set(rad * 1.12, 0.62, rad * 1.12);
      rock.position.y = -0.5;
      const lid = mesh(sharedGeo('hopLid', () => new THREE.CylinderGeometry(1, 0.9, 0.18, 9)), toon(0xe6dcff));
      lid.scale.set(rad, 1, rad);
      lid.position.y = -0.09;
      m.add(rock, lid);
      const p = g.toWorld(f, f.cx + Math.cos(a) * r, top, f.cz + Math.sin(a) * r);
      m.position.copy(p);
      m.quaternion.setFromUnitVectors(Y, g.up(p, _d));
      surf.scene.add(m);
      const d = g.up(p);
      const c: Collider = { d, r: rad, top, bottom: top - 0.9 };
      surf.colliders.push(c);
      this.steps.push({ m, c, d, top, at: top, t: 0 });
      if (i === gaps.length - 1) this.hang(p, 1.5);
    });
  }

  mark(): THREE.Vector3 {
    return this.running ? this.starAt : this.start;
  }

  /** Legs only, while the clock runs. */
  jet(p: THREE.Vector3): 'off' | null {
    return this.running && this.surf.ground(p, this.start) < 32 ? 'off' : null;
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null {
    const g = this.surf.globe;
    const pd = g.up(pl.pos, _d);
    const pa = g.alt(pl.pos);
    for (const s of this.steps) {
      const on = pl.foot && Math.abs(pa - s.at) < 0.25 && g.arc(s.d, pd) < s.c.r + 0.3;
      s.t = on ? s.t + dt : 0;
      // it holds for a moment, then sinks under your weight; left alone it floats up again
      const low = g.heightAt(s.d) + 0.3;
      if (on && s.t > 0.7 * pl.slow) s.at = Math.max(low, s.at - 1.5 * dt);
      else if (!on) s.at = Math.min(s.top, s.at + 1.2 * dt);
      s.c.top = s.at;
      s.c.bottom = s.at - 0.9;
      s.m.position.copy(g.c).addScaledVector(s.d, g.r + s.at);
    }
    this.spinStar(time);
    return this.footClock(dt, pl, this.start, 45);
  }
}

// ------------------------------------------------------------------ bridge: the jetpack

class Bridge extends Trial {
  readonly start: THREE.Vector3;
  private readonly steps: Step[] = [];

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const g = surf.globe;
    const f = this.frame();
    const y = g.heightAt(f.d);
    const R = 14;
    let a = 0.5;
    this.start = g.toWorld(f, f.cx + Math.cos(a) * R, 0, f.cz + Math.sin(a) * R);
    g.setAlt(this.start, g.heightUnder(this.start));
    this.ring(this.start);
    // up round a tall spike of ice, and the star on its tip
    const spike = mesh(sharedGeo('bridgeSpike', () => faceted(new THREE.CylinderGeometry(1.5, 3.6, 1, 7).translate(0, 0.5, 0))), toon(0xbfe9ff, { emissive: 0x18304a }));
    const H = 26;
    spike.scale.y = H + 2;
    spike.position.copy(g.toWorld(f, f.cx, y - 2, f.cz, _v));
    spike.quaternion.setFromUnitVectors(Y, f.d);
    spike.castShadow = true;
    surf.scene.add(spike);
    const n = 6;
    for (let i = 0; i < n; i++) {
      // the first one low and close, then a full jetpack leap each
      a += i === 0 ? 0.62 : 1.18;
      const top = y + (i === 0 ? 2.2 : 2.2 + i * 3.5);
      const p = g.toWorld(f, f.cx + Math.cos(a) * R, top, f.cz + Math.sin(a) * R);
      const m = new THREE.Group();
      const slab = mesh(sharedGeo('bridgeSlab', () => faceted(new THREE.CylinderGeometry(2.1, 1.5, 1.1, 6))), toon(i % 2 ? 0x9fdcff : 0xc8f0ff, { emissive: 0x18405a }));
      slab.position.y = -0.55;
      const snow = mesh(sharedGeo('bridgeSnow', () => new THREE.CylinderGeometry(2.0, 2.1, 0.16, 6)), toon(COLORS.white));
      snow.position.y = -0.04;
      m.add(slab, snow);
      m.position.copy(p);
      m.quaternion.setFromUnitVectors(Y, g.up(p, _d));
      surf.scene.add(m);
      const d = g.up(p);
      const c: Collider = { d, r: 2, top, bottom: top - 1.1 };
      surf.colliders.push(c);
      this.steps.push({ m, c, d, top, at: top, t: 0 });
    }
    const tip = g.toWorld(f, f.cx, y + H, f.cz);
    const cap = mesh(sharedGeo('snowcap', () => new THREE.CylinderGeometry(1.05, 1, 0.4, 6)), toon(COLORS.white));
    cap.scale.set(2, 1, 2);
    cap.position.copy(tip);
    cap.quaternion.setFromUnitVectors(Y, f.d);
    surf.scene.add(cap);
    surf.colliders.push({ d: f.d.clone(), r: 2, top: y + H + 0.2, bottom: y - 2 });
    this.hang(tip, 1.8);
  }

  mark(): THREE.Vector3 {
    return this.running ? this.starAt : this.start;
  }

  /** The big tank would carry you straight to the top. */
  jet(): 'small' | null {
    return this.running ? 'small' : null;
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null {
    const g = this.surf.globe;
    const pd = g.up(pl.pos, _d);
    const pa = g.alt(pl.pos);
    const hold = 1.7 * pl.slow;
    for (const s of this.steps) {
      const whole = s.c.top > -500;
      if (whole) {
        const on = pl.foot && Math.abs(pa - s.top) < 0.3 && g.arc(s.d, pd) < 2.3;
        if (on || s.t > 0) s.t += dt;
        const k = s.t / hold;
        // it cracks and shakes harder and harder, then goes (a full tank takes 1.25 s to fill)
        const j = k * k * 0.09;
        s.m.position.copy(g.c).addScaledVector(s.d, g.r + s.top + Math.sin(time * 40) * j);
        if (k > 0.35 && Math.random() < dt * 25) this.surf.fx.emit(_v.copy(s.m.position).addScaledVector(s.d, -1), _w.set((Math.random() - 0.5) * 2, -1, (Math.random() - 0.5) * 2), 0xdff4ff, 0.8, 0.8, { g: 8 });
        if (k >= 1) {
          s.c.top = s.c.bottom = -999;
          s.t = 3.5;
          s.m.visible = false;
          this.surf.sound('crack', g.arc(s.d, pd));
          for (let i = 0; i < 18; i++) this.surf.fx.emit(s.m.position, _w.set((Math.random() - 0.5) * 6, Math.random() * 2, (Math.random() - 0.5) * 6), 0xbfe9ff, 1.2, 0.9, { g: 12 });
        }
      } else {
        // and freezes together again
        s.t -= dt;
        if (s.t <= 0) {
          s.t = 0;
          s.c.top = s.top;
          s.c.bottom = s.top - 1.1;
          s.m.visible = true;
        }
      }
    }
    this.spinStar(time);
    return this.footClock(dt, pl, this.start, 60);
  }
}

// ------------------------------------------------------------------ drips: the cave

/** Where the loose stones hang (how far along the cave), and when in the round each lets go. */
const DRIP_U = [0.5, 0.57, 0.64, 0.71];
const DRIP_AT = [0, 1.25, 0.45, 1.75];
const DRIP_ROUND = 2.5;

class Drips extends Trial {
  readonly start: THREE.Vector3;
  private readonly stones: { m: THREE.Mesh; shade: THREE.Mesh; floor: THREE.Vector3; up: THREE.Vector3; top: number; phase: number; hit: boolean }[] = [];
  private clock = 0;

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const cave = surf.cave!;
    const g = surf.globe;
    this.start = cave.floorPoint(0.41);
    this.ring(this.start, 1.3);
    DRIP_U.forEach((u, i) => {
      const floor = cave.floorPoint(u);
      const up = g.up(floor);
      const top = (cave.ceilAt(floor) ?? g.alt(floor) + 3) - 0.3;
      const m = mesh(sharedGeo('dripStone', () => faceted(new THREE.ConeGeometry(0.62, 1.5, 6).rotateX(Math.PI))), toon(0x9a90b8, { emissive: 0x1a1630 }));
      m.quaternion.setFromUnitVectors(Y, up);
      const shade = mesh(sharedGeo('dripShade', () => new THREE.RingGeometry(0.75, 1.05, 24).rotateX(-Math.PI / 2)), basic(0xff5d73, { transparent: true, opacity: 0.9 }));
      shade.position.copy(floor).addScaledVector(up, 0.06);
      shade.quaternion.copy(m.quaternion);
      surf.scene.add(m, shade);
      this.stones.push({ m, shade, floor, up, top, phase: DRIP_AT[i], hit: false });
    });
    this.hang(cave.floorPoint(0.9), 1.4);
  }

  mark(): THREE.Vector3 {
    return this.running ? this.starAt : this.start;
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null {
    const g = this.surf.globe;
    // the whole round goes slower with extra time, so the warning is longer too
    this.clock += dt / pl.slow;
    const pa = g.alt(pl.pos);
    const inside = pl.foot && this.surf.inCave(pl.pos, pa);
    for (const s of this.stones) {
      const t = (((this.clock - s.phase) % DRIP_ROUND) + DRIP_ROUND) % DRIP_ROUND;
      // 0..0.25 falling, ..0.7 lying broken, ..1.5 growing back, ..1.6 still, ..2.5 shaking
      const f = g.alt(s.floor);
      const warn = t > DRIP_ROUND - 0.9;
      let a = s.top;
      let k = 1;
      if (t < 0.25) a = s.top + (f + 0.8 - s.top) * (t / 0.25) ** 2;
      else if (t < 0.7) k = 0;
      else k = Math.min(1, (t - 0.7) / 0.8);
      s.m.visible = k > 0;
      s.m.scale.setScalar(Math.max(0.05, k));
      s.m.position.copy(g.c).addScaledVector(s.up, g.r + a - 0.4 * k);
      if (warn) s.m.position.addScaledVector(_v.set(1, 0, 0), Math.sin(time * 55) * 0.05);
      s.shade.visible = warn || t < 0.25;
      if (s.shade.visible) s.shade.scale.setScalar(t < 0.25 ? 1 : 0.45 + 0.55 * ((t - (DRIP_ROUND - 0.9)) / 0.9));
      if (!inside) continue;
      if (warn && Math.random() < dt * 14) this.surf.fx.emit(_v.copy(s.m.position), _w.set((Math.random() - 0.5) * 0.8, -1.5, (Math.random() - 0.5) * 0.8), 0xd8d0ee, 0.7, 0.7, { g: 9 });
      if (t >= 0.17 && t < 0.4) {
        if (!s.hit) {
          s.hit = true;
          const d = this.surf.ground(s.floor, pl.pos);
          this.surf.sound('drop', d);
          for (let i = 0; i < 10; i++) this.surf.fx.emit(_v.copy(s.floor).addScaledVector(s.up, 0.3), _w.set((Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6), 0xb8aed8, 0.9, 0.6, { g: 12 });
        }
        // back towards the mouth, whichever side you were on
        if (this.surf.ground(s.floor, pl.pos) < 1.15) pl.hit(this.surf.cave!.floorPoint(0.86, 0, _w).clone(), 7);
      } else if (t > 1) s.hit = false;
    }
    this.spinStar(time);
    return this.footClock(dt, pl, this.start, 40);
  }

  /** Seconds until stone i comes down (for tests and simulated players). */
  view(): { pos: number[]; warn: boolean; down: boolean }[] {
    return this.stones.map((s) => {
      const t = (((this.clock - s.phase) % DRIP_ROUND) + DRIP_ROUND) % DRIP_ROUND;
      return { pos: s.floor.toArray(), warn: t > DRIP_ROUND - 0.9 || t < 0.17, down: t >= 0.17 && t < 0.4 };
    });
  }
}

// ------------------------------------------------------------------ heavy: high gravity

const HEAVY_R = 16;
/** Three chains of iron balls: how fast each sweeps round (radians a second) and where it starts. */
const ARMS: [number, number][] = [
  [0.72, 0],
  [0.72, Math.PI],
  [-0.46, 1.4],
];
const ARM_IN = 5.5;
const ARM_BALLS = 10;

class Heavy extends Trial {
  readonly start: THREE.Vector3;
  private readonly f: MapFrame;
  private readonly balls: THREE.InstancedMesh;
  private readonly sparks: { m: THREE.Group; p: THREE.Vector3; got: boolean }[] = [];
  private readonly ex: THREE.Vector3;
  private readonly ez: THREE.Vector3;
  private clock = 0;
  private readonly hub: THREE.Vector3;

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const g = surf.globe;
    const f = (this.f = this.frame());
    this.ex = new THREE.Vector3(1, 0, 0).applyQuaternion(f.q);
    this.ez = new THREE.Vector3(0, 0, 1).applyQuaternion(f.q);
    this.hub = g.toWorld(f, f.cx, g.heightAt(f.d), f.cz);
    // dark ground that you can see is different
    const disc = mesh(new THREE.RingGeometry(0.01, HEAVY_R, 40, 9).rotateX(-Math.PI / 2), toon(0x5a3a6a, { transparent: true, opacity: 0.55 }));
    const pos = disc.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      g.toWorld(f, f.cx + pos.getX(i), 0, f.cz + pos.getZ(i), _v);
      g.setAlt(_v, g.heightUnder(_v) + 0.07);
      pos.setXYZ(i, _v.x, _v.y, _v.z);
    }
    disc.geometry.computeVertexNormals();
    disc.geometry.computeBoundingSphere();
    disc.receiveShadow = true;
    disc.userData.ownGeo = true;
    surf.scene.add(disc);
    // leaning black stones round the edge, and the magnet in the middle
    const rng = new SeededRandom(77);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.26;
      const p = g.toWorld(f, f.cx + Math.cos(a) * (HEAVY_R + 1), 0, f.cz + Math.sin(a) * (HEAVY_R + 1));
      g.setAlt(p, g.heightUnder(p) - 0.2);
      const st = mesh(sharedGeo('heavyStone', () => faceted(new THREE.BoxGeometry(0.9, 1, 0.6).translate(0, 0.5, 0))), toon(0x3a2f4a, { rough: 0.35 }));
      st.scale.y = rng.range(1, 2.2);
      st.position.copy(p);
      st.quaternion.setFromUnitVectors(Y, g.up(p, _d)).multiply(_q.setFromEuler(new THREE.Euler(rng.range(-0.3, 0.3), rng.next() * 6, rng.range(-0.3, 0.3))));
      st.castShadow = true;
      surf.scene.add(st);
    }
    const hub = mesh(sharedGeo('heavyHub', () => faceted(new THREE.CylinderGeometry(1.1, 1.6, 1.2, 8))), toon(0x3a2f4a, { rough: 0.3, metal: 0.4 }));
    surf.putWorld(hub, surf.lift(this.hub, 0.5));
    surf.colliders.push({ d: f.d.clone(), r: 1.3, top: g.heightAt(f.d) + 1.1, bottom: g.heightAt(f.d) - 1 });
    this.balls = new THREE.InstancedMesh(sphereGeo(0.42, 10, 8), toon(0x4a4458, { rough: 0.25, metal: 0.5, emissive: 0x180818 }), ARMS.length * ARM_BALLS);
    this.balls.castShadow = true;
    this.balls.frustumCulled = false;
    surf.scene.add(this.balls);
    // five sparks to gather, then the star
    for (const [a, r] of [[0.9, 12.5], [2.3, 8], [3.5, 12], [4.7, 8.2], [5.7, 12.2]]) {
      const p = this.at(Math.cos(a) * r, Math.sin(a) * r, 0.75);
      const m = new THREE.Group();
      m.add(mesh(sharedGeo('spark', () => faceted(new THREE.OctahedronGeometry(0.34))), basic(0x9ff0ff)));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x7fe8ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      glow.scale.setScalar(2.2);
      m.add(glow);
      m.position.copy(p);
      surf.scene.add(m);
      this.sparks.push({ m, p, got: false });
    }
    this.start = this.at(HEAVY_R + 2.5, 0);
    this.ring(this.start);
    this.hang(this.hub, 2.5);
  }

  /** World point at (x, z) metres from the middle, h above the ground. */
  private at(x: number, z: number, h = 0): THREE.Vector3 {
    const g = this.surf.globe;
    const p = g.toWorld(this.f, this.f.cx + x, 0, this.f.cz + z);
    return g.setAlt(p, g.heightUnder(p) + h);
  }

  mark(): THREE.Vector3 {
    if (!this.running) return this.start;
    return this.starAt;
  }

  pull(p: THREE.Vector3): number {
    const g = this.surf.globe;
    return g.arc(this.f.d, g.up(p, _d)) < HEAVY_R ? 1.55 : 1;
  }

  /** Too heavy for the jetpack. */
  jet(p: THREE.Vector3): 'off' | null {
    return this.pull(p) > 1 ? 'off' : null;
  }

  text(): string | null {
    const b = super.text();
    return b && `✨ ${this.sparks.filter((s) => s.got).length}/${this.sparks.length} &nbsp; ${b}`;
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null {
    const g = this.surf.globe;
    this.clock += dt / pl.slow;
    const pd = g.up(pl.pos, _d);
    const away = g.arc(this.f.d, pd);
    if (away < 120) {
      // the chains: balls of iron that follow the ground
      let k = 0;
      for (const [w, a0] of ARMS) {
        const a = a0 + w * this.clock;
        for (let i = 0; i < ARM_BALLS; i++) {
          const r = ARM_IN + i * ((HEAVY_R - 1 - ARM_IN) / (ARM_BALLS - 1));
          g.toWorld(this.f, this.f.cx + Math.cos(a) * r, 0, this.f.cz + Math.sin(a) * r, _v);
          g.setAlt(_v, g.heightUnder(_v) + 0.32);
          this.balls.setMatrixAt(k++, _m.makeTranslation(_v.x, _v.y, _v.z));
        }
      }
      this.balls.instanceMatrix.needsUpdate = true;
    }
    if (pl.foot && away < HEAVY_R && away > ARM_IN - 0.8) {
      const th = this.angle(pd);
      const h = g.alt(pl.pos) - g.heightAt(pd);
      for (const [w, a0] of ARMS) {
        let da = a0 + w * this.clock - th;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        // low enough to be swept off your feet
        if (Math.abs(da) * away < 0.62 && h < 0.62 && Math.cos(da) > 0) {
          pl.hit(this.at(Math.cos(th - Math.sign(w) * 0.3) * away * 0.8, Math.sin(th - Math.sign(w) * 0.3) * away * 0.8), 10);
        }
      }
      // sand that falls fast shows the pull
      if (Math.random() < dt * 8) this.surf.fx.emit(_v.copy(pl.pos).addScaledVector(pd, 3 + Math.random() * 2), _w.set((Math.random() - 0.5) * 3, -6, (Math.random() - 0.5) * 3), 0xc9a8ff, 0.6, 0.5, { g: 30 });
    }
    const e = this.footClock(dt, pl, this.start, 60);
    if (e?.kind === 'start') for (const s of this.sparks) s.got = false;
    // the star only comes down when all the sparks are gathered
    const all = this.sparks.every((s) => s.got);
    if (this.running) {
      for (const s of this.sparks) {
        if (s.got || this.surf.lift(pl.pos, 0.8, _v).distanceTo(s.p) > 1.5) continue;
        s.got = true;
        for (let i = 0; i < 8; i++) this.surf.fx.emit(s.p, _w.set((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5), 0x9ff0ff, 1, 0.6, { g: 6 });
        if (!e) return this.ev('step');
      }
    }
    for (const s of this.sparks) {
      s.m.visible = !s.got;
      s.m.rotation.y = time * 2;
    }
    const base = this.surf.lift(this.hub, all ? 2.3 : 7.5, _v);
    this.starAt.lerp(base, Math.min(1, dt * 4));
    this.spinStar(time);
    return e;
  }

  private angle(d: THREE.Vector3): number {
    return Math.atan2(d.dot(this.ez), d.dot(this.ex));
  }

  view(): { arms: { w: number; a: number }[]; me: { r: number; a: number }; sparks: { pos: number[]; got: boolean }[]; hub: number[] } {
    return { arms: ARMS.map(([w, a0]) => ({ w, a: a0 + w * this.clock })), me: { r: 0, a: 0 }, sparks: this.sparks.map((s) => ({ pos: s.p.toArray(), got: s.got })), hub: this.hub.toArray() };
  }

  polar(p: THREE.Vector3): { r: number; a: number } {
    const d = this.surf.globe.up(p, _d);
    return { r: this.surf.globe.arc(this.f.d, d), a: this.angle(d) };
  }
}

// ------------------------------------------------------------------ arches: flying

/** The ring of stone: thickness, and how much room the ship needs. */
const ARCH_TUBE = 1.1;
const SHIP_HALF = 2.3;

class Arches extends Trial {
  readonly start: THREE.Vector3;
  readonly rings: { p: THREE.Vector3; n: THREE.Vector3; r: number; m: THREE.Mesh }[] = [];
  next = 0;

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const g = surf.globe;
    // a loop round the planet's near side: high and low, and tighter as you go (worked out so that
    // the straight way from ring to ring clears every tree and hill)
    const course: [number, number, number, number][] = [
      // degrees round the pad, metres from it, height of the middle over the ground, inner radius
      [330, 75, 18, 12],
      [16, 100, 13, 11],
      [64, 100, 13, 10],
      [102, 83, 20, 9],
      [141, 95, 10, 8.5],
      [176, 87, 22, 8],
      [220, 89, 11, 7.5],
    ];
    const pts = course.map(([a, s, h]) => {
      const t = (a * Math.PI) / 180;
      const p = g.toWorld(g.pad, Math.cos(t) * s, 0, Math.sin(t) * s);
      return g.setAlt(p, g.heightUnder(p) + h);
    });
    course.forEach(([, , , r], i) => {
      const p = pts[i];
      const up = g.up(p);
      // facing along the way from the one before to the one after
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const n = new THREE.Vector3().subVectors(b, a);
      n.addScaledVector(up, -n.dot(up)).normalize();
      const col = [0xd9b8ff, 0xffe47a, 0x9ff0c8, 0xffb08a][i % 4];
      const m = mesh(faceted(new THREE.TorusGeometry(r + ARCH_TUBE, ARCH_TUBE, 6, 22)), toon(i ? darken(col, 0.92) : 0xffd23f, { emissive: darken(col, 0.18) }));
      m.userData.ownGeo = true;
      m.position.copy(p);
      Globe.basis(up, n, m.quaternion);
      m.castShadow = true;
      surf.scene.add(m);
      this.rings.push({ p, n, r, m });
    });
    this.start = pts[0];
  }

  mark(): THREE.Vector3 {
    return this.rings[this.running ? this.next : 0].p;
  }

  text(): string | null {
    const b = super.text();
    return b && `🚀 ${this.next}/${this.rings.length} &nbsp; ${b}`;
  }

  /** The ship clipping the stone of a ring: pushes it off and says so. */
  graze(pos: THREE.Vector3, vel: THREE.Vector3): boolean {
    for (const r of this.rings) {
      const d = _v.subVectors(pos, r.p);
      const along = d.dot(r.n);
      if (Math.abs(along) > ARCH_TUBE + SHIP_HALF) continue;
      d.addScaledVector(r.n, -along);
      const rho = d.length();
      const off = rho - (r.r + ARCH_TUBE);
      const gap = Math.hypot(off, along);
      if (gap > ARCH_TUBE + SHIP_HALF * 0.75 || rho < 0.01) continue;
      // bounced to the side it was on
      d.divideScalar(rho).multiplyScalar(off >= 0 ? 1 : -1);
      const vn = vel.dot(d);
      if (vn < 6) vel.addScaledVector(d, 6 - vn);
      pos.addScaledVector(d, ARCH_TUBE + SHIP_HALF * 0.75 - gap + 0.05);
      return true;
    }
    return false;
  }

  update(dt: number, _time: number, pl: TrialPlayer): TrialEvent | null {
    this.rings.forEach((r, i) => {
      const next = i === (this.running ? this.next : 0);
      r.m.scale.setScalar(next ? 1 + Math.sin(_time * 5) * 0.012 : 1);
    });
    if (pl.foot) {
      if (!this.running) return null;
      this.running = false;
      return this.ev('over');
    }
    if (this.running) {
      this.time += dt;
      if (this.time > 180) {
        this.running = false;
        return this.ev('over');
      }
    }
    // through the first one always begins again
    for (const i of this.running ? [this.next, 0] : [0]) {
      const r = this.rings[i];
      if (!this.through(r, pl)) continue;
      if (i === 0 && !(this.running && this.next === 0)) {
        if (this.running && this.time < 2) continue;
        this.running = true;
        this.won = false;
        this.time = 0;
        this.next = 1;
        return this.ev('start');
      }
      this.next++;
      if (this.next >= this.rings.length) {
        this.running = false;
        this.won = true;
        return this.ev('done');
      }
      return this.ev('step');
    }
    return null;
  }

  private through(r: { p: THREE.Vector3; n: THREE.Vector3; r: number }, pl: TrialPlayer): boolean {
    const a = _v.subVectors(pl.prev, r.p).dot(r.n);
    const b = _w.subVectors(pl.pos, r.p).dot(r.n);
    if (Math.sign(a) === Math.sign(b) || Math.abs(a - b) > 30) return false;
    const x = _v.copy(pl.prev).lerp(pl.pos, a / (a - b)).distanceTo(r.p);
    return x < r.r + 0.3;
  }
}

// ------------------------------------------------------------------ perch: landing

/** The tower's flat top (the ship lands inside the painted ring) and its height. */
export const PERCH_R = 9;
export const PERCH_RING = 5;
const PERCH_H = 26;

class Perch extends Trial {
  readonly start: THREE.Vector3;
  readonly top: number;
  readonly d: THREE.Vector3;
  private readonly flag: THREE.Mesh;
  private readonly flagQ: THREE.Quaternion;
  private readonly shadow: THREE.Mesh;

  constructor(def: TrialDef, surf: Surface) {
    super(def, surf);
    const g = surf.globe;
    const f = this.frame();
    this.d = f.d;
    const y = g.heightAt(f.d);
    this.top = y + PERCH_H;
    const col = mesh(sharedGeo('perchCol', () => faceted(new THREE.CylinderGeometry(5.2, 7.5, 1, 9).translate(0, 0.5, 0))), toon(0xa8c8f0, { emissive: 0x142a4a }));
    col.scale.y = PERCH_H + 1;
    surf.putWorld(col, g.toWorld(f, f.cx, y - 2.5, f.cz));
    const lip = mesh(sharedGeo('perchLip', () => faceted(new THREE.CylinderGeometry(PERCH_R, 5.6, 2.4, 9))), toon(0xc8e4ff));
    surf.putWorld(lip, g.toWorld(f, f.cx, this.top - 1.25, f.cz));
    const floor = mesh(sharedGeo('perchTop', () => new THREE.CylinderGeometry(PERCH_R - 0.4, PERCH_R, 0.25, 9)), toon(COLORS.white));
    surf.putWorld(floor, g.toWorld(f, f.cx, this.top - 0.12, f.cz));
    const ring = mesh(sharedGeo('perchRing', () => new THREE.TorusGeometry(PERCH_RING, 0.28, 8, 36).rotateX(Math.PI / 2)), basic(COLORS.coral));
    surf.putWorld(ring, g.toWorld(f, f.cx, this.top + 0.1, f.cz));
    for (const [w, d] of [[3, 0.6], [0.6, 3]]) surf.putWorld(mesh(sharedGeo(`perchBar${w}`, () => new THREE.BoxGeometry(w, 0.1, d)), basic(COLORS.coral)), g.toWorld(f, f.cx, this.top + 0.06, f.cz));
    surf.colliders.push({ d: f.d.clone(), r: PERCH_R - 0.3, top: this.top, bottom: this.top - 2.4 }, { d: f.d.clone(), r: 6, top: this.top - 2, bottom: y - 3 });
    this.start = g.toWorld(f, f.cx, this.top, f.cz);
    // a flag shows the wind
    const pole = mesh(sharedGeo('flagPole', () => new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6)), toon(0xd8d4ee));
    surf.putWorld(pole, g.toWorld(f, f.cx + 7.4, this.top + 1.6, f.cz));
    this.flag = mesh(sharedGeo('perchFlag', () => new THREE.BoxGeometry(1.6, 0.8, 0.04).translate(0.8, 0, 0)), toon(COLORS.coral));
    surf.putWorld(this.flag, g.toWorld(f, f.cx + 7.4, this.top + 2.8, f.cz));
    this.flagQ = this.flag.quaternion.clone();
    this.shadow = mesh(sharedGeo('perchShade', () => new THREE.CircleGeometry(1.7, 24).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ color: 0x2a2140, transparent: true, opacity: 0.7 }));
    this.shadow.visible = false;
    surf.scene.add(this.shadow);
    this.hang(g.toWorld(f, f.cx, this.top, f.cz - 6.5), 1.6);
  }

  mark(): THREE.Vector3 {
    return this.surf.lift(this.start, 3, _v).clone();
  }

  /** The wind up there right now, along the ground (world): it swings slowly to and fro. */
  wind(time: number, out: THREE.Vector3): THREE.Vector3 {
    const a = Math.sin(time * 0.21) * 1.2;
    return this.surf.globe.towards(this.d, out.set(Math.cos(a), 0.2, Math.sin(a)), out).multiplyScalar(1.7 + Math.sin(time * 0.8) * 1.1);
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent | null {
    const w = this.wind(time, _w);
    // the flag streams out along it
    const l = _v.copy(w).applyQuaternion(_q.copy(this.flagQ).invert());
    this.flag.quaternion.copy(this.flagQ).multiply(_q.setFromAxisAngle(Y, Math.atan2(-l.z, l.x) + Math.sin(time * 6) * 0.15));
    this.spinStar(time);
    if (this.running && !pl.foot) this.time += dt;
    return null;
  }

  /** The ship's shadow on the tower: green when it would be a good landing. */
  shade(p: THREE.Vector3 | null, good: boolean): void {
    const m = this.shadow;
    m.visible = !!p;
    if (!p) return;
    const g = this.surf.globe;
    const d = g.up(p, _d);
    m.visible = g.arc(d, this.d) < PERCH_R;
    m.position.copy(g.c).addScaledVector(d, g.r + this.top + 0.25);
    m.quaternion.setFromUnitVectors(Y, d);
    (m.material as THREE.MeshBasicMaterial).color.setHex(good ? COLORS.mint : 0x2a2140);
  }

  begin(): TrialEvent {
    this.running = true;
    this.won = false;
    this.time = 0;
    return this.ev('start');
  }

  end(ok: boolean): TrialEvent {
    this.running = false;
    if (ok) this.won = true;
    return this.ev(ok ? 'done' : 'over');
  }
}

export class Trials {
  readonly list: Trial[] = [];
  readonly arches: Arches | null = null;
  readonly perch: Perch | null = null;
  readonly heavy: Heavy | null = null;
  readonly drips: Drips | null = null;

  constructor(surf: Surface) {
    for (const def of trialsOn(surf.def.id)) {
      const t = def.id === 'hops' ? new Hops(def, surf) : def.id === 'bridge' ? new Bridge(def, surf) : def.id === 'drips' ? new Drips(def, surf) : def.id === 'heavy' ? new Heavy(def, surf) : def.id === 'arches' ? new Arches(def, surf) : new Perch(def, surf);
      this.list.push(t);
      if (t instanceof Arches) this.arches = t;
      if (t instanceof Perch) this.perch = t;
      if (t instanceof Heavy) this.heavy = t;
      if (t instanceof Drips) this.drips = t;
    }
  }

  /** How much harder than usual the ground pulls at p. */
  pull(p: THREE.Vector3): number {
    return this.list.reduce((k, t) => k * t.pull(p), 1);
  }

  /** Whether a trial has something to say about the jetpack at p. */
  jet(p: THREE.Vector3): 'off' | 'small' | null {
    for (const t of this.list) {
      const j = t.jet(p);
      if (j) return j;
    }
    return null;
  }

  /** The trial whose clock is running. */
  get now(): Trial | null {
    return this.list.find((t) => t.running) ?? null;
  }

  update(dt: number, time: number, pl: TrialPlayer): TrialEvent[] {
    const out: TrialEvent[] = [];
    for (const t of this.list) {
      const e = t.update(dt, time, pl);
      if (e) out.push(e);
    }
    return out;
  }
}
