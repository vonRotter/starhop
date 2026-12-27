import * as THREE from 'three';
import { Serpent } from './serpent';
import { Deep } from './deep';
import { Flock } from './flock';
import type { Strider } from './strider';
import { Whale } from './whale';
import { SongPlace, makeMoon, type SongState } from './mystery';
import { Party } from './ending';
import { Trials } from './trials';
import { Noise3D, SeededRandom, clamp, lerp } from '../core/math';
import { COLORS, basic, darken, disposeMat, faceted, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Motes, type MoteKind } from '../core/look';
import { Particles } from './fx';
import { Globe, type MapFrame } from './globe';
import { GROUND_TIME, grassTufts, groundMaterial } from './ground';
import { facing, makeBoard } from './board';
import { LAPS, Lap } from './lap';
import { Bean, makeCrate, makeCreature, makeDome, makeGear, makeMast, makeProbe, makeResource, makeSensor, makeShipModel, makeTent, makeWorkbench, type CreatureModel } from './models';
import type { NpcId } from './state';
import { SPECIES, speciesById, type PlanetDef, type ResourceId, type SpeciesId } from './planets';
import { BIOMES, biomeAt, biomeBlend, type BiomeId } from './biomes';
import { CAVE_AT, Cave } from './cave';
import { MINDS, newMind, think, type Bump, type Mind, type Sense } from './behave';
import { animateStone, buildPlaces, hushStone, placeShape, placesOn, type PlaceCtx, type PlaceDef, type PlaceRt, type PlaceUseDef } from './places';

// One planet: a small round world (a cube-sphere heightmap, see globe.ts) with toon shading,
// props, wandering creatures, scannable plants, resource nodes, and on Pebble the outpost with
// Pip. Everything is laid out with flat map coordinates around the landing pad (and around each
// place's centre) and then set onto the sphere, standing up along the local "up".

/** Leaving the atmosphere: fly higher than this above the ground. */
export const CEILING = 230;

export interface Collider {
  /** Direction of the centre from the planet's centre. */
  d: THREE.Vector3;
  r: number;
  /** Height (above the base radius) of the top surface (stand on it). */
  top: number;
  /** Bottom (ground) height; below this nothing collides. */
  bottom: number;
}

export interface Scannable {
  uid: string;
  species: SpeciesId;
  kind: 'creature' | 'plant';
  obj: THREE.Object3D;
  /** Height of the centre above obj.position (along its up), for the scan ring. */
  centerY: number;
}

export interface Creature extends Scannable {
  model: CreatureModel;
  /** Where it lives, where it is walking to, where it is and where it faces (unit directions). */
  home: THREE.Vector3;
  target: THREE.Vector3;
  dir: THREE.Vector3;
  fwd: THREE.Vector3;
  /** It stays this close to home (metres along the ground). */
  roam: number;
  /** The lands it may wander in (it never leaves them). */
  biomes: readonly BiomeId[];
  /** Lives in Bloom's cave (walks on the cave floor, never leaves it). */
  cave?: boolean;
  wait: number;
  speed: number;
  shy: boolean;
  moving: number;
  phase: number;
  /** Creatures that ask something of you (see behave.ts). */
  mind?: Mind;
}

/** A lamp plant in the Glowwood: wake it, and it shines for a while (moonmoths follow light). */
export interface Lamp {
  d: THREE.Vector3;
  pos: THREE.Vector3;
  /** Seconds of light left. */
  t: number;
  lit: THREE.Object3D;
}

/** Sounds the planet's things make; the game plays them. */
export type SurfaceSound = 'perk' | 'roll' | 'hop' | 'splash' | 'puff' | 'ray' | 'rattle' | 'stuck' | 'moth' | 'mothLow' | 'crack' | 'drop';

export interface ResourceNode {
  uid: string;
  kind: ResourceId;
  group: THREE.Group;
  amount: number;
  progress: number;
  done: boolean;
}

export interface Geyser {
  x: number;
  z: number;
  /** Ground height at the vent. */
  y: number;
  /** World point of the vent, its direction and its frame. */
  pos: THREE.Vector3;
  d: THREE.Vector3;
  q: THREE.Quaternion;
  ventAt: THREE.Vector3;
  timer: number;
  erupting: boolean;
  vent: THREE.Mesh;
  sensor: THREE.Object3D | null;
}

export interface Npc {
  id: NpcId;
  bean: Bean;
  /** World position (feet). */
  pos: THREE.Vector3;
}

export interface SandStorm {
  phase: 'calm' | 'warn' | 'storm';
  t: number;
  /** 0..1 how strong the storm is right now (fog, wind). */
  amount: number;
  /** Wind direction in the view frame (horizontal, unit). */
  wind: THREE.Vector3;
  /** The same in the world, at the player (set each frame). */
  windW: THREE.Vector3;
}

/** Where Bolt's three gears lie on Dune. */
const GEAR_SPOTS: [number, number][] = [
  [-34, 40],
  [44, 66],
  [-62, -44],
];

/** Pebble's craters (map x, z and radius). */
const CRATERS: [number, number, number][] = [
  [-60, 40, 18],
  [70, -50, 24],
  [-40, -90, 14],
  [100, 70, 20],
];

/** Ground colour of a land (blended over the home colours), how strongly, and a patch colour. */
const LAND_LOOK: Record<BiomeId, [number, number, number?]> = {
  plains: [0xb3a5e3, 0],
  craters: [0x8a80b0, 0.4],
  glowwood: [0x4a3f8a, 0.7, 0x3fb8c0],
  meadow: [0x7ad65a, 0],
  forest: [0x3f9a45, 0.55],
  marsh: [0x4f9a80, 0.6, 0x8a9a4a],
  snowfield: [0xffffff, 0],
  ridges: [0xb8dcff, 0.35],
  basin: [0xb898b0, 0.55, 0x8a7090],
  dunes: [0xf5c27e, 0],
  mesas: [0xe0905a, 0.4],
  glass: [0xc8a8e8, 0.6, 0x9fe0ff],
  cave: [0x4a6a3a, 0],
};

const DUSK_TOP = new THREE.Color(0x2a2060);
const DUSK_HORIZON = new THREE.Color(0x8a60b0);

/** Bloom's marsh lake, round the far pole: its radius and water level. */
const MARSH_LAKE = { r: 24, level: -1.0 };

/** Walking speeds (m/s) that differ from the usual 2.2. */
const SPEED: Partial<Record<SpeciesId, number>> = { shellby: 0.8, scuttle: 3.2, skyjelly: 1.2, mossback: 0.9, rollo: 3.0, moonmoth: 1.5, steamray: 1.6, stilty: 1.8, prismbeetle: 2.8, dripling: 1.2, lilyhop: 2.0 };
/** Creatures that hop away when you come close. */
const SHY: SpeciesId[] = ['bouncer', 'scuttle', 'flutter', 'rollo', 'lilyhop', 'prismbeetle'];

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _d = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _w = new THREE.Vector3();

/** Frost's sky while its northern lights blaze. */
const NIGHT_TOP = new THREE.Color(0x141a5a);
const NIGHT_HORIZON = new THREE.Color(0x6a78d0);

const skyVert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * p;
    gl_Position.z = gl_Position.w * 0.99999;
  }
`;
const skyFrag = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform float uAurora;
  uniform float uTime;
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uTop, pow(h, 0.6));
    if (uAurora > 0.0) {
      // soft ribbons of colour across the sky (Frost)
      float band = sin(d.x * 5.0 + uTime * 0.12 + sin(d.z * 3.5 + uTime * 0.2) * 1.6);
      float hgt = smoothstep(0.12, 0.35, d.y) * (1.0 - smoothstep(0.6, 0.95, d.y));
      float a = pow(max(0.0, band), 2.0) * hgt;
      vec3 ac = mix(vec3(0.35, 1.0, 0.75), vec3(1.0, 0.5, 0.9), 0.5 + 0.5 * sin(d.z * 2.5 + d.x + uTime * 0.1));
      col = mix(col, ac, min(0.9, a * 0.45 * uAurora));
      // when they blaze: curtains with folds, right down to the horizon
      float more = clamp(uAurora - 1.0, 0.0, 1.0);
      if (more > 0.0) {
        float w = atan(d.x, d.z);
        float fold = sin(w * 3.0 + uTime * 0.16 + sin(w * 5.0 - uTime * 0.23) * 0.9);
        float low = 0.16 + 0.1 * fold;
        float curtain = smoothstep(low - 0.05, low + 0.03, d.y) * exp(-max(0.0, d.y - low) * 4.2);
        float rays = 0.62 + 0.38 * sin(w * 46.0 + sin(w * 17.0 + uTime * 0.5) * 2.5);
        vec3 cc = mix(vec3(0.25, 1.0, 0.7), vec3(0.95, 0.35, 0.95), smoothstep(0.05, 0.55, d.y - low + 0.12 * fold));
        col += cc * curtain * rays * (0.65 + 0.35 * sin(w * 2.0 - uTime * 0.3)) * more * 0.85;
      }
    }
    float s = max(0.0, dot(d, normalize(uSunDir)));
    col += vec3(1.0, 0.95, 0.8) * (pow(s, 400.0) * 1.5 + pow(s, 12.0) * 0.25);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};


/** A usable thing in a place: where you stand (world, on the ground), how near, and its parts. */
export interface PlaceUse {
  kind: PlaceUseDef['kind'];
  place: string;
  pos: THREE.Vector3;
  r: number;
  parts: Record<string, THREE.Object3D>;
  /** Seconds left of what it is doing (0: idle). */
  t: number;
  /** Times used since landing. */
  count: number;
  /** How far through what it is doing (each kind counts its own steps). */
  stage: number;
}

/** A thing placed with map coordinates, remembered so it can still bob, sway or spin. */
export interface Placed {
  qup: THREE.Quaternion;
  e0: THREE.Euler;
  p0: THREE.Vector3;
  y0: number;
  up: THREE.Vector3;
  spin: number;
}

export class Surface {
  readonly scene = new THREE.Scene();
  readonly globe: Globe;
  readonly colliders: Collider[] = [];
  readonly creatures: Creature[] = [];
  readonly scannables: Scannable[] = [];
  readonly resources: ResourceNode[] = [];
  readonly geysers: Geyser[] = [];
  readonly npcs: Npc[] = [];
  /** Slippery ice patches (Frost). */
  readonly icePatches: { x: number; z: number; r: number; d: THREE.Vector3 }[] = [];
  /** Mesas you can shelter behind (Dune). */
  readonly mesas: { x: number; z: number; r: number; d: THREE.Vector3 }[] = [];
  /** Bolt's gears; `buried` ones cannot be reached (tale.ts). */
  readonly gears: { idx: number; group: THREE.Group; taken: boolean; buried?: boolean }[] = [];
  storm: SandStorm | null = null;
  /** Landmarks with echo stones (see places.ts). */
  places: PlaceRt[] = [];
  readonly airSpots: { d: THREE.Vector3; r: number }[] = [];
  /** Water you can swim in (ponds, springs, the marsh lake): direction, radius, surface height. */
  readonly waters: { d: THREE.Vector3; r: number; level: number }[] = [];
  readonly bouncePads: { d: THREE.Vector3; top: number; r: number }[] = [];
  readonly chimes: { d: THREE.Vector3; note: number; cool: number; head: THREE.Object3D }[] = [];
  readonly movers: PlaceCtx['movers'] = [];
  /** Things in places you can use (telescope, the giant's ice, the sun disc, the old lander). */
  readonly uses: PlaceUse[] = [];
  private readonly puffs: PlaceCtx['puffs'] = [];
  /** Random props stay out of these circles (the places). */
  readonly keepOut: { d: THREE.Vector3; r: number }[] = [];
  private readonly centreH = new Map<string, number>();
  private readonly placeDirs = new Map<string, THREE.Vector3>();
  private readonly craterDirs: { d: THREE.Vector3; r: number }[] = [];
  bench: THREE.Vector3 | null = null;
  private wreckSmoke: THREE.Vector3 | null = null;
  private readonly fogBase: [number, number];
  private readonly skyTop: THREE.Color;
  private readonly skyHorizon: THREE.Color;
  private readonly _t = new THREE.Vector3();
  private readonly _t2 = new THREE.Vector3();
  readonly fx = new Particles(900);
  readonly sun: THREE.DirectionalLight;
  /** Sky and ground fill light; a little stronger when there are no sky reflections. */
  readonly hemi: THREE.HemisphereLight;
  /** Where the sun stands in your own sky (it keeps you company round the planet). */
  readonly sunDir = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  probe: { group: THREE.Group; light: THREE.Mesh; taken: boolean } | null = null;
  pip: Bean | null = null;
  /** Pebble's sky whale (see whale.ts). */
  whale: Whale | null = null;
  /** Dune's sand serpent, and the wave it pushes (see serpent.ts). */
  serpent: Serpent | null = null;
  /** What swims under Frost's ice (see deep.ts). */
  deep: Deep | null = null;
  /** Bloom's walking hill and its little ones (see flock.ts). */
  flock: Flock | null = null;
  /** Dune's great stilt-walker, once Pip has told of the probe (see strider.ts). */
  strider: Strider | null = null;
  /** Lamp plants (Pebble's Glowwood). */
  readonly lamps: Lamp[] = [];
  /** What creatures notice about the astronaut (the game sets it each step). */
  readonly sense: Sense = { noise: 0, here: false, slow: 1 };
  /** Set when something ran into the astronaut this step (the game takes it). */
  bump: Bump | null = null;
  /** Plays a sound for something here, `dist` metres from the astronaut. */
  onSound: ((name: SurfaceSound, dist: number) => void) | null = null;
  /** The creature being scanned holds still (set by the game each frame). */
  holdStill: Scannable | null = null;
  readonly pipPos = new THREE.Vector3(9, 0, 5);
  private readonly noise: Noise3D;
  private readonly noise2: Noise3D;
  private readonly sky: THREE.Mesh;
  private readonly clouds: { o: THREE.Group; axis: THREE.Vector3; speed: number }[] = [];
  private readonly blinkers: THREE.Mesh[] = [];
  /** Bloom's moss cave under the forest. */
  readonly cave: Cave | null = null;
  /** Little steaming vents in Frost's basin (world points at their mouths). */
  readonly fumaroles: THREE.Vector3[] = [];
  private terrain: THREE.Mesh | null = null;
  /** The map frame things are being laid out in (the pad's, or a place's while it is built). */
  private fr: MapFrame;
  /** Things placed during one place's build, still in its map coordinates. */
  private readonly collector = new THREE.Group();
  private readonly pending = {
    colliders: [] as { x: number; z: number; r: number; top: number; bottom: number }[],
    airSpots: [] as { x: number; z: number; r: number }[],
    waters: [] as { x: number; z: number; r: number; level: number }[],
    bouncePads: [] as { x: number; z: number; top: number; r: number }[],
    chimes: [] as { x: number; z: number; note: number; cool: number; head: THREE.Object3D }[],
    puffs: [] as PlaceCtx['puffs'],
    uses: [] as PlaceUseDef[],
  };

  constructor(
    readonly def: PlanetDef,
    opts: { probe: boolean; gears?: number[] | null; sensors?: number[]; shadows?: boolean; shadowSize?: number; /** This game's song (the mystery); left out, it is not there. */
  song?: SongState;
  detail?: boolean },
  ) {
    this.globe = new Globe(def.size);
    this.fr = this.globe.pad;
    this.noise = new Noise3D(def.seed);
    this.noise2 = new Noise3D(def.seed * 7 + 3);
    const s = this.scene;
    this.fogBase = [140, 560];
    s.fog = new THREE.Fog(def.skyHorizon, ...this.fogBase);
    this.skyTop = new THREE.Color(def.skyTop);
    this.skyHorizon = new THREE.Color(def.skyHorizon);
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(800, 32, 16),
      new THREE.ShaderMaterial({
        vertexShader: skyVert,
        fragmentShader: skyFrag,
        uniforms: {
          uTop: { value: new THREE.Color(def.skyTop) },
          uHorizon: { value: new THREE.Color(def.skyHorizon) },
          uSunDir: { value: this.sunDir },
          uAurora: { value: def.id === 'frost' ? 1 : 0 },
          uTime: { value: 0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    s.add(this.sky);
    this.hemi = new THREE.HemisphereLight(def.skyTop, darken(def.ground[1], 0.7), def.ambient);
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(def.sunColor, 2.2);
    this.sun.castShadow = opts.shadows !== false;
    this.sun.shadow.mapSize.setScalar(opts.shadowSize ?? 1024);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -45;
    sc.right = sc.top = 45;
    sc.near = 1;
    sc.far = 260;
    this.sun.shadow.bias = -0.0008;
    s.add(this.sun, this.sun.target);
    s.add(this.fx.points);
    this.fx.globe = this.globe;

    for (const p of placesOn(def.id)) this.placeDirs.set(p.id, this.dirOf(p.x, p.z));
    if (def.id === 'pebble') for (const [x, z, r] of CRATERS) this.craterDirs.push({ d: this.dirOf(x, z), r });
    if (def.id === 'bloom') {
      const cd = this.dirOf(CAVE_AT.x, CAVE_AT.z);
      (this as { cave: Cave | null }).cave = new Cave(this.globe, this.base(cd));
      // keep trees and rocks out of the ravine in front of the mouth
      const m = this.cave!.world(0, 0, -22);
      this.keepOut.push({ d: this.globe.up(m), r: 9 });
    }
    this.buildTerrain();
    const rng = new SeededRandom(def.seed * 13 + 1);
    this.buildPad();
    this.places = buildPlaces(this.placeCtx(), def.id, def.seed);
    for (const p of this.places) this.keepOut.push({ d: this.placeDirs.get(p.def.id)!, r: p.def.r });
    switch (def.id) {
      case 'pebble':
        this.buildPebble(rng);
        break;
      case 'bloom':
        this.buildBloom(rng);
        break;
      case 'frost':
        this.buildFrost(rng, opts.sensors ?? []);
        break;
      case 'dune':
        this.buildDune(rng, opts.probe, opts.gears ?? null);
        break;
    }
    this.wakeMinds();
    if (def.id !== 'frost') this.buildClouds(rng);
    // the trials, then the ride round the planet (its waves change the ground, so before the grass)
    this.trials = new Trials(this);
    this.lap = new Lap(LAPS[def.id], this);
    if (def.id === 'pebble') {
      this.buildBoardStand();
      this.whale = new Whale(this);
    }
    if (def.id === 'dune') this.serpent = new Serpent(this);
    if (def.id === 'frost') this.deep = new Deep(this);
    if (def.id === 'bloom') this.flock = new Flock(this);
    if (opts.detail !== false) {
      const kind: Record<string, MoteKind> = { pebble: 'sparkle', bloom: 'pollen', frost: 'snow', dune: 'dust' };
      this.motes = new Motes(kind[def.id], def.id === 'frost' ? 700 : 320);
      s.add(this.motes.points);
      if (def.id === 'bloom') this.buildGrass(new SeededRandom(def.seed * 5 + 9));
    }
    this.song = opts.song ? new SongPlace(this, opts.song) : null;
    if (opts.song?.done) this.addMoon();
  }

  addParty(lit: boolean): void {
    if (this.def.id === 'pebble') this.party ??= new Party(this, 3, 20, lit);
  }

  /** Where the giant's moon stands in the sky. */
  moonDir(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-0.45, 0.42, -0.79).normalize().applyQuaternion(this.sky.quaternion);
  }

  /** The star trials on this planet (trials.ts). */
  readonly trials: Trials;
  /** The ride round this planet on the glide board (lap.ts). */
  readonly lap: Lap;
  /** The glide board on its stand by the outpost, until it is picked up. */
  boardStand: { pos: THREE.Vector3; board: THREE.Group } | null = null;
  /** This planet's part of the giant's song (mystery.ts). */
  readonly song: SongPlace | null;
  /** The feast lantern by the pad on Pebble, once every quest is done (ending.ts). */
  party: Party | null = null;
  /** 0..1: evening on Pebble, wherever you stand (during the feast). */
  evening = 0;
  /** 0..1: night on Pebble while the guests are led home: dark as in the Glowwood, so that the lamps show (tale.ts). */
  night = 0;
  /** The camera's right-hand side (world), for things that must stand side by side as you look. */
  readonly viewRight = new THREE.Vector3(1, 0, 0);
  private moon: THREE.Group | null = null;

  /** The ice the giant sleeps in. */
  get giantIce(): THREE.Object3D | null {
    return this.uses.find((u) => u.kind === 'knock')?.parts.ice ?? null;
  }

  /** The giant is awake: its moon stands in every sky, with a breath of northern lights. */
  addMoon(): void {
    if (this.moon) return;
    this.moon = makeMoon(26);
    this.moon.position.set(-0.45, 0.42, -0.79).multiplyScalar(600);
    this.moon.lookAt(0, 0, 0);
    this.sky.add(this.moon);
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    if (u.uAurora.value < 0.3) u.uAurora.value = 0.3;
  }
  private motes: Motes | null = null;
  private grass: THREE.InstancedMesh | null = null;

  // ------------------------------------------------------------------ the round world

  /** Direction (from the planet's centre) of map point (x, z) in the frame being laid out. */
  dirOf(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.globe.dirOf(this.fr, x, z, out);
  }

  /** World point at height y over map point (x, z) of the frame being laid out. */
  w(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.globe.toWorld(this.fr, x, y, z, out);
  }

  /** Ground height (above the base radius) at map point (x, z). */
  height(x: number, z: number): number {
    return this.globe.heightAt(this.globe.dirOf(this.fr, x, z, _d));
  }

  up(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    return this.globe.up(p, out);
  }

  /** Height of a world point above the base radius. */
  alt(p: THREE.Vector3): number {
    return this.globe.alt(p);
  }

  /** Ground height under a world point. */
  heightUnder(p: THREE.Vector3): number {
    return this.globe.heightUnder(p) + this.swell(p);
  }

  /** What a moving wave lifts the ground by at p: now, or in a fifth of a second. */
  swell(p: THREE.Vector3, later = false): number {
    return this.serpent?.swell(p, later) ?? 0;
  }

  /** Distance along the ground between two world points (ignores their heights). */
  ground(a: THREE.Vector3, b: THREE.Vector3): number {
    return this.globe.arc(this.globe.up(a, _d), this.globe.up(b, _d2));
  }

  /** A world point lifted along its up by k metres. */
  lift(p: THREE.Vector3, k: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(p).addScaledVector(this.globe.up(p, _d), k);
  }

  /** Puts an object laid out in map coordinates (its position x, y, z with y up) onto the sphere. */
  private place<T extends THREE.Object3D>(o: T): T {
    const { x, y, z } = o.position;
    const qup = this.globe.quatOf(this.fr, x, z, new THREE.Quaternion());
    const p0 = this.w(x, y, z);
    if (o.userData.conform) this.conform(o as unknown as THREE.Mesh, p0, qup);
    o.userData.placed = { qup, e0: o.rotation.clone(), p0: p0.clone(), y0: y, up: this.globe.up(p0), spin: 0 } satisfies Placed;
    o.quaternion.premultiply(qup);
    o.position.copy(p0);
    return o;
  }

  /** Bends a flat mesh (pond, ice patch) so each vertex lies at its own height over the curved ground. */
  private conform(m: THREE.Mesh, at: THREE.Vector3, qup: THREE.Quaternion): void {
    const g = m.geometry.clone();
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const { x, y, z } = m.position;
    const sc = m.scale;
    const inv = _q2.copy(qup).invert();
    for (let i = 0; i < pa.count; i++) {
      this.w(x + pa.getX(i) * sc.x, y + pa.getY(i) * sc.y, z + pa.getZ(i) * sc.z, _p);
      _p.sub(at).applyQuaternion(inv);
      pa.setXYZ(i, _p.x, _p.y, _p.z);
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    m.geometry = g;
    m.scale.set(1, 1, 1);
    m.userData.ownGeo = true;
  }

  private put(...objs: THREE.Object3D[]): void {
    for (const o of objs) this.scene.add(this.place(o));
  }

  private add(o: THREE.Object3D, x: number, z: number, y = this.height(x, z)): THREE.Object3D {
    o.position.set(x, y, z);
    this.put(o);
    return o;
  }

  /** Something solid at map point (x, z): a cylinder of radius r from bottom to top. */
  private solid(x: number, z: number, r: number, top: number, bottom: number): void {
    this.colliders.push({ d: this.dirOf(x, z), r, top, bottom });
  }

  /** True when map point (x, z) is within `clear` of something solid or a place. */
  private blocked(x: number, z: number, clear: number): boolean {
    const d = this.dirOf(x, z, _d2);
    if (this.colliders.some((c) => this.globe.arc(c.d, d) < c.r + clear)) return true;
    return this.keepOut.some((k) => this.globe.arc(k.d, d) < k.r + clear);
  }

  /** Open ground at direction d: nothing solid within `clear`, no place, and not over the cave. */
  isOpen(d: THREE.Vector3, clear: number): boolean {
    if (this.colliders.some((c) => this.globe.arc(c.d, d) < c.r + clear)) return false;
    if (this.keepOut.some((k) => this.globe.arc(k.d, d) < k.r * 0.7 + clear)) return false;
    return !this.cave || this.globe.arc(this.cave.frame.d, d) > 42;
  }

  /** Something that is not solid stands or lies near direction d: a plant, a thing to collect, water, or ice. */
  occupied(d: THREE.Vector3, clear: number): boolean {
    const near = (o: THREE.Vector3): boolean => this.globe.arc(this.globe.up(o, _w), d) < clear;
    return (
      this.resources.some((r) => near(r.group.position)) ||
      this.creatures.some((c) => c.kind === 'plant' && near(c.obj.position)) ||
      this.waters.some((w) => this.globe.arc(w.d, d) < w.r + clear) ||
      this.icePatches.some((w) => this.globe.arc(w.d, d) < w.r + clear) ||
      this.geysers.some((w) => this.globe.arc(w.d, d) < 5 + clear) ||
      this.lamps.some((l) => near(l.pos)) ||
      this.gears.some((x) => near(x.group.position)) ||
      (!!this.probe && near(this.probe.group.position))
    );
  }

  /** Raises the ground, with the raised part a little lighter so that you see its shape. */
  raise(f: (d: THREE.Vector3) => number): void {
    const geo = this.terrain!.geometry;
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    const top = new THREE.Color(this.def.ground[2]).lerp(new THREE.Color(0xffffff), 0.25);
    this.globe.raise(f, geo, (i, h) => {
      c.fromBufferAttribute(col, i).lerp(top, clamp(h / 2.4, 0, 1) * 0.55);
      col.setXYZ(i, c.r, c.g, c.b);
    });
    col.needsUpdate = true;
  }

  /** Pebble: the glide board lies on two trestles beside the workbench, tipped towards the pad. */
  private buildBoardStand(): void {
    const x = 1.5;
    const z = 14;
    const stand = new THREE.Group();
    const wood = toon(0x5a5488, { rough: 0.7 });
    const leg = sharedGeo('standLeg', () => new THREE.CylinderGeometry(0.05, 0.07, 1, 7).translate(0, 0.5, 0));
    for (const s of [-1, 1]) {
      // a low post in front, a higher one behind, and a rail from one to the other
      stand.add(mesh(leg, wood, s * 0.6, -0.1, 0.32), mesh(leg, wood, s * 0.6, -0.1, -0.32));
      stand.children[stand.children.length - 2].scale.y = 0.75;
      stand.children[stand.children.length - 1].scale.y = 1.2;
      const rail = mesh(sharedGeo('standRail', () => new THREE.CylinderGeometry(0.05, 0.05, 0.95, 7).rotateX(Math.PI / 2)), wood, s * 0.6, 0.88, 0);
      rail.rotation.x = 0.62;
      stand.add(rail);
    }
    for (const c of stand.children) c.castShadow = true;
    stand.rotation.y = Math.atan2(-x, -z);
    this.add(stand, x, z);
    const board = makeBoard();
    board.scale.setScalar(1.4);
    const up = this.up(stand.position);
    facing(up, this.globe.towards(up, new THREE.Vector3(0, 1, 0)), board.quaternion);
    board.position.copy(this.lift(stand.position, 1.03));
    board.rotateX(0.62);
    board.rotateY(Math.PI / 2);
    this.scene.add(board);
    this.boardStand = { pos: stand.position.clone(), board };
  }

  /** What the place builders (places.ts) get: they work in each place's own map frame. */
  private placeCtx(): PlaceCtx {
    const P = this.pending;
    return {
      scene: this.collector,
      height: (x, z) => this.height(x, z),
      colliders: P.colliders,
      airSpots: P.airSpots,
      waters: P.waters,
      bouncePads: P.bouncePads,
      chimes: P.chimes,
      movers: this.movers,
      puffs: P.puffs,
      uses: P.uses,
      begin: (def) => {
        this.fr = this.globe.frameAt(this.globe.pad, def.x, def.z);
      },
      end: (sp) => {
        for (const o of [...this.collector.children]) this.scene.add(this.place(o));
        for (const c of P.colliders.splice(0)) this.solid(c.x, c.z, c.r, c.top, c.bottom);
        for (const a of P.airSpots.splice(0)) this.airSpots.push({ d: this.dirOf(a.x, a.z), r: a.r });
        for (const a of P.waters.splice(0)) this.waters.push({ d: this.dirOf(a.x, a.z), r: a.r, level: a.level });
        for (const b of P.bouncePads.splice(0)) this.bouncePads.push({ d: this.dirOf(b.x, b.z), top: b.top, r: b.r });
        for (const c of P.chimes.splice(0)) this.chimes.push({ d: this.dirOf(c.x, c.z), note: c.note, cool: 0, head: c.head });
        for (const f of P.puffs.splice(0)) this.puffs.push({ ...f, p: this.w(f.p.x, f.p.y, f.p.z) });
        for (const u of P.uses.splice(0)) this.uses.push({ kind: u.kind, place: u.place, pos: this.w(u.x, this.height(u.x, u.z), u.z), r: u.r, parts: u.parts, t: 0, count: 0, stage: 0 });
        const stonePos = this.w(sp.x, sp.y, sp.z);
        const centre = this.w(this.fr.cx, this.height(this.fr.cx, this.fr.cz), this.fr.cz);
        this.fr = this.globe.pad;
        return { stonePos, centre };
      },
    };
  }

  /** Distance along the ground from a place's centre to a world point. */
  placeDist(pl: PlaceRt, p: THREE.Vector3): number {
    return this.ground(pl.centre, p);
  }

  /** Which land (biome) is under direction d. */
  biome(d: THREE.Vector3): BiomeId {
    return biomeAt(this.def.id, d);
  }

  /** The surface height of the water over world point p, or null where there is none. */
  waterAt(p: THREE.Vector3): number | null {
    if (!this.waters.length) return null;
    const d = this.globe.up(p, _d);
    for (const w of this.waters) if (this.globe.arc(w.d, d) < w.r) return w.level;
    return null;
  }

  /** Inside the cave: world point p with feet at height a. */
  inCave(p: THREE.Vector3, a = this.alt(p)): boolean {
    return !!this.cave?.contains(p, a);
  }

  /** The cave's ceiling over p (feet at height a), when inside. */
  caveCeil(p: THREE.Vector3, a = this.alt(p)): number | null {
    if (!this.cave?.contains(p, a)) return null;
    const l = this.cave.local(this.globe.up(p, _d), _w);
    return this.cave.at(l.x, l.z)?.ceil ?? null;
  }

  /** Which land is under world point p. */
  biomeUnder(p: THREE.Vector3): BiomeId {
    return biomeAt(this.def.id, this.globe.up(p, _d));
  }

  /** Grass tufts over Bloom's meadows, clear of the pad, props and ponds. */
  private buildGrass(rng: SeededRandom): void {
    const spots: { p: THREE.Vector3; q: THREE.Quaternion; s: number; r: number }[] = [];
    const wet = this.places.filter((p) => p.def.dig);
    const maxS = Math.min(Math.PI * this.def.size * 0.95, 200);
    for (let i = 0; i < 9000 && spots.length < 3600; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = 11 + Math.sqrt(rng.next()) * (maxS - 11);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const d = this.dirOf(x, z, _d2);
      const h = this.globe.heightAt(d);
      if (this.colliders.some((c) => this.globe.arc(c.d, d) < c.r + 0.3 && c.top - h > 0.3)) continue;
      if (wet.some((p) => this.ground(p.centre, this.w(x, 0, z, _p)) < p.def.dig!.r)) continue;
      // grass in the meadow and the forest; the marsh has its reeds
      if (this.biome(d) === 'marsh') continue;
      spots.push({ p: this.w(x, h - 0.02, z), q: this.globe.quatOf(this.fr, x, z), s: rng.range(0.7, 1.5), r: rng.next() });
    }
    this.grass = grassTufts(spots, [0x6cc24a, 0x7ad65a, 0x58b947, 0x93dc62, 0xa4e36a]);
    if (this.grass) this.scene.add(this.grass);
  }

  // ------------------------------------------------------------------ terrain

  /** The shape of the land over direction d, with the places dug or levelled in. */
  private raw(d: THREE.Vector3): number {
    const h = this.rawPlaces(d);
    if (!this.cave) return h;
    const l = this.cave.local(d, _w);
    return this.cave.shape(l.x, l.z, h);
  }

  private rawPlaces(d: THREE.Vector3): number {
    return placeShape(
      this.def.id,
      (p: PlaceDef) => this.globe.arc(this.placeDirs.get(p.id)!, d),
      this.base(d),
      (p: PlaceDef) => {
        let h = this.centreH.get(p.id);
        if (h === undefined) this.centreH.set(p.id, (h = this.base(this.placeDirs.get(p.id)!)));
        return h;
      },
    );
  }

  private base(d: THREE.Vector3): number {
    const def = this.def;
    const n = this.noise;
    const R = this.globe.r;
    // a point on the planet in metres, for the noise
    const x = d.x * R;
    const y = d.y * R;
    const z = d.z * R;
    const k = def.hillScale;
    let h = n.fbm(x * k, y * k, z * k, 4) * def.hillAmp;
    if (def.id === 'frost') h += Math.pow(1 - Math.abs(this.noise2.fbm(x * 0.012, y * 0.012, z * 0.012, 3)), 3) * 10 - 4;
    if (def.id === 'dune') h += Math.sin(x * 0.045 + y * 0.02 + n.noise(x * 0.01, y * 0.01, z * 0.01) * 3) * 2.5;
    if (def.id === 'pebble') {
      for (const c of this.craterDirs) {
        const dd = this.globe.arc(c.d, d) / c.r;
        if (dd < 1.6) h += dd < 1 ? -(1 - dd * dd) * c.r * 0.25 : Math.sin((dd - 1) * Math.PI / 0.6) * c.r * 0.06;
      }
    }
    if (def.id === 'bloom') {
      // the marsh lake: a shallow bowl right opposite the pad
      const sa = (Math.PI - Math.acos(clamp(d.y, -1, 1))) * R;
      if (sa < MARSH_LAKE.r + 10) {
        const q = Math.min(1, sa / MARSH_LAKE.r);
        const bowl = -0.3 - 2.4 * (1 - q * q);
        h = lerp(h, bowl, smooth(MARSH_LAKE.r + 10, MARSH_LAKE.r - 2, sa));
      }
    }
    // a flat landing ground around the pad: truly flat (a plane) under the pad itself
    const s = Math.acos(clamp(d.y, -1, 1)) * R;
    const plane = R * (1 / Math.cos(Math.min(s, 10) / R) - 1);
    return lerp(plane, h, smooth(16, 36, s));
  }

  /** The colour of the ground in direction `up`, at height h, where it is this steep (0 level). */
  groundTint!: (up: THREE.Vector3, h: number, slope: number, out: THREE.Color) => THREE.Color;

  private buildTerrain(): void {
    this.globe.build((d) => this.raw(d));
    const geo = this.globe.geometry();
    this.cave?.cutGround(geo);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colors = new Float32Array(p.count * 3);
    const g = this.def.ground;
    const cLow = new THREE.Color(g[0]);
    const cMid = new THREE.Color(g[1]);
    const cHigh = new THREE.Color(g[2]);
    const cAcc = new THREE.Color(g[3]);
    const cRock = new THREE.Color(darken(g[0], 0.78));
    const R = this.globe.r;
    const C = this.globe.c;
    const lands = BIOMES[this.def.id];
    const tint = new THREE.Color();
    this.groundTint = (up, h, slope, c) => {
      const x = up.x * R;
      const y = up.y * R;
      const z = up.z * R;
      const t = clamp((h + this.def.hillAmp) / (this.def.hillAmp * 2.2), 0, 1);
      c.copy(cLow).lerp(cMid, smooth(0.2, 0.5, t)).lerp(cHigh, smooth(0.55, 0.9, t));
      if (this.def.id === 'dune') {
        // long soft streaks of pink sand along the dunes instead of blotches
        const streak = this.noise2.noise(x * 0.02, y * 0.04, z * 0.07);
        c.lerp(cAcc, smooth(0.3, 0.75, streak) * 0.3 * (1 - smooth(0.05, 0.25, slope)));
      } else {
        const patch = this.noise2.noise(x * 0.06, y * 0.06, z * 0.06);
        if (patch > 0.45 && slope < 0.2) c.lerp(cAcc, this.def.id === 'frost' ? 0.4 : 0.55);
      }
      // the belt and the far side have their own ground colours, blending over their edges
      const bb = biomeBlend(this.def.id, up);
      if (bb.inner > 0) {
        const [bc, bk] = LAND_LOOK[lands[1]];
        c.lerp(tint.setHex(bc), bb.inner * (1 - bb.outer) * bk);
      }
      if (bb.outer > 0) {
        const [fc, fk, ac] = LAND_LOOK[lands[2]];
        c.lerp(tint.setHex(fc), bb.outer * fk);
        // and a second colour in patches
        if (ac !== undefined) c.lerp(tint.setHex(ac), bb.outer * smooth(0.25, 0.6, this.noise2.noise(x * 0.09 + 7, y * 0.09, z * 0.09)) * 0.6);
      }
      if (slope > 0.28) c.lerp(cRock, smooth(0.28, 0.5, slope) * 0.8);
      return c;
    };
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i);
      const up = _d.subVectors(_p, C);
      const h = up.length() - R;
      up.normalize();
      const slope = 1 - (nrm.getX(i) * up.x + nrm.getY(i) * up.y + nrm.getZ(i) * up.z);
      this.groundTint(up, h, slope, c);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const terrain = new THREE.Mesh(geo, groundMaterial(this.def.id, C));
    terrain.receiveShadow = true;
    terrain.name = 'ground';
    this.terrain = terrain;
    this.scene.add(terrain);
  }

  /** Highest surface to stand on under world point p, at or a step below height a. */
  groundAtP(p: THREE.Vector3, a = this.alt(p), radius = 0.4): number {
    if (this.cave?.contains(p, a)) return this.cave.floorAt(this.globe.up(p, _d2)) ?? this.globe.heightUnder(p);
    const d = this.globe.up(p, _d2);
    let g = this.globe.heightAt(d) + this.swell(p);
    const R = this.globe.r;
    for (const c of this.colliders) {
      if (c.top <= g || c.top > a + 0.6) continue;
      const rr = (c.r + radius * 0.3) / R;
      // chord length on the unit sphere is close enough to the arc at these sizes
      const dx = d.x - c.d.x;
      const dy = d.y - c.d.y;
      const dz = d.z - c.d.z;
      if (dx * dx + dy * dy + dz * dz < rr * rr) g = c.top;
    }
    return g;
  }

  /** Map-coordinate version for builders and tests: ground at (x, z) at or below height y. */
  groundAt(x: number, z: number, y: number, radius = 0.4): number {
    return this.groundAtP(this.w(x, y, z, _p), y, radius);
  }

  /** Pushes a world point out of colliders it is inside (below their tops), along the ground. */
  collideP(p: THREE.Vector3, radius: number, height = 1.6): void {
    if (this.cave?.keep(p, this.alt(p), radius)) return;
    const R = this.globe.r;
    const C = this.globe.c;
    const len = p.distanceTo(C);
    const a = len - R;
    const d = this.globe.up(p, _d2);
    let moved = false;
    for (const c of this.colliders) {
      if (a >= c.top - 0.5 || a + height < c.bottom) continue;
      const rr = (c.r + radius) / R;
      const t = _d.subVectors(d, c.d);
      const dist = t.length();
      if (dist >= rr) continue;
      // push straight away from the centre, in the tangent plane
      t.addScaledVector(d, -t.dot(d));
      if (t.lengthSq() < 1e-14) t.set(1, 0, 0).addScaledVector(d, -d.x);
      t.normalize();
      d.addScaledVector(t, rr - dist).normalize();
      moved = true;
    }
    if (moved) p.copy(C).addScaledVector(d, len);
  }

  // ------------------------------------------------------------------ placement helpers

  /**
   * A free map spot from minR out to about maxR from the pad. On a small planet "far out" means
   * all the way round: maxR >= 100 spreads over the planet, evenly by area, but keeps the far
   * pole for later (see biomes).
   */
  private spot(rng: SeededRandom, minR = 28, maxR = 140, clear = 3): { x: number; z: number; y: number } {
    const R = this.globe.r;
    const far = Math.min(Math.PI * R * 0.92, maxR * 1.25);
    const c0 = Math.cos(Math.min(minR, far * 0.5) / R);
    const c1 = Math.cos(far / R);
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 60; tries++) {
      const a = rng.next() * Math.PI * 2;
      const s = Math.acos(rng.range(c1, c0)) * R;
      x = Math.cos(a) * s;
      z = Math.sin(a) * s;
      if (!this.blocked(x, z, clear)) break;
    }
    return { x, z, y: this.height(x, z) };
  }

  /** A spot `s` metres from the pad in the direction of p, nudged round until it is clear. */
  private pullIn(p: { x: number; z: number }, s: number): { x: number; z: number; y: number } {
    let a = Math.atan2(p.z, p.x);
    let x = 0;
    let z = 0;
    for (let k = 0; k < 16; k++) {
      x = Math.cos(a) * s;
      z = Math.sin(a) * s;
      const d = this.dirOf(x, z, _d2);
      const apart = this.geysers.every((g) => this.globe.arc(g.d, d) > 16);
      if (apart && !this.blocked(x, z, 4)) break;
      a += 0.3;
    }
    return { x, z, y: this.height(x, z) };
  }

  /**
   * A free map spot (pad frame) anywhere on the planet inside one of the given lands, evenly by
   * area, at least minR from the pad.
   */
  private spotIn(rng: SeededRandom, biomes: readonly BiomeId[], clear = 3, minR = 24): { x: number; z: number; y: number } {
    const R = this.globe.r;
    const c0 = Math.cos(minR / R);
    let best = { x: 0, z: 0 };
    for (let tries = 0; tries < 400; tries++) {
      const a = rng.next() * Math.PI * 2;
      const s = Math.acos(rng.range(-0.995, c0)) * R;
      const x = Math.cos(a) * s;
      const z = Math.sin(a) * s;
      if (!biomes.includes(this.biome(this.dirOf(x, z, _d)))) continue;
      best = { x, z };
      if (!this.blocked(x, z, clear)) break;
    }
    return { x: best.x, z: best.z, y: this.height(best.x, best.z) };
  }

  private rock(rng: SeededRandom, color: number, scale: number): void {
    const p = this.spot(rng, 24, 145, 2);
    const g = mesh(sharedGeo(`rock${rng.int(0, 2)}`, () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(color));
    g.scale.set(scale * rng.range(0.8, 1.4), scale * rng.range(0.6, 1), scale * rng.range(0.8, 1.3));
    g.rotation.set(rng.next(), rng.next() * 6, rng.next());
    g.castShadow = true;
    this.add(g, p.x, p.z, p.y + scale * 0.3);
    if (scale > 1.2) this.solid(p.x, p.z, scale * 0.9, p.y + scale * 0.9, p.y - 1);
  }

  private addCreature(rng: SeededRandom, species: SpeciesId, n: number, near?: { x: number; z: number }, roam = 18): void {
    const biomes = speciesById(species).biomes;
    for (let i = 0; i < n; i++) {
      // shared out evenly over its lands (not by area, so the small home land gets its share)
      const land = [biomes[i % biomes.length]];
      let p = near ? { x: near.x + rng.range(-20, 20), z: near.z + rng.range(-20, 20) } : this.spotIn(rng, land, 2, 30);
      if (!biomes.includes(this.biome(this.dirOf(p.x, p.z, _d)))) p = this.spotIn(rng, biomes, 2, 30);
      const model = makeCreature(species);
      const d = this.dirOf(p.x, p.z);
      const fwd = new THREE.Vector3(Math.sin(rng.next() * 6.28), 0, Math.cos(rng.next() * 6.28)).applyQuaternion(this.globe.quatOf(this.fr, p.x, p.z));
      this.globe.towards(d, fwd, fwd);
      const c: Creature = {
        uid: `${this.def.id}.${species}.${i}`,
        species,
        kind: 'creature',
        obj: model.group,
        centerY: model.hover + 0.7,
        model,
        home: d.clone(),
        target: d.clone(),
        dir: d.clone(),
        fwd,
        roam,
        biomes,
        wait: rng.range(0, 3),
        speed: SPEED[species] ?? 2.2,
        shy: SHY.includes(species),
        moving: 0,
        phase: rng.range(0, 10),
      };
      if (species === 'skyjelly') model.group.scale.setScalar(1.6);
      this.scene.add(model.group);
      this.creatures.push(c);
      this.scannables.push(c);
      this.poseCreature(c);
    }
  }

  /** Stands a creature on the ground at its direction, facing along fwd. */
  poseCreature(c: Creature): void {
    const o = c.obj;
    const h = (c.cave ? this.cave?.floorAt(c.dir) : null) ?? this.globe.heightAt(c.dir);
    o.position.copy(this.globe.c).addScaledVector(c.dir, this.globe.r + h + c.model.hover);
    Globe.basis(c.dir, c.fwd, o.quaternion);
  }

  private addPlant(rng: SeededRandom, species: SpeciesId, n: number): void {
    const biomes = speciesById(species).biomes;
    for (let i = 0; i < n; i++) {
      const p = this.spotIn(rng, [biomes[i % biomes.length]], 3, 26);
      const model = makeCreature(species);
      model.group.rotation.y = rng.next() * 6.28;
      this.add(model.group, p.x, p.z);
      this.scannables.push({ uid: `${this.def.id}.${species}.${i}`, species, kind: 'plant', obj: model.group, centerY: 1.0 });
      const d = this.dirOf(p.x, p.z);
      this.creatures.push({
        uid: '',
        species,
        kind: 'plant',
        obj: model.group,
        centerY: 1,
        model,
        home: d,
        target: d,
        dir: d,
        fwd: d,
        roam: 0,
        biomes,
        wait: 1e9,
        speed: 0,
        shy: false,
        moving: 0,
        phase: rng.range(0, 10),
      });
      this.solid(p.x, p.z, 0.5, p.y + 1.6, p.y - 1);
    }
  }

  private addResource(kind: ResourceId, x: number, z: number, y: number, amount: number): void {
    const g = makeResource(kind);
    g.position.set(x, y, z);
    g.rotation.y = (x * 13 + z * 7) % 6.28;
    this.put(g);
    this.resources.push({ uid: `${this.def.id}.${kind}.${this.resources.length}`, kind, group: g, amount, progress: 0, done: false });
  }

  private resourcesAround(rng: SeededRandom, kind: ResourceId, n: number, amount: number, minR = 30): void {
    for (let i = 0; i < n; i++) {
      const p = this.spot(rng, minR, 130, 3);
      this.addResource(kind, p.x, p.z, p.y, amount);
    }
  }

  // ------------------------------------------------------------------ builders

  private buildPad(): void {
    const g = new THREE.Group();
    const base = mesh(sharedGeo('padBase', () => new THREE.CylinderGeometry(8, 8.6, 0.6, 32)), toon(0x5a5478));
    base.position.y = 0.05;
    base.receiveShadow = true;
    const top = mesh(sharedGeo('padTop', () => new THREE.CylinderGeometry(7.2, 7.2, 0.62, 32)), toon(0xece6ff));
    top.position.y = 0.06;
    top.receiveShadow = true;
    const ring = mesh(sharedGeo('padRing', () => new THREE.TorusGeometry(5.2, 0.28, 8, 40)), toon(COLORS.gold));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.4;
    g.add(base, top, ring);
    for (const [w, d, x] of [
      [0.6, 4, -1.2],
      [0.6, 4, 1.2],
      [2.4, 0.6, 0],
    ] as [number, number, number][]) {
      const bar = mesh(sharedGeo(`H${w}${d}`, () => new THREE.BoxGeometry(w, 0.1, d)), toon(COLORS.coral), x, 0.38, 0);
      g.add(bar);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      // a small lamp on a dark post at the pad's rim (a bare glowing ball read as a green blob)
      const lx = Math.cos(a) * 7.7;
      const lz = Math.sin(a) * 7.7;
      g.add(mesh(sharedGeo('padLampPost', () => new THREE.CylinderGeometry(0.22, 0.3, 0.7, 10)), toon(0x4a4466), lx, 0.35, lz));
      const l = mesh(sphereGeo(0.16, 10, 8), basic(0x7fffd4), lx, 0.78, lz);
      this.blinkers.push(l);
      g.add(l);
    }
    this.add(g, 0, 0, 0);
  }

  /** Clouds all round the planet, drifting slowly about it. */
  private buildClouds(rng: SeededRandom): void {
    const R = this.globe.r;
    const k = Math.min(1, R / 100);
    for (let i = 0; i < 12; i++) {
      const c = new THREE.Group();
      const n = rng.int(3, 5);
      for (let j = 0; j < n; j++) {
        const puff = mesh(sphereGeo(1, 12, 8), toon(0xffffff, { transparent: true, opacity: 0.9 }), (j * 5 - n * 2.5) * k, rng.range(-1, 1.5) * k, rng.range(-2, 2) * k);
        puff.scale.setScalar(rng.range(4, 7) * k);
        c.add(puff);
      }
      // anywhere over the planet, at a fair height for its size
      const a = rng.next() * Math.PI * 2;
      const sArc = Math.acos(rng.range(-0.9, 0.97)) * R;
      c.position.set(Math.cos(a) * sArc, R * 0.55 + rng.range(18, 40), Math.sin(a) * sArc);
      c.rotation.y = rng.next() * 6.28;
      this.put(c);
      const axis = new THREE.Vector3(rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)).normalize();
      this.clouds.push({ o: c, axis, speed: rng.range(0.006, 0.012) });
    }
  }

  private buildPebble(rng: SeededRandom): void {
    // outpost: domes, an antenna and crates around the pad
    const domes: [number, number, number, number][] = [
      [-16, -8, 6, COLORS.cream],
      [-12, 12, 4.5, COLORS.candyMint],
      [16, -12, 5, COLORS.candyPink],
    ];
    for (const [x, z, r, col] of domes) {
      const y = this.height(x, z);
      const dome = makeDome(r, col);
      const dir = new THREE.Vector2(-x, -z).normalize();
      dome.group.rotation.y = Math.atan2(dir.x, dir.y);
      this.add(dome.group, x, z, y - 0.2);
      this.blinkers.push(dome.light);
      this.solid(x, z, r * 0.95, y + r, y - 2);
    }
    const ax = 14;
    const az = 14;
    const ay = this.height(ax, az);
    const mast = makeMast();
    this.add(mast.group, ax, az, ay);
    this.blinkers.push(mast.light);
    this.solid(ax, az, 1.2, ay + 12, ay - 1);
    for (let i = 0; i < 4; i++) {
      const cx = -6 + i * 1.6;
      const cz = -13;
      const crate = makeCrate(i % 2 ? COLORS.tangerine : COLORS.candyYellow);
      crate.rotation.y = (i % 2) * 0.15;
      this.add(crate, cx, cz, this.height(cx, cz) + 0.7 + (i === 3 ? 1.4 : 0));
    }
    this.solid(-3.6, -13, 3.2, 1.4, -2);
    // Pip
    this.pip = new Bean(COLORS.tangerine, { cap: true });
    this.pip.group.scale.setScalar(1.45);
    this.pipPos.y = this.height(this.pipPos.x, this.pipPos.z);
    this.pip.group.position.copy(this.pipPos);
    this.put(this.pip.group);
    this.pip.frame = this.pip.group.quaternion.clone();
    this.solid(this.pipPos.x, this.pipPos.z, 0.6, this.pipPos.y + 1.6, this.pipPos.y - 1);
    this.pipPos.copy(this.pip.group.position);
    this.npcs.push({ id: 'pip', bean: this.pip, pos: this.pipPos });
    // the workbench
    const bx = -4.5;
    const bz = 13;
    const bench = makeWorkbench();
    bench.rotation.y = Math.atan2(-bx, -bz);
    this.add(bench, bx, bz);
    const by = this.height(bx, bz);
    this.bench = this.w(bx, by, bz);
    this.solid(bx, bz, 1.3, by + 1.1, by - 1);
    for (let i = 0; i < 26; i++) this.rock(rng, rng.next() < 0.5 ? 0x8d7fc4 : 0xa898dc, rng.range(0.6, 2.6));
    this.addPlant(rng, 'glowcap', 6);
    this.resourcesAround(rng, 'crystal', 5, 1, 30);
    this.addCreature(rng, 'rockpup', 4, { x: 30, z: 26 });
    this.addCreature(rng, 'rollo', 4, undefined, 20);
    // the Glowwood on the far side: tall stalks of stone with glowing crystals on top
    for (let i = 0; i < 22; i++) {
      const p = this.spotIn(rng, ['glowwood'], 3, 60);
      const h = rng.range(4, 8.5);
      const g = new THREE.Group();
      const stalk = mesh(sharedGeo('glowStalk', () => faceted(new THREE.CylinderGeometry(0.25, 0.6, 1, 6).translate(0, 0.5, 0))), toon(0x5a4a9a, { rough: 0.6 }));
      stalk.scale.y = h;
      stalk.castShadow = true;
      g.add(stalk);
      const tipC = rng.pick([0x7ef0e0, 0x9ff0ff, 0xc9a8ff]);
      const tipM = toon(tipC, { emissive: darken(tipC, 0.45), rough: 0.15 });
      g.add(mesh(sharedGeo('glowTop', () => faceted(new THREE.OctahedronGeometry(0.7).scale(1, 1.8, 1))), tipM, 0, h + 0.6, 0));
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1 + rng.next();
        const c = mesh(sharedGeo('glowSide', () => faceted(new THREE.OctahedronGeometry(0.3).scale(1, 2, 1))), tipM, Math.cos(a) * 0.4, h * (0.45 + k * 0.15), Math.sin(a) * 0.4);
        c.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
        g.add(c);
      }
      g.rotation.y = rng.next() * 6;
      this.add(g, p.x, p.z, p.y - 0.2);
      this.solid(p.x, p.z, 0.6, p.y + h + 1.5, p.y - 1);
    }
    this.addPlant(rng, 'crystalfern', 5);
    this.addCreature(rng, 'moonmoth', 4, undefined, 22);
  }

  private buildBloom(rng: SeededRandom): void {
    // Bolt's camp: a crashed ship, a tent and crates
    const cx = -34;
    const cz = 26;
    const cy = this.height(cx, cz);
    const wreck = makeShipModel();
    wreck.paint.color.setHex(COLORS.mint);
    for (const f of wreck.flames) f.visible = false;
    for (const gl of wreck.glows) gl.visible = false;
    wreck.group.rotation.set(0.35, 2.2, 0.25);
    wreck.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    this.add(wreck.group, cx - 6, cz + 3, this.height(cx - 6, cz + 3) + 0.8);
    this.wreck = wreck;
    this.wreckSmoke = this.w(cx - 6, this.height(cx - 6, cz + 3) + 2.5, cz + 3);
    this.solid(cx - 6, cz + 3, 3.2, cy + 2.5, cy - 2);
    const tent = makeTent();
    tent.rotation.y = 0.6;
    this.add(tent, cx + 5, cz + 4, this.height(cx + 5, cz + 4) - 0.05);
    this.solid(cx + 5, cz + 4, 2.2, this.height(cx + 5, cz + 4) + 2.8, cy - 2);
    for (let i = 0; i < 3; i++) {
      const crate = makeCrate(i % 2 ? COLORS.tangerine : COLORS.candyLilac);
      crate.rotation.y = i * 0.7;
      const x = cx + 1 + i * 1.5;
      const z = cz - 4;
      this.add(crate, x, z, this.height(x, z) + 0.7);
    }
    this.solid(cx + 2.5, cz - 4, 2.4, cy + 1.4, cy - 2);
    const bolt = new Bean(COLORS.mint, { hat: 'welder' });
    bolt.group.scale.setScalar(1.45);
    bolt.group.position.set(cx, cy, cz);
    this.put(bolt.group);
    bolt.frame = bolt.group.quaternion.clone();
    const bp = bolt.group.position.clone();
    this.solid(cx, cz, 0.6, cy + 1.6, cy - 1);
    this.npcs.push({ id: 'bolt', bean: bolt, pos: bp });
    // a few trees in the meadow, many in the forest belt
    for (let i = 0; i < 64; i++) {
      const forest = i >= 10;
      const p = this.spotIn(rng, [forest ? 'forest' : 'meadow'], 4, 30);
      const tree = new THREE.Group();
      const h = rng.range(3, 6) * (forest ? 1.25 : 1);
      const trunk = mesh(sharedGeo('trunk', () => new THREE.CylinderGeometry(0.35, 0.55, 1, 8).translate(0, 0.5, 0)), toon(COLORS.trunk));
      trunk.scale.y = h;
      trunk.castShadow = true;
      tree.add(trunk);
      if (forest && i % 3 === 0) {
        // a tall pointed tree: stacked cones
        const col = rng.pick([0x2f8a4a, 0x3fae5a, 0x2a7a50]);
        for (let j = 0; j < 3; j++) {
          const cone = mesh(sharedGeo('pineCone', () => new THREE.ConeGeometry(1, 1.6, 9).translate(0, 0.8, 0)), toon(col), 0, h - 1 + j * 1.3, 0);
          cone.scale.setScalar(2.1 - j * 0.55);
          cone.castShadow = true;
          tree.add(cone);
        }
      } else {
        const leafCol = forest ? rng.pick([COLORS.leaf, 0x3fae5a, 0x2f9a50]) : rng.pick([COLORS.leaf, COLORS.leafLight, 0x3fae5a, COLORS.candyPink]);
        for (let j = 0; j < 3; j++) {
          const leaf = mesh(sphereGeo(1, 14, 10), toon(leafCol), rng.range(-0.8, 0.8), h + j * 0.8, rng.range(-0.8, 0.8));
          leaf.scale.setScalar(rng.range(1.6, 2.4) - j * 0.3);
          leaf.castShadow = true;
          tree.add(leaf);
        }
      }
      this.add(tree, p.x, p.z, p.y - 0.2);
      this.solid(p.x, p.z, 0.7, p.y + h + 2.5, p.y - 1);
    }
    // toadstool rings on the forest floor
    for (let i = 0; i < 8; i++) {
      const p = this.spotIn(rng, ['forest'], 3, 30);
      const n = rng.int(5, 8);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const x = p.x + Math.cos(a) * 1.6;
        const z = p.z + Math.sin(a) * 1.6;
        const t = new THREE.Group();
        t.add(mesh(sharedGeo('tsStalk', () => new THREE.CylinderGeometry(0.08, 0.1, 0.4, 6).translate(0, 0.2, 0)), toon(COLORS.cream)));
        const cap = mesh(sphereGeo(0.24, 12, 8), toon(k % 2 ? COLORS.coral : COLORS.tangerine), 0, 0.42, 0);
        cap.scale.y = 0.55;
        t.add(cap);
        t.scale.setScalar(rng.range(0.7, 1.3));
        this.add(t, x, z);
      }
    }
    // little flowers (decor) in the meadow
    for (let i = 0; i < 90; i++) {
      const p = this.spotIn(rng, ['meadow'], 0.5, 18);
      const f = new THREE.Group();
      f.add(mesh(sharedGeo('fstem', () => new THREE.CylinderGeometry(0.03, 0.03, 0.5, 4).translate(0, 0.25, 0)), toon(COLORS.leaf)));
      f.add(mesh(sphereGeo(0.14, 8, 6), toon(rng.pick([COLORS.candyPink, COLORS.candyYellow, COLORS.white, COLORS.candyLilac])), 0, 0.55, 0));
      this.add(f, p.x, p.z);
    }
    this.buildMarsh(rng);
    for (let i = 0; i < 14; i++) this.rock(rng, COLORS.rock, rng.range(0.6, 2.2));
    this.addPlant(rng, 'sunpuff', 7);
    this.resourcesAround(rng, 'fruit', 9, 1, 28);
    this.resourcesAround(rng, 'crystal', 2, 1, 60);
    this.addCreature(rng, 'bouncer', 6);
    this.addCreature(rng, 'shellby', 5);
    this.addCreature(rng, 'flutter', 5);
    this.addCreature(rng, 'mossback', 4, undefined, 16);
    this.buildCave(rng);
  }

  /** Bloom's moss cave: the tube, a ring of boulders round the mouth, glowing things and its driplings. */
  private buildCave(rng: SeededRandom): void {
    const cave = this.cave!;
    const mat = toon(0xffffff, { vertexColors: true, rough: 0.93 });
    mat.side = THREE.DoubleSide;
    this.scene.add(cave.mesh(mat));
    this.scene.add(cave.facade(mat));
    // the mouth: boulders round the opening, laid out in the cave's frame
    this.fr = cave.frame;
    const { cx, cz } = cave.frame;
    const g0 = cave.g0;
    for (let i = 0; i < 9; i++) {
      const a = -0.35 + (i / 8) * (Math.PI + 0.7);
      const sc = rng.range(1.1, 1.7);
      const b = mesh(sharedGeo(`rock${i % 3}`, () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(i % 2 ? 0x6a6488 : 0x7a7498));
      b.scale.set(sc, sc * 0.9, sc * 1.3);
      b.rotation.set(rng.next(), rng.next() * 6, rng.next());
      b.position.set(cx + Math.cos(a) * 3.5, g0 - 1.2 + Math.sin(a) * 3.3, cz - 14.6);
      b.castShadow = true;
      this.put(b);
    }
    // moss hanging over the mouth
    for (let i = 0; i < 7; i++) {
      const strand = mesh(sharedGeo('mossStrand', () => new THREE.CylinderGeometry(0.06, 0.02, 1, 4).translate(0, -0.5, 0)), toon(0x5a9a3a), cx - 1.8 + i * 0.6, g0 + 1.6, cz - 14.2);
      strand.scale.y = rng.range(0.6, 1.4);
      this.put(strand);
    }
    this.fr = this.globe.pad;
    // inside: glowing toadstools along the walls, crystals, roots from the ceiling, a pool
    const capCols = [0x7ef0e0, 0x9fe86a, 0xffd27a];
    for (let i = 0; i < 18; i++) {
      const u = 0.06 + (i / 18) * 0.88;
      const side = (i % 2 ? 1 : -1) * cave.widthAt(u) * rng.range(0.6, 0.85);
      const p = cave.floorPoint(u, side);
      const g = new THREE.Group();
      const col = capCols[i % 3];
      const n = rng.int(2, 4);
      for (let k = 0; k < n; k++) {
        const t = new THREE.Group();
        t.position.set(rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4));
        t.add(mesh(sharedGeo('caveStalk', () => new THREE.CylinderGeometry(0.05, 0.07, 0.35, 6).translate(0, 0.17, 0)), toon(COLORS.cream)));
        const cap = mesh(sphereGeo(0.2, 12, 8), toon(col, { emissive: darken(col, 0.55), rough: 0.3 }), 0, 0.38, 0);
        cap.scale.y = 0.5;
        t.add(cap);
        t.scale.setScalar(rng.range(0.7, 1.5));
        g.add(t);
      }
      this.putWorld(g, p);
    }
    for (let i = 0; i < 8; i++) {
      const u = 0.15 + rng.next() * 0.8;
      const p = cave.floorPoint(u, (i % 2 ? 1 : -1) * cave.widthAt(u) * 0.8);
      const g = new THREE.Group();
      const col = i % 2 ? 0xc9a8ff : 0x9ff0ff;
      for (let k = 0; k < 3; k++) {
        const c = mesh(sharedGeo('frostGem', () => faceted(new THREE.OctahedronGeometry(0.4, 0).scale(1, 2.4, 1))), toon(col, { emissive: darken(col, 0.4), rough: 0.15 }), rng.range(-0.3, 0.3), 0.4, rng.range(-0.3, 0.3));
        c.rotation.set(rng.range(-0.5, 0.5), rng.next() * 6, rng.range(-0.5, 0.5));
        c.scale.setScalar(rng.range(0.5, 0.9));
        g.add(c);
      }
      this.putWorld(g, p);
    }
    for (let i = 0; i < 26; i++) {
      const u = 0.05 + rng.next() * 0.9;
      const p = cave.floorPoint(u, rng.range(-0.35, 0.35) * cave.widthAt(u));
      const top = cave.ceilAt(p);
      if (top === null) continue;
      const len = rng.range(0.6, 1.8);
      const root = mesh(sharedGeo('caveRoot', () => new THREE.CylinderGeometry(0.05, 0.02, 1, 4).translate(0, -0.5, 0)), toon(i % 3 ? 0x5a9a3a : 0x8a6a4a));
      root.scale.y = len;
      this.globe.setAlt(p, top - 0.25);
      this.putWorld(root, p);
    }
    // a still pool in the second chamber, lit from below
    const pool = cave.floorPoint(0.8, 0);
    const water = mesh(sphereGeo(1, 20, 8), toon(0x3fb8e8, { transparent: true, opacity: 0.75, emissive: 0x0a4a70, rough: 0.05 }));
    water.scale.set(2.2, 0.06, 1.8);
    this.globe.setAlt(pool, this.alt(pool) + 0.03);
    this.putWorld(water, pool);
    // a few soft lights so the walls show
    for (const [u, col, full] of [[0.3, 0x7ef0e0, 9], [0.8, 0x9fd8ff, 11], [0.55, 0xffd27a, 5]] as [number, number, number][]) {
      const lp = cave.floorPoint(u, 0);
      this.globe.setAlt(lp, this.alt(lp) + 2.2);
      const light = new THREE.PointLight(col, full, 16, 1.2);
      light.userData.full = full;
      light.position.copy(lp);
      this.scene.add(light);
      this.caveLights.push(light);
    }
    // the cave's own creatures
    for (let i = 0; i < 4; i++) {
      const at = cave.floorPoint([0.3, 0.45, 0.75, 0.85][i], rng.range(-1, 1));
      this.addCaveCreature('dripling', i, this.globe.up(at));
    }
  }

  /** Stands an object at world point p, upright along the ground's up there. */
  putWorld(o: THREE.Object3D, p: THREE.Vector3): void {
    o.quaternion.premultiply(_q.setFromUnitVectors(_d.set(0, 1, 0), this.globe.up(p, _d2)));
    o.position.copy(p);
    this.scene.add(o);
  }

  private addCaveCreature(species: SpeciesId, i: number, d: THREE.Vector3): void {
    const model = makeCreature(species);
    const fwd = this.globe.towards(d, new THREE.Vector3(1, 0.3, 0.2), new THREE.Vector3());
    const c: Creature = {
      uid: `${this.def.id}.${species}.${i}`,
      species,
      kind: 'creature',
      obj: model.group,
      centerY: model.hover + 0.5,
      model,
      home: d.clone(),
      target: d.clone(),
      dir: d.clone(),
      fwd,
      roam: 7,
      biomes: speciesById(species).biomes,
      cave: true,
      wait: 1 + i,
      speed: SPEED[species] ?? 1.2,
      shy: false,
      moving: 0,
      phase: i * 2.3,
    };
    this.scene.add(model.group);
    this.creatures.push(c);
    this.scannables.push(c);
    this.poseCreature(c);
  }

  /** Bloom's far side: a reedy marsh round a still lake, right opposite the pad. */
  private buildMarsh(rng: SeededRandom): void {
    const R = this.globe.r;
    // lay it out round the far pole
    this.fr = this.globe.frameAt(this.globe.pad, Math.PI * R, 0);
    const cx = Math.PI * R;
    const water = mesh(new THREE.RingGeometry(0.01, MARSH_LAKE.r - 1.5, 40, 6).rotateX(-Math.PI / 2), toon(0x4fb8d8, { transparent: true, opacity: 0.8, emissive: 0x0a3040 }), cx, MARSH_LAKE.level, 0);
    water.userData.conform = true;
    water.receiveShadow = true;
    this.put(water);
    this.waters.push({ d: new THREE.Vector3(0, -1, 0), r: MARSH_LAKE.r - 1.5, level: MARSH_LAKE.level });
    // lily pads on the water
    for (let i = 0; i < 12; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = rng.range(3, MARSH_LAKE.r - 5);
      const pad = mesh(sharedGeo('marshPad', () => new THREE.CylinderGeometry(1, 1, 0.05, 16, 1, false, 0.3, Math.PI * 2 - 0.6)), toon(0x3fae5a), cx + Math.cos(a) * r, MARSH_LAKE.level + 0.04, Math.sin(a) * r);
      pad.scale.setScalar(rng.range(0.6, 1.2));
      pad.rotation.y = rng.next() * 6;
      this.put(pad);
      if (i % 3 === 0) this.put(mesh(sphereGeo(0.18, 10, 8), toon(COLORS.candyPink), pad.position.x, MARSH_LAKE.level + 0.2, pad.position.z));
    }
    this.fr = this.globe.pad;
    // reed clumps round the shore and across the marsh
    for (let i = 0; i < 40; i++) {
      const p = this.spotIn(rng, ['marsh'], 1, 30);
      const d = this.dirOf(p.x, p.z, _d);
      const toLake = this.globe.arc(d, _d2.set(0, -1, 0));
      if (toLake < MARSH_LAKE.r - 1) continue;
      const clump = new THREE.Group();
      for (let k = 0; k < 6; k++) {
        const h = rng.range(1, 2.2);
        const reed = mesh(sharedGeo('marshReed', () => new THREE.CylinderGeometry(0.03, 0.05, 1, 5).translate(0, 0.5, 0)), toon(k % 2 ? 0x6aa86a : 0x8ab85a), rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4));
        reed.scale.y = h;
        reed.rotation.set(rng.range(-0.15, 0.15), 0, rng.range(-0.15, 0.15));
        clump.add(reed);
        if (k % 2 === 0) clump.add(mesh(sharedGeo('marshTop', () => new THREE.CapsuleGeometry(0.07, 0.25, 3, 6)), toon(0x8a5a3a), reed.position.x, h + 0.1, reed.position.z));
      }
      this.add(clump, p.x, p.z);
    }
    this.addPlant(rng, 'bubblereed', 6);
    this.addCreature(rng, 'lilyhop', 5, undefined, 14);
  }

  private buildFrost(rng: SeededRandom, sensors: number[]): void {
    // ice pillars: hexagonal columns with flat tops you can stand on; most carry ice on top
    for (let i = 0; i < 14; i++) {
      // most stand in the ice ridges; a few near the pad so the first ice is not far
      const p = i < 3 ? this.spotIn(rng, ['snowfield'], 6, 32) : this.spotIn(rng, ['ridges'], 6, 32);
      const r = rng.range(2.2, 3.4);
      const h = rng.range(6, 11);
      const col = mesh(sharedGeo(`pillar${i % 3}`, () => faceted(new THREE.CylinderGeometry(1, 1.15, 1, 6).translate(0, 0.5, 0))), toon([0xbfe9ff, 0x9ff0e0, 0xd9c8ff, 0xffc8ec][i % 4]));
      col.scale.set(r, h + 3, r);
      col.castShadow = true;
      this.add(col, p.x, p.z, p.y - 3);
      const top = p.y + h;
      const cap = mesh(sharedGeo('snowcap', () => new THREE.CylinderGeometry(1.05, 1, 0.4, 6)), toon(COLORS.white), p.x, top + 0.1, p.z);
      cap.scale.set(r, 1, r);
      this.put(cap);
      this.solid(p.x, p.z, r * 0.95, top + 0.3, p.y - 3);
      if (i < 8) this.addResource('ice', p.x, p.z, top + 0.3, 1);
    }
    for (let i = 0; i < 40; i++) {
      const p = this.spotIn(rng, [i < 28 ? 'ridges' : 'snowfield'], 1.5, 24);
      const sp = mesh(sharedGeo('spike', () => faceted(new THREE.ConeGeometry(0.6, 1, 5).translate(0, 0.5, 0))), toon(rng.pick([0xd6f6ff, 0xa8f0e0, 0xe0ccff, 0xffc8ec, 0xfff0a8])));
      const h = rng.range(1.5, 4.5);
      sp.scale.set(rng.range(0.8, 1.4), h, rng.range(0.8, 1.4));
      sp.rotation.set(rng.range(-0.25, 0.25), rng.next() * 6, rng.range(-0.25, 0.25));
      sp.castShadow = true;
      this.add(sp, p.x, p.z, p.y - 0.2);
      if (h > 2.5) this.solid(p.x, p.z, 0.6, p.y + h, p.y - 1);
    }
    for (let i = 0; i < 10; i++) this.rock(rng, 0xc8d4ee, rng.range(0.6, 2));
    // geysers
    // geysers: one by the pad, two more on this side, and four in the steam basin far round
    for (let i = 0; i < 7; i++) {
      let p = i === 0 ? { x: 26, z: -14, y: this.height(26, -14) } : this.spotIn(rng, i < 3 ? ['snowfield', 'ridges'] : ['basin'], 4, 28);
      // the two others on this side come in close (a short walk, just over the first rise),
      // keeping the direction they were given
      if (i === 1 || i === 2) p = this.pullIn(p, i === 1 ? 36 : 40);
      const vent = mesh(sharedGeo('vent', () => new THREE.TorusGeometry(1.3, 0.45, 8, 16)), toon(0x9ab8d8), p.x, p.y + 0.15, p.z);
      vent.rotation.x = Math.PI / 2;
      const hole = mesh(sharedGeo('hole', () => new THREE.CircleGeometry(1.1, 16)), toon(0x2b4a6a), p.x, p.y + 0.12, p.z);
      hole.rotation.x = -Math.PI / 2;
      this.put(vent, hole);
      // a low terrace of mineral crust round the vent, in soft bands, so a geyser is a place
      // you can pick out from a way off and not just a hole in the snow
      for (let k = 0; k < 2; k++) {
        const terrace = mesh(sharedGeo(`sinter${k}`, () => new THREE.CylinderGeometry(2.4 + k * 1.3, 2.7 + k * 1.5, 0.3, 20)), toon(k ? 0xbfe8e0 : 0xf2d6b8, { rough: 0.85 }), p.x, p.y + 0.05 - k * 0.12, p.z);
        terrace.receiveShadow = true;
        this.put(terrace);
      }
      const g: Geyser = { x: p.x, z: p.z, y: p.y, pos: this.w(p.x, p.y, p.z), d: this.dirOf(p.x, p.z), q: this.globe.quatOf(this.fr, p.x, p.z), ventAt: vent.position.clone(), timer: rng.range(0, 5), erupting: false, vent, sensor: null };
      this.geysers.push(g);
      if (sensors.includes(i)) this.placeSensor(i);
    }
    // slippery ice patches: glossy discs that follow the ground
    for (let i = 0; i < 9; i++) {
      // keep clear of pillars and geysers so the jetpack and sensor jobs stay fair
      const r = i === 0 ? 6 : rng.range(4.5, 8);
      let p = { x: -22, z: 18, y: 0 };
      for (let k = 0; i > 0 && k < 10; k++) {
        p = this.spotIn(rng, ['snowfield'], r + 3, 26);
        if (!this.geysers.some((g) => this.globe.arc(g.d, this.dirOf(p.x, p.z)) < r + 4)) break;
      }
      // several rings of vertices so the disc bends with the ground
      const ring = new THREE.RingGeometry(0.01, r, 28, 5);
      ring.rotateX(-Math.PI / 2);
      const rp = ring.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < rp.count; k++) rp.setY(k, this.height(p.x + rp.getX(k), p.z + rp.getZ(k)) + 0.08);
      const patch = mesh(ring, toon(0x8fe0ff, { transparent: true, opacity: 0.75, emissive: 0x104060 }), p.x, 0, p.z);
      patch.receiveShadow = true;
      patch.userData.conform = true;
      this.put(patch);
      this.icePatches.push({ x: p.x, z: p.z, r: r * 0.95, d: this.dirOf(p.x, p.z) });
    }
    // candy-coloured crystal clusters
    for (let i = 0; i < 18; i++) {
      const p = this.spotIn(rng, ['snowfield', 'ridges'], 1.5, 24);
      const col = rng.pick([0xff9fd0, 0x9ff0c8, 0xc9a8ff, 0xffe47a]);
      for (let k = 0; k < 3; k++) {
        const c = mesh(sharedGeo('frostGem', () => faceted(new THREE.OctahedronGeometry(0.4, 0).scale(1, 2.4, 1))), toon(col, { emissive: darken(col, 0.25), rough: 0.2 }), p.x + rng.range(-0.6, 0.6), p.y + 0.5, p.z + rng.range(-0.6, 0.6));
        c.rotation.set(rng.range(-0.4, 0.4), rng.next() * 6, rng.range(-0.4, 0.4));
        c.scale.setScalar(rng.range(0.6, 1.1));
        this.put(c);
      }
    }
    this.resourcesAround(rng, 'ice', 3, 1, 26);
    this.addPlant(rng, 'frostbell', 6);
    this.addCreature(rng, 'waddle', 6);
    this.addCreature(rng, 'snowpuff', 5);
    this.addCreature(rng, 'fluffowl', 4, undefined, 16);
    // the steam basin: warm pink rocks and little steaming vents
    for (let i = 0; i < 14; i++) {
      const p = this.spotIn(rng, ['basin'], 2, 40);
      const sc = rng.range(0.6, 1.8);
      const g = mesh(sharedGeo(`rock${i % 3}`, () => faceted(new THREE.DodecahedronGeometry(1, 0))), toon(rng.pick([0xd8a8b8, 0xc898a8, 0xe8c0c8])));
      g.scale.set(sc * rng.range(0.9, 1.4), sc * rng.range(0.5, 0.8), sc);
      g.rotation.set(rng.next(), rng.next() * 6, rng.next());
      g.castShadow = true;
      this.add(g, p.x, p.z, p.y + sc * 0.2);
      if (sc > 1.2) this.solid(p.x, p.z, sc * 0.9, p.y + sc * 0.7, p.y - 1);
    }
    for (let i = 0; i < 10; i++) {
      const p = this.spotIn(rng, ['basin'], 2, 40);
      const vent = mesh(sharedGeo('fumarole', () => faceted(new THREE.CylinderGeometry(0.35, 0.7, 0.6, 7).translate(0, 0.3, 0))), toon(0x9a7a8a));
      this.add(vent, p.x, p.z, p.y - 0.1);
      this.fumaroles.push(this.w(p.x, p.y + 0.6, p.z));
    }
    this.addPlant(rng, 'embertulip', 6);
    this.addCreature(rng, 'steamray', 4, undefined, 20);
  }

  private buildDune(rng: SeededRandom, probe: boolean, gears: number[] | null): void {
    this.storm = { phase: 'calm', t: 30, amount: 0, wind: new THREE.Vector3(1, 0, 0.35).normalize(), windW: new THREE.Vector3() };
    // mesas
    for (let i = 0; i < 7; i++) {
      const p = this.spotIn(rng, [i < 2 ? 'dunes' : 'mesas'], 10, 40);
      const r = rng.range(5, 9);
      const h = rng.range(6, 13);
      const m = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const layer = mesh(sharedGeo(`mesa${k}`, () => faceted(new THREE.CylinderGeometry(1 - k * 0.08, 1.05 - k * 0.08, 1, 9).translate(0, 0.5, 0))), toon([0xe08a50, 0xf2b36b, 0xd97a45][k]));
        layer.scale.set(r, h / 3 + 0.01, r);
        layer.position.y = (k * h) / 3 - 2;
        layer.castShadow = true;
        m.add(layer);
      }
      this.add(m, p.x, p.z, p.y);
      this.solid(p.x, p.z, r * 0.95, p.y + h - 2, p.y - 3);
      this.mesas.push({ x: p.x, z: p.z, r, d: this.dirOf(p.x, p.z) });
    }
    for (let i = 0; i < 22; i++) this.rock(rng, rng.next() < 0.5 ? 0xd98a4a : 0xc77a45, rng.range(0.6, 2.4));
    this.addPlant(rng, 'spinecactus', 8);
    this.resourcesAround(rng, 'crystal', 10, 2, 28);
    this.addCreature(rng, 'scuttle', 6);
    this.addCreature(rng, 'skyjelly', 4);
    this.addCreature(rng, 'stilty', 4, undefined, 20);
    // the glass desert far round: shards of coloured glass standing in the sand
    for (let i = 0; i < 30; i++) {
      const p = this.spotIn(rng, ['glass'], 2, 60);
      const col = rng.pick([0xd8b8ff, 0x9fe8ff, 0xffb8e0, 0xc8f0ff]);
      const m = toon(col, { transparent: true, opacity: 0.7, emissive: darken(col, 0.2), rough: 0.05 });
      const n = rng.int(2, 4);
      for (let k = 0; k < n; k++) {
        const h = rng.range(0.8, 2.6);
        const shard = mesh(sharedGeo('glassShard', () => faceted(new THREE.BoxGeometry(1, 1, 0.12).translate(0, 0.5, 0))), m, p.x + rng.range(-0.8, 0.8), p.y - 0.2, p.z + rng.range(-0.8, 0.8));
        shard.scale.set(rng.range(0.4, 0.9), h, 1);
        shard.rotation.set(rng.range(-0.3, 0.3), rng.next() * 6, rng.range(-0.3, 0.3));
        this.put(shard);
      }
      this.solid(p.x, p.z, 0.8, p.y + 1.4, p.y - 1);
    }
    this.addPlant(rng, 'glassbloom', 6);
    this.addCreature(rng, 'prismbeetle', 5, undefined, 18);
    if (gears) {
      GEAR_SPOTS.forEach(([gx, gz], idx) => {
        if (gears.includes(idx)) return;
        let x = gx;
        let z = gz;
        for (let k = 0; k < 12 && this.blocked(x, z, 2); k++) {
          x += 4;
          z -= 3;
        }
        const g = makeGear();
        this.add(g, x, z, this.height(x, z));
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd23f, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        glow.scale.setScalar(4);
        glow.position.y = 0.8;
        g.add(glow);
        this.gears.push({ idx, group: g, taken: false });
      });
    }
    if (probe) {
      const pr = makeProbe();
      const x = 92;
      const z = -78;
      this.add(pr.group, x, z, this.height(x, z) - 0.2);
      this.probe = { group: pr.group, light: pr.light, taken: false };
      // a trail of smoke from the crash
      const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff4466, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      beam.scale.setScalar(6);
      beam.position.y = 1.4;
      pr.group.add(beam);
    }
  }

  // ------------------------------------------------------------------ creatures with a mind

  sound(name: SurfaceSound, dist: number): void {
    this.onSound?.(name, dist);
  }

  private wreck: ReturnType<typeof makeShipModel> | null = null;
  /** Bolt's engine is back in the ship: no more smoke, and its jets glow (tale.ts). */
  mendWreck(): void {
    this.wreckSmoke = null;
    for (const g of this.wreck?.glows ?? []) g.visible = true;
  }

  /** Water thrown up at direction d. */
  splashAt(d: THREE.Vector3): void {
    this._t.copy(this.globe.c).addScaledVector(d, this.globe.r + Math.max(this.globe.heightAt(d), MARSH_LAKE.level) + 0.2);
    for (let i = 0; i < 14; i++) this.fx.emit(this._t, this._t2.set((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5), 0xdff4ff, 0.9, 0.8, { g: 10 });
  }

  /** Gives the five thinking kinds their minds, and puts each where its game can be played. */
  private wakeMinds(): void {
    if (this.def.id === 'pebble') this.buildLamps();
    const R = this.globe.r;
    const pole = this.globe.frameAt(this.globe.pad, Math.PI * R, 0);
    const count: Partial<Record<SpeciesId, number>> = {};
    for (const c of this.creatures) {
      const def = MINDS[c.species];
      if (!def || c.kind !== 'creature') continue;
      const i = (count[c.species] = (count[c.species] ?? -1) + 1);
      c.mind = newMind(def[0], def[1], i);
      c.shy = false;
      // the scan ring sits on those that fly, not over them
      if (c.model.hover > 0) c.centerY = 0.2;
      if (c.species === 'lilyhop' || c.species === 'moonmoth') {
        // frogs sit on the shore of the marsh lake, moths hang over the ring of lamps
        const frog = c.species === 'lilyhop';
        for (let k = 0; k < 12; k++) {
          const a = i * (frog ? 1.26 : 1.57) + 0.4 + k * 0.17;
          const rr = frog ? 25.5 : 19;
          this.globe.dirOf(pole, pole.cx + Math.cos(a) * rr, pole.cz + Math.sin(a) * rr, c.home);
          const clear = this.colliders.every((o) => this.globe.arc(o.d, c.home) > o.r + (frog ? 1.2 : 0));
          if (clear && this.allowed(c, c.home)) break;
        }
      } else if (c.species === 'steamray') {
        // one to each geyser of the basin
        c.mind.last = 3 + i;
        const g = this.geysers[c.mind.last];
        if (g) c.home.copy(g.d);
        c.obj.scale.setScalar(1.5);
      } else continue;
      c.dir.copy(c.home);
      c.target.copy(c.home);
      this.globe.towards(c.dir, c.fwd, c.fwd);
      this.poseCreature(c);
    }
  }

  /** A ring of sleeping lamp plants round the middle of the Glowwood, each in sight of the next. */
  private buildLamps(): void {
    const R = this.globe.r;
    this.fr = this.globe.frameAt(this.globe.pad, Math.PI * R, 0);
    const { cx, cz } = this.fr;
    for (let i = 0; i < 7; i++) {
      let x = 0;
      let z = 0;
      for (let k = 0; k < 12; k++) {
        const a = (i / 7) * Math.PI * 2 + (k % 3) * 0.09;
        const rr = 14 + [0, 1.5, -1.5, 3][k >> 2];
        x = cx + Math.cos(a) * rr;
        z = cz + Math.sin(a) * rr;
        const d = this.dirOf(x, z, _d2);
        if (this.colliders.every((c) => this.globe.arc(c.d, d) > c.r + 1.6)) break;
      }
      const y = this.height(x, z);
      const g = new THREE.Group();
      g.add(mesh(sharedGeo('lampStem', () => new THREE.CylinderGeometry(0.09, 0.16, 1.1, 8).translate(0, 0.55, 0)), toon(0x5a4a9a)));
      for (let k = 0; k < 3; k++) {
        const leaf = mesh(sphereGeo(0.3, 10, 6), toon(0x6f62a8), Math.cos(k * 2.1) * 0.3, 0.12, Math.sin(k * 2.1) * 0.3);
        leaf.scale.set(1.2, 0.25, 0.7);
        leaf.rotation.y = -k * 2.1;
        g.add(leaf);
      }
      const bud = mesh(sphereGeo(0.34, 14, 10), toon(0x4a3f8a, { rough: 0.4 }), 0, 1.3, 0);
      bud.scale.y = 1.25;
      g.add(bud);
      const lit = new THREE.Group();
      const flame = mesh(sphereGeo(0.38, 14, 10), basic(0xfff0b0), 0, 1.35, 0);
      flame.scale.y = 1.25;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe08a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
      glow.scale.setScalar(3.6);
      glow.position.y = 1.5;
      lit.add(flame, glow);
      lit.visible = false;
      g.add(lit);
      this.add(g, x, z, y);
      this.solid(x, z, 0.3, y + 1.5, y - 1);
      this.lamps.push({ d: this.dirOf(x, z), pos: this.w(x, y, z), t: 0, lit });
    }
    this.fr = this.globe.pad;
  }

  // ------------------------------------------------------------------ update

  /** Adds Bolt's sensor beside geyser i. */
  placeSensor(i: number): void {
    const g = this.geysers[i];
    if (!g || g.sensor) return;
    const s = makeSensor();
    // beside the vent, in the vent's own frame
    s.position.copy(g.pos).add(new THREE.Vector3(1.9, 0, 0).applyQuaternion(g.q));
    this.globe.setAlt(s.position, this.globe.heightUnder(s.position));
    s.quaternion.copy(g.q);
    this.scene.add(s);
    g.sensor = s;
  }

  /** On a slippery ice patch? (world point) */
  slippery(p: THREE.Vector3): boolean {
    const d = this.globe.up(p, _d);
    for (const ip of this.icePatches) if (this.globe.arc(ip.d, d) < ip.r) return true;
    return false;
  }

  /** True when a mesa blocks the storm wind for someone standing at p (world point). */
  sheltered(p: THREE.Vector3): boolean {
    const w = this.storm?.windW;
    if (!w || this.strider?.lee(p)) return true;
    const R = this.globe.r;
    const up = this.globe.up(p, _d);
    for (const m of this.mesas) {
      // the mesa's centre seen from p, flat along the ground
      const rel = _d2.copy(up).sub(m.d).multiplyScalar(R);
      rel.addScaledVector(up, -rel.dot(up));
      const along = rel.dot(w);
      const side = rel.addScaledVector(w, -along).length();
      if (along > 0 && along < m.r + 14 && side < m.r * 0.95) return true;
    }
    return false;
  }

  /** Starts a sandstorm warning now (Dune; tests and quests). */
  forceStorm(): void {
    if (this.storm) {
      this.storm.phase = 'warn';
      this.storm.t = 4;
    }
  }

  private updateStorm(dt: number, focus: THREE.Vector3, frame: THREE.Quaternion): void {
    const st = this.storm!;
    st.t -= dt;
    if (st.t <= 0) {
      if (st.phase === 'calm') {
        st.phase = 'warn';
        st.t = 5;
      } else if (st.phase === 'warn') {
        st.phase = 'storm';
        st.t = 20;
        const a = Math.random() * Math.PI * 2;
        st.wind.set(Math.cos(a), 0, Math.sin(a));
      } else {
        st.phase = 'calm';
        st.t = 50 + Math.random() * 20;
      }
    }
    const want = st.phase === 'storm' ? 1 : 0;
    st.amount += (want - st.amount) * Math.min(1, dt * 0.8);
    const fog = this.scene.fog as THREE.Fog;
    fog.near = lerp(this.fogBase[0], 6, st.amount);
    fog.far = lerp(this.fogBase[1], 70, st.amount);
    const sand = this._t2.set(0.85, 0.62, 0.4);
    fog.color.setRGB(lerp(this.skyHorizon.r, sand.x, st.amount), lerp(this.skyHorizon.g, sand.y, st.amount), lerp(this.skyHorizon.b, sand.z, st.amount));
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    (u.uHorizon.value as THREE.Color).copy(fog.color);
    (u.uTop.value as THREE.Color).setRGB(lerp(this.skyTop.r, 0.8, st.amount), lerp(this.skyTop.g, 0.55, st.amount), lerp(this.skyTop.b, 0.35, st.amount));
    // blowing sand around the player
    if (st.amount > 0.05) {
      const n = Math.floor(st.amount * 6);
      for (let i = 0; i < n; i++) {
        this._t.set(-st.wind.x * 18 + (Math.random() - 0.5) * 36, Math.random() * 6, -st.wind.z * 18 + (Math.random() - 0.5) * 36).applyQuaternion(frame).add(focus);
        this.fx.emit(this._t, this._t2.copy(st.windW).multiplyScalar(22 + Math.random() * 8), 0xf2c08a, 1.6, 1.6, { grow: 1.2, world: true });
      }
    }
  }

  /** Pebble's Glowwood lies in a long dusk: the light dims and the sky turns violet as you walk in. */
  private updateDusk(up: THREE.Vector3): void {
    const k = Math.max(this.evening, this.night, biomeBlend(this.def.id, up).outer);
    if (Math.abs(k - this.dusk) < 0.002 && this.evening === this.eveningWas) return;
    this.dusk = k;
    this.eveningWas = this.evening;
    // (at the feast the fill light grows instead: the camera sees the guests from their shaded side)
    const f = k > 0 ? Math.min(1, this.evening / k) : 0;
    this.dim = lerp(0.45, -0.9, f) * k;
    this.sun.intensity = lerp(2.2, lerp(0.8, 1.7, f), k);
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    (u.uTop.value as THREE.Color).copy(this.skyTop).lerp(DUSK_TOP, k);
    (u.uHorizon.value as THREE.Color).copy(this.skyHorizon).lerp(DUSK_HORIZON, k);
    (this.scene.fog as THREE.Fog).color.copy(u.uHorizon.value as THREE.Color);
  }

  /** Frost: evening falls and the northern lights blaze, 0..1 (deep.ts). */
  blaze(k: number): void {
    if (Math.abs(k - this.blazing) < 0.002 && (k > 0.002 || this.blazing === 0)) return;
    this.blazing = k > 0.002 ? k : 0;
    k = this.blazing;
    this.sun.intensity = lerp(2.2, 1.35, k);
    const u = (this.sky.material as THREE.ShaderMaterial).uniforms;
    u.uAurora.value = 1 + 1.25 * k;
    (u.uTop.value as THREE.Color).copy(this.skyTop).lerp(NIGHT_TOP, k * 0.9);
    (u.uHorizon.value as THREE.Color).copy(this.skyHorizon).lerp(NIGHT_HORIZON, k * 0.85);
    (this.scene.fog as THREE.Fog).color.copy(u.uHorizon.value as THREE.Color);
  }
  private blazing = 0;

  private eveningWas = 0;
  /** 0 in daylight, 1 deep in Pebble's Glowwood. */
  private dusk = 0;
  /** How much of the fill light to take away (dusk in the Glowwood, the dark of the cave). */
  dim = 0;
  /** 0 outside, 1 well inside the cave (eases in and out). */
  private caveK = 0;

  /** Inside the cave it is dark but for the glowing moss, mushrooms and crystals. */
  private updateCaveLight(dt: number, player: THREE.Vector3): void {
    const want = this.inCave(player) ? 1 : 0;
    const k = this.caveK + (want - this.caveK) * Math.min(1, dt * 2.5);
    if (Math.abs(k - this.caveK) < 0.001 && k === want) return;
    this.caveK = k;
    this.dim = 0.72 * k;
    this.sun.intensity = lerp(2.2, 0.25, k);
    for (const l of this.caveLights) l.intensity = lerp(0.6, 1, k) * (l.userData.full as number);
  }

  private readonly caveLights: THREE.PointLight[] = [];

  /** Shows which places are already found (no light column) and heard (quiet stone). */
  markPlaces(seen: string[], heard: string[]): void {
    for (const p of this.places) {
      p.beam.visible = !seen.includes(p.def.id);
      if (heard.includes(p.def.id)) hushStone(p.stone);
    }
  }

  private updatePlaces(dt: number, time: number, player: THREE.Vector3): { bounce: boolean; chime: number } {
    for (const p of this.places) animateStone(p.stone, time + p.def.x);
    const beamMat = this.places[0]?.beam.material as THREE.MeshBasicMaterial | undefined;
    if (beamMat) beamMat.opacity = 0.12 + Math.sin(time * 1.5) * 0.05;
    for (const m of this.movers) {
      const w = Math.sin(time * 1.2 + m.phase);
      const pl = m.o.userData.placed as Placed | undefined;
      if (!pl) continue;
      if (m.kind === 'bob') m.o.position.copy(pl.p0).addScaledVector(pl.up, m.base + w * m.amp - pl.y0);
      else {
        _e.copy(pl.e0);
        if (m.kind === 'sway') _e.z = m.base + w * m.amp;
        else {
          pl.spin += dt * m.amp;
          _e.y = pl.e0.y + pl.spin;
        }
        m.o.quaternion.setFromEuler(_e).premultiply(pl.qup);
      }
    }
    for (const f of this.puffs) {
      if (Math.random() < dt * f.rate) {
        _q2.setFromUnitVectors(_d.set(0, 1, 0), this.up(f.p, _d2));
        this._t.set((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5).applyQuaternion(_q2).add(f.p);
        this.fx.emit(this._t, this._t2.set((Math.random() - 0.5) * 0.6, f.up, (Math.random() - 0.5) * 0.6), f.color, 1.6, 2.2, { grow: 2.2, drag: 0.4 });
      }
    }
    let chime = -1;
    const pd = this.up(player, _d);
    for (const c of this.chimes) {
      c.cool = Math.max(0, c.cool - dt);
      if (c.cool <= 0 && this.globe.arc(c.d, pd) < 1.9) {
        c.cool = 1.2;
        chime = c.note;
        c.head.scale.setScalar(1.35);
      }
      c.head.scale.setScalar(1 + (c.head.scale.x - 1) * Math.max(0, 1 - dt * 5));
    }
    let bounce = false;
    const pa = this.alt(player);
    for (const b of this.bouncePads) if (this.globe.arc(b.d, pd) < b.r && Math.abs(pa - b.top) < 0.3) bounce = true;
    return { bounce, chime };
  }

  /**
   * One step of the planet's life. `frame` is the view's frame (its +y is the local up where the
   * player or ship is): the sky, the sun, the fill light and the motes are set by it.
   */
  update(dt: number, time: number, player: THREE.Vector3, focus: THREE.Vector3, camera: THREE.Camera, frame: THREE.Quaternion): { geyserLaunch: boolean; bounce: boolean; chime: number } {
    this.sky.position.copy(camera.position);
    this.sky.quaternion.copy(frame);
    this.viewRight.setFromMatrixColumn(camera.matrixWorld, 0);
    const up = _p.set(0, 1, 0).applyQuaternion(frame);
    this.hemi.position.copy(up);
    this.scene.environmentRotation.setFromQuaternion(_q.copy(frame).invert());
    GROUND_TIME.value = time;
    this.motes?.update(dt, focus, frame);
    (this.sky.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    if (this.def.id === 'pebble') this.updateDusk(up);
    if (this.cave) this.updateCaveLight(dt, player);
    if (this.storm) this.storm.windW.copy(this.storm.wind).applyQuaternion(frame);
    if (this.storm && dt > 0) this.updateStorm(dt, focus, frame);
    if (this.wreckSmoke && Math.random() < dt * 5) {
      this.fx.emit(this.wreckSmoke, this._t2.set(Math.random() - 0.5, 2.5, Math.random() - 0.5), 0x8a86a0, 2, 2.2, { grow: 2.5, drag: 0.5 });
    }
    for (const n of this.npcs) if (n.id !== 'pip') n.bean.update(dt, 0, true, 0);
    for (const g of this.gears) {
      const pl = g.group.userData.placed as Placed | undefined;
      if (!g.taken && !g.buried && pl) g.group.quaternion.setFromAxisAngle(_d.set(0, 1, 0), time * 1.5).premultiply(pl.qup);
    }
    this.sun.position.copy(focus).addScaledVector(_d.copy(this.sunDir).applyQuaternion(frame), 120);
    this.sun.target.position.copy(focus);
    for (const c of this.clouds) {
      _q2.setFromAxisAngle(c.axis, dt * c.speed);
      c.o.position.sub(this.globe.c).applyQuaternion(_q2).add(this.globe.c);
      c.o.quaternion.premultiply(_q2);
    }
    for (const b of this.blinkers) b.visible = Math.sin(time * 4 + b.position.x) > -0.3;
    for (const f of this.fumaroles) {
      if (Math.random() < dt * 2.5 && f.distanceToSquared(focus) < 90 * 90) this.fx.emit(f, this._t2.set((Math.random() - 0.5) * 0.6, 2.2, (Math.random() - 0.5) * 0.6), 0xffffff, 1.3, 1.6, { grow: 2.2, drag: 0.4 });
    }
    if (this.probe && !this.probe.taken) this.probe.light.visible = Math.sin(time * 6) > 0;
    for (const l of this.lamps) {
      if (l.t <= 0) continue;
      l.t -= dt;
      l.lit.visible = l.t > 0 && (l.t > 2 || Math.sin(time * 18) > -0.4);
    }
    this.updateCreatures(dt, time, player);
    // geysers
    let launch = false;
    const tmp = this._t;
    const vel = this._t2;
    const pd = this.up(player, _d2);
    const pa = this.alt(player);
    for (const g of this.geysers) {
      g.timer -= dt;
      // rumble just before it blows: the vent shakes and puffs
      const warn = !g.erupting && g.timer < 1.2;
      g.vent.position.copy(g.ventAt).add(tmp.set(warn ? Math.sin(time * 50) * 0.08 : 0, 0, 0).applyQuaternion(g.q));
      if (warn && Math.random() < dt * 14) {
        tmp.set(Math.random() - 0.5, 0.4, Math.random() - 0.5).applyQuaternion(g.q).add(g.pos);
        vel.set(0, 4, 0);
        this.fx.emit(tmp, vel, 0xffffff, 1.4, 0.8, { grow: 1.5 });
      }
      if (g.timer <= 0) {
        g.erupting = !g.erupting;
        g.timer = g.erupting ? 2.2 : 3.5 + Math.random() * 2;
      }
      if (g.erupting) {
        for (let i = 0; i < 3; i++) {
          tmp.set(Math.random() - 0.5, 0.5, Math.random() - 0.5).applyQuaternion(g.q).add(g.pos);
          vel.set((Math.random() - 0.5) * 2, 14 + Math.random() * 8, (Math.random() - 0.5) * 2);
          this.fx.emit(tmp, vel, 0xffffff, 2.2, 1.4, { g: 6, grow: 2, drag: 0.6 });
        }
        if (this.globe.arc(g.d, pd) < 2.3 && pa < g.y + 3) launch = true;
      } else if (Math.random() < dt * 3) {
        // a soft plume between bursts, tall enough to show over the rise as you walk to it
        tmp.set(0, 0.4, 0).applyQuaternion(g.q).add(g.pos);
        vel.set(0, 3.4, 0);
        this.fx.emit(tmp, vel, 0xeaf6ff, 1.3, 2.2, { grow: 2.4, drag: 0.15 });
      }
    }
    const pl = this.updatePlaces(dt, time, player);
    this.fx.update(dt);
    return { geyserLaunch: launch, bounce: pl.bounce, chime: pl.chime };
  }

  /** Creatures wander round their homes along the ground; shy ones hop away from you. */
  private updateCreatures(dt: number, time: number, player: THREE.Vector3): void {
    const g = this.globe;
    const pd = g.up(player, _p);
    const t = this._t;
    for (const c of this.creatures) {
      if (c.kind === 'plant') {
        c.model.animate(time + c.phase, 0);
        continue;
      }
      if (c.mind && think(this, c, dt, time, player, this.sense, (b) => (this.bump = b))) continue;
      if (c === this.holdStill && !c.mind) {
        c.moving = Math.max(0, c.moving - dt * 4);
        c.model.animate(time + c.phase, c.moving);
        continue;
      }
      const dp = g.arc(c.dir, pd);
      let speed = c.speed;
      if (c.shy && dp < 4.5) {
        // hop away a little, then settle again
        g.towards(c.dir, pd, t).negate();
        g.step(c.dir, t, 6, c.target);
        c.wait = 0;
        speed *= 1.8;
      }
      if (c.wait > 0) {
        c.wait -= dt;
        c.moving = Math.max(0, c.moving - dt * 4);
        if (c.wait <= 0) {
          // somewhere new near home, inside its own land
          for (let k = 0; k < 6; k++) {
            const a = Math.random() * Math.PI * 2;
            g.towards(c.home, _d.set(Math.cos(a), Math.sin(a), Math.cos(a * 1.7 + 1)), t);
            g.step(c.home, t, 4 + Math.random() * Math.max(2, c.roam - 4), c.target);
            if (this.allowed(c, c.target)) break;
            c.target.copy(c.home);
          }
        }
      } else {
        const d = g.arc(c.dir, c.target);
        if (d < 0.4) c.wait = 1 + Math.random() * 3;
        else {
          g.towards(c.dir, c.target, t);
          g.step(c.dir, t, Math.min(d, speed * dt), _w);
          // it never walks out of its own land
          if (this.allowed(c, _w)) c.dir.copy(_w);
          else {
            c.target.copy(c.dir);
            c.wait = 0.5 + Math.random();
          }
          // turn smoothly towards where it walks
          c.fwd.lerp(t, Math.min(1, dt * 6));
          c.moving = Math.min(1, c.moving + dt * 4);
        }
      }
      g.towards(c.dir, c.fwd, c.fwd);
      this.poseCreature(c);
      if (c.model.hover < 3) {
        _w.copy(c.dir);
        this.collideP(c.obj.position, c.model.radius, 1);
        g.up(c.obj.position, c.dir);
        // pushed out of its land by a rock: stay put instead
        if (!this.allowed(c, c.dir)) c.dir.copy(_w);
        this.poseCreature(c);
      }
      c.model.animate(time + c.phase, c.moving);
    }
  }

  /** May creature c stand at direction d? (in its own lands, or inside the cave for cave ones) */
  allowed(c: Creature, d: THREE.Vector3): boolean {
    if (c.cave) {
      const l = this.cave!.local(d, _d2);
      const q = this.cave!.at(l.x, l.z);
      return !!q && q.d < q.wall - c.model.radius;
    }
    return c.biomes.includes(this.biome(d));
  }

  /** The land a creature stands in (the cave counts as its own). */
  landOf(c: Creature): BiomeId | 'outside' {
    if (c.cave) return this.cave?.floorAt(c.dir) != null ? 'cave' : 'outside';
    return this.biome(c.dir);
  }

  /** True when some species on this planet has any scannable left to find. */
  speciesHere(): SpeciesId[] {
    return SPECIES.filter((s) => s.planet === this.def.id).map((s) => s.id);
  }

  /** Frees the per-visit GPU resources (shared toon materials and cached geometry stay). */
  dispose(): void {
    this.terrain?.geometry.dispose();
    if (this.terrain) disposeMat(this.terrain);
    this.motes?.dispose();
    this.grass?.geometry.dispose();
    if (this.grass) disposeMat(this.grass);
    (this.places[0]?.beam.material as THREE.Material | undefined)?.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.sky.geometry.dispose();
    this.fx.points.geometry.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.traverse((o) => {
      if (o.userData.ownGeo) (o as THREE.Mesh).geometry.dispose();
    });
  }
}
