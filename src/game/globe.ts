import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A small round planet: a cube-sphere grid of heights around a centre below the landing pad.
// The pad sits on top (the planet's "north pole" is world +y through the origin), so the world
// near the pad looks just like a flat landing zone, and walking straight on takes you round.
//
// Things are still placed with flat map coordinates (x, z) around the pad, read as an azimuthal
// map: the distance from the pad is the distance walked along the ground, the angle is the
// compass direction. A local frame does the same around any other point (a place's centre), so
// a builder can lay things out in metres without caring how the ground curves under them.

const Y = new THREE.Vector3(0, 1, 0);

/** The six cube faces: outward normal n and tangent axes a, b (a x b = n, so triangles face out). */
const FACES: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
  [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
  [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
  [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1)],
  [new THREE.Vector3(0, -1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1)],
  [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
  [new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
];
const Q4 = Math.PI / 4;

/** A map frame: (x, z) offsets from (cx, cz), laid round the sphere from direction d. */
export interface MapFrame {
  cx: number;
  cz: number;
  d: THREE.Vector3;
  q: THREE.Quaternion;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Globe {
  /** The planet's centre (the pad is on top, at the origin). */
  readonly c: THREE.Vector3;
  /** Cells per cube-face edge. */
  readonly n: number;
  private readonly h: Float32Array[] = [];
  readonly pad: MapFrame = { cx: 0, cz: 0, d: new THREE.Vector3(0, 1, 0), q: new THREE.Quaternion() };

  constructor(readonly r: number) {
    this.c = new THREE.Vector3(0, -r, 0);
    // about 2.3 m between grid points
    this.n = Math.max(24, Math.ceil((Math.PI * r) / 2 / 2.3));
  }

  // ------------------------------------------------------------------ directions and map frames

  /** The direction (unit, from the centre) of map point (x, z) in frame f. */
  dirOf(f: MapFrame, x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const dx = x - f.cx;
    const dz = z - f.cz;
    const s = Math.hypot(dx, dz);
    if (s < 1e-9) return out.copy(f.d);
    const t = _a.set(dx / s, 0, dz / s).applyQuaternion(f.q);
    const th = s / this.r;
    return out.copy(f.d).multiplyScalar(Math.cos(th)).addScaledVector(t, Math.sin(th)).normalize();
  }

  /** A frame centred on map point (x, z) of frame f, with its axes carried over along the ground. */
  frameAt(f: MapFrame, x: number, z: number): MapFrame {
    const d = this.dirOf(f, x, z);
    return { cx: x, cz: z, d, q: this.quatOf(f, x, z) };
  }

  /** Turns +y to the ground's up at (x, z), keeping the frame's compass (for objects placed there). */
  quatOf(f: MapFrame, x: number, z: number, out = new THREE.Quaternion()): THREE.Quaternion {
    const d = this.dirOf(f, x, z, _b);
    return out.setFromUnitVectors(f.d, d).multiply(f.q);
  }

  /** World point at height y (above the base radius) over map point (x, z). */
  toWorld(f: MapFrame, x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    this.dirOf(f, x, z, out);
    return out.multiplyScalar(this.r + y).add(this.c);
  }

  /** The pad map coordinates (x, height, z) of a world point. */
  toMap(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const d = _a.subVectors(p, this.c);
    const len = d.length();
    d.divideScalar(len || 1);
    const th = Math.acos(THREE.MathUtils.clamp(d.y, -1, 1));
    const hz = Math.hypot(d.x, d.z);
    if (hz < 1e-9) return out.set(th > 1 ? Math.PI * this.r : 0, len - this.r, 0);
    return out.set((d.x / hz) * th * this.r, len - this.r, (d.z / hz) * th * this.r);
  }

  up(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return out.subVectors(p, this.c).normalize();
  }

  /** Height of a world point above the base radius. */
  alt(p: THREE.Vector3): number {
    return p.distanceTo(this.c) - this.r;
  }

  /** Moves p (along its up) to height a above the base radius. */
  setAlt(p: THREE.Vector3, a: number): THREE.Vector3 {
    _a.subVectors(p, this.c).normalize();
    return p.copy(this.c).addScaledVector(_a, this.r + a);
  }

  /** Distance along the ground between two directions (unit vectors). */
  arc(d1: THREE.Vector3, d2: THREE.Vector3): number {
    return Math.acos(THREE.MathUtils.clamp(d1.dot(d2), -1, 1)) * this.r;
  }

  /** Steps from direction d along tangent t (unit) by s metres of ground. */
  step(d: THREE.Vector3, t: THREE.Vector3, s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const th = s / this.r;
    return out.copy(d).multiplyScalar(Math.cos(th)).addScaledVector(t, Math.sin(th)).normalize();
  }

  /** The unit tangent at d pointing towards direction e (any tangent if they coincide). */
  towards(d: THREE.Vector3, e: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    out.copy(e).addScaledVector(d, -e.dot(d));
    if (out.lengthSq() < 1e-12) out.set(1, 0, 0).addScaledVector(d, -d.x);
    if (out.lengthSq() < 1e-12) out.set(0, 0, 1).addScaledVector(d, -d.z);
    return out.normalize();
  }

  /** Orientation with +y along up and +z along fwd (both unit; fwd lies in the tangent plane). */
  static basis(up: THREE.Vector3, fwd: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    const x = _a.crossVectors(up, fwd).normalize();
    const z = _b.crossVectors(x, up).normalize();
    return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
  }

  // ------------------------------------------------------------------ heights

  /** Fills the height grid from a function of direction. */
  build(height: (d: THREE.Vector3) => number): void {
    const N = this.n;
    const d = new THREE.Vector3();
    for (let f = 0; f < 6; f++) {
      const H = new Float32Array((N + 1) * (N + 1));
      for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++) {
          this.gridDir(f, i, j, d);
          H[j * (N + 1) + i] = height(d);
        }
      }
      this.h[f] = H;
    }
  }

  /** Raises the finished ground by f (metres at a direction), in the height grid and in its drawn mesh alike. */
  raise(f: (d: THREE.Vector3) => number, geo: THREE.BufferGeometry, paint?: (i: number, h: number) => void): void {
    const N = this.n;
    const d = new THREE.Vector3();
    for (let k = 0; k < 6; k++) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) this.h[k][j * (N + 1) + i] += f(this.gridDir(k, i, j, d));
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const up = d.fromBufferAttribute(p, i).sub(this.c);
      const len = up.length();
      const h = f(up.divideScalar(len));
      if (h <= 0) continue;
      up.multiplyScalar(len + h).add(this.c);
      p.setXYZ(i, up.x, up.y, up.z);
      paint?.(i, h);
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  private gridDir(f: number, i: number, j: number, out: THREE.Vector3): THREE.Vector3 {
    const [n, a, b] = FACES[f];
    const u = Math.tan((-1 + (2 * i) / this.n) * Q4);
    const v = Math.tan((-1 + (2 * j) / this.n) * Q4);
    return out.copy(n).addScaledVector(a, u).addScaledVector(b, v).normalize();
  }

  /** Ground height over direction d (unit), matching the drawn triangles. */
  heightAt(d: THREE.Vector3): number {
    const ax = Math.abs(d.x);
    const ay = Math.abs(d.y);
    const az = Math.abs(d.z);
    let f: number;
    if (ax >= ay && ax >= az) f = d.x > 0 ? 0 : 1;
    else if (ay >= az) f = d.y > 0 ? 2 : 3;
    else f = d.z > 0 ? 4 : 5;
    const [n, a, b] = FACES[f];
    const dn = d.dot(n);
    const N = this.n;
    const fu = ((Math.atan(d.dot(a) / dn) / Q4 + 1) / 2) * N;
    const fv = ((Math.atan(d.dot(b) / dn) / Q4 + 1) / 2) * N;
    const i = Math.min(N - 1, Math.max(0, Math.floor(fu)));
    const j = Math.min(N - 1, Math.max(0, Math.floor(fv)));
    const tu = Math.min(1, Math.max(0, fu - i));
    const tv = Math.min(1, Math.max(0, fv - j));
    const H = this.h[f];
    const r = N + 1;
    const h00 = H[j * r + i];
    const h10 = H[j * r + i + 1];
    const h01 = H[(j + 1) * r + i];
    const h11 = H[(j + 1) * r + i + 1];
    if (tu >= tv) return h00 + (h10 - h00) * tu + (h11 - h10) * tv;
    return h00 + (h11 - h01) * tu + (h01 - h00) * tv;
  }

  /** Ground height under a world point. */
  heightUnder(p: THREE.Vector3): number {
    return this.heightAt(_b.subVectors(p, this.c).normalize());
  }

  /** The planet's surface as one mesh (positions and normals; colours are added by the caller). */
  geometry(): THREE.BufferGeometry {
    const N = this.n;
    const pos: number[] = [];
    const idx: number[] = [];
    const d = new THREE.Vector3();
    for (let f = 0; f < 6; f++) {
      const base = pos.length / 3;
      const H = this.h[f];
      for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++) {
          this.gridDir(f, i, j, d);
          const rr = this.r + H[j * (N + 1) + i];
          pos.push(this.c.x + d.x * rr, this.c.y + d.y * rr, this.c.z + d.z * rr);
        }
      }
      const r = N + 1;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const v00 = base + j * r + i;
          const v10 = v00 + 1;
          const v01 = v00 + r;
          const v11 = v01 + 1;
          idx.push(v00, v10, v11, v00, v11, v01);
        }
      }
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    // one vertex where faces meet, so the shading has no seams
    g = mergeVertices(g, 1e-3);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  /** Rotation that carries the local frame at `from` to `to` (both unit directions). */
  static carry(from: THREE.Vector3, to: THREE.Vector3, out = _q): THREE.Quaternion {
    return out.setFromUnitVectors(from, to);
  }
}

export const UP_Y = Y;
