import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { glowTexture } from './palette';

// The finish on top of the models: glow on bright things (bloom), a soft vignette with a gentle
// colour lift, reflections from the sky (an environment map made from each area's sky colours),
// and drifting motes in the air. Graphics 'high' uses all of it; 'medium' skips post-processing.

export interface Composer {
  composer: EffectComposer;
  render: RenderPass;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  setSize(w: number, h: number): void;
  draw(scene: THREE.Scene, camera: THREE.Camera): void;
}

export function makeComposer(renderer: THREE.WebGLRenderer): Composer {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer);
  const render = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  composer.addPass(render);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.38, 0.4, 1.2);
  composer.addPass(bloom);
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, vig: { value: 0.28 }, sat: { value: 1.08 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float vig, sat; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        c.rgb = mix(vec3(l), c.rgb, sat);
        vec2 d = vUv - 0.5;
        float v = smoothstep(0.9, 0.25, length(d * vec2(1.0, 1.2)));
        c.rgb *= mix(1.0 - vig, 1.0, v);
        gl_FragColor = c;
      }`,
  });
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  return {
    composer,
    render,
    bloom,
    grade,
    setSize(w, h) {
      composer.setSize(w, h);
      bloom.resolution.set(w / 2, h / 2);
    },
    draw(scene, camera) {
      render.scene = scene;
      render.camera = camera;
      composer.render();
    },
  };
}

/** An environment map from a sky gradient (top, horizon, ground), for soft reflections. */
export function skyEnvironment(renderer: THREE.WebGLRenderer, top: number, horizon: number, ground: number, sun = 0xffffff): THREE.Texture {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      top: { value: new THREE.Color(top) },
      horizon: { value: new THREE.Color(horizon) },
      ground: { value: new THREE.Color(ground) },
      sun: { value: new THREE.Color(sun) },
      sunDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 top, horizon, ground, sun, sunDir; varying vec3 vD;
      void main() {
        float h = vD.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, ground, smoothstep(0.0, 0.3, -h));
        c += sun * pow(max(dot(vD, sunDir), 0.0), 24.0) * 2.0;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0.02);
  pm.dispose();
  mat.dispose();
  return rt.texture;
}

export type MoteKind = 'sparkle' | 'pollen' | 'snow' | 'dust';

/** Motes drifting in a box that follows the camera: pollen, snow, dust or sparkles. */
const _mq = new THREE.Quaternion();
const _mv = new THREE.Vector3();

export class Motes {
  readonly points: THREE.Points;
  private readonly seed: Float32Array;
  private t = 0;
  private readonly half = 22;
  private readonly height = 14;

  constructor(
    private readonly kind: MoteKind,
    private readonly n: number,
  ) {
    const pos = new Float32Array(n * 3);
    this.seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(Math.random() - 0.5) * this.half * 2, Math.random() * this.height, (Math.random() - 0.5) * this.half * 2], i * 3);
      this.seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const look: Record<MoteKind, [number, number, number]> = {
      sparkle: [0xd9c8ff, 0.16, 0.9],
      pollen: [0xfff3a0, 0.12, 0.85],
      snow: [0xffffff, 0.16, 0.95],
      dust: [0xffd9a8, 0.1, 0.6],
    };
    const [color, size, opacity] = look[kind];
    const mat = new THREE.PointsMaterial({
      size,
      map: glowTexture(),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: kind === 'snow' ? THREE.NormalBlending : THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  /**
   * Drifts the motes and keeps them in a box round `at`, laid out in `frame` (its +y is the local
   * up), so snow falls down and dust blows along the ground anywhere on a round planet.
   */
  update(dt: number, at: THREE.Vector3, frame: THREE.Quaternion): void {
    this.t += dt;
    const p = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = p.array as Float32Array;
    const fall = this.kind === 'snow' ? -1.4 : this.kind === 'dust' ? 0 : 0.25;
    const wind = this.kind === 'dust' ? 2.2 : this.kind === 'snow' ? 0.4 : 0.15;
    const inv = _mq.copy(frame).invert();
    for (let i = 0; i < this.n; i++) {
      const s = this.seed[i];
      const k = i * 3;
      // into the frame, relative to `at`
      const l = _mv.set(a[k] - at.x, a[k + 1] - at.y, a[k + 2] - at.z).applyQuaternion(inv);
      l.x += (Math.sin(this.t * 0.5 + s * 20) * 0.3 + wind) * dt;
      l.y += (fall + Math.sin(this.t * 0.8 + s * 31) * 0.2) * dt * (0.6 + s * 0.8);
      l.z += Math.cos(this.t * 0.4 + s * 17) * 0.3 * dt;
      const w = this.half * 2;
      l.x -= Math.floor((l.x + this.half) / w) * w;
      l.z -= Math.floor((l.z + this.half) / w) * w;
      l.y -= Math.floor((l.y + 2) / this.height) * this.height;
      l.applyQuaternion(frame);
      a[k] = l.x + at.x;
      a[k + 1] = l.y + at.y;
      a[k + 2] = l.z + at.z;
    }
    p.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
