import * as THREE from 'three';
import { clamp } from '../core/math';
import type { Globe, MapFrame } from './globe';

// Bloom's moss cave: a winding tunnel with two chambers under a mossy hill in the forest. The
// ground is a heightmap and cannot hang over, so the cave is its own mesh (a tube along a curve,
// with a flat mossy floor), the hill is raised over it, a ravine leads down to its mouth, and the
// ground's triangles inside the tube are cut away. Walking inside uses the cave's floor, walls
// and ceiling instead of the ground.
//
// Everything is laid out in metres round the cave's centre (lx, lz), with heights above the
// planet's base radius, and bent onto the sphere through the cave's own map frame.

/** The cave's centre (pad map coordinates on Bloom): in the forest belt, away from the places. */
export const CAVE_AT = { x: -112, z: 8 };

/** The floor is cut flat at this fraction of the radius below the axis. */
const FLOOR = 0.6;
const SAMPLES = 160;

interface Sample {
  /** Local position of the axis (lx, height, lz) and the radius there. */
  l: THREE.Vector3;
  r: number;
  u: number;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class Cave {
  readonly frame: MapFrame;
  /** Ground height at the centre before the hill was raised (everything is relative to it). */
  readonly g0: number;
  private readonly axis: THREE.CatmullRomCurve3;
  private readonly radius: THREE.CatmullRomCurve3;
  private readonly samples: Sample[] = [];
  /** Where the ravine starts (local) and the mouth's sample index. */
  private readonly rampStart: THREE.Vector3;
  private readonly mouth: Sample;
  private readonly ex = new THREE.Vector3();
  private readonly ez = new THREE.Vector3();

  constructor(
    private readonly globe: Globe,
    g0: number,
  ) {
    this.g0 = g0;
    this.frame = globe.frameAt(globe.pad, CAVE_AT.x, CAVE_AT.z);
    this.ex.set(1, 0, 0).applyQuaternion(this.frame.q);
    this.ez.set(0, 0, 1).applyQuaternion(this.frame.q);
    // the axis: [lx, height above g0, lz, radius]
    const pts: [number, number, number, number][] = [
      [0, -1.2, -14, 2.8],
      [1, -1.9, -6, 2.9],
      [4, -2.4, 2, 5.0],
      [2, -2.6, 11, 2.7],
      [-4, -2.6, 18.5, 5.6],
      [-7.5, -2.4, 25, 2.2],
      [-8.5, -2.2, 27.5, 0.6],
    ];
    this.axis = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, g0 + y, z)));
    this.radius = new THREE.CatmullRomCurve3(pts.map(([, , , r]) => new THREE.Vector3(r, 0, 0)));
    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      this.samples.push({ l: this.axis.getPointAt(u), r: this.radius.getPointAt(u).x, u });
    }
    this.mouth = this.samples[0];
    this.rampStart = new THREE.Vector3(0, g0, -32);
  }

  // ------------------------------------------------------------------ local <-> world

  /** Local (lx, lz) of a direction from the planet's centre. */
  local(d: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const d0 = this.frame.d;
    const c = clamp(d.dot(d0), -1, 1);
    const th = Math.acos(c);
    if (th < 1e-9) return out.set(0, 0, 0);
    const t = _a.copy(d).addScaledVector(d0, -c).normalize();
    const s = th * this.globe.r;
    return out.set(s * t.dot(this.ex), 0, s * t.dot(this.ez));
  }

  /** World point of local (lx, height, lz). */
  world(lx: number, h: number, lz: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.globe.toWorld(this.frame, this.frame.cx + lx, h, this.frame.cz + lz, out);
  }

  /** The nearest axis sample to local point (lx, lz), measured along the ground. */
  private nearest(lx: number, lz: number): { s: Sample; d: number } {
    let best = this.samples[0];
    let bd = Infinity;
    for (const s of this.samples) {
      const dx = s.l.x - lx;
      const dz = s.l.z - lz;
      const d = dx * dx + dz * dz;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return { s: best, d: Math.sqrt(bd) };
  }

  // ------------------------------------------------------------------ the ground over it

  /** The ground's height at local (lx, lz), given the plain ground height h there. */
  shape(lx: number, lz: number, h: number): number {
    if (lx * lx + (lz - 4) * (lz - 4) > 60 * 60) return h;
    // the mossy hill over the cave
    const { s, d } = this.nearest(lx, lz);
    const top = Math.max(s.l.y + s.r + 2.5, this.g0 + 5);
    const k = 1 - smooth(s.r + 1, s.r + 11, d);
    h = Math.max(h, h + (top - h) * k);
    // the ravine down to the mouth
    const a = this.rampStart;
    const b = this.mouth.l;
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    const t = ((lx - a.x) * abx + (lz - a.z) * abz) / len2;
    if (t > -0.1 && t < 1) {
      const tc = clamp(t, 0, 1);
      const px = a.x + abx * tc;
      const pz = a.z + abz * tc;
      const side = Math.hypot(lx - px, lz - pz);
      const floor = a.y + (b.y - FLOOR * this.mouth.r - a.y) * tc;
      // the walls get steeper towards the mouth, so it opens in a hillside; the hill above the
      // mouth stays whole (the ground's triangles that would cover the opening are cut away)
      const steep = 0.9 + 1.6 * smooth(0.4, 1, t);
      const cut = floor + Math.max(0, side - 2.4) * steep + Math.max(0, -t) * 8;
      h = Math.min(h, cut);
    }
    return h;
  }

  // ------------------------------------------------------------------ inside

  /**
   * What the cave is like over local (lx, lz): the floor and ceiling heights and how far the
   * walls are from the axis, or null where it is not.
   */
  at(lx: number, lz: number): { floor: number; ceil: number; wall: number; s: Sample; d: number; front: boolean } | null {
    const { s, d } = this.nearest(lx, lz);
    // only the tube itself: from the mouth inwards, inside its radius
    if (d > s.r + 0.6) return null;
    let front = false;
    if (s === this.mouth) {
      // in front of the mouth is the open ravine, but for a strip just before it: the ground there
      // is the hill coming down, so it walks and is cut like the cave
      const n = this.samples[1].l;
      const fx = n.x - s.l.x;
      const fz = n.z - s.l.z;
      const ahead = ((lx - s.l.x) * fx + (lz - s.l.z) * fz) / Math.hypot(fx, fz);
      if (ahead < -2.6) return null;
      front = ahead < 0;
    }
    return { floor: s.l.y - FLOOR * s.r, ceil: s.l.y + s.r * 0.92, wall: s.r * Math.sqrt(1 - FLOOR * FLOOR) - 0.15, s, d, front };
  }

  /** Inside the cave: world point p at height a above the base radius (feet) is under its ceiling. */
  contains(p: THREE.Vector3, a: number): boolean {
    const l = this.local(this.globe.up(p, _b), _c);
    const q = this.at(l.x, l.z);
    return !!q && a < q.ceil && a > q.floor - 1.5;
  }

  /** The floor height under direction d, if d is over the cave. */
  floorAt(d: THREE.Vector3): number | null {
    const l = this.local(d, _c);
    return this.at(l.x, l.z)?.floor ?? null;
  }

  /** The ceiling height over world point p, if p is over the cave. */
  ceilAt(p: THREE.Vector3): number | null {
    const l = this.local(this.globe.up(p, _b), _c);
    return this.at(l.x, l.z)?.ceil ?? null;
  }

  /** Keeps a world point (feet at height a) inside the walls, and returns the floor and ceiling. */
  keep(p: THREE.Vector3, a: number, radius: number): { floor: number; ceil: number } | null {
    const up = this.globe.up(p, _b);
    const l = this.local(up, _c);
    const q = this.at(l.x, l.z);
    if (!q || a >= q.ceil || a < q.floor - 1.5) return null;
    const lim = Math.max(0.3, q.wall - radius);
    if (q.d > lim) {
      // back towards the axis, along the ground
      const k = lim / q.d;
      const lx = q.s.l.x + (l.x - q.s.l.x) * k;
      const lz = q.s.l.z + (l.z - q.s.l.z) * k;
      this.world(lx, a, lz, p);
    }
    return { floor: q.floor, ceil: q.ceil };
  }

  /** A world point on the cave floor at axis position u (0 = mouth, 1 = the far end), sideways by `side` metres. */
  floorPoint(u: number, side = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const s = this.samples[Math.round(clamp(u, 0, 1) * SAMPLES)];
    const n = this.samples[Math.min(SAMPLES, Math.round(clamp(u, 0, 1) * SAMPLES) + 1)];
    const dx = n.l.x - s.l.x || 0.0001;
    const dz = n.l.z - s.l.z;
    const len = Math.hypot(dx, dz);
    const lx = s.l.x + (-dz / len) * side;
    const lz = s.l.z + (dx / len) * side;
    return this.world(lx, s.l.y - FLOOR * s.r, lz, out);
  }

  /** A world point on the ravine floor, t of the way from the mouth (0) back to where it starts (1). */
  rampPoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
    const a = this.rampStart;
    const b = this.mouth.l;
    const k = clamp(t, 0, 1);
    return this.world(b.x + (a.x - b.x) * k, 0, b.z + (a.z - b.z) * k, out);
  }

  /** The cave's width at axis position u (for laying things along the walls). */
  widthAt(u: number): number {
    const s = this.samples[Math.round(clamp(u, 0, 1) * SAMPLES)];
    return s.r * Math.sqrt(1 - FLOOR * FLOOR);
  }

  /** Keeps the camera inside, between the player's head and where it wants to be. */
  keepCamera(head: THREE.Vector3, want: THREE.Vector3): void {
    for (let k = 0; k < 8; k++) {
      const a = this.globe.alt(want);
      const l = this.local(this.globe.up(want, _b), _c);
      const q = this.at(l.x, l.z);
      if (q && q.d < q.s.r * 0.8 - 0.3 && a < q.ceil - 0.5 && a > q.floor + 0.6) return;
      want.lerp(head, 0.35);
    }
    want.copy(head);
  }

  // ------------------------------------------------------------------ meshes

  /** The cave's mesh: a tube along the axis with a flat floor, moss below and stone above. */
  mesh(material: THREE.Material): THREE.Mesh {
    const tubular = 140;
    const radial = 18;
    const geo = new THREE.TubeGeometry(this.axis, tubular, 1, radial, false);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const moss = new THREE.Color(0x4f8a3a);
    const mossL = new THREE.Color(0x7ab84a);
    const stone = new THREE.Color(0x5a5470);
    const stoneD = new THREE.Color(0x3a3450);
    const c = new THREE.Color();
    for (let i = 0; i <= tubular; i++) {
      const u = i / tubular;
      const ax = this.axis.getPointAt(u, _a);
      const r = this.radius.getPointAt(u).x;
      for (let j = 0; j <= radial; j++) {
        const k = i * (radial + 1) + j;
        // TubeGeometry puts the ring on a unit radius round the axis: scale it to this ring's radius
        _b.fromBufferAttribute(pos, k).sub(ax).multiplyScalar(r);
        // a flat floor, and a bumpy rock wall
        const wob = 1 + Math.sin(u * 61 + j * 1.7) * 0.06 + Math.sin(u * 23 - j * 2.3) * 0.05;
        _b.x *= wob;
        _b.z *= wob;
        let up = _b.y / Math.max(r, 1e-3);
        if (_b.y < -FLOOR * r) {
          _b.y = -FLOOR * r;
          up = -1;
        }
        const lx = ax.x + _b.x;
        const h = ax.y + _b.y;
        const lz = ax.z + _b.z;
        this.world(lx, h, lz, _c);
        pos.setXYZ(k, _c.x, _c.y, _c.z);
        // moss on the floor and low on the walls, stone above
        const m = smooth(-0.2, -0.65, up);
        c.copy(stone).lerp(stoneD, smooth(0.2, 0.9, up)).lerp(Math.sin(lx * 1.3 + lz * 0.9) > 0.3 ? mossL : moss, m);
        colors.set([c.r, c.g, c.b], k * 3);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /**
   * The hillside round the mouth: a mossy face across the ravine's end with the opening in it. The
   * ground is a heightmap, so it cannot make that face itself (it would slope across the opening).
   */
  facade(material: THREE.Material): THREE.Mesh {
    const m = this.mouth;
    const n = this.samples[1].l;
    const fl = Math.hypot(n.x - m.l.x, n.z - m.l.z);
    const fx = (n.x - m.l.x) / fl;
    const fz = (n.z - m.l.z) / fl;
    const floor = m.l.y - FLOOR * m.r;
    const W = 7;
    // the outline: the hill's line just behind the face along the top, and under the floor below
    const shape = new THREE.Shape();
    const steps = 14;
    shape.moveTo(-W, floor - 0.6);
    for (let i = 0; i <= steps; i++) {
      const sd = -W + (2 * W * i) / steps;
      const lx = m.l.x - fz * sd + fx * 1.2;
      const lz = m.l.z + fx * sd + fz * 1.2;
      shape.lineTo(sd, this.shape(lx, lz, this.g0) - 0.15);
    }
    shape.lineTo(W, floor - 0.6);
    shape.lineTo(-W, floor - 0.6);
    // the opening: the tube's first ring (a little inside it, so its edge stays hidden)
    const hole = new THREE.Path();
    const ring = 20;
    for (let i = 0; i <= ring; i++) {
      const a = (i / ring) * Math.PI * 2;
      const r = m.r * 0.96;
      hole.lineTo(Math.cos(a) * r, Math.max(m.l.y + Math.sin(a) * r, floor - 0.3));
    }
    shape.holes.push(hole);
    const geo = new THREE.ShapeGeometry(shape, 1);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const moss = new THREE.Color(0x52b032);
    const stone = new THREE.Color(0x5a5470);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const sd = pos.getX(i);
      const h = pos.getY(i);
      // a little in front of the mouth, so the ground's torn edge is behind the face
      const lx = m.l.x - fz * sd - fx * 0.2;
      const lz = m.l.z + fx * sd - fz * 0.2;
      this.world(lx, h, lz, _c);
      pos.setXYZ(i, _c.x, _c.y, _c.z);
      const rim = Math.hypot(sd, h - m.l.y) / m.r;
      c.copy(stone).lerp(moss, smooth(1.05, 1.6, rim));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Face the ravine (the material is double-sided, so a face turned the other way would be lit
    // from behind), then tilt the normals up: a mossy hillside under the open sky, lit like the
    // hill round it, not a dark wall facing sideways.
    const out = this.world(m.l.x - fx, m.l.y, m.l.z - fz, _a).sub(this.world(m.l.x, m.l.y, m.l.z, _b)).normalize();
    geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    let facing = 0;
    for (let i = 0; i < nrm.count; i++) facing += nrm.getX(i) * out.x + nrm.getY(i) * out.y + nrm.getZ(i) * out.z;
    const idx = geo.getIndex();
    if (facing < 0 && idx) {
      for (let i = 0; i < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, b);
      }
      geo.computeVertexNormals();
    }
    const C = this.globe.c;
    for (let i = 0; i < nrm.count; i++) {
      _b.fromBufferAttribute(nrm, i).multiplyScalar(0.45);
      _a.fromBufferAttribute(pos, i).sub(C).normalize();
      _b.add(_a).normalize();
      nrm.setXYZ(i, _b.x, _b.y, _b.z);
    }
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'caveFace';
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Drops the ground's triangles that lie inside the tube (that opens the cave's mouth). */
  cutGround(geo: THREE.BufferGeometry): void {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const idx = geo.getIndex();
    if (!idx) return;
    const C = this.globe.c;
    const keep: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      _a.fromBufferAttribute(pos, a).add(_b.fromBufferAttribute(pos, b)).add(_c.fromBufferAttribute(pos, c)).divideScalar(3);
      const h = _a.distanceTo(C) - this.globe.r;
      const l = this.local(_a.sub(C).normalize(), _b);
      const q = this.at(l.x, l.z);
      // (just in front of the mouth, the hillside's slope down would hang across the opening, but
      // the ravine's floor stays)
      // (and just inside, the slope's flaps that would hang down into the opening)
      const over = q && q.s.u < 0.07 ? 1.6 : 0.3;
      if (q && h > q.floor + (q.front ? 0.25 : -0.3) && h < q.ceil + over && q.d < q.s.r + 0.3) continue;
      keep.push(a, b, c);
    }
    geo.setIndex(keep);
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
