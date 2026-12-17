import * as THREE from 'three';
import { RIM } from '../core/palette';
import type { PlanetId } from './planets';

// The ground's surface detail, drawn in the shader on top of the vertex colours: soft mottling at
// three scales (fading out with distance so it never shimmers), and something of each planet's
// own: grass streaks on Bloom, glints in Frost's snow, wind ripples on Dune, speckles on Pebble.

/** Shared clock for ground and grass shaders (the surface advances it). */
export const GROUND_TIME = { value: 0 };

// Hash for one-off speckles; everything smooth comes from a baked tiling noise texture, so the
// ground costs a few texture reads per pixel instead of a pile of noise maths.
// The planet is round, so the ground is looked up in 3D (a tiling noise volume) by the
// position relative to the planet's centre: no seams and no stretching anywhere.
const NOISE = /* glsl */ `
float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gN(vec3 p) { return texture(uNoise3, p).r; }
`;

let noise3: THREE.Data3DTexture | null = null;
/** 32x32x32 tiling fractal value noise (three octaves), made once. */
export function noiseVolume(): THREE.Data3DTexture {
  if (noise3) return noise3;
  const N = 32;
  const octs = [4, 8, 16].map((c, k) => {
    const v = new Float32Array(c * c * c);
    let st = 7331 + k * 104729;
    for (let i = 0; i < v.length; i++) {
      st = (st * 1664525 + 1013904223) >>> 0;
      v[i] = st / 4294967296;
    }
    return { c, v, a: 0.5 / 2 ** k };
  });
  const sm = (t: number) => t * t * (3 - 2 * t);
  const data = new Uint8Array(N * N * N);
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let n = 0;
        for (const o of octs) {
          const f = o.c / N;
          const fx = x * f;
          const fy = y * f;
          const fz = z * f;
          const ix = Math.floor(fx);
          const iy = Math.floor(fy);
          const iz = Math.floor(fz);
          const tx = sm(fx - ix);
          const ty = sm(fy - iy);
          const tz = sm(fz - iz);
          const c = o.c;
          const at = (a: number, b: number, d: number) => o.v[((d % c) * c + (b % c)) * c + (a % c)];
          const l = (a: number, b: number, t: number) => a + (b - a) * t;
          const v0 = l(l(at(ix, iy, iz), at(ix + 1, iy, iz), tx), l(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), tx), ty);
          const v1 = l(l(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), tx), l(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), tx), ty);
          n += l(v0, v1, tz) * o.a;
        }
        data[(z * N + y) * N + x] = Math.round((n / 0.875) * 255);
      }
  noise3 = new THREE.Data3DTexture(data, N, N, N);
  noise3.format = THREE.RedFormat;
  noise3.wrapS = noise3.wrapT = noise3.wrapR = THREE.RepeatWrapping;
  noise3.magFilter = THREE.LinearFilter;
  noise3.minFilter = THREE.LinearFilter;
  noise3.unpackAlignment = 1;
  noise3.needsUpdate = true;
  return noise3;
}

let noiseTex: THREE.DataTexture | null = null;
/** 128x128 tiling fractal noise (four octaves of value noise), made once. */
export function noiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 128;
  const lattice = (cells: number, seed: number) => {
    const v = new Float32Array(cells * cells);
    let s = seed;
    for (let i = 0; i < v.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      v[i] = s / 4294967296;
    }
    return v;
  };
  const sample = (v: Float32Array, cells: number, x: number, y: number) => {
    const fx = (x / N) * cells;
    const fy = (y / N) * cells;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const at = (a: number, b: number) => v[((b % cells) * cells) + (a % cells)];
    const top = at(ix, iy) * (1 - ux) + at(ix + 1, iy) * ux;
    const bot = at(ix, iy + 1) * (1 - ux) + at(ix + 1, iy + 1) * ux;
    return top * (1 - uy) + bot * uy;
  };
  const octaves = [4, 8, 16, 32].map((c, k) => ({ c, v: lattice(c, 9137 + k * 7919), a: 0.5 / 2 ** k }));
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let n = 0;
      for (const o of octaves) n += sample(o.v, o.c, x, y) * o.a;
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round((n / 0.9375) * 255);
      data[i + 3] = 255;
    }
  }
  noiseTex = new THREE.DataTexture(data, N, N);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

const ROUGH: Record<PlanetId, number> = { pebble: 0.85, bloom: 0.92, frost: 0.55, dune: 0.95 };

export function groundMaterial(planet: PlanetId, centre: THREE.Vector3): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: ROUGH[planet], metalness: 0 });
  const id = { pebble: 0, bloom: 1, frost: 2, dune: 3 }[planet];
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = RIM.color;
    shader.uniforms.uRimStrength = RIM.strength;
    shader.uniforms.uTime = GROUND_TIME;
    shader.uniforms.uNoise3 = { value: noiseVolume() };
    shader.uniforms.uCentre = { value: centre.clone() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        #define PLANET ${id}
        varying vec3 vGW;
        uniform vec3 uRim; uniform float uRimStrength; uniform float uTime; uniform highp sampler3D uNoise3; uniform vec3 uCentre;
        ${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 gp = vGW - uCentre;
        float gFade = 1.0 - smoothstep(25.0, 110.0, length(vViewPosition));
        // one texture tile is 1/scale metres across: ~90 m, ~12 m and ~2 m
        float gBig = gN(gp * 0.011);
        float gMid = gN(gp * 0.083 + 0.37);
        float gFine = gN(gp * 0.52 + 0.71);
        diffuseColor.rgb *= 0.9 + gBig * 0.18 + (gMid - 0.5) * 0.14 * gFade + (gFine - 0.5) * 0.08 * gFade;
        #if PLANET == 1
          // lighter, yellower streaks where the grass is drier
          float dry = smoothstep(0.55, 0.75, gN(vec3(gp.x * 0.02, gp.y * 0.035, gp.z * 0.055) + 0.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.08, 0.82), dry * 0.6);
        #elif PLANET == 3
          // wind ripples across the sand
          float rip = sin(gp.x * 1.25 + gp.z * 0.45 + gp.y * 0.8 + gN(gp * 0.037 + 0.2) * 7.0);
          diffuseColor.rgb *= 1.0 + rip * 0.08 * gFade;
        #elif PLANET == 0
          float spk = step(0.96, gHash(floor(gp * 5.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25, spk * 0.6 * gFade);
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #if PLANET == 2
          // glints in the snow that twinkle as you move
          vec3 gc = floor(gp * 7.0);
          float gh = gHash(gc);
          float glint = step(0.985, gh) * pow(max(0.0, sin(uTime * 2.5 + gh * 60.0 + dot(normalize(vViewPosition), vec3(9.0)))), 6.0);
          totalEmissiveRadiance += vec3(1.2, 1.3, 1.5) * glint * gFade;
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * uRimStrength * 0.5;
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `ground${id}`;
  return mat;
}

/** Tufts of grass (one instance per tuft) that sway in the wind. */
export function grassTufts(spots: { p: THREE.Vector3; q: THREE.Quaternion; s: number; r: number }[], colors: number[]): THREE.InstancedMesh | null {
  if (!spots.length) return null;
  const pos: number[] = [];
  const shade: number[] = [];
  const BLADES = 6;
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + b * 0.7;
    const d = 0.05 + ((b * 37) % 7) * 0.015;
    const cx = Math.cos(a) * d;
    const cz = Math.sin(a) * d;
    const h = 0.35 + ((b * 53) % 5) * 0.07;
    const lean = 0.1 + ((b * 29) % 3) * 0.05;
    const w = 0.045;
    const nx = -Math.sin(a) * w;
    const nz = Math.cos(a) * w;
    const tip = [cx + Math.cos(a) * lean, h, cz + Math.sin(a) * lean];
    // both windings, so each side faces the light
    pos.push(cx - nx, 0, cz - nz, cx + nx, 0, cz + nz, ...tip, cx + nx, 0, cz + nz, cx - nx, 0, cz - nz, ...tip);
    shade.push(0.65, 0.65, 1.15, 0.65, 0.65, 1.15);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  const n = new Float32Array(pos.length);
  for (let i = 0; i < n.length; i += 3) n[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = GROUND_TIME;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float shade;\nvarying float vShade;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vShade = shade;
        float ph = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
        float hh = position.y * position.y * 4.0;
        transformed.x += sin(uTime * 1.6 + ph) * 0.09 * hh;
        transformed.z += cos(uTime * 1.2 + ph * 1.4) * 0.06 * hh;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade;');
  };
  mat.customProgramCacheKey = () => 'grass1';
  const mesh = new THREE.InstancedMesh(g, mat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  spots.forEach((s, i) => {
    // stand up along the ground's own up (spots carry it), turned at random
    q.setFromAxisAngle(up, s.r * Math.PI * 2).premultiply(s.q);
    m.compose(s.p, q, new THREE.Vector3(s.s, s.s * (0.8 + s.r * 0.5), s.s));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.setHex(colors[Math.floor(s.r * 97) % colors.length]));
  });
  mesh.receiveShadow = true;
  return mesh;
}
