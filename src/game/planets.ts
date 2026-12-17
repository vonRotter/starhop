import * as THREE from 'three';
import type { BiomeId } from './biomes';

export type PlanetId = 'pebble' | 'bloom' | 'frost' | 'dune';
export type ResourceId = 'crystal' | 'ice' | 'fruit';
export type SpeciesId =
  | 'rockpup'
  | 'bouncer'
  | 'shellby'
  | 'flutter'
  | 'waddle'
  | 'snowpuff'
  | 'scuttle'
  | 'skyjelly'
  | 'glowcap'
  | 'sunpuff'
  | 'frostbell'
  | 'spinecactus'
  | 'rollo'
  | 'moonmoth'
  | 'crystalfern'
  | 'mossback'
  | 'lilyhop'
  | 'bubblereed'
  | 'dripling'
  | 'fluffowl'
  | 'steamray'
  | 'embertulip'
  | 'stilty'
  | 'prismbeetle'
  | 'glassbloom';

export interface SpeciesDef {
  id: SpeciesId;
  kind: 'creature' | 'plant';
  planet: PlanetId;
  color: number;
  /** The lands it lives in: it is only ever found there. */
  biomes: BiomeId[];
}

export const SPECIES: SpeciesDef[] = [
  { id: 'rockpup', kind: 'creature', planet: 'pebble', color: 0xb9a8e6, biomes: ['plains', 'craters'] },
  { id: 'rollo', kind: 'creature', planet: 'pebble', color: 0x9a8bd0, biomes: ['craters'] },
  { id: 'moonmoth', kind: 'creature', planet: 'pebble', color: 0xe8f4ff, biomes: ['glowwood'] },
  { id: 'glowcap', kind: 'plant', planet: 'pebble', color: 0x7ef0e0, biomes: ['plains', 'craters', 'glowwood'] },
  { id: 'crystalfern', kind: 'plant', planet: 'pebble', color: 0x9ff0ff, biomes: ['glowwood'] },
  { id: 'bouncer', kind: 'creature', planet: 'bloom', color: 0xff8fc8, biomes: ['meadow', 'forest'] },
  { id: 'shellby', kind: 'creature', planet: 'bloom', color: 0xffd23f, biomes: ['meadow', 'marsh'] },
  { id: 'flutter', kind: 'creature', planet: 'bloom', color: 0x9b5de5, biomes: ['meadow', 'forest'] },
  { id: 'mossback', kind: 'creature', planet: 'bloom', color: 0x6a9a3a, biomes: ['forest'] },
  { id: 'lilyhop', kind: 'creature', planet: 'bloom', color: 0x58c87a, biomes: ['marsh'] },
  { id: 'dripling', kind: 'creature', planet: 'bloom', color: 0x7fd8ff, biomes: ['cave'] },
  { id: 'sunpuff', kind: 'plant', planet: 'bloom', color: 0xffc93c, biomes: ['meadow'] },
  { id: 'bubblereed', kind: 'plant', planet: 'bloom', color: 0x8fe8d0, biomes: ['marsh'] },
  { id: 'waddle', kind: 'creature', planet: 'frost', color: 0x3a4a8a, biomes: ['snowfield', 'ridges'] },
  { id: 'snowpuff', kind: 'creature', planet: 'frost', color: 0xffffff, biomes: ['snowfield'] },
  { id: 'fluffowl', kind: 'creature', planet: 'frost', color: 0xf4efff, biomes: ['ridges'] },
  { id: 'steamray', kind: 'creature', planet: 'frost', color: 0xff9f8a, biomes: ['basin'] },
  { id: 'frostbell', kind: 'plant', planet: 'frost', color: 0x8fd8ff, biomes: ['snowfield', 'ridges'] },
  { id: 'embertulip', kind: 'plant', planet: 'frost', color: 0xff7a5a, biomes: ['basin'] },
  { id: 'scuttle', kind: 'creature', planet: 'dune', color: 0xff6b3d, biomes: ['dunes', 'mesas'] },
  { id: 'skyjelly', kind: 'creature', planet: 'dune', color: 0xc9a8ff, biomes: ['dunes', 'mesas', 'glass'] },
  { id: 'stilty', kind: 'creature', planet: 'dune', color: 0xff9fb8, biomes: ['mesas'] },
  { id: 'prismbeetle', kind: 'creature', planet: 'dune', color: 0x9fe8ff, biomes: ['glass'] },
  { id: 'spinecactus', kind: 'plant', planet: 'dune', color: 0x3ddc97, biomes: ['dunes', 'mesas'] },
  { id: 'glassbloom', kind: 'plant', planet: 'dune', color: 0xd8b8ff, biomes: ['glass'] },
];

export const speciesById = (id: SpeciesId): SpeciesDef => SPECIES.find((s) => s.id === id)!;

export interface PlanetDef {
  id: PlanetId;
  /** Position in the star system (the sun is at the origin). */
  pos: THREE.Vector3;
  radius: number;
  /** Space look: banded colours from low to high ground. */
  bands: number[];
  atmosphere: number;
  ring?: number;
  /** Behind the space storm: reachable only with the hyperdrive. */
  locked?: boolean;
  seed: number;
  // surface
  skyTop: number;
  skyHorizon: number;
  ground: [number, number, number, number]; // low, mid, high, accent
  sunColor: number;
  ambient: number;
  /** Radius of the walkable planet (metres; the space view draws it bigger). */
  size: number;
  /** Pull at the surface: bigger planets pull harder (1 = Bloom). */
  gravity: number;
  hillAmp: number;
  hillScale: number;
}

/** Surface gravity grows with the planet's size (same rock all through): Bloom (95 m) is 1. */
export const gravityOf = (size: number): number => size / 95;

export const PLANETS: PlanetDef[] = [
  {
    id: 'pebble',
    pos: new THREE.Vector3(2400, 0, 600),
    radius: 170,
    bands: [0x8d7fc4, 0xa898dc, 0xc9b8f0, 0xe6dcff],
    atmosphere: 0xc9a8ff,
    seed: 11,
    skyTop: 0x6f5fc8,
    skyHorizon: 0xffc6e8,
    ground: [0x9a8bd0, 0xb3a5e3, 0xd2c6f4, 0x7ef0e0],
    sunColor: 0xfff0dd,
    ambient: 0.7,
    size: 60,
    gravity: gravityOf(60),
    hillAmp: 7,
    hillScale: 0.012,
  },
  {
    id: 'bloom',
    pos: new THREE.Vector3(-900, 150, 3000),
    radius: 330,
    bands: [0x3aa6e0, 0x58b947, 0x7ad65a, 0xf7e1a6],
    atmosphere: 0x8fe8ff,
    seed: 23,
    skyTop: 0x4cc9f0,
    skyHorizon: 0xe9fbff,
    ground: [0x58b947, 0x7ad65a, 0xa4e36a, 0xffe47a],
    sunColor: 0xfff6e0,
    ambient: 0.75,
    size: 95,
    gravity: gravityOf(95),
    hillAmp: 11,
    hillScale: 0.01,
  },
  {
    id: 'frost',
    pos: new THREE.Vector3(-3000, -250, -1500),
    radius: 290,
    bands: [0x8fd8ff, 0xc8eeff, 0xeaf8ff, 0xffffff],
    atmosphere: 0xd8f4ff,
    ring: 0xbfe6ff,
    seed: 37,
    skyTop: 0x4a6ae8,
    skyHorizon: 0xf2dcff,
    ground: [0x9fd0f5, 0xd2eafc, 0xffffff, 0xc9b8ff],
    sunColor: 0xeef6ff,
    ambient: 0.8,
    size: 80,
    gravity: gravityOf(80),
    hillAmp: 15,
    hillScale: 0.011,
  },
  {
    id: 'dune',
    pos: new THREE.Vector3(6200, 400, 5600),
    radius: 360,
    bands: [0xd98a4a, 0xf2b36b, 0xf7d59a, 0xff9fd0],
    atmosphere: 0xffc28a,
    locked: true,
    seed: 53,
    skyTop: 0xff9a6b,
    skyHorizon: 0xffe3b0,
    ground: [0xe9a35e, 0xf5c27e, 0xfadca4, 0xffb08a],
    sunColor: 0xfff0d0,
    ambient: 0.7,
    size: 105,
    gravity: gravityOf(105),
    hillAmp: 9,
    hillScale: 0.008,
  },
];

export const planetById = (id: PlanetId): PlanetDef => PLANETS.find((p) => p.id === id)!;

/** The ion storm around Dune. */
export const STORM_RADIUS = 1500;

export const SUN_RADIUS = 380;

/** Planets where the astronaut needs the air meter. */
export const HOSTILE: PlanetId[] = ['frost', 'dune'];

/** Resource nodes on each landing zone (planet completion: collect all). */
export const NODE_COUNT: Record<PlanetId, number> = { pebble: 5, bloom: 11, frost: 11, dune: 10 };
