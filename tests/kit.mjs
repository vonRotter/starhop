// Shared by the challenge tests: starting the game, checks, and simulated players.
//
// A simulated player is a small policy ("walk to it, stop when its head is up") that sees the game
// late and makes slips. The numbers below are ASSUMPTIONS chosen for these tests, not measurements
// of children or of anyone else:
//   practised: sees things 0.25 s late (give or take 0.05 s), and is up to 0.05 s off when timing a press
//   newcomer:  sees things 0.60 s late (give or take 0.20 s), one time in eight 0.4 s later still, and
//              is up to 0.15 s off when timing a press
// In the air they steer for a spot a little off the one they want (0.4 m, or 1.8 m).
// Both can foresee steady movement (something coming round at an even speed), as people do.
// The game runs its own steps without drawing (`__sh.sim`), so a minute of play takes a second or two.
import { chromium } from 'playwright';
import { chromePath, driverNote } from './chrome.mjs';
import { mkdirSync } from 'node:fs';

const BASE = process.env.URL ?? 'http://localhost:4173/';
export const SHOTS = new URL('./shots/', import.meta.url).pathname;

export async function start(profile, { save = null, quality = 'low', viewport = { width: 960, height: 540 } } = {}) {
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: chromePath(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !driverNote(m.text())) errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  let failed = 0;
  const kit = {
    browser,
    page,
    sh: (fn, ...args) => page.evaluate(([f, a]) => window.__sh[f](...a), [fn, args]),
    info: () => page.evaluate(() => window.__sh.info()),
    step: (msg) => console.log(`• ${msg}`),
    note: (msg) => console.log(`     ${msg}`),
    check: (ok, what, detail = '') => {
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail !== '' ? `  (${detail})` : ''}`);
      if (!ok) failed++;
      return ok;
    },
    shot: (name) => page.screenshot({ path: `${SHOTS}${name}.png` }),
    saved: () => page.evaluate((p) => JSON.parse(localStorage.getItem(`p.${p}.starhop.save`)), profile),
    /** Loads the game with this save (or none) and goes to the title. */
    async load(state) {
      await page.evaluate(([p, st, q]) => {
        localStorage.clear();
        localStorage.setItem(`p.${p}.starhop.quality`, q);
        if (st) localStorage.setItem(`p.${p}.starhop.save`, JSON.stringify(st));
        // (this page is thrown away now: its own save every five seconds must not come in between)
        Storage.prototype.setItem = () => {};
      }, [profile, state, quality]);
      await kit.reload();
    },
    async reload() {
      await page.reload();
      await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
      await page.evaluate(inPage);
      await page.waitForTimeout(500);
    },
    async play(which = '#t-continue') {
      await page.click(which);
      await page.waitForFunction(() => window.__sh.info().mode !== 'title', null, { timeout: 60000 });
    },
    async done() {
      console.log(errors.length ? `\n${errors.length} console problem(s):\n${errors.join('\n')}` : '\nno console errors');
      await browser.close();
      process.exit(failed || errors.length ? 1 : 0);
    },
  };
  await page.goto(`${BASE}?profile=${profile}&name=Ada&lang=en`);
  await kit.load(save);
  return kit;
}

/** Runs in the page: the simulated player. */
function inPage() {
  const sh = window.__sh;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  window.__seed = (n) => (seed = n);
  window.__rnd = rnd;
  const KIND = { practised: { late: 0.25, vary: 0.05, slip: 0 }, newcomer: { late: 0.6, vary: 0.2, slip: 0.125 }, none: { late: 0, vary: 0, slip: 0 } };
  /**
   * Plays for up to `secs` of game time. see() is what the player looks at; act(seen, me, t) says
   * what to do about it. `seen` is late by the player's reaction time; `me` (the player's own body)
   * is not. Stops when stop() is true. Returns the seconds it took, or null if time ran out.
   */
  /** How far off a timed press is this time (seconds, early or late). */
  window.__off = (kind) => (rnd() * 2 - 1) * (kind === 'newcomer' ? 0.15 : kind === 'practised' ? 0.05 : 0);
  /** The spot they really steer for when they aim at p: up to 0.4 m off, or 1.8 m for a newcomer. */
  window.__aim = (kind, p) => p.map((x) => x + ((rnd() * 2 - 1) * (kind === 'newcomer' ? 1.8 : kind === 'practised' ? 0.4 : 0)) / Math.sqrt(3));
  window.__human = (kind, secs, see, act, stop) => {
    const k = KIND[kind];
    const log = [];
    let late = k.late;
    let redraw = 0;
    let now = 0;
    sh.bot((t) => {
      log.push([t, see()]);
      if (t > redraw) {
        // the reaction time changes a little every second
        redraw = t + 1;
        late = k.late + (rnd() * 2 - 1) * k.vary + (rnd() < k.slip ? 0.4 : 0);
      }
      while (log.length > 1 && log[1][0] <= t - late) log.shift();
      now += 1 / 60;
      return act(log[0][1], sh.me(), now);
    });
    const ran = sh.sim(secs, stop);
    const ok = !stop || stop();
    sh.bot(null);
    return ok ? ran : null;
  };
}
