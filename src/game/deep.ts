import * as THREE from 'three';
import { basic, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import type { Surface } from './surface';

// The glimmer under Frost's ice. Now and then something large comes swimming under your feet, and
// all you see is its shadow and the warm light of its gills. It is short of breath, and the ice is
// too thick for it. It has heard you walk up there.
//
// It asks for one thing: follow its light to where the ice is thinnest, and land on that ice as hard
// as you can. How hard is only a matter of how fast you come down: hops do a little, a long fall from
// the jetpack or a geyser does a lot, and most of all right over its light. Three holes, each with
// thicker ice than the last, and as long as its breath lasts. It breathes out warm air, so you get
// yours back too. Nobody is hurt if it does not work out: it turns back, and tries again later.
//
// Everything that shows through the ice is one sheet laid over the ground (`Drape`) with its own
// shader, so it looks the same on low graphics.

/** Metres a second: slower than you run, faster than you walk. */
const SWIM = 7;
/** How far out from the middle of a breathing place a landing counts, and how near its light is "right over it". */
export const REACH = 4.6;
export const NEAR = 1.7;
/** Seconds of breath at each place: it gets shorter of it. */
const BREATH = [28, 25, 21];
/** How thick the ice is at each place. */
export const THICK = [1, 1.45, 2.05];
/** Its light goes round this far from the middle, and this fast (radians a second). */
const RING = 2.3;
const TURN = 0.55;
const UP = 3.8;
const LEAP = { half: 14, high: 9.5, secs: 3.6 };
const LEN = 12.6;

/** How much of the ice (thickness 1) a landing at v metres a second breaks. */
export const blow = (v: number): number => Math.pow(THREE.MathUtils.clamp((v - 6) / 26, 0, 1), 1.5);

export type DeepEvent =
  | { kind: 'comes' | 'waits' | 'gasp' | 'back' | 'last' | 'leap' | 'splash'; dist: number }
  | { kind: 'hit'; power: number; near: boolean }
  | { kind: 'open'; n: number; one: boolean; at: THREE.Vector3 };

export interface DeepSees {
  pos: THREE.Vector3;
  /** On foot or on the board. */
  foot: boolean;
  busy: boolean;
  ship: THREE.Vector3;
  /** Which way the player looks (along the ground). */
  look: THREE.Vector3;
  /** Its breath lasts this many times as long (the "Extra time" setting). */
  slow: number;
}

const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();

const vert = /* glsl */ `
  attribute vec2 flat2;
  varying vec2 vP;
  void main() {
    vP = flat2;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }
`;
const head = /* glsl */ `
  varying vec2 vP;
  uniform float uTime;
  uniform float uShow;
  float h1(float n) { return fract(sin(n * 91.7) * 43758.5); }
`;
const tail = /* glsl */ `
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
`;
/** Clear ice round it, its shadow, and the light of its gills. x across, y along its way. */
const swimFrag = /* glsl */ `
  ${head}
  uniform float uLife;
  void main() {
    vec2 p = vP;
    float a = atan(p.y, p.x);
    float r = length(p / vec2(5.6, 8.2)) + sin(a * 5.0 + uTime * 0.6) * 0.025 + sin(a * 9.0 - uTime * 0.4) * 0.018;
    float window = 1.0 - smoothstep(0.5, 1.0, r);
    vec3 col = mix(vec3(0.02, 0.17, 0.36), vec3(0.25, 0.68, 0.92), smoothstep(0.0, 1.0, r));
    // faint veins in the ice
    float vein = abs(sin(p.x * 1.3 + sin(p.y * 0.9) * 1.6)) * abs(sin(p.y * 0.8 + sin(p.x * 0.7) * 2.0));
    col += vec3(0.5, 0.8, 0.95) * smoothstep(0.93, 1.0, vein) * 0.25;
    // the shadow: a broad head, a body, and a tail that swings
    float s = 4.6 - p.y;
    float sway = sin(p.y * 0.62 + uTime * 3.2) * 0.75 * smoothstep(3.5, 12.0, s);
    float x = abs(p.x - sway);
    float w = s < 0.0 ? -1.0 : s < 3.6 ? 1.95 * sqrt(max(0.0, 1.0 - pow((s - 2.0) / 2.05, 2.0))) : 0.0;
    w = max(w, s > 2.0 ? 1.4 * smoothstep(12.2, 5.0, s) : 0.0);
    float body = smoothstep(0.35, -0.25, x - w);
    col = mix(col, vec3(0.01, 0.06, 0.16), body * 0.86);
    // its gills glow, brighter with every beat
    float beat = 0.62 + 0.38 * sin(uTime * mix(9.0, 3.0, uLife));
    vec2 g = vec2(abs(p.x) - 2.15, p.y - 1.9);
    float glow = exp(-dot(g, g) * 0.42);
    float halo = exp(-(p.x * p.x * 0.09 + (p.y - 1.9) * (p.y - 1.9) * 0.09));
    vec3 warm = mix(vec3(1.6, 0.22, 0.3), vec3(1.9, 0.78, 0.2), uLife);
    col = mix(col, warm * vec3(0.9, 0.55, 0.55), clamp(halo * 0.55 * beat, 0.0, 1.0));
    col = mix(col, warm * 1.35, clamp(glow * 1.25 * beat, 0.0, 1.0));
    gl_FragColor = vec4(col, window * uShow * 0.95);
    ${tail}
  }
`;
/** The breathing place: a rim of light, cracks that grow, and the open water. */
const spotFrag = /* glsl */ `
  ${head}
  uniform float uCrack;
  uniform float uOpen;
  uniform float uR;
  void main() {
    float r = length(vP);
    float a = atan(vP.y, vP.x);
    float rim = 1.0 - smoothstep(0.05, 0.2, abs(r - uR + 0.12));
    float dash = smoothstep(-0.2, 0.2, sin(a * 14.0 + uTime * 0.7));
    float line = rim * mix(0.35, 1.0, dash);
    float inside = 1.0 - smoothstep(uR - 0.1, uR, r);
    // cracks run out from the middle, each its own way
    float crack = 0.0;
    for (int i = 0; i < 11; i++) {
      float k = float(i);
      float to = (k + h1(k)) / 11.0 * 6.2832 - 3.1416;
      float d = a - to - 0.22 * sin(r * 2.3 + k * 1.7) - 0.1 * sin(r * 6.1 + k);
      d = abs(atan(sin(d), cos(d))) * r;
      float far = uCrack * uR * (0.72 + 0.4 * h1(k + 7.0));
      crack = max(crack, (1.0 - smoothstep(0.03, 0.11, d)) * (1.0 - smoothstep(far - 0.3, far, r)));
    }
    for (int j = 1; j < 4; j++) {
      float q = float(j) * uR * 0.27;
      float d = abs(r - q - 0.22 * sin(a * 5.0 + float(j) * 2.0));
      crack = max(crack, (1.0 - smoothstep(0.03, 0.1, d)) * step(q * 1.15, uCrack * uR) * step(0.0, sin(a * 3.0 + float(j))));
    }
    vec3 col = mix(vec3(1.0, 0.86, 0.5), vec3(1.0), crack);
    float al = max(line * (1.0 - uOpen), crack * inside * (1.0 - uOpen));
    // open water with a ragged, bright edge
    float hole = uR * 0.82 * uOpen + 0.18 * sin(a * 7.0) * uOpen + 0.12 * sin(a * 13.0 + 1.0) * uOpen;
    float water = (1.0 - smoothstep(hole - 0.08, hole, r)) * step(0.01, uOpen);
    float edge = (1.0 - smoothstep(0.1, 0.32, abs(r - hole))) * step(0.01, uOpen);
    vec3 wet = mix(vec3(0.02, 0.2, 0.4), vec3(0.2, 0.6, 0.85), 0.3 + 0.16 * sin(r * 4.0 - uTime * 4.0 + sin(a * 3.0) * 0.8) + 0.1 * sin(a * 6.0 + r * 3.0 + uTime));
    col = mix(col, wet, water);
    col = mix(col, vec3(0.93, 0.99, 1.0), edge);
    al = max(al, max(water, edge));
    gl_FragColor = vec4(col, al * uShow);
    ${tail}
  }
`;

/** A round sheet that lies on the ground wherever it is put. */
class Drape {
  readonly mesh: THREE.Mesh;
  readonly u: Record<string, THREE.IUniform>;
  private readonly at: { x: number; z: number }[] = [];
  private readonly pos: THREE.BufferAttribute;

  constructor(private readonly surf: Surface, wide: number, long: number, frag: string, uniforms: Record<string, number>, order: number) {
    const RINGS = 9;
    const SEG = 28;
    const idx: number[] = [];
    const flat: number[] = [];
    for (let i = 0; i <= RINGS; i++)
      for (let k = 0; k < SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        const x = Math.cos(a) * (i / RINGS) * wide;
        const z = Math.sin(a) * (i / RINGS) * long;
        this.at.push({ x, z });
        flat.push(x, z);
        if (i === RINGS) continue;
        const q = i * SEG + k;
        const n = i * SEG + ((k + 1) % SEG);
        idx.push(q, n, q + SEG, n, n + SEG, q + SEG);
      }
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(this.at.length * 3), 3);
    g.setAttribute('position', this.pos);
    g.setAttribute('flat2', new THREE.Float32BufferAttribute(flat, 2));
    g.setIndex(idx);
    this.u = { uTime: { value: 0 }, uShow: { value: 0 } };
    for (const [k, v] of Object.entries(uniforms)) this.u[k] = { value: v };
    const mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
    surf.scene.add(this.mesh);
  }

  /** Lays it round direction d, with its long way along f. */
  lay(d: THREE.Vector3, f: THREE.Vector3): void {
    const g = this.surf.globe;
    const side = _a.crossVectors(d, f).normalize();
    const t = _b;
    const e = _c;
    this.at.forEach((q, i) => {
      const r = Math.hypot(q.x, q.z);
      if (r < 1e-6) e.copy(d);
      else g.step(d, t.copy(side).multiplyScalar(q.x / r).addScaledVector(f, q.z / r), r, e);
      const h = g.r + g.heightAt(e) + 0.09;
      this.pos.setXYZ(i, g.c.x + e.x * h, g.c.y + e.y * h, g.c.z + e.z * h);
    });
    this.pos.needsUpdate = true;
  }
}

/** One place on its back: where, which way it points, and which way is up. */
interface Bone {
  p: THREE.Vector3;
  f: THREE.Vector3;
  u: THREE.Vector3;
}
const bone = (): Bone => ({ p: new THREE.Vector3(), f: new THREE.Vector3(), u: new THREE.Vector3() });

/** The body, from the nose (0) to the tip of the tail: half its width, its height over the spine, and under it. */
const SHAPE = [
  [0, 0.05, 0.04, 0.04],
  [0.2, 0.85, 0.36, 0.34],
  [0.7, 1.45, 0.68, 0.56],
  [1.5, 1.86, 0.93, 0.72],
  [2.4, 1.86, 1.02, 0.78],
  [3.3, 1.5, 0.98, 0.8],
  [4.2, 1.24, 0.96, 0.88],
  [5.4, 1.38, 1.06, 1],
  [6.8, 1.24, 0.98, 0.9],
  [8.2, 0.8, 0.74, 0.58],
  [10, 0.4, 0.46, 0.32],
  [11.6, 0.16, 0.2, 0.14],
  [LEN, 0.02, 0.02, 0.02],
];
const shape = (s: number, k: number): number => {
  let i = 0;
  while (i < SHAPE.length - 2 && SHAPE[i + 1][0] < s) i++;
  const u = clamp((s - SHAPE[i][0]) / (SHAPE[i + 1][0] - SHAPE[i][0]), 0, 1);
  // rounded where the nose begins, soft in between
  const e = i === 0 ? Math.sqrt(u) : u;
  return lerp(SHAPE[i][k], SHAPE[i + 1][k], e);
};
const RINGS = 34;
const SEGS = 18;
const FIN = 14;

/** The light of its gills (its own material: it beats). */
let gillMat: THREE.MeshStandardMaterial | null = null;

export class Deep {
  readonly group = new THREE.Group();
  state: 'away' | 'swim' | 'wait' | 'up' | 'last' | 'leap' | 'going' = 'away';
  /** Seconds until it comes (while away). */
  wait = 45;
  /** The breathing places of this visit, which one it is at, and how much ice is left there. */
  readonly way: THREE.Vector3[] = [];
  leg = 0;
  ice = 1;
  /** Breath left (seconds). */
  breath = BREATH[0];
  /** Landings on this ice so far. */
  hits = 0;
  /** Places with thin ice enough (directions). */
  readonly places: THREE.Vector3[] = [];
  /** Where it is (a direction), and where it is heading (a tangent). */
  readonly d = new THREE.Vector3(0, 1, 0);
  readonly f = new THREE.Vector3(1, 0, 0);
  /** 0..1: the northern lights it leaves in the sky. */
  blaze = 0;
  private blazeFor = 0;
  /** 0..1: how much the view should tilt up at it. */
  overhead = 0;
  private t = 0;
  private a = 0;
  private gasp = 0;
  private show = 0;
  private open = 0;
  private wet = 0;
  private readonly spot = new THREE.Vector3();
  private readonly sheet: Drape;
  private readonly mark: Drape;
  private readonly shaft: THREE.Mesh;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly skin: THREE.BufferGeometry;
  private readonly fin: THREE.BufferGeometry;
  private readonly head = new THREE.Group();
  private readonly arms: { g: THREE.Group; s: number; side: number }[] = [];
  private readonly gills: THREE.Group[] = [];
  private readonly bones: Bone[] = [];

  constructor(private readonly surf: Surface) {
    this.findPlaces();
    this.sheet = new Drape(surf, 5.8, 8.4, swimFrag, { uLife: 1 }, 2);
    this.mark = new Drape(surf, REACH + 0.9, REACH + 0.9, spotFrag, { uCrack: 0, uOpen: 0, uR: REACH }, 3);
    // a shaft of its light over the place, so you find it over the next rise
    const cone = new THREE.CylinderGeometry(REACH * 1.15, REACH * 0.8, 15, 24, 1, true).translate(0, 7.5, 0);
    const c = new Float32Array(cone.getAttribute('position').count * 3);
    for (let i = 0; i < c.length / 3; i++) c.fill(1 - cone.getAttribute('position').getY(i) / 15, i * 3, i * 3 + 3);
    cone.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.shaft = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffb070, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    this.shaft.visible = false;
    surf.scene.add(this.shaft);
    for (let i = 0; i <= RINGS; i++) this.bones.push(bone());
    ({ skin: this.skin, fin: this.fin } = this.build());
    this.group.visible = false;
    this.group.name = 'deep';
    surf.scene.add(this.group);
  }

  // ------------------------------------------------------------------ where the ice is thin

  private findPlaces(): void {
    const { surf } = this;
    const g = surf.globe;
    const pad = new THREE.Vector3(0, 1, 0);
    const found: { d: THREE.Vector3; rough: number }[] = [];
    const N = 1400;
    for (let i = 0; i < N; i++) {
      const y = 1 - (2 * (i + 0.5)) / N;
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      const d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      if (g.arc(d, pad) < 17 || !surf.isOpen(d, REACH + 1.2) || surf.occupied(d, REACH + 0.6)) continue;
      if (surf.lap.gates.some((q) => g.arc(q.d, d) < REACH + 3)) continue;
      if (surf.fumaroles.some((q) => g.arc(g.up(q, _a), d) < REACH + 4)) continue;
      const u = g.towards(d, _a.set(0.3, 0.2, 1).normalize(), new THREE.Vector3());
      const v = new THREE.Vector3().crossVectors(d, u);
      let lo = 99;
      let hi = -99;
      for (let k = 0; k < 8; k++) {
        const b = (k / 8) * Math.PI * 2;
        const h = g.heightAt(g.step(d, _b.copy(u).multiplyScalar(Math.cos(b)).addScaledVector(v, Math.sin(b)), REACH, _c));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo < 3) found.push({ d, rough: hi - lo });
    }
    found.sort((x, y) => x.rough - y.rough);
    for (const q of found) if (!this.places.some((o) => g.arc(o, q.d) < 15)) this.places.push(q.d);
  }

  /** Three places from here on, each a run away from the one before. Empty when there is none near. */
  plan(p: THREE.Vector3, ship: THREE.Vector3): THREE.Vector3[] {
    const g = this.surf.globe;
    const me = g.up(p, new THREE.Vector3());
    const sh = g.up(ship, new THREE.Vector3());
    const out: THREE.Vector3[] = [];
    let at = me;
    for (const [lo, best, hi] of [[14, 30, 58], [34, 50, 85], [34, 50, 95]]) {
      let pick: THREE.Vector3 | null = null;
      let least = 1e9;
      for (const q of this.places) {
        const d = g.arc(at, q);
        if (d < lo || d > hi || g.arc(sh, q) < REACH + 5 || out.some((o) => g.arc(o, q) < 30)) continue;
        const cost = Math.abs(d - best);
        if (cost < least) ((least = cost), (pick = q));
      }
      if (!pick) return [];
      out.push(pick);
      at = pick;
    }
    return out;
  }

  // ------------------------------------------------------------------ living

  /** Comes now, if there is thin ice within reach of p. */
  come(p: THREE.Vector3, ship: THREE.Vector3): boolean {
    const way = this.plan(p, ship);
    if (!way.length) return false;
    const g = this.surf.globe;
    this.way.splice(0, 9, ...way);
    this.leg = 0;
    this.state = 'swim';
    this.show = 0;
    // from behind you, and right under your feet
    const me = g.up(p, _a).clone();
    g.step(me, g.towards(me, way[0], _b).clone().negate(), 26, this.d);
    this.head2(way[0]);
    this.freeze(0);
    return true;
  }

  private freeze(leg: number): void {
    this.leg = leg;
    this.spot.copy(this.way[leg]);
    this.ice = THICK[leg];
    this.hits = 0;
    this.gasp = 0;
  }

  private head2(to: THREE.Vector3): void {
    this.surf.globe.towards(this.d, to, this.f);
  }

  leave(): void {
    if (this.state === 'away') return;
    if (this.state === 'going') return;
    this.state = 'going';
    this.t = 0;
  }

  /** Where its light is (a world point on the ice). */
  light(out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.surf.globe;
    g.step(this.d, this.f, 1.9, out);
    return out.multiplyScalar(g.r + g.heightAt(out)).add(g.c);
  }

  /** The middle of the breathing place it is making for (a world point). */
  mid(out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.surf.globe;
    return out.copy(this.spot).multiplyScalar(g.r + g.heightAt(this.spot)).add(g.c);
  }

  /** Somebody has come down at p, at v metres a second. */
  hit(p: THREE.Vector3, v: number): DeepEvent[] {
    if (this.state !== 'wait') return [];
    const s = this.surf;
    if (s.globe.arc(s.globe.up(p, _a), this.spot) > REACH) return [];
    const near = s.ground(p, this.light(new THREE.Vector3())) < NEAR;
    const power = blow(v) * (near ? 1.5 : 1);
    if (power < 0.02) return [];
    this.ice -= power;
    this.hits++;
    const at = new THREE.Vector3();
    for (let i = 0; i < 6 + power * 26; i++) {
      s.lift(p, 0.2, at);
      s.fx.emit(at, _b.set((Math.random() - 0.5) * 7, 2 + Math.random() * 6 * (0.4 + power), (Math.random() - 0.5) * 7), i % 3 ? 0xe8fbff : near ? 0xffc88a : 0x9fe6ff, 0.6, 0.9, { g: 12 });
    }
    const evs: DeepEvent[] = [{ kind: 'hit', power, near }];
    if (this.ice <= 0.001) {
      this.state = 'up';
      this.t = 0;
      this.open = 0.01;
      this.wet = 0;
      this.d.copy(this.spot);
      const c = this.mid(new THREE.Vector3());
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * 7;
        s.fx.emit(s.lift(c, 0.3, at), _b.set(Math.cos(a) * 6 * Math.random(), 5 + Math.random() * 9, Math.sin(a) * 6 * Math.random()), i % 2 ? 0xffffff : 0x9fe6ff, 1.1, 1.3, { g: 13, grow: 0.4 });
      }
      evs.push({ kind: 'open', n: this.leg + 1, one: this.hits === 1, at: c });
    }
    return evs;
  }

  /** Keeps you out of its way while its head is up. */
  nudge(p: THREE.Vector3, dt: number): void {
    if (this.state !== 'up') return;
    const g = this.surf.globe;
    const d = g.up(p, new THREE.Vector3());
    const r = g.arc(d, this.spot);
    if (r > 3.6 || r < 1e-3) return;
    const alt = g.alt(p);
    g.step(d, g.towards(d, this.spot, new THREE.Vector3()).negate(), Math.min(3.6 - r, 9 * dt), d);
    p.copy(g.c).addScaledVector(d, g.r + alt);
  }

  update(dt: number, time: number, see: DeepSees): DeepEvent[] {
    const evs: DeepEvent[] = [];
    const g = this.surf.globe;
    if (dt <= 0) return evs;
    this.blazeFor -= dt;
    this.blaze += ((this.blazeFor > 0 ? 1 : 0) - this.blaze) * Math.min(1, dt * (this.blazeFor > 0 ? 0.7 : 0.15));
    this.surf.blaze(this.blaze);
    this.overhead = 0;
    this.closeUp(dt, time);
    if (this.state === 'away') {
      if (!see.busy && see.foot) this.wait -= dt;
      if (this.wait <= 0) {
        if (this.come(see.pos, see.ship)) evs.push({ kind: 'comes', dist: 20 });
        else this.wait = 6;
      }
      return evs;
    }
    this.t += dt;
    const dist = (): number => this.surf.ground(see.pos, this.light(_c));
    if ((see.busy || !see.foot) && this.state !== 'going' && this.state !== 'leap') this.leave();
    const under = this.state === 'swim' || this.state === 'wait' || (this.state === 'last' && this.t > 0.6);
    this.show += ((under ? 1 : 0) - this.show) * Math.min(1, dt * 2.4);
    let life = 1;
    if (this.state === 'swim') {
      const left = g.arc(this.d, this.spot);
      // it waits for nobody, but it does not hurry off either
      const v = this.leg === 0 && g.arc(this.d, g.up(see.pos, _a)) > 14 ? 9 : SWIM;
      this.swim(this.spot, Math.min(v * dt, left), dt);
      this.bubbles(dt, 9);
      if (left < RING) {
        this.state = 'wait';
        this.t = 0;
        this.breath = BREATH[this.leg] * see.slow;
        this.a = 0;
        evs.push({ kind: 'waits', dist: dist() });
      }
    } else if (this.state === 'wait') {
      this.breath -= dt;
      life = clamp(this.breath / 14, 0, 1);
      // round and round under the thin ice: its light stays inside the rim
      this.a += TURN * dt;
      const u = g.towards(this.spot, _a.set(0.3, 0.2, 1).normalize(), new THREE.Vector3());
      const w = new THREE.Vector3().crossVectors(this.spot, u);
      const ring = (a: number): THREE.Vector3 => g.step(this.spot, _b.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)), RING, new THREE.Vector3());
      // (its light sits a little ahead of its middle, and it is the light that goes round)
      const at = ring(this.a);
      const go = g.towards(at, ring(this.a + 0.3), new THREE.Vector3());
      const mid = g.step(at, go, -1.9, new THREE.Vector3());
      const k = Math.min(1, dt * 2.2 + (this.t > 2 ? 1 : 0));
      this.d.lerp(mid, k).normalize();
      this.f.lerp(go, k);
      this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
      this.bubbles(dt, 16);
      this.gasp -= dt;
      if (this.gasp <= 0) {
        this.gasp = lerp(1.1, 3.2, life);
        evs.push({ kind: 'gasp', dist: dist() });
      }
      if (this.breath <= 0) {
        evs.push({ kind: 'back', dist: dist() });
        this.leave();
      }
    } else if (this.state === 'up') {
      this.open = Math.min(1, this.open + dt * 5);
      if (this.t > 0.9 && this.t < 2.4) {
        // out with the old air: warm, and a lot of it
        const b = this.bones[0];
        for (let i = 0; i < 2; i++) this.surf.fx.emit(_a.copy(b.p).addScaledVector(b.u, 0.8), _b.set((Math.random() - 0.5) * 3, 4 + Math.random() * 4, (Math.random() - 0.5) * 3), i ? 0xffffff : 0xffe2c8, 1.5, 1.6, { grow: 1.8, drag: 0.6 });
      }
      this.poseUp(time, see.pos);
      if (this.t > UP) {
        this.group.visible = false;
        this.t = 0;
        if (this.leg < 2) {
          this.d.copy(this.spot);
          this.freezeOver();
          this.freeze(this.leg + 1);
          this.head2(this.spot);
          this.state = 'swim';
        } else {
          this.freezeOver();
          this.state = 'last';
          evs.push({ kind: 'last', dist: 0 });
        }
      }
    } else if (this.state === 'last') {
      // round to where you are looking, and down to take a run-up
      const me = g.up(see.pos, new THREE.Vector3());
      const ahead = g.step(me, see.look, 12, new THREE.Vector3());
      this.swim(ahead, Math.min(9 * dt, g.arc(this.d, ahead)), dt);
      if (this.t > 2.6) {
        const look = g.towards(ahead, me, _a).clone();
        const across = new THREE.Vector3().crossVectors(ahead, look).normalize();
        g.step(ahead, across, -LEAP.half, this.from);
        g.step(ahead, across, LEAP.half, this.to);
        this.state = 'leap';
        this.t = 0;
        this.spray(this.from, 60);
        evs.push({ kind: 'leap', dist: 12 });
      }
    } else if (this.state === 'leap') {
      const k = this.t / LEAP.secs;
      this.overhead = smooth(k, 0, 0.2) * (1 - smooth(k, 0.85, 1.1)) * 0.42;
      this.poseLeap(time, lerp(-LEAP.half, LEAP.half + LEN * 1.05, k));
      // it trails light
      const b = this.bones[Math.floor(Math.random() * RINGS)];
      if (Math.random() < dt * 60) this.surf.fx.emit(b.p, _b.set((Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2), [0x9ff0c8, 0xff9fd0, 0xffe47a, 0x9fe6ff][Math.floor(Math.random() * 4)], 0.8, 2.2, { drag: 0.6, g: 1 });
      const down = (LEAP.half * 2) / (LEAP.half * 2 + LEN * 1.05);
      if (k >= down && k - dt / LEAP.secs < down) {
        this.spray(this.to, 70);
        this.blazeFor = 150;
        evs.push({ kind: 'splash', dist: 12 });
      }
      if (k >= 1) this.gone(210);
    } else {
      // home again, deeper and deeper
      g.step(this.d, this.f, SWIM * dt, this.d);
      this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
      this.group.visible = false;
      if (this.t > 2.5) this.gone(80);
    }
    this.sheet.mesh.visible = this.show > 0.01;
    if (this.sheet.mesh.visible) {
      this.sheet.u.uTime.value = time;
      this.sheet.u.uShow.value = this.show;
      this.sheet.u.uLife.value = life;
      this.sheet.lay(this.d, this.f);
    }
    return evs;
  }

  private gone(wait: number): void {
    this.state = 'away';
    this.wait = wait + Math.random() * 40;
    this.group.visible = false;
    this.show = 0;
    this.sheet.mesh.visible = false;
  }

  /** On towards `to`, turning as it goes. */
  private swim(to: THREE.Vector3, m: number, dt: number): void {
    const g = this.surf.globe;
    if (m <= 1e-4) return;
    const t = g.towards(this.d, to, new THREE.Vector3());
    this.f.lerp(t, Math.min(1, dt * 3));
    this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
    g.step(this.d, t, m, this.d);
    this.f.addScaledVector(this.d, -this.f.dot(this.d)).normalize();
  }

  private bubbles(dt: number, n: number): void {
    if (Math.random() > dt * n) return;
    const at = this.light(new THREE.Vector3());
    this.surf.fx.emit(this.surf.lift(at, 0.2, at), _b.set((Math.random() - 0.5) * 3.4, 1.4 + Math.random(), (Math.random() - 0.5) * 3.4), Math.random() < 0.5 ? 0xffd0a0 : 0xffffff, 0.7, 1.4, { drag: 0.4, grow: 0.4 });
  }

  private spray(d: THREE.Vector3, n: number): void {
    const g = this.surf.globe;
    const at = d.clone().multiplyScalar(g.r + g.heightAt(d) + 0.3).add(g.c);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 7;
      this.surf.fx.emit(at, _b.set(Math.cos(a) * 5 * Math.random(), 4 + Math.random() * 10, Math.sin(a) * 5 * Math.random()), i % 2 ? 0xffffff : 0x9fe6ff, 1.3, 1.5, { g: 12, grow: 0.6 });
    }
  }

  /** The hole it leaves behind: the ice grows back over it. */
  private freezeOver(): void {
    this.wet = 2.2;
  }

  /** The mark on the breathing place, its shaft of light, and the hole. */
  private closeUp(dt: number, time: number): void {
    const m = this.mark;
    if (this.wet > 0) {
      this.wet -= dt;
      this.open = clamp(this.wet / 2.2, 0, 1);
      m.u.uTime.value = time;
      m.u.uOpen.value = this.open;
      if (this.wet > 0) return;
      m.u.uShow.value = 0;
    }
    const on = this.state === 'swim' || this.state === 'wait' || this.state === 'up';
    const want = on ? 1 : 0;
    m.u.uShow.value += (want - m.u.uShow.value) * Math.min(1, dt * 3);
    m.mesh.visible = m.u.uShow.value > 0.01;
    const mat = this.shaft.material as THREE.MeshBasicMaterial;
    const glow = this.state === 'swim' || this.state === 'wait' ? 0.3 + 0.08 * Math.sin(time * 3) : 0;
    mat.opacity += (glow - mat.opacity) * Math.min(1, dt * 3);
    this.shaft.visible = mat.opacity > 0.01;
    if (!m.mesh.visible) return;
    m.u.uTime.value = time;
    m.u.uOpen.value = this.state === 'up' ? this.open : 0;
    m.u.uCrack.value = clamp(1 - this.ice / THICK[this.leg], 0, 1) * 1.05;
    m.lay(this.spot, this.surf.globe.towards(this.spot, _a.set(0.3, 0.2, 1).normalize(), new THREE.Vector3()));
    this.mid(this.shaft.position);
    this.shaft.quaternion.setFromUnitVectors(_a.set(0, 1, 0), this.spot);
  }

  // ------------------------------------------------------------------ its body

  /** Head and shoulders up through the hole, looking at you. */
  private poseUp(time: number, you: THREE.Vector3): void {
    const g = this.surf.globe;
    const t = this.t;
    const rise = smooth(t, 0, 0.7) * (1 - smooth(t, UP - 0.8, UP));
    const u = this.spot;
    const f = g.towards(u, g.up(you, _a), new THREE.Vector3());
    // a nod for thanks
    const nod = t > 2.3 && t < 3.2 ? Math.sin(((t - 2.3) / 0.9) * Math.PI) * 0.35 : 0;
    const look = -0.08 + Math.sin(time * 1.6) * 0.05 - nod;
    // the spine: out along the nose, then bending straight down
    const top = this.mid(new THREE.Vector3()).addScaledVector(u, lerp(-4.5, 2.7, rise) + Math.sin(time * 2.1) * 0.12).addScaledVector(f, 1.7);
    let last = 0;
    const p = top.clone();
    this.bones.forEach((b, i) => {
      const s = (i / RINGS) * LEN;
      const a = lerp(look, Math.PI / 2 + 0.12, smooth(s, 1.8, 5.4));
      b.f.copy(f).multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a));
      b.u.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(f, -Math.sin(a));
      p.addScaledVector(b.f, -(s - last));
      last = s;
      b.p.copy(p);
    });
    this.dress(time);
  }

  /** Right out of the water, nose at x metres along the leap (0 is the top). */
  private poseLeap(time: number, x: number): void {
    const g = this.surf.globe;
    const L = LEAP.half;
    const mid = this.from.clone().add(this.to).normalize();
    const along = g.towards(mid, this.to, new THREE.Vector3());
    const base = (d: THREE.Vector3): number => g.r + g.heightAt(d);
    const h0 = base(this.from);
    const h1 = base(this.to);
    const at = (q: number, out: THREE.Vector3): THREE.Vector3 => {
      const d = g.step(mid, along, q, out);
      const k = clamp((q + L) / (2 * L), 0, 1);
      const over = LEAP.high * (1 - (q / L) * (q / L));
      return d.multiplyScalar(lerp(h0, h1, k) + over - 0.4).add(g.c);
    };
    const n = new THREE.Vector3();
    this.bones.forEach((b, i) => {
      const s = (i / RINGS) * LEN;
      const q = x - s;
      at(q, b.p);
      at(q + 0.2, n);
      b.f.subVectors(n, b.p).normalize();
      const up = g.up(b.p, n);
      b.u.copy(up).addScaledVector(b.f, -up.dot(b.f)).normalize();
      // and the tail swings
      _a.crossVectors(b.u, b.f);
      b.p.addScaledVector(_a, Math.sin(time * 4 - s * 0.5) * 0.5 * smooth(s, 4, LEN));
    });
    this.dress(time);
  }

  /** Pulls the skin over the bones, and puts the head, arms, and gills where they belong. */
  private dress(time: number): void {
    this.group.visible = true;
    const pos = this.skin.getAttribute('position') as THREE.BufferAttribute;
    const fin = this.fin.getAttribute('position') as THREE.BufferAttribute;
    const side = new THREE.Vector3();
    let v = 0;
    this.bones.forEach((b, i) => {
      const s = (i / RINGS) * LEN;
      side.crossVectors(b.u, b.f);
      const w = shape(s, 1);
      const hi = shape(s, 2);
      const lo = shape(s, 3);
      for (let k = 0; k <= SEGS; k++) {
        const a = (k / SEGS) * Math.PI * 2;
        const y = Math.sin(a);
        _a.copy(b.p).addScaledVector(side, Math.cos(a) * w).addScaledVector(b.u, y > 0 ? y * hi : y * lo);
        pos.setXYZ(v++, _a.x, _a.y, _a.z);
      }
    });
    v = 0;
    for (let i = 0; i <= FIN; i++) {
      const s = lerp(4.6, LEN - 0.05, i / FIN);
      const b = this.bones[Math.min(RINGS, Math.round((s / LEN) * RINGS))];
      const tall = 1.05 * smooth(s, 4.6, 8.6) * (1 - smooth(s, 10.8, LEN)) + 0.02;
      const wave = 1 + Math.sin(time * 5 - s * 1.4) * 0.12;
      for (const y of [shape(s, 2) * 0.8, shape(s, 2) + tall * wave, -shape(s, 3) * 0.8, -shape(s, 3) - tall * 0.7 * smooth(s, 7, 9) * wave]) {
        _a.copy(b.p).addScaledVector(b.u, y);
        fin.setXYZ(v++, _a.x, _a.y, _a.z);
      }
    }
    pos.needsUpdate = fin.needsUpdate = true;
    this.skin.computeVertexNormals();
    this.fin.computeVertexNormals();
    this.hang(this.head, 2);
    for (const a of this.arms) {
      this.hang(a.g, a.s);
      a.g.rotateZ(-a.side * (0.3 + Math.sin(time * 4 + a.s) * 0.22));
    }
    this.gills.forEach((q, i) => (q.rotation.y = (i < 3 ? 1 : -1) * Math.sin(time * 2.4 + i * 0.7) * 0.14));
    gillMat!.emissiveIntensity = 0.75 + 0.35 * Math.sin(time * 3);
  }

  private hang(o: THREE.Object3D, s: number): void {
    const b = this.bones[Math.round((s / LEN) * RINGS)];
    _a.crossVectors(b.u, b.f);
    o.position.copy(b.p);
    o.quaternion.setFromRotationMatrix(_m.makeBasis(_a, b.u, b.f));
  }

  private build(): { skin: THREE.BufferGeometry; fin: THREE.BufferGeometry } {
    const col: number[] = [];
    const idx: number[] = [];
    const back = new THREE.Color(0x4f8fd8);
    const flank = new THREE.Color(0x8fd0f2);
    const belly = new THREE.Color(0xfdf0e2);
    const c = new THREE.Color();
    for (let i = 0; i <= RINGS; i++)
      for (let k = 0; k <= SEGS; k++) {
        const y = Math.sin((k / SEGS) * Math.PI * 2);
        if (y > 0.2) c.copy(flank).lerp(back, smooth(y, 0.2, 0.85));
        else c.copy(belly).lerp(flank, smooth(y, -0.45, 0.2));
        // freckles down its back
        if (y > 0.5 && (i * 7 + k * 5) % 11 === 0 && i > 5) c.lerp(belly, 0.55);
        col.push(c.r, c.g, c.b);
        if (i < RINGS && k < SEGS) {
          const q = i * (SEGS + 1) + k;
          idx.push(q, q + SEGS + 1, q + 1, q + 1, q + SEGS + 1, q + SEGS + 2);
        }
      }
    // the fin along its tail: a thin sheet that lets the light through
    const fc: number[] = [];
    const fi: number[] = [];
    const root = new THREE.Color(0x6ab4ea);
    const rim = new THREE.Color(0xffb8c8);
    for (let i = 0; i <= FIN; i++) {
      for (const q of [root, rim, root, rim]) fc.push(q.r, q.g, q.b);
      if (i === FIN) continue;
      const q = i * 4;
      fi.push(q, q + 1, q + 4, q + 1, q + 5, q + 4, q + 2, q + 6, q + 3, q + 3, q + 6, q + 7);
    }
    const sheet = (colours: number[], faces: number[]): THREE.BufferGeometry => {
      const x = new THREE.BufferGeometry();
      x.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(colours.length), 3));
      x.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      x.setIndex(faces);
      return x;
    };
    const g = sheet(col, idx);
    const f = sheet(fc, fi);
    const finMesh = new THREE.Mesh(f, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.82 }));
    finMesh.frustumCulled = false;
    finMesh.userData.ownGeo = true;
    this.group.add(finMesh);
    const skinMat = toon(0xffffff, { vertexColors: true, rough: 0.35 }).clone();
    skinMat.side = THREE.DoubleSide;
    const body = new THREE.Mesh(g, skinMat);
    body.castShadow = body.receiveShadow = true;
    body.frustumCulled = false;
    body.userData.ownMat = body.userData.ownGeo = true;
    this.group.add(body);

    // ---- the head (its own frame: z forward, 2 m behind the nose)
    gillMat ??= toon(0xff9a72, { emissive: 0xff6a3c, rough: 0.4 }).clone();
    const dark = toon(0x1b2350, { rough: 0.08 });
    const z = (s: number): number => 2 - s;
    for (const s of [-1, 1]) {
      const at = 1.05;
      const x = shape(at, 1) * 0.86;
      const y = shape(at, 2) * 0.58;
      const lid = mesh(sphereGeo(0.36, 16, 12), toon(0x8fd0f2, { rough: 0.4 }), s * x, y - 0.03, z(at) - 0.05);
      const eye = mesh(sphereGeo(0.29, 16, 12), dark, s * (x + 0.08), y + 0.03, z(at) + 0.12);
      const shine = mesh(sphereGeo(0.085, 8, 6), basic(0xffffff), s * (x + 0.2), y + 0.17, z(at) + 0.33);
      const blush = mesh(sphereGeo(0.3, 12, 8), toon(0xff9fb0, { rough: 0.8 }), s * (shape(1, 1) * 0.93), -0.12, z(0.85));
      blush.scale.set(0.35, 0.5, 0.9);
      this.head.add(lid, eye, shine, blush);
      // three gills on each side: a stalk with a fringe, and they glow
      for (let k = 0; k < 3; k++) {
        const gill = new THREE.Group();
        gill.position.set(s * 1.42, 0.55 - k * 0.38, z(3));
        const stalk = sharedGeo(`deepGill${k}`, () => {
          const len = [2.5, 2.7, 2.1][k];
          const rise = [1.5, 0.35, -0.6][k];
          const pts = [0, 0.33, 0.66, 1].map((u) => new THREE.Vector3(len * 0.8 * u, rise * u * (1.5 - 0.5 * u), -len * 0.55 * u * u));
          const curve = new THREE.CatmullRomCurve3(pts);
          const parts: THREE.BufferGeometry[] = [];
          const N = 11;
          for (let i = 0; i < N; i++) {
            const u = (i + 0.5) / N;
            const p = curve.getPoint(u);
            const t = curve.getTangent(u);
            const seg = new THREE.CylinderGeometry(lerp(0.17, 0.05, u + 0.5 / N), lerp(0.18, 0.06, u - 0.5 / N), (len * 1.15) / N, 7);
            seg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), t)).translate(p.x, p.y, p.z);
            parts.push(seg);
            for (const w of [-1, 1]) {
              const leaf = new THREE.SphereGeometry(1, 7, 5).scale(0.075, 0.42 * Math.sin(Math.PI * (0.25 + 0.7 * u)) + 0.08, 0.05).translate(0, 0.3, 0);
              leaf.rotateX(w * 1.15 - 0.2).rotateZ(-0.35).translate(p.x, p.y, p.z);
              parts.push(leaf);
            }
          }
          return merge(parts);
        });
        const m = mesh(stalk, gillMat);
        m.scale.x = s;
        m.userData.keep = true;
        gill.add(m);
        this.gills[(s < 0 ? 0 : 3) + k] = gill;
        this.head.add(gill);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff9a5a, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(5);
      halo.position.set(s * 2.4, 0.5, z(3.6));
      this.head.add(halo);
    }
    // a very wide smile
    const lip = sharedGeo('deepSmile', () => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16 - 0.5) * 2;
        // out along the edge of its head, from cheek to cheek
        let s = 0;
        const x = Math.abs(a) * 1.42;
        while (s < 1.4 && shape(s, 1) < x) s += 0.01;
        pts.push(new THREE.Vector3(a * 1.44, -0.14 + 0.22 * Math.pow(Math.abs(a), 3), z(s) + 0.03));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.045, 6);
    });
    this.head.add(mesh(lip, dark));
    this.group.add(this.head);

    // ---- four short legs with round toes
    const limb = toon(0x74b8ea, { rough: 0.4 });
    for (const [s, k] of [[4.8, 1], [7.4, 0.85]] as const)
      for (const side of [-1, 1]) {
        const g2 = new THREE.Group();
        const arm = mesh(sharedGeo('deepArm', () => new THREE.CapsuleGeometry(0.27, 1, 5, 10).rotateZ(1.15).translate(0.62, -0.3, 0)), limb, 1 * k, -0.45, 0);
        const paw = new THREE.Group();
        paw.add(arm);
        for (let t = -1; t <= 1; t++) paw.add(mesh(sphereGeo(0.17, 10, 8), toon(0xfdf0e2, { rough: 0.5 }), 1 * k + 1.2, -0.99 + 0.05 * Math.abs(t), t * 0.24));
        paw.scale.x = side;
        paw.traverse((o) => (o.userData.keep = true));
        g2.add(paw);
        this.arms.push({ g: g2, s, side });
        this.group.add(g2);
      }
    return { skin: g, fin: f };
  }

  /** Tests. */
  view(): Record<string, unknown> {
    const v = (q: THREE.Vector3): number[] => q.toArray();
    return { state: this.state, wait: this.wait, leg: this.leg, ice: this.ice, breath: this.breath, hits: this.hits, places: this.places.length, light: v(this.light(new THREE.Vector3())), mid: v(this.mid(new THREE.Vector3())), way: this.way.map((d) => v(d.clone().multiplyScalar(this.surf.globe.r + this.surf.globe.heightAt(d)).add(this.surf.globe.c))), blaze: this.blaze, body: this.group.visible, t: this.t };
  }
}

/** Joins small still parts into one shape. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  for (const p of parts) {
    const q = p.toNonIndexed();
    pos.push(...(q.getAttribute('position').array as Float32Array));
    nor.push(...(q.getAttribute('normal').array as Float32Array));
    p.dispose();
    q.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
