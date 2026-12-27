import * as THREE from 'three';
import { SeededRandom, clamp } from '../core/math';
import { COLORS, basic, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import type { MapFrame } from './globe';
import { Bean, makeCreature, type CreatureModel } from './models';
import { PLACES } from './places';
import { SPECIES, type SpeciesId } from './planets';
import type { GameState, HatId } from './state';
import type { Surface } from './surface';
import { TRIALS } from './trials';

// The end of the game. When every one of Pip's and Bolt's quests is done a big paper lantern stands
// by the pad on Pebble, unlit. Lighting it (the player does that, when they want to) begins the
// feast: dusk falls, Pip, Bolt and the creatures you have found dance round it, lanterns rise,
// fireworks, and at last a card with what you have done. After that the lantern stays lit.

/** Seconds from the match to the card. */
export const FEAST = 38;
const MAX_GUESTS = 9;

export interface Caption {
  at: number;
  key: string;
  vars: Record<string, string | number>;
}

/** What is said on the way, with the player's own numbers. */
export function captions(s: GameState): Caption[] {
  const stars = TRIALS.filter((d) => s.trials[d.id] !== undefined).length;
  return [
    { at: 2, key: 'endCap1', vars: {} },
    { at: 8.5, key: 'endCap2', vars: { n: s.finds.length, m: SPECIES.length } },
    { at: 15, key: 'endCap3', vars: { n: s.echoes.length, m: PLACES.length, k: stars } },
    { at: 21.5, key: s.song.done ? 'endCap4Awake' : 'endCap4Asleep', vars: {} },
    { at: 29, key: 'endCap5', vars: {} },
  ];
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const FIRE = [0xff5d73, 0xffd23f, 0x4cc9f0, 0x3ddc97, 0xc9a8ff, 0xffb347];

interface Guest {
  o: THREE.Object3D;
  base: THREE.Vector3;
  up: THREE.Vector3;
  model: CreatureModel | null;
  bean: Bean | null;
  phase: number;
}

export class Party {
  readonly pos: THREE.Vector3;
  private readonly up: THREE.Vector3;
  private readonly f: MapFrame;
  private readonly skin: THREE.MeshStandardMaterial;
  private readonly glow: THREE.Sprite;
  private readonly bulbs: THREE.InstancedMesh;
  private guests: Guest[] = [];
  private lanterns: THREE.InstancedMesh | null = null;
  private next = 0;
  private readonly rng = new SeededRandom(4711);
  /** Where the player stands to light it, and during the feast. */
  readonly stand: THREE.Vector3;
  /** A burst went off this step. */
  bang = false;

  constructor(
    private readonly surf: Surface,
    x: number,
    z: number,
    lit: boolean,
  ) {
    const g = surf.globe;
    this.f = g.frameAt(g.pad, x, z);
    this.pos = this.at(0, 0);
    this.up = g.up(this.pos);
    this.stand = this.at(-1.9, -1.9);
    const post = mesh(sharedGeo('feastPost', () => new THREE.CylinderGeometry(0.16, 0.24, 4.6, 8).translate(0, 2.3, 0)), toon(0x7a5a8a));
    const arm = mesh(sharedGeo('feastArm', () => new THREE.CylinderGeometry(0.1, 0.1, 1.9, 6).rotateZ(Math.PI / 2)), toon(0x7a5a8a), -0.8, 4.5, 0);
    const wood = new THREE.Group();
    wood.add(post, arm);
    this.put(wood, this.pos);
    this.skin = toon(0xb8505a, { rough: 0.7 }).clone();
    const lamp = new THREE.Group();
    const paper = mesh(sharedGeo('feastLamp', () => new THREE.LatheGeometry([[0.3, -1], [0.75, -0.75], [1.05, -0.2], [1.05, 0.2], [0.75, 0.75], [0.3, 1]].map(([a, b]) => new THREE.Vector2(a, b)), 12)), this.skin);
    paper.castShadow = true;
    lamp.add(paper);
    for (const y of [-1.05, 1.05]) lamp.add(mesh(sharedGeo('feastCap', () => new THREE.CylinderGeometry(0.34, 0.34, 0.16, 10)), toon(COLORS.gold), 0, y, 0));
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb347, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    this.glow.scale.setScalar(8);
    lamp.add(this.glow);
    this.put(lamp, surf.lift(this.at(-1.6, 0), 3.2));
    surf.colliders.push({ d: g.up(this.pos), r: 0.4, top: g.alt(this.pos) + 4.6, bottom: g.alt(this.pos) - 1 });
    // four poles with strings of lights between them
    const n = 4;
    const R = 7.2;
    const B = 9;
    this.bulbs = new THREE.InstancedMesh(sphereGeo(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n * B);
    this.bulbs.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.6;
      const b = ((i + 1) / n) * Math.PI * 2 + 0.6;
      const p = this.at(Math.cos(a) * R, Math.sin(a) * R);
      const pole = mesh(sharedGeo('feastPole', () => new THREE.CylinderGeometry(0.07, 0.1, 3.8, 6).translate(0, 1.9, 0)), toon(0x7a5a8a));
      this.put(pole, p);
      surf.colliders.push({ d: g.up(p), r: 0.25, top: g.alt(p) + 3.8, bottom: g.alt(p) - 1 });
      for (let k = 0; k < B; k++) {
        const t = (k + 0.5) / B;
        const q = this.at(THREE.MathUtils.lerp(Math.cos(a), Math.cos(b), t) * R, THREE.MathUtils.lerp(Math.sin(a), Math.sin(b), t) * R);
        surf.lift(q, 3.7 - Math.sin(t * Math.PI) * 0.9, _v);
        this.bulbs.setMatrixAt(i * B + k, _m.makeTranslation(_v.x, _v.y, _v.z));
        this.bulbs.setColorAt(i * B + k, c.setHex(FIRE[(i * B + k) % FIRE.length]));
      }
    }
    surf.scene.add(this.bulbs);
    this.light(lit);
  }

  private at(x: number, z: number): THREE.Vector3 {
    const g = this.surf.globe;
    const p = g.toWorld(this.f, this.f.cx + x, 0, this.f.cz + z);
    return g.setAlt(p, g.heightUnder(p));
  }

  private put(o: THREE.Object3D, p: THREE.Vector3): void {
    o.position.copy(p);
    o.quaternion.setFromUnitVectors(Y, this.surf.up(p, _w));
    this.surf.scene.add(o);
  }

  light(on: boolean): void {
    this.skin.color.setHex(on ? 0xff7a5a : 0x9a5560);
    this.skin.emissive.setHex(on ? 0xb04a10 : 0x000000);
    this.glow.visible = on;
    this.bulbs.visible = on;
  }

  /** Only the strings of lights: everyone has found the way, and the big lantern waits. */
  strings(on: boolean): void {
    this.bulbs.visible = on;
  }

  /** The guests arrive: Pip, Bolt, and up to nine of the kinds of creatures you have found. */
  begin(finds: readonly string[]): void {
    this.clear();
    this.light(true);
    this.next = 18;
    const kinds = SPECIES.filter((x) => x.kind === 'creature' && finds.includes(x.id)).map((x) => x.id as SpeciesId);
    // spread over the planets when there are more than there is room for
    const step = Math.max(1, kinds.length / MAX_GUESTS);
    const pick: SpeciesId[] = [];
    for (let i = 0; i < kinds.length && pick.length < MAX_GUESTS; i += step) pick.push(kinds[Math.floor(i)]);
    const all: (SpeciesId | 'pip' | 'bolt')[] = ['pip', 'bolt', ...pick];
    all.forEach((k, i) => {
      const a = -2.35 + ((i + 1) / (all.length + 1)) * Math.PI * 2;
      const p = this.at(Math.cos(a) * 4.9, Math.sin(a) * 4.9);
      let o: THREE.Object3D;
      let model: CreatureModel | null = null;
      let bean: Bean | null = null;
      const up = this.surf.up(p, new THREE.Vector3());
      if (k === 'pip' || k === 'bolt') {
        bean = k === 'pip' ? new Bean(COLORS.tangerine, { cap: true }) : new Bean(COLORS.mint, { hat: 'welder' as HatId });
        bean.group.scale.setScalar(1.45);
        o = bean.group;
      } else {
        model = makeCreature(k);
        o = model.group;
        o.scale.setScalar(Math.min(1.3, 1.15 / Math.max(0.3, model.radius)));
        p.addScaledVector(up, Math.min(1.6, model.hover));
      }
      // facing the lantern
      const z = _v.subVectors(this.pos, p);
      z.addScaledVector(up, -z.dot(up)).normalize();
      _w.crossVectors(up, z);
      o.quaternion.setFromRotationMatrix(_m.makeBasis(_w, up, z));
      if (bean) bean.frame = o.quaternion.clone();
      o.position.copy(p);
      this.surf.scene.add(o);
      this.guests.push({ o, base: p.clone(), up, model, bean, phase: i * 1.7 });
    });
    const L = 34;
    this.lanterns = new THREE.InstancedMesh(sharedGeo('skyLamp', () => new THREE.CylinderGeometry(0.42, 0.3, 0.8, 8)), basic(0xffffff).clone(), L);
    this.lanterns.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < L; i++) this.lanterns.setColorAt(i, c.setHex([0xffb347, 0xffd98a, 0xff8a6a, 0xffe9b8][i % 4]));
    this.surf.scene.add(this.lanterns);
  }

  /** `t` seconds into the feast. */
  update(dt: number, time: number, t: number): void {
    this.bang = false;
    for (const g of this.guests) {
      // everyone hops, each in their own time, higher once the fireworks start
      const h = Math.abs(Math.sin(time * 3.1 + g.phase)) * (t > 18 ? 0.75 : 0.4);
      g.o.position.copy(g.base).addScaledVector(g.up, h);
      if (g.model) g.model.animate(time + g.phase, 0.7);
      if (g.bean) {
        g.bean.wave = Math.sin(t * 0.9 + g.phase) > -0.2;
        g.bean.update(dt, 0, true, 0);
      }
    }
    if (this.lanterns) {
      const n = this.lanterns.count;
      for (let i = 0; i < n; i++) {
        const s = Math.max(0, t - 9 - (i / n) * 14);
        const a = i * 2.4;
        const r = 5 + (i % 7) * 2.1 + s * 0.35;
        _v.copy(this.pos)
          .addScaledVector(this.up, 0.6 + s * 1.7)
          .addScaledVector(_w.set(1, 0, 0).applyQuaternion(this.f.q), Math.cos(a + s * 0.03) * r)
          .addScaledVector(_w.set(0, 0, 1).applyQuaternion(this.f.q), Math.sin(a + s * 0.03) * r);
        _q.setFromUnitVectors(Y, this.up);
        this.lanterns.setMatrixAt(i, _m.compose(_v, _q, _s.setScalar(s > 0 ? Math.min(1, s) : 0.0001)));
      }
      this.lanterns.instanceMatrix.needsUpdate = true;
    }
    if (t > this.next && t < FEAST - 1.5) {
      this.next += this.rng.range(0.45, 0.95);
      this.burst();
      this.bang = true;
    }
  }

  private burst(): void {
    const r = this.rng;
    const p = _v
      .copy(this.pos)
      .addScaledVector(this.up, r.range(15, 25))
      .addScaledVector(_w.set(1, 0, 0).applyQuaternion(this.f.q), r.range(-14, 14))
      .addScaledVector(_w.set(0, 0, 1).applyQuaternion(this.f.q), r.range(-14, 14))
      .clone();
    const c = r.pick(FIRE);
    const ring = r.next() < 0.35;
    for (let i = 0; i < 46; i++) {
      const u = ring ? 0 : r.range(-1, 1);
      const a = r.next() * Math.PI * 2;
      const k = Math.sqrt(1 - u * u) * 9;
      this.surf.fx.emit(p, _w.set(Math.cos(a) * k, u * 9, Math.sin(a) * k), i % 6 ? c : 0xffffff, 1.7, 1.7, { g: 3.5, drag: 1.1 });
    }
  }

  /** Where the camera is and what it looks at: once round the lantern, up with the lanterns, and home. */
  view(t: number, pos: THREE.Vector3, look: THREE.Vector3): void {
    const a = -2.35 + t * 0.085;
    const r = 11 + Math.sin(clamp(t / FEAST, 0, 1) * Math.PI) * 3.5;
    pos.copy(this.at(Math.cos(a) * r, Math.sin(a) * r)).addScaledVector(this.up, 3.6);
    const s = (x: number): number => {
      const k = clamp(x, 0, 1);
      return k * k * (3 - 2 * k);
    };
    const high = s((t - 11) / 6) * (1 - s((t - 32) / 4));
    look.copy(this.pos).addScaledVector(this.up, 2.2 + high * 6.5);
  }

  /** The guests go home. */
  clear(): void {
    for (const g of this.guests) g.o.removeFromParent();
    this.guests = [];
    this.lanterns?.removeFromParent();
    this.lanterns?.dispose();
    this.lanterns = null;
  }

  get guestCount(): number {
    return this.guests.length;
  }
}
