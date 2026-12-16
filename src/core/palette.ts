import * as THREE from 'three';

// Couch Party Island's look: bright palette and three-band toon shading (ported from couch/src/core/palette.js).
export const COLORS = {
  grass: 0x7ad65a,
  grassDark: 0x58b947,
  dirt: 0xd99a62,
  sand: 0xf7e1a6,
  water: 0x56c6f0,
  trunk: 0xa0704a,
  leaf: 0x4cc46a,
  leafLight: 0x86e070,
  rock: 0xbdb8cf,
  rockDark: 0x9a94b2,
  candyPink: 0xff9fd0,
  candyBlue: 0x8fd8ff,
  candyYellow: 0xffe47a,
  candyMint: 0x9ff0c8,
  candyLilac: 0xc9a8ff,
  gold: 0xffd23f,
  white: 0xffffff,
  ink: 0x2b2340,
  blush: 0xff8fa8,
  cream: 0xfff3dc,
  coral: 0xff5d73,
  sky: 0x4cc9f0,
  tangerine: 0xff8c42,
  grape: 0x9b5de5,
  mint: 0x3ddc97,
};

let gradientMap: THREE.DataTexture | null = null;
export function getGradientMap(): THREE.DataTexture {
  if (!gradientMap) {
    // Three soft bands: shadow, mid, lit.
    const data = new Uint8Array([150, 150, 150, 255, 205, 205, 205, 255, 255, 255, 255, 255]);
    gradientMap = new THREE.DataTexture(data, 3, 1);
    gradientMap.minFilter = THREE.NearestFilter;
    gradientMap.magFilter = THREE.NearestFilter;
    gradientMap.needsUpdate = true;
  }
  return gradientMap;
}

const cache = new Map<string, THREE.Material>();

export interface ToonOpts {
  transparent?: boolean;
  opacity?: number;
  emissive?: number;
  vertexColors?: boolean;
  /** Surface roughness (0 glossy .. 1 matte); default 0.68. */
  rough?: number;
  metal?: number;
}

/** Rim light shared by every material: a soft edge glow in the sky's colour (set per area). */
export const RIM = { color: { value: new THREE.Color(0xffffff) }, strength: { value: 0.28 } };

/** Adds the shared rim light to a standard material. */
export function withRim<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = RIM.color;
    shader.uniforms.uRimStrength = RIM.strength;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim;\nuniform float uRimStrength;')
      .replace(
        '#include <opaque_fragment>',
        `float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        outgoingLight += uRim * rimF * uRimStrength;
        #include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'rim1';
  return m;
}

/**
 * Shared surface material (the name is from the Couch toon days). Physically based, with a soft
 * rim light, so things read as solid objects under the planet's sky. Cached and never disposed.
 */
export function toon(color: number, o: ToonOpts = {}): THREE.MeshStandardMaterial {
  const key = `t|${color}|${o.transparent}|${o.opacity}|${o.emissive}|${o.vertexColors}|${o.rough}|${o.metal}`;
  let m = cache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = withRim(
      new THREE.MeshStandardMaterial({
        color,
        roughness: o.rough ?? 0.68,
        metalness: o.metal ?? 0,
        transparent: o.transparent ?? false,
        opacity: o.opacity ?? 1,
        emissive: o.emissive ?? 0,
        vertexColors: o.vertexColors ?? false,
      }),
    );
    if (o.transparent) m.depthWrite = false;
    cache.set(key, m);
  }
  return m;
}

/**
 * Low graphics: every standard material in a scene is drawn with a plain Lambert copy instead
 * (no reflections, no rim, far cheaper per pixel). The copy shares the original's colours and
 * follows its opacity, so paint changes and fades still show. `on = false` puts the originals back.
 */
const liteOf = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
export function liteSwap(root: THREE.Object3D, on: boolean): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.Material;
    if (!m || Array.isArray(m)) return;
    if (on) {
      if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
      mesh.material = liteFor(m as THREE.MeshStandardMaterial);
      mesh.userData.fullMat = m;
    } else if (mesh.userData.fullMat) {
      mesh.material = mesh.userData.fullMat;
      delete mesh.userData.fullMat;
    }
  });
}

/** Disposes a mesh's own material, and its low-graphics copy if it has one. */
export function disposeMat(mesh: THREE.Mesh): void {
  const full = (mesh.userData.fullMat as THREE.Material | undefined) ?? (mesh.material as THREE.Material);
  liteOf.get(full)?.dispose();
  full.dispose();
}

function liteFor(m: THREE.MeshStandardMaterial): THREE.MeshLambertMaterial {
  let l = liteOf.get(m);
  if (!l) {
    l = new THREE.MeshLambertMaterial({ vertexColors: m.vertexColors, side: m.side, map: m.map, depthWrite: m.depthWrite });
    l.color = m.color;
    l.emissive = m.emissive;
    for (const k of ['opacity', 'transparent', 'visible', 'emissiveIntensity'] as const) {
      Object.defineProperty(l, k, { get: () => m[k], set: () => {}, configurable: true });
    }
    liteOf.set(m, l);
  }
  return l;
}

export function basic(color: number, o: { transparent?: boolean; opacity?: number; additive?: boolean } = {}): THREE.MeshBasicMaterial {
  const key = `b|${color}|${o.transparent}|${o.opacity}|${o.additive}`;
  let m = cache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: o.transparent ?? false,
      opacity: o.opacity ?? 1,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: !o.transparent,
    });
    cache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();

/** Recomputes normals per face so toon shading reads as low-poly facets. */
export function faceted(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}

/** Shared geometry, created once. */
export function sharedGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}

export const sphereGeo = (r: number, w = 16, h = 12): THREE.BufferGeometry =>
  sharedGeo(`sph${r}|${w}|${h}`, () => new THREE.SphereGeometry(r, w, h));

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

export function darken(hex: number, f: number): number {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}

/** A soft round glow sprite texture (canvas), shared. */
let glowTex: THREE.Texture | null = null;
export function glowTexture(): THREE.Texture {
  if (!glowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(c);
  }
  return glowTex;
}
