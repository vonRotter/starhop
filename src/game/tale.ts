import * as THREE from 'three';
import { COLORS, basic, darken, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { Globe } from './globe';
import { bake, makeCrate, makeCreature, makeGear, makeResource, type CreatureModel } from './models';
import { GUESTS, WAY } from './state';
import type { Surface } from './surface';

// The four stories in Pip's and Bolt's quests that are not errands:
//
//   Tass       Pip's pup, lost and shy on Bloom. Comes for star fruit, if you give him room.
//   Engine     Bolt's round engine, which rolled away. You push it home; now and then it coughs and
//              shoots off, straight away from wherever you stand.
//   Heaps      Bolt's gears on Dune, under the sand: the jetpack blows it away. One of them hides
//              among sleepers, one rolls off.
//   Walk       the guests who are lost in the dark on the far side of Pebble. They go where the light
//              goes: carry the flame from lamp to lamp to the party, and shield it from the wind.
//
// Nothing here is ever lost: what gets away waits, or comes back.

const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _e = new THREE.Vector3();
const _wp = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

/** What the stories see of the player. */
export interface TaleSees {
  /** The astronaut (or the ship, in the air). */
  pos: THREE.Vector3;
  foot: boolean;
  /** Along the ground, metres a second (world). */
  vel: THREE.Vector3;
  /** 0 quiet, 1 walking, 2 running, 3 flying or gliding. */
  noise: number;
  slow: number;
  /** The ship, while it stands here. */
  ship: THREE.Vector3 | null;
}

/** Open ground at or near map point (x, z). */
function openSpot(surf: Surface, x: number, z: number, clear: number): THREE.Vector3 {
  const d = new THREE.Vector3();
  for (let k = 0; k < 90; k++) {
    const r = Math.sqrt(k) * 1.9;
    surf.dirOf(x + Math.cos(k * 2.4) * r, z + Math.sin(k * 2.4) * r, d);
    if (surf.isOpen(d, clear) && !surf.occupied(d, clear)) break;
  }
  return onGround(surf, d);
}

function onGround(surf: Surface, d: THREE.Vector3): THREE.Vector3 {
  const g = surf.globe;
  return new THREE.Vector3().copy(g.c).addScaledVector(d, g.r + g.heightAt(d));
}

/** Stands o at p, upright, with its front towards world point q. */
function stand(surf: Surface, o: THREE.Object3D, p: THREE.Vector3, q: THREE.Vector3): void {
  const g = surf.globe;
  const up = g.up(p, new THREE.Vector3());
  Globe.basis(up, g.towards(up, g.up(q, _a), new THREE.Vector3()), o.quaternion);
  o.position.copy(p);
  surf.scene.add(o);
}

const shadows = (o: THREE.Object3D): void => o.traverse((m) => void ((m as THREE.Mesh).isMesh && !((m as THREE.Mesh).material as THREE.Material).transparent && (m.castShadow = true)));

const glow = (color: number, size: number, opacity = 0.85): THREE.Sprite => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.setScalar(size);
  return s;
};

/** Something small that walks over the ground, round what is in its way. */
class Walker {
  readonly p: THREE.Vector3;
  readonly fwd = new THREE.Vector3();
  /** 0..1, for the legs. */
  move = 0;
  private stuck = 0;
  private veer = 0;
  private veerFor = 0;

  constructor(
    private readonly surf: Surface,
    p: THREE.Vector3,
    face: THREE.Vector3,
  ) {
    this.p = p.clone();
    const g = surf.globe;
    g.towards(g.up(p, _a), g.up(face, _b), this.fwd);
  }

  /** Towards `to`, stopping `stop` metres from it; returns how far is left. */
  go(to: THREE.Vector3, stop: number, speed: number, dt: number, free = false): number {
    const g = this.surf.globe;
    const d = g.up(this.p, _a);
    const e = g.up(to, _b);
    const left = g.arc(d, e) - stop;
    const t = g.towards(d, e, _c);
    if (left <= 0.05 || dt <= 0) {
      this.turn(d, t, dt * 0.6);
      this.move = Math.max(0, this.move - dt * 5);
      return Math.max(0, left);
    }
    if (this.veerFor > 0) {
      this.veerFor -= dt;
      t.applyQuaternion(_q.setFromAxisAngle(d, this.veer));
    }
    this.turn(d, t, dt);
    const s = Math.min(left, speed * dt);
    const n = g.step(d, t, s, _e);
    const was = g.alt(this.p);
    this.p.copy(g.c).addScaledVector(n, g.r + was);
    if (!free) this.surf.collideP(this.p, 0.45, 1);
    g.setAlt(this.p, free ? this.surf.heightUnder(this.p) : this.surf.groundAtP(this.p, was));
    if (g.arc(d, g.up(this.p, _e)) < s * 0.45) this.stuck += dt;
    else this.stuck = 0;
    if (this.stuck > 0.2) {
      this.veer = (Math.random() < 0.5 ? -1 : 1) * 1.3;
      this.veerFor = 0.8;
      this.stuck = 0;
    }
    this.move = Math.min(1, this.move + dt * 6);
    return left - s;
  }

  rest(dt: number): void {
    this.move = Math.max(0, this.move - dt * 5);
  }

  face(q: THREE.Vector3, dt: number): void {
    const g = this.surf.globe;
    const d = g.up(this.p, _a);
    this.turn(d, g.towards(d, g.up(q, _b), _c), dt);
  }

  private turn(d: THREE.Vector3, t: THREE.Vector3, dt: number): void {
    this.fwd.lerp(t, 1 - Math.exp(-9 * dt)).addScaledVector(d, -this.fwd.dot(d));
    if (this.fwd.lengthSq() < 1e-4) this.fwd.copy(t);
    this.fwd.normalize();
  }

  pose(o: THREE.Object3D, lift = 0): void {
    const up = this.surf.globe.up(this.p, _e);
    Globe.basis(up, this.fwd, o.quaternion);
    o.position.copy(this.p).addScaledVector(up, lift);
  }
}

// ------------------------------------------------------------------ Tass, Pip's pup

/** How far from the fruit you must stand before he dares: the first, the second, and out of your hand. */
export const ROOM = [5, 3, 0];
/** He keeps up with a walk, not with a run. */
const TROT = 7;
/** He gives up following when you are this far ahead, and comes again when you are this near. */
const LOST = 18;
const FOUND = 9;

export type TassEvent = { kind: 'see' | 'scared' | 'eat' | 'friend' | 'wait' | 'again' | 'dig' | 'spanner' | 'aboard' | 'hello'; n: number };

export class Tass {
  readonly o = new THREE.Group();
  private readonly model: CreatureModel;
  private readonly w: Walker;
  private readonly box: THREE.Vector3 | null = null;
  state: 'shy' | 'come' | 'eat' | 'back' | 'follow' | 'sit' | 'dig' | 'aboard' | 'home' | 'greet' | 'lead' = 'shy';
  private t = 0;
  private fruit: { o: THREE.Object3D; p: THREE.Vector3 } | null = null;
  private seen = false;
  private way = 0;
  private dug = false;
  private spanner: THREE.Group | null = null;
  private greetIn = 1;
  private readonly den: THREE.Vector3;
  /** Where he leads (the lantern walk), if anywhere. */
  goal: THREE.Vector3 | null = null;

  constructor(
    private readonly surf: Surface,
    public fed: number,
    where: 'lost' | 'home',
    from: THREE.Vector3 | null = null,
  ) {
    this.model = makeCreature('rockpup');
    this.o.add(this.model.group);
    // a scarf in Pip's orange, so you know him from the wild ones
    const scarf = toon(COLORS.tangerine, { rough: 0.8 });
    const ring = mesh(sharedGeo('tassScarf', () => new THREE.TorusGeometry(0.3, 0.1, 8, 16)), scarf, 0, 0.8, 0.24);
    ring.rotation.x = 0.75;
    const tip = mesh(sharedGeo('tassTip', () => new THREE.ConeGeometry(0.17, 0.42, 4)), scarf, 0.14, 0.52, 0.46);
    tip.rotation.set(0.25, 0, Math.PI);
    this.model.group.add(ring, tip);
    this.o.scale.setScalar(0.85);
    shadows(this.o);
    surf.scene.add(this.o);
    if (where === 'home') {
      this.den = onGround(surf, surf.dirOf(6.3, 7.4, new THREE.Vector3()));
      this.w = new Walker(surf, from ?? this.den, surf.pipPos);
      this.state = 'home';
      this.greetIn = from ? 8 : 1;
    } else {
      this.box = openSpot(surf, 24, -31, 3.4);
      this.den = this.box;
      this.w = new Walker(surf, this.box, surf.w(0, 0, 0));
      stand(surf, supplyBox(), this.box, surf.w(0, 0, 0));
      surf.colliders.push({ d: surf.up(this.box), r: 0.75, top: surf.alt(this.box) + 1.5, bottom: surf.alt(this.box) - 1 });
      if (fed >= 3) this.state = 'sit';
    }
    this.pose(0, 0);
  }

  get pos(): THREE.Vector3 {
    return this.w.p;
  }
  /** Can star fruit be put down for him from p? */
  wants(p: THREE.Vector3): boolean {
    return (this.state === 'shy' || this.state === 'back') && !this.fruit && this.fed < 3 && this.surf.ground(p, this.w.p) < 13;
  }
  /** You stand too near the fruit for him to dare. */
  get crowded(): boolean {
    return this.tooNear && !!this.fruit && this.state !== 'eat';
  }
  private tooNear = false;

  /** Star fruit is put down at p. */
  put(p: THREE.Vector3): void {
    const o = makeResource('fruit');
    const at = onGround(this.surf, this.surf.up(p, new THREE.Vector3()));
    stand(this.surf, o, at, this.w.p);
    this.fruit = { o, p: at };
    this.t = 0;
  }

  update(dt: number, time: number, see: TaleSees): TassEvent[] {
    const out: TassEvent[] = [];
    const say = (kind: TassEvent['kind']): void => void out.push({ kind, n: this.fed });
    const surf = this.surf;
    const w = this.w;
    this.t += dt;
    const far = see.foot ? surf.ground(see.pos, w.p) : 999;
    const room = ROOM[Math.min(2, this.fed)];
    const fd = this.fruit && see.foot ? surf.ground(see.pos, this.fruit.p) : 999;
    this.tooNear = !!this.fruit && fd < room;
    const scared = see.foot && this.fed < 3 && ((!!this.fruit && fd < room - 1) || (see.noise >= 2 && far < 13));
    let lift = 0;
    if (!this.seen && far < 20 && this.box) {
      this.seen = true;
      if (this.fed < 3) say('see');
    }
    switch (this.state) {
      case 'shy':
        w.rest(dt);
        if (far < 30) w.face(this.fruit ? this.fruit.p : see.pos, dt);
        // walked right up to, he backs into his box
        if (this.fed < 3 && far < 3 && this.box && surf.ground(w.p, this.box) > 1) this.run('back');
        else if (this.fruit && this.t > 0.7 && !this.tooNear && see.noise < 2) this.run('come');
        break;
      case 'come':
        if (scared) {
          say('scared');
          this.run('back');
        } else if (w.go(this.fruit!.p, 0.75, 3.4, dt, true) < 0.1) this.run('eat');
        break;
      case 'eat':
        w.rest(dt);
        lift = Math.abs(Math.sin(this.t * 9)) * 0.06;
        if (Math.random() < dt * 14) surf.fx.emit(surf.lift(this.fruit!.p, 0.4, _a), _b.set((Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2), 0xffb347, 0.7, 0.5, { g: 8 });
        if (scared) {
          say('scared');
          this.run('back');
        } else if (this.t > 1.2) {
          this.fruit!.o.removeFromParent();
          this.fruit = null;
          this.fed++;
          this.hearts(this.fed * 4);
          say('eat');
          if (this.fed >= 3) {
            say('friend');
            this.run('follow');
          } else this.run('shy');
        }
        break;
      case 'back':
        if (w.go(this.box ?? this.den, 0.1, 8.5, dt, true) < 0.2) this.run('shy');
        break;
      case 'follow': {
        const ship = see.ship;
        const sd = ship ? surf.ground(w.p, ship) : 999;
        if (!this.way && ship) this.way = sd;
        if (far > LOST) {
          say('wait');
          this.run('sit');
        } else if (ship && (this.dug || this.way <= 15) && sd < 14 && surf.ground(see.pos, ship) < 12) {
          if (w.go(ship, 3.3, TROT, dt) < 0.3) {
            this.hearts(10);
            say('aboard');
            this.run('aboard');
            this.o.visible = false;
          }
        } else if (!this.dug && this.way > 15 && sd < this.way * 0.7) {
          this.dug = true;
          say('dig');
          this.run('dig');
        } else w.go(see.pos, 2.3, Math.min(TROT, 2 + far * 1.2), dt);
        break;
      }
      case 'dig':
        w.rest(dt);
        lift = Math.abs(Math.sin(this.t * 16)) * 0.12;
        if (this.t < 1.9 && Math.random() < dt * 40) surf.fx.emit(surf.lift(_a.copy(w.p).addScaledVector(w.fwd, 0.6), 0.1, _c), _b.set((Math.random() - 0.5) * 4, 3 + Math.random() * 2, (Math.random() - 0.5) * 4), 0x9a6a42, 1.1, 0.7, { g: 11 });
        if (this.t >= 1.9 && !this.spanner) {
          this.spanner = makeSpanner();
          surf.scene.add(this.spanner);
          say('spanner');
        }
        if (this.t > 3.6) this.run('follow');
        break;
      case 'sit':
        w.rest(dt);
        if (far < 40) w.face(see.pos, dt);
        // calling
        lift = Math.max(0, Math.sin(this.t * 3)) * 0.12;
        if (far < FOUND) {
          if (this.t > 1) say('again');
          this.run('follow');
        }
        break;
      case 'home':
        this.greetIn -= dt;
        if (this.goal) this.run('lead');
        else if (this.greetIn <= 0 && far < 20 && far > 3 && see.noise < 3) this.run('greet');
        else if (w.go(this.den, 0.1, 6, dt) < 0.2) {
          w.face(far < 12 ? see.pos : surf.pipPos, dt);
        }
        break;
      case 'greet':
        if (this.t < 7 && w.go(see.pos, 1.8, 8, dt) < 0.3) {
          if (this.greetIn <= 0) {
            say('hello');
            this.hearts(6);
            this.greetIn = 120;
            this.t = 5;
          }
          lift = Math.abs(Math.sin(this.t * 8)) * 0.35;
        }
        if (this.t >= 7 || far > 26) {
          this.greetIn = Math.max(this.greetIn, 30);
          this.run('home');
        }
        break;
      case 'lead':
        if (!this.goal) this.run('home');
        else if (see.foot) {
          // a little way ahead of you, looking back
          const g = surf.globe;
          const me = g.up(see.pos, _a).clone();
          const way = g.arc(me, g.up(this.goal, _b));
          const at = onGround(surf, g.step(me, g.towards(me, g.up(this.goal, _b), _c), Math.min(6, Math.max(0, way - 2.2)), new THREE.Vector3()));
          if (w.go(at, 0.4, far > 12 ? 13 : 9.5, dt) < 1) {
            w.face(see.pos, dt);
            lift = Math.max(0, Math.sin(this.t * 5)) * 0.15;
          }
        } else w.rest(dt);
        break;
      case 'aboard':
        break;
    }
    this.pose(time, lift);
    if (this.spanner) {
      const k = clamp((this.t - 1.9) * 2, 0, 1);
      const up = surf.lift(w.p, 1.5 + k * 0.9, this.spanner.position);
      this.spanner.quaternion.setFromUnitVectors(Y, surf.globe.up(up, _a)).multiply(_q.setFromAxisAngle(Y, time * 3));
      this.spanner.scale.setScalar(0.4 + k * 1.1);
      if (this.state !== 'dig') {
        this.spanner.removeFromParent();
        this.spanner = null;
      }
    }
    return out;
  }

  private run(s: Tass['state']): void {
    this.state = s;
    this.t = 0;
  }

  private pose(time: number, lift: number): void {
    this.w.pose(this.o, lift);
    this.model.animate(time, this.w.move);
  }

  private hearts(n: number): void {
    for (let i = 0; i < n; i++) this.surf.fx.emit(this.surf.lift(this.w.p, 1.3, _a), _b.set((Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3), i % 3 ? 0xff8fa8 : 0xffe47a, 1, 1.1, { drag: 1.5, g: -0.5 });
  }

  /** (Tests.) */
  view(): Record<string, unknown> {
    return { state: this.state, fed: this.fed, pos: this.w.p.toArray(), box: this.box?.toArray() ?? null, fruit: this.fruit?.p.toArray() ?? null, crowded: this.crowded };
  }
}

/** A supply box on its side, open in front: where the pup hides. */
function supplyBox(): THREE.Group {
  const g = new THREE.Group();
  const wood = toon(0xe0a060, { rough: 0.8 });
  const dark = toon(0x8a5a34, { rough: 0.85 });
  const side = sharedGeo('pupBoard', () => new THREE.BoxGeometry(1.9, 0.12, 1.7));
  g.add(mesh(side, dark, 0, 0.06, 0), mesh(side, wood, 0, 1.62, 0));
  for (const s of [-1, 1]) {
    const w = mesh(side, wood, s * 0.92, 0.84, 0);
    w.rotation.z = Math.PI / 2;
    w.scale.x = 0.84;
    g.add(w);
    // the lid, fallen off beside it
  }
  const back = mesh(side, dark, 0, 0.84, -0.82);
  back.rotation.x = Math.PI / 2;
  g.add(back);
  const lid = mesh(side, wood, 1.75, 0.1, 1.1);
  lid.rotation.set(0.06, 0.5, 0.05);
  g.add(lid, mesh(sharedGeo('pupMark', () => new THREE.CircleGeometry(0.42, 20).rotateX(-Math.PI / 2)), toon(COLORS.tangerine), 0, 1.69, 0));
  bake(g, 'pupBox');
  shadows(g);
  return g;
}

function makeSpanner(): THREE.Group {
  const g = new THREE.Group();
  const steel = toon(0xcfd6e6, { rough: 0.25, metal: 0.6 });
  g.add(mesh(sharedGeo('spanBar', () => new THREE.CapsuleGeometry(0.07, 0.6, 4, 8)), steel));
  for (const s of [-1, 1]) g.add(mesh(sharedGeo('spanEnd', () => new THREE.TorusGeometry(0.13, 0.06, 8, 14, Math.PI * 1.5)), steel, 0, s * 0.45, 0).rotateZ(s > 0 ? Math.PI * 0.75 : -Math.PI * 0.25));
  g.add(mesh(sharedGeo('spanGrip', () => new THREE.CapsuleGeometry(0.09, 0.2, 4, 8)), toon(COLORS.mint)));
  return g;
}

// ------------------------------------------------------------------ Bolt's engine

/** Its radius, and how near the wreck it must come to go in. */
export const BALL = 1.15;
const DOCK = 5.8;
/** How fast it shoots off, and how long it trembles first (seconds). */
const KICK = 11;
const TREMBLE = 1.7;

export type EngineEvent = { kind: 'near' | 'bump' | 'cough' | 'kick' | 'home'; power: number };

export class Engine {
  readonly o = new THREE.Group();
  private readonly ball = new THREE.Group();
  private readonly arrow: THREE.Mesh;
  private readonly fire: THREE.Sprite;
  readonly d = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  readonly start: THREE.Vector3;
  readonly goal: THREE.Vector3;
  home: boolean;
  /** Seconds left of trembling, before it shoots off. */
  tremble = 0;
  private next = 0;
  private pushed = false;
  private bumpIn = 0;
  private told = false;
  /** Times it has shot off, and metres rolled (tests). */
  kicks = 0;

  constructor(
    private readonly surf: Surface,
    at: [number, number] | null,
    home: boolean,
  ) {
    const metal = toon(0xdfe4f2, { rough: 0.35, metal: 0.35 });
    const band = toon(COLORS.mint, { rough: 0.4 });
    const dark = toon(0x4a4a6a, { rough: 0.5, metal: 0.3 });
    this.ball.add(mesh(sphereGeo(BALL, 26, 18), metal));
    for (const r of [0, Math.PI / 2]) {
      const m = mesh(sharedGeo('engBand', () => new THREE.TorusGeometry(BALL, 0.11, 8, 36)), band);
      m.rotation.y = r;
      this.ball.add(m);
    }
    // portholes with a glow, and studs, so that you see it roll
    const hot = toon(COLORS.tangerine, { emissive: 0x9a3a00, rough: 0.3 });
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const n = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), 0.78);
      const rim = mesh(sharedGeo('engRim', () => new THREE.CylinderGeometry(0.42, 0.46, 0.16, 18)), dark);
      const eye = mesh(sharedGeo('engEye', () => new THREE.CylinderGeometry(0.29, 0.29, 0.2, 18)), hot);
      for (const m of [rim, eye]) {
        m.position.copy(n).multiplyScalar(BALL);
        m.quaternion.setFromUnitVectors(Y, n);
        this.ball.add(m);
      }
    }
    bake(this.ball, 'engine');
    shadows(this.ball);
    this.o.add(this.ball);
    // which way it is about to go: a fan of three chevrons on the ground
    const chev = new THREE.Shape();
    for (let i = 0; i < 3; i++) {
      const z = i * 0.9;
      const w = 0.95 - i * 0.2;
      chev.moveTo(-w, z);
      chev.lineTo(0, z + 0.75);
      chev.lineTo(w, z);
      chev.lineTo(w, z + 0.38);
      chev.lineTo(0, z + 1.13);
      chev.lineTo(-w, z + 0.38);
      chev.closePath();
    }
    this.arrow = mesh(sharedGeo('engArrow', () => new THREE.ShapeGeometry(chev).rotateX(Math.PI / 2)), basic(0xffb020, { transparent: true, opacity: 0.9 }).clone());
    (this.arrow.material as THREE.MeshBasicMaterial).side = THREE.DoubleSide;
    this.arrow.visible = false;
    this.fire = glow(0xffa040, 4);
    this.fire.visible = false;
    surf.scene.add(this.o, this.arrow, this.fire);
    this.goal = onGround(surf, surf.dirOf(-40, 29, new THREE.Vector3()));
    this.start = openSpot(surf, 17, 63, 3);
    this.home = home;
    if (at && !home) surf.dirOf(at[0], at[1], this.d);
    else surf.up(this.start, this.d);
    if (home) this.dock();
    else this.pose();
  }

  get pos(): THREE.Vector3 {
    return this.o.position;
  }
  get speed(): number {
    return this.v.length();
  }
  /** Metres from the ship it belongs in. */
  get left(): number {
    return this.surf.globe.arc(this.d, this.surf.up(this.goal, _a));
  }

  /** Back to where it first lay (Bolt winds it in). */
  reset(): void {
    this.surf.up(this.start, this.d);
    this.v.set(0, 0, 0);
    this.tremble = 0;
    this.pushed = false;
    this.pose();
  }

  /** In its place in the ship: glowing, and the smoke is gone. */
  private dock(): void {
    this.home = true;
    this.arrow.visible = false;
    const p = this.surf.w(-37.2, this.surf.height(-37.2, 26.8) + 0.75, 26.8);
    this.o.position.copy(p);
    this.surf.up(p, this.d);
    this.o.scale.setScalar(0.95);
    this.fire.visible = true;
    this.fire.position.copy(this.surf.lift(p, 0.2, _a));
    this.surf.mendWreck();
  }

  finish(): void {
    this.dock();
  }

  /** The player cannot walk into it. */
  keep(p: THREE.Vector3): void {
    if (this.home) return;
    const g = this.surf.globe;
    const pd = g.up(p, _a);
    const a = g.alt(p);
    const top = g.heightAt(this.d) + BALL * 2;
    if (a > top - 0.4 || g.arc(pd, this.d) >= BALL + 0.45) return;
    const n = g.step(this.d, g.towards(this.d, pd, _b), BALL + 0.45, _c);
    p.copy(g.c).addScaledVector(n, g.r + a);
  }

  update(dt: number, see: TaleSees): EngineEvent[] {
    const out: EngineEvent[] = [];
    if (this.home) {
      this.fire.material.opacity = 0.55 + Math.sin(performance.now() / 300) * 0.15;
      return out;
    }
    const surf = this.surf;
    const g = surf.globe;
    const d = this.d;
    const v = this.v;
    const pd = g.up(see.pos, new THREE.Vector3());
    const far = see.foot ? g.arc(pd, d) : 999;
    if (!this.told && far < 16) {
      this.told = true;
      out.push({ kind: 'near', power: 0 });
    }
    this.bumpIn -= dt;
    // downhill
    const e1 = g.towards(d, _a.set(0.31, 0.2, 0.93).normalize(), new THREE.Vector3());
    const e2 = new THREE.Vector3().crossVectors(d, e1);
    const h = g.heightAt(d);
    const s1 = g.heightAt(g.step(d, e1, 0.9, _c)) - g.heightAt(g.step(d, e1, -0.9, _c));
    const s2 = g.heightAt(g.step(d, e2, 0.9, _c)) - g.heightAt(g.step(d, e2, -0.9, _c));
    const steep = Math.hypot(s1, s2) / 1.8;
    if (this.tremble > 0) {
      // it braces itself: it cannot be pushed, and it points straight away from you
      v.multiplyScalar(Math.exp(-5 * dt));
      this.tremble -= dt / see.slow;
      const t = far < 30 ? g.towards(d, pd, new THREE.Vector3()).negate() : this.aim.clone();
      this.aim.copy(t);
      if (Math.random() < dt * 40) surf.fx.emit(surf.lift(this.o.position, 0.6, _b), _c.set((Math.random() - 0.5) * 3, 3, (Math.random() - 0.5) * 3), Math.random() < 0.4 ? 0xffb347 : 0x8a86a0, 1.4, 0.8, { grow: 1.5 });
      if (this.tremble <= 0) {
        this.tremble = 0;
        this.kicks++;
        v.copy(t).multiplyScalar(KICK);
        this.next = 4.5 + Math.random() * 3.5;
        out.push({ kind: 'kick', power: 1 });
        for (let i = 0; i < 26; i++) surf.fx.emit(surf.lift(this.o.position, -0.4, _b), _c.copy(t).multiplyScalar(-6 - Math.random() * 6).addScaledVector(d, Math.random() * 3), i % 3 ? 0xffb347 : 0xfff0b0, 1.6, 0.7, { grow: 1.4, drag: 1.5, world: true });
      }
    } else {
      if (steep > 0.1 || v.lengthSq() > 0.2) v.addScaledVector(e1, (-s1 / 1.8) * 9 * dt).addScaledVector(e2, (-s2 / 1.8) * 9 * dt);
      const sp = v.length();
      if (sp > 0) v.multiplyScalar(Math.max(0, (sp - (0.9 + sp * 0.32) * dt) / sp));
      // pushed by whoever walks into it
      if (see.foot && far < BALL + 0.75 && g.alt(see.pos) < h + BALL * 1.6) {
        const n = g.towards(d, pd, new THREE.Vector3()).negate();
        const pv = see.vel.dot(n);
        const bv = v.dot(n);
        if (pv > 0.5 && pv > bv) {
          v.addScaledVector(n, Math.min(12, pv * 1.12) - bv);
          this.pushed = true;
          if (this.bumpIn <= 0) out.push({ kind: 'bump', power: clamp(pv / 9, 0.2, 1) });
          this.bumpIn = 0.5;
        }
      }
      if (this.pushed && far < 14) {
        this.next -= dt;
        if (this.next <= 0) {
          this.tremble = TREMBLE;
          out.push({ kind: 'cough', power: 1 });
        }
      }
    }
    // roll on
    const s = v.length() * dt;
    if (s > 1e-5) {
      const t = _b.copy(v).normalize();
      const axis = new THREE.Vector3().crossVectors(d, t).normalize();
      this.ball.quaternion.premultiply(_q.setFromAxisAngle(axis, s / BALL));
      const from = d.clone();
      g.step(d, t, s, d);
      v.applyQuaternion(_q.setFromUnitVectors(from, d));
    }
    // off trees, rocks and boxes
    const gd = surf.up(this.goal, new THREE.Vector3());
    for (const c of surf.colliders) {
      if (c.bottom > h + BALL * 2 || c.top < h + 0.3) continue;
      const rr = c.r + BALL;
      const near = g.arc(c.d, d);
      if (near >= rr || g.arc(c.d, gd) < 0.5) continue;
      const n = g.towards(c.d, d, new THREE.Vector3());
      g.step(c.d, n, rr, d);
      n.addScaledVector(d, -n.dot(d)).normalize();
      const vn = v.dot(n);
      if (vn < 0) {
        if (vn < -2 && this.bumpIn <= 0) {
          out.push({ kind: 'bump', power: clamp(-vn / 9, 0.2, 1) });
          this.bumpIn = 0.4;
        }
        v.addScaledVector(n, -vn * 1.55);
      }
    }
    if (this.left < DOCK) {
      for (let i = 0; i < 40; i++) surf.fx.emit(surf.lift(this.goal, 1.5, _b), _c.set((Math.random() - 0.5) * 8, 2 + Math.random() * 6, (Math.random() - 0.5) * 8), [0xffe47a, 0x3ddc97, 0xffffff][i % 3], 1.3, 1.2, { g: 7 });
      this.dock();
      out.push({ kind: 'home', power: 1 });
      return out;
    }
    this.pose();
    return out;
  }
  private readonly aim = new THREE.Vector3(1, 0, 0);

  private pose(): void {
    const g = this.surf.globe;
    this.o.position.copy(g.c).addScaledVector(this.d, g.r + g.heightAt(this.d) + BALL * 0.96);
    const k = this.tremble > 0 ? 1 - this.tremble / TREMBLE : 0;
    this.arrow.visible = this.tremble > 0;
    if (this.tremble > 0) {
      this.o.position.addScaledVector(_a.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5), 0.05 + k * 0.16);
      const at = g.step(this.d, this.aim, BALL + 0.5, _c);
      this.arrow.position.copy(g.c).addScaledVector(at, g.r + g.heightAt(at) + 0.45);
      Globe.basis(this.d.clone(), this.aim, this.arrow.quaternion);
      this.arrow.scale.setScalar(0.9 + k * 0.6);
      (this.arrow.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.abs(Math.sin(k * 16));
    }
  }

  view(): Record<string, unknown> {
    return { pos: this.o.position.toArray(), goal: this.goal.toArray(), left: this.left, speed: this.speed, tremble: this.tremble, home: this.home, kicks: this.kicks };
  }
}

/** Bolt's windmill, built from the three gears: it stands in the camp from then on. */
export class Mill {
  private readonly gears: { o: THREE.Object3D; s: number }[] = [];
  private readonly sails = new THREE.Group();

  constructor(surf: Surface) {
    const p = openSpot(surf, -26, 21, 1.6);
    const g = new THREE.Group();
    const wood = toon(0xb07a4a, { rough: 0.8 });
    for (const s of [-1, 1]) {
      const leg = mesh(sharedGeo('millLeg', () => new THREE.CylinderGeometry(0.1, 0.16, 6.2, 7).translate(0, 3.1, 0)), wood, s * 0.95, -0.1, 0);
      leg.rotation.z = s * 0.14;
      g.add(leg);
      g.add(mesh(sharedGeo('millRung', () => new THREE.BoxGeometry(1.7, 0.12, 0.14)), wood, 0, s > 0 ? 1.3 : 4.2, 0));
    }
    g.add(mesh(sharedGeo('millHub', () => new THREE.CylinderGeometry(0.28, 0.28, 0.9, 12).rotateX(Math.PI / 2)), toon(COLORS.mint), 0, 6, 0.2));
    const cloth = [COLORS.coral, COLORS.cream, COLORS.sky, COLORS.cream];
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;
      arm.add(mesh(sharedGeo('millArm', () => new THREE.BoxGeometry(0.12, 2.9, 0.1).translate(0, 1.45, 0)), wood));
      arm.add(mesh(sharedGeo('millSail', () => new THREE.BoxGeometry(0.85, 2, 0.05).translate(0.5, 1.8, 0)), toon(cloth[i], { rough: 0.85 })));
      this.sails.add(arm);
    }
    this.sails.position.set(0, 6, 0.75);
    g.add(this.sails);
    [[0, 3.05, 1.15, 1], [0.98, 2.0, 0.85, -1.3], [-0.98, 2.05, 0.85, -1.3]].forEach(([x, y, k, s], i) => {
      const spin = new THREE.Group();
      const gear = makeGear();
      gear.position.y = -0.75;
      spin.add(gear);
      spin.position.set(x, y, 0.32 + (i % 2) * 0.05);
      spin.scale.setScalar(k);
      g.add(spin);
      this.gears.push({ o: spin, s });
    });
    shadows(g);
    stand(surf, g, p, surf.w(0, 0, 0));
    surf.colliders.push({ d: surf.up(p), r: 1, top: surf.alt(p) + 6, bottom: surf.alt(p) - 1 });
  }

  update(time: number): void {
    this.sails.rotation.z = -time * 0.9;
    for (const g of this.gears) g.o.rotation.z = time * g.s;
  }
}

// ------------------------------------------------------------------ gears under the sand

/** Seconds of jetpack it takes to clear a heap, and how near over it you must be. */
const CLEAR = 1.15;
const OVER = 3.6;
const HIGH = 11;
/** Up to this height the jet blows with all its might; higher up, less and less. */
const LOW = 4.5;
/** The gear that rolls: how fast at first, and how it slows. */
const RUNAWAY = 10.5;
const TIRES = 5.5;

export type HeapEvent = { kind: 'near' | 'clear' | 'sleeper' | 'rolls' | 'boot' | 'falls'; idx: number };

interface Heap {
  gear: number;
  /** What lies under it. */
  what: 'gear' | 'sleeper' | 'boot';
  p: THREE.Vector3;
  o: THREE.Mesh;
  left: number;
  glint: THREE.Object3D | null;
  open: boolean;
  t: number;
  thing: THREE.Object3D | null;
  model: CreatureModel | null;
}

export class Heaps {
  readonly heaps: Heap[] = [];
  private roll: { idx: number; d: THREE.Vector3; v: THREE.Vector3; t: number; spin: number } | null = null;
  private told = false;
  /** The middle of the three heaps: what the marker shows, not which heap it is. */
  private trio: THREE.Vector3 | null = null;
  blowing = false;

  constructor(private readonly surf: Surface) {
    const g = surf.globe;
    for (const gear of surf.gears) {
      gear.buried = true;
      gear.group.visible = false;
      const p = gear.group.position;
      if (gear.idx !== 1) {
        this.add(gear.idx, 'gear', p.clone());
        continue;
      }
      // three heaps, and the gear in one of them: look before you blow
      this.trio = p.clone();
      const d = g.up(p, new THREE.Vector3());
      const t = g.towards(d, g.pad.d, new THREE.Vector3());
      ([[1.7, 'gear'], [0.1, 'sleeper'], [-1.7, 'boot']] as const).forEach(([a, what]) => {
        const at = onGround(surf, g.step(d, t.clone().applyAxisAngle(d, a), what === 'sleeper' ? 1.5 : 8.5, new THREE.Vector3()));
        this.add(1, what, at);
        if (what === 'gear') p.copy(at);
      });
    }
  }

  private add(gear: number, what: Heap['what'], p: THREE.Vector3): void {
    const surf = this.surf;
    const o = mesh(
      sharedGeo('sandHeap', () => {
        const s = new THREE.SphereGeometry(1, 22, 9, 0, Math.PI * 2, 0, Math.PI / 2);
        const a = s.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < a.count; i++) {
          // a soft pile: steep in the middle, running out flat, with ripples round it
          const r = Math.min(1, Math.hypot(a.getX(i), a.getZ(i)));
          a.setY(i, (Math.pow(Math.cos((r * Math.PI) / 2), 1.5) * (1 + 0.05 * Math.sin(r * 22)) - 0.03) * 1);
        }
        s.computeVertexNormals();
        return s;
      }),
      toon(0xf6c988, { rough: 0.95 }),
    );
    o.scale.set(3.1, 1.75, 3.1);
    o.castShadow = o.receiveShadow = true;
    stand(surf, o, p, surf.w(0, 0, 0));
    let glint: THREE.Object3D | null = null;
    if (what === 'gear') {
      // the tip of a tooth sticks out, and catches the light now and then
      glint = new THREE.Group();
      const tip = makeGear();
      tip.scale.setScalar(0.72);
      tip.position.y = 0.72;
      tip.rotation.set(0.25, 0.6, 0.35);
      const star = glow(0xfff0a0, 2.6, 0);
      star.position.y = 2.1;
      glint.add(tip, star);
      stand(surf, glint, p, surf.w(0, 0, 0));
    }
    this.heaps.push({ gear, what, p, o, left: 1, glint, open: false, t: 0, thing: null, model: null });
  }

  update(dt: number, time: number, see: TaleSees, jetting: boolean): HeapEvent[] {
    const out: HeapEvent[] = [];
    const surf = this.surf;
    const g = surf.globe;
    this.blowing = false;
    for (const h of this.heaps) {
      h.t += dt;
      if (h.open) {
        this.after(h, dt, time);
        continue;
      }
      if (h.glint) {
        const star = h.glint.children[1] as THREE.Sprite;
        const k = Math.max(0, 1 - Math.abs(((time + h.gear * 1.1) % 2.6) - 0.4) * 3.2);
        star.material.opacity = k;
        star.material.rotation = time;
        star.scale.setScalar(1.2 + k * 2.4);
      }
      const far = see.foot ? surf.ground(see.pos, h.p) : 999;
      if (!this.told && far < 9) {
        this.told = true;
        out.push({ kind: 'near', idx: h.gear });
      }
      const up = g.alt(see.pos) - g.alt(h.p);
      if (jetting && far < OVER && up > 0.6 && up < HIGH) {
        this.blowing = true;
        h.left -= ((dt / CLEAR) * (up < LOW ? 1 : 1 - (up - LOW) / (HIGH - LOW)));
        for (let i = 0; i < 3; i++) {
          const a = Math.random() * Math.PI * 2;
          surf.fx.emit(surf.lift(h.p, 0.5 + h.left, _a), _b.set(Math.cos(a) * 9, 1.5 + Math.random() * 2, Math.sin(a) * 9), 0xf6c988, 1.9, 0.9, { grow: 1.7, drag: 1.6, g: 3 });
        }
      } else if (h.left < 1) h.left = Math.min(1, h.left + dt * 0.035);
      h.o.scale.set(3.1 + (1 - h.left) * 1.1, 1.75 * Math.max(0.04, h.left), 3.1 + (1 - h.left) * 1.1);
      if (h.left > 0) continue;
      h.open = true;
      h.t = 0;
      h.o.visible = false;
      h.glint?.removeFromParent();
      const gear = surf.gears.find((x) => x.idx === h.gear);
      if (h.what === 'sleeper') {
        h.model = makeCreature('scuttle');
        h.thing = h.model.group;
        h.thing.scale.setScalar(1.3);
        stand(surf, h.thing, h.p, see.pos);
        out.push({ kind: 'sleeper', idx: h.gear });
      } else if (h.what === 'boot') {
        h.thing = makeBoot();
        stand(surf, h.thing, h.p, see.pos);
        out.push({ kind: 'boot', idx: h.gear });
      } else if (gear) {
        gear.group.visible = true;
        gear.buried = false;
        if (h.gear === 2) {
          // away from you it goes
          const d = g.up(h.p, new THREE.Vector3());
          const flat = _c.copy(see.vel).addScaledVector(d, -see.vel.dot(d));
          const v = flat.lengthSq() > 1 ? flat.clone().normalize() : g.towards(d, g.up(see.pos, _a), new THREE.Vector3()).negate();
          // where there is room for it
          for (let k = 0; k < 12; k++) {
            const t = v.clone().applyAxisAngle(d, (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5);
            if ([12, 26, 40].every((s) => surf.isOpen(g.step(d, t, s, _e), 1.2))) {
              v.copy(t);
              break;
            }
          }
          gear.buried = true; // (cannot be picked up from the air above it: catch it)
          this.roll = { idx: 2, d, v: v.multiplyScalar(RUNAWAY), t: 0, spin: 0 };
          out.push({ kind: 'rolls', idx: 2 });
        } else out.push({ kind: 'clear', idx: h.gear });
      }
    }
    if (this.roll) this.rollOn(dt, out);
    return out;
  }

  /** The sleeper wakes, looks at you, and digs itself down again. */
  private after(h: Heap, dt: number, time: number): void {
    if (!h.model || !h.thing) return;
    const k = h.t < 0.4 ? h.t / 0.4 : h.t > 3.2 ? Math.max(0, 1 - (h.t - 3.2) / 0.7) : 1;
    h.model.animate(time, h.t < 1.2 || h.t > 3 ? 1 : 0);
    this.surf.lift(h.p, (k - 1) * 1.4 + (h.t < 1.2 ? Math.abs(Math.sin(h.t * 8)) * 0.5 : 0), h.thing.position);
    if (h.t > 3 && k > 0 && Math.random() < dt * 40) this.surf.fx.emit(this.surf.lift(h.p, 0.2, _a), _b.set((Math.random() - 0.5) * 5, 3, (Math.random() - 0.5) * 5), 0xf6c988, 1.2, 0.7, { g: 9 });
    if (k <= 0) {
      h.thing.removeFromParent();
      h.model = null;
      h.thing = null;
    }
  }

  private rollOn(dt: number, out: HeapEvent[]): void {
    const r = this.roll!;
    const surf = this.surf;
    const g = surf.globe;
    const gear = surf.gears.find((x) => x.idx === r.idx)!;
    if (gear.taken) {
      this.roll = null;
      return;
    }
    r.t += dt;
    if (r.t > 0.5) gear.buried = false;
    const sp = RUNAWAY * Math.exp(-r.t / TIRES);
    const t = r.v.clone().normalize();
    const from = r.d.clone();
    g.step(r.d, t, sp * dt, r.d);
    for (const c of surf.colliders) {
      if (g.arc(c.d, r.d) >= c.r + 0.8) continue;
      const n = g.towards(c.d, r.d, new THREE.Vector3());
      g.step(c.d, n, c.r + 0.8, r.d);
      const vn = t.dot(n);
      if (vn < 0) t.addScaledVector(n, -1.8 * vn);
    }
    t.applyQuaternion(_q.setFromUnitVectors(from, r.d)).addScaledVector(r.d, 0).normalize();
    r.v.copy(t);
    r.spin += (sp * dt) / 0.66;
    const h = g.heightAt(r.d);
    const p = gear.group.position.copy(g.c).addScaledVector(r.d, g.r + h);
    // upright, rolling along t; at last it wobbles and stands still
    const side = _a.crossVectors(r.d, t).normalize();
    const q = gear.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, r.d, side.negate()));
    q.multiply(_q2.setFromAxisAngle(_b.set(0, 0, 1), -r.spin));
    // (its hub is 0.75 up: roll about that, not about its foot)
    p.addScaledVector(r.d, 0.75).sub(_b.set(0, 0.75, 0).applyQuaternion(q));
    if (Math.random() < dt * 30) surf.fx.emit(_c.copy(g.c).addScaledVector(r.d, g.r + h + 0.1), _b.copy(t).multiplyScalar(-2).addScaledVector(r.d, 2), 0xf6c988, 1, 0.6, { g: 6, world: true });
    if (sp < 1.4) {
      this.roll = null;
      Globe.basis(r.d, t, gear.group.quaternion);
      gear.group.position.copy(g.c).addScaledVector(r.d, g.r + h);
      gear.group.userData.placed = undefined;
      out.push({ kind: 'falls', idx: r.idx });
    }
  }

  /** At work here: by a gear that is still to be had, or one is rolling. */
  near(p: THREE.Vector3): boolean {
    return !!this.roll || this.surf.gears.some((x) => !x.taken && this.surf.ground(x.group.position, p) < 20);
  }

  /** Where the marker for a gear goes: none once you stand among the three heaps. */
  mark(idx: number, p: THREE.Vector3): THREE.Vector3 | null {
    const gear = this.surf.gears.find((x) => x.idx === idx)!;
    if (idx !== 1 || !gear.buried || !this.trio) return gear.group.position;
    return this.surf.ground(this.trio, p) > 17 ? this.trio : null;
  }

  get rolling(): boolean {
    return !!this.roll;
  }

  view(): Record<string, unknown> {
    return { rolling: this.rolling, heaps: this.heaps.map((h) => ({ gear: h.gear, what: h.what, pos: h.p.toArray(), left: h.left, open: h.open })), gears: this.surf.gears.map((x) => ({ idx: x.idx, taken: x.taken, buried: !!x.buried, pos: x.group.position.toArray() })) };
  }
}

function makeBoot(): THREE.Group {
  const g = new THREE.Group();
  const skin = toon(0x7a5a8a, { rough: 0.85 });
  const foot = mesh(sharedGeo('bootFoot', () => new THREE.CapsuleGeometry(0.28, 0.45, 5, 12).rotateX(Math.PI / 2)), skin, 0, 0.26, 0.2);
  const leg = mesh(sharedGeo('bootLeg', () => new THREE.CylinderGeometry(0.33, 0.27, 0.8, 14)), skin, 0, 0.7, -0.08);
  g.add(foot, leg, mesh(sharedGeo('bootTop', () => new THREE.TorusGeometry(0.33, 0.07, 8, 18).rotateX(Math.PI / 2)), toon(COLORS.cream), 0, 1.1, -0.08));
  g.add(mesh(sharedGeo('bootSole', () => new THREE.BoxGeometry(0.5, 0.1, 1)), toon(0x3a2f4a), 0, 0.02, 0.12));
  // someone has moved in
  g.add(mesh(sharedGeo('bootBud', () => new THREE.SphereGeometry(0.2, 10, 8)), toon(COLORS.leafLight), 0, 1.22, -0.08), mesh(sphereGeo(0.1, 8, 6), toon(COLORS.candyPink), 0.05, 1.45, -0.05));
  g.rotation.z = 0.2;
  shadows(g);
  const o = new THREE.Group();
  o.add(g);
  return o;
}

// ------------------------------------------------------------------ the lantern walk

/** Map distances from the pad of the way lamps, from the party out into the dark, and of the guests. */
const LAMP_AT = [42, 68, 94, 120, 145];
const CAMP_AT = 169;
/** Seconds a full flame lasts, and how wide its light is, small and full. */
const BURN = 13;
const LIGHT = [6.5, 10.5];
/** The wind: seconds between, warning, and blowing. */
const CALM = [4.5, 7.5];
const WARN = 1.5;
const BLOW = 1.5;

export type WalkEvent = { kind: 'camp' | 'catch' | 'lamp' | 'low' | 'out' | 'warn' | 'gust' | 'left' | 'home' | 'all'; n: number };

interface Guest {
  id: string;
  o: THREE.Object3D;
  model: CreatureModel;
  w: Walker;
  speed: number;
  /** Seconds in the dark; over a second or so it sits down. */
  dark: number;
  state: 'camp' | 'with' | 'sit' | 'home';
  seat: THREE.Vector3;
}

export class Walk {
  readonly lamps: { p: THREE.Vector3; lit: boolean; on: THREE.Group; paper: THREE.Mesh }[] = [];
  readonly guests: Guest[] = [];
  readonly camp: THREE.Vector3;
  readonly party: THREE.Vector3;
  /** 0: out. 1: full. */
  flame = 0;
  wind: { phase: 'calm' | 'warn' | 'blow'; t: number } = { phase: 'calm', t: 5 };
  private readonly lantern = new THREE.Group();
  private readonly halo: THREE.Sprite;
  private readonly fire: THREE.Mesh;
  private readonly light: THREE.PointLight;
  private readonly gust = new THREE.Vector3(1, 0, 0);
  /** Moonmoths: they come to the light, one more for each lamp after the first. */
  private readonly moths: { o: THREE.Group; model: CreatureModel; p: THREE.Vector3; a: number }[] = [];
  private readonly head = new THREE.Vector3(1, 0, 0);
  private toldCamp = false;
  private toldLeft = 0;
  private low = false;
  /** Carried: the walk is on. Otherwise only its lamps are there. */
  on: boolean;

  constructor(
    private readonly surf: Surface,
    lit: number[],
    home: string[],
    on: boolean,
    guests: boolean,
  ) {
    const g = surf.globe;
    this.on = on;
    this.party = onGround(surf, surf.dirOf(3, 20, new THREE.Vector3()));
    const a = 1.72; // (the way round: past the spire, clear of the craters)
    const at = (s: number, off = 0): [number, number] => [Math.cos(a + off / s) * s, Math.sin(a + off / s) * s];
    LAMP_AT.forEach((s, i) => {
      const p = openSpot(surf, ...at(s, i % 2 ? 4 : -4), 1.6);
      const { o, on: flame, paper } = wayLamp();
      stand(surf, o, p, this.party);
      surf.colliders.push({ d: g.up(p, new THREE.Vector3()), r: 0.3, top: g.alt(p) + 3, bottom: g.alt(p) - 1 });
      const isLit = lit.includes(i);
      flame.visible = isLit;
      if (isLit) paper.material = LIT();
      this.lamps.push({ p, lit: isLit, on: flame, paper });
    });
    this.camp = openSpot(surf, ...at(CAMP_AT), 4);
    // their rocket, nose down
    const rocket = lostRocket();
    if (on || guests) {
      const rp = onGround(surf, g.step(g.up(this.camp, new THREE.Vector3()), g.towards(g.up(this.camp, _b), g.up(this.party, _a), new THREE.Vector3()).negate(), 3.6, new THREE.Vector3()));
      stand(surf, rocket, rp, this.party);
      surf.colliders.push({ d: g.up(rp, new THREE.Vector3()), r: 1.1, top: g.alt(rp) + 3, bottom: g.alt(rp) - 1 });
    }
    const pd = g.up(this.party, new THREE.Vector3());
    const speeds = [6.6, 5.6, 6.2, 5.3];
    // come back another day: they wait at the last lamp that was lit on the way
    const last = Math.min(...lit, 99);
    const from = last < 99 ? this.lamps[last].p : this.camp;
    if (guests)
      GUESTS.forEach((id, i) => {
        const model = makeCreature(id);
        const o = model.group;
        o.scale.setScalar(1.15);
        shadows(o);
        surf.scene.add(o);
        const done = home.includes(id);
        const sa = 2.5 + i * 0.75;
        const seat = onGround(surf, g.step(pd, g.towards(pd, g.pad.d, new THREE.Vector3()).applyAxisAngle(pd, sa), 5.6, new THREE.Vector3()));
        const fd = g.up(from, new THREE.Vector3());
        const side = g.towards(fd, g.up(this.party, _a), new THREE.Vector3()).applyAxisAngle(fd, -1.2 + i * 0.8);
        const p = done || !on ? seat : onGround(surf, g.step(fd, side, last < 99 ? 2.6 : 2.2, new THREE.Vector3()));
        this.guests.push({ id, o, model, w: new Walker(surf, p, this.party), speed: speeds[i], dark: 9, state: done || !on ? 'home' : last < 99 ? 'sit' : 'camp', seat });
      });
    // the lantern you carry
    const pole = mesh(sharedGeo('carryPole', () => new THREE.CylinderGeometry(0.035, 0.045, 1.5, 6)), toon(0x7a5a8a), 0, -0.35, 0);
    pole.rotation.z = -0.35;
    const paper = mesh(sharedGeo('carryPaper', () => new THREE.LatheGeometry([[0.12, -0.32], [0.3, -0.2], [0.36, 0], [0.3, 0.2], [0.12, 0.32]].map(([x, y]) => new THREE.Vector2(x, y)), 12)), toon(0xd86a58, { rough: 0.7 }), 0.42, 0.1, 0);
    this.fire = mesh(sharedGeo('carryFire', () => new THREE.LatheGeometry([[0.12, -0.32], [0.3, -0.2], [0.37, 0], [0.3, 0.2], [0.12, 0.32]].map(([x, y]) => new THREE.Vector2(x * 1.03, y)), 12)), basic(0xffc060), 0.42, 0.1, 0);
    this.halo = glow(0xffb347, 7);
    this.halo.position.set(0.42, 0.1, 0);
    this.lantern.add(pole, paper, this.fire, this.halo);
    this.lantern.visible = on;
    this.light = new THREE.PointLight(0xffa850, 0, 22, 1.3);
    if (on) surf.scene.add(this.lantern, this.light);
    this.pose(0, null, 0);
  }

  /** Handed in: the lantern is put away, everything else stays. */
  rest(): void {
    this.on = false;
    for (const m of this.moths) m.o.removeFromParent();
    this.moths.length = 0;
    this.lantern.visible = false;
    this.light.intensity = 0;
  }

  /** How far the light reaches now. */
  get reach(): number {
    return this.flame > 0 ? LIGHT[0] + (LIGHT[1] - LIGHT[0]) * this.flame : 0;
  }
  get withYou(): number {
    return this.guests.filter((x) => x.state === 'with').length;
  }
  get left(): number {
    return this.guests.filter((x) => x.state !== 'home').length;
  }
  /** The next lamp to carry the light to (or the party). */
  get next(): THREE.Vector3 {
    for (let i = this.lamps.length - 1; i >= 0; i--) if (!this.lamps[i].lit) return this.lamps[i].p;
    return this.party;
  }

  /** Where the pup leads: to the guests while the lantern is dark, then from lamp to lamp. */
  lead(p: THREE.Vector3): THREE.Vector3 {
    const g = this.surf.globe;
    if (this.flame <= 0) {
      // the nearest light: a way lamp that burns, or one of the Glowwood's by the camp
      const lit = this.lamps.filter((l) => l.lit).sort((a, b) => this.surf.ground(a.p, p) - this.surf.ground(b.p, p))[0];
      if (lit) return lit.p;
      const wake = this.surf.lamps.map((l) => l.pos).sort((a, b) => this.surf.ground(a, this.camp) - this.surf.ground(b, this.camp))[0];
      return g.arc(g.up(p, _a), g.up(this.camp, _b)) > 26 ? this.camp : wake;
    }
    // back for whoever sits in the dark
    const sad = this.guests.filter((x) => x.state === 'sit' || x.state === 'camp').sort((a, b) => this.surf.ground(a.w.p, p) - this.surf.ground(b.w.p, p))[0];
    return sad ? sad.w.p : this.next;
  }

  update(dt: number, time: number, see: TaleSees, right: THREE.Vector3): WalkEvent[] {
    const out: WalkEvent[] = [];
    const say = (kind: WalkEvent['kind'], n = 0): void => void out.push({ kind, n });
    const surf = this.surf;
    const g = surf.globe;
    const me = see.pos;
    if (!this.on) {
      this.stay(time, dt, me);
      return out;
    }
    const foot = see.foot;
    if (!this.toldCamp && foot && surf.ground(me, this.camp) < 30 && this.flame <= 0 && this.guests.some((x) => x.state === 'camp')) {
      this.toldCamp = true;
      say('camp');
    }
    const byLit = foot && this.lamps.some((l) => l.lit && surf.ground(l.p, me) < 3.6);
    const awake = foot && surf.lamps.some((l) => l.t > 0 && surf.ground(l.pos, me) < 3.6);
    if (byLit || awake) {
      if (this.flame <= 0) say('catch');
      this.flame = Math.min(1, Math.max(this.flame, 0.3) + dt * 1.6);
      this.low = false;
    } else if (this.flame > 0 && foot && this.left > 0) {
      this.flame -= dt / (BURN * see.slow);
      // the wind takes it if you walk on; stand still and your body shields it
      if (this.wind.phase === 'blow' && see.noise > 0) this.flame -= dt * 0.75;
      if (this.flame <= 0) {
        this.flame = 0;
        say('out');
      } else if (this.flame < 0.35 && !this.low) {
        this.low = true;
        say('low');
      }
    }
    if (!foot) this.flame = 0;
    // the light goes over from the lantern to a lamp
    if (this.flame > 0.02)
      this.lamps.forEach((l, i) => {
        if (l.lit || surf.ground(l.p, me) > 3.4) return;
        l.lit = true;
        l.on.visible = true;
        l.paper.material = LIT();
        this.flame = 1;
        this.low = false;
        this.sparks(surf.lift(l.p, 2.6, new THREE.Vector3()), 26);
        say('lamp', i);
      });
    // wind
    if (this.left === 0) this.wind = { phase: 'calm', t: 9 };
    const w = this.wind;
    const walking = this.flame > 0 && this.withYou > 0;
    if (w.phase === 'calm') {
      if (walking && !byLit) w.t -= dt;
      if (w.t <= 0) {
        this.wind = { phase: 'warn', t: WARN * see.slow };
        this.gust.copy(right).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
        say('warn');
      }
    } else {
      w.t -= dt;
      const n = w.phase === 'blow' ? 4 : 2;
      for (let i = 0; i < n; i++) {
        surf.lift(me, 0.4 + Math.random() * 3.5, _a).addScaledVector(this.gust, -9 + Math.random() * 6).addScaledVector(_c.crossVectors(this.gust, g.up(me, _e)), (Math.random() - 0.5) * 12);
        surf.fx.emit(_a, _b.copy(this.gust).multiplyScalar(w.phase === 'blow' ? 20 : 9), 0xe8e0ff, w.phase === 'blow' ? 0.42 : 0.26, 0.55, { world: true, grow: 0.3 });
      }
      if (w.t <= 0) {
        if (w.phase === 'warn') {
          this.wind = { phase: 'blow', t: BLOW };
          say('gust');
        } else this.wind = { phase: 'calm', t: CALM[0] + Math.random() * (CALM[1] - CALM[0]) };
      }
    }
    // the guests: they go where the light goes, two on either side, where you can see them
    const up = g.up(me, new THREE.Vector3());
    const going = _a.copy(see.vel).addScaledVector(up, -see.vel.dot(up));
    if (going.lengthSq() > 4) this.head.lerp(going.normalize(), 1 - Math.exp(-2.2 * dt));
    this.head.addScaledVector(up, -this.head.dot(up));
    if (this.head.lengthSq() < 0.01) g.towards(up, g.up(this.party, _b), this.head);
    this.head.normalize();
    const side = new THREE.Vector3().crossVectors(up, this.head);
    const reach = this.reach;
    this.guests.forEach((x, i) => {
      if (x.state === 'home') {
        this.idle(x, time, dt, me);
        return;
      }
      const far = foot ? surf.ground(x.w.p, me) : 999;
      const lampBy = this.lamps.some((l) => l.lit && surf.ground(l.p, x.w.p) < 5);
      const inLight = foot && this.flame > 0 && far < reach;
      if (surf.ground(x.w.p, this.party) < 11 && (inLight || x.state === 'with')) {
        x.state = 'home';
        const n = this.guests.length - this.left;
        this.sparks(surf.lift(x.w.p, 1.4, new THREE.Vector3()), 18);
        say('home', n);
        if (this.left === 0) say('all');
        return;
      }
      let lift = 0;
      if (inLight) {
        x.dark = 0;
        x.state = 'with';
      } else {
        x.dark += dt;
        if (x.state === 'with' && x.dark > 1) {
          x.state = 'sit';
          this.toldLeft++;
          say('left', this.toldLeft);
        }
      }
      if (x.state === 'with' && this.flame > 0) {
        const out = (i % 2 ? 1 : -1) * (i < 2 ? 2 : 3.5);
        const at = _wp.copy(me).addScaledVector(side, out).addScaledVector(this.head, i < 2 ? 0.2 : -0.7);
        // (standing still: they come close and stand round you)
        x.w.go(at, 0.25, Math.min(x.speed * (far > 6 ? 1.12 : 1), 1.5 + surf.ground(at, x.w.p) * 4), dt);
        if (x.id === 'bouncer') lift = Math.abs(Math.sin(time * 6)) * 0.5 * x.w.move;
      } else {
        x.w.rest(dt);
        if (far < 25) x.w.face(me, dt);
        // shivering in the dark
        if (!lampBy) lift = Math.abs(Math.sin(time * 26 + x.speed)) * 0.03;
      }
      x.model.animate(time, x.w.move);
      x.w.pose(x.o, lift);
    });
    this.pose(time, foot ? me : null, dt, right);
    this.flutter(dt, time, foot && this.flame > 0 ? me : null);
    return out;
  }

  private flutter(dt: number, time: number, me: THREE.Vector3 | null): void {
    const surf = this.surf;
    const want = me ? clamp(this.lamps.filter((l) => l.lit).length - 1, 0, 3) : this.moths.length;
    if (me && this.moths.length < want) {
      const model = makeCreature('moonmoth');
      const o = model.group;
      o.scale.setScalar(0.62);
      o.add(glow(0xbfe8ff, 2.6, 0.5));
      surf.scene.add(o);
      this.moths.push({ o, model, p: surf.lift(me, 14, new THREE.Vector3()), a: this.moths.length * 2.1 });
    }
    for (const m of this.moths) {
      // round the lantern; when it is out, up and away
      const g = surf.globe;
      const up = g.up(me ?? m.p, new THREE.Vector3());
      const e = g.towards(up, g.pad.d, _a).clone();
      const f = _b.crossVectors(up, e);
      const a = time * 1.3 + m.a;
      const at = _c.copy(me ?? m.p).addScaledVector(up, me ? 2.7 + Math.sin(time * 2.3 + m.a) * 0.5 : 1.6).addScaledVector(e, Math.cos(a) * 2.3).addScaledVector(f, Math.sin(a) * 2.3);
      const v = _e.subVectors(at, m.p);
      m.p.addScaledVector(v, 1 - Math.exp(-(me ? 2.6 : 0.8) * dt));
      m.o.position.copy(m.p);
      if (v.addScaledVector(up, -v.dot(up)).lengthSq() > 1e-4) Globe.basis(up.clone(), v.normalize(), m.o.quaternion);
      m.model.animate(time + m.a, 1);
    }
  }

  private stay(time: number, dt: number, me: THREE.Vector3): void {
    for (const x of this.guests) this.idle(x, time, dt, me);
  }

  /** At the party: to their place, and a little dance. */
  private idle(x: Guest, time: number, dt: number, me: THREE.Vector3): void {
    if (x.w.go(x.seat, 0.2, x.speed, dt) < 0.3) x.w.face(this.surf.ground(me, x.w.p) < 9 ? me : this.party, dt);
    x.model.animate(time + x.speed, Math.max(x.w.move, 0.4));
    x.w.pose(x.o, Math.abs(Math.sin(time * 3 + x.speed * 3)) * 0.35 * (1 - x.w.move));
  }

  private pose(time: number, me: THREE.Vector3 | null, dt: number, right?: THREE.Vector3): void {
    this.lantern.visible = this.on && !!me;
    const k = this.flame;
    const flick = this.wind.phase === 'blow' ? 0.65 + 0.35 * Math.sin(time * 47) : 1 + 0.05 * Math.sin(time * 13);
    this.fire.visible = k > 0;
    this.halo.visible = k > 0;
    this.halo.scale.setScalar((1.5 + k * 1.7) * flick);
    this.light.intensity = k > 0 ? (5 + k * 16) * flick : 0;
    if (!me || !right) return;
    const surf = this.surf;
    const at = surf.lift(me, 1.75, _a).addScaledVector(right, 0.62);
    this.lantern.position.lerp(at, dt > 0 && this.lantern.position.distanceToSquared(at) < 9 ? 1 - Math.exp(-18 * dt) : 1);
    const up = surf.up(me, _b);
    this.lantern.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(_c.copy(right).addScaledVector(up, -right.dot(up)).normalize(), up, _e.crossVectors(_c, up)));
    this.light.position.copy(this.lantern.position).addScaledVector(up, 0.6);
  }

  private sparks(p: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) this.surf.fx.emit(p, _b.set((Math.random() - 0.5) * 6, 1 + Math.random() * 5, (Math.random() - 0.5) * 6), i % 3 ? 0xffc860 : 0xfff3c0, 1.1, 1, { g: 5 });
  }

  /** During the feast its own guests dance; these make way. */
  show(on: boolean): void {
    for (const x of this.guests) x.o.visible = on;
  }

  view(): Record<string, unknown> {
    return {
      on: this.on,
      flame: this.flame,
      reach: this.reach,
      wind: this.wind.phase,
      moths: this.moths.length,
      lamps: this.lamps.map((l) => ({ pos: l.p.toArray(), lit: l.lit })),
      guests: this.guests.map((x) => ({ id: x.id, state: x.state, pos: x.w.p.toArray() })),
      camp: this.camp.toArray(),
      party: this.party.toArray(),
      next: this.next.toArray(),
    };
  }
}

const LIT = (): THREE.Material => basic(0xffb858);

function wayLamp(): { o: THREE.Group; on: THREE.Group; paper: THREE.Mesh } {
  const o = new THREE.Group();
  const wood = toon(0x7a5a8a, { rough: 0.7 });
  o.add(mesh(sharedGeo('wayPost', () => new THREE.CylinderGeometry(0.08, 0.13, 3, 7).translate(0, 1.5, 0)), wood));
  const arm = mesh(sharedGeo('wayArm', () => new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6).rotateZ(Math.PI / 2)), wood, 0.35, 2.95, 0);
  o.add(arm);
  const paper = mesh(sharedGeo('wayPaper', () => new THREE.LatheGeometry([[0.14, -0.42], [0.38, -0.28], [0.46, 0], [0.38, 0.28], [0.14, 0.42]].map(([x, y]) => new THREE.Vector2(x, y)), 14)), toon(darken(COLORS.coral, 0.75), { rough: 0.75 }), 0.7, 2.4, 0);
  o.add(paper);
  for (const y of [-0.45, 0.45]) o.add(mesh(sharedGeo('wayCap', () => new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10)), toon(COLORS.gold), 0.7, 2.4 + y, 0));
  shadows(o);
  const on = new THREE.Group();
  const big = glow(0xffa840, 4.4, 0.8);
  big.position.set(0.7, 2.4, 0);
  // a warm pool on the ground under it
  const pool = mesh(sharedGeo('wayPool', () => new THREE.CircleGeometry(3.6, 24).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.4, depthWrite: false }), 0.4, 0.22, 0);
  on.add(big, pool);
  o.add(on);
  return { o, on, paper };
}

/** The guests' rocket: it has landed on its nose, map still stuck to the side. */
function lostRocket(): THREE.Group {
  const o = new THREE.Group();
  const g = new THREE.Group();
  const hull = toon(COLORS.candyYellow, { rough: 0.5 });
  g.add(mesh(sharedGeo('lostHull', () => new THREE.LatheGeometry([[0, 2.9], [0.45, 2.3], [0.85, 1.3], [0.9, 0.4], [0.6, -0.3], [0.45, -0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 16)), hull));
  for (let i = 0; i < 3; i++) {
    const fin = mesh(sharedGeo('lostFin', () => new THREE.ConeGeometry(0.5, 1.2, 4).scale(1, 1, 0.18)), toon(COLORS.coral), Math.cos(i * 2.1) * 0.8, 0, Math.sin(i * 2.1) * 0.8);
    fin.rotation.y = -i * 2.1;
    g.add(fin);
  }
  const win = mesh(sharedGeo('lostWin', () => new THREE.CylinderGeometry(0.34, 0.34, 0.16, 16).rotateX(Math.PI / 2)), toon(0x9fe8ff, { rough: 0.15 }), 0, 1.2, 0.8);
  g.add(win);
  g.position.y = 2.1;
  g.rotation.set(0, 0, Math.PI - 0.35);
  o.add(g);
  const crate = makeCrate(COLORS.candyPink);
  crate.scale.setScalar(0.65);
  crate.position.set(1.7, 0.45, 0.6);
  o.add(crate);
  shadows(o);
  return o;
}

/** (For the marker over the wind's warning: 1 at its start, 0 when it blows.) */
export const windLeft = (w: Walk, slow: number): number => (w.wind.phase === 'warn' ? smooth(w.wind.t / (WARN * slow), 0, 1) : 0);
export const LAMPS = WAY;
