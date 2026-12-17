import * as THREE from 'three';
import { COLORS, basic, darken, faceted, glowTexture, mesh, sharedGeo, sphereGeo, toon } from '../core/palette';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SpeciesId } from './planets';
import type { HatId } from './state';

// ---------------------------------------------------------------------------------------------
// The bean buddy from Couch Party Island, here as an astronaut with a glass helmet and a backpack.

const BODY_R = 0.42;
const BODY_LEN = 0.36;
const LEG = 0.26;
export const CHAR_HEIGHT = BODY_LEN + BODY_R * 2 + LEG;
const BODY_Y = LEG + (BODY_LEN + BODY_R * 2) / 2;

/** A cylinder hanging from its top (limbs that swing from a joint). */
const hang = (key: string, a: number, b: number, h: number, s = 10) =>
  sharedGeo(`hang-${key}`, () => new THREE.CylinderGeometry(a, b, h, s).translate(0, -h / 2, 0));
const joint = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group => {
  const j = new THREE.Group();
  j.position.set(x, y, z);
  parent.add(j);
  return j;
};
/** Moves an angle a little toward a target (frame-rate independent). */
const ease = (cur: number, to: number, dt: number, rate = 12) => cur + (to - cur) * (1 - Math.exp(-rate * dt));

interface Outfit {
  sleeve: number;
  arm: number;
  cuff: number;
  glove: number;
  leg: number;
  boot: number;
  sole: number;
}

interface Limb {
  sh: THREE.Group;
  el: THREE.Group;
  hand: THREE.Group;
}

/**
 * The bean buddy from Couch Party Island with jointed arms and legs. The bean is the torso and the
 * face; the astronaut wears a suit (white limbs, a chest unit, a belt, a rounded backpack with air
 * tanks), Pip and Bolt wear work clothes. group sits at the feet; front faces +z.
 * update() walks, swings the arms, tucks the legs in the air; `scanning` raises the scanner and
 * `wave` waves.
 */
const BEAN_UP = new THREE.Vector3(0, 1, 0);

export class Bean {
  readonly group = new THREE.Group();
  readonly pivot = new THREE.Group();
  private readonly eyes = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly arms: Limb[] = [];
  private readonly scanner: THREE.Group;
  private readonly scanGlow: THREE.Mesh;
  private walk = 0;
  private sq = 1;
  private sqVel = 0;
  private blink = 2 + Math.random() * 3;
  private wavePhase = 0;
  yaw = 0;
  targetYaw = 0;
  /** On a round planet: the frame the bean stands in (its up and compass); yaw turns within it. */
  frame: THREE.Quaternion | null = null;
  /** Raises the scanner in the right hand. */
  scanning = false;
  /** Waves with the left hand. */
  wave = false;
  readonly jetFlames: THREE.Mesh[] = [];
  private prop: THREE.Group | null = null;
  private hat: THREE.Group | null = null;
  private hatId: HatId = 'none';
  private readonly antenna: THREE.Object3D[] = [];
  private readonly hatY: number;

  constructor(color: number, opts: { helmet?: boolean; cap?: boolean; hat?: HatId } = {}) {
    this.hatY = opts.helmet ? 1.17 + LEG : CHAR_HEIGHT - 0.06;
    this.group.add(this.pivot);
    const fit: Outfit = opts.helmet
      ? { sleeve: 0xf2efe8, arm: 0xf2efe8, cuff: COLORS.tangerine, glove: 0x6a6886, leg: 0xf2efe8, boot: 0x55536e, sole: 0x2f2d44 }
      : opts.cap
        ? { sleeve: COLORS.sky, arm: color, cuff: COLORS.sky, glove: COLORS.white, leg: 0x4a5a9a, boot: COLORS.coral, sole: COLORS.white }
        : { sleeve: darken(color, 0.7), arm: darken(color, 0.7), cuff: COLORS.tangerine, glove: 0x8a6040, leg: 0x4a4a62, boot: 0x5a4030, sole: 0x2f2620 };
    const suit = (c: number) => toon(c, { rough: 0.62 });

    // ---- the bean: torso and face ----
    const bodyGeo = sharedGeo('beanBody', () => new THREE.CapsuleGeometry(BODY_R, BODY_LEN, 8, 18));
    const body = mesh(bodyGeo, toon(color), 0, BODY_Y, 0);
    body.castShadow = true;
    this.pivot.add(body);
    for (const s of [-1, 1]) {
      const white = mesh(sphereGeo(0.13), toon(COLORS.white, { rough: 0.3 }), s * 0.15, 0, 0);
      white.scale.set(1, 1.15, 0.6);
      const pupil = mesh(sphereGeo(0.07), toon(COLORS.ink, { rough: 0.2 }), s * 0.15, -0.01, 0.07);
      const shine = mesh(sphereGeo(0.025, 8, 6), basic(COLORS.white), s * 0.15 + 0.025, 0.03, 0.12);
      this.eyes.add(white, pupil, shine);
    }
    this.eyes.position.set(0, LEG + 0.83, 0.33);
    this.pivot.add(this.eyes);
    for (const s of [-1, 1]) {
      const cheek = mesh(sphereGeo(0.07), toon(COLORS.blush), s * 0.28, LEG + 0.66, 0.29);
      cheek.scale.set(1, 0.6, 0.4);
      this.pivot.add(cheek);
    }
    // a small smile
    const smile = mesh(sharedGeo('beanSmile', () => new THREE.TorusGeometry(0.06, 0.014, 5, 12, Math.PI)), toon(COLORS.ink), 0, LEG + 0.68, 0.425);
    smile.rotation.set(0.25, 0, Math.PI);
    this.pivot.add(smile);

    // ---- belt and chest ----
    const waist = LEG + 0.3;
    if (opts.helmet) {
      // the helmet's collar is the ring round the middle; below it a belly unit with three little lights
      const unit = mesh(sharedGeo('chestUnit', () => new RoundedBoxGeometry(0.28, 0.15, 0.1, 2, 0.03)), suit(fit.sleeve), 0, LEG + 0.25, 0.37);
      unit.rotation.x = 0.35;
      this.pivot.add(unit);
      [COLORS.mint, COLORS.candyYellow, COLORS.coral].forEach((c, i) => {
        const led = mesh(sphereGeo(0.024, 8, 6), toon(c, { emissive: darken(c, 0.7) }), (i - 1) * 0.075, LEG + 0.265, 0.425);
        this.pivot.add(led);
      });
    } else {
      const belt = mesh(sharedGeo('beanBelt', () => new THREE.TorusGeometry(0.405, 0.045, 6, 24)), suit(fit.leg), 0, waist, 0);
      belt.rotation.x = Math.PI / 2;
      belt.scale.z = 1.2;
      this.pivot.add(belt);
      // a buckle, and a pouch on the hip
      this.pivot.add(mesh(sharedGeo('beanBuckle', () => new RoundedBoxGeometry(0.12, 0.1, 0.05, 2, 0.015)), toon(COLORS.gold, { rough: 0.35, metal: 0.5 }), 0, waist, 0.48));
      const pouch = mesh(sharedGeo('beanPouch', () => new RoundedBoxGeometry(0.14, 0.15, 0.09, 2, 0.025)), toon(fit.boot), 0.34, waist - 0.08, 0.28);
      pouch.rotation.y = 0.9;
      this.pivot.add(pouch);
    }

    // ---- arms: shoulder, sleeve, elbow, forearm, cuff, glove ----
    const sleeveM = suit(fit.sleeve);
    const armM = suit(fit.arm);
    const cuffM = toon(fit.cuff, { rough: 0.5 });
    const gloveM = toon(fit.glove, { rough: 0.7 });
    for (const s of [-1, 1]) {
      const sh = joint(this.pivot, s * 0.4, LEG + 0.62, 0.02);
      sh.add(mesh(sphereGeo(0.1, 12, 10), sleeveM));
      sh.add(mesh(hang('upper', 0.085, 0.08, 0.2), sleeveM));
      const el = joint(sh, 0, -0.19, 0);
      el.add(mesh(hang('fore', 0.078, 0.072, 0.17), armM));
      const cuff = mesh(sharedGeo('beanCuff', () => new THREE.TorusGeometry(0.078, 0.022, 5, 14)), cuffM, 0, -0.15, 0);
      cuff.rotation.x = Math.PI / 2;
      el.add(cuff);
      const hand = joint(el, 0, -0.22, 0);
      const palm = mesh(sphereGeo(0.085, 12, 10), gloveM);
      palm.scale.set(1, 1.05, 0.85);
      const thumb = mesh(sphereGeo(0.04, 8, 6), gloveM, 0, 0.02, 0.07);
      hand.add(palm, thumb);
      [sh, el, hand].forEach((j) => j.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : undefined)));
      this.arms.push({ sh, el, hand });
    }
    // the scanner, held in the right hand while scanning
    this.scanner = new THREE.Group();
    this.scanner.add(mesh(sharedGeo('scanBody', () => new RoundedBoxGeometry(0.1, 0.09, 0.22, 2, 0.025)), toon(COLORS.white, { rough: 0.4 }), 0, 0, 0.06));
    this.scanGlow = mesh(sharedGeo('scanLens', () => new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12).rotateX(Math.PI / 2)), toon(COLORS.mint, { emissive: 0x2ab080 }), 0, 0, 0.18);
    this.scanner.add(this.scanGlow);
    this.scanner.visible = false;
    this.arms[0].hand.add(this.scanner);

    // ---- legs: a hip, a leg, a boot with a sole ----
    const legM = suit(fit.leg);
    const bootM = toon(fit.boot, { rough: 0.55 });
    const soleM = toon(fit.sole, { rough: 0.8 });
    for (const s of [-1, 1]) {
      const hip = joint(this.group, s * 0.17, LEG + 0.04, 0);
      hip.add(mesh(hang('leg', 0.085, 0.08, LEG - 0.06), legM));
      const boot = mesh(sphereGeo(0.13), bootM, 0, -LEG + 0.08, 0.04);
      boot.scale.set(0.95, 0.62, 1.35);
      const sole = mesh(sharedGeo('beanSole', () => new THREE.CylinderGeometry(0.125, 0.125, 0.04, 14)), soleM, 0, -LEG + 0.03, 0.04);
      sole.scale.set(0.95, 1, 1.35);
      if (opts.helmet) {
        const top = mesh(sharedGeo('bootTop', () => new THREE.TorusGeometry(0.085, 0.022, 5, 14)), cuffM, 0, -LEG + 0.15, 0);
        top.rotation.x = Math.PI / 2;
        hip.add(top);
      }
      hip.add(boot, sole);
      hip.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : undefined));
      this.legs.push(hip);
    }

    if (opts.helmet) {
      // a glass bubble over the head, a collar ring, an antenna with a ball, and a backpack with two air tanks
      const glass = mesh(sphereGeo(0.5, 24, 16), toon(0xbfefff, { transparent: true, opacity: 0.32, rough: 0.05 }), 0, LEG + 0.78, 0.02);
      glass.scale.set(1.02, 0.86, 1.02);
      const rim = mesh(sharedGeo('helmetRim', () => new THREE.TorusGeometry(0.43, 0.06, 8, 24)), toon(COLORS.white, { rough: 0.4 }), 0, LEG + 0.42, 0);
      rim.rotation.x = Math.PI / 2;
      const stalk = mesh(sharedGeo('antStalk', () => new THREE.CylinderGeometry(0.018, 0.018, 0.3, 6)), toon(COLORS.ink), 0.2, LEG + 1.3, -0.05);
      const ball = mesh(sphereGeo(0.06), toon(COLORS.coral, { emissive: 0x661020 }), 0.2, LEG + 1.46, -0.05);
      const pack = mesh(sharedGeo('packR', () => new RoundedBoxGeometry(0.5, 0.52, 0.26, 3, 0.08)), suit(COLORS.white), 0, LEG + 0.56, -0.42);
      const stripe = mesh(sharedGeo('packStripe', () => new RoundedBoxGeometry(0.52, 0.08, 0.27, 2, 0.03)), toon(COLORS.tangerine), 0, LEG + 0.64, -0.42);
      this.pivot.add(glass, rim, stalk, ball, pack, stripe);
      for (const s of [-1, 1]) {
        const tank = mesh(sharedGeo('airTank', () => new THREE.CapsuleGeometry(0.075, 0.32, 4, 12)), toon(0x9fd8ff, { rough: 0.3, metal: 0.3 }), s * 0.16, LEG + 0.6, -0.58);
        this.pivot.add(tank);
      }
      this.antenna.push(keep(stalk), keep(ball));
      for (const s of [-1, 1]) {
        const nozzle = mesh(sharedGeo('nozzle', () => new THREE.CylinderGeometry(0.07, 0.09, 0.16, 10)), toon(0x8a86a0, { rough: 0.4, metal: 0.5 }), s * 0.15, LEG + 0.27, -0.45);
        const flame = mesh(
          sharedGeo('jetFlame', () => new THREE.ConeGeometry(0.09, 0.55, 10).translate(0, -0.27, 0).rotateX(Math.PI)),
          basic(0xffb347, { transparent: true, opacity: 0.85, additive: true }),
          s * 0.15,
          LEG + 0.19,
          -0.45,
        );
        flame.rotation.x = Math.PI;
        flame.visible = false;
        this.jetFlames.push(keep(flame));
        this.pivot.add(nozzle, flame);
      }
    }
    if (opts.cap) {
      const cap = mesh(sharedGeo('capDome', () => new THREE.SphereGeometry(0.3, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), toon(COLORS.sky), 0, CHAR_HEIGHT - 0.14, 0);
      const visor = mesh(sharedGeo('capVisor', () => new THREE.CylinderGeometry(0.28, 0.28, 0.03, 16, 1, false, -0.9, 1.8)), toon(COLORS.sky), 0, CHAR_HEIGHT - 0.14, 0.1);
      const stem = mesh(sharedGeo('propStem', () => new THREE.CylinderGeometry(0.025, 0.025, 0.14, 8)), toon(COLORS.ink), 0, CHAR_HEIGHT + 0.21, 0);
      const prop = new THREE.Group();
      prop.position.y = CHAR_HEIGHT + 0.28;
      for (const s of [-1, 1]) prop.add(mesh(sharedGeo('propBlade', () => new THREE.BoxGeometry(0.26, 0.02, 0.08)), toon(s > 0 ? COLORS.candyYellow : COLORS.coral), s * 0.13, 0, 0));
      this.prop = prop;
      this.pivot.add(cap, visor, stem, prop);
    }
    bake(this.group, `bean|${color}|${opts.helmet ? 'h' : opts.cap ? 'c' : 'w'}`);
    if (opts.hat) this.setHat(opts.hat);
  }

  /** Puts helmet gear on; 'none' takes it off. */
  setHat(id: HatId): void {
    if (id === this.hatId && (this.hat || id === 'none')) return;
    this.hatId = id;
    if (this.hat) {
      this.hat.removeFromParent();
      this.hat = null;
      this.prop = null;
    }
    for (const a of this.antenna) a.visible = id === 'none';
    if (id === 'none') return;
    const h = makeHat(id);
    h.group.position.y = this.hatY;
    this.hat = h.group;
    if (h.prop) this.prop = h.prop;
    this.pivot.add(h.group);
  }

  squash(amount: number): void {
    this.sq = amount;
    this.sqVel = 0;
  }

  face(dx: number, dz: number): void {
    if (Math.abs(dx) + Math.abs(dz) < 0.01) return;
    this.targetYaw = Math.atan2(dx, dz);
  }

  update(dt: number, moving = 0, grounded = true, vy = 0, jet = false): void {
    this.walk += dt * (5 + 9 * moving);
    const m = Math.min(1, moving);
    const ph = Math.sin(this.walk);
    const bob = grounded ? Math.abs(Math.cos(this.walk)) * 0.06 * m : 0;
    this.pivot.position.y = bob;
    // legs: stride on the ground, tucked in a jump, together under the jetpack
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const to = jet ? 0.15 : !grounded ? (i === 0 ? -0.55 : 0.25) : s * ph * 0.65 * m;
      this.legs[i].rotation.x = ease(this.legs[i].rotation.x, to, dt, 16);
      this.legs[i].position.y = LEG + 0.04 + (grounded ? Math.max(0, -s * Math.cos(this.walk)) * 0.05 * m : 0) + bob;
    }
    // arms: swing against the legs, out to the sides in the air, down and back under the jetpack
    this.wavePhase += dt * 9;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1; // 0 = right (-x), 1 = left (+x)
      const a = this.arms[i];
      let x = (i === 0 ? ph : -ph) * 0.55 * m;
      let z = s * (0.28 + 0.1 * m);
      let el = -0.25 - 0.35 * m;
      if (!grounded && !jet) {
        x = -0.35;
        z = s * 1.0;
        el = -0.4;
      }
      if (jet) {
        x = 0.35;
        z = s * 0.35;
        el = -0.15;
      }
      if (i === 0 && this.scanning) {
        x = -1.35;
        z = -0.15;
        el = -0.15;
      }
      if (i === 1 && this.wave && !this.scanning) {
        x = -0.3;
        z = 2.5;
        el = -0.5 + Math.sin(this.wavePhase) * 0.45;
      }
      a.sh.rotation.x = ease(a.sh.rotation.x, x, dt);
      a.sh.rotation.z = ease(a.sh.rotation.z, z, dt);
      a.el.rotation.x = ease(a.el.rotation.x, el, dt);
    }
    this.scanner.visible = this.scanning;
    if (this.scanning) this.scanGlow.scale.setScalar(0.85 + Math.sin(this.wavePhase * 1.6) * 0.15);
    const stretch = grounded ? 1 : 1 + THREE.MathUtils.clamp(vy * 0.012, -0.12, 0.18);
    const acc = (stretch - this.sq) * 320 - this.sqVel * 16;
    this.sqVel += acc * dt;
    this.sq += this.sqVel * dt;
    const s = THREE.MathUtils.clamp(this.sq, 0.5, 1.6);
    const w = 1 / Math.sqrt(s);
    this.pivot.scale.set(w, s, w);
    let d = this.targetYaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 14);
    if (this.frame) this.group.quaternion.setFromAxisAngle(BEAN_UP, this.yaw).premultiply(this.frame);
    else this.group.rotation.y = this.yaw;
    this.blink -= dt;
    this.eyes.scale.y = this.blink < 0 ? 0.12 : 1;
    if (this.blink < -0.12) this.blink = 2 + Math.random() * 3.5;
    for (const f of this.jetFlames) {
      f.visible = jet;
      if (jet) f.scale.set(1, 0.8 + Math.random() * 0.5, 1);
    }
    if (this.prop) this.prop.rotation.y += dt * 9;
  }
}

/** Helmet gear (science fiction: antenna headset, holo visor, radar dish, welding visor, orbit ring). Base at y = 0. */
export function makeHat(id: HatId): { group: THREE.Group; prop: THREE.Group | null } {
  const g = new THREE.Group();
  let prop: THREE.Group | null = null;
  const glow = (c: number, e: number) => toon(c, { emissive: e });
  switch (id) {
    case 'antenna': {
      // A headband with two springy antennas and glowing tips.
      const band = mesh(sharedGeo('antBand', () => new THREE.TorusGeometry(0.24, 0.035, 6, 20)), toon(COLORS.ink), 0, 0.02, 0);
      band.rotation.x = Math.PI / 2;
      g.add(band);
      for (const sx of [-1, 1]) {
        const stalk = mesh(sharedGeo('antStalk', () => new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6).translate(0, 0.17, 0)), toon(0xc8d0e0), sx * 0.13, 0.02, 0);
        stalk.rotation.z = -sx * 0.35;
        g.add(stalk);
        g.add(mesh(sphereGeo(0.055, 10, 8), glow(COLORS.mint, 0x0c5a3c), sx * 0.25, 0.33, 0));
      }
      break;
    }
    case 'visor': {
      // A curved see-through holo visor across the front of the helmet.
      const vis = mesh(sharedGeo('holoVisor', () => new THREE.CylinderGeometry(0.31, 0.31, 0.12, 20, 1, true, -1.1, 2.2)),
        toon(0x7ff3ff, { emissive: 0x1f6f80, transparent: true, opacity: 0.75 }), 0, -0.12, 0);
      vis.rotation.y = Math.PI;
      const strap = mesh(sharedGeo('holoStrap', () => new THREE.TorusGeometry(0.3, 0.025, 6, 20)), toon(0x9aa3b8), 0, -0.12, 0);
      strap.rotation.x = Math.PI / 2;
      g.add(vis, strap);
      break;
    }
    case 'radar': {
      // A small spinning radar dish on a mast.
      const mast = mesh(sharedGeo('radarMast', () => new THREE.CylinderGeometry(0.03, 0.04, 0.22, 8).translate(0, 0.11, 0)), toon(0x9aa3b8));
      prop = new THREE.Group();
      prop.position.y = 0.24;
      const dish = mesh(sharedGeo('radarDish', () => new THREE.SphereGeometry(0.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.6)), toon(COLORS.white));
      dish.rotation.x = -1.1;
      const tip = mesh(sphereGeo(0.035, 8, 6), glow(COLORS.coral, 0x661020), 0, 0.06, 0.1);
      prop.add(dish, tip);
      g.add(mast, prop);
      break;
    }
    case 'welder': {
      // Bolt's welding visor: a helmet band with a dark flip-up face plate.
      const dome = mesh(sharedGeo('weldDome', () => new THREE.SphereGeometry(0.3, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), toon(COLORS.tangerine), 0, -0.06, 0);
      const plate = mesh(sharedGeo('weldPlate', () => new THREE.BoxGeometry(0.42, 0.22, 0.05)), toon(0x34304a), 0, 0.18, 0.2);
      plate.rotation.x = -0.9;
      const lens = mesh(sharedGeo('weldLens', () => new THREE.BoxGeometry(0.26, 0.07, 0.02)), glow(0x3ddc97, 0x0c4a30), 0, 0.2, 0.23);
      lens.rotation.x = -0.9;
      g.add(dome, plate, lens);
      break;
    }
    case 'halo': {
      // A glowing orbit ring floating above the helmet, with two tiny moons.
      const ringMat = toon(COLORS.gold, { emissive: 0x6a5000 });
      const ring = mesh(sharedGeo('orbitRing', () => new THREE.TorusGeometry(0.24, 0.03, 8, 28)), ringMat, 0, 0.22, 0);
      ring.rotation.x = Math.PI / 2 - 0.25;
      prop = new THREE.Group();
      prop.position.y = 0.22;
      for (const a of [0, Math.PI]) prop.add(mesh(sphereGeo(0.05, 8, 6), glow(0x8fe0ff, 0x1f5a80), Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24));
      g.add(ring, prop);
      break;
    }
    default:
      break;
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group: g, prop };
}

// ---------------------------------------------------------------------------------------------
// The player's ship: a chubby toon hopper. Forward is -Z.

export interface ShipModel {
  group: THREE.Group;
  /** Banks and leans (visual only). */
  body: THREE.Group;
  flames: THREE.Mesh[];
  /** Engine glows and halos, dimmed when the engines are off. */
  glows: THREE.Object3D[];
  legs: THREE.Group[];
  cameraOffset: THREE.Vector3;
  /** The hull's own material (ship paint). */
  paint: THREE.MeshStandardMaterial;
}

export function makeShipModel(): ShipModel {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const hullMat = toon(COLORS.coral, { rough: 0.3, metal: 0.25 }).clone();
  hullMat.onBeforeCompile = toon(COLORS.coral).onBeforeCompile;
  const trim = toon(COLORS.cream);
  const dark = toon(0x4a4366, { rough: 0.5, metal: 0.2 });
  const glows: THREE.Object3D[] = [];
  const hull = mesh(sharedGeo('shipHull', () => new THREE.CapsuleGeometry(1.15, 2.6, 8, 18).rotateX(Math.PI / 2)), hullMat);
  hull.scale.set(1, 0.8, 1);
  hull.castShadow = true;
  const nose = mesh(sphereGeo(0.55), trim, 0, -0.05, -2.45);
  nose.scale.set(1, 0.8, 0.8);
  const canopy = mesh(sphereGeo(0.85, 20, 14), toon(0x7fe3ff, { emissive: 0x0a3040, rough: 0.08, metal: 0.3 }), 0, 0.62, -0.9);
  canopy.scale.set(0.85, 0.62, 1.25);
  const stripe = mesh(sharedGeo('shipStripe', () => new THREE.TorusGeometry(1.08, 0.14, 8, 24)), trim, 0, 0, 0.4);
  stripe.scale.set(1, 0.82, 1);
  body.add(hull, nose, canopy, stripe);
  // panel lines round the hull and a frame round the canopy
  const metal = toon(0x8a86a0, { rough: 0.35, metal: 0.6 });
  for (const z of [-1.7, 1.3]) {
    const ring = mesh(sharedGeo('shipPanel', () => new THREE.TorusGeometry(1.1, 0.035, 6, 32)), dark, 0, 0, z);
    ring.scale.set(1, 0.82, 1);
    body.add(ring);
  }
  const frame = mesh(sharedGeo('canopyFrame', () => new THREE.TorusGeometry(0.85, 0.05, 6, 28)), trim, 0, 0.62, -0.9);
  frame.scale.set(0.85, 1.25, 1);
  frame.rotation.x = Math.PI / 2;
  body.add(frame);
  // an antenna with a little light
  body.add(mesh(sharedGeo('shipAnt', () => new THREE.CylinderGeometry(0.025, 0.035, 0.55, 6).translate(0, 0.27, 0)), metal, 0.35, 0.8, 0.6));
  const beacon = keep(mesh(sphereGeo(0.07, 10, 8), toon(COLORS.coral, { emissive: 0xc02030 }), 0.35, 1.37, 0.6));
  body.add(beacon);
  glows.push(beacon);
  // wings: swept, thin, with a curved leading edge, a slight upward tilt, and upturned winglets
  const wingGeo = sharedGeo('wing2', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 1.0);
    sh.bezierCurveTo(1.2, 0.85, 2.4, 0.35, 3.0, -0.05);
    sh.lineTo(3.05, -0.55);
    sh.bezierCurveTo(2.2, -0.75, 1.0, -1.1, 0, -1.25);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 16 });
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.05, 0);
    return g;
  });
  const wingletGeo = sharedGeo('winglet', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0.55, 0);
    sh.quadraticCurveTo(0.35, 0.35, 0.0, 0.7);
    sh.lineTo(-0.15, 0.62);
    sh.lineTo(-0.2, 0.0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    g.rotateY(Math.PI / 2);
    return g;
  });
  for (const side of [-1, 1]) {
    const w = new THREE.Group();
    w.position.set(side * 0.6, -0.15, 0.6);
    w.rotation.z = side * 0.08;
    w.scale.x = side;
    w.add(mesh(wingGeo, trim));
    // a stripe in the hull's paint along the trailing edge
    const strip = mesh(sharedGeo('wingStrip', () => new RoundedBoxGeometry(2.2, 0.06, 0.22, 2, 0.03)), hullMat, 1.7, 0.1, 0.65);
    strip.rotation.y = 0.2;
    w.add(strip);
    const winglet = mesh(wingletGeo, toon(COLORS.sky, { rough: 0.4 }), 3.0, 0.08, 0.3);
    w.add(winglet);
    const nav = keep(mesh(sphereGeo(0.09, 10, 8), toon(side < 0 ? 0xff4060 : 0x40ff90, { emissive: side < 0 ? 0xc01030 : 0x10c050 }), 3.06, 0.1, -0.05));
    w.add(nav);
    glows.push(nav);
    body.add(w);
  }
  const finGeo = sharedGeo('fin2', () => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.9, 0);
    sh.lineTo(0.75, 0);
    sh.lineTo(0.95, 1.25);
    sh.quadraticCurveTo(0.6, 1.3, 0.35, 1.25);
    sh.quadraticCurveTo(-0.2, 0.5, -0.9, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 3, curveSegments: 12 });
    g.translate(0, 0, -0.04);
    g.rotateY(-Math.PI / 2);
    return g;
  });
  body.add(mesh(finGeo, toon(COLORS.sky, { rough: 0.4 }), 0, 0.62, 1.45));
  // engines: smooth pods with an intake lip, cooling rings, and a metal nozzle round the glow
  const flames: THREE.Mesh[] = [];
  const nozzleMat = toon(0x8a86a0, { rough: 0.34, metal: 0.6 });
  nozzleMat.side = THREE.DoubleSide;
  const flameGeo = sharedGeo('shipFlame', () => new THREE.ConeGeometry(0.42, 1, 12, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2));
  for (const side of [-1, 1]) {
    const x = side * 0.85;
    body.add(mesh(sharedGeo('pod2', () => new THREE.CapsuleGeometry(0.47, 1.1, 6, 24).rotateX(Math.PI / 2)), dark, x, -0.25, 2.0));
    const lip = mesh(sharedGeo('podLip', () => new THREE.TorusGeometry(0.44, 0.07, 8, 24)), trim, x, -0.25, 1.35);
    body.add(lip);
    for (const z of [1.9, 2.15]) body.add(mesh(sharedGeo('podRing', () => new THREE.TorusGeometry(0.49, 0.03, 6, 24)), metal, x, -0.25, z));
    body.add(mesh(sharedGeo('nozzle2', () => new THREE.CylinderGeometry(0.4, 0.46, 0.35, 24, 1, true).rotateX(Math.PI / 2)), nozzleMat, x, -0.25, 2.75));
    const glow = keep(mesh(sphereGeo(0.36), basic(0xffd27a), x, -0.25, 2.85));
    glow.scale.set(1, 1, 0.3);
    const flame = keep(mesh(flameGeo, basic(0xffa040, { transparent: true, opacity: 0.8, additive: true }), x, -0.25, 3.0));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.scale.setScalar(1.8);
    halo.position.set(x, -0.25, 3.05);
    flames.push(flame);
    glows.push(glow, halo);
    body.add(glow, flame, halo);
  }
  // landing legs (shown when landed)
  const legs: THREE.Group[] = [];
  for (const [x, z] of [
    [-1.2, -1.0],
    [1.2, -1.0],
    [0, 2.0],
  ] as [number, number][]) {
    const leg = new THREE.Group();
    leg.position.set(x, -0.6, z);
    leg.add(mesh(sharedGeo('leg', () => new THREE.CylinderGeometry(0.1, 0.1, 1.1, 8).translate(0, -0.55, 0)), dark));
    const pad = mesh(sharedGeo('legPad', () => new THREE.CylinderGeometry(0.32, 0.38, 0.12, 12)), trim, 0, -1.1, 0);
    leg.add(pad);
    leg.visible = false;
    legs.push(leg);
    body.add(leg);
  }
  bake(body, 'ship');
  body.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : undefined));
  return { group, body, flames, glows, legs, cameraOffset: new THREE.Vector3(0, 3.4, 12.5), paint: hullMat };
}

// ---------------------------------------------------------------------------------------------
// Creatures and scannable plants. Each returns a group (feet at y = 0, facing +z) and an animator.
// Moving parts hang from joints (groups); the still parts of every group are merged per material
// after building (see bake), so a detailed creature still costs only a few draw calls.

export interface CreatureModel {
  group: THREE.Group;
  /** t = time, move = 0..1 how fast it is walking. */
  animate(t: number, move: number): void;
  /** Height the creature hovers at (fliers). */
  hover: number;
  radius: number;
}

const bakeCache = new Map<string, THREE.BufferGeometry>();

/**
 * Merges the still meshes of every group under root, per material, into one mesh each. Meshes
 * marked userData.keep (animated on their own) and meshes with children stay as they are. The
 * merged geometry is cached by key, so every copy of a species shares it.
 */
function bake(root: THREE.Object3D, key: string): void {
  let gid = 0;
  const groups: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) groups.push(o);
  });
  for (const g of groups) {
    const id = gid++;
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of g.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length || m.userData.keep || Array.isArray(m.material)) continue;
      const list = byMat.get(m.material as THREE.Material) ?? [];
      list.push(m);
      byMat.set(m.material as THREE.Material, list);
    }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const k = `${key}|${id}|${mat.uuid}`;
      let geo = bakeCache.get(k);
      if (!geo) {
        const parts = list.map((m) => {
          m.updateMatrix();
          const p = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          for (const a of Object.keys(p.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'uv') p.deleteAttribute(a);
          if (!p.attributes.uv) p.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2));
          p.applyMatrix4(m.matrix);
          return p;
        });
        geo = mergeGeometries(parts) ?? undefined;
        if (!geo) continue;
        bakeCache.set(k, geo);
      }
      for (const m of list) g.remove(m);
      g.add(new THREE.Mesh(geo, mat));
    }
  }
}

/** Marks a mesh as animated on its own, so bake leaves it alone. */
function keep<T extends THREE.Object3D>(o: T): T {
  o.userData.keep = true;
  return o;
}

/** A pair of cartoon eyes: glossy whites, pupils, and a bright catch-light. */
function eyes(parent: THREE.Object3D, y: number, z: number, spread: number, size = 0.12): void {
  for (const s of [-1, 1]) {
    const white = mesh(sphereGeo(size), toon(COLORS.white, { rough: 0.25 }), s * spread, y, z);
    const pupil = mesh(sphereGeo(size * 0.58), toon(COLORS.ink, { rough: 0.15 }), s * spread, y - size * 0.05, z + size * 0.55);
    const shine = mesh(sphereGeo(size * 0.2, 8, 6), basic(COLORS.white), s * spread + size * 0.22, y + size * 0.25, z + size * 0.85);
    parent.add(white, pupil, shine);
  }
}

/** A small smile (a half torus), facing +z. */
function smile(parent: THREE.Object3D, y: number, z: number, w = 0.06): void {
  const m = mesh(sharedGeo(`smile${w}`, () => new THREE.TorusGeometry(w, w * 0.22, 5, 12, Math.PI)), toon(COLORS.ink), 0, y, z);
  m.rotation.set(0.2, 0, Math.PI);
  parent.add(m);
}

/** A lathe (turned) shape from [radius, y] pairs. */
const lathe = (key: string, pts: [number, number][], segs = 20) =>
  sharedGeo(`lathe-${key}`, () => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs));

/** Points along a quadratic curve, as a tube. */
const tube = (key: string, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number) =>
  sharedGeo(`tube-${key}`, () => new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, b, c), 12, r, 6, false));

let wingTex: THREE.CanvasTexture | null = null;
/** Flutter's wing pattern: violet fading to a dark edge, a yellow eye spot, and white dots. */
function wingTexture(): THREE.CanvasTexture {
  if (wingTex) return wingTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(0, 64, 4, 0, 64, 130);
  grd.addColorStop(0, '#d9b8ff');
  grd.addColorStop(0.55, '#9b5de5');
  grd.addColorStop(0.85, '#5a2fa0');
  grd.addColorStop(1, '#2b1a55');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffd23f';
  g.beginPath();
  g.arc(70, 64, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ff8c42';
  g.beginPath();
  g.arc(70, 64, 10, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 9; i++) {
    const a = -1.2 + (i / 8) * 2.4;
    g.beginPath();
    g.arc(Math.cos(a) * 108, 64 + Math.sin(a) * 58, 4, 0, Math.PI * 2);
    g.fill();
  }
  wingTex = new THREE.CanvasTexture(c);
  wingTex.colorSpace = THREE.SRGBColorSpace;
  return wingTex;
}

/** A wing shape (span along +x), with UVs from its bounds. */
function wingGeo(key: string, span: number, front: number, back: number): THREE.BufferGeometry {
  return sharedGeo(`wing-${key}`, () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.05);
    s.bezierCurveTo(span * 0.3, front, span * 0.95, front * 1.05, span, front * 0.3);
    s.bezierCurveTo(span * 1.02, -back * 0.2, span * 0.6, -back, 0, -0.05);
    const g = new THREE.ShapeGeometry(s, 16);
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (pos.getY(i) - bb.min.y) / (bb.max.y - bb.min.y));
    return g;
  });
}

const wingMats = new Map<string, THREE.MeshStandardMaterial>();
const wingMat = (key: string, make: () => THREE.MeshStandardMaterial) => {
  let m = wingMats.get(key);
  if (!m) {
    m = make();
    wingMats.set(key, m);
  }
  return m;
};

export function makeCreature(id: SpeciesId): CreatureModel {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  let animate: (t: number, move: number) => void = () => undefined;
  let hover = 0;
  let radius = 0.7;
  switch (id) {
    case 'rockpup': {
      // A pup made of lilac rock, with glowing crystals growing on its back.
      const rock = toon(0xb9a8e6, { rough: 0.85 });
      const rockD = toon(0x8d7fc4, { rough: 0.85 });
      const crystal = toon(0x7ef0e0, { emissive: 0x1a6a60, rough: 0.15 });
      const body = mesh(sharedGeo('pupBody', () => faceted(new THREE.IcosahedronGeometry(0.48, 1))), rock, 0, 0.62, -0.08);
      body.scale.set(1, 0.85, 1.25);
      inner.add(body);
      for (const [x, y, z, s, rz] of [[0, 1.0, -0.05, 1.2, 0], [0.18, 0.95, -0.3, 0.9, -0.5], [-0.16, 0.92, 0.12, 0.8, 0.5], [-0.05, 0.9, -0.5, 0.7, 0.3]]) {
        const c = mesh(sharedGeo('pupCrystal', () => new THREE.OctahedronGeometry(0.12)), crystal, x, y, z);
        c.scale.set(s * 0.8, s * 2, s * 0.8);
        c.rotation.z = rz;
        inner.add(c);
      }
      const head = new THREE.Group();
      head.position.set(0, 0.98, 0.42);
      head.add(mesh(sharedGeo('pupHead', () => faceted(new THREE.IcosahedronGeometry(0.34, 1))), rock));
      const snout = mesh(sharedGeo('pupSnout', () => faceted(new THREE.IcosahedronGeometry(0.17, 1))), toon(0xd4c8f2, { rough: 0.85 }), 0, -0.1, 0.27);
      snout.scale.set(1.15, 0.8, 1);
      head.add(snout, mesh(sphereGeo(0.06), toon(COLORS.ink, { rough: 0.2 }), 0, -0.04, 0.43));
      for (const s of [-1, 1]) {
        const ear = mesh(sharedGeo('pupEar', () => faceted(new THREE.OctahedronGeometry(0.13))), rockD, s * 0.22, 0.27, -0.06);
        ear.scale.set(0.7, 1.5, 0.45);
        ear.rotation.z = -s * 0.35;
        head.add(ear);
      }
      eyes(head, 0.08, 0.27, 0.14, 0.09);
      smile(head, -0.18, 0.37, 0.05);
      inner.add(head);
      const legs: THREE.Group[] = [];
      for (const [x, z] of [[-0.24, 0.25], [0.24, 0.25], [-0.24, -0.35], [0.24, -0.35]]) {
        const hip = new THREE.Group();
        hip.position.set(x, 0.42, z);
        hip.add(mesh(hang('pupLeg', 0.1, 0.085, 0.3, 8), rockD));
        const paw = mesh(sphereGeo(0.11), rockD, 0, -0.33, 0.03);
        paw.scale.set(1, 0.6, 1.25);
        hip.add(paw);
        legs.push(hip);
        inner.add(hip);
      }
      const tail = new THREE.Group();
      tail.position.set(0, 0.75, -0.6);
      tail.rotation.x = -0.9;
      const stub = mesh(sharedGeo('pupTail', () => new THREE.CapsuleGeometry(0.06, 0.22, 4, 8).translate(0, 0.15, 0)), rockD);
      const tip = mesh(sharedGeo('pupCrystal', () => new THREE.OctahedronGeometry(0.12)), crystal, 0, 0.36, 0);
      tip.scale.set(0.8, 1.4, 0.8);
      tail.add(stub, tip);
      inner.add(tail);
      animate = (t, m) => {
        inner.position.y = Math.abs(Math.sin(t * 10)) * 0.06 * m;
        legs.forEach((l, i) => (l.rotation.x = Math.sin(t * 10 + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.6 * m));
        tail.rotation.z = Math.sin(t * 14) * 0.5;
        head.rotation.y = Math.sin(t * 0.7) * 0.35 * (1 - m);
        head.rotation.x = Math.sin(t * 1.3) * 0.08;
      };
      break;
    }
    case 'bouncer': {
      // A round bunny that hops everywhere: long ears that flop, big feet, a cotton tail.
      const fur = toon(0xff8fc8, { rough: 0.8 });
      const furD = toon(0xff6fae, { rough: 0.8 });
      const light = toon(0xffd6ea, { rough: 0.85 });
      const body = new THREE.Group();
      inner.add(body);
      const ball = mesh(sphereGeo(0.6, 20, 16), fur, 0, 0.64, 0);
      ball.scale.set(1, 0.95, 0.98);
      const belly = mesh(sphereGeo(0.42), light, 0, 0.52, 0.27);
      belly.scale.set(1, 1, 0.6);
      body.add(ball, belly);
      eyes(body, 0.82, 0.5, 0.2, 0.13);
      body.add(mesh(sphereGeo(0.06), toon(0xc0406a, { rough: 0.3 }), 0, 0.68, 0.6));
      for (const s of [-1, 1]) {
        const tooth = mesh(sharedGeo('bunTooth', () => new RoundedBoxGeometry(0.06, 0.08, 0.03, 1, 0.01)), toon(COLORS.white, { rough: 0.3 }), s * 0.032, 0.57, 0.58);
        body.add(tooth);
        const cheek = mesh(sphereGeo(0.07), toon(COLORS.blush), s * 0.33, 0.7, 0.46);
        cheek.scale.set(1, 0.6, 0.4);
        body.add(cheek);
        const arm = mesh(sphereGeo(0.1), fur, s * 0.36, 0.42, 0.42);
        arm.scale.set(0.8, 1, 0.9);
        body.add(arm);
        const foot = mesh(sphereGeo(0.17), furD, s * 0.27, 0.08, 0.16);
        foot.scale.set(0.8, 0.45, 1.5);
        body.add(foot);
      }
      for (const [x, y, z, r] of [[0, 0.55, -0.6, 0.15], [0.08, 0.62, -0.62, 0.11], [-0.08, 0.5, -0.63, 0.1]]) body.add(mesh(sphereGeo(r), light, x, y, z));
      const ears: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const j = new THREE.Group();
        j.position.set(s * 0.22, 1.12, -0.05);
        j.rotation.z = -s * 0.28;
        const ear = mesh(sharedGeo('bunEar', () => new THREE.CapsuleGeometry(0.11, 0.42, 6, 10).translate(0, 0.3, 0)), fur);
        ear.scale.z = 0.6;
        const inside = mesh(sharedGeo('bunEarIn', () => new THREE.CapsuleGeometry(0.06, 0.34, 4, 8).translate(0, 0.3, 0)), toon(0xffc0dc), 0, 0, 0.05);
        inside.scale.z = 0.4;
        j.add(ear, inside);
        ears.push(j);
        body.add(j);
      }
      animate = (t, m) => {
        const hop = Math.abs(Math.sin(t * 6));
        body.position.y = hop * (0.25 + 0.7 * m);
        const sq = 1 - (1 - hop) * 0.25;
        body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
        const fall = Math.cos(t * 6) * Math.sign(Math.sin(t * 6));
        for (const e of ears) e.rotation.x = -0.15 - fall * 0.35;
      };
      break;
    }
    case 'shellby': {
      // A slow snail with a coiled, striped shell and eyes on wobbly stalks.
      const skin = toon(0xffd23f, { rough: 0.35 });
      const skinD = toon(0xf0b020, { rough: 0.4 });
      const foot = mesh(sharedGeo('snailFoot', () => new THREE.CapsuleGeometry(0.3, 1.1, 6, 14).rotateX(Math.PI / 2)), skin, 0, 0.2, 0.1);
      foot.scale.set(1, 0.55, 1);
      const skirt = mesh(sharedGeo('snailSkirt', () => new THREE.CapsuleGeometry(0.33, 1.1, 6, 14).rotateX(Math.PI / 2)), skinD, 0, 0.1, 0.1);
      skirt.scale.set(1, 0.25, 1);
      const neck = mesh(sharedGeo('snailNeck', () => new THREE.CapsuleGeometry(0.2, 0.32, 6, 12)), skin, 0, 0.45, 0.68);
      neck.rotation.x = 0.55;
      inner.add(foot, skirt, neck);
      const head = new THREE.Group();
      head.position.set(0, 0.7, 0.82);
      head.add(mesh(sphereGeo(0.25), skin));
      smile(head, -0.06, 0.24, 0.06);
      for (const s of [-1, 1]) {
        const ch = mesh(sphereGeo(0.05), toon(COLORS.blush), s * 0.15, -0.02, 0.2);
        ch.scale.set(1, 0.6, 0.4);
        head.add(ch);
      }
      const stalks: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const j = new THREE.Group();
        j.position.set(s * 0.1, 0.18, 0);
        j.rotation.z = -s * 0.25;
        j.add(mesh(sharedGeo('snailStalk', () => new THREE.CylinderGeometry(0.03, 0.04, 0.36, 6).translate(0, 0.18, 0)), skin));
        j.add(mesh(sphereGeo(0.09), toon(COLORS.white, { rough: 0.25 }), 0, 0.4, 0));
        j.add(mesh(sphereGeo(0.05), toon(COLORS.ink, { rough: 0.15 }), 0, 0.4, 0.06));
        j.add(mesh(sphereGeo(0.018, 6, 4), basic(COLORS.white), 0.02, 0.43, 0.1));
        stalks.push(j);
        head.add(j);
      }
      inner.add(head);
      // the shell: beads along a shrinking spiral, two colours for the stripes
      const shell = new THREE.Group();
      shell.position.set(0, 0.72, -0.2);
      const shA = toon(COLORS.candyMint, { rough: 0.3 });
      const shB = toon(0x3ddc97, { rough: 0.3 });
      for (let i = 0; i < 64; i++) {
        const a = i * 0.19;
        const r = 0.42 * Math.exp(-0.085 * a);
        const b = mesh(sphereGeo(0.12, 14, 10), Math.floor(i / 6) % 2 ? shA : shB, 0, Math.sin(a) * r, Math.cos(a) * r);
        b.scale.set(2.5 * Math.exp(-0.085 * a), 2.3 * Math.exp(-0.085 * a), 2.3 * Math.exp(-0.085 * a));
        shell.add(b);
      }
      shell.rotation.x = -0.3;
      inner.add(shell);
      animate = (t, m) => {
        inner.scale.z = 1 + Math.sin(t * 4) * 0.06 * m;
        stalks[0].rotation.x = Math.sin(t * 2.2) * 0.2;
        stalks[1].rotation.x = Math.sin(t * 2.2 + 1.4) * 0.2;
        head.rotation.z = Math.sin(t * 1.1) * 0.1;
      };
      radius = 0.8;
      break;
    }
    case 'flutter': {
      // A big soft butterfly: patterned wings, a furry body, antennae with little balls.
      const fur = toon(0x5a3d9a, { rough: 0.8 });
      const body = new THREE.Group();
      inner.add(body);
      body.add(mesh(sphereGeo(0.15), fur, 0, 0, 0.28));
      const thorax = mesh(sphereGeo(0.15), fur, 0, 0, 0.06);
      thorax.scale.set(1, 1, 1.3);
      body.add(thorax);
      const abd = mesh(sharedGeo('flutAbd', () => new THREE.CapsuleGeometry(0.1, 0.34, 6, 10).rotateX(Math.PI / 2)), toon(0x7a52c0, { rough: 0.8 }), 0, -0.02, -0.28);
      body.add(abd);
      eyes(body, 0.04, 0.4, 0.075, 0.065);
      for (const s of [-1, 1]) {
        const ant = mesh(tube(`flutAnt${s}`, new THREE.Vector3(s * 0.05, 0.1, 0.34), new THREE.Vector3(s * 0.12, 0.4, 0.45), new THREE.Vector3(s * 0.22, 0.42, 0.6), 0.012), toon(COLORS.ink));
        body.add(ant, mesh(sphereGeo(0.04, 8, 6), toon(COLORS.candyYellow, { emissive: 0x6a5000 }), s * 0.22, 0.42, 0.6));
      }
      const mat = wingMat('flutter', () => new THREE.MeshStandardMaterial({ map: wingTexture(), side: THREE.DoubleSide, roughness: 0.6 }));
      const wings: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(s * 0.06, 0.04, 0.05);
        const fore = mesh(wingGeo('fore', 0.95, 0.75, 0.25), mat, 0, 0, 0);
        fore.rotation.x = Math.PI / 2;
        const hind = mesh(wingGeo('hind', 0.7, 0.15, 0.6), mat, 0, -0.005, -0.08);
        hind.rotation.x = Math.PI / 2;
        w.add(fore, hind);
        w.scale.x = s;
        wings.push(w);
        inner.add(w);
      }
      hover = 2.2;
      animate = (t) => {
        const f = Math.sin(t * 14) * 0.85 + 0.25;
        wings[0].rotation.z = -f;
        wings[1].rotation.z = f;
        inner.position.y = Math.sin(t * 2) * 0.4 + Math.sin(t * 14) * 0.05;
        inner.rotation.x = -0.15 + Math.sin(t * 1.3) * 0.1;
      };
      radius = 0.6;
      break;
    }
    case 'waddle': {
      // A round penguin with a crest, flippers that flap, and orange feet.
      const blue = toon(0x3a4a8a, { rough: 0.5 });
      const blueD = toon(0x2a3570, { rough: 0.5 });
      const orange = toon(COLORS.tangerine, { rough: 0.45 });
      const body = new THREE.Group();
      inner.add(body);
      body.add(mesh(lathe('waddle', [[0, 0.1], [0.4, 0.16], [0.56, 0.45], [0.55, 0.8], [0.45, 1.1], [0.28, 1.33], [0, 1.4]], 22), blue));
      const belly = mesh(sphereGeo(0.45), toon(COLORS.white, { rough: 0.55 }), 0, 0.64, 0.3);
      belly.scale.set(0.95, 1.25, 0.8);
      const face = mesh(sphereGeo(0.3), toon(COLORS.white, { rough: 0.55 }), 0, 1.06, 0.26);
      face.scale.set(1.05, 0.75, 0.75);
      const beak = mesh(sharedGeo('beak', () => new THREE.ConeGeometry(0.1, 0.24, 10).rotateX(Math.PI / 2)), orange, 0, 0.98, 0.58);
      body.add(belly, face, beak);
      eyes(body, 1.12, 0.38, 0.14, 0.09);
      for (const s of [-1, 1]) {
        const ch = mesh(sphereGeo(0.06), toon(COLORS.blush), s * 0.25, 0.98, 0.4);
        ch.scale.set(1, 0.6, 0.4);
        body.add(ch);
      }
      for (let i = 0; i < 3; i++) {
        const tuft = mesh(sharedGeo('wadTuft', () => new THREE.ConeGeometry(0.05, 0.22, 6).translate(0, 0.11, 0)), blueD, (i - 1) * 0.06, 1.36, -0.02);
        tuft.rotation.set(-0.3, 0, (i - 1) * -0.5);
        body.add(tuft);
      }
      const fl: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const j = new THREE.Group();
        j.position.set(s * 0.5, 0.95, 0);
        const flip = mesh(sharedGeo('wadFlip', () => new THREE.SphereGeometry(0.2, 12, 10).translate(0, -0.2, 0)), blueD);
        flip.scale.set(0.35, 1.3, 0.7);
        j.add(flip);
        fl.push(j);
        body.add(j);
      }
      const feet: THREE.Mesh[] = [];
      for (const s of [-1, 1]) {
        const f = keep(mesh(sphereGeo(0.15), orange, s * 0.2, 0.06, 0.18));
        f.scale.set(1, 0.4, 1.4);
        feet.push(f);
        inner.add(f);
      }
      animate = (t, m) => {
        body.rotation.z = Math.sin(t * 7) * 0.16 * m;
        fl[0].rotation.z = -0.3 - Math.max(0, Math.sin(t * 9)) * 0.5;
        fl[1].rotation.z = 0.3 + Math.max(0, Math.sin(t * 9)) * 0.5;
        feet[0].position.y = 0.06 + Math.max(0, Math.sin(t * 7)) * 0.1 * m;
        feet[1].position.y = 0.06 + Math.max(0, -Math.sin(t * 7)) * 0.1 * m;
      };
      break;
    }
    case 'snowpuff': {
      // A fluffy snow bird: a ball of soft tufts, a tiny beak, feathered wings and tail.
      const fluff = toon(0xffffff, { rough: 0.95 });
      const fluffB = toon(0xeaf6ff, { rough: 0.95 });
      const feather = toon(COLORS.candyBlue, { rough: 0.7 });
      const body = new THREE.Group();
      inner.add(body);
      body.add(mesh(sphereGeo(0.48, 18, 14), fluff));
      for (let i = 0; i < 16; i++) {
        // tufts spread evenly over the back and sides
        const y = 1 - (i + 0.5) / 16 * 2;
        const r = Math.sqrt(1 - y * y);
        const a = i * 2.4;
        if (Math.sin(a) * r > 0.55 && Math.abs(y) < 0.5) continue; // keep the face clear
        body.add(mesh(sphereGeo(0.2), i % 2 ? fluff : fluffB, Math.cos(a) * r * 0.42, y * 0.42, Math.sin(a) * r * 0.42));
      }
      eyes(body, 0.08, 0.42, 0.15, 0.1);
      body.add(mesh(sharedGeo('puffBeak', () => new THREE.ConeGeometry(0.06, 0.14, 8).rotateX(Math.PI / 2)), toon(COLORS.tangerine), 0, -0.04, 0.52));
      for (const s of [-1, 1]) {
        const ch = mesh(sphereGeo(0.06), toon(COLORS.blush), s * 0.26, -0.06, 0.4);
        ch.scale.set(1, 0.6, 0.4);
        body.add(ch);
      }
      for (let i = 0; i < 3; i++) {
        const tf = mesh(sharedGeo('puffFeather', () => new THREE.SphereGeometry(0.12, 10, 8).translate(0, 0.12, 0)), feather, 0, 0, -0.45);
        tf.scale.set(0.5, 1.6, 0.25);
        tf.rotation.set(-1.9, 0, (i - 1) * 0.5);
        body.add(tf);
      }
      for (let i = 0; i < 2; i++) {
        const cr = mesh(sharedGeo('puffFeather', () => new THREE.SphereGeometry(0.12, 10, 8).translate(0, 0.12, 0)), feather, (i - 0.5) * 0.08, 0.5, 0.05);
        cr.scale.set(0.4, 1.1, 0.2);
        cr.rotation.set(-0.4, 0, (i - 0.5) * 0.7);
        body.add(cr);
      }
      const wings: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(s * 0.45, 0.05, -0.05);
        for (let k = 0; k < 3; k++) {
          const f = mesh(sharedGeo('puffWing', () => new THREE.SphereGeometry(0.14, 10, 8).translate(0.14, 0, 0)), feather, 0, 0, -k * 0.09);
          f.scale.set(1.5 - k * 0.25, 0.25, 0.55);
          f.rotation.y = s > 0 ? k * 0.25 : Math.PI - k * 0.25;
          w.add(f);
        }
        wings.push(w);
        body.add(w);
      }
      hover = 1.6;
      animate = (t) => {
        inner.position.y = Math.sin(t * 2.5) * 0.35;
        wings[0].rotation.z = Math.sin(t * 12) * 0.6;
        wings[1].rotation.z = -Math.sin(t * 12) * 0.6;
        body.rotation.z = Math.sin(t * 1.7) * 0.12;
      };
      break;
    }
    case 'scuttle': {
      // A sand crab: a wide shell, eyes on stalks, six jointed legs and two pincers that snap.
      const shellM = toon(0xff6b3d, { rough: 0.4 });
      const dark = toon(0xd9542a, { rough: 0.45 });
      const pale = toon(0xffb08a, { rough: 0.55 });
      const body = new THREE.Group();
      inner.add(body);
      const top = mesh(sphereGeo(0.55, 20, 12), shellM, 0, 0.58, 0);
      top.scale.set(1.25, 0.52, 0.95);
      const under = mesh(sphereGeo(0.5, 16, 10), pale, 0, 0.48, 0.02);
      under.scale.set(1.18, 0.38, 0.88);
      body.add(top, under);
      for (const [x, z] of [[0, -0.1], [0.3, 0.05], [-0.3, 0.05], [0.18, -0.3], [-0.18, -0.3]]) body.add(mesh(sphereGeo(0.07, 8, 6), dark, x, 0.83, z));
      smile(body, 0.56, 0.52, 0.07);
      const stalks: THREE.Group[] = [];
      for (const s of [-1, 1]) {
        const j = new THREE.Group();
        j.position.set(s * 0.17, 0.75, 0.35);
        j.rotation.z = -s * 0.2;
        j.add(mesh(sharedGeo('crabStalk', () => new THREE.CylinderGeometry(0.035, 0.045, 0.3, 6).translate(0, 0.15, 0)), shellM));
        j.add(mesh(sphereGeo(0.1), toon(COLORS.white, { rough: 0.25 }), 0, 0.34, 0));
        j.add(mesh(sphereGeo(0.055), toon(COLORS.ink, { rough: 0.15 }), 0, 0.34, 0.065));
        j.add(mesh(sphereGeo(0.02, 6, 4), basic(COLORS.white), 0.025, 0.37, 0.1));
        stalks.push(j);
        body.add(j);
      }
      const legs: { hip: THREE.Group; knee: THREE.Group; s: number; i: number }[] = [];
      for (let i = 0; i < 6; i++) {
        const s = i < 3 ? -1 : 1;
        const hip = new THREE.Group();
        hip.position.set(s * 0.55, 0.45, -0.32 + (i % 3) * 0.28);
        hip.rotation.order = 'YZX';
        const knee = new THREE.Group();
        knee.position.y = -0.32;
        hip.add(mesh(hang('crabUp', 0.075, 0.065, 0.32, 7), dark));
        knee.add(mesh(sphereGeo(0.07, 8, 6), dark));
        knee.add(mesh(hang('crabLow', 0.065, 0.025, 0.56, 7), shellM));
        hip.add(knee);
        legs.push({ hip, knee, s, i });
        body.add(hip);
      }
      const claws: { j: THREE.Group; jaw: THREE.Group }[] = [];
      for (const s of [-1, 1]) {
        const j = new THREE.Group();
        j.position.set(s * 0.5, 0.55, 0.35);
        j.rotation.set(0, s * 0.5, 0);
        const arm = mesh(sharedGeo('crabArm', () => new THREE.CapsuleGeometry(0.06, 0.3, 4, 8).rotateX(Math.PI / 2).translate(0, 0, 0.18)), dark);
        const fix = mesh(sharedGeo('crabPincer', () => new THREE.SphereGeometry(0.16, 12, 10)), shellM, 0, 0.03, 0.5);
        fix.scale.set(0.8, 0.6, 1.4);
        const jaw = new THREE.Group();
        jaw.position.set(0, -0.02, 0.42);
        const low = mesh(sharedGeo('crabJaw', () => new THREE.SphereGeometry(0.1, 10, 8).translate(0, 0, 0.12)), shellM);
        low.scale.set(0.8, 0.5, 1.4);
        jaw.add(low);
        j.add(arm, fix, jaw);
        claws.push({ j, jaw });
        body.add(j);
      }
      const setLegs = (t: number, m: number) => {
        for (const l of legs) {
          const ph = t * 18 + l.i * 2.1;
          l.hip.rotation.z = l.s * (2.0 + Math.max(0, Math.sin(ph)) * 0.25 * m);
          l.knee.rotation.z = -l.s * 1.6;
          l.hip.rotation.y = Math.cos(ph) * 0.3 * m + (l.i % 3 - 1) * -0.35 * l.s;
        }
      };
      setLegs(0, 0);
      animate = (t, m) => {
        setLegs(t, m);
        body.rotation.z = Math.sin(t * 9) * 0.05 * m;
        const snap = Math.max(0, Math.sin(t * 2.5)) ** 4;
        for (const c of claws) c.jaw.rotation.x = 0.1 + snap * 0.5;
        claws[0].j.rotation.x = -0.2 - snap * 0.3;
        claws[1].j.rotation.x = -0.2 - snap * 0.3;
        stalks[0].rotation.z = 0.2 + Math.sin(t * 3) * 0.12;
        stalks[1].rotation.z = -0.2 - Math.sin(t * 3 + 1) * 0.12;
      };
      break;
    }
    case 'skyjelly': {
      // A jellyfish that floats in the sky: a glassy bell with a glowing heart and wavy tentacles.
      const bellM = wingMat('jellyBell', () => {
        const m = new THREE.MeshStandardMaterial({ color: 0xc9a8ff, transparent: true, opacity: 0.7, emissive: 0x302050, roughness: 0.15, side: THREE.DoubleSide, depthWrite: false });
        return m;
      });
      const bell = mesh(lathe('jelly', [[0, 0.85], [0.3, 0.82], [0.6, 0.66], [0.82, 0.4], [0.92, 0.1], [0.86, -0.04], [0.74, 0.0]], 24), bellM);
      bell.renderOrder = 2;
      inner.add(keep(bell));
      inner.add(mesh(sphereGeo(0.32), toon(0xff9fd0, { emissive: 0x803060, rough: 0.3 }), 0, 0.35, 0));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.5;
        inner.add(mesh(sphereGeo(0.06, 8, 6), toon(COLORS.white, { emissive: 0x605080 }), Math.cos(a) * 0.62, 0.62, Math.sin(a) * 0.62));
      }
      eyes(inner, 0.38, 0.78, 0.24, 0.12);
      smile(inner, 0.2, 0.86, 0.08);
      const tents: THREE.Group[][] = [];
      const tm = toon(0xff9fd0, { rough: 0.4 });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        let parent: THREE.Object3D = inner;
        const chain: THREE.Group[] = [];
        for (let k = 0; k < 4; k++) {
          const j = new THREE.Group();
          if (k === 0) j.position.set(Math.cos(a) * 0.55, 0.02, Math.sin(a) * 0.55);
          else j.position.y = -0.38;
          j.add(mesh(hang(`jellyT${k}`, 0.055 - k * 0.011, 0.045 - k * 0.011, 0.4, 5), tm));
          parent.add(j);
          chain.push(j);
          parent = j;
        }
        tents.push(chain);
      }
      hover = 9;
      animate = (t) => {
        const p = Math.sin(t * 2);
        bell.scale.set(1 + p * 0.08, 1 - p * 0.08, 1 + p * 0.08);
        inner.position.y = Math.sin(t * 0.9) * 1.2;
        tents.forEach((ch, i) =>
          ch.forEach((j, k) => {
            j.rotation.x = Math.sin(t * 2 + i - k * 0.7) * 0.28;
            j.rotation.z = Math.cos(t * 1.6 + i * 1.3 - k * 0.7) * 0.2;
          }),
        );
      };
      radius = 1;
      break;
    }
    case 'glowcap': {
      // A glowing mushroom with gills underneath, a bulb at the foot, and two little ones beside it.
      const cream = toon(COLORS.cream, { rough: 0.7 });
      const capM = toon(0x7ef0e0, { emissive: 0x1a6a60, rough: 0.35 });
      const gills = toon(0xe8dcc0, { rough: 0.9 });
      const spot = toon(COLORS.white, { emissive: 0x4a8a80, rough: 0.5 });
      const mush = (x: number, z: number, s: number) => {
        const g = new THREE.Group();
        g.position.set(x, 0, z);
        g.scale.setScalar(s);
        g.add(mesh(lathe('capStem', [[0.3, 0], [0.32, 0.08], [0.2, 0.3], [0.18, 0.7], [0.21, 0.92], [0, 0.95]], 14), cream));
        g.add(mesh(lathe('capTop', [[0.62, 0.78], [0.7, 0.86], [0.64, 1.06], [0.45, 1.24], [0.2, 1.33], [0, 1.35]], 22), capM));
        g.add(mesh(lathe('capGills', [[0.2, 0.92], [0.45, 0.84], [0.62, 0.78]], 22), gills));
        for (let i = 0; i < 6; i++) {
          const a = i * 1.1;
          const r = i === 0 ? 0 : 0.42;
          const sp = mesh(sphereGeo(0.08, 8, 6), spot, Math.cos(a) * r, i === 0 ? 1.34 : 1.13, Math.sin(a) * r);
          sp.scale.y = 0.45;
          g.add(sp);
        }
        return g;
      };
      const big = mush(0, 0, 1);
      inner.add(big, mush(0.62, 0.25, 0.38), mush(-0.5, 0.42, 0.3));
      eyes(big, 0.55, 0.19, 0.08, 0.06);
      animate = (t) => {
        big.scale.y = 1 + Math.sin(t * 2) * 0.03;
      };
      break;
    }
    case 'sunpuff': {
      // A sunflower with a face, two rings of petals, and leaves on the stem.
      const leafM = toon(COLORS.leafLight, { rough: 0.6 });
      inner.add(mesh(tube('sunStem', new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.15, 0.9, 0), new THREE.Vector3(0, 1.65, 0.05), 0.06), toon(COLORS.leaf, { rough: 0.6 })));
      for (const s of [-1, 1]) {
        const leaf = mesh(sharedGeo('sunLeaf', () => new THREE.SphereGeometry(0.22, 12, 8).translate(0.22, 0, 0)), leafM, s * 0.05, 0.55 + s * 0.12, 0);
        leaf.scale.set(1.3, 0.25, 0.6);
        leaf.rotation.set(0, s > 0 ? 0 : Math.PI, 0.35);
        inner.add(leaf);
      }
      const head = new THREE.Group();
      head.position.set(0, 1.7, 0.05);
      const disc = mesh(sphereGeo(0.28), toon(0xd9762a, { rough: 0.8 }), 0, 0, 0.04);
      disc.scale.z = 0.5;
      head.add(disc);
      const petA = toon(0xffc93c, { rough: 0.5 });
      const petB = toon(0xffe47a, { rough: 0.5 });
      for (let ring = 0; ring < 2; ring++) {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 + ring * 0.31;
          const p = mesh(sharedGeo('sunPetal', () => new THREE.SphereGeometry(0.12, 10, 8).translate(0, 0.12, 0)), ring ? petB : petA, Math.cos(a) * 0.22, Math.sin(a) * 0.22, -0.02 - ring * 0.03);
          p.scale.set(0.9, 1.7 - ring * 0.2, 0.3);
          p.rotation.z = a - Math.PI / 2;
          head.add(p);
        }
      }
      eyes(head, 0.06, 0.15, 0.1, 0.06);
      smile(head, -0.09, 0.17, 0.05);
      inner.add(head);
      animate = (t) => {
        head.rotation.z = Math.sin(t * 1.5) * 0.2;
        head.rotation.x = Math.sin(t * 0.9) * 0.1;
      };
      break;
    }
    case 'frostbell': {
      // Arching icy stalks with glowing bells hanging from their tips, and frosted leaves.
      const stalkM = toon(0x6aa8f0, { rough: 0.4 });
      const bellM = toon(0x8fd8ff, { emissive: 0x204060, rough: 0.15 });
      const clapM = toon(0xffffff, { emissive: 0x6ab0ff, rough: 0.3 });
      const leafM = toon(0xbfe6ff, { rough: 0.3 });
      for (let i = 0; i < 4; i++) {
        const leaf = mesh(sharedGeo('fbLeaf', () => new THREE.SphereGeometry(0.18, 10, 8).translate(0.18, 0, 0)), leafM, 0, 0.06, 0);
        leaf.scale.set(1.4, 0.22, 0.5);
        leaf.rotation.set(0, (i / 4) * Math.PI * 2 + 0.4, 0.25);
        inner.add(leaf);
      }
      const bells: THREE.Group[] = [];
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const arm = new THREE.Group();
        arm.rotation.y = a;
        const h = 1.2 + i * 0.18;
        arm.add(mesh(tube(`fbArch${i}`, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, h * 1.25, 0.1), new THREE.Vector3(0, h, 0.5), 0.035), stalkM));
        const b = new THREE.Group();
        b.position.set(0, h - 0.02, 0.5);
        b.add(mesh(lathe('fbBell', [[0.04, 0], [0.1, -0.04], [0.16, -0.18], [0.19, -0.32], [0.26, -0.4], [0.24, -0.42]], 16), bellM));
        b.add(mesh(sphereGeo(0.06, 8, 6), clapM, 0, -0.34, 0));
        arm.add(b);
        bells.push(b);
        inner.add(arm);
      }
      animate = (t) => {
        bells.forEach((b, i) => {
          b.rotation.x = Math.sin(t * 1.4 + i * 2) * 0.25;
          b.rotation.z = Math.cos(t * 1.1 + i) * 0.15;
        });
      };
      break;
    }
    case 'spinecactus': {
      // A ribbed cactus with curving arms, white spines, a pink flower on top, and a friendly face.
      const green = toon(0x3ddc97, { rough: 0.55 });
      const ribbed = (key: string, pts: [number, number][]) =>
        sharedGeo(`cact-${key}`, () => {
          const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 32);
          const p = g.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const x = p.getX(i);
            const z = p.getZ(i);
            const k = 1 + 0.07 * Math.cos(8 * Math.atan2(z, x));
            p.setX(i, x * k);
            p.setZ(i, z * k);
          }
          g.computeVertexNormals();
          return g;
        });
      inner.add(mesh(ribbed('trunk', [[0, 0], [0.38, 0.02], [0.42, 0.3], [0.42, 1.3], [0.36, 1.62], [0.2, 1.78], [0, 1.82]]), green));
      for (const s of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(s * 0.36, 0.85 + (s > 0 ? 0.15 : 0), 0);
        arm.add(mesh(tube('cactElbow', new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.38, 0, 0), new THREE.Vector3(0.38, 0.35, 0), 0.17), green));
        arm.add(mesh(ribbed('arm', [[0.17, 0], [0.18, 0.2], [0.15, 0.4], [0.08, 0.5], [0, 0.52]]), green, 0.38, 0.33, 0));
        arm.scale.x = s;
        inner.add(arm);
      }
      const spineM = toon(0xfff3dc, { rough: 0.5 });
      for (let i = 0; i < 26; i++) {
        const a = (Math.floor(i / 2) / 13) * Math.PI * 2 + (i % 2) * 0.39;
        const y = 0.35 + ((i * 0.37) % 1) * 1.2;
        if (Math.cos(a) > 0.6 && y > 0.9 && y < 1.5) continue; // the face
        const sp = mesh(sharedGeo('cactSpine', () => new THREE.ConeGeometry(0.018, 0.12, 4).rotateX(Math.PI / 2).translate(0, 0, 0.06)), spineM, Math.sin(a) * 0.45, y, Math.cos(a) * 0.45);
        sp.rotation.y = a;
        inner.add(sp);
      }
      const pet = toon(COLORS.candyPink, { rough: 0.5 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = mesh(sharedGeo('cactPetal', () => new THREE.SphereGeometry(0.1, 10, 8).translate(0, 0.1, 0)), pet, Math.cos(a) * 0.05, 1.8, Math.sin(a) * 0.05);
        p.scale.set(0.8, 1.3, 0.35);
        p.rotation.set(0, -a + Math.PI / 2, 0);
        p.rotateX(0.9);
        inner.add(p);
      }
      inner.add(mesh(sphereGeo(0.07), toon(COLORS.candyYellow), 0, 1.84, 0));
      eyes(inner, 1.3, 0.4, 0.14, 0.09);
      smile(inner, 1.12, 0.44, 0.07);
      animate = (t) => {
        inner.scale.y = 1 + Math.sin(t * 1.3) * 0.03;
      };
      break;
    }
  }
  bake(group, id);
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group, animate, hover, radius };
}

// ---------------------------------------------------------------------------------------------
// Resource nodes

export function makeResource(kind: 'crystal' | 'ice' | 'fruit'): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'crystal') {
    // hexagonal crystals with pointed tips, growing from a rock, with a soft glow inside
    const rock = mesh(sharedGeo('cryRock', () => faceted(new THREE.DodecahedronGeometry(0.55, 0))), toon(0x8d7fc4, { rough: 0.85 }), 0, 0.12, 0);
    rock.scale.set(1.2, 0.45, 1.1);
    g.add(rock);
    const hex = (h: number) => sharedGeo(`cryHex${h}`, () => faceted(new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.17, 0.02), new THREE.Vector2(0.17, h), new THREE.Vector2(0, h + 0.3)], 6)));
    for (let i = 0; i < 6; i++) {
      const h = 0.45 + (i % 3) * 0.3 + (i === 0 ? 0.35 : 0);
      const c = mesh(hex(h), toon(i % 2 ? 0xff6fae : 0xc77dff, { emissive: i % 2 ? 0x601030 : 0x3a1a70, rough: 0.12, metal: 0.1 }), i === 0 ? 0 : Math.cos(i * 1.3) * 0.3, 0.12, i === 0 ? 0 : Math.sin(i * 1.3) * 0.3);
      c.scale.setScalar(i === 0 ? 1.25 : 1);
      c.rotation.set(i === 0 ? 0 : Math.sin(i * 1.3) * 0.45, i, i === 0 ? 0 : -Math.cos(i * 1.3) * 0.45);
      g.add(c);
    }
  } else if (kind === 'ice') {
    // a cluster of glassy ice blocks with frosted tops and a few shards
    const ice = toon(0x9ee6ff, { emissive: 0x103850, rough: 0.06, metal: 0.1 });
    const frost = toon(0xeefbff, { rough: 0.7 });
    for (const [x, z, s, r] of [[0, 0, 1, 0], [0.5, 0.2, 0.65, 0.8], [-0.4, 0.35, 0.55, 1.9]]) {
      const c = mesh(sharedGeo('iceChunk', () => faceted(new THREE.DodecahedronGeometry(0.6, 0))), ice, x, 0.45 * s, z);
      c.scale.set(s, s * 0.8, s);
      c.rotation.y = r;
      const cap = mesh(sharedGeo('iceCap', () => faceted(new THREE.DodecahedronGeometry(0.6, 0))), frost, x, 0.45 * s + 0.28 * s, z);
      cap.scale.set(s * 0.85, s * 0.25, s * 0.85);
      cap.rotation.y = r;
      g.add(c, cap);
    }
    for (let i = 0; i < 3; i++) {
      const sh = mesh(sharedGeo('iceShard', () => faceted(new THREE.OctahedronGeometry(0.22, 0).scale(1, 2.6, 1))), toon(0xd6f6ff, { emissive: 0x204860, rough: 0.05 }), 0.15 + i * 0.12, 0.75, -0.25 + i * 0.1);
      sh.rotation.set(0.3 - i * 0.3, i, -0.3 + i * 0.3);
      g.add(sh);
    }
  } else {
    // a leafy bush with glowing star fruit
    const leafA = toon(0x3fae5a, { rough: 0.75 });
    const leafB = toon(0x58c96a, { rough: 0.75 });
    for (const [x, y, z, s, b] of [[0, 0.7, 0, 0.75, 0], [0.45, 0.55, 0.15, 0.5, 1], [-0.45, 0.55, -0.1, 0.55, 1], [0.1, 1.15, -0.1, 0.5, 1], [-0.15, 0.5, 0.45, 0.45, 0]]) {
      const l = mesh(sphereGeo(1, 14, 10), b ? leafB : leafA, x, y, z);
      l.scale.set(s, s * 0.85, s);
      g.add(l);
    }
    const star = sharedGeo('starFruit', () => {
      const sh = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
        const r = i % 2 ? 0.09 : 0.22;
        if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
      geo.translate(0, 0, -0.03);
      return geo;
    });
    const fruitM = toon(COLORS.tangerine, { emissive: 0x7a3a00, rough: 0.3 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const r = 0.72;
      const f = mesh(star, fruitM, Math.cos(a) * r, 0.75 + (i % 2) * 0.35, Math.sin(a) * r);
      f.rotation.y = -a + Math.PI / 2;
      f.rotation.z = i * 0.4;
      g.add(f);
    }
  }
  bake(g, `res-${kind}`);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

/** The lost probe: a little satellite with a blinking light, half buried. */
export function makeProbe(): { group: THREE.Group; light: THREE.Mesh } {
  const g = new THREE.Group();
  const body = mesh(sphereGeo(0.7, 16, 12), toon(0xd8d8e8, { rough: 0.35, metal: 0.4 }), 0, 0.5, 0);
  const band = mesh(sharedGeo('probeBand', () => new THREE.TorusGeometry(0.72, 0.1, 8, 20)), toon(COLORS.tangerine), 0, 0.5, 0);
  band.rotation.x = Math.PI / 2;
  const dishMat = toon(0xfffffe, { rough: 0.3, metal: 0.2 });
  dishMat.side = THREE.DoubleSide;
  const dish = mesh(sharedGeo('dish', () => new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3)), dishMat, 0.3, 1.2, 0);
  dish.rotation.z = -0.6;
  const light = mesh(sphereGeo(0.16), basic(0xff3355), 0, 1.3, 0);
  for (const s of [-1, 1]) {
    const panel = mesh(sharedGeo('panel2', () => new RoundedBoxGeometry(1.2, 0.05, 0.6, 2, 0.02)), toon(0x4c6ef0, { rough: 0.2, metal: 0.5 }), s * 1.35, 0.55, 0);
    panel.rotation.z = s * 0.3;
    g.add(panel);
  }
  g.add(body, band, dish, light);
  g.rotation.z = 0.35;
  return { group: g, light };
}

/** One of Bolt's lost gears: a chunky golden cog with a hole in the middle. */
export function makeGear(): THREE.Group {
  const g = new THREE.Group();
  const geo = sharedGeo('gear2', () => {
    const sh = new THREE.Shape();
    const N = 10;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2;
      const st = (Math.PI * 2) / N;
      const pts: [number, number][] = [[a0, 0.5], [a0 + st * 0.18, 0.66], [a0 + st * 0.48, 0.66], [a0 + st * 0.66, 0.5]];
      pts.forEach(([a, r], k) => (i === 0 && k === 0 ? sh.moveTo(Math.cos(a) * r, Math.sin(a) * r) : sh.lineTo(Math.cos(a) * r, Math.sin(a) * r)));
    }
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.16, 0, Math.PI * 2, true);
    sh.holes.push(hole);
    const e = new THREE.ExtrudeGeometry(sh, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2, curveSegments: 16 });
    e.translate(0, 0, -0.09);
    return e;
  });
  const gold = toon(COLORS.gold, { emissive: 0x403000, rough: 0.25, metal: 0.6 });
  g.add(mesh(geo, gold, 0, 0.75, 0));
  const ring = mesh(sharedGeo('gearRing', () => new THREE.TorusGeometry(0.33, 0.045, 6, 24)), toon(0xd9a520, { rough: 0.3, metal: 0.6 }), 0, 0.75, 0.13);
  g.add(ring);
  bake(g, 'gear');
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

/** Bolt's geyser sensor: a little pole with a blinking green light. */
export function makeSensor(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(sharedGeo('sensorPole', () => new THREE.CylinderGeometry(0.06, 0.08, 1.2, 8).translate(0, 0.6, 0)), toon(0xd8d4ee, { rough: 0.35, metal: 0.4 })));
  g.add(mesh(sharedGeo('sensorFoot', () => new THREE.ConeGeometry(0.25, 0.2, 3)), toon(0x5a5478), 0, 0.1, 0));
  g.add(mesh(sphereGeo(0.16), basic(0x3ddc97), 0, 1.25, 0));
  return g;
}

let screenTex: THREE.CanvasTexture | null = null;
/** The workbench screen: a grid with a little planet and a ship outline. */
function benchScreen(): THREE.CanvasTexture {
  if (screenTex) return screenTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 80;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d3a3a';
  g.fillRect(0, 0, 128, 80);
  g.strokeStyle = 'rgba(127,255,212,0.35)';
  g.lineWidth = 1;
  for (let x = 8; x < 128; x += 12) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 80);
    g.stroke();
  }
  for (let y = 6; y < 80; y += 12) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(128, y);
    g.stroke();
  }
  g.fillStyle = '#7fffd4';
  g.beginPath();
  g.arc(36, 40, 16, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#ffd23f';
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(36, 40, 26, 7, -0.3, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#ff8fa8';
  g.beginPath();
  g.moveTo(96, 22);
  g.lineTo(108, 58);
  g.lineTo(96, 50);
  g.lineTo(84, 58);
  g.closePath();
  g.fill();
  screenTex = new THREE.CanvasTexture(c);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  return screenTex;
}

/** The workbench in Pip's outpost: a table with a lower shelf, a screen, a toolbox, a wrench and a lamp. */
export function makeWorkbench(): THREE.Group {
  const g = new THREE.Group();
  const metal = toon(0x8a86a0, { rough: 0.35, metal: 0.6 });
  const legM = toon(0x5a5478, { rough: 0.5, metal: 0.2 });
  g.add(mesh(sharedGeo('benchTop2', () => new RoundedBoxGeometry(2.6, 0.18, 1.3, 2, 0.06)), toon(COLORS.tangerine, { rough: 0.45 }), 0, 1.0, 0));
  g.add(mesh(sharedGeo('benchEdge', () => new RoundedBoxGeometry(2.66, 0.06, 1.36, 2, 0.03)), metal, 0, 0.9, 0));
  g.add(mesh(sharedGeo('benchShelf', () => new RoundedBoxGeometry(2.3, 0.08, 1.05, 2, 0.03)), legM, 0, 0.3, 0));
  for (const [x, z] of [[-1.1, -0.5], [1.1, -0.5], [-1.1, 0.5], [1.1, 0.5]]) {
    g.add(mesh(sharedGeo('benchLeg2', () => new THREE.CylinderGeometry(0.07, 0.09, 0.92, 10)), legM, x, 0.46, z));
    g.add(mesh(sharedGeo('benchFoot', () => new THREE.CylinderGeometry(0.14, 0.16, 0.06, 12)), metal, x, 0.03, z));
  }
  // the screen on a stand
  g.add(mesh(sharedGeo('benchStand', () => new THREE.CylinderGeometry(0.05, 0.08, 0.35, 8)), metal, 0.5, 1.25, -0.45));
  g.add(mesh(sharedGeo('benchBezel', () => new RoundedBoxGeometry(1.15, 0.75, 0.1, 2, 0.05)), toon(0x4a4366, { rough: 0.4 }), 0.5, 1.68, -0.45));
  const scr = new THREE.MeshBasicMaterial({ map: benchScreen() });
  g.add(keep(mesh(sharedGeo('benchGlow', () => new THREE.PlaneGeometry(0.98, 0.6)), scr, 0.5, 1.68, -0.395)));
  // a toolbox with a handle
  const tb = toon(COLORS.coral, { rough: 0.4 });
  g.add(mesh(sharedGeo('toolbox2', () => new RoundedBoxGeometry(0.6, 0.32, 0.34, 2, 0.05)), tb, -0.65, 1.25, -0.25));
  g.add(mesh(sharedGeo('toolLid', () => new RoundedBoxGeometry(0.62, 0.06, 0.36, 2, 0.025)), toon(0xd9475c, { rough: 0.4 }), -0.65, 1.42, -0.25));
  const handle = mesh(sharedGeo('toolHandle', () => new THREE.TorusGeometry(0.12, 0.025, 6, 12, Math.PI)), metal, -0.65, 1.45, -0.25);
  g.add(handle);
  // a wrench lying on the table
  const wrench = new THREE.Group();
  wrench.position.set(-0.4, 1.12, 0.35);
  wrench.rotation.y = 0.5;
  wrench.add(mesh(sharedGeo('wrenchBar', () => new RoundedBoxGeometry(0.55, 0.04, 0.08, 2, 0.015)), metal));
  const head = mesh(sharedGeo('wrenchHead', () => new THREE.TorusGeometry(0.08, 0.035, 6, 12, Math.PI * 1.5)), metal, 0.32, 0, 0);
  head.rotation.set(Math.PI / 2, 0, Math.PI * 0.75);
  wrench.add(head);
  g.add(wrench);
  // a desk lamp
  const lamp = new THREE.Group();
  lamp.position.set(1.05, 1.09, 0.35);
  lamp.add(mesh(sharedGeo('lampBase', () => new THREE.CylinderGeometry(0.12, 0.14, 0.04, 12)), legM));
  const arm = mesh(sharedGeo('lampArm', () => new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6).translate(0, 0.25, 0)), metal);
  arm.rotation.z = 0.35;
  lamp.add(arm);
  const shade = mesh(sharedGeo('lampShade', () => new THREE.ConeGeometry(0.12, 0.16, 12, 1, true)), toon(COLORS.sky, { rough: 0.4 }), -0.17, 0.48, 0);
  shade.rotation.z = -0.6;
  lamp.add(shade, mesh(sphereGeo(0.05, 8, 6), basic(0xfff0b0), -0.2, 0.44, 0));
  g.add(lamp);
  const gem = mesh(sharedGeo('cry0', () => faceted(new THREE.OctahedronGeometry(0.35, 0).scale(1, 1.6, 1))), toon(0xff6fae, { emissive: 0x401040, rough: 0.12 }), 0.15, 1.3, 0.3);
  gem.scale.setScalar(0.45);
  g.add(gem);
  bake(g, 'bench');
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

/**
 * A dome of the outpost: ribs over the shell, a metal base ring, two round windows with frames,
 * an entrance tunnel with a door and a lamp (facing +z), and a vent with a light on top.
 */
export function makeDome(r: number, color: number): { group: THREE.Group; light: THREE.Mesh } {
  const g = new THREE.Group();
  const metal = toon(0x8a86a0, { rough: 0.35, metal: 0.6 });
  const trim = toon(COLORS.white, { rough: 0.4 });
  g.add(mesh(sharedGeo(`dome${r}`, () => new THREE.SphereGeometry(r, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2)), toon(color, { rough: 0.45 })));
  const base = mesh(sharedGeo(`domeBase${r}`, () => new THREE.TorusGeometry(r, 0.22, 8, 40)), metal, 0, 0.05, 0);
  base.rotation.x = Math.PI / 2;
  g.add(base);
  for (let i = 0; i < 8; i++) {
    const rib = mesh(sharedGeo(`domeRib${r}`, () => new THREE.TorusGeometry(r + 0.02, 0.07, 6, 20, Math.PI / 2)), trim);
    rib.rotation.y = (i / 8) * Math.PI * 2 + Math.PI / 8;
    g.add(rib);
  }
  const top = mesh(sharedGeo(`domeTop${r}`, () => new THREE.CylinderGeometry(0.45, 0.6, 0.4, 16)), metal, 0, r + 0.1, 0);
  g.add(top);
  const light = keep(mesh(sphereGeo(0.16, 10, 8), basic(0xff3355), 0, r + 0.42, 0));
  g.add(light);
  // round windows either side of the door
  for (const az of [-0.7, 0.7]) {
    const el = 0.55;
    const n = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const w = new THREE.Group();
    w.position.copy(n).multiplyScalar(r);
    w.lookAt(n.clone().multiplyScalar(r * 2));
    w.add(mesh(sharedGeo('winFrame', () => new THREE.TorusGeometry(0.5, 0.09, 8, 20)), trim));
    const glass = mesh(sharedGeo('winGlass', () => new THREE.CircleGeometry(0.46, 20)), toon(0xfff0a0, { emissive: 0xc0a040, rough: 0.2 }), 0, 0, 0.02);
    w.add(glass);
    g.add(w);
  }
  // the entrance tunnel
  const tunnel = new THREE.Group();
  tunnel.position.set(0, 0, r - 0.6);
  tunnel.add(mesh(sharedGeo('tunnel', () => new THREE.CylinderGeometry(1.35, 1.35, 1.8, 20, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, 0.9)), trim));
  const frame = mesh(sharedGeo('tunnelFrame', () => new THREE.TorusGeometry(1.35, 0.12, 8, 20, Math.PI)), metal, 0, 0, 1.8);
  tunnel.add(frame);
  const door = mesh(sharedGeo('tunnelDoor', () => new THREE.CircleGeometry(1.15, 20, 0, Math.PI)), toon(COLORS.sky, { rough: 0.35, metal: 0.2 }), 0, 0, 1.81);
  tunnel.add(door);
  tunnel.add(mesh(sharedGeo('doorLine', () => new THREE.PlaneGeometry(0.05, 1.1)), toon(0x2b6a90), 0, 0.55, 1.82));
  tunnel.add(mesh(sharedGeo('doorLamp', () => new THREE.SphereGeometry(0.14, 10, 8)), toon(0xfff0a0, { emissive: 0xc0a040 }), 0, 1.5, 1.85));
  g.add(tunnel);
  bake(g, `dome${r}|${color}`);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group: g, light };
}

/** A supply crate: a rounded box with a dark frame on its edges. */
export function makeCrate(color: number): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(sharedGeo('crate2', () => new RoundedBoxGeometry(1.4, 1.4, 1.4, 2, 0.08)), toon(color, { rough: 0.55 })));
  const frame = toon(0x4a4366, { rough: 0.5, metal: 0.2 });
  for (const y of [-0.64, 0.64]) {
    for (const s of [-1, 1]) {
      g.add(mesh(sharedGeo('crateBarX', () => new RoundedBoxGeometry(1.46, 0.15, 0.15, 2, 0.05)), frame, 0, y, s * 0.66));
      g.add(mesh(sharedGeo('crateBarZ', () => new RoundedBoxGeometry(0.15, 0.15, 1.46, 2, 0.05)), frame, s * 0.66, y, 0));
    }
  }
  for (const [x, z] of [[-0.66, -0.66], [0.66, -0.66], [-0.66, 0.66], [0.66, 0.66]]) g.add(mesh(sharedGeo('cratepost', () => new RoundedBoxGeometry(0.16, 1.4, 0.16, 2, 0.05)), frame, x, 0, z));
  for (const s of [-1, 1]) g.add(mesh(sharedGeo('crateMark', () => new THREE.CircleGeometry(0.22, 16)), toon(COLORS.white, { rough: 0.5 }), 0, 0, s * 0.711).rotateY(s < 0 ? Math.PI : 0));
  bake(g, `crate|${color}`);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}

/** The outpost's radio mast: a tapering pole with rings, struts, a dish with a feed horn, and a light. */
export function makeMast(): { group: THREE.Group; light: THREE.Mesh } {
  const g = new THREE.Group();
  const pole = toon(0xd8d4ee, { rough: 0.35, metal: 0.4 });
  const metal = toon(0x8a86a0, { rough: 0.35, metal: 0.6 });
  g.add(mesh(sharedGeo('mast2', () => new THREE.CylinderGeometry(0.22, 0.45, 12, 12)), pole, 0, 6, 0));
  g.add(mesh(sharedGeo('mastBase', () => new THREE.CylinderGeometry(1.0, 1.2, 0.5, 16)), metal, 0, 0.25, 0));
  for (const y of [3, 6, 9]) {
    const ring = mesh(sharedGeo('mastRing', () => new THREE.TorusGeometry(0.4, 0.06, 6, 16)), metal, 0, y, 0);
    ring.rotation.x = Math.PI / 2;
    ring.scale.setScalar(1 - y * 0.04);
    g.add(ring);
  }
  for (let i = 0; i < 3; i++) {
    // three fins bracing the foot of the mast
    const fin = mesh(sharedGeo('mastFin', () => {
      const sh = new THREE.Shape();
      sh.moveTo(0, 0);
      sh.lineTo(1.1, 0);
      sh.lineTo(0, 2.4);
      sh.closePath();
      const e = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 });
      e.translate(0.2, 0, -0.04);
      return e;
    }), metal, 0, 0.3, 0);
    fin.rotation.y = (i / 3) * Math.PI * 2;
    g.add(fin);
  }
  const dishMat = toon(0xfffffe, { rough: 0.3, metal: 0.2 });
  dishMat.side = THREE.DoubleSide;
  const dishG = new THREE.Group();
  dishG.position.set(0, 11.3, 0);
  dishG.rotation.x = -0.6;
  dishG.add(mesh(sharedGeo('bigDish', () => new THREE.SphereGeometry(2.4, 24, 8, 0, Math.PI * 2, 0, Math.PI / 3)), dishMat, 0, 0, 0));
  dishG.add(mesh(sharedGeo('dishRim', () => new THREE.TorusGeometry(2.08, 0.07, 6, 32)), metal, 0, 1.2, 0).rotateX(Math.PI / 2));
  dishG.add(mesh(sharedGeo('feedArm', () => new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6)), metal, 0, 1.0, 0));
  dishG.add(mesh(sharedGeo('feedHorn', () => new THREE.ConeGeometry(0.18, 0.35, 10)), metal, 0, 1.8, 0).rotateX(Math.PI));
  g.add(dishG);
  const light = keep(mesh(sphereGeo(0.4), basic(0xff3355), 0, 12.4, 0));
  g.add(light);
  bake(g, 'mast');
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group: g, light };
}

/** Bolt's tent: an A-frame of canvas over poles, with a rolled-up flap and guy lines. */
export function makeTent(): THREE.Group {
  const g = new THREE.Group();
  const canvasM = toon(COLORS.candyYellow, { rough: 0.8 });
  canvasM.side = THREE.DoubleSide;
  const W = 2.2;
  const H = 2.6;
  const L = 3.6;
  const sideGeo = sharedGeo('tentSide', () => new THREE.PlaneGeometry(L, Math.hypot(W, H)));
  for (const s of [-1, 1]) {
    const p = mesh(sideGeo, canvasM, s * W * 0.5, H * 0.5, 0);
    p.rotation.set(0, Math.PI / 2, 0);
    p.rotateX(-s * Math.atan2(W, H));
    g.add(p);
  }
  const back = sharedGeo('tentBack', () => {
    const sh = new THREE.Shape();
    sh.moveTo(-W, 0);
    sh.lineTo(W, 0);
    sh.lineTo(0, H);
    sh.closePath();
    return new THREE.ShapeGeometry(sh);
  });
  g.add(mesh(back, toon(0xf0c040, { rough: 0.8 }), 0, 0, -L / 2));
  const flap = mesh(sharedGeo('tentFlap', () => new THREE.CylinderGeometry(0.16, 0.16, 1.8, 10)), toon(0xf0c040, { rough: 0.8 }), -0.55, 1.6, L / 2);
  flap.rotation.z = Math.atan2(W, H) - 0.05;
  g.add(flap);
  const poleM = toon(0x5a5478, { rough: 0.5, metal: 0.2 });
  for (const z of [-L / 2, L / 2]) g.add(mesh(sharedGeo('tentPole', () => new THREE.CylinderGeometry(0.05, 0.05, H + 0.3, 6)), poleM, 0, (H + 0.3) / 2, z));
  const ridge = mesh(sharedGeo('tentRidge', () => new THREE.CylinderGeometry(0.05, 0.05, L + 0.2, 6)), poleM, 0, H, 0);
  ridge.rotation.x = Math.PI / 2;
  g.add(ridge);
  bake(g, 'tent');
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return g;
}
