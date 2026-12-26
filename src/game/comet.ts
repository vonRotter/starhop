import * as THREE from 'three';
import { clamp, dampFactor } from '../core/math';
import { faceted, glowTexture, mesh, sharedGeo, toon } from '../core/palette';

// The comet: it goes round the sun on a long loop that passes near Pebble, Bloom and Frost, and you
// can fly with it. Its tail always points away from the sun, and the tail is a stream: inside it the
// ship turns its nose to the head by itself and is carried along, steering moves it sideways, and
// the throttle climbs. Ice comes down the tail in patterns with a way through. Behind the head it is
// calm. Then the comet rounds the sun, and only the head's shadow keeps the heat off.
//
// It is learnt in steps. Up to a ring halfway a green ring shows the gap in each wall of ice; once you are
// through the ring no knock throws you below it, and from there on you find the gaps yourself. While the
// sun draws breath a ring stands where the shadow will be as it blows, and its first breath is a weak
// one, which only pushes. Further on two sparks hang out in the light at a time, on either side.
//
// Everything here is told in the comet's own frame: x to the right, y up, z away from the sun, with
// the head in the middle. The ship looks along -z.

/** How long the tail is, from the head to where it lets go of you. */
export const TAIL = 2400;
/** Behind the head: where the climb is over, and where the ship is kept. */
const LEE = 130;
const HOLD = 95;
/** The head, and the shadow behind it. */
export const HEAD_R = 27;
export const SHADE = 24;
/** Nearer the sun than this it blows heat at you. */
const HOT = 2100;
/** Steering in the stream (m/s), and how fast the ice comes down it. */
const SIDE = 62;
const ICE_V = 110;
/** Seconds between two walls of ice: further apart up to the ring halfway, closer above it. */
const every = (z: number): number => (z > MID ? 4.1 : 3);
/** From here up, holes come in pairs this far apart. */
const HIGH = 1100;
const PAIR = 145;
/** Whoever flies in nearer the head than this is swept down to here first. */
export const START = 1200;
/** The ring halfway up: whoever has been through it is never thrown further down. */
export const MID = 700;
const FLARE = { rest: 4.2, warn: 2.6, blow: 1.1 };
export const SPARKS = 5;

/** How wide the tail is this far from the head. */
export const wide = (z: number): number => 36 + Math.max(0, z) * 0.031;

/** Where the comet is at this time: a long, tilted loop that swings in close to the sun. */
export function cometAt(time: number, out = new THREE.Vector3()): THREE.Vector3 {
  const th = time * 0.0365 + 1.2;
  const x = 1350 + Math.cos(th) * 2700;
  const z = Math.sin(th) * 2430;
  const a = 2.8;
  return out.set(x * Math.cos(a) - z * Math.sin(a), Math.sin(th + 3.12) * 900, x * Math.sin(a) + z * Math.cos(a));
}

type Kind = 'half' | 'hole' | 'arms';
interface Wave {
  z: number;
  kind: Kind;
  /** The chunks, as parts of the tail's width there. */
  bits: { x: number; y: number; r: number; gone: boolean }[];
  /** Turning, for the arms. */
  turn: number;
  spin: number;
  told: boolean;
  /** The middle of the way through, as a part of the tail's width. */
  gap: [number, number];
}

interface Spark {
  a: number;
  r: number;
  spin: number;
  side: number;
  t: number;
}

export type CometEvent =
  | { kind: 'in' }
  | { kind: 'hit' }
  | { kind: 'wave' }
  | { kind: 'head' }
  /** Through the ring halfway. */
  | { kind: 'mid' }
  /** The sun draws breath (a weak one, the first time round), and blows. */
  | { kind: 'warn'; weak: boolean }
  | { kind: 'blow'; safe: boolean; weak: boolean }
  /** Blown off: far out in the light, or only just off the shadow. */
  | { kind: 'off'; far: boolean }
  | { kind: 'spark'; n: number }
  | { kind: 'gem' }
  | { kind: 'round'; whole: boolean; sparks: number }
  | { kind: 'out' };

export interface StreamControls {
  x: number;
  y: number;
  /** -1 to 1: fall back, or climb. */
  climb: number;
  boost: boolean;
  letGo: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _t = new THREE.Vector2();
const MAX_ICE = 420;

export class Comet {
  readonly group = new THREE.Group();
  /** Its own clock, which stands still while the game is paused. */
  clock = 0;
  /** The ship is in the stream. */
  riding = false;
  /** ... and has climbed to the calm behind the head. */
  aboard = false;
  /** The ship, in the comet's frame. */
  readonly at = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  stun = 0;
  sunDist = 9999;
  /** How fast the comet moves. */
  readonly vel = new THREE.Vector3();
  waves: Wave[] = [];
  /** The sun's breath: how long till the next, what it does now. */
  flare: { state: 'rest' | 'warn' | 'blow'; t: number } = { state: 'rest', t: FLARE.rest };
  private shed = 0;
  private count = 0;
  private safe = 0;
  private out = 0;
  private burnt = 0;
  private cooldown = 0;
  /** Flares met in this one ride without being blown off, and sparks caught. */
  private met = 0;
  private hot = false;
  private fromStart = false;
  private caught = 0;
  private readonly sparkle: Spark[] = [];
  /** Breaths of the sun on this trip (the first is weak), and how long the way round it takes. */
  private breaths = 0;
  private trip = 1;
  /** Through the ring halfway on this climb. */
  mid = false;
  /** How far the head has swung off the middle. */
  readonly head = new THREE.Vector2();
  private sway = 0;
  private swayT = 0;

  private readonly rock = new THREE.Group();
  private readonly cones: THREE.MeshBasicMaterial[] = [];
  private readonly dust: THREE.Points;
  private readonly dustAt: Float32Array;
  private readonly ice: THREE.InstancedMesh;
  private readonly rays: THREE.InstancedMesh;
  private readonly raysMat: THREE.MeshBasicMaterial;
  private readonly rayAt: { a: number; r: number; z: number }[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly sparkObjs: { g: THREE.Group; gem: THREE.Mesh; halo: THREE.Sprite }[] = [];
  private readonly ringMid: THREE.Mesh;
  private readonly goal: THREE.Mesh;
  private readonly ways: THREE.Mesh[] = [];
  private readonly glow: THREE.Sprite;

  constructor() {
    const g = this.group;
    // the head: a dark, knobbly lump of ice and soot, with bright jets where it boils
    const core = mesh(
      sharedGeo('cometCore', () => {
        const geo = faceted(new THREE.IcosahedronGeometry(1, 7));
        const p = geo.getAttribute('position') as THREE.BufferAttribute;
        const cols = new Float32Array(p.count * 3);
        const pits = [[-0.45, 0.42, 0.78, 0.4], [0.55, 0.05, 0.83, 0.3], [0.05, -0.62, 0.78, 0.36], [-0.85, -0.3, 0.42, 0.34], [0.4, 0.72, 0.56, 0.26], [0.8, -0.5, 0.2, 0.36], [-0.1, 0.05, 1, 0.17], [0.2, 0.5, -0.8, 0.4]].map(([x, y, z, r]) => ({ d: new THREE.Vector3(x, y, z).normalize(), r }));
        const soot = new THREE.Color(0x46548c);
        const frost = new THREE.Color(0xa9dcf6);
        const deep = new THREE.Color(0x2c3668);
        const c = new THREE.Color();
        const shape = (v: THREE.Vector3): { k: number; pit: number } => {
          let k = 1 + 0.1 * Math.sin(v.x * 4.1 + 1) * Math.cos(v.y * 3.3) + 0.06 * Math.sin(v.z * 6.7 + v.x * 3) + 0.025 * Math.sin(v.x * 17 + v.y * 13) * Math.cos(v.z * 15);
          let pit = 0;
          for (const q of pits) {
            const d = v.distanceTo(q.d) / q.r;
            if (d < 1) k -= 0.13 * (1 - d * d) * Math.sqrt(q.r * 3);
            else if (d < 1.35) k += 0.035 * (1.35 - d) * 3;
            pit = Math.max(pit, clamp(1.15 - d, 0, 1));
          }
          return { k, pit };
        };
        for (let i = 0; i < p.count; i += 3) {
          // one colour to a facet: soot, frost in the high places, dark in the pits
          _s.set(0, 0, 0);
          for (let j = 0; j < 3; j++) _s.add(_p.fromBufferAttribute(p, i + j));
          const mid = shape(_s.normalize());
          const ice = clamp(0.35 + (mid.k - 1) * 5 + 0.35 * Math.sin(_s.x * 7 + _s.y * 5 + _s.z * 3), 0, 1);
          c.copy(soot).lerp(frost, ice * ice).lerp(deep, mid.pit * 0.85);
          for (let j = 0; j < 3; j++) {
            _p.fromBufferAttribute(p, i + j).normalize();
            const k = shape(_p).k * HEAD_R;
            p.setXYZ(i + j, _p.x * k, _p.y * k * 0.93, _p.z * k);
            cols.set([c.r, c.g, c.b], (i + j) * 3);
          }
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        geo.computeVertexNormals();
        return geo;
      }),
      toon(0xffffff, { vertexColors: true, emissive: 0x1c2c4c }),
    );
    this.rock.add(core);
    // a light of its own on the side away from the sun, or it would be a black shape against the glare
    const lamp = new THREE.PointLight(0xbfe8ff, 2.2, 260, 0);
    lamp.position.set(-40, 60, 120);
    g.add(lamp);
    for (const [x, y, z, s] of [[-10, 10, 22, 13], [14, 1, 22, 10], [1, -15, 21, 12]]) {
      const jet = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x9ff6ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
      jet.position.set(x, y, z);
      jet.scale.setScalar(s);
      this.rock.add(jet);
    }
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x9ff6ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    this.glow.scale.setScalar(260);
    this.glow.position.z = -HEAD_R;
    this.rock.add(this.glow);
    g.add(this.rock);
    // two tails, fading out along their length (additive: black is see-through)
    for (const [k, len, col] of [
      [1, TAIL, 0x7fdcff],
      [0.42, TAIL * 0.8, 0xffffff],
    ] as [number, number, number][]) {
      const geo = new THREE.CylinderGeometry(wide(0) * k, wide(len) * k, len, 28, 12, true).translate(0, -len / 2, 0).rotateX(-Math.PI / 2);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const cols = new Float32Array(pos.count * 3);
      const c = new THREE.Color(col);
      for (let i = 0; i < pos.count; i++) {
        const f = Math.pow(clamp(1 - pos.getZ(i) / len, 0, 1), 1.5) * 0.3 * clamp(0.35 + pos.getZ(i) / 300, 0, 1);
        cols.set([c.r * f, c.g * f, c.b * f], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      this.cones.push(mat);
      g.add(new THREE.Mesh(geo, mat));
    }
    // dust in the stream
    const n = 520;
    this.dustAt = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.seed(i, Math.random() * TAIL);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dustAt, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 5, map: glowTexture(), color: 0xd8f8ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.dust.frustumCulled = false;
    g.add(this.dust);
    this.ice = new THREE.InstancedMesh(sharedGeo('cometIce', () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(0xe4f8ff, { emissive: 0x4a90b8 }), MAX_ICE);
    this.ice.frustumCulled = false;
    this.ice.count = 0;
    g.add(this.ice);
    // the sun's breath: streaks everywhere but in the head's shadow
    const rays = 170;
    for (let i = 0; i < rays; i++) this.rayAt.push({ a: Math.random() * 6.283, r: SHADE + 5 + Math.pow(Math.random(), 0.7) * 130, z: Math.random() * 900 - 420 });
    this.raysMat = new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.rays = new THREE.InstancedMesh(sharedGeo('cometRay', () => new THREE.CylinderGeometry(0.12, 0.5, 1, 5, 1, true).rotateX(-Math.PI / 2)), this.raysMat, rays);
    this.rays.frustumCulled = false;
    this.rays.visible = false;
    g.add(this.rays);
    // the edge of the shadow: a row of hoops from the head to the ship
    const edge = new THREE.MeshBasicMaterial({ color: 0x4cfcd2, transparent: true, opacity: 0.8, depthWrite: false });
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(sharedGeo('cometShade', () => new THREE.TorusGeometry(SHADE, 0.32, 6, 64)), edge);
      ring.visible = false;
      this.rings.push(ring);
      g.add(ring);
    }
    for (let i = 0; i < 2; i++) {
      const gem = mesh(sharedGeo('cometSpark', () => faceted(new THREE.OctahedronGeometry(3.4, 0))), toon(0xffd23f, { emissive: 0xa86a00 }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb040, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      halo.scale.setScalar(30);
      const o = new THREE.Group();
      o.add(gem, halo);
      o.visible = false;
      this.sparkObjs.push({ g: o, gem, halo });
      g.add(o);
    }
    // where the shadow will be when the sun blows
    this.goal = new THREE.Mesh(sharedGeo('cometGoal', () => new THREE.RingGeometry(SHADE - 3.2, SHADE, 56)), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.goal.visible = false;
    g.add(this.goal);
    // the ring halfway up the tail
    this.ringMid = new THREE.Mesh(sharedGeo('cometMid', () => new THREE.TorusGeometry(wide(MID) * 1.02, 1.5, 8, 72)), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.9, toneMapped: false }));
    this.ringMid.position.z = MID;
    this.ringMid.visible = false;
    g.add(this.ringMid);
    // a green ring in the gap of each wall of ice, on the lower half
    for (let i = 0; i < 6; i++) {
      const w = new THREE.Mesh(sharedGeo('cometWay', () => new THREE.RingGeometry(0.8, 1, 40)), new THREE.MeshBasicMaterial({ color: 0x3dff9e, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      w.visible = false;
      this.ways.push(w);
      g.add(w);
    }
  }

  private seed(i: number, z: number): void {
    const a = Math.random() * 6.283;
    const r = Math.sqrt(Math.random()) * wide(z) * 0.95;
    this.dustAt.set([Math.cos(a) * r, Math.sin(a) * r, z], i * 3);
  }

  /** Puts the comet where it is by its own clock. */
  place(): void {
    const g = this.group;
    const time = this.clock;
    cometAt(time + 0.05, this.vel).sub(cometAt(time - 0.05, _p)).multiplyScalar(10);
    cometAt(time, g.position);
    this.sunDist = g.position.length();
    const z = _a.copy(g.position).normalize();
    _x.crossVectors(UP, z).normalize();
    _y.crossVectors(z, _x);
    g.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, z));
    g.updateMatrixWorld(true);
  }

  /** A point in space, in the comet's frame. */
  local(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).sub(this.group.position).applyQuaternion(_q.copy(this.group.quaternion).invert());
  }
  world(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).applyQuaternion(this.group.quaternion).add(this.group.position);
  }

  /** Flying by hand into the tail: the stream takes hold. */
  catchShip(pos: THREE.Vector3, dt: number): boolean {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.riding || this.cooldown > 0) return false;
    this.local(pos, this.at);
    const { x, y, z } = this.at;
    if (z < 60 || z > TAIL - 60 || Math.hypot(x, y) > wide(z) * 1.15) return false;
    this.riding = true;
    this.aboard = false;
    this.v.set(0, 0, 0);
    this.out = -2;
    // the stream is strongest near the head: there is no short way in from the side
    const down = Math.max(0, START - z);
    this.stun = down > 200 ? 1.1 : 0;
    this.v.z = down > 200 ? down * 1.45 : 0;
    this.safe = down > 200 ? 3 : 1.5;
    this.waves = [];
    this.shed = 0;
    this.gems = 3;
    this.mid = false;
    this.forget();
    return true;
  }

  /** Ice crystals still to be had in the calm on this ride, and when the next one drifts by. */
  private gems = 0;
  private gemT = 0;

  private forget(): void {
    this.met = 0;
    this.caught = 0;
    this.breaths = 0;
    this.sparkle.length = 0;
    this.burnt = 0;
    this.fromStart = false;
  }

  /** The stream lets go of the ship. */
  release(): void {
    this.riding = this.aboard = false;
    this.cooldown = 4;
    this.waves = [];
    this.sparkle.length = 0;
    this.flare = { state: 'rest', t: FLARE.rest };
  }

  /** Sparks caught on this ride. */
  get sparks(): number {
    return this.caught;
  }

  /** Whether the ship is in the head's shadow. */
  get shaded(): boolean {
    return Math.hypot(this.at.x - this.head.x, this.at.y - this.head.y) < SHADE;
  }

  /** How far round the sun this trip is (0 to 1), and whether the breath it draws now is the weak one. */
  get round(): number {
    return this.hot ? clamp(1 - this.left() / this.trip, 0, 1) : 0;
  }
  get weak(): boolean {
    return this.breaths === 0;
  }

  /** Seconds till it is out of the heat again. */
  private left(): number {
    for (let t = 0; t < 120; t++) if (cometAt(this.clock + t, _p).lengthSq() > HOT * HOT) return t;
    return 120;
  }

  /** Where the middle of the shadow will be halfway through the next blow (from the moment the sun draws breath), or null. */
  get target(): THREE.Vector2 | null {
    if (!this.aboard || !this.hot || this.flare.state === 'rest') return null;
    const t = this.swayT + (this.flare.t + (this.flare.state === 'warn' ? FLARE.blow / 2 : -FLARE.blow / 2)) * (1 + Math.min(this.met, 6) * 0.05);
    return _t.set(Math.sin(t * 0.93) * 40 * this.sway, Math.sin(t * 1.27 + 0.8) * 27 * this.sway);
  }

  /** Ice leaves the head: the three patterns take turns. High up the holes come in pairs, close together
   *  and on different sides, and whoever climbs flat out does not get across in time. */
  private shedWave(z = HEAD_R, high = false): void {
    const kinds: Kind[] = ['half', 'hole', 'arms'];
    const kind = kinds[this.count++ % 3];
    const a = Math.random() * 6.283;
    this.addWave(kind, a, z);
    if (high && kind === 'hole') this.addWave(kind, a + (Math.random() < 0.5 ? -1 : 1) * (1.7 + Math.random() * 0.6), z - PAIR);
  }

  private addWave(kind: Kind, a: number, z: number): void {
    const bits: Wave['bits'] = [];
    const gx = Math.cos(a) * 0.5;
    const gy = Math.sin(a) * 0.5;
    const step = 0.235;
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++) {
        const x = (i + (j % 2 ? 0.5 : 0)) * step;
        const y = j * step * 0.87;
        const r = Math.hypot(x, y);
        if (r > 0.98) continue;
        if (kind === 'half' && x * Math.cos(a) + y * Math.sin(a) > -0.08) continue;
        if (kind === 'hole' && Math.hypot(x - gx, y - gy) < 0.42) continue;
        if (kind === 'arms') {
          const t = ((Math.atan2(y, x) % 2.0944) + 2.0944) % 2.0944;
          if (r > 0.2 && Math.min(t, 2.0944 - t) * r > 0.15) continue;
        }
        bits.push({ x, y, r: 0.075 + Math.random() * 0.03, gone: false });
      }
    this.waves.push({ z, kind, bits, turn: kind === 'arms' ? a : 0, spin: kind === 'arms' ? (Math.random() < 0.5 ? -0.55 : 0.55) : 0, told: false, gap: kind === 'arms' ? [Math.cos(Math.PI / 3) * 0.55, Math.sin(Math.PI / 3) * 0.55] : [gx, gy] });
  }

  /** One step in the stream. `slow` stretches everything that is timed. */
  ride(dt: number, c: StreamControls, slow = 1): CometEvent[] {
    const evs: CometEvent[] = [];
    if (!this.riding) return evs;
    const p = this.at;
    const v = this.v;
    if (this.stun > 0) this.stun -= dt;
    if (this.safe > 0) this.safe -= dt;
    const stunned = this.stun > 0;
    // sideways: quick to answer, and it settles when you let go
    const k = dampFactor(stunned ? 1.5 : 6, dt);
    v.x += ((stunned ? 0 : clamp(c.x, -1, 1) * SIDE) - v.x) * k;
    v.y += ((stunned ? 0 : clamp(c.y, -1, 1) * SIDE) - v.y) * k;
    // up the tail
    const climb = this.aboard ? clamp((p.z - HOLD) * 1.2, -40, 40) : c.boost ? 215 : 45 + clamp(c.climb, -1, 1) * 65;
    if (!stunned) v.z += (-climb - v.z) * dampFactor(this.aboard ? 4 : 2.5, dt);
    else v.z *= Math.exp(-1.1 * dt);
    p.addScaledVector(v, dt);
    if (!this.mid && p.z < MID && !stunned) {
      this.mid = true;
      evs.push({ kind: 'mid' });
    }
    // (thrown back, but not below the ring; whoever lets themselves fall further may)
    if (this.mid && p.z > MID && (stunned || this.safe > 0) && v.z > 0) {
      p.z = MID;
      v.z = 0;
    }

    // -- the edge: it holds on softly, and lets go of a ship that keeps pushing
    const w = wide(p.z);
    const r = Math.hypot(p.x, p.y);
    const room = this.aboard ? 88 : w;
    if (r > room * 0.9) {
      const back = (r - room * 0.9) * 2.2;
      p.x -= (p.x / r) * back * dt;
      p.y -= (p.y / r) * back * dt;
      this.out += r > room ? dt : 0;
    } else this.out = Math.max(0, this.out - dt * 2);
    if (this.out > 0.7 || p.z > TAIL || c.letGo) {
      evs.push({ kind: 'out' });
      this.release();
      return evs;
    }

    // -- the ice
    if (!this.aboard) {
      this.shed -= dt;
      if (this.shed <= 0) {
        this.shed = every(p.z);
        // they have been coming all along: some are already on their way when you get here
        if (!this.waves.length && p.z > 700) {
          for (let z = p.z - 420; z > 150; z -= (ICE_V / slow) * every(z)) {
            this.shedWave(z, z < HIGH - 300 && z > 200);
          }
        } else if (p.z > 330) this.shedWave(HEAD_R, p.z < HIGH);
      }
    }
    for (const q of this.waves) {
      const was = q.z;
      q.z += (ICE_V / slow) * dt;
      q.turn += (q.spin / slow) * dt;
      const half = 5;
      if (this.aboard || Math.abs(q.z - p.z) > half + Math.abs(v.z) * dt + 4) {
        if (!q.told && was < p.z + 40 && q.z >= p.z + half + 4) {
          q.told = true;
          evs.push({ kind: 'wave' });
        }
        continue;
      }
      if (this.safe > 0) {
        q.told = true;
        continue;
      }
      const cs = Math.cos(q.turn);
      const sn = Math.sin(q.turn);
      const wz = wide(q.z);
      for (const b of q.bits) {
        const x = (b.x * cs - b.y * sn) * wz;
        const y = (b.x * sn + b.y * cs) * wz;
        if (b.gone || Math.hypot(x - p.x, y - p.y) > b.r * wz + 2.2) continue;
        b.gone = true;
        q.told = true;
        this.knock(140, x, y);
        evs.push({ kind: 'hit' });
        break;
      }
      if (this.stun > 0) break;
    }
    this.waves = this.waves.filter((q) => q.z < Math.min(TAIL, p.z + 420));

    // -- behind the head
    if (!this.aboard && p.z < LEE && !stunned) {
      this.aboard = true;
      this.breaths = 0;
      this.trip = Math.max(1, this.left());
      this.fromStart = this.sunDist > HOT;
      this.hot = !this.fromStart;
      this.met = this.caught = 0;
      this.gemT = 4;
      this.flare = { state: 'rest', t: FLARE.rest };
      evs.push({ kind: 'head' });
    }
    // the head swings: a little at first, wide near the sun
    const near = clamp((HOT + 500 - this.sunDist) / 900, 0, 1);
    const want = this.aboard ? 0.25 + 0.75 * near : 0;
    this.sway += (want - this.sway) * dampFactor(0.6, dt);
    // ... and quicker for every breath of the sun
    this.swayT += (dt / slow) * (1 + Math.min(this.met, 6) * 0.05);
    this.head.set(Math.sin(this.swayT * 0.93) * 40 * this.sway, Math.sin(this.swayT * 1.27 + 0.8) * 27 * this.sway);
    if (this.aboard) this.sun(dt, slow, evs);
    return evs;
  }

  /** Round the sun: it warns, it blows, and it leaves sparks in the light. */
  private sun(dt: number, slow: number, evs: CometEvent[]): void {
    const f = this.flare;
    const p = this.at;
    if (this.sunDist < HOT) {
      if (!this.hot) {
        this.sparkle.length = 0;
        this.breaths = 0;
        this.trip = Math.max(1, this.left());
      }
      this.hot = true;
    } else if (this.hot) {
      // out on the other side
      if (f.state === 'blow') return this.blow(dt, slow, evs);
      this.hot = false;
      const whole = this.fromStart || this.met >= 4;
      if (this.met > 0) evs.push({ kind: 'round', whole, sparks: this.caught });
      this.met = this.caught = 0;
      this.sparkle.length = 0;
      this.fromStart = true;
      this.flare = { state: 'rest', t: FLARE.rest };
      this.gemT = 5;
      return;
    } else if (!this.sparkle.length && this.gems > 0) {
      // on the long way there: ice crystals drift by, just off the calm
      this.gemT -= dt;
      if (this.gemT <= 0) {
        this.gemT = 6;
        this.hang(33 + Math.random() * 10, 0.9, Math.random() < 0.5);
      }
    }
    for (const q of [...this.sparkle]) {
      q.t += (q.spin / slow) * dt;
      q.a = q.side + Math.sin(q.t) * 0.55;
      const x = this.head.x + Math.cos(q.a) * q.r;
      const y = this.head.y + Math.sin(q.a) * q.r;
      if (Math.hypot(p.x - x, p.y - y) < 8) {
        this.sparkle.splice(this.sparkle.indexOf(q), 1);
        if (this.hot) evs.push({ kind: 'spark', n: ++this.caught });
        else {
          this.gems--;
          evs.push({ kind: 'gem' });
        }
      }
    }
    if (!this.hot) return;
    if (f.state === 'blow') return this.blow(dt, slow, evs);
    f.t -= dt / slow;
    if (f.t > 0) return;
    if (f.state === 'rest') {
      this.flare = { state: 'warn', t: FLARE.warn };
      evs.push({ kind: 'warn', weak: this.weak });
    } else {
      this.flare = { state: 'blow', t: FLARE.blow };
      this.burnt = 0;
      this.sparkle.length = 0;
    }
  }

  /** Something to fetch: to the left or the right of the shadow (where there is room to see it), bobbing. */
  private hang(r: number, spin: number, left: boolean): void {
    const side = left ? 0 : Math.PI;
    const t = Math.random() * 6.283;
    this.sparkle.push({ a: side + Math.sin(t) * 0.55, r, spin, side, t });
  }

  private blow(dt: number, slow: number, evs: CometEvent[]): void {
    this.flare.t -= dt;
    // a moment at the edge is forgiven
    const weak = this.weak;
    if (!this.shaded) {
      this.burnt += dt / slow;
      // the first breath only pushes: now you know what it wants
      if (weak) {
        const d = Math.hypot(this.at.x - this.head.x, this.at.y - this.head.y) || 1;
        this.v.x += ((this.at.x - this.head.x) / d) * 60 * dt;
        this.v.y += ((this.at.y - this.head.y) / d) * 60 * dt;
      }
    }
    if (!weak && this.burnt > 0.25) {
      const far = Math.hypot(this.at.x - this.head.x, this.at.y - this.head.y) > SHADE + 11;
      this.aboard = false;
      this.forget();
      this.flare = { state: 'rest', t: FLARE.rest };
      this.knock(560, this.head.x, this.head.y);
      this.shed = 1.5;
      evs.push({ kind: 'blow', safe: false, weak: false }, { kind: 'off', far });
      return;
    }
    if (this.flare.t > 0) return;
    const safe = this.burnt <= 0.25;
    this.breaths++;
    if (safe) this.met++;
    this.flare = { state: 'rest', t: FLARE.rest - Math.min(this.met, 5) * 0.24 };
    evs.push({ kind: 'blow', safe, weak });
    // a spark is left hanging just outside the shadow, till the next one; later two, on either side
    const left = Math.random() < 0.5;
    this.hang(34 + Math.min(this.met, 5) * 1.6, 0.9 + this.met * 0.14, left);
    if (this.met >= 3) this.hang(34 + Math.min(this.met, 5) * 1.6, 0.9 + this.met * 0.14, !left);
  }

  /** Thrown back down the tail, away from (x, y). */
  private knock(back: number, x: number, y: number): void {
    const dx = this.at.x - x;
    const dy = this.at.y - y;
    const d = Math.hypot(dx, dy) || 1;
    this.stun = 1.1;
    this.safe = 2;
    this.v.set((dx / d) * 22, (dy / d) * 22, back * 1.55);
  }

  /** What is drawn. */
  update(dt: number, time: number): void {
    this.place();
    this.rock.position.set(this.head.x, this.head.y, 0);
    if (!this.riding) {
      this.sway *= Math.exp(-dt);
      this.head.multiplyScalar(Math.exp(-dt));
    }
    this.rock.children[0].rotation.z = Math.sin(time * 0.2) * 0.3;
    // (not at all behind the head: the camera is right at its wall there, which would cut across the sky)
    this.cones[0].opacity = this.aboard ? 0 : this.riding ? 0.45 : 1;
    this.cones[1].opacity = this.aboard ? 0 : this.riding ? 0.22 : 1;
    this.glow.scale.setScalar(this.aboard ? 110 : 260);
    // the dust streams down; near the ship when it is in there
    const fast = this.flare.state === 'blow' ? 900 : 170;
    const d = this.dustAt;
    const z0 = this.riding ? Math.max(20, this.at.z - 620) : 0;
    const z1 = this.riding ? this.at.z + 60 : TAIL;
    for (let i = 0; i < d.length / 3; i++) {
      d[i * 3 + 2] += fast * dt;
      const z = d[i * 3 + 2];
      if (z > z1) this.seed(i, z0 + Math.random() * (this.riding ? 160 : 300));
      else if (z < z0) this.seed(i, z0 + Math.random() * (z1 - z0));
    }
    this.dust.geometry.getAttribute('position').needsUpdate = true;
    (this.dust.material as THREE.PointsMaterial).size = this.aboard ? 0.8 : this.riding ? 1.7 : 9;
    // the ice
    let n = 0;
    for (const w of this.waves) {
      const wz = wide(w.z);
      const cs = Math.cos(w.turn);
      const sn = Math.sin(w.turn);
      for (let i = 0; i < w.bits.length && n < MAX_ICE; i++) {
        const b = w.bits[i];
        if (b.gone) continue;
        _p.set((b.x * cs - b.y * sn) * wz, (b.x * sn + b.y * cs) * wz, w.z);
        _q.setFromAxisAngle(_a.set(Math.sin(i), Math.cos(i * 1.7), 0.4).normalize(), time * 1.4 + i);
        this.ice.setMatrixAt(n++, _m.compose(_p, _q, _s.setScalar(b.r * wz)));
      }
    }
    this.ice.count = n;
    this.ice.instanceMatrix.needsUpdate = true;
    // the sun's breath
    const f = this.flare;
    const hot = this.aboard && this.sunDist < HOT + 60;
    this.rays.visible = hot && f.state !== 'rest';
    if (this.rays.visible) {
      const blow = f.state === 'blow';
      this.raysMat.opacity = blow ? 0.95 : 0.12 + 0.3 * (1 - f.t / FLARE.warn);
      this.raysMat.color.setHex(blow ? 0xffd070 : 0xff8a30);
      if (this.weak && blow) this.raysMat.opacity = 0.4;
      const len = blow ? (this.weak ? 70 : 150) : 26;
      const fat = blow ? 1.5 : 0.7;
      this.rayAt.forEach((q, i) => {
        q.z += (blow ? 1500 : 240) * dt;
        if (q.z > 480) q.z -= 900;
        this.rays.setMatrixAt(i, _m.makeScale(fat, fat, len).setPosition(this.head.x + Math.cos(q.a) * q.r, this.head.y + Math.sin(q.a) * q.r, q.z));
      });
      this.rays.instanceMatrix.needsUpdate = true;
    }
    for (const h of this.rings) h.visible = this.aboard;
    // where to be when it blows: the ring fills in colour as the time runs out
    const goal = this.target;
    this.goal.visible = !!goal;
    if (goal) {
      const near = Math.hypot(this.at.x - goal.x, this.at.y - goal.y) < SHADE - 6;
      const m = this.goal.material as THREE.MeshBasicMaterial;
      m.color.setHex(near ? 0x4cfcd2 : 0xffe14d);
      m.opacity = 0.55 + 0.35 * Math.sin(time * 12) ** 2;
      this.goal.position.set(goal.x, goal.y, this.at.z - 2);
    }
    this.ringMid.visible = this.riding && !this.aboard;
    if (this.ringMid.visible) {
      const m = this.ringMid.material as THREE.MeshBasicMaterial;
      m.color.setHex(this.mid ? 0x4cfcd2 : 0xffd23f);
      m.opacity = this.mid ? 0.5 : 0.75 + 0.2 * Math.sin(time * 4);
    }
    // the way through the next walls of ice, up to the ring
    let ways = 0;
    if (this.riding && !this.aboard && !this.mid)
      for (const q of this.waves) {
        if (q.z > this.at.z - 2 || q.z < this.at.z - 760 || ways >= this.ways.length) continue;
        const cs = Math.cos(q.turn);
        const sn = Math.sin(q.turn);
        const w = wide(q.z);
        const [x, y] = q.gap;
        const s = this.ways[ways++];
        s.position.set((x * cs - y * sn) * w, (x * sn + y * cs) * w, q.z);
        s.scale.setScalar(w * (0.27 + 0.02 * Math.sin(time * 6)));
        (s.material as THREE.MeshBasicMaterial).opacity = 0.9 * clamp((this.at.z - q.z) / 60, 0, 1);
      }
    this.ways.forEach((s, i) => (s.visible = i < ways));
    if (this.aboard) {
      const m = this.rings[0].material as THREE.MeshBasicMaterial;
      const inn = this.shaded;
      const beat = f.state === 'warn' && hot ? 0.5 + 0.5 * Math.sin(time * 16) : 1;
      m.color.setHex(inn ? 0x4cfcd2 : 0xff5d3d);
      m.opacity = (hot ? 0.9 : 0.4) * (0.45 + 0.55 * beat);
      this.rings.forEach((h, i) => h.position.set(this.head.x, this.head.y, this.at.z - 3 - i * 15));
    }
    this.sparkObjs.forEach((o, i) => {
      const q = this.sparkle[i];
      o.g.visible = !!q;
      if (!q) return;
      o.g.position.set(this.head.x + Math.cos(q.a) * q.r, this.head.y + Math.sin(q.a) * q.r, this.at.z - 3);
      o.g.rotation.z = time * 2;
      o.gem.material = this.hot ? toon(0xffd23f, { emissive: 0xa86a00 }) : toon(0xc8f6ff, { emissive: 0x3c90b8 });
      o.halo.material.color.setHex(this.hot ? 0xffb040 : 0x60c8ff);
    });
  }

  /** For the tests: what a player can see. */
  view() {
    return {
      riding: this.riding,
      aboard: this.aboard,
      at: this.at.toArray(),
      v: this.v.toArray(),
      stun: this.stun,
      sun: this.sunDist,
      head: this.head.toArray(),
      shaded: this.shaded,
      flare: { ...this.flare },
      met: this.met,
      caught: this.caught,
      sparks: this.sparkle.map((q) => [this.head.x + Math.cos(q.a) * q.r, this.head.y + Math.sin(q.a) * q.r]),
      spark: this.sparkle.map((q) => [this.head.x + Math.cos(q.a) * q.r, this.head.y + Math.sin(q.a) * q.r]).sort((a, b) => Math.hypot(a[0] - this.at.x, a[1] - this.at.y) - Math.hypot(b[0] - this.at.x, b[1] - this.at.y))[0] ?? null,
      target: this.target?.toArray() ?? null,
      weak: this.weak,
      mid: this.mid,
      round: this.round,
      waves: this.waves.map((w) => ({
        z: w.z,
        kind: w.kind,
        turn: w.turn,
        spin: w.spin,
        bits: w.bits.filter((b) => !b.gone).map((b) => {
          const wz = wide(w.z);
          return [(b.x * Math.cos(w.turn) - b.y * Math.sin(w.turn)) * wz, (b.x * Math.sin(w.turn) + b.y * Math.cos(w.turn)) * wz, b.r * wz];
        }),
      })),
    };
  }
}
