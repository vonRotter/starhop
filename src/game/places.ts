import * as THREE from 'three';
import { SeededRandom } from '../core/math';
import { COLORS, basic, darken, faceted, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import type { PlanetId, ResourceId } from './planets';

// Places: hand-built landmarks spread around every landing zone, so each direction has
// something to walk to. Each one has an echo stone that tells a little of the planet's
// story and holds a small cache. Undiscovered places show a faint light column.

export interface PlaceDef {
  id: string;
  planet: PlanetId;
  x: number;
  z: number;
  /** Walk this close to the centre to discover it. */
  r: number;
  icon: string;
  cache: [ResourceId, number];
  /** The echo stone sits up high: you need the jetpack. */
  high?: boolean;
  /** Terrain shaping: dig a bowl of this depth (m) and radius (ponds, springs). */
  dig?: { r: number; depth: number };
  /** Flatten the ground under a building of this radius. */
  flat?: number;
}

export const PLACES: PlaceDef[] = [
  // Pebble: the home world. Craters at (-60, 40), (70, -50), (-40, -90) and (100, 70).
  { id: 'stargazer', planet: 'pebble', x: 4, z: -110, r: 13, icon: '🔭', cache: ['crystal', 2], flat: 9 },
  { id: 'glowhollow', planet: 'pebble', x: 70, z: -50, r: 14, icon: '🍄', cache: ['crystal', 1] },
  { id: 'meteor', planet: 'pebble', x: 100, z: 70, r: 13, icon: '☄️', cache: ['crystal', 2] },
  { id: 'lander', planet: 'pebble', x: -60, z: 40, r: 13, icon: '🪂', cache: ['fruit', 1] },
  { id: 'spire', planet: 'pebble', x: -30, z: 114, r: 11, icon: '🗼', cache: ['crystal', 2], high: true },
  // Bloom: Bolt camps at (-34, 26).
  { id: 'greattree', planet: 'bloom', x: 86, z: -56, r: 14, icon: '🌳', cache: ['fruit', 3], flat: 7 },
  { id: 'bouncemeadow', planet: 'bloom', x: -76, z: -82, r: 14, icon: '🍄', cache: ['fruit', 2], flat: 10 },
  { id: 'singingring', planet: 'bloom', x: 96, z: 64, r: 12, icon: '🌸', cache: ['crystal', 1], flat: 9 },
  { id: 'pond', planet: 'bloom', x: -14, z: 118, r: 14, icon: '💧', cache: ['fruit', 2], dig: { r: 14, depth: 2.2 } },
  // Frost: geyser 0 at (26, -14), the first ice patch at (-22, 18).
  { id: 'giant', planet: 'frost', x: -94, z: -58, r: 14, icon: '🧊', cache: ['ice', 2], flat: 9 },
  { id: 'hotspring', planet: 'frost', x: 74, z: 74, r: 12, icon: '♨️', cache: ['ice', 1], dig: { r: 12, depth: 2 } },
  { id: 'tunnel', planet: 'frost', x: -64, z: 98, r: 12, icon: '💠', cache: ['crystal', 1], flat: 11 },
  { id: 'needle', planet: 'frost', x: 114, z: -36, r: 11, icon: '✨', cache: ['ice', 2], high: true, flat: 5 },
  // Dune: the probe at (92, -78); Bolt's gears at (-85, 55), (35, 112) and (-95, -72).
  // The glass field lies far round, in the glass desert on the other side of the planet.
  { id: 'sandship', planet: 'dune', x: -18, z: -118, r: 14, icon: '⛵', cache: ['crystal', 2], flat: 12 },
  { id: 'oasis', planet: 'dune', x: 104, z: 40, r: 12, icon: '🌴', cache: ['fruit', 2], dig: { r: 13, depth: 2 } },
  { id: 'sunstones', planet: 'dune', x: -116, z: 6, r: 12, icon: '🗿', cache: ['crystal', 1], flat: 11 },
  { id: 'glassfield', planet: 'dune', x: 212, z: -133, r: 12, icon: '🔮', cache: ['crystal', 3] },
  { id: 'nursery', planet: 'dune', x: -58, z: 104, r: 12, icon: '🪼', cache: ['fruit', 1], dig: { r: 10, depth: 1.8 } },
];

export const placesOn = (p: PlanetId): PlaceDef[] => PLACES.filter((x) => x.planet === p);

export interface PlaceCollider {
  x: number;
  z: number;
  r: number;
  top: number;
  bottom: number;
}

/** What a place builder may use from the landing zone. */
export interface PlaceCtx {
  /** Collects what a place adds; laid out with map coordinates around the place's centre. */
  scene: THREE.Object3D;
  height(x: number, z: number): number;
  colliders: PlaceCollider[];
  /** Standing here refills the air meter. */
  airSpots: { x: number; z: number; r: number }[];
  /** Water to swim in: a pool's centre, radius and surface height. */
  waters: { x: number; z: number; r: number; level: number }[];
  /** Springy caps: landing on one throws you high. */
  bouncePads: { x: number; z: number; top: number; r: number }[];
  /** Flowers that sing a note when you walk past. */
  chimes: { x: number; z: number; note: number; cool: number; head: THREE.Object3D }[];
  /** Things that bob or spin: animated each frame. */
  movers: { o: THREE.Object3D; kind: 'bob' | 'spin' | 'sway'; base: number; phase: number; amp: number }[];
  /** Spots that puff steam or sparkles. */
  puffs: { p: THREE.Vector3; color: number; rate: number; up: number }[];
  /** Things you can use (E): stand within r of (x, y, z). Parts are what the game animates. */
  uses: PlaceUseDef[];
  /** Called before a place is built (the ground's frame moves to its centre)... */
  begin(def: PlaceDef): void;
  /** ...and after: sets it onto the planet. Returns the echo stone's and the centre's world points. */
  end(stone: THREE.Vector3): { stonePos: THREE.Vector3; centre: THREE.Vector3 };
}

/** What a usable thing in a place does (see the game's `useThing`). */
export type UseKind = 'scope' | 'knock' | 'sundisc' | 'lander';

export interface PlaceUseDef {
  kind: UseKind;
  place: string;
  x: number;
  y: number;
  z: number;
  r: number;
  parts: Record<string, THREE.Object3D>;
}

export interface PlaceRt {
  def: PlaceDef;
  stone: THREE.Group;
  stonePos: THREE.Vector3;
  /** World point of the centre, on the ground. */
  centre: THREE.Vector3;
  beam: THREE.Mesh;
}

/** Terrain change for places on this planet at (x, z): added to the height. */
export function placeShape(planet: PlanetId, dist: (p: PlaceDef) => number, h: number, centre: (p: PlaceDef) => number): number {
  for (const p of PLACES) {
    if (p.planet !== planet) continue;
    const d = dist(p);
    if (p.dig && d < p.dig.r * 1.4) {
      const t = d / p.dig.r;
      // a soft bowl with a gentle lip
      h -= t < 1 ? p.dig.depth * (1 - t * t) * (1 - t * t) : 0;
    }
    if (p.flat && d < p.flat * 1.6) {
      const k = d < p.flat ? 1 : 1 - (d - p.flat) / (p.flat * 0.6);
      h += (centre(p) - h) * k * 0.9;
    }
  }
  return h;
}

// ------------------------------------------------------------------ shared pieces

function echoStone(): THREE.Group {
  const g = new THREE.Group();
  const base = mesh(sharedGeo('echoBase', () => faceted(new THREE.CylinderGeometry(0.7, 0.95, 0.5, 7))), toon(0x5c6a8a));
  base.position.y = 0.25;
  base.castShadow = true;
  const gem = mesh(sharedGeo('echoGem', () => faceted(new THREE.OctahedronGeometry(0.45, 0).scale(1, 1.6, 1))), toon(0x7ff6ff, { emissive: 0x2a8a9a, rough: 0.15 }));
  gem.position.y = 1.5;
  gem.name = 'gem';
  const ring = mesh(sharedGeo('echoRing', () => new THREE.TorusGeometry(0.75, 0.05, 6, 28)), basic(0xbffcff));
  ring.position.y = 1.5;
  ring.rotation.x = Math.PI / 2;
  ring.name = 'ring';
  const ring2 = mesh(sharedGeo('echoRing2', () => new THREE.TorusGeometry(0.55, 0.04, 6, 24)), basic(0xffe9a8));
  ring2.position.y = 1.5;
  ring2.name = 'ring2';
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x7ff6ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
  glow.scale.setScalar(3);
  glow.position.y = 1.5;
  glow.name = 'glow';
  g.add(base, gem, ring, ring2, glow);
  return g;
}

/** Marks an echo stone as heard: dimmer, slower. */
export function hushStone(g: THREE.Group): void {
  const glow = g.getObjectByName('glow') as THREE.Sprite | undefined;
  if (glow) (glow.material as THREE.SpriteMaterial).opacity = 0.25;
  g.userData.heard = true;
}

export function animateStone(g: THREE.Group, time: number): void {
  const s = g.userData.heard ? 0.3 : 1;
  const gem = g.getObjectByName('gem');
  if (gem) {
    gem.position.y = 1.5 + Math.sin(time * 1.6) * 0.12;
    gem.rotation.y = time * 0.8 * s;
  }
  const r = g.getObjectByName('ring');
  if (r) r.rotation.z = time * 1.3 * s;
  const r2 = g.getObjectByName('ring2');
  if (r2) r2.rotation.x = time * 1.9 * s;
}

function solid(ctx: PlaceCtx, x: number, z: number, r: number, top: number, bottom: number): void {
  ctx.colliders.push({ x, z, r, top, bottom });
}

function put<T extends THREE.Object3D>(ctx: PlaceCtx, o: T, x: number, y: number, z: number, shadow = true): T {
  o.position.set(x, y, z);
  if (shadow) o.traverse((c) => ((c as THREE.Mesh).isMesh ? (c.castShadow = true) : null));
  ctx.scene.add(o);
  return o;
}

function glowAt(ctx: PlaceCtx, x: number, y: number, z: number, color: number, size: number): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
  s.scale.setScalar(size);
  s.position.set(x, y, z);
  ctx.scene.add(s);
  return s;
}

/** A pool surface that follows the bowl: a flat disc at `level`. */
function pool(ctx: PlaceCtx, x: number, z: number, r: number, level: number, color: number, emissive = 0): THREE.Mesh {
  const w = mesh(sharedGeo(`pool${r}`, () => new THREE.RingGeometry(0.01, r, 40, 5).rotateX(-Math.PI / 2)), toon(color, { transparent: true, opacity: 0.78, emissive }));
  w.position.set(x, level, z);
  w.receiveShadow = true;
  // a water level follows the round planet
  w.userData.conform = true;
  ctx.scene.add(w);
  // wade in at the edge, swim where it is deep (see the game's swimming)
  ctx.waters.push({ x, z, r, level });
  return w;
}

// ------------------------------------------------------------------ builders

type Builder = (ctx: PlaceCtx, d: PlaceDef, y: number, rng: SeededRandom) => THREE.Vector3;

const BUILD: Record<string, Builder> = {
  // ---- Pebble
  stargazer(ctx, d, y) {
    const { x, z } = d;
    const wall = mesh(sharedGeo('obsWall', () => new THREE.CylinderGeometry(5, 5.3, 3, 28)), toon(COLORS.cream));
    put(ctx, wall, x, y + 1.5, z);
    const dome = mesh(sharedGeo('obsDome', () => new THREE.SphereGeometry(4.8, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)), toon(0xd8d4ee));
    put(ctx, dome, x, y + 3, z);
    const slot = mesh(sharedGeo('obsSlot', () => new THREE.BoxGeometry(1.6, 0.4, 9.8)), toon(COLORS.ink));
    slot.rotation.x = -0.55;
    put(ctx, slot, x, y + 5.6, z + 1.2, false);
    const tube = new THREE.Group();
    tube.add(mesh(sharedGeo('scopeTube', () => new THREE.CylinderGeometry(0.75, 0.95, 9, 16)), toon(COLORS.candyLilac)));
    tube.add(mesh(sharedGeo('scopeBand', () => new THREE.CylinderGeometry(1.0, 1.0, 0.5, 16)), toon(COLORS.gold), 0, 3.2, 0));
    const lens = mesh(sharedGeo('scopeLens', () => new THREE.CircleGeometry(0.72, 18)), basic(0xbff6ff), 0, 4.51, 0);
    lens.rotation.x = -Math.PI / 2;
    tube.add(lens);
    tube.rotation.x = -0.95;
    tube.rotation.y = 0.5;
    put(ctx, tube, x + 0.8, y + 7, z + 1.8);
    glowAt(ctx, x + 2.5, y + 10.2, z + 4.8, 0xbff6ff, 3);
    // a broken panel lies in the dust
    const panel = mesh(sharedGeo('obsPanel', () => new THREE.BoxGeometry(2.6, 0.2, 1.8)), toon(0xd8d4ee));
    panel.rotation.set(0.1, 0.7, 0.15);
    put(ctx, panel, x - 6.5, y + 0.2, z - 3);
    // steps to the door
    for (let i = 0; i < 2; i++) {
      const st = mesh(sharedGeo(`obsStep${i}`, () => new THREE.BoxGeometry(3, 0.4, 1)), toon(COLORS.rockDark));
      put(ctx, st, x, y + 0.2 + i * 0.4, z + 5.6 - i * 0.6);
    }
    const door = mesh(sharedGeo('obsDoor', () => new THREE.BoxGeometry(1.8, 2.4, 0.3)), toon(COLORS.sky));
    put(ctx, door, x, y + 1.6, z + 5.05, false);
    solid(ctx, x, z, 5.2, y + 3 + 4.6, y - 1);
    // step up to the door and look through the telescope
    ctx.uses.push({ kind: 'scope', place: d.id, x, y, z: z + 6.4, r: 2.4, parts: { door } });
    return new THREE.Vector3(x + 3.2, y, z + 7.5);
  },

  glowhollow(ctx, d, y, rng) {
    const { x, z } = d;
    const cols = [0x7ef0e0, 0xff9fd0, 0xc9a8ff, 0x9ff0c8];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + rng.range(-0.2, 0.2);
      const rr = rng.range(8, 12);
      const px = x + Math.cos(a) * rr;
      const pz = z + Math.sin(a) * rr;
      const py = ctx.height(px, pz);
      const h = rng.range(3, 7);
      const c = cols[i % cols.length];
      const g = new THREE.Group();
      g.add(mesh(sharedGeo('gcStem', () => new THREE.CylinderGeometry(0.35, 0.55, 1, 10).translate(0, 0.5, 0)), toon(0xf4eefc)).translateY(0));
      (g.children[0] as THREE.Mesh).scale.y = h;
      const capR = rng.range(1.6, 2.6);
      const cap = mesh(sharedGeo('gcCap', () => new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), toon(c, { emissive: darken(c, 0.45), rough: 0.2 }), 0, h - 0.1, 0);
      cap.scale.set(capR, capR * 0.6, capR);
      g.add(cap);
      for (let k = 0; k < 4; k++) {
        const sa = rng.next() * 6.28;
        g.add(mesh(sphereGeo(0.16, 8, 6), basic(0xffffff), Math.cos(sa) * capR * 0.6, h + capR * 0.38, Math.sin(sa) * capR * 0.6));
      }
      g.rotation.z = rng.range(-0.12, 0.12);
      put(ctx, g, px, py, pz);
      glowAt(ctx, px, py + h + 0.4, pz, c, capR * 3);
      solid(ctx, px, pz, 0.6, py + h, py - 1);
      ctx.movers.push({ o: g, kind: 'sway', base: g.rotation.z, phase: rng.next() * 6, amp: 0.04 });
    }
    ctx.puffs.push({ p: new THREE.Vector3(x, y + 0.5, z), color: 0x7ef0e0, rate: 2, up: 1.2 });
    return new THREE.Vector3(x, y, z);
  },

  meteor(ctx, d, y, rng) {
    const { x, z } = d;
    const rock = mesh(sharedGeo('meteor', () => faceted(new THREE.IcosahedronGeometry(1, 1))), toon(0x4a3d6a));
    rock.scale.set(6, 4.8, 5.4);
    rock.rotation.set(0.3, 0.8, 0.2);
    put(ctx, rock, x, y + 1.2, z);
    const cols = [0xff9fd0, 0xffb3e6, 0xc9a8ff];
    for (let i = 0; i < 14; i++) {
      const a = rng.next() * Math.PI * 2;
      const up = rng.range(0.1, 0.9);
      const c = cols[i % 3];
      const sp = mesh(sharedGeo('metGem', () => faceted(new THREE.OctahedronGeometry(0.5, 0).scale(1, 2.6, 1))), toon(c, { emissive: darken(c, 0.4), rough: 0.2 }));
      const dir = new THREE.Vector3(Math.cos(a) * (1 - up), up, Math.sin(a) * (1 - up)).normalize();
      sp.position.set(x + dir.x * 5.4, y + 1.2 + dir.y * 4.4, z + dir.z * 5);
      sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      sp.scale.setScalar(rng.range(0.6, 1.3));
      ctx.scene.add(sp);
    }
    // a scorched trail behind it
    for (let i = 1; i < 6; i++) {
      const tx = x - i * 5.5;
      const tz = z - i * 3.2;
      const scorch = mesh(sharedGeo('scorch', () => new THREE.RingGeometry(0.01, 1, 16, 2).rotateX(-Math.PI / 2)), toon(0x6a5a8a, { transparent: true, opacity: 0.55 }));
      scorch.scale.setScalar(3.4 - i * 0.45);
      scorch.userData.conform = true;
      put(ctx, scorch, tx, ctx.height(tx, tz) + 0.06, tz, false);
    }
    glowAt(ctx, x, y + 5.8, z, 0xff9fd0, 12);
    ctx.puffs.push({ p: new THREE.Vector3(x + 1, y + 4.8, z), color: 0xc9b8e8, rate: 3, up: 2 });
    solid(ctx, x, z, 5.6, y + 5.6, y - 2);
    return new THREE.Vector3(x + 7.6, y, z + 3);
  },

  lander(ctx, d, y) {
    const { x, z } = d;
    const g = new THREE.Group();
    const pod = mesh(sphereGeo(1, 20, 14), toon(0xf2efe8));
    pod.scale.set(2.2, 2.4, 2.2);
    pod.position.y = 2.6;
    g.add(pod);
    g.add(mesh(sharedGeo('lnBand', () => new THREE.CylinderGeometry(2.3, 2.3, 0.5, 20)), toon(COLORS.tangerine), 0, 2.4, 0));
    const win = mesh(sphereGeo(0.7, 14, 10), basic(0x9fe8ff), 0, 3.2, 2.0);
    win.scale.z = 0.4;
    g.add(win);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = mesh(sharedGeo('lnLeg', () => new THREE.CylinderGeometry(0.12, 0.12, 2.6, 6)), toon(0x9a94b2), Math.cos(a) * 1.9, 1.1, Math.sin(a) * 1.9);
      leg.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
      g.add(leg);
      g.add(mesh(sharedGeo('lnFoot', () => new THREE.CylinderGeometry(0.45, 0.5, 0.15, 10)), toon(0x9a94b2), Math.cos(a) * 2.5, 0.08, Math.sin(a) * 2.5));
    }
    g.rotation.z = 0.12;
    put(ctx, g, x, y, z);
    solid(ctx, x, z, 2.3, y + 5, y - 1);
    // the old start button by the window
    const button = mesh(sphereGeo(0.22, 10, 8), toon(COLORS.coral, { emissive: 0x401010 }), 0.9, 2.2, 2.05);
    g.add(button);
    ctx.uses.push({ kind: 'lander', place: d.id, x, y, z: z + 3.6, r: 2.4, parts: { pod: g, window: win, button } });
    // the parachute lies spread out on the ground beside it
    const chute = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const seg = mesh(sharedGeo('chute', () => new THREE.CylinderGeometry(0.02, 4.2, 1.1, 8, 1, true, 0, Math.PI / 4)), toon(i % 2 ? COLORS.white : COLORS.tangerine));
      seg.rotation.y = (i * Math.PI) / 4;
      chute.add(seg);
    }
    chute.rotation.set(1.2, 0, 0.2);
    put(ctx, chute, x - 7, y + 1.2, z - 3);
    // and a little flag
    const pole = mesh(sharedGeo('flagPole', () => new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6)), toon(0xd8d4ee));
    put(ctx, pole, x + 4, ctx.height(x + 4, z + 3) + 1.6, z + 3);
    const flag = mesh(sharedGeo('flagCloth', () => new THREE.BoxGeometry(1.4, 0.8, 0.04)), toon(COLORS.tangerine));
    put(ctx, flag, x + 4.7, ctx.height(x + 4, z + 3) + 2.7, z + 3);
    ctx.movers.push({ o: flag, kind: 'sway', base: 0, phase: 0, amp: 0.15 });
    return new THREE.Vector3(x + 4.5, y, z + 5);
  },

  spire(ctx, d, y, rng) {
    const { x, z } = d;
    // a tall stack of stone, wider at the bottom, with low ledges to start the climb
    const top = 14;
    for (let i = 0; i < 7; i++) {
      const r = 3.0 - i * 0.22;
      const blk = mesh(sharedGeo(`rock${i % 3}`, () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(i % 2 ? 0x8d7fc4 : 0xa898dc));
      blk.scale.set(r, 1.5, r * rng.range(0.9, 1.1));
      blk.rotation.y = rng.next() * 6;
      put(ctx, blk, x + rng.range(-0.2, 0.2), y + i * 2.0 + 1, z + rng.range(-0.2, 0.2));
    }
    const cap = mesh(sharedGeo('spireCap', () => faceted(new THREE.CylinderGeometry(2.4, 1.6, 0.8, 7))), toon(0xd2c6f4));
    put(ctx, cap, x, y + top - 0.4, z);
    solid(ctx, x, z, 2.2, y + top, y - 1);
    for (const [a, h] of [[0.3, 1.6], [2.4, 3.1], [4.3, 4.4]] as [number, number][]) {
      const lx = x + Math.cos(a) * 3.6;
      const lz = z + Math.sin(a) * 3.6;
      const ledge = mesh(sharedGeo('ledge', () => faceted(new THREE.CylinderGeometry(1.2, 1.0, 0.6, 7))), toon(0xb3a5e3));
      put(ctx, ledge, lx, y + h - 0.3, lz);
      solid(ctx, lx, lz, 1.1, y + h, y + h - 0.8);
    }
    // a small flag on top so it reads from the pad
    const pole = mesh(sharedGeo('flagPole', () => new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6)), toon(0xd8d4ee));
    put(ctx, pole, x - 1.2, y + top + 1.6, z - 0.6);
    const flag = mesh(sharedGeo('flagCloth', () => new THREE.BoxGeometry(1.4, 0.8, 0.04)), toon(COLORS.mint));
    put(ctx, flag, x - 0.5, y + top + 2.7, z - 0.6);
    ctx.movers.push({ o: flag, kind: 'sway', base: 0, phase: 1, amp: 0.2 });
    return new THREE.Vector3(x + 0.6, y + top, z + 0.4);
  },

  // ---- Bloom
  greattree(ctx, d, y, rng) {
    const { x, z } = d;
    const H = 19.5;
    const trunk = mesh(sharedGeo('bigTrunk', () => new THREE.CylinderGeometry(2.2, 3.2, 1, 14).translate(0, 0.5, 0)), toon(COLORS.trunk));
    trunk.scale.y = H;
    put(ctx, trunk, x, y - 0.3, z);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const root = mesh(sharedGeo('root', () => new THREE.CylinderGeometry(0.4, 0.9, 5, 8)), toon(darken(COLORS.trunk, 0.9)));
      root.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
      put(ctx, root, x + Math.cos(a) * 3.2, y + 0.6, z + Math.sin(a) * 3.2);
    }
    solid(ctx, x, z, 2.7, y + H, y - 1);
    // a spiral of shelf mushrooms to climb, one jump apart
    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const a = i * 0.56;
      const sy = y + 1.25 + i * 1.3;
      const sx = x + Math.cos(a) * 3.7;
      const sz = z + Math.sin(a) * 3.7;
      const c = i % 3 === 0 ? COLORS.candyPink : i % 3 === 1 ? COLORS.candyYellow : 0xffb08a;
      const shelf = mesh(sharedGeo('shelf', () => new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2)), toon(c));
      shelf.scale.set(1.5, 0.45, 1.5);
      put(ctx, shelf, sx, sy - 0.45, sz);
      solid(ctx, sx, sz, 1.35, sy, sy - 0.7);
    }
    // the nest at the top, under the canopy
    const nest = mesh(sharedGeo('nest', () => new THREE.TorusGeometry(3, 0.7, 8, 20)), toon(0xc89a62));
    nest.rotation.x = Math.PI / 2;
    put(ctx, nest, x, y + H + 0.2, z);
    const floor = mesh(sharedGeo('nestFloor', () => new THREE.CylinderGeometry(3.2, 3.2, 0.3, 20)), toon(0xb07f4c));
    put(ctx, floor, x, y + H - 0.1, z);
    solid(ctx, x, z, 3.4, y + H, y + H - 0.8);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const leaf = mesh(sphereGeo(1, 14, 10), toon(i % 2 ? COLORS.leaf : COLORS.leafLight));
      leaf.scale.setScalar(rng.range(3.6, 4.6));
      put(ctx, leaf, x + Math.cos(a) * 6.2, y + H + 3 + rng.range(-1, 1.5), z + Math.sin(a) * 6.2);
    }
    const crown = mesh(sphereGeo(1, 16, 12), toon(COLORS.leaf));
    crown.scale.setScalar(5);
    put(ctx, crown, x, y + H + 8.5, z);
    // flutters' little lanterns in the leaves
    for (let i = 0; i < 6; i++) {
      const a = rng.next() * 6.28;
      glowAt(ctx, x + Math.cos(a) * 5, y + H + 1.5 + rng.next() * 2, z + Math.sin(a) * 5, 0xffe47a, 1.6);
    }
    return new THREE.Vector3(x + 1.2, y + H, z - 0.8);
  },

  bouncemeadow(ctx, d, y, rng) {
    const { x, z } = d;
    // the floating island with the echo stone
    const IH = 12;
    const isl = new THREE.Group();
    const top = mesh(sharedGeo('islTop', () => new THREE.CylinderGeometry(3.8, 3.4, 0.8, 16)), toon(COLORS.grass));
    const under = mesh(sharedGeo('islUnder', () => faceted(new THREE.ConeGeometry(3.4, 4.5, 9))), toon(COLORS.dirt));
    under.rotation.x = Math.PI;
    under.position.y = -2.6;
    isl.add(top, under);
    for (let i = 0; i < 5; i++) {
      const a = rng.next() * 6.28;
      isl.add(mesh(sphereGeo(0.14, 8, 6), toon(rng.pick([COLORS.candyPink, COLORS.candyYellow, COLORS.white])), Math.cos(a) * 2.6, 0.5, Math.sin(a) * 2.6));
    }
    put(ctx, isl, x, y + IH - 0.4, z);
    ctx.movers.push({ o: isl, kind: 'bob', base: y + IH - 0.4, phase: 0, amp: 0.15 });
    solid(ctx, x, z, 3.7, y + IH, y + IH - 3);
    glowAt(ctx, x, y + IH - 3, z, 0xffe47a, 4);
    // springy caps around it
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const px = x + Math.cos(a) * 6.2;
      const pz = z + Math.sin(a) * 6.2;
      const py = ctx.height(px, pz);
      const h = 1.1;
      const g = new THREE.Group();
      g.add(mesh(sharedGeo('bpStem', () => new THREE.CylinderGeometry(0.6, 0.8, 1, 10).translate(0, 0.5, 0)), toon(COLORS.cream)));
      (g.children[0] as THREE.Mesh).scale.y = h;
      const cap = mesh(sharedGeo('bpCap', () => new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2)), toon(i % 2 ? COLORS.candyPink : COLORS.coral), 0, h - 0.05, 0);
      cap.scale.set(1.9, 0.75, 1.9);
      cap.name = 'cap';
      g.add(cap);
      for (let k = 0; k < 5; k++) {
        const sa = (k / 5) * 6.28;
        g.add(mesh(sphereGeo(0.22, 8, 6), basic(COLORS.white), Math.cos(sa) * 1.1, h + 0.5, Math.sin(sa) * 1.1));
      }
      put(ctx, g, px, py, pz);
      solid(ctx, px, pz, 1.7, py + h + 0.6, py - 1);
      ctx.bouncePads.push({ x: px, z: pz, top: py + h + 0.6, r: 1.8 });
    }
    return new THREE.Vector3(x + 0.8, y + IH, z + 0.6);
  },

  singingring(ctx, d, y, rng) {
    const { x, z } = d;
    const cols = [0xff9fd0, 0xffe47a, 0x9ff0c8, 0x8fd8ff, 0xc9a8ff, 0xffb08a, 0xff5d73, 0x3ddc97];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * 7.5;
      const pz = z + Math.sin(a) * 7.5;
      const py = ctx.height(px, pz);
      const h = 3.2 + (i % 4) * 0.5;
      const stem = mesh(sharedGeo('sfStem', () => new THREE.CylinderGeometry(0.12, 0.18, 1, 6).translate(0, 0.5, 0)), toon(COLORS.leaf));
      stem.scale.y = h;
      put(ctx, stem, px, py, pz);
      const head = new THREE.Group();
      for (let k = 0; k < 6; k++) {
        const pa = (k / 6) * Math.PI * 2;
        const petal = mesh(sphereGeo(1, 10, 8), toon(cols[i]), Math.cos(pa) * 0.75, 0, Math.sin(pa) * 0.75);
        petal.scale.set(0.75, 0.2, 0.45);
        petal.rotation.y = -pa;
        head.add(petal);
      }
      head.add(mesh(sphereGeo(0.42, 12, 8), toon(COLORS.gold, { emissive: 0x403000 })));
      head.rotation.x = -0.5;
      head.rotation.y = -a + Math.PI / 2;
      put(ctx, head, px, py + h, pz);
      const leaf = mesh(sphereGeo(1, 10, 6), toon(COLORS.leafLight), px + 0.3, py + h * 0.4, pz);
      leaf.scale.set(0.6, 0.12, 0.3);
      leaf.rotation.z = 0.5;
      ctx.scene.add(leaf);
      solid(ctx, px, pz, 0.35, py + h, py - 1);
      ctx.chimes.push({ x: px, z: pz, note: i, cool: 0, head });
      ctx.movers.push({ o: head, kind: 'sway', base: 0, phase: rng.next() * 6, amp: 0.06 });
    }
    // stepping stones in the middle
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28;
      const s = mesh(sharedGeo('stepStone', () => new THREE.CylinderGeometry(0.7, 0.8, 0.2, 10)), toon(COLORS.rock));
      put(ctx, s, x + Math.cos(a) * 3.2, ctx.height(x + Math.cos(a) * 3.2, z + Math.sin(a) * 3.2) + 0.05, z + Math.sin(a) * 3.2, false);
    }
    return new THREE.Vector3(x, y, z);
  },

  pond(ctx, d, _y) {
    const { x, z } = d;
    const level = ctx.height(x, z) + d.dig!.depth * 0.75;
    pool(ctx, x, z, 11.5, level, 0x56c6f0);
    // lily pads and a little island with the stone
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      const rr = 3 + (i % 4) * 2;
      const lp = mesh(sharedGeo('lily', () => new THREE.CylinderGeometry(0.9, 0.9, 0.06, 14, 1, false, 0.3, Math.PI * 1.8)), toon(COLORS.leaf));
      lp.rotation.y = a;
      put(ctx, lp, x + Math.cos(a) * rr, level + 0.03, z + Math.sin(a) * rr, false);
      if (i % 3 === 0) ctx.scene.add(mesh(sphereGeo(0.2, 8, 6), toon(COLORS.candyPink), x + Math.cos(a) * rr, level + 0.2, z + Math.sin(a) * rr));
    }
    const isl = mesh(sharedGeo('pondIsl', () => faceted(new THREE.CylinderGeometry(1.6, 2.2, 1, 9))), toon(COLORS.rock));
    put(ctx, isl, x, level - 0.1, z);
    solid(ctx, x, z, 1.7, level + 0.4, level - 2);
    // reeds around the edge
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * 6.28 + 0.1;
      const rx = x + Math.cos(a) * 11.6;
      const rz = z + Math.sin(a) * 11.6;
      const reed = mesh(sharedGeo('reed', () => new THREE.CylinderGeometry(0.05, 0.08, 1.8, 5).translate(0, 0.9, 0)), toon(COLORS.grassDark));
      reed.rotation.z = Math.sin(i) * 0.2;
      put(ctx, reed, rx, ctx.height(rx, rz), rz, false);
      if (i % 2) ctx.scene.add(mesh(sharedGeo('reedTop', () => new THREE.CapsuleGeometry(0.12, 0.4, 3, 6)), toon(0x8a5a3a), rx, ctx.height(rx, rz) + 1.8, rz));
    }
    return new THREE.Vector3(x, level + 0.4, z);
  },

  // ---- Frost
  giant(ctx, d, y) {
    const { x, z } = d;
    // a big friendly snow beast, asleep inside a block of clear ice
    const beast = new THREE.Group();
    const body = mesh(sphereGeo(1, 22, 16), toon(0xc9b8f0));
    body.scale.set(3.4, 2.5, 2.8);
    body.position.y = 2.6;
    beast.add(body);
    const head = mesh(sphereGeo(1, 18, 14), toon(0xd9c8ff), 2.9, 3.1, 0);
    head.scale.setScalar(1.6);
    beast.add(head);
    for (const s of [-1, 1]) {
      const lid = mesh(sharedGeo('lid', () => new THREE.TorusGeometry(0.28, 0.07, 6, 10, Math.PI)), basic(COLORS.ink), 4.25, 3.4, s * 0.55);
      lid.rotation.set(0, Math.PI / 2, Math.PI);
      beast.add(lid);
      const ear = mesh(sphereGeo(0.5, 10, 8), toon(0xd9c8ff), 2.6, 4.6, s * 0.9);
      ear.scale.set(0.6, 1, 0.4);
      beast.add(ear);
      for (const f of [-1.6, 1.4]) beast.add(mesh(sphereGeo(0.8, 12, 8), toon(0xe8e2ff), f, 0.6, s * 1.6));
    }
    beast.add(mesh(sphereGeo(0.35, 10, 8), toon(0xffb3d0), 4.45, 2.85, 0));
    // one eye that opens for a moment when you knock often enough (hidden while it sleeps)
    const eye = new THREE.Group();
    const white = mesh(sphereGeo(0.3, 12, 10), toon(COLORS.white));
    white.scale.set(0.6, 1, 1);
    eye.add(white, mesh(sphereGeo(0.15, 10, 8), basic(COLORS.ink), 0.13, 0, 0));
    eye.position.set(4.25, 3.4, 0.55);
    eye.visible = false;
    beast.add(eye);
    const lid = beast.children.find((c) => c.position.z > 0.5 && c.position.y === 3.4) as THREE.Object3D;
    beast.rotation.y = 0.4;
    put(ctx, beast, x, y, z);
    const ice = mesh(sharedGeo('iceBlock', () => faceted(new THREE.BoxGeometry(11, 7.5, 8, 1, 1, 1))), toon(0x8fd0ff, { transparent: true, opacity: 0.4, emissive: 0x18406a }));
    ice.rotation.y = 0.4;
    ice.renderOrder = 2;
    put(ctx, ice, x, y + 3.6, z, false);
    solid(ctx, x, z, 5.6, y + 7.4, y - 1);
    // icicles and snow drifts around the block
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const dx = x + Math.cos(a) * 7;
      const dz = z + Math.sin(a) * 6;
      const drift = mesh(sphereGeo(1, 12, 8), toon(COLORS.white));
      drift.scale.set(2, 0.7, 1.4);
      drift.rotation.y = a;
      put(ctx, drift, dx, ctx.height(dx, dz) - 0.1, dz, false);
    }
    ctx.puffs.push({ p: new THREE.Vector3(x + 3, y + 5, z + 1.2), color: 0xffffff, rate: 0.6, up: 1 });
    // knock on the ice in front of its face
    ctx.uses.push({ kind: 'knock', place: d.id, x: x + Math.cos(0.4) * 6.6, y, z: z - Math.sin(0.4) * 6.6, r: 2.6, parts: { body, eye, lid, ice } });
    return new THREE.Vector3(x - 1.5, y, z + 7.4);
  },

  hotspring(ctx, d, _y, rng) {
    const { x, z } = d;
    const level = ctx.height(x, z) + d.dig!.depth * 0.75;
    pool(ctx, x, z, 9.2, level, 0x6fe0d0, 0x1a5a50);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.28;
      const rx = x + Math.cos(a) * 9.6;
      const rz = z + Math.sin(a) * 9.6;
      const r = mesh(sharedGeo(`rock${i % 3}`, () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(i % 2 ? 0x8a7a9a : 0x9a8aa8));
      r.scale.set(rng.range(0.8, 1.3), rng.range(0.5, 0.9), rng.range(0.8, 1.3));
      r.rotation.y = rng.next() * 6;
      put(ctx, r, rx, ctx.height(rx, rz) + 0.2, rz);
    }
    for (let i = 0; i < 5; i++) {
      const a = rng.next() * 6.28;
      const rr = rng.range(1, 7);
      ctx.puffs.push({ p: new THREE.Vector3(x + Math.cos(a) * rr, level + 0.2, z + Math.sin(a) * rr), color: 0xffffff, rate: 2.5, up: 1.5 });
    }
    glowAt(ctx, x, level + 0.3, z, 0x6fe0d0, 14);
    ctx.airSpots.push({ x, z, r: 9.5 });
    // a little bench of stones to rest on
    const seat = mesh(sharedGeo('seat', () => faceted(new THREE.CylinderGeometry(1, 1.2, 0.6, 8))), toon(0xb9a8e6));
    put(ctx, seat, x + 10.8, ctx.height(x + 10.8, z + 1.5) + 0.3, z + 1.5);
    return new THREE.Vector3(x + 10.6, ctx.height(x + 10.6, z - 2.5), z - 2.5);
  },

  tunnel(ctx, d, _y, rng) {
    const { x, z } = d;
    // an arch of ice blocks you can walk through, gems glowing inside
    const along = new THREE.Vector3(1, 0, 0.35).normalize();
    const side = new THREE.Vector3(-along.z, 0, along.x);
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = (i - (n - 1) / 2) * 2.1;
      const cx = x + along.x * t;
      const cz = z + along.z * t;
      const cy = ctx.height(cx, cz);
      const arch = mesh(sharedGeo('arch', () => faceted(new THREE.TorusGeometry(3.4, 0.9, 6, 12, Math.PI))), toon(i % 2 ? 0xbfe9ff : 0xa8dcff, { emissive: 0x18304a }));
      arch.rotation.y = Math.atan2(along.x, along.z);
      arch.scale.set(1, 1.15 - Math.abs(i - 3) * 0.06, 1);
      put(ctx, arch, cx, cy, cz);
      for (const s of [-1, 1]) solid(ctx, cx + side.x * s * 3.4, cz + side.z * s * 3.4, 0.9, cy + 2.6, cy - 1);
    }
    const cols = [0xff9fd0, 0x9ff0c8, 0xc9a8ff, 0xffe47a];
    for (let i = 0; i < 12; i++) {
      const t = rng.range(-6.5, 6.5);
      const s = rng.next() < 0.5 ? -1 : 1;
      const gx = x + along.x * t + side.x * s * 2.6;
      const gz = z + along.z * t + side.z * s * 2.6;
      const c = cols[i % 4];
      const gem = mesh(sharedGeo('frostGem', () => faceted(new THREE.OctahedronGeometry(0.4, 0).scale(1, 2.4, 1))), toon(c, { emissive: darken(c, 0.4), rough: 0.2 }));
      gem.position.set(gx, ctx.height(gx, gz) + rng.range(0.4, 2.8), gz);
      gem.rotation.set(rng.range(-0.5, 0.5), rng.next() * 6, s * 0.6);
      ctx.scene.add(gem);
      if (i % 3 === 0) glowAt(ctx, gx, gem.position.y, gz, c, 2.2);
    }
    return new THREE.Vector3(x + along.x * 0.8, ctx.height(x, z), z + along.z * 0.8);
  },

  needle(ctx, d, y, rng) {
    const { x, z } = d;
    const top = 12;
    const col = mesh(sharedGeo('needle', () => faceted(new THREE.CylinderGeometry(1.8, 2.6, 1, 6).translate(0, 0.5, 0))), toon(0xd9c8ff, { emissive: 0x20184a }));
    col.scale.y = top;
    put(ctx, col, x, y, z);
    const cap = mesh(sharedGeo('snowcap', () => new THREE.CylinderGeometry(1.05, 1, 0.4, 6)), toon(COLORS.white));
    cap.scale.set(2.1, 1, 2.1);
    put(ctx, cap, x, y + top + 0.05, z);
    solid(ctx, x, z, 2.2, y + top + 0.25, y - 1);
    // the crystal crown above the ledge
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28;
      const c = [0x9ff0e0, 0xc9a8ff, 0xff9fd0][i % 3];
      const sp = mesh(sharedGeo('crownGem', () => faceted(new THREE.OctahedronGeometry(0.6, 0).scale(1, 4, 1))), toon(c, { emissive: darken(c, 0.5), rough: 0.2 }));
      sp.position.set(x + Math.cos(a) * 1.5, y + top + 2.4, z + Math.sin(a) * 1.5);
      sp.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3);
      ctx.scene.add(sp);
    }
    for (let i = 0; i < 3; i++) {
      const ring = mesh(sharedGeo('auroraRing', () => new THREE.TorusGeometry(3.2, 0.08, 6, 36)), basic([0x9ff0c8, 0xff9fd0, 0xc9a8ff][i]));
      ring.position.set(x, y + top + 5 + i * 1.6, z);
      ring.rotation.set(Math.PI / 2 + rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3));
      ctx.scene.add(ring);
      ctx.movers.push({ o: ring, kind: 'bob', base: ring.position.y, phase: i * 2, amp: 0.4 });
    }
    glowAt(ctx, x, y + top + 6, z, 0x9ff0c8, 10);
    // low ice steps start the climb
    for (const [a, h] of [[0.5, 1.6], [2.0, 3.4], [3.6, 5.2]] as [number, number][]) {
      const lx = x + Math.cos(a) * 3.4;
      const lz = z + Math.sin(a) * 3.4;
      const st = mesh(sharedGeo('iceStep', () => faceted(new THREE.CylinderGeometry(1.1, 1.2, 1, 6).translate(0, 0.5, 0))), toon(0xbfe9ff));
      st.scale.y = h + 1;
      put(ctx, st, lx, y - 1, lz);
      solid(ctx, lx, lz, 1.1, y + h, y - 1);
    }
    return new THREE.Vector3(x + 0.6, y + top + 0.25, z);
  },

  // ---- Dune
  sandship(ctx, d, y, rng) {
    const { x, z } = d;
    const ship = new THREE.Group();
    const wood = 0xb07a4a;
    const hull = mesh(sharedGeo('hull', () => new THREE.CylinderGeometry(2.6, 1.4, 15, 12, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI)), toon(wood));
    hull.scale.y = 0.9;
    ship.add(hull);
    const deck = mesh(sharedGeo('deck', () => new THREE.BoxGeometry(4.8, 0.3, 14.6)), toon(0xd9a46a), 0, 0.05, 0);
    ship.add(deck);
    const bow = mesh(sharedGeo('bow', () => faceted(new THREE.ConeGeometry(2.4, 3.4, 6).rotateX(Math.PI / 2))), toon(wood), 0, -0.6, 8.6);
    bow.scale.y = 0.6;
    ship.add(bow);
    for (const s of [-1, 1]) ship.add(mesh(sharedGeo('rail', () => new THREE.BoxGeometry(0.2, 0.6, 14)), toon(darken(wood, 0.8)), s * 2.35, 0.45, 0));
    const mast = mesh(sharedGeo('mast2', () => new THREE.CylinderGeometry(0.22, 0.3, 11, 8).translate(0, 5.5, 0)), toon(darken(wood, 0.85)), 0, 0, 1.5);
    mast.rotation.z = 0.25;
    ship.add(mast);
    const sail = mesh(sharedGeo('sail', () => new THREE.BoxGeometry(0.06, 5.2, 4.6)), toon(0xfff3dc), 0.8, 6.2, 1.5);
    sail.rotation.set(0.1, 0.5, 0.25);
    ship.add(sail);
    const patch = mesh(sharedGeo('sailPatch', () => new THREE.BoxGeometry(0.08, 1.4, 1.2)), toon(COLORS.coral), 0.85, 6.6, 1.0);
    patch.rotation.copy(sail.rotation);
    ship.add(patch);
    // the ship lies half sunk, tilted, on the sand
    ship.rotation.set(-0.06, 0.6, 0.1);
    put(ctx, ship, x, y + 1.1, z);
    ctx.movers.push({ o: sail, kind: 'sway', base: 0.25, phase: 0, amp: 0.04 });
    const fwd = new THREE.Vector3(Math.sin(0.6), 0, Math.cos(0.6));
    for (let i = -2; i <= 2; i++) solid(ctx, x + fwd.x * i * 2.8, z + fwd.z * i * 2.8, 2.3, y + 1.25 + i * 0.17, y - 2);
    // sand banked against the hull, so you can walk up
    for (let i = 0; i < 4; i++) {
      const a = 0.6 + Math.PI / 2 + (i < 2 ? 0 : Math.PI);
      const off = (i % 2 ? 3 : -3);
      const bx = x + Math.sin(a) * 3.3 + fwd.x * off;
      const bz = z + Math.cos(a) * 3.3 + fwd.z * off;
      const bank = mesh(sphereGeo(1, 12, 8), toon(0xf5c27e));
      bank.scale.set(2.6, 0.9, 2.2);
      put(ctx, bank, bx, ctx.height(bx, bz) - 0.2, bz, false);
    }
    for (let i = 0; i < 4; i++) {
      const bx = x + rng.range(-9, 9);
      const bz = z + rng.range(-9, 9);
      const barrel = mesh(sharedGeo('barrel', () => new THREE.CylinderGeometry(0.5, 0.5, 1.1, 10)), toon(darken(wood, 0.9)));
      barrel.rotation.z = i % 2 ? Math.PI / 2 : 0;
      put(ctx, barrel, bx, ctx.height(bx, bz) + 0.4, bz);
    }
    return new THREE.Vector3(x + fwd.x * 1.5, y + 1.25 + 0.1, z + fwd.z * 1.5);
  },

  oasis(ctx, d, _y, rng) {
    const { x, z } = d;
    const level = ctx.height(x, z) + d.dig!.depth * 0.75;
    pool(ctx, x, z, 9.5, level, 0x3fc8e8);
    // a ring of green around the water
    const grass = mesh(sharedGeo('oasisGrass', () => new THREE.RingGeometry(9.2, 13, 40).rotateX(-Math.PI / 2)), toon(COLORS.grassDark));
    grass.position.set(x, 0, z);
    const gp = grass.geometry.getAttribute('position') as THREE.BufferAttribute;
    const g2 = grass.geometry.clone();
    const p2 = g2.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < gp.count; i++) p2.setY(i, ctx.height(x + gp.getX(i), z + gp.getZ(i)) + 0.06);
    grass.geometry = g2;
    grass.receiveShadow = true;
    grass.userData.conform = true;
    ctx.scene.add(grass);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28 + 0.4;
      const px = x + Math.cos(a) * 11;
      const pz = z + Math.sin(a) * 11;
      const py = ctx.height(px, pz);
      const palm = new THREE.Group();
      const lean = rng.range(0.15, 0.3);
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < 6; k++) {
        const seg = mesh(sharedGeo('palmSeg', () => new THREE.CylinderGeometry(0.28, 0.34, 1.3, 7)), toon(k % 2 ? 0xa0704a : 0x8a5f3c), cx, cy + 0.65, 0);
        seg.rotation.z = -lean * (k / 5);
        palm.add(seg);
        cx += Math.sin(lean * (k / 5)) * 1.3;
        cy += Math.cos(lean * (k / 5)) * 1.25;
      }
      for (let k = 0; k < 6; k++) {
        const fa = (k / 6) * 6.28;
        const frond = mesh(sphereGeo(1, 10, 6), toon(k % 2 ? COLORS.leaf : COLORS.leafLight), cx + Math.cos(fa) * 1.4, cy + 0.1, Math.sin(fa) * 1.4);
        frond.scale.set(1.8, 0.14, 0.5);
        frond.rotation.set(0, -fa, -0.35);
        palm.add(frond);
      }
      palm.add(mesh(sphereGeo(0.3, 8, 6), toon(0xffb347), cx + 0.3, cy - 0.3, 0.2));
      palm.rotation.y = -a + Math.PI;
      put(ctx, palm, px, py, pz);
      solid(ctx, px, pz, 0.5, py + 7, py - 1);
      ctx.movers.push({ o: palm, kind: 'sway', base: 0, phase: i, amp: 0.025 });
    }
    ctx.airSpots.push({ x, z, r: 11 });
    return new THREE.Vector3(x - 11.5, ctx.height(x - 11.5, z + 3), z + 3);
  },

  sunstones(ctx, d, y, rng) {
    const { x, z } = d;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * 8;
      const pz = z + Math.sin(a) * 8;
      const py = ctx.height(px, pz);
      const h = rng.range(4, 6);
      const st = mesh(sharedGeo('sunStone', () => faceted(new THREE.BoxGeometry(1.6, 1, 1.1).translate(0, 0.5, 0))), toon(i % 2 ? 0xd98a4a : 0xc77a45));
      st.scale.y = h;
      st.rotation.set(rng.range(-0.06, 0.06), -a, rng.range(-0.06, 0.06));
      put(ctx, st, px, py - 0.3, pz);
      solid(ctx, px, pz, 0.9, py + h - 0.3, py - 1);
      // a lintel on every other pair
      if (i % 3 === 0) {
        const b = ((i + 1) / n) * Math.PI * 2;
        const mx = x + Math.cos((a + b) / 2) * 8;
        const mz = z + Math.sin((a + b) / 2) * 8;
        const lin = mesh(sharedGeo('lintel', () => faceted(new THREE.BoxGeometry(6.2, 0.8, 1.2))), toon(0xe9a35e));
        lin.rotation.y = -(a + b) / 2 + Math.PI / 2;
        put(ctx, lin, mx, py + h - 0.1, mz);
      }
    }
    // the sun disc on the altar
    const altar = mesh(sharedGeo('altar', () => faceted(new THREE.CylinderGeometry(1.8, 2.2, 1, 8))), toon(0xc77a45));
    put(ctx, altar, x, y + 0.5, z);
    solid(ctx, x, z, 2, y + 1, y - 1);
    const disc = mesh(sharedGeo('sunDisc', () => new THREE.CylinderGeometry(1.1, 1.1, 0.15, 24)), toon(COLORS.gold, { emissive: 0x604000 }));
    disc.rotation.x = Math.PI / 2 - 0.3;
    put(ctx, disc, x - 1.4, y + 2.2, z);
    ctx.movers.push({ o: disc, kind: 'spin', base: 0, phase: 0, amp: 0.3 });
    const sunGlow = glowAt(ctx, x - 1.4, y + 2.2, z, 0xffd23f, 4);
    // turn the disc: it points the way to the hidden glass field
    ctx.uses.push({ kind: 'sundisc', place: d.id, x: x - 3.6, y, z, r: 2.4, parts: { disc, glow: sunGlow } });
    return new THREE.Vector3(x + 0.6, y + 1, z + 0.4);
  },

  glassfield(ctx, d, y, rng) {
    const { x, z } = d;
    const scorch = mesh(sharedGeo('glassScorch', () => new THREE.RingGeometry(0.01, 9, 18, 4).rotateX(-Math.PI / 2)), toon(0xb8703e, { transparent: true, opacity: 0.6 }));
    scorch.userData.conform = true;
    put(ctx, scorch, x, y + 0.07, z, false);
    const cols = [0xbff6ff, 0xffd6f0, 0xe0ccff, 0xfff6c8];
    for (let i = 0; i < 22; i++) {
      const a = rng.next() * 6.28;
      const rr = Math.sqrt(rng.next()) * 9;
      const gx = x + Math.cos(a) * rr;
      const gz = z + Math.sin(a) * rr;
      const c = cols[i % 4];
      const shard = mesh(sharedGeo('shard', () => faceted(new THREE.OctahedronGeometry(0.5, 0).scale(0.6, 3, 1))), toon(c, { transparent: true, opacity: 0.7, emissive: darken(c, 0.35) }));
      const s = rng.range(0.6, 1.8) * (1 - rr / 14);
      shard.scale.setScalar(s);
      shard.position.set(gx, ctx.height(gx, gz) + s * 0.8, gz);
      shard.rotation.set(rng.range(-0.5, 0.5), rng.next() * 6, rng.range(-0.5, 0.5));
      shard.renderOrder = 2;
      ctx.scene.add(shard);
      if (s > 1.2) solid(ctx, gx, gz, 0.5, ctx.height(gx, gz) + s * 1.8, ctx.height(gx, gz) - 1);
    }
    for (let i = 0; i < 4; i++) ctx.puffs.push({ p: new THREE.Vector3(x + rng.range(-6, 6), y + 1, z + rng.range(-6, 6)), color: 0xffffff, rate: 1.2, up: 0.5 });
    return new THREE.Vector3(x, y, z);
  },

  nursery(ctx, d, _y, rng) {
    const { x, z } = d;
    const cols = [0xc9a8ff, 0xff9fd0, 0x8fd8ff, 0x9ff0c8];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.28 + rng.range(-0.3, 0.3);
      const rr = rng.range(3, 8);
      const px = x + Math.cos(a) * rr;
      const pz = z + Math.sin(a) * rr;
      const py = ctx.height(px, pz);
      const h = rng.range(2.5, 5.5);
      const c = cols[i % 4];
      const jelly = new THREE.Group();
      const bell = mesh(sharedGeo('jBell', () => new THREE.SphereGeometry(0.8, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.6)), toon(c, { transparent: true, opacity: 0.8, emissive: darken(c, 0.4) }));
      jelly.add(bell);
      for (let k = 0; k < 4; k++) {
        const ta = (k / 4) * 6.28;
        const ten = mesh(sharedGeo('jTen', () => new THREE.CylinderGeometry(0.04, 0.02, 1.1, 4).translate(0, -0.55, 0)), toon(c), Math.cos(ta) * 0.4, 0, Math.sin(ta) * 0.4);
        jelly.add(ten);
      }
      jelly.scale.setScalar(rng.range(0.7, 1.1));
      put(ctx, jelly, px, py + h, pz, false);
      ctx.movers.push({ o: jelly, kind: 'bob', base: py + h, phase: rng.next() * 6, amp: 0.5 });
      glowAt(ctx, px, py + h, pz, c, 3);
      // tethered to a little stake
      const line = mesh(sharedGeo('tether', () => new THREE.CylinderGeometry(0.02, 0.02, 1, 4).translate(0, 0.5, 0)), basic(0xfff3dc));
      line.scale.y = h - 0.6;
      put(ctx, line, px, py, pz, false);
      put(ctx, mesh(sharedGeo('stake', () => new THREE.CylinderGeometry(0.12, 0.08, 0.5, 6)), toon(0xa0704a)), px, py + 0.2, pz);
    }
    return new THREE.Vector3(x + 1, ctx.height(x + 1, z), z);
  },
};

/** Builds this planet's places. Returns them with their echo stones and light columns. */
export function buildPlaces(ctx: PlaceCtx, planet: PlanetId, seed: number): PlaceRt[] {
  const out: PlaceRt[] = [];
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xbff6ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const def of placesOn(planet)) {
    const rng = new SeededRandom(seed * 31 + def.id.length * 7 + def.x);
    ctx.begin(def);
    const y = ctx.height(def.x, def.z);
    const sp = BUILD[def.id](ctx, def, y, rng);
    const stone = echoStone();
    stone.position.copy(sp);
    ctx.scene.add(stone);
    const beam = new THREE.Mesh(sharedGeo('placeBeam', () => new THREE.CylinderGeometry(1.1, 1.6, 90, 12, 1, true).translate(0, 45, 0)), beamMat);
    beam.position.set(def.x, y, def.z);
    beam.renderOrder = 3;
    ctx.scene.add(beam);
    const { stonePos, centre } = ctx.end(sp);
    out.push({ def, stone, stonePos, centre, beam });
  }
  return out;
}
