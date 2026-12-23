import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COLORS, basic, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { facing, makeGhost } from './board';
import type { PlanetId } from './planets';
import type { Surface } from './surface';

// Round the world: one ride on each planet, straight on until you are back where you began. The
// gates stand on a great circle that is picked where the ground is most open; between them you
// choose your own line, because the fast one goes where the hills help you. Go through the first
// gate to start, from either side. A gate you go past costs three seconds, and the ride goes on.
// Your best ride comes along as a ghost.

export interface LapDef {
  planet: PlanetId;
  /** Seconds for the gold star: about what a practised rider needs who uses the hills well (tests/board.mjs). */
  par: number;
}

export const LAPS: Record<PlanetId, LapDef> = {
  pebble: { planet: 'pebble', par: 31 },
  bloom: { planet: 'bloom', par: 34 },
  frost: { planet: 'frost', par: 32 },
  dune: { planet: 'dune', par: 39 },
};

/** Half the way between the posts (metres), and what missing a gate costs (seconds). */
export const HALF = 5.2;
export const MISS = 3;
/** How long you can be off the board before the ride is over (seconds). */
const GRACE = 8;
/** Seconds between the points kept of the best ride. */
const KEEP = 0.5;

export interface LapEvent {
  kind: 'start' | 'gate' | 'miss' | 'done' | 'over';
  time: number;
}

interface Gate {
  p: THREE.Vector3;
  d: THREE.Vector3;
  /** Along the ride. */
  t: THREE.Vector3;
  g: THREE.Group;
  /** Lit while it is the next one. */
  lamps: THREE.Mesh[];
  idle: THREE.Mesh[];
}

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

export class Lap {
  readonly gates: Gate[] = [];
  running = false;
  time = 0;
  /** Gates passed (or missed) since the start; the next one is this many further on. */
  passed = 0;
  missed = 0;
  /** 1 or -1: which way round. */
  private way = 1;
  private offFor = 0;
  private readonly rec: number[] = [];
  private keepIn = 0;
  private readonly ghost = makeGhost();
  /** The best ride so far, as map points round the pad every half second. */
  best: number[] | null = null;
  /** Set when a ride is finished, for the save. */
  last: number[] = [];

  constructor(
    readonly def: LapDef,
    private readonly surf: Surface,
  ) {
    this.build();
    this.ghost.visible = false;
    surf.scene.add(this.ghost);
    this.show(false);
  }

  /** Finds the most open way round and puts the gates up. */
  private build(): void {
    const { surf } = this;
    const g = surf.globe;
    const round = Math.PI * 2 * g.r;
    const n = Math.round(round / 42);
    const pad = new THREE.Vector3(0, 1, 0);
    let best: { cost: number; ds: THREE.Vector3[] } | null = null;
    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      // a circle right round the planet that passes 26 m from the pad
      const near = g.step(pad, out, 26);
      const along = new THREE.Vector3().crossVectors(out, pad).normalize();
      const side = new THREE.Vector3().crossVectors(near, along);
      const ds: THREE.Vector3[] = [];
      let cost = 0;
      for (let i = 0; i < n; i++) {
        const at = g.step(near, along, (i / n) * round);
        let got: THREE.Vector3 | null = null;
        for (const o of [0, 4, -4, 8, -8, 12, -12, 16, -16]) {
          const d = g.step(at, side, o);
          if (surf.isOpen(d, HALF + 1.2)) {
            got = d;
            cost += Math.abs(o) * 0.3;
            break;
          }
        }
        if (!got) {
          cost += 200;
          got = at;
        }
        ds.push(got);
      }
      // what stands in the straight line between gates
      for (let i = 0; i < n; i++) {
        const t = g.towards(ds[i], ds[(i + 1) % n]);
        const l = g.arc(ds[i], ds[(i + 1) % n]);
        for (let s = 4; s < l - 3; s += 3) if (!surf.isOpen(g.step(ds[i], t, s, _v), 1.8)) cost += 8;
      }
      if (!best || cost < best.cost) best = { cost, ds };
    }
    const ds = best!.ds;
    this.waves(ds);
    ds.forEach((d, i) => {
      const next = ds[(i + 1) % ds.length];
      const prev = ds[(i + ds.length - 1) % ds.length];
      const t = g.towards(d, next).sub(g.towards(d, prev, _w));
      t.addScaledVector(d, -t.dot(d)).normalize();
      this.gates.push(this.gate(d, t, i === 0));
    });
  }

  /**
   * Waves in the ground between the gates, to gain speed on and to fly from: a row of three, then
   * a big one by itself, and so on. They are part of the ground: anyone can walk over them. Where
   * something stands in the way there is none.
   */
  private waves(ds: THREE.Vector3[]): void {
    const { surf } = this;
    const g = surf.globe;
    const made: { d: THREE.Vector3; t: THREE.Vector3; s: THREE.Vector3; h: number; l: number }[] = [];
    ds.forEach((a, i) => {
      const b = ds[(i + 1) % ds.length];
      const t = g.towards(a, b);
      const len = g.arc(a, b);
      const row = i % 2 === 0 ? { n: 3, h: 1.7, l: 11 } : { n: 1, h: 3, l: 19 };
      for (let k = 0; k < row.n; k++) {
        const at = len / 2 + (k - (row.n - 1) / 2) * row.l;
        const d = g.step(a, t, at);
        if (!surf.isOpen(d, 3.4) || !surf.isOpen(g.step(a, t, at - row.l * 0.4, _v), 2.4) || !surf.isOpen(g.step(a, t, at + row.l * 0.4, _v), 2.4) || surf.occupied(d, 6.5)) continue;
        const td = g.towards(d, b);
        made.push({ d, t: td, s: new THREE.Vector3().crossVectors(d, td), h: row.h, l: row.l });
      }
    });
    this.waveAt = made.map((m) => m.d);
    const R = g.r;
    surf.raise((d) => {
      let h = 0;
      for (const m of made) {
        if (d.dot(m.d) < 0.9) continue;
        const x = (d.dot(m.t) * R) / (m.l / 2);
        const z = Math.abs(d.dot(m.s) * R);
        if (Math.abs(x) >= 1 || z >= 9) continue;
        const c = Math.cos((x * Math.PI) / 2);
        // rounded across, like a dune
        const e = z < 1.5 ? 1 : Math.cos(((z - 1.5) / 7.5) * (Math.PI / 2));
        h = Math.max(h, m.h * c * c * e * e);
      }
      return h;
    });
  }
  /** Where the waves are (tests). */
  waveAt: THREE.Vector3[] = [];

  private gate(d: THREE.Vector3, t: THREE.Vector3, first: boolean): Gate {
    const { surf } = this;
    const G = surf.globe;
    const g = new THREE.Group();
    const p = d.clone().multiplyScalar(G.r + G.heightAt(d)).add(G.c);
    g.position.copy(p);
    facing(d, t, g.quaternion);
    const inv = g.quaternion.clone().invert();
    const side = new THREE.Vector3().crossVectors(d, t).normalize();
    const lamps: THREE.Mesh[] = [];
    const idle: THREE.Mesh[] = [];
    const tops: THREE.Vector3[] = [];
    for (const s of [-1, 1]) {
      // each post on its own ground
      const fd = G.step(d, side, s * HALF);
      const foot = fd.clone().multiplyScalar(G.r + G.heightAt(fd)).add(G.c);
      const l = foot.sub(p).applyQuaternion(inv);
      const pole = mesh(sharedGeo('lapPole', () => new THREE.CylinderGeometry(0.1, 0.16, 4.6, 8).translate(0, 1.7, 0)), toon(first ? COLORS.coral : 0xf4efff, { rough: 0.5 }), l.x, l.y, l.z);
      pole.castShadow = true;
      const band = mesh(sharedGeo('lapBand', () => new THREE.CylinderGeometry(0.145, 0.15, 0.5, 8)), toon(first ? 0xfff3dc : COLORS.coral), l.x, l.y + 1.5, l.z);
      const on = mesh(sphereGeo(0.42), basic(0xffd23f), l.x, l.y + 4.2, l.z);
      const off = mesh(sphereGeo(0.28), toon(0xcfc6ea), l.x, l.y + 4.2, l.z);
      lamps.push(on);
      idle.push(off);
      tops.push(new THREE.Vector3(l.x, l.y + 4, l.z));
      g.add(pole, band, on, off);
    }
    // little flags on a line that hangs between the posts
    const line = new THREE.QuadraticBezierCurve3(tops[0], tops[0].clone().add(tops[1]).multiplyScalar(0.5).add(_v.set(0, -0.9, 0)), tops[1]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(line, 14, 0.03, 5), toon(0x4a4668)));
    (g.children[g.children.length - 1] as THREE.Mesh).userData.ownGeo = true;
    const flags = first ? 11 : 7;
    const cols = [COLORS.coral, COLORS.candyYellow, COLORS.mint, COLORS.sky];
    for (let i = 0; i < flags; i++) {
      const at = line.getPoint((i + 1) / (flags + 1));
      const f = mesh(
        sharedGeo('lapFlag', () => {
          const s = new THREE.Shape();
          s.moveTo(-0.3, 0).lineTo(0.3, 0).lineTo(0, -0.62).closePath();
          return new THREE.ShapeGeometry(s);
        }),
        flagMat(cols[i % 4]),
        at.x,
        at.y,
        at.z,
      );
      g.add(f);
    }
    if (first) {
      // the start says so: a board on a sign above the line
      const sign = mesh(sharedGeo('lapSign', () => new RoundedBoxGeometry(1.7, 1.15, 0.14, 2, 0.06)), toon(COLORS.candyYellow), 0, tops[0].clone().add(tops[1]).y * 0.5 + 0.5, 0);
      g.add(sign);
      const ball = mesh(sphereGeo(0.3), toon(COLORS.sky), 0, sign.position.y, 0);
      const ring = mesh(sharedGeo('lapSignRing', () => new THREE.TorusGeometry(0.5, 0.06, 6, 28)), toon(COLORS.coral), 0, sign.position.y, 0);
      ring.rotation.set(1.2, 0.35, 0);
      g.add(ball, ring);
    }
    this.surf.scene.add(g);
    return { p, d, t, g, lamps, idle };
  }

  /** The gates are only in sight while you ride (the first one always, once you have the board). */
  show(have: boolean): void {
    this.gates.forEach((q, i) => {
      q.g.visible = have && (i === 0 || this.running);
      const next = this.running ? q === this.nextGate : i === 0;
      for (const m of q.lamps) m.visible = next;
      for (const m of q.idle) m.visible = !next;
    });
  }

  get count(): number {
    return this.gates.length;
  }

  private at(k: number): Gate {
    const n = this.gates.length;
    return this.gates[(((k * this.way) % n) + n) % n];
  }

  get nextGate(): Gate {
    return this.running ? this.at(this.passed + 1) : this.gates[0];
  }

  /** The time so far with what was missed added. */
  get total(): number {
    return this.time + this.missed * MISS;
  }

  /** Did the step from a to b go through this gate's plane? 1 between the posts, -1 past it, 0 no. */
  private through(q: Gate, a: THREE.Vector3, b: THREE.Vector3): 0 | 1 | -1 {
    if (a.distanceToSquared(b) > 9) return 0; // put somewhere else, not ridden there
    const da = _u.subVectors(a, q.p).dot(q.t);
    const db = _v.subVectors(b, q.p).dot(q.t);
    if (da * db > 0 || da === db) return 0;
    const at = _w.copy(a).lerp(b, da / (da - db)).sub(q.p);
    const up = at.dot(q.d);
    const side = Math.sqrt(Math.max(0, at.lengthSq() - up * up));
    if (side > 45 || up < -20 || up > 30) return 0;
    return side < HALF + 0.3 ? 1 : -1;
  }

  /** Which way over the plane (1 with the ride, -1 against). */
  private dir(q: Gate, a: THREE.Vector3, b: THREE.Vector3): number {
    return Math.sign(_u.subVectors(b, a).dot(q.t)) || 1;
  }

  update(dt: number, pl: { riding: boolean; foot: boolean; pos: THREE.Vector3; prev: THREE.Vector3; slow: number }): LapEvent | null {
    const first = this.gates[0];
    if (!this.running) {
      if (!pl.riding || this.through(first, pl.prev, pl.pos) !== 1) return null;
      this.way = this.dir(first, pl.prev, pl.pos);
      this.running = true;
      this.time = this.passed = this.missed = this.offFor = this.keepIn = 0;
      this.rec.length = 0;
      return { kind: 'start', time: 0 };
    }
    this.time += dt;
    this.keepIn -= dt;
    if (this.keepIn <= 0) {
      this.keepIn += KEEP;
      const m = this.surf.globe.toMap(pl.pos, _v);
      this.rec.push(...[m.x, m.y, m.z].map((x) => Math.round(x * 10) / 10));
    }
    this.moveGhost();
    this.offFor = pl.riding ? 0 : this.offFor + dt;
    if (!pl.foot || this.offFor > GRACE * pl.slow || this.time > 300) return this.stop('over');
    const q = this.nextGate;
    // (against the ride does not count)
    const hit = this.dir(q, pl.prev, pl.pos) === this.way ? this.through(q, pl.prev, pl.pos) : 0;
    if (!hit) return null;
    this.passed++;
    if (hit < 0) this.missed++;
    if (this.passed >= this.count) return this.stop('done');
    return { kind: hit > 0 ? 'gate' : 'miss', time: this.total };
  }

  private stop(kind: 'done' | 'over'): LapEvent {
    this.running = false;
    this.ghost.visible = false;
    this.last = [...this.rec];
    return { kind, time: this.total };
  }

  /** The ghost only comes along when you ride the way it did. */
  private moveGhost(): void {
    const b = this.best;
    const G = this.surf.globe;
    const k = this.time / KEEP;
    const i = Math.floor(k) * 3;
    if (!b || i + 5 >= b.length) {
      this.ghost.visible = false;
      return;
    }
    const a = G.toWorld(G.pad, b[i], b[i + 1], b[i + 2], _u);
    const c = G.toWorld(G.pad, b[i + 3], b[i + 4], b[i + 5], _v);
    // a ride the other way round: no ghost
    const way = Math.sign(_w.subVectors(G.toWorld(G.pad, b[9] ?? b[3], b[10] ?? b[4], b[11] ?? b[5], new THREE.Vector3()), this.gates[0].p).dot(this.gates[0].t)) || 1;
    this.ghost.visible = way === this.way;
    if (c.distanceToSquared(a) > 0.01) {
      const up = G.up(a, new THREE.Vector3());
      facing(up, G.towards(up, G.up(c, new THREE.Vector3())), this.ghost.quaternion);
    }
    this.ghost.position.copy(a).lerp(c, k - Math.floor(k));
  }

  text(best: number | undefined): string | null {
    if (!this.running) return null;
    return `⏱ ${this.total.toFixed(1)} s<small>${this.passed}/${this.count} · 🌟 ${this.def.par} s${best !== undefined ? ` · ⭐ ${best.toFixed(1)} s` : ''}</small>`;
  }
}

const flags = new Map<number, THREE.Material>();
function flagMat(c: number): THREE.Material {
  let m = flags.get(c);
  if (!m) {
    m = toon(c).clone();
    m.side = THREE.DoubleSide;
    flags.set(c, m);
  }
  return m;
}
