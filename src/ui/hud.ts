import * as THREE from 'three';
import { t } from '../core/i18n';
import { NPC_HOME, QUESTS, allDone, currentQuest, objectivesOf, questReady, type GameState, type NpcId } from '../game/state';
import type { ResourceId } from '../game/planets';

const $ = (id: string): HTMLElement => document.getElementById(id)!;

export const RES_ICON: Record<ResourceId, string> = { crystal: '💎', ice: '🧊', fruit: '⭐' };

export type Device = 'keyboard' | 'gamepad';

/** A key cap for the keyboard, or a coloured face button for the gamepad. */
export interface Cue {
  html: string;
  tone: 'say' | 'go' | 'warn';
  left?: number;
}

export function keyCap(kb: string, pad: string, device: Device): string {
  if (device === 'gamepad') {
    const cls = ['A', 'B', 'X', 'Y'].includes(pad) ? `pad ${pad}` : 'pad';
    return `<span class="key ${cls}">${pad}</span>`;
  }
  return `<span class="key">${kb}</span>`;
}

export interface Marker {
  pos: THREE.Vector3;
  label: string;
  sub?: string;
  color: string;
  target?: boolean;
  /** Round the far side of the planet: drawn faintly on the horizon (pos is then that point). */
  over?: boolean;
  /** Where the marked thing really is, when it is drawn somewhere else. */
  at?: THREE.Vector3;
}

const _v = new THREE.Vector3();

export class Hud {
  private readonly root = $('hud');
  private readonly markersEl = $('markers');
  private readonly markerPool: HTMLDivElement[] = [];
  /** When the toast goes away (performance.now() ms; 0 = no toast showing). */
  private toastUntil = 0;
  private lastInv = '';
  private lastTracker = '';
  private lastControls = '';

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
  }

  toast(text: string, secs = 2.5): void {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('on');
    el.classList.toggle('long', text.length > 48);
    // a narrow window with two quests in the box up on the right: under the box instead of across it
    el.style.top = '';
    const box = $('tracker').getBoundingClientRect();
    const own = el.getBoundingClientRect();
    if (box.height > 0 && own.right > box.left - 8 && own.top < box.bottom + 6) el.style.top = `${Math.round(box.bottom - this.root.getBoundingClientRect().top + 10)}px`;
    // real time, so a slow computer does not keep it on screen for longer
    this.toastUntil = performance.now() + secs * 1000;
  }

  /** Takes the toast away once its time is up (real time only: counting game time as well left it up for good when the two disagreed). */
  update(_dt: number): void {
    if (this.toastUntil > 0 && performance.now() >= this.toastUntil) {
      this.toastUntil = 0;
      $('toast').classList.remove('on');
    }
  }

  /** The toast's text while it shows, else null (for tests). */
  toastText(): string | null {
    const el = $('toast');
    return el.classList.contains('on') ? el.textContent : null;
  }

  inventory(s: GameState, bump?: ResourceId): void {
    const key = JSON.stringify(s.inv);
    if (key === this.lastInv && !bump) return;
    this.lastInv = key;
    $('inv').innerHTML = (Object.keys(RES_ICON) as ResourceId[])
      .map((r) => `<div class="pill${bump === r ? ' bump' : ''}" title="${t(r)}">${RES_ICON[r]} ${s.inv[r]}</div>`)
      .join('');
  }

  tracker(s: GameState): void {
    let html = '';
    const npcs = Object.keys(QUESTS) as NpcId[];
    for (const npc of npcs) {
      const q = currentQuest(s, npc);
      if (!q || !s.npc[npc].acc) continue;
      html += `<h4>${t(q.title)}</h4>`;
      // the work happens on another planet: say how to get there first
      if (q.planet !== 'pebble' && s.where !== q.planet && !questReady(s, npc)) html += `<div class="obj go">🚀 ${t('oFlyTo', { p: t(q.planet) })}</div>`;
      for (const o of objectivesOf(s, q)) {
        const done = o.have >= o.need;
        html += `<div class="obj${done ? ' done' : ''}">${o.icon} ${t(o.label)} ${o.need > 1 ? `${o.have}/${o.need}` : ''} ${done ? '✓' : ''}</div>`;
      }
      if (questReady(s, npc)) html += `<div class="obj ready">💬 ${npc === 'pip' ? t('oReturn') : `${t('boltName')} · ${t(NPC_HOME.bolt)}`}</div>`;
    }
    if (!html) {
      // nothing accepted: point at whoever has a job
      if (currentQuest(s, 'pip')) html = `<h4>${t('questNew')}</h4><div class="obj">💬 ${t('talkToPip')}</div>`;
      else if (currentQuest(s, 'bolt') && s.visited.includes('bloom')) html = `<h4>${t('questNew')}</h4><div class="obj">💬 ${t('talkToBolt')}</div>`;
      else if (allDone(s) && !s.ended) html = `<h4>${t('feastTitle')}</h4>${s.where !== 'pebble' ? `<div class="obj go">🚀 ${t('oFlyTo', { p: t('pebble') })}</div>` : ''}<div class="obj">🏮 ${t('feastGo')}</div>`;
      else if (!currentQuest(s, 'bolt')) html = `<h4>★</h4><div class="obj">${t('allQuestsDone')}</div>`;
      else html = `<h4>${t('questNew')}</h4><div class="obj">💬 ${t('talkToBolt')}</div>`;
    }
    if (html === this.lastTracker) return;
    this.lastTracker = html;
    $('tracker').innerHTML = html;
  }

  /** The air meter on hostile planets (null hides it). */
  air(frac: number | null): void {
    const el = $('air');
    el.classList.toggle('on', frac !== null);
    if (frac === null) return;
    el.classList.toggle('low', frac < 0.3);
    $('air-fill').style.width = `${Math.round(frac * 100)}%`;
    $('air-l').textContent = `🫧 ${t('air')}`;
  }

  /** Race clock and ring count (null hides it). */
  race(text: string | null): void {
    const el = $('race');
    el.classList.toggle('on', !!text);
    if (text && el.innerHTML !== text) el.innerHTML = text;
  }

  /** What to do right now (null hides it): `tone` colours it, and `left` (1 to 0) is how much of the time for it remains. */
  cue(c: Cue | null): void {
    const el = $('cue');
    el.className = c ? `on ${c.tone}` : '';
    if (!c) return;
    if (this.lastCue !== c.html) {
      this.lastCue = c.html;
      el.innerHTML = `${c.html}<i></i>`;
    }
    (el.lastElementChild as HTMLElement).style.width = `${Math.round(Math.max(0, Math.min(1, c.left ?? 0)) * 100)}%`;
  }
  private lastCue = '';

  /** A small status pill under the tracker (shelter, slippery ice). */
  status(text: string | null): void {
    const el = $('status');
    el.classList.toggle('on', !!text);
    // a leading "!" marks a warning
    const warn = !!text && text.startsWith('!');
    el.classList.toggle('warn', warn);
    const shown = warn ? text!.slice(1) : text;
    if (shown && el.textContent !== shown) el.textContent = shown;
  }

  private flying = false;

  flight(on: boolean, speed = 0, boost = 0, alt: number | null = null, target = '', auto = false): void {
    $('flight').classList.toggle('on', on);
    this.flying = on;
    if (!on) return;
    $('fl-speed-l').textContent = t('speed');
    $('fl-boost-l').textContent = t('boost');
    $('fl-alt-l').textContent = t('height');
    $('fl-speed').style.width = `${Math.round(speed * 100)}%`;
    $('fl-boost').style.width = `${Math.round(boost * 100)}%`;
    $('fl-alt-row').style.display = alt === null ? 'none' : 'flex';
    if (alt !== null) $('fl-alt').textContent = `${Math.round(alt)} m`;
    $('fl-target').innerHTML = target;
    $('fl-auto').textContent = auto ? `▶ ${t('autopilotOn')}` : '';
  }

  jet(on: boolean, fuel = 1): void {
    $('jet').classList.toggle('on', on);
    if (on) $('jet-fuel').style.width = `${Math.round(fuel * 100)}%`;
  }

  /** The action prompt; `top` puts it under the toast (in flight, so it never hides the pad marker). */
  prompt(html: string | null, top = false): void {
    const el = $('prompt');
    el.classList.toggle('on', !!html);
    el.classList.toggle('top', top);
    if (html && el.innerHTML !== html) el.innerHTML = html;
  }

  controls(rows: [string, string][]): void {
    const html = rows.map(([k, l]) => `<div>${k} ${l}</div>`).join('');
    if (html === this.lastControls) return;
    this.lastControls = html;
    $('controls').innerHTML = html;
    this.controlsAt = null;
  }

  /** Left and top edge of the list of keys (measured again when it or the window changes). */
  private controlsAt: { left: number; top: number; w: number; h: number } | null = null;

  reticle(on: boolean): void {
    $('reticle').classList.toggle('on', on);
  }

  scanRing(camera: THREE.Camera, pos: THREE.Vector3 | null, progress = 0, name = '', known = false): void {
    const el = $('scanring');
    if (!pos) {
      el.classList.remove('on');
      return;
    }
    _v.copy(pos).project(camera);
    if (_v.z > 1) {
      el.classList.remove('on');
      return;
    }
    el.classList.add('on');
    el.classList.toggle('known', known);
    el.style.left = `${((_v.x + 1) / 2) * window.innerWidth}px`;
    el.style.top = `${((1 - _v.y) / 2) * window.innerHeight}px`;
    (el.querySelector('.fg') as SVGCircleElement).style.strokeDashoffset = String(251.3 * (1 - progress));
    const n = el.querySelector('.name') as HTMLElement;
    if (n.textContent !== name) n.textContent = name;
  }

  markers(camera: THREE.PerspectiveCamera, list: Marker[]): void {
    while (this.markerPool.length < list.length) {
      const d = document.createElement('div');
      d.className = 'marker';
      d.innerHTML = '<div class="dot"></div><span></span><small></small>';
      this.markersEl.appendChild(d);
      this.markerPool.push(d);
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (!this.controlsAt || this.controlsAt.w !== w || this.controlsAt.h !== h) {
      const b = $('controls').getBoundingClientRect();
      // (not on screen just now: nothing to keep clear of, and measured again next time)
      this.controlsAt = b.width ? { left: b.left, top: b.top, w, h } : null;
    }
    const keys = this.controlsAt;
    for (let i = 0; i < this.markerPool.length; i++) {
      const el = this.markerPool[i];
      const m = list[i];
      if (!m) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'block';
      _v.copy(m.pos).applyMatrix4(camera.matrixWorldInverse);
      const behind = _v.z > 0;
      const viewX = _v.x;
      _v.applyMatrix4(camera.projectionMatrix);
      let x = (_v.x + 1) / 2;
      let y = (1 - _v.y) / 2;
      if (behind) {
        // behind the camera: to the left or right edge (never the bottom centre, where the
        // action prompt is and where it looked like a thing on the ground)
        x = viewX < 0 ? 0 : 1;
        y = Math.max(0.2, Math.min(0.7, 1 - y));
      }
      const off = behind || x < 0.04 || x > 0.96 || y < 0.06 || y > 0.94;
      if (off) {
        // clamp to the screen edge in the marker's direction
        let dx = x - 0.5;
        let dy = y - 0.5;
        if (behind && Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) dy = 0.5;
        const s = 0.44 / Math.max(Math.abs(dx), Math.abs(dy) * (w / h) * (h / w) * 1.0, 1e-4);
        dx *= s;
        dy *= s;
        // keep clear of the panels at the top and bottom of the screen
        x = 0.5 + Math.max(-0.45, Math.min(0.45, dx));
        y = 0.5 + Math.max(-0.36, Math.min(0.24, dy));
        // and beside the list of keys, not behind it
        if (keys && x * w > keys.left - 26 && y * h > keys.top - 30) x = (keys.left - 26) / w;
      }
      // where you are going is never hidden behind the speed panel at the bottom
      if (m.target && this.flying && y > 0.72 && Math.abs(x - 0.5) * w < 175) y = 0.72;
      el.className = `marker${m.target ? ' target' : ''}${off ? ' edge' : ''}${m.over ? ' over' : ''}`;
      el.dataset.x = String(Math.round(x * w));
      el.dataset.y = String(Math.round(y * h));
      el.style.left = `${x * w}px`;
      el.style.top = `${y * h}px`;
      (el.firstChild as HTMLElement).style.background = m.color;
      (el.children[1] as HTMLElement).textContent = m.label;
      (el.children[2] as HTMLElement).textContent = m.sub ?? '';
    }
  }
}
