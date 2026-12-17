import * as THREE from 'three';
import { Noise3D } from '../core/math';
import type { PlanetId } from './planets';

// Each planet has three lands, laid round it like the bands of a ball: the home land round the
// landing pad, a belt round the middle, and the far side. Walking straight on in any direction
// crosses all three and comes back. The edges wobble so they do not look drawn with a compass.
// Some creatures and plants live in only one of them (see SPECIES in planets.ts).

export type BiomeId =
  | 'plains'
  | 'craters'
  | 'glowwood'
  | 'meadow'
  | 'forest'
  | 'marsh'
  | 'snowfield'
  | 'ridges'
  | 'basin'
  | 'dunes'
  | 'mesas'
  | 'glass'
  /** Not on the surface: Bloom's mossy cave under the forest. */
  | 'cave';

/** Home, belt and far side of each planet. */
export const BIOMES: Record<PlanetId, [BiomeId, BiomeId, BiomeId]> = {
  pebble: ['plains', 'craters', 'glowwood'],
  bloom: ['meadow', 'forest', 'marsh'],
  frost: ['snowfield', 'ridges', 'basin'],
  dune: ['dunes', 'mesas', 'glass'],
};

/** Where the home land ends and the far side starts: degrees round from the pad. */
const EDGES: Record<PlanetId, [number, number]> = {
  pebble: [55, 125],
  bloom: [50, 122],
  frost: [55, 125],
  dune: [50, 125],
};

const noises = new Map<PlanetId, Noise3D>();
const DEG = 180 / Math.PI;

/** Degrees round from the pad to direction d, with the wobble of the land edges. */
function degOf(planet: PlanetId, d: THREE.Vector3): number {
  let n = noises.get(planet);
  if (!n) noises.set(planet, (n = new Noise3D(planet.length * 131 + planet.charCodeAt(0))));
  return Math.acos(Math.max(-1, Math.min(1, d.y))) * DEG + n.fbm(d.x * 2.2, d.y * 2.2, d.z * 2.2, 3) * 14;
}

/** Which land is under direction d (unit, from the planet's centre; the pad is at +y). */
export function biomeAt(planet: PlanetId, d: THREE.Vector3): BiomeId {
  const deg = degOf(planet, d);
  const [a, b] = EDGES[planet];
  const [home, belt, far] = BIOMES[planet];
  return deg < a ? home : deg < b ? belt : far;
}

/** How far across the two land edges d is: 0 before an edge, 1 past it, blending over about 8 degrees. */
export function biomeBlend(planet: PlanetId, d: THREE.Vector3): { inner: number; outer: number } {
  const deg = degOf(planet, d);
  const [a, b] = EDGES[planet];
  const s = (e: number) => Math.max(0, Math.min(1, (deg - e) / 8 + 0.5));
  return { inner: s(a), outer: s(b) };
}
