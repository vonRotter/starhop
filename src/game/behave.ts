import * as THREE from 'three';
import { Globe } from './globe';
import type { Creature, Surface } from './surface';
import type { SpeciesId } from './planets';

// Creatures that ask something of you. Most creatures just wander and can be scanned as they come.
// Five kinds have a mind of their own, and each has its own fair answer, found by watching it:
//
//   rollo     hears you.         Walk while it eats; stand still while its head is up. Never run.
//   lilyhop   flees from you.    Get between it and the water, and it hops the wrong way.
//   steamray  rides on steam.    Wait by a geyser, not too close, until it blows.
//   scuttle   charges you.       Let it, step aside, and it sticks its claws in the sand.
//   moonmoth  follows light.     Wake one lamp after another; it flies lower for each one.
//
// Nothing here can become impossible: every state ends by itself and leads back to the first one.

export type MindKind = 'hear' | 'cut' | 'steam' | 'charge' | 'light';

export interface Mind {
  kind: MindKind;
  state: string;
  /** Seconds left (or gone by) in this state. */
  t: number;
  /** Whether it can be scanned right now. */
  open: boolean;
  /** How near you must be to scan it. */
  reach: number;
  /** A sign over its head: alarmed, listening, dizzy. */
  cue: '' | '!' | '?' | '✶';
  /** Metres above where it would stand. */
  up: number;
  /** Seconds before it minds you again. */
  cool: number;
  /** General numbers for each kind: an angle, a count, the last lamp. */
  a: number;
  n: number;
  last: number;
  /** A direction or a spot it remembers. */
  way: THREE.Vector3;
  sign?: THREE.Sprite;
}

export const MINDS: Partial<Record<SpeciesId, [MindKind, number]>> = {
  rollo: ['hear', 5],
  lilyhop: ['cut', 9],
  steamray: ['steam', 13],
  scuttle: ['charge', 9],
  moonmoth: ['light', 6],
};

/** What creatures notice about the astronaut (set by the game before each update). */
export interface Sense {
  /** 0 quiet, 1 walking, 2 running, 3 jetpack. */
  noise: number;
  /** On foot and able to be bumped into. */
  here: boolean;
  /** Warnings last this many times as long (the "Extra time" setting). */
  slow: number;
}

/** What a creature did to the astronaut this step. */
export interface Bump {
  from: THREE.Vector3;
  force: number;
}

export function newMind(kind: MindKind, reach: number, seed: number): Mind {
  return { kind, state: 'calm', t: 1 + (seed % 3), open: false, reach, cue: '', up: 0, cool: 0, a: seed * 2.1, n: 0, last: -1, way: new THREE.Vector3() };
}

const signs = new Map<string, THREE.Texture>();
/** A sign drawn on a small round card, so it reads without words. */
function signTexture(text: string): THREE.Texture {
  let tex = signs.get(text);
  if (!tex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = text === '!' ? '#ff5d73' : text === '?' ? '#ffd23f' : '#9ff0ff';
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = text === '!' ? '#fff' : '#2b2340';
    g.font = '700 46px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 32, 35);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    signs.set(text, tex);
  }
  return tex;
}

const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
/** The middle of Bloom's marsh lake, and how far out its water goes. */
const LAKE = new THREE.Vector3(0, -1, 0);
const LAKE_R = 21;

/** Moves c one step along tangent `way` (kept in its own land); returns false when it cannot. */
function stride(surf: Surface, c: Creature, way: THREE.Vector3, dist: number): boolean {
  const g = surf.globe;
  g.step(c.dir, way, dist, _d);
  if (!surf.allowed(c, _d)) return false;
  // rocks and trees stop it (it goes round if it can)
  _p.copy(g.c).addScaledVector(_d, g.r + g.heightAt(_d));
  surf.collideP(_p, c.model.radius, 1);
  g.up(_p, _d);
  if (!surf.allowed(c, _d)) return false;
  const moved = g.arc(c.dir, _d);
  c.dir.copy(_d);
  // carry the heading along the curve
  way.addScaledVector(c.dir, -way.dot(c.dir)).normalize();
  c.fwd.copy(way);
  return moved > dist * 0.3;
}

/** Stands it where it is, `up` metres higher, nose tipped down by `tip` radians. */
function pose(surf: Surface, c: Creature, tip = 0): void {
  surf.globe.towards(c.dir, c.fwd, c.fwd);
  surf.poseCreature(c);
  const m = c.mind!;
  if (m.up) surf.globe.setAlt(c.obj.position, surf.globe.alt(c.obj.position) + m.up);
  if (tip) c.obj.quaternion.multiply(_q.setFromAxisAngle(X, tip));
}

/** Shows or hides the sign over its head. */
function showCue(surf: Surface, c: Creature): void {
  const m = c.mind!;
  if (!m.sign) {
    if (!m.cue) return;
    m.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(m.cue), depthWrite: false, transparent: true, fog: false }));
    m.sign.scale.setScalar(0.9);
    m.sign.userData.ownMat = true;
    surf.scene.add(m.sign);
  }
  m.sign.visible = !!m.cue;
  if (!m.cue) return;
  const map = signTexture(m.cue);
  const mat = m.sign.material as THREE.SpriteMaterial;
  if (mat.map !== map) mat.map = map;
  surf.lift(c.obj.position, c.species === 'scuttle' ? 2 : c.model.hover > 0 ? 1 : 1.75, m.sign.position);
}

const enter = (m: Mind, state: string, t: number): void => {
  m.state = state;
  m.t = t;
};

/**
 * One step of a creature with a mind. Returns true when it moved the creature itself; false when it
 * is only pottering about (the ordinary wandering then takes over).
 */
export function think(surf: Surface, c: Creature, dt: number, time: number, player: THREE.Vector3, sense: Sense, hit: (b: Bump) => void): boolean {
  const m = c.mind!;
  const g = surf.globe;
  const pd = g.up(player, _p).clone();
  const near = sense.here ? g.arc(c.dir, pd) : Infinity;
  m.t -= dt;
  if (m.cool > 0) m.cool -= dt;
  let own = true;
  switch (m.kind) {
    case 'hear':
      own = hear(surf, c, m, dt, time, pd, near, sense);
      break;
    case 'cut':
      cut(surf, c, m, dt, time, pd, near, sense);
      break;
    case 'steam':
      steam(surf, c, m, dt, time, pd, sense);
      break;
    case 'charge':
      own = charge(surf, c, m, dt, time, player, pd, near, sense, hit);
      break;
    case 'light':
      light(surf, c, m, dt, time, near, sense);
      break;
  }
  showCue(surf, c);
  return own;
}

// ------------------------------------------------------------------ rollo: it hears you

function hear(surf: Surface, c: Creature, m: Mind, dt: number, time: number, pd: THREE.Vector3, near: number, sense: Sense): boolean {
  const g = surf.globe;
  // running and the jetpack are heard from far off, whatever it is doing
  const loud = sense.noise >= 2 && near < 22;
  if (m.state === 'calm') {
    // eating: nose down, deaf to a quiet walk
    m.open = true;
    m.cue = '';
    if (loud) return roll(surf, c, m, pd);
    if (m.t <= 0) {
      // it only bothers to listen when somebody is about
      if (near < 28) {
        enter(m, 'perk', 0.75 * sense.slow);
        surf.sound('perk', near);
      } else m.t = 0.3;
    }
    c.moving = Math.max(0, c.moving - dt * 4);
    pose(surf, c, 0.16 + Math.sin(time * 7 + c.phase) * 0.09);
    c.model.animate(time + c.phase, 0);
    return true;
  }
  if (m.state === 'perk' || m.state === 'listen') {
    // head up: first a moment to stop in, then it really listens
    m.cue = '?';
    m.open = true;
    if (loud || (m.state === 'listen' && sense.noise >= 1 && near < 24)) return roll(surf, c, m, pd);
    if (m.t <= 0) {
      if (m.state === 'perk') enter(m, 'listen', 1.7 + ((c.phase * 7 + m.n++) % 1));
      else {
        m.cue = '';
        enter(m, 'calm', 0.9 + ((c.phase * 13 + m.n * 0.7) % 0.8));
      }
    }
    if (near < 24) {
      g.towards(c.dir, pd, _t);
      c.fwd.lerp(_t, Math.min(1, dt * 5));
    }
    pose(surf, c, -0.22);
    c.model.animate(time * 0.2 + c.phase, 0);
    return true;
  }
  m.open = false;
  m.cue = m.state === 'roll' ? '!' : '';
  if (m.state === 'roll') {
    if (!stride(surf, c, m.way, 11 * dt) || m.t <= 0) enter(m, 'shut', 3);
    pose(surf, c);
    c.model.animate(time + c.phase, 1);
    return true;
  }
  // shut tight until it has been quiet for a while and nobody is standing over it
  if ((sense.noise >= 1 && near < 14) || near < 7) m.t = Math.max(m.t, 2);
  if (m.t <= 0) enter(m, 'calm', 1.5);
  pose(surf, c);
  // it rocks a little: somebody is still in there
  c.model.animate(c.phase + Math.sin(time * 1.3 + c.phase) * 0.02, 1);
  return true;
}

function roll(surf: Surface, c: Creature, m: Mind, pd: THREE.Vector3): boolean {
  surf.globe.towards(c.dir, pd, m.way).negate();
  enter(m, 'roll', 1.1);
  m.open = false;
  surf.sound('roll', surf.globe.arc(c.dir, pd));
  return true;
}

// ------------------------------------------------------------------ lilyhop: it flees from you

function cut(surf: Surface, c: Creature, m: Mind, dt: number, time: number, pd: THREE.Vector3, near: number, sense: Sense): void {
  const g = surf.globe;
  const wet = g.arc(c.dir, LAKE);
  m.open = m.state === 'puff';
  m.cue = m.state === 'puff' ? '✶' : '';
  // one long hop every 0.45 s
  const hop = (way: THREE.Vector3, speed: number): boolean => {
    const ok = stride(surf, c, way, speed * dt);
    m.a += dt / 0.45;
    m.up = Math.abs(Math.sin(m.a * Math.PI)) * 1.1;
    c.moving = 1;
    return ok;
  };
  switch (m.state) {
    case 'calm': {
      m.up = 0;
      c.moving = 0;
      if (near < 10) {
        // away from you: into the water if the way there is free
        const toLake = g.towards(c.dir, LAKE, _t).clone();
        const toYou = g.towards(c.dir, pd, _d);
        m.a = 0;
        surf.sound('hop', near);
        if (toLake.dot(toYou) > 0.25) {
          // you stand on the water's side: it hops inland
          m.way.copy(toYou).negate();
          // not along the shore: never closer to the water
          const k = m.way.dot(toLake);
          if (k > -0.3) m.way.addScaledVector(toLake, -k - 0.6).normalize();
          enter(m, 'inland', 1.35);
        } else {
          m.way.copy(toLake);
          enter(m, 'dive', 4);
        }
      } else if (m.t <= 0) {
        // back towards its own spot on the shore
        if (g.arc(c.dir, c.home) > 1.5) {
          g.towards(c.dir, c.home, m.way);
          hop(m.way, 5);
        } else m.t = 2;
      }
      break;
    }
    case 'dive':
      g.towards(c.dir, LAKE, m.way);
      hop(m.way, 8.5);
      if (wet < LAKE_R - 3 || m.t <= 0) {
        enter(m, 'under', 4);
        surf.splashAt(c.dir);
        surf.sound('splash', near);
      }
      break;
    case 'under': {
      m.up = -2;
      c.moving = 0;
      // comes up on its own shore once you have moved off a little
      if (m.t <= 0 && (near > 12 || g.arc(c.home, pd) > 12)) {
        enter(m, 'back', 6);
        surf.splashAt(c.dir);
      }
      break;
    }
    case 'back':
      g.towards(c.dir, c.home, m.way);
      hop(m.way, 6);
      if (g.arc(c.dir, c.home) < 1.2 || m.t <= 0) enter(m, 'calm', 0);
      break;
    case 'inland':
      if (!hop(m.way, 8) || m.t <= 0) {
        enter(m, 'puff', 4.5 * sense.slow);
        surf.sound('puff', near);
      }
      break;
    case 'puff':
      // no water in sight: it sits down and pants
      m.up = 0;
      c.moving = 0;
      if (near < 12) {
        g.towards(c.dir, pd, _t);
        c.fwd.lerp(_t, Math.min(1, dt * 6));
      }
      if (m.t <= 0) {
        // gets its breath back and makes for the water
        enter(m, 'dive', 6);
        m.a = 0;
      }
      break;
  }
  c.obj.visible = m.state !== 'under';
  pose(surf, c);
  c.model.animate(m.state === 'puff' ? time * 2.2 + c.phase : time + c.phase, 0);
}

// ------------------------------------------------------------------ steamray: it rides on steam

/** Nearer the vent than this, and the ray does not dare to come up. */
export const RAY_SHY = 5.5;

function steam(surf: Surface, c: Creature, m: Mind, dt: number, time: number, pd: THREE.Vector3, sense: Sense): void {
  const g = surf.globe;
  const gey = surf.geysers[m.last];
  if (!gey) return;
  const crowd = sense.here && g.arc(gey.d, pd) < RAY_SHY;
  c.dir.copy(gey.d);
  let r = 3.6;
  let tip = 0;
  if (m.state === 'calm') {
    // buried in the crust with its tail in the air; the tail slips under when you crowd it
    m.open = false;
    m.up += ((crowd ? -4 : -2.6) - m.up) * Math.min(1, dt * 5);
    tip = 1.25;
    if (gey.erupting && m.n === 0 && !crowd) {
      enter(m, 'ride', 4.4 * sense.slow);
      surf.sound('ray', g.arc(gey.d, pd));
    }
    m.n = gey.erupting ? 1 : 0;
  } else {
    const len = 4.4 * sense.slow;
    const k = 1 - m.t / len;
    // up with the steam, round it, and down again
    const h = Math.sin(Math.min(1, k * 4) * Math.PI * 0.5) * Math.min(1, m.t / 0.7);
    m.up = -2.6 + h * 5;
    m.a += dt * 1.1;
    r = 3.6 - h * 0.5;
    m.open = h > 0.6;
    tip = (1 - h) * 1.25;
    if (crowd) m.t = Math.min(m.t, 0.6);
    if (m.t <= 0) enter(m, 'calm', 1);
    if (Math.random() < dt * 12) surf.fx.emit(c.obj.position, _d.set(0, 1, 0), 0xffffff, 0.9, 0.9, { grow: 1.6, drag: 0.5 });
  }
  // round the vent
  g.towards(gey.d, _t.set(1, 0.3, 0.2), _t);
  _t.applyAxisAngle(gey.d, m.a);
  g.step(gey.d, _t, r, _d);
  _p.crossVectors(gey.d, _t).normalize();
  c.obj.position.copy(g.c).addScaledVector(_d, g.r + g.heightAt(_d) + c.model.hover + m.up);
  Globe.basis(_d, _p.addScaledVector(_d, -_p.dot(_d)).normalize(), c.obj.quaternion);
  if (tip) c.obj.quaternion.multiply(_q.setFromAxisAngle(X, tip));
  c.model.animate(time + c.phase, 1);
}

// ------------------------------------------------------------------ scuttle: it charges

/** It stops turning after you this long before it runs. */
const SCUTTLE_AIMS = 0.4;

function charge(surf: Surface, c: Creature, m: Mind, dt: number, time: number, player: THREE.Vector3, pd: THREE.Vector3, near: number, sense: Sense, hit: (b: Bump) => void): boolean {
  const g = surf.globe;
  m.open = m.state === 'stuck';
  if (m.state === 'calm') {
    m.cue = '';
    const busy = surf.creatures.some((o) => o !== c && o.mind?.kind === 'charge' && (o.mind.state === 'warn' || o.mind.state === 'dash'));
    const level = Math.abs(g.alt(player) - g.heightAt(pd)) < 2.5;
    if (near < 7.5 && m.cool <= 0 && !busy && level) {
      enter(m, 'warn', 1.05 * sense.slow);
      surf.sound('rattle', near);
    } else return false;
  }
  if (m.state === 'warn') {
    m.cue = '!';
    // turns to face you, claws up and shaking; the last moment it has made up its mind
    if (m.t > SCUTTLE_AIMS) {
      g.towards(c.dir, pd, m.way);
      c.fwd.lerp(m.way, Math.min(1, dt * 9));
    }
    if (near > 13) enter(m, 'calm', 0);
    else if (m.t <= 0) {
      g.towards(c.dir, c.fwd, m.way);
      enter(m, 'dash', 1.15);
      surf.sound('roll', near);
    }
    pose(surf, c, -0.3 + Math.sin(time * 45) * 0.04);
    c.model.animate(time * 2.5 + c.phase, 0.4);
    return true;
  }
  if (m.state === 'dash') {
    const went = stride(surf, c, m.way, 11.5 * dt);
    if (Math.random() < dt * 40) surf.fx.emit(c.obj.position, _d.set((Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5) * 2), 0xf5c27e, 1.5, 0.8, { grow: 1.6, drag: 1 });
    pose(surf, c, 0.12);
    c.model.animate(time * 1.6 + c.phase, 1);
    if (near < 1.25 && g.alt(player) - g.heightAt(c.dir) < 1.1) {
      hit({ from: c.obj.position.clone(), force: 11 });
      enter(m, 'proud', 1.2);
      m.cool = 9;
    } else if (!went || m.t <= 0) {
      enter(m, 'stuck', 4.5 * sense.slow);
      surf.sound('stuck', near);
    }
    return true;
  }
  if (m.state === 'stuck') {
    // claws deep in the sand, dizzy
    m.cue = '✶';
    pose(surf, c, 0.42 + Math.sin(time * 14) * 0.05);
    c.model.animate(time * 0.8 + c.phase, 0.5);
    if (m.t <= 0) {
      m.cool = 6;
      enter(m, 'calm', 0);
    }
    return true;
  }
  // proud of itself
  m.cue = '';
  pose(surf, c, -0.2);
  c.model.animate(time * 2 + c.phase, 0);
  if (m.t <= 0) enter(m, 'calm', 0);
  return true;
}

// ------------------------------------------------------------------ moonmoth: it follows light

/** How high it keeps after having followed 0, 1, 2 and 3 lamps. */
const MOTH_UP = [8.5, 5.4, 2.6, -0.1];
/** It sees a lamp from this far. */
export const MOTH_SEES = 16;

function light(surf: Surface, c: Creature, m: Mind, dt: number, time: number, near: number, sense: Sense): void {
  const g = surf.globe;
  // the jetpack frightens it back up to the treetops
  if (sense.noise >= 3 && near < 9 && m.state !== 'scared') {
    enter(m, 'scared', 4);
    m.n = 0;
    m.last = -1;
    surf.sound('perk', near);
  }
  if (m.state === 'scared') {
    if (m.t <= 0) enter(m, 'calm', 2);
  }
  let lamp = -1;
  if (m.state !== 'scared') {
    // the lamp lit last, of those it can see
    let best = 0;
    surf.lamps.forEach((l, i) => {
      if (l.t > best && g.arc(l.d, c.dir) < MOTH_SEES) {
        best = l.t;
        lamp = i;
      }
    });
  }
  m.cue = m.state === 'scared' ? '!' : '';
  if (lamp >= 0) {
    const l = surf.lamps[lamp];
    const d = g.arc(l.d, c.dir);
    if (d < 2.6 && lamp !== m.last) {
      m.last = lamp;
      m.n = Math.min(3, m.n + 1);
      surf.sound(m.n >= 3 ? 'mothLow' : 'moth', near);
    }
    m.t = 5;
    if (d > 1.8) {
      g.towards(c.dir, l.d, _t);
      c.fwd.lerp(_t, Math.min(1, dt * 4));
      g.towards(c.dir, c.fwd, c.fwd);
      g.step(c.dir, c.fwd, Math.min(3.4, d) * dt, _d);
    } else {
      // round and round the light
      g.towards(c.dir, l.d, _t);
      _d.crossVectors(c.dir, _t).normalize();
      c.fwd.lerp(_d, Math.min(1, dt * 4));
      g.towards(c.dir, c.fwd, c.fwd);
      g.step(c.dir, c.fwd, 1.2 * dt, _d);
    }
    if (surf.allowed(c, _d)) c.dir.copy(_d);
  } else {
    if (m.t <= 0 && m.n > 0) {
      // the light has gone: up again, one step at a time
      m.n--;
      m.t = 2.5;
      if (m.n === 0) m.last = -1;
    }
    // drifts about over its own patch
    m.a += dt * 0.12;
    g.towards(c.home, _t.set(Math.cos(m.a), 0.3, Math.sin(m.a)), _t);
    g.step(c.home, _t, 4, _d);
    if (g.arc(c.dir, _d) > 0.5) {
      g.towards(c.dir, _d, _t);
      c.fwd.lerp(_t, Math.min(1, dt * 2));
      g.towards(c.dir, c.fwd, c.fwd);
      g.step(c.dir, c.fwd, (m.state === 'scared' ? 4 : 1.2) * dt, _d);
      if (surf.allowed(c, _d)) c.dir.copy(_d);
    }
  }
  const want = MOTH_UP[m.state === 'scared' ? 0 : m.n] + (m.state === 'scared' ? 3 : 0);
  m.up += (want - m.up) * Math.min(1, dt * (m.state === 'scared' ? 3 : 1.3));
  m.open = m.n >= 3 && m.state !== 'scared';
  c.moving = 1;
  pose(surf, c);
  c.model.animate(time + c.phase, 1);
}
