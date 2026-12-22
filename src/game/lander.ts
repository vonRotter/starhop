import * as THREE from 'three';
import type { FlightInput } from '../core/input';
import { clamp } from '../core/math';
import { Globe } from './globe';
import type { Ship } from './ship';
import type { Surface } from './surface';
import { PERCH_R, PERCH_RING } from './trials';

// Setting the ship down by hand, on the Perch. Everywhere else the ship lands by itself; here it
// only holds itself still until you touch the controls, and then it falls. One button pushes up,
// the stick pushes sideways, the wind pushes too, and the push comes out of a small tank.

/** The fastest the ship may touch down: downwards and sideways (m/s). */
export const SOFT_DOWN = 4;
export const SOFT_SIDE = 3;
const PULL = 3.2;
const PUSH = 8.5;
const SIDE = 5;
/** Sideways drift dies away slowly by itself (part per second). */
const DRAG = 0.3;
/** Seconds of pushing in a full tank. */
export const LANDER_TANK = 10;

export type LanderEvent = 'soft' | 'hard' | 'missed' | 'empty' | null;

const _up = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Lander {
  /** 1 full, 0 empty. */
  fuel = 1;
  /** Holding still until the player begins. */
  waiting = true;
  down = 0;
  side = 0;
  private bounce = 0;

  constructor(
    private readonly ship: Ship,
    private readonly surf: Surface,
    private readonly landH: number,
  ) {}

  private get perch(): NonNullable<Surface['trials']['perch']> {
    return this.surf.trials.perch!;
  }

  /** Slow enough to touch down, and over the ring. */
  get good(): boolean {
    return this.down < SOFT_DOWN && this.side < SOFT_SIDE;
  }
  get over(): number {
    return this.surf.globe.arc(this.surf.up(this.ship.pos, _up), this.perch.d);
  }

  update(dt: number, f: FlightInput, time: number): LanderEvent {
    const s = this.ship;
    const g = this.surf.globe;
    const up = g.up(s.pos, _up);
    // level, nose the way it points
    s.forward(_f);
    _f.addScaledVector(up, -_f.dot(up));
    if (_f.lengthSq() < 1e-6) g.towards(up, this.perch.d, _f);
    _f.normalize();
    _r.crossVectors(_f, up).normalize();
    const push = f.boost || f.slide;
    const mx = clamp(f.yaw + f.strafeX + f.roll, -1, 1);
    const my = clamp(f.pitch + f.throttleDelta, -1, 1);
    if (this.waiting) {
      // it holds itself in the air: time to look at the ring, the flag and the shadow
      s.vel.multiplyScalar(Math.max(0, 1 - dt * 3));
      const want = this.perch.top + 15;
      s.vel.addScaledVector(up, clamp(want - g.alt(s.pos), -6, 6) * dt * 3);
      if (s.vel.length() < 1.5 && (push || Math.abs(mx) > 0.2 || Math.abs(my) > 0.2)) this.waiting = false;
    } else {
      if (push && this.fuel > 0) {
        s.vel.addScaledVector(up, PUSH * dt);
        this.fuel = Math.max(0, this.fuel - dt / LANDER_TANK);
      }
      s.vel.addScaledVector(up, -PULL * dt);
      s.vel.addScaledVector(this.perch.wind(time, _w), dt);
    }
    if (this.fuel > 0) {
      s.vel.addScaledVector(_r, mx * SIDE * dt).addScaledVector(_f, my * SIDE * dt);
    }
    const vu = s.vel.dot(up);
    _w.copy(s.vel).addScaledVector(up, -vu);
    s.vel.addScaledVector(_w, -DRAG * dt);
    this.down = -vu;
    this.side = _w.length();
    s.pos.addScaledVector(s.vel, dt);
    s.thrust = push && this.fuel > 0 && !this.waiting ? 1 : 0.15;
    // lean into the push
    Globe.basis(up, _r.copy(_f).negate(), _q);
    s.quat.slerp(_q, Math.min(1, dt * 4));
    s.angVel.set(0, 0, 0);
    const h = g.alt(s.pos) - this.perch.top - this.landH;
    const away = this.over;
    if (this.bounce > 0) this.bounce -= dt;
    if (away < PERCH_R + 0.5) {
      if (h <= 0 && h > -3 && this.bounce <= 0) {
        g.setAlt(s.pos, this.perch.top + this.landH);
        if (this.good && away < PERCH_RING) return 'soft';
        // too hard, or beside the ring: thrown up again, and some of the tank is lost
        const v = Math.max(4.5, -vu * 0.5);
        s.vel.copy(_w.multiplyScalar(0.4)).addScaledVector(g.up(s.pos, _up), v);
        this.fuel = Math.max(0, this.fuel - 0.12);
        this.bounce = 0.3;
        return 'hard';
      }
    } else if (h < -4 || away > 45) return 'missed';
    if (h > 40) return 'missed';
    if (this.fuel <= 0 && (away >= PERCH_R || h < 0.5)) return 'empty';
    return null;
  }
}
