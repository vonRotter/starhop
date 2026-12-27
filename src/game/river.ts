import * as THREE from 'three';
import { SeededRandom, clamp, dampFactor } from '../core/math';
import { SUN_RADIUS, planetById, type PlanetDef } from './planets';

// A river of light through space, from where you are to the planet you are going to. You fly it yourself. It
// takes hold in a second or two, and then it carries you faster and faster for as long as you keep to its
// middle; and it bends, so the faster you go the harder that is. Near its edge it only holds you, and outside
// it the speed is soon gone. Out of the river you fly as you always did, and the autopilot takes no notice of
// it. Every trip has a river of its own.

/** Half its width, and how near the middle (share of that) it still speeds you up. */
export const RIVER_R = 58;
export const CORE = 0.5;
/** For each step of flow (0 to 2): how much faster the ship cruises and boosts. */
export const CARRY = { cruise: 1.5, boost: 0.6 };
/** The seconds until it has taken hold (flow 1), from there to its fastest (2), and to lose one step outside. */
export const HOLD = 0.9;
export const RISE = 2.2;
export const LOSE = 0.7;
/** How fast the current turns the way you move (not the ship) along with it, at flow 1. */
export const PULL = 1.1;
/** Shorter ways have no river. */
const SHORT = 900;
const STEP = 24;

export type RiverEvent = 'in' | 'out' | 'full';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const BLUE = new THREE.Color(0x5fd8ff);
const MINT = new THREE.Color(0x6dffb4);
const GOLD = new THREE.Color(0xffc04a);
const AHEAD = new THREE.Vector3(0, 0, 1);

const smooth = (a: number, b: number, x: number): number => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const vert = `
attribute vec2 aFlow; attribute float aFade;
varying vec2 vFlow; varying float vFade;
void main(){ vFlow = aFlow; vFade = aFade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// long streaks of light that slide along the skin of the river, in lanes round it
const frag = `
uniform float uTime; uniform vec3 uColor; uniform float uGlow;
varying vec2 vFlow; varying float vFade;
float h(float n){ return fract(sin(n * 91.7) * 4375.5); }
void main(){
  float lane = vFlow.y * 22.0, id = floor(lane), r = h(id);
  float x = fract(vFlow.x / (420.0 + 420.0 * r) - uTime * (0.6 + 0.5 * r) + r * 9.0);
  float across = 1.0 - abs(fract(lane) * 2.0 - 1.0);
  // each a drawn-out spark: bright near its front, thin and faint behind
  float streak = smoothstep(1.0, 0.86, x) * x * x * smoothstep(0.0, 1.0, across * across) * step(0.3, h(id + 3.0));
  float a = (0.05 + 0.75 * streak) * vFade * uGlow;
  gl_FragColor = vec4(uColor * a, a);
}`;

export class River {
  readonly group = new THREE.Group();
  /** 0..2: how much it carries you now. */
  flow = 0;
  inside = false;
  /** Its middle, the way it runs there, and half its width. */
  pts: THREE.Vector3[] = [];
  private tan: THREE.Vector3[] = [];
  private r: number[] = [];
  /** Which planet it leads to, or null when there is no river. */
  to: string | null = null;
  length = 0;
  private away = 0;
  private time = 0;
  private wasFull = false;
  private readonly motes: THREE.InstancedMesh;
  private readonly moteAt: { at: number; x: number; y: number; v: number }[] = [];
  private skin: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  constructor() {
    this.motes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }), 90);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
    this.group.visible = false;
  }

  clear(): void {
    this.skin?.geometry.dispose();
    this.skin?.material.dispose();
    this.skin?.removeFromParent();
    this.skin = null;
    this.pts = [];
    this.moteAt.length = 0;
    this.to = null;
    this.inside = false;
    this.flow = 0;
    this.away = 0;
    this.wasFull = false;
    this.group.visible = false;
  }

  /** Lays a river from a little ahead of `from` to the edge of planet `to`. `wide` widens it (extra time). */
  lay(from: THREE.Vector3, to: PlanetDef, seed: number, wide = 1): boolean {
    this.clear();
    this.to = to.id;
    const rng = new SeededRandom(seed);
    const dir = new THREE.Vector3().subVectors(to.pos, from).normalize();
    const start = from.clone().addScaledVector(dir, 150);
    const end = to.pos.clone().addScaledVector(dir, -(to.radius * 1.2 + 80));
    // round Pebble lies the ring race with its rocks: the river keeps outside it
    const pebble = planetById('pebble').pos;
    for (let k = 0; k < 40 && start.distanceTo(pebble) < 830; k++) start.addScaledVector(dir, 40);
    for (let k = 0; k < 40 && end.distanceTo(pebble) < 830; k++) end.addScaledVector(dir, -40);
    const L = _a.subVectors(end, start).dot(dir);
    this.length = L;
    if (L < SHORT) return false;
    const side = new THREE.Vector3().crossVectors(dir, UP).normalize();
    const over = new THREE.Vector3().crossVectors(side, dir).normalize();
    const turns = L / rng.range(1900, 2400);
    const [p1, p2] = [rng.next() * 6.28, rng.next() * 6.28];
    // (a short one bends less: the bends must not be tighter than the ship can fly)
    const calm = clamp(L / 4200, 0.4, 1);
    const [ax, ay] = [calm * rng.range(90, 125), calm * rng.range(45, 80)];
    // round the sun, never through its heat: a wide bend out, where the straight way comes too near it
    const closest = clamp(-start.dot(dir) / L, 0.2, 0.8);
    const clear = start.clone().addScaledVector(dir, closest * L).setComponent(1, 0);
    const near = clear.length();
    clear.normalize();
    const keep = SUN_RADIUS * 3.4;
    const detour = near < keep ? (keep - near) / Math.sin(closest * Math.PI) ** 2 : 0;
    const at = (u: number): THREE.Vector3 => {
      const ends = smooth(0, 0.24, u) * smooth(1, 0.76, u);
      return start
        .clone()
        .addScaledVector(dir, u * L)
        .addScaledVector(side, ends * ax * Math.sin(turns * 6.283 * u + p1))
        .addScaledVector(over, ends * ay * Math.sin(turns * 6.283 * 0.8 * u + p2))
        .addScaledVector(clear, detour * Math.sin(u * Math.PI) ** 2);
    };
    const n = Math.round(L / STEP);
    this.pts = Array.from({ length: n + 1 }, (_x, i) => at(i / n));
    this.tan = this.pts.map((_p, i) => new THREE.Vector3().subVectors(this.pts[Math.min(n, i + 1)], this.pts[Math.max(0, i - 1)]).normalize());
    // (a wide mouth to fly into)
    this.r = this.pts.map((_p, i) => wide * RIVER_R * (1 + 0.8 * (1 - smooth(0, 0.13, i / n))));
    this.makeSkin();
    for (let i = 0; i < this.motes.count; i++) {
      const [r, a] = [Math.sqrt(rng.next()) * 0.92, rng.next() * 6.283];
      this.moteAt.push({ at: rng.next() * (n - 1), x: Math.cos(a) * r, y: Math.sin(a) * r, v: rng.range(0.8, 1.2) });
    }
    this.group.visible = true;
    return true;
  }

  private makeSkin(): void {
    const { pts, tan, r } = this;
    const n = pts.length - 1;
    const ROUND = 14;
    const pos = new Float32Array((n + 1) * (ROUND + 1) * 3);
    const flow = new Float32Array((n + 1) * (ROUND + 1) * 2);
    const fade = new Float32Array((n + 1) * (ROUND + 1));
    const index: number[] = [];
    let far = 0;
    for (let i = 0, k = 0; i <= n; i++) {
      if (i) far += pts[i].distanceTo(pts[i - 1]);
      const x = _a.crossVectors(tan[i], UP).normalize().clone();
      const y = _b.crossVectors(x, tan[i]).normalize().clone();
      const share = i / n;
      for (let j = 0; j <= ROUND; j++, k++) {
        const a = (j / ROUND) * Math.PI * 2;
        _s.copy(pts[i]).addScaledVector(x, Math.cos(a) * r[i]).addScaledVector(y, Math.sin(a) * r[i]);
        pos.set([_s.x, _s.y, _s.z], k * 3);
        flow.set([far, j / ROUND], k * 2);
        fade[k] = smooth(0, 0.05, share) * smooth(1, 0.93, share);
        if (i < n && j < ROUND) index.push(k, k + 1, k + ROUND + 1, k + 1, k + ROUND + 2, k + ROUND + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aFlow', new THREE.BufferAttribute(flow, 2));
    geo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
    geo.setIndex(index);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0x5fd8ff) }, uGlow: { value: 1 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.skin = new THREE.Mesh(geo, mat);
    this.skin.frustumCulled = false;
    this.group.add(this.skin);
  }

  /** The nearest point of its middle: which one, how far from it (in half widths), and in metres. */
  where(p: THREE.Vector3): { i: number; off: number; d: number } | null {
    const { pts, tan, r } = this;
    if (!pts.length) return null;
    let [i, bd] = [0, Infinity];
    for (let k = 0; k < pts.length; k++) {
      const d = pts[k].distanceToSquared(p);
      if (d < bd) [i, bd] = [k, d];
    }
    // (across the river only: the points along it lie some way apart)
    _a.subVectors(p, pts[i]);
    const along = _a.dot(tan[i]);
    const ended = (i === 0 && along < 0) || (i === pts.length - 1 && along > 0);
    const d = ended ? _a.length() : Math.sqrt(Math.max(0, _a.lengthSq() - along * along));
    return { i, off: d / r[i] + (ended && Math.abs(along) > STEP ? 9 : 0), d };
  }

  /** The ship's share of the flow. `free` is false while something else flies the ship. */
  update(dt: number, ship: { pos: THREE.Vector3; vel: THREE.Vector3 }, free: boolean): RiverEvent[] {
    const evs: RiverEvent[] = [];
    const w = this.where(ship.pos);
    if (!w) return evs;
    this.time += dt;
    const was = this.inside;
    this.inside = free && w.off < 1 && ship.vel.dot(this.tan[w.i]) > 20;
    if (this.inside) {
      if (this.flow < 1) this.flow = Math.min(1, this.flow + dt / HOLD);
      else if (w.off < CORE) this.flow = Math.min(2, this.flow + dt / RISE);
      else this.flow = Math.max(1, this.flow - (dt * (w.off - CORE)) / (1 - CORE));
      const speed = ship.vel.length();
      ship.vel.lerp(_b.copy(this.tan[w.i]).multiplyScalar(speed), dampFactor(PULL * this.flow, dt)).setLength(speed);
      if (!was) evs.push('in');
      if (this.flow === 2 && !this.wasFull) {
        this.wasFull = true;
        evs.push('full');
      }
    } else {
      this.flow = Math.max(0, this.flow - dt / LOSE);
      if (was) evs.push('out');
    }
    if (this.flow < 1.5) this.wasFull = false;
    this.away = w.d > 650 ? this.away + dt : 0;
    return evs;
  }

  /** You have been far from it for a while: it is time for a new one from where you are. */
  get lost(): boolean {
    return this.away > 4;
  }

  /** How much faster the ship is in it now. */
  carry(): { cruise: number; boost: number } {
    return { cruise: 1 + CARRY.cruise * this.flow, boost: 1 + CARRY.boost * this.flow };
  }

  /** What is seen of it (drawing only). */
  draw(dt: number): void {
    if (!this.skin) return;
    const { uTime, uGlow, uColor } = this.skin.material.uniforms;
    uTime.value = this.time;
    // from inside, the skin all round you is close: less of it, so that you see out; and it turns to gold
    uGlow.value += ((this.inside ? 0.75 : 1.25) - uGlow.value) * Math.min(1, dt * 3);
    const k = clamp(this.flow - 1, 0, 1) * 2;
    if (k < 1) uColor.value.lerpColors(BLUE, MINT, k);
    else uColor.value.lerpColors(MINT, GOLD, k - 1);
    const { pts, tan, r } = this;
    this.moteAt.forEach((m, k) => {
      const n = pts.length - 2;
      m.at = (m.at + (dt * 330 * m.v) / STEP) % n;
      const i = Math.floor(m.at);
      const f = m.at - i;
      const x = _a.crossVectors(tan[i], UP).normalize();
      _s.copy(pts[i]).lerp(pts[i + 1], f).addScaledVector(x, m.x * r[i]);
      const y = _b.crossVectors(x, tan[i]).normalize();
      _s.addScaledVector(y, m.y * r[i]);
      _q.setFromUnitVectors(AHEAD, tan[i]);
      this.motes.setMatrixAt(k, _m.compose(_s, _q, _b.set(0.5, 0.5, 11)));
    });
    this.motes.instanceMatrix.needsUpdate = true;
  }

  view() {
    return {
      to: this.to,
      length: this.length,
      flow: this.flow,
      inside: this.inside,
      pts: this.pts.map((p) => p.toArray()),
      r: this.r,
      sun: Math.min(...this.pts.map((p) => p.length())),
    };
  }
}
