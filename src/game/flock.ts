import * as THREE from 'three';
import { COLORS, basic, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Globe } from './globe';
import { bake } from './models';
import type { Surface } from './surface';

// The hill that walks. Now and then one of Bloom's hills gets up on its feet and comes over the
// rise with ten little ones on its back. It sits down in the open, sneezes, and they fly in all
// directions.
//
// It asks for one thing: bring them back. They run from you, so where you stand is where they do
// not go: come from the far side, walk to push them gently, run to push them hard, and they keep
// together when they can. Coming too fast from the wrong side only spreads them out. It waits a
// good while and then calls the rest home itself, so nobody is ever lost. If all ten are brought
// home, flowers grow in its footsteps when it goes.

/** How many little ones, and how long it waits for them (seconds). */
export const COUNT = 10;
const TIME = 100;
/** Metres a second, on its way. */
const WALK = 4.2;
/** Half its size across, up, and along; and how high its middle is, standing and sitting. */
const HX = 3.5;
const HY = 2.3;
const HZ = 4.5;
const STAND = 3.2;
const SIT = 1.55;
/** This near its middle they see it, and run home by themselves. */
const HOME = 8.5;
/** They keep within this of it. */
const FAR = 40;
/** Seconds one can run before it is out of breath. */
const LONG = 8;
/** Five home within this many seconds is one drive. */
const DRIVE = { n: 5, secs: 5 };
/** How near you can come before they run: standing, walking, running, and flying or gliding. */
const SCARE = [3.6, 6.4, 9.5, 10];

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

export type FlockEvent =
  | { kind: 'comes' | 'sniff' | 'sneeze' | 'calls' | 'step'; dist: number }
  | { kind: 'home'; n: number; left: number; drive: boolean }
  | { kind: 'done'; n: number };

export interface FlockSees {
  pos: THREE.Vector3;
  foot: boolean;
  busy: boolean;
  /** 0 quiet, 1 walking, 2 running, 3 flying. */
  noise: number;
  slow: number;
}

interface Little {
  o: THREE.Group;
  body: THREE.Group;
  state: 'ride' | 'fly' | 'out' | 'hop';
  d: THREE.Vector3;
  v: THREE.Vector3;
  t: number;
  secs: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  slot: THREE.Vector3;
  mark: THREE.Mesh;
  hop: number;
  wild: number;
  calm: number;
  /** Seconds it has been running, and how long it still has to catch its breath. */
  run: number;
  puff: number;
  /** Seconds left of slipping back past you, from the far edge. */
  bolt: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

export class Flock {
  readonly group = new THREE.Group();
  state: 'away' | 'coming' | 'sneeze' | 'gather' | 'leaving' = 'away';
  wait = 80;
  /** Seconds it still waits for them. */
  left = TIME;
  /** How many you brought home. */
  home = 0;
  /** Places with room for all this (directions). */
  readonly places: THREE.Vector3[] = [];
  readonly little: Little[] = [];
  readonly mat = new THREE.Matrix4();
  private readonly inv = new THREE.Matrix4();
  /** What moved it this step: carries whoever stands on it. */
  readonly moved = new THREE.Matrix4();
  private readonly d = new THREE.Vector3(0, 1, 0);
  private readonly f = new THREE.Vector3(1, 0, 0);
  private readonly place = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private t = 0;
  private stand = 1;
  private pace = 0;
  private sink = 0;
  private alt = 0;
  private stepAt = 0;
  private bloom = false;
  private gone = 0;
  private readonly times: number[] = [];
  private readonly head = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly body = new THREE.Group();
  private readonly tuft = new THREE.Group();
  private readonly petals: THREE.InstancedMesh;
  private readonly hearts: THREE.InstancedMesh;
  private readonly grown: { p: THREE.Vector3; q: THREE.Quaternion; t: number; s: number }[] = [];
  private nextFlower = 0;

  constructor(private readonly surf: Surface) {
    this.findPlaces();
    this.build();
    for (let i = 0; i < COUNT; i++) this.little.push(this.makeLittle(i));
    const petal = new THREE.SphereGeometry(1, 7, 5).scale(0.11, 0.035, 0.2);
    const parts: number[] = [];
    const nor: number[] = [];
    for (let i = 0; i < 6; i++) {
      const g = petal.clone().translate(0, 0, 0.2).rotateX(-0.25).rotateY((i / 6) * Math.PI * 2).toNonIndexed();
      parts.push(...(g.getAttribute('position').array as Float32Array));
      nor.push(...(g.getAttribute('normal').array as Float32Array));
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(parts, 3));
    pg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.petals = new THREE.InstancedMesh(pg, toon(0xffffff, { rough: 0.6 }), 150);
    this.hearts = new THREE.InstancedMesh(sharedGeo('trailHeart', () => new THREE.SphereGeometry(0.1, 8, 6)), toon(COLORS.gold, { rough: 0.5 }), 150);
    this.petals.userData.ownGeo = true;
    for (const m of [this.petals, this.hearts]) {
      m.count = 0;
      m.frustumCulled = false;
      surf.scene.add(m);
    }
    const col = new THREE.Color();
    for (let i = 0; i < 150; i++) this.petals.setColorAt(i, col.setHex([0xff9fd0, 0xffffff, 0xffe47a, 0xc9a8ff, 0xff8fa8, 0x9fe8ff][i % 6]));
    this.group.visible = false;
    this.group.name = 'flock';
    surf.scene.add(this.group);
  }

  // ------------------------------------------------------------------ where there is room

  private findPlaces(): void {
    const { surf } = this;
    const g = surf.globe;
    const pad = new THREE.Vector3(0, 1, 0);
    const found: { d: THREE.Vector3; cost: number }[] = [];
    const N = 900;
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N;
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      if (g.arc(d, pad) < 26 || !surf.isOpen(d, 8)) continue;
      if (surf.waters.some((w) => g.arc(w.d, d) < w.r + 17)) continue;
      let cost = 0;
      for (const c of surf.colliders) {
        const far = g.arc(c.d, d);
        if (far < 26) cost += 0.4 + c.r * 0.25;
      }
      for (const n of surf.npcs) if (g.arc(g.up(n.pos, _a), d) < 26) cost += 4;
      if (cost < 7) found.push({ d, cost });
    }
    found.sort((x, y) => x.cost - y.cost);
    for (const q of found) if (!this.places.some((o) => g.arc(o, q.d) < 14)) this.places.push(q.d);
  }

  /** The way from d with the least standing in it, `len` metres long; not within a right angle of `not`. */
  private clearWay(d: THREE.Vector3, len: number, not: THREE.Vector3 | null): THREE.Vector3 {
    const g = this.surf.globe;
    const u = g.towards(d, _a.set(0.3, 0.2, 1).normalize(), new THREE.Vector3());
    const w = new THREE.Vector3().crossVectors(d, u);
    let best = u.clone();
    let least = 1e9;
    const p = new THREE.Vector3();
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const t = _b.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)).clone();
      if (not && t.dot(not) > 0.1) continue;
      let cost = 0;
      for (let s = 6; s < len; s += 3) {
        g.step(d, t, s, p);
        for (const c of this.surf.colliders) if (g.arc(c.d, p) < c.r + 4) cost += 1 + c.r;
        for (const q of this.surf.waters) if (g.arc(q.d, p) < q.r + 2) cost += 1;
      }
      if (cost < least) ((least = cost), (best = t));
    }
    return best;
  }

  // ------------------------------------------------------------------ living

  /** Comes now, to a place near p. False when there is none. */
  come(p: THREE.Vector3): boolean {
    const g = this.surf.globe;
    const me = g.up(p, new THREE.Vector3());
    let pick: THREE.Vector3 | null = null;
    let least = 1e9;
    for (const q of this.places) {
      const far = g.arc(q, me);
      if (far < 18 || far > 75) continue;
      if (Math.abs(far - 34) < least) ((least = Math.abs(far - 34)), (pick = q));
    }
    if (!pick) return false;
    this.place.copy(pick);
    const inn = this.clearWay(pick, 58, null);
    this.out.copy(this.clearWay(pick, 58, inn));
    g.step(pick, inn, 58, this.d);
    g.towards(this.d, pick, this.f);
    this.state = 'coming';
    this.t = 0;
    this.stand = 1;
    this.sink = 1;
    this.home = 0;
    this.bloom = false;
    this.gone = 0;
    this.times.length = 0;
    this.alt = this.under();
    for (const q of this.little) {
      q.state = 'ride';
      q.o.visible = true;
    }
    this.pose(0);
    this.moved.identity();
    return true;
  }

  /** Off it goes, with whoever is home; the others follow by themselves. */
  private go(evs: FlockEvent[]): void {
    this.state = 'leaving';
    this.t = 0;
    this.gone = 0;
    this.bloom = this.home === COUNT;
    evs.push({ kind: 'done', n: this.home });
    for (const q of this.little) if (q.state === 'out' || q.state === 'fly') this.hopHome(q, 1.5 + Math.random());
  }

  private hopHome(q: Little, secs: number): void {
    q.state = 'hop';
    q.t = 0;
    q.secs = secs;
    q.from.copy(q.o.position);
    q.mark.visible = false;
  }

  private under(): number {
    const g = this.surf.globe;
    const s = _c.crossVectors(this.d, this.f);
    let h = 0;
    for (const [x, z] of [[2, 3], [-2, 3], [2, -3], [-2, -3]]) {
      const t = _a.copy(this.f).multiplyScalar(z).addScaledVector(s, x);
      const l = t.length();
      h += g.heightAt(g.step(this.d, t.divideScalar(l), l, _b)) / 4;
    }
    return h;
  }

  update(dt: number, time: number, see: FlockSees): FlockEvent[] {
    const evs: FlockEvent[] = [];
    this.moved.identity();
    if (dt <= 0) return evs;
    this.grow(dt);
    if (this.state === 'away') {
      if (!see.busy && see.foot) this.wait -= dt;
      if (this.wait <= 0) {
        if (this.come(see.pos)) evs.push({ kind: 'comes', dist: this.dist(see.pos) });
        else this.wait = 8;
      }
      return evs;
    }
    const g = this.surf.globe;
    this.t += dt;
    let walk = 0;
    if (this.state === 'coming') {
      const far = g.arc(this.d, this.place);
      this.sink = Math.max(0, this.sink - dt * 0.6);
      walk = WALK * Math.min(1, 0.3 + far / 4) * (this.sink > 0.4 ? 0 : 1);
      if (far < 0.4) {
        this.state = 'sneeze';
        this.t = 0;
        evs.push({ kind: 'sniff', dist: this.dist(see.pos) });
      }
      if (see.busy || !see.foot) this.go(evs);
    } else if (this.state === 'sneeze') {
      this.stand += (0 - this.stand) * Math.min(1, dt * 4);
      if (this.t >= 2.1 && this.t - dt < 2.1) {
        evs.push({ kind: 'sneeze', dist: this.dist(see.pos) });
        this.scatter();
      }
      if (this.t > 4.4) {
        this.state = 'gather';
        this.left = TIME * see.slow;
      }
    } else if (this.state === 'gather') {
      this.stand += (0 - this.stand) * Math.min(1, dt * 4);
      this.left -= dt;
      if (this.home === COUNT || this.left <= 0 || see.busy || !see.foot) {
        if (this.home < COUNT) evs.push({ kind: 'calls', dist: this.dist(see.pos) });
        this.go(evs);
      }
    } else {
      // first everybody up, then off
      const all = this.little.every((q) => q.state === 'ride');
      if (all) this.stand += (1 - this.stand) * Math.min(1, dt * 2.5);
      if (this.stand > 0.9 && this.sink === 0) walk = WALK * smooth(this.gone, -1, 5);
      this.f.lerp(this.out, Math.min(1, dt * (walk > 0 ? 1.4 : 0.8)));
      this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
      // over the rise it lies down, and is a hill again
      if (this.gone > 52) this.sink = Math.min(1, this.sink + dt * 0.35);
      if (this.sink >= 1) {
        this.state = 'away';
        this.wait = 170 + Math.random() * 60;
        this.group.visible = false;
        for (const q of this.little) q.o.visible = false;
        return evs;
      }
    }
    if (walk > 0) {
      const m = walk * dt;
      const to = this.state === 'coming' ? g.towards(this.d, this.place, _a).clone() : this.f.clone();
      g.step(this.d, to, m, this.d);
      this.f.lerp(to, Math.min(1, dt * 3));
      this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
      this.out.addScaledVector(this.d, -this.out.dot(this.d)).normalize();
      this.gone += m;
      this.stepAt += m;
      if (this.stepAt > 1.9) {
        this.stepAt = 0;
        evs.push({ kind: 'step', dist: this.dist(see.pos) });
        if (this.bloom) this.sow();
      }
    }
    this.pace += ((walk > 0 ? 1 : 0) - this.pace) * Math.min(1, dt * 4);
    this.pose(dt);
    this.animate(time);
    for (const q of this.little) this.stepLittle(q, dt, time, see, evs);
    return evs;
  }

  private dist(p: THREE.Vector3): number {
    return this.surf.globe.arc(this.d, this.surf.globe.up(p, _a));
  }

  // ------------------------------------------------------------------ the little ones

  /** Atishoo: each to its own spot, some near and some far. */
  private scatter(): void {
    const g = this.surf.globe;
    const spots: THREE.Vector3[] = [];
    const nose = _c.set(0, SIT + 0.2, HZ + 2.4).applyMatrix4(this.mat);
    for (let i = 0; i < 46; i++) {
      const v = 5 + Math.random() * 12;
      _a.copy(this.f).multiplyScalar(v).addScaledVector(this.d, (Math.random() - 0.35) * 6).addScaledVector(_b.crossVectors(this.d, this.f), (Math.random() - 0.5) * 8);
      this.surf.fx.emit(nose, _a, i % 3 ? 0xffffff : 0xfff0a8, 0.9, 1.3, { drag: 2, grow: 2, world: true });
    }
    const u = g.towards(this.d, this.f, new THREE.Vector3());
    const w = new THREE.Vector3().crossVectors(this.d, u);
    this.little.forEach((q, i) => {
      let to: THREE.Vector3 | null = null;
      for (let k = 0; k < 40 && !to; k++) {
        const a = ((i + Math.random() * 0.9) / COUNT) * Math.PI * 2;
        const r = 14 + Math.random() * 13;
        const d = g.step(this.d, _b.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)), r, new THREE.Vector3());
        if (!this.surf.isOpen(d, 1.5) || this.wet(d) || spots.some((o) => g.arc(o, d) < 3)) continue;
        to = d;
      }
      to ??= g.step(this.d, u, 12, new THREE.Vector3());
      spots.push(to);
      q.state = 'fly';
      q.t = 0;
      q.secs = 1.5 + Math.random() * 0.7;
      q.from.copy(q.o.position);
      q.to.copy(to).multiplyScalar(g.r + g.heightAt(to)).add(g.c);
      q.d.copy(to);
      q.v.set(0, 0, 0);
      q.calm = 2;
    });
  }

  private wet(d: THREE.Vector3): boolean {
    return this.surf.waters.some((w) => this.surf.globe.arc(w.d, d) < w.r + 0.8);
  }

  private stepLittle(q: Little, dt: number, time: number, see: FlockSees, evs: FlockEvent[]): void {
    const g = this.surf.globe;
    const seat = _c.copy(q.slot).setY(this.backY(q.slot.x, q.slot.z)).applyMatrix4(this.mat);
    if (q.state === 'ride') {
      q.o.position.copy(seat);
      q.o.quaternion.copy(this.group.quaternion).multiply(_q.setFromAxisAngle(_a.set(0, 1, 0), q.wild));
      const b = Math.abs(Math.sin(time * 3 + q.wild * 3)) * (0.06 + this.pace * 0.12);
      q.body.position.y = b;
      q.body.scale.set(1 - b * 0.4, 1 + b * 0.6, 1 - b * 0.4);
      return;
    }
    if (q.state === 'fly' || q.state === 'hop') {
      q.t += dt / q.secs;
      const k = Math.min(1, q.t);
      const to = q.state === 'hop' ? seat : q.to;
      const high = q.state === 'hop' ? 2.4 : 8;
      q.o.position.lerpVectors(q.from, to, k);
      this.surf.lift(q.o.position, Math.sin(k * Math.PI) * high, q.o.position);
      q.body.rotation.x = q.state === 'fly' ? k * Math.PI * 4 : 0;
      if (k >= 1) {
        q.body.rotation.x = 0;
        if (q.state === 'hop') q.state = 'ride';
        else {
          q.state = 'out';
          for (let i = 0; i < 7; i++) this.surf.fx.emit(q.o.position, _a.set((Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3), 0xffffff, 0.6, 0.6, { g: 6 });
        }
      }
      return;
    }
    // out in the grass: it runs from you, with the others if it can
    const me = g.up(see.pos, _a);
    const near = g.arc(q.d, me);
    const mum = g.arc(q.d, this.d);
    const scare = see.foot ? SCARE[see.noise] : 0;
    const want = new THREE.Vector3();
    q.calm += dt;
    // driven out as far as it dares, it slips back past you (so nothing gets stuck out there with you)
    if (q.bolt <= 0 && mum > FAR - 1.5 && near < scare) q.bolt = 3.4;
    if (q.bolt > 0) {
      q.bolt = mum < 36 ? 0 : q.bolt - dt;
      want.copy(g.towards(q.d, this.d, _b));
      if (near < 5) {
        // round you, on the side it is on already
        const side = _d.crossVectors(q.d, g.towards(q.d, me, _c));
        want.addScaledVector(side, (side.dot(want) < 0 ? -1.1 : 1.1) * (1 - near / 5));
      }
      want.normalize().multiplyScalar(8.5);
      q.run = q.puff = 0;
    } else if (near < scare) {
      const k = 1 - near / scare;
      want.copy(g.towards(q.d, me, _b)).negate();
      // with the others it can see
      let n = 0;
      const mid = new THREE.Vector3();
      for (const o of this.little) {
        if (o === q || o.state !== 'out') continue;
        const far = g.arc(o.d, q.d);
        if (far < 12) (mid.add(o.d), n++);
        if (far < 1.3) want.addScaledVector(g.towards(q.d, o.d, _b), -0.5);
      }
      if (n) want.addScaledVector(g.towards(q.d, mid.normalize(), _b), 0.6);
      // and it knows about where home is
      want.addScaledVector(g.towards(q.d, this.d, _b), mum < 14 ? 0.2 : 0).normalize().multiplyScalar(3.4 + 5 * Math.sqrt(k));
      q.calm = 0;
    } else if (q.calm < 0.7) want.copy(q.v).multiplyScalar(0.9);
    else {
      // grazing: a hop now and then
      q.hop -= dt;
      if (q.hop < 0) {
        q.hop = 1.6 + Math.random() * 2.4;
        q.wild = Math.random() * 7;
      }
      if (q.hop < 0.5) {
        // (towards the nearest of the others, if there is one about: they like company)
        let pal: THREE.Vector3 | null = null;
        let least = 15;
        for (const o of this.little) {
          const far = o === q || o.state !== 'out' ? 99 : g.arc(o.d, q.d);
          if (far < least && far > 2) ((least = far), (pal = o.d));
        }
        const u = g.towards(q.d, pal ?? _b.set(Math.cos(q.wild), 0.3, Math.sin(q.wild)).normalize(), new THREE.Vector3());
        want.copy(u).multiplyScalar(pal ? 2.4 : 1.4);
      }
    }
    // it cannot run for ever: out of breath it trots, and you can get round it
    q.run = clamp(q.run + (q.calm === 0 && mum > 20 ? dt : -dt * 1.5), 0, LONG);
    if (q.run >= LONG) ((q.puff = 2.4), (q.run = 0));
    if (q.puff > 0) {
      q.puff -= dt;
      want.multiplyScalar(0.4);
      if (Math.random() < dt * 5) this.surf.fx.emit(this.surf.lift(q.o.position, 0.9, _d), _a.set((Math.random() - 0.5) * 0.8, 1.2, (Math.random() - 0.5) * 0.8), 0xffffff, 0.5, 0.7, { grow: 1.2 });
    }
    if (mum > FAR) want.addScaledVector(g.towards(q.d, this.d, _b), 4 * Math.min(2, mum - FAR));
    q.v.lerp(want, Math.min(1, dt * 7));
    q.v.addScaledVector(q.d, -q.v.dot(q.d));
    const v = q.v.length();
    if (v > 0.05) {
      const n = g.step(q.d, _b.copy(q.v).divideScalar(v), v * dt, _d);
      if (this.wet(n)) q.v.multiplyScalar(-0.6);
      else {
        const p = q.o.position.copy(g.c).addScaledVector(n, g.r + g.heightAt(n));
        this.surf.collideP(p, 0.5, 0.9);
        g.up(p, q.d);
      }
      Globe.basis(q.d, g.towards(q.d, _b.copy(q.d).addScaledVector(q.v, 0.1).normalize(), _d), _q);
      q.o.quaternion.slerp(_q, Math.min(1, dt * 9));
    }
    const b = v > 0.3 ? Math.abs(Math.sin(time * (5 + v * 0.8) + q.slot.x * 4)) : 0;
    q.o.position.copy(g.c).addScaledVector(q.d, g.r + g.heightAt(q.d));
    q.body.position.y = b * (0.12 + v * 0.05);
    q.body.scale.set(1.06 - b * 0.12, 0.92 + b * 0.16, 1.06 - b * 0.12);
    q.mark.visible = near > 9 || this.home >= COUNT - 3;
    q.mark.position.y = 2.1 + Math.sin(time * 4 + q.slot.z) * 0.18;
    q.mark.rotation.y = time * 2;
    if (this.state === 'gather' && mum < HOME) {
      this.hopHome(q, 0.75);
      this.home++;
      this.times.push(time);
      const last = this.times.length - DRIVE.n;
      evs.push({ kind: 'home', n: this.home, left: this.left, drive: last >= 0 && time - this.times[last] <= DRIVE.secs });
    }
  }

  // ------------------------------------------------------------------ standing on it

  /** Height of its back at (x, z) in its own frame. */
  private backY(x: number, z: number): number {
    return lerp(SIT, STAND, this.stand) + HY * Math.sqrt(Math.max(0, 1 - (x / HX) ** 2 - (z / HZ) ** 2));
  }

  /** Height (over the base radius) of its back under p, when p is on it or above it; or null. */
  backAt(p: THREE.Vector3, step = 0.65): number | null {
    if (!this.group.visible || this.sink > 0.05) return null;
    const l = _a.copy(p).applyMatrix4(this.inv);
    if ((l.x / HX) ** 2 + (l.z / HZ) ** 2 > 0.8) return null;
    const y = this.backY(l.x, l.z);
    if (l.y < y - step) return null;
    return this.surf.alt(_b.set(l.x, y, l.z).applyMatrix4(this.mat));
  }

  /** Nobody walks through it. */
  nudge(p: THREE.Vector3): void {
    if (!this.group.visible || this.sink > 0.6) return;
    const l = _a.copy(p).applyMatrix4(this.inv);
    if (l.y > this.backY(l.x, l.z) - 0.7) return;
    const k = Math.hypot(l.x / (HX + 0.5), l.z / (HZ + 0.8));
    if (k >= 1) return;
    const a = this.surf.alt(p);
    l.x /= Math.max(0.05, k);
    l.z /= Math.max(0.05, k);
    this.surf.globe.setAlt(p.copy(l).applyMatrix4(this.mat), a);
  }

  keepCamera(c: THREE.Vector3): void {
    if (!this.group.visible) return;
    const l = _a.copy(c).applyMatrix4(this.inv);
    if ((l.x / (HX + 0.7)) ** 2 + (l.z / (HZ + 0.7)) ** 2 >= 1) return;
    const y = this.backY(l.x, l.z) + 0.9;
    if (l.y < y) c.copy(l.setY(y)).applyMatrix4(this.mat);
  }

  // ------------------------------------------------------------------ flowers in its footsteps

  private sow(): void {
    const g = this.surf.globe;
    const s = new THREE.Vector3().crossVectors(this.d, this.f);
    for (let i = 0; i < 5; i++) {
      const x = (Math.random() - 0.5) * 6;
      const t = _a.copy(s).multiplyScalar(x).addScaledVector(this.f, -3 + (Math.random() - 0.5) * 3);
      const l = t.length();
      const d = g.step(this.d, t.divideScalar(l), l, new THREE.Vector3());
      if (this.wet(d)) continue;
      const q = Globe.basis(d, g.towards(d, _b.set(Math.random(), Math.random(), Math.random()).normalize(), _d), new THREE.Quaternion());
      this.grown[this.nextFlower] = { p: d.clone().multiplyScalar(g.r + g.heightAt(d) + 0.12).add(g.c), q: q.clone(), t: -Math.random() * 0.5, s: 1 + Math.random() * 1.2 };
      this.nextFlower = (this.nextFlower + 1) % 150;
    }
  }

  private grow(dt: number): void {
    let any = false;
    this.grown.forEach((f, i) => {
      if (f.t >= 1) return;
      f.t += dt * 1.4;
      any = true;
      const k = clamp(f.t, 0, 1);
      const s = f.s * (k * (1.6 - 0.6 * k)) + 1e-4;
      _m.compose(f.p, f.q, _a.setScalar(s));
      this.petals.setMatrixAt(i, _m);
      this.hearts.setMatrixAt(i, _m);
    });
    if (!any) return;
    this.petals.count = this.hearts.count = this.grown.length;
    this.petals.instanceMatrix.needsUpdate = this.hearts.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ how it looks

  private pose(dt: number): void {
    const g = this.surf.globe;
    const h = this.under();
    this.alt = dt > 0 ? this.alt + (h - this.alt) * Math.min(1, dt * 5) : h;
    Globe.basis(this.d, this.f, _q);
    this.group.position.copy(g.c).addScaledVector(this.d, g.r + this.alt - this.sink * (STAND + HY - 0.4));
    this.group.quaternion.copy(_q);
    this.group.visible = true;
    _m.copy(this.inv);
    this.mat.compose(this.group.position, this.group.quaternion, ONE);
    this.inv.copy(this.mat).invert();
    this.moved.multiplyMatrices(this.mat, _m);
  }

  private animate(time: number): void {
    const y = lerp(SIT, STAND, this.stand);
    const stride = time * 3.1;
    this.body.position.y = y + Math.sin(stride * 2) * 0.07 * this.pace + Math.sin(time * 1.3) * 0.04;
    this.body.rotation.z = Math.sin(stride) * 0.035 * this.pace;
    this.legs.forEach((l, i) => {
      const a = stride + (i === 0 || i === 3 ? 0 : Math.PI);
      l.rotation.x = Math.sin(a) * 0.42 * this.pace;
      l.position.y = lerp(0.9, 2.2, this.stand) + Math.max(0, Math.cos(a)) * 0.35 * this.pace;
      l.scale.y = lerp(0.42, 1, this.stand);
      // sitting, its feet stick out in front and behind
      l.position.x = (i % 2 ? 1 : -1) * lerp(2.75, 2, this.stand);
    });
    // breathing in, in, and out
    let up = 0;
    if (this.state === 'sneeze') {
      const t = this.t;
      up = -0.55 * smooth(t, 0.4, 1.9) * (0.75 + 0.25 * Math.sin(t * 9)) * (1 - smooth(t, 2, 2.12)) + 0.55 * smooth(t, 2, 2.12) * (1 - smooth(t, 2.3, 3.2));
    }
    this.head.position.y = y + 0.35;
    this.head.rotation.x = up + Math.sin(time * 0.9) * 0.05;
    this.head.rotation.y = this.state === 'gather' ? Math.sin(time * 0.5) * 0.5 : 0;
    this.jaw.rotation.x = this.state === 'sneeze' ? smooth(this.t, 2, 2.1) * (1 - smooth(this.t, 2.4, 2.9)) * 0.5 : 0;
    this.tuft.rotation.z = Math.sin(time * 1.1) * 0.04 + this.body.rotation.z * 2;
  }

  private build(): void {
    const green = new THREE.Color(0x6fc94e);
    const light = new THREE.Color(0x9be36a);
    const earth = new THREE.Color(0xa87850);
    const pale = new THREE.Color(0xe9cfa2);
    // the hill: grass on top with a ragged edge, earth under it, a pale belly
    const hill = sharedGeo('hillBody', () => {
      const g = new THREE.SphereGeometry(1, 40, 26);
      const p = g.getAttribute('position');
      const col = new Float32Array(p.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const a = Math.atan2(z, x);
        const lump = 1 + 0.025 * Math.sin(a * 5 + y * 4) + 0.02 * Math.sin(a * 9 - y * 6);
        p.setXYZ(i, x * HX * lump, y * (y > 0 ? HY : HY * 0.8), z * HZ * lump);
        const edge = 0.02 + 0.09 * Math.sin(a * 11) + 0.05 * Math.sin(a * 23 + 1);
        if (y > edge) c.copy(green).lerp(light, clamp((y - 0.3) * 0.9 + 0.25 * Math.sin(a * 7 + y * 9), 0, 1));
        else c.copy(earth).lerp(pale, smooth(-y, 0.25, 0.75));
        col.set([c.r, c.g, c.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      return g;
    });
    const body = mesh(hill, toon(0xffffff, { vertexColors: true, rough: 0.9 }));
    body.userData.keep = true;
    this.body.add(body);
    const top = (x: number, z: number): number => HY * Math.sqrt(Math.max(0, 1 - (x / HX) ** 2 - (z / HZ) ** 2));
    // a small tree, stones, toadstools, and tufts: it has been a hill for a long time
    const trunk = mesh(sharedGeo('hillTrunk', () => new THREE.CylinderGeometry(0.16, 0.27, 1.8, 8).translate(0, 0.9, 0)), toon(COLORS.trunk));
    this.tuft.add(trunk);
    for (const [x, y, z, r, c] of [[0, 2.3, 0, 1.05, 0x4cc46a], [0.65, 1.95, 0.3, 0.7, 0x5fd27a], [-0.6, 2, -0.2, 0.75, 0x3fae5a], [0.1, 2.95, 0.05, 0.65, 0x86e070]]) this.tuft.add(mesh(sphereGeo(r, 14, 10), toon(c), x, y, z));
    this.tuft.position.set(-0.7, top(-0.7, -2.1) - 0.12, -2.1);
    this.body.add(this.tuft);
    const rock = sharedGeo('hillRock', () => new THREE.IcosahedronGeometry(1, 1));
    for (const [x, z, r] of [[1.9, -1.6, 0.5], [2.3, -0.9, 0.3], [-2.3, 1.2, 0.38]]) {
      const m = mesh(rock, toon(COLORS.rock), x, top(x, z), z);
      m.scale.set(r, r * 0.7, r * 1.1);
      this.body.add(m);
    }
    for (const [x, z, r] of [[1.4, -2.6, 1], [1.8, -2.4, 0.7], [-1.9, -0.3, 0.8]]) {
      const stalk = mesh(sharedGeo('hillStalk', () => new THREE.CylinderGeometry(0.08, 0.11, 0.5, 7).translate(0, 0.25, 0)), toon(COLORS.cream), x, top(x, z) - 0.05, z);
      const cap = mesh(sphereGeo(0.28, 12, 8), toon(COLORS.coral), x, top(x, z) + 0.45 * r, z);
      stalk.scale.setScalar(r);
      cap.scale.set(r, 0.6 * r, r);
      this.body.add(stalk, cap);
    }
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4;
      const k = 0.45 + 0.42 * ((i * 7) % 10) / 10;
      const x = Math.cos(a) * HX * k;
      const z = Math.sin(a) * HZ * k;
      const t = mesh(sharedGeo('hillTuft', () => new THREE.ConeGeometry(0.1, 0.42, 5).translate(0, 0.18, 0)), toon(i % 3 ? 0x58b947 : 0xa4e36a), x, top(x, z) - 0.03, z);
      t.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
      this.body.add(t);
    }
    // grass hanging over the edge like a fringe
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const b = mesh(sharedGeo('hillFringe', () => new THREE.ConeGeometry(0.24, 0.85, 5).rotateX(Math.PI).translate(0, -0.3, 0)), toon(i % 2 ? 0x6fc94e : 0x5cb840), Math.cos(a) * HX * 0.985, 0.18 + 0.1 * Math.sin(i * 2.7), Math.sin(a) * HZ * 0.985);
      b.scale.set(1, 0.7 + ((i * 13) % 7) / 10, 0.5);
      b.rotation.y = -a + Math.PI / 2;
      this.body.add(b);
    }
    this.group.add(this.body);
    // four feet like tree stumps
    const bark = toon(0x94683f, { rough: 0.9 });
    const nail = toon(0xe9cfa2, { rough: 0.7 });
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Group();
      l.position.set((i % 2 ? 1 : -1) * 2, 2.2, i < 2 ? 2.4 : -2.5);
      l.add(mesh(sharedGeo('hillLeg', () => new THREE.CylinderGeometry(0.85, 1, 2.2, 12).translate(0, -1.1, 0)), bark));
      for (let k = -1; k <= 1; k++) {
        const n = mesh(sphereGeo(0.24, 10, 8), nail, k * 0.45, -2, 0.92 - Math.abs(k) * 0.12);
        n.scale.y = 0.8;
        l.add(n);
      }
      this.legs.push(l);
      this.group.add(l);
    }
    // the head: broad and mild, with leaves for ears and moss for a fringe
    const skin = toon(0xb98a5e, { rough: 0.85 });
    const snout = toon(0xe9cfa2, { rough: 0.8 });
    const h = this.head;
    h.position.set(0, STAND, HZ - 0.5);
    const skull = mesh(sphereGeo(1, 22, 16), skin, 0, 0.1, 0.9);
    skull.scale.set(1.35, 1.2, 1.35);
    const nose = mesh(sphereGeo(1, 20, 14), snout, 0, -0.2, 2);
    nose.scale.set(1.1, 0.72, 0.8);
    h.add(skull, nose);
    const chin = mesh(sphereGeo(1, 18, 12), snout, 0, -0.18, 0.75);
    chin.scale.set(0.9, 0.36, 0.85);
    this.jaw.position.set(0, -0.5, 1.1);
    this.jaw.add(chin);
    h.add(this.jaw);
    for (const s of [-1, 1]) {
      const n = mesh(sphereGeo(0.17, 10, 8), toon(0x8a5a40, { rough: 0.5 }), s * 0.42, 0.08, 2.68);
      n.scale.z = 0.6;
      h.add(n);
      h.add(mesh(sphereGeo(0.3, 14, 10), basic(0x2b2340), s * 0.95, 0.42, 1.72));
      h.add(mesh(sphereGeo(0.09, 8, 6), basic(0xffffff), s * 1 + 0.06, 0.54, 1.97));
      // heavy lids
      const lid = mesh(sphereGeo(0.36, 14, 8), skin, s * 0.94, 0.55, 1.66);
      lid.scale.set(1.05, 0.72, 1.05);
      h.add(lid);
      const cheek = mesh(sphereGeo(0.26, 10, 8), toon(0xf09a86, { rough: 0.9 }), s * 1.14, -0.12, 1.75);
      cheek.scale.set(0.5, 0.7, 0.9);
      h.add(cheek);
      const ear = mesh(sharedGeo('hillEar', () => new THREE.SphereGeometry(1, 12, 8).scale(0.95, 0.12, 0.42).translate(0.85, 0, 0)), toon(COLORS.leaf, { rough: 0.8 }), s * 1.15, 0.75, 0.6);
      ear.rotation.set(0.3, s > 0 ? 0.25 : Math.PI - 0.25, s * 0.35);
      h.add(ear);
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 8 - 0.5) * 2;
      const m = mesh(sphereGeo(0.4, 10, 8), toon(i % 2 ? 0x6fc94e : 0x8ad860, { rough: 0.95 }), a * 0.95, 1.12 - a * a * 0.3, 1 - Math.abs(a) * 0.35 + (i % 2) * 0.2);
      m.scale.y = 0.75;
      h.add(m);
    }
    this.group.add(h);
    bake(this.group, 'hill');
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
  }

  private makeLittle(i: number): Little {
    const o = new THREE.Group();
    const body = new THREE.Group();
    const col = [0xfff6e4, 0xffd9ea, 0xfff0a8, 0xe4d8ff, 0xd8f6e4][i % 5];
    const wool = toon(col, { rough: 0.95 });
    body.add(mesh(sphereGeo(0.5, 16, 12), wool, 0, 0.62, 0));
    for (let k = 0; k < 16; k++) {
      // tufts of wool all over but the face
      const y = 1 - (2 * (k + 0.5)) / 16;
      const a = k * 2.4;
      const r = Math.sqrt(1 - y * y);
      const z = Math.sin(a) * r;
      if (z > 0.62) continue;
      body.add(mesh(sphereGeo(0.23, 9, 7), wool, Math.cos(a) * r * 0.42, 0.62 + y * 0.4, z * 0.42));
    }
    const face = mesh(sphereGeo(0.3, 14, 10), toon(0x6b5470, { rough: 0.8 }), 0, 0.62, 0.36);
    face.scale.z = 0.7;
    body.add(face);
    for (const s of [-1, 1]) {
      body.add(mesh(sphereGeo(0.085, 10, 8), basic(0xffffff), s * 0.12, 0.68, 0.54));
      body.add(mesh(sphereGeo(0.05, 8, 6), basic(0x1d1730), s * 0.12, 0.68, 0.605));
      body.add(mesh(sphereGeo(0.12, 8, 6), toon(0x6b5470, { rough: 0.8 }), s * 0.22, 0.1, 0.16), mesh(sphereGeo(0.12, 8, 6), toon(0x6b5470, { rough: 0.8 }), s * 0.22, 0.1, -0.2));
      const leaf = mesh(sharedGeo('littleLeaf', () => new THREE.SphereGeometry(1, 9, 6).scale(0.24, 0.035, 0.11).translate(0.2, 0, 0)), toon(COLORS.leaf), 0, 1.14, 0);
      leaf.rotation.set(0, s > 0 ? 0 : Math.PI, 0.5);
      body.add(leaf);
    }
    bake(body, `little${i % 5}`);
    body.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) x.castShadow = true;
    });
    o.add(body);
    // an arrow over it, so you find it over the rise
    const mark = mesh(sharedGeo('littleMark', () => new THREE.ConeGeometry(0.28, 0.55, 4).rotateX(Math.PI)), basic(COLORS.gold), 0, 2.1, 0);
    mark.visible = false;
    o.add(mark);
    o.visible = false;
    this.surf.scene.add(o);
    const a = i * 2.4;
    const k = 0.25 + 0.5 * Math.sqrt(i / COUNT);
    return { o, body, state: 'ride', d: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(), t: 0, secs: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), slot: new THREE.Vector3(Math.cos(a) * HX * k, 0, 0.7 + Math.sin(a) * HZ * k * 0.7), mark, hop: i * 0.3, wild: i * 1.7, calm: 2, run: 0, puff: 0, bolt: 0 };
  }

  /** Tests. */
  view(): Record<string, unknown> {
    return { state: this.state, wait: this.wait, left: this.left, home: this.home, places: this.places.length, pos: this.group.position.toArray(), flowers: this.grown.length, visible: this.group.visible, little: this.little.map((q) => ({ state: q.state, p: q.o.position.toArray(), far: this.surf.globe.arc(q.d, this.d), v: q.v.length() })) };
  }
}
