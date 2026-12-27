import * as THREE from 'three';
import { mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Globe } from './globe';
import { makeCreature, type CreatureModel } from './models';
import type { Surface } from './surface';

// The great stilt-walker of Dune, and Pip's probe, which came down on its back (the third quest).
//
// Nobody knows where the probe is. But it calls: every few seconds a ring of light runs out from it over the
// sand, and a ring has a middle. See which way it comes over the ground, and go against it.
//
// Then there it is, twelve metres up on something that walks. It walks a while and then stops to look for food in
// the sand. With its head up it sees whoever flies, and strides off; with its head down, or from its back, it sees nothing.
// So that is the time to fly up. And in a sandstorm it folds its legs and lies down, with the lee of its body
// to stand in and its back only half as high: whoever knows that waits for one.
//
// It lives on there when the probe is gone, and carries anybody who can get up.

/** How much bigger than the little ones. */
const SIZE = 7;
/** How high the middle of its body is: standing, and lying in a storm. */
const STAND = 10.5;
const LIE = 3.6;
/** From the middle of the body up to its back, and half the back's width and length. */
const BACK = 0.27 * SIZE;
const HW = 0.29 * SIZE;
const HL = 0.4 * SIZE;
/** Thigh and shin, how far apart its feet are, and how far one may be left behind. */
const BONE = 6.1;
const APART = 1.5;
const STRIDE = 3.4;
/** Metres a second; seconds of walking, and of standing still. */
export const PACE = 3;
export const WALKS = 9;
export const STOPS = 6;
/** How near a flyer it shies from, how many times faster it goes then, and for how long. */
export const SHY = { near: 22, pace: 4.6, secs: 2.6 };
/** The probe's call: every so many seconds, how fast the ring runs, how far, and how wide it is. */
export const CALL = { every: 4.4, speed: 42, far: 180, wide: 3 };
/** As near as this and you have seen where the probe is. */
export const SEEN = 48;
/** Where it may live on Dune (map points): one of these in each game. */
export const HOMES: readonly (readonly [number, number])[] = [[92, -78], [-104, 34], [58, 104], [-60, -106]];

const smooth = THREE.MathUtils.smoothstep;
const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

export type StriderEvent = { kind: 'step' | 'stop' | 'lies' | 'call' | 'ring' | 'seen' | 'shies'; dist: number };

interface Foot {
  side: number;
  /** Where it stands (direction), and where it is on its way from and to. */
  d: THREE.Vector3;
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** 0..1 on its way, or 1 when it stands. */
  k: number;
  thigh: THREE.Mesh;
  shin: THREE.Mesh;
  knee: THREE.Mesh;
  toes: THREE.Mesh;
}

export class Strider {
  readonly group = new THREE.Group();
  /** Where it goes: directions round its home, and the one it is on its way to. */
  private readonly way: THREE.Vector3[] = [];
  private next = 0;
  private readonly d = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  state: 'walk' | 'stop' | 'lie' = 'walk';
  private t = WALKS * 0.6;
  private high = STAND;
  private walkK = 0;
  /** Seconds it still strides off, away from somebody who flew. */
  private shy = 0;
  private rush = 1;
  private readonly shyOf = new THREE.Vector3();
  private readonly home = new THREE.Vector3();
  private readonly feet: Foot[];
  private readonly model: CreatureModel;
  private readonly neck: THREE.Object3D;
  private bow = 0;
  private readonly mat = new THREE.Matrix4();
  private readonly inv = new THREE.Matrix4();
  /** What it moved by in this step: whoever is on it goes along. */
  readonly moved = new THREE.Matrix4();
  // the ring
  private readonly ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly ringAt = new THREE.Vector3();
  private readonly ringX = new THREE.Vector3();
  private readonly ringY = new THREE.Vector3();
  private ringR = -1;
  private heard = true;
  private callT = 1;
  /** The player has seen where the probe is. */
  seen = false;

  constructor(
    private readonly surf: Surface,
    home: number,
  ) {
    const g = surf.globe;
    const [x, z] = HOMES[home % HOMES.length];
    const h = surf.dirOf(x, z, new THREE.Vector3());
    const t = g.towards(h, g.pad.d, new THREE.Vector3());
    this.home.copy(h);
    // round its home, where nothing tall stands
    for (let i = 0; i < 8; i++) {
      for (const r of [15, 19, 11, 7, 3]) {
        const d = g.step(h, _a.copy(t).applyAxisAngle(h, (i / 8) * Math.PI * 2), r, new THREE.Vector3());
        if (!surf.isOpen(d, 4)) continue;
        this.way.push(d);
        break;
      }
    }
    if (!this.way.length) this.way.push(h);
    this.d.copy(this.way[0]);
    this.next = this.way.length > 1 ? 1 : 0;
    g.towards(this.d, this.way[this.next], this.fwd);
    this.model = makeCreature('stilty');
    this.model.group.scale.setScalar(SIZE);
    this.model.group.position.y = -1.35 * SIZE;
    // (its own legs are the little ones' way of walking; these stand where they are put)
    this.model.group.children[0].children.slice(1).forEach((o) => (o.visible = false));
    this.neck = this.model.group.children[0].children[0].children.at(-1)!;
    this.group.add(this.model.group);
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    const skin = toon(0xffb070, { rough: 0.5 });
    this.feet = [-1, 1].map((side) => {
      const bone = (r1: number, r2: number): THREE.Mesh => {
        const m = mesh(sharedGeo(`striderBone${r1}`, () => new THREE.CylinderGeometry(r1, r2, 1, 9)), skin);
        m.castShadow = true;
        surf.scene.add(m);
        return m;
      };
      const knee = mesh(sphereGeo(0.42, 12, 9), skin);
      const toes = mesh(sphereGeo(0.62, 14, 8), skin);
      toes.scale.set(1, 0.4, 1.7);
      knee.castShadow = toes.castShadow = true;
      surf.scene.add(knee, toes);
      const f: Foot = { side, d: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), k: 1, thigh: bone(0.42, 0.3), shin: bone(0.28, 0.2), knee, toes };
      this.footing(side, 0, f.d);
      return f;
    });
    const N = 128;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 9), 3));
    // (bright along its front edge, fading out behind)
    const col = new Float32Array((N + 1) * 12);
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      col.set([0.35, 0.95, 1, 0, 1, 1, 1, 1, 0.35, 0.95, 1, 0], i * 12);
      if (i < N) for (const o of [0, 1]) idx.push(i * 3 + o, i * 3 + o + 1, i * 3 + o + 3, i * 3 + o + 1, i * 3 + o + 4, i * 3 + o + 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(idx);
    this.ring = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.ring.frustumCulled = false;
    this.ring.visible = false;
    surf.scene.add(this.group, this.ring);
    this.place();
  }

  /** The ground point where a foot belongs, `ahead` metres on. */
  private footing(side: number, ahead: number, out: THREE.Vector3): THREE.Vector3 {
    const g = this.surf.globe;
    g.step(this.d, this.fwd, ahead, out);
    return g.step(out, _c.crossVectors(this.d, this.fwd).normalize(), side * APART, out);
  }

  update(dt: number, time: number, see: { pos: THREE.Vector3; foot: boolean; flying: boolean; aboard: boolean; slow: number }): StriderEvent[] {
    const out: StriderEvent[] = [];
    const { surf } = this;
    const g = surf.globe;
    const dist = surf.ground(this.group.position, see.pos);
    const stormy = !!surf.storm && surf.storm.amount > 0.35;
    _m.copy(this.inv);
    if (dt > 0) {
      if (stormy) {
        if (this.state !== 'lie') out.push({ kind: 'lies', dist });
        this.state = 'lie';
        this.t = 4;
      } else if ((this.t -= dt) <= 0) {
        this.state = this.state === 'walk' ? 'stop' : 'walk';
        this.t = this.state === 'walk' ? WALKS : STOPS * see.slow;
        if (this.state === 'stop') out.push({ kind: 'stop', dist });
      }
      if (this.state === 'walk' && see.flying && !see.aboard && this.shy <= 0 && dist < SHY.near && this.high > STAND - 1.5) {
        this.shy = SHY.secs;
        this.t = Math.max(this.t, SHY.secs + 1);
        out.push({ kind: 'shies', dist });
      }
      this.shy = see.aboard ? 0 : this.shy - dt;
      const off = this.shy > 0;
      this.rush += ((off ? SHY.pace : 1) - this.rush) * Math.min(1, dt * 7);
      // (it does not walk off while it is still getting up)
      const going = this.state === 'walk' && this.high > STAND - 1.5;
      this.walkK += ((going ? 1 : 0) - this.walkK) * Math.min(1, dt * 2.2);
      this.high += ((this.state === 'lie' ? LIE : STAND) - this.high) * Math.min(1, dt * 1.1);
      if (this.way.length > 1) {
        const to = this.way[this.next];
        if (g.arc(this.d, to) < 2.5) this.next = (this.next + 1) % this.way.length;
        g.towards(this.d, this.way[this.next], _a);
        if (off) {
          // away from whoever flies, but not away from home, and never through a rock
          g.towards(this.d, g.up(see.pos, _b), this.shyOf).negate();
          this.shyOf.addScaledVector(g.towards(this.d, this.home, _c), smooth(g.arc(this.d, this.home), 8, 26) * 1.6).normalize();
          if (surf.isOpen(g.step(this.d, this.shyOf, 7, _c), 3)) _a.copy(this.shyOf);
        }
        this.fwd.lerp(_a, 1 - Math.exp(-(off ? 5 : 0.9) * dt * this.walkK));
        this.fwd.addScaledVector(this.d, -this.fwd.dot(this.d)).normalize();
        const n = g.step(this.d, this.fwd, PACE * this.rush * this.walkK * dt, _b);
        this.d.copy(n);
        this.fwd.addScaledVector(n, -this.fwd.dot(n)).normalize();
      }
      this.steps(dt, out, dist);
    }
    this.model.animate(time * 0.45, 1);
    // the head: up while it walks, down in the sand while it eats
    this.bow += ((this.state === 'stop' ? 1 : this.state === 'lie' ? 0.75 : 0) - this.bow) * Math.min(1, dt * 3);
    this.neck.rotation.x = this.bow * (1.75 + 0.12 * Math.sin(time * 5));
    this.place();
    // from where it was to where it is
    this.moved.copy(this.mat).multiply(_m);
    this.call(dt, see.pos, out);
    if (!this.seen && surf.probe && !surf.probe.taken && see.foot && dist < SEEN) {
      this.seen = true;
      out.push({ kind: 'seen', dist });
    }
    return out;
  }

  private steps(dt: number, out: StriderEvent[], dist: number): void {
    const g = this.surf.globe;
    this.feet.forEach((f, i) => {
      if (f.k < 1) {
        f.k = Math.min(1, f.k + (dt * Math.sqrt(this.rush)) / 0.75);
        f.d.copy(f.from).lerp(f.to, smooth(f.k, 0, 1)).normalize();
        if (f.k === 1) out.push({ kind: 'step', dist });
        return;
      }
      this.footing(f.side, 0, _d);
      if (this.feet[1 - i].k < 0.85 || g.arc(f.d, _d) < (this.walkK > 0.4 ? STRIDE * 0.55 : 0.8)) return;
      f.from.copy(f.d);
      this.footing(f.side, this.walkK * STRIDE * 0.85, f.to);
      f.k = 0;
    });
  }

  /** Puts the body and the legs where they belong. */
  private place(): void {
    const { surf } = this;
    const g = surf.globe;
    // it stands over its feet, on whatever height they have, and rocks from the one to the other
    const lift = this.feet.map((f) => Math.sin(f.k * Math.PI) * 2.1);
    const ground = (g.heightAt(this.feet[0].d) + g.heightAt(this.feet[1].d)) / 2;
    const o = this.group.position;
    o.copy(g.c).addScaledVector(this.d, g.r + ground + this.high - (lift[0] + lift[1]) * 0.12);
    Globe.basis(this.d, this.fwd, this.group.quaternion);
    this.group.rotateZ((lift[0] - lift[1]) * 0.02);
    this.group.updateMatrix();
    this.mat.copy(this.group.matrix);
    this.inv.copy(this.mat).invert();
    this.feet.forEach((f, i) => {
      const foot = _a.copy(g.c).addScaledVector(f.d, g.r + g.heightAt(f.d) + 0.2 + lift[i]);
      const hip = _b.set(f.side * 0.12 * SIZE, -0.12 * SIZE, 0).applyMatrix4(this.mat);
      // the knee bends backwards, as a bird's does
      const span = _c.subVectors(foot, hip);
      const half = span.length() / 2;
      const bend = Math.sqrt(Math.max(0.05, BONE * BONE - half * half));
      const back = _d.copy(this.fwd).negate();
      span.normalize();
      back.addScaledVector(span, -back.dot(span)).normalize();
      const knee = _e.copy(hip).addScaledVector(span, half).addScaledVector(back, bend);
      f.knee.position.copy(knee);
      between(f.thigh, hip, knee);
      between(f.shin, knee, foot);
      f.toes.position.copy(foot);
      Globe.basis(f.d, this.fwd, f.toes.quaternion);
    });
    const pr = surf.probe;
    if (pr && !pr.taken) {
      pr.group.position.set(0, BACK - 0.15, -0.6).applyMatrix4(this.mat);
      pr.group.quaternion.copy(this.group.quaternion).multiply(_q.setFromAxisAngle(_a.set(0.3, 0, 1).normalize(), 0.3));
    }
  }

  /** Its back is bare: the probe is home. */
  get free(): boolean {
    return !this.surf.probe || this.surf.probe.taken;
  }

  /** The probe calls: a ring runs out over the ground. */
  private call(dt: number, me: THREE.Vector3, out: StriderEvent[]): void {
    const { surf, ring } = this;
    const g = surf.globe;
    if (!surf.probe || surf.probe.taken) {
      ring.visible = false;
      return;
    }
    const near = surf.ground(this.group.position, me);
    if ((this.callT -= dt) <= 0) {
      this.callT = CALL.every;
      this.ringAt.copy(this.d);
      this.ringX.copy(this.fwd);
      this.ringY.crossVectors(this.d, this.fwd).normalize();
      this.ringR = 2;
      this.heard = false;
      out.push({ kind: 'call', dist: near });
    }
    if (this.ringR < 0) return;
    this.ringR += CALL.speed * dt;
    if (!this.heard && this.ringR > g.arc(this.ringAt, g.up(me, _a))) {
      this.heard = true;
      out.push({ kind: 'ring', dist: near });
    }
    const k = this.ringR / CALL.far;
    ring.visible = k < 1;
    if (k >= 1) {
      this.ringR = -1;
      return;
    }
    ring.material.opacity = 0.95 * (1 - k * k);
    const pos = ring.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = pos.count / 3 - 1;
    const wide = CALL.wide * (1 + k);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      _c.copy(this.ringX).multiplyScalar(Math.cos(a)).addScaledVector(this.ringY, Math.sin(a));
      for (let j = 0; j < 3; j++) {
        g.step(this.ringAt, _c, Math.max(0.1, this.ringR + [-2.2, 0, 0.35][j] * wide), _d);
        _b.copy(g.c).addScaledVector(_d, g.r + g.heightAt(_d) + 0.45);
        pos.setXYZ(i * 3 + j, _b.x, _b.y, _b.z);
      }
    }
    pos.needsUpdate = true;
  }

  /** Height (over the base radius) of its back under p, when p is on it or above it; or null. */
  backAt(p: THREE.Vector3, step = 0.65): number | null {
    const l = _a.copy(p).applyMatrix4(this.inv);
    const k = (l.x / HW) ** 2 + (l.z / HL) ** 2;
    if (k > 1.1) return null;
    const y = BACK - 0.5 * k;
    if (l.y < y - step) return null;
    return this.surf.alt(_b.set(l.x, y, l.z).applyMatrix4(this.mat));
  }

  /** Behind it, out of the wind, while it lies in a storm. */
  lee(p: THREE.Vector3): boolean {
    return this.high < STAND - 3 && this.surf.ground(p, this.group.position) < 9;
  }

  /** Its back, for a test player: a point to land on. */
  top(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, BACK, 0.8).applyMatrix4(this.mat);
  }

  view(): Record<string, unknown> {
    return { state: this.state, shy: this.shy > 0, t: this.t, high: this.high, seen: this.seen, pos: this.group.position.toArray(), top: this.top().toArray(), fwd: this.fwd.toArray(), ring: this.ringR < 0 ? null : { r: this.ringR, at: this.ringAt.toArray() }, feet: this.feet.map((f) => f.toes.position.toArray()), way: this.way.length };
  }
}

/** Stretches a bone from a to b. */
function between(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
  const d = new THREE.Vector3().subVectors(a, b);
  const l = d.length();
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.scale.set(1, l, 1);
  m.quaternion.setFromUnitVectors(Y, d.divideScalar(Math.max(l, 1e-4)));
}

