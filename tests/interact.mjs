// Things to use in places (E / pad X): the Stargazer Dome's telescope (look at Dune in its
// storm, Bloom and a comet; step back with E, Esc or B), Pip's old lander (it hops), the Sleeping
// Giant's ice (knock: it snores; every third knock an eye opens) and the Sun Stones' disc (a beam
// and a marker show the way to the Glass Field). Fails on any console error.
// Run against `npx vite preview --port 4173` (URL env to override).
import { chromium } from 'playwright';
import { chromePath, driverNote } from './chrome.mjs';
import { mkdirSync } from 'node:fs';

const BASE = process.env.URL ?? 'http://localhost:4173/';
const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({
  executablePath: chromePath(),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
// a fake gamepad the test can drive (standard mapping)
await page.addInitScript(() => {
  const pad = { id: 'test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  window.__pad = pad;
  window.__padOn = false;
  navigator.getGamepads = () => (window.__padOn ? [pad] : []);
});
const errors = [];
page.on('console', (m) => {
  if ((m.type() === 'error' || m.type() === 'warning') && !driverNote(m.text())) errors.push(`${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

const info = () => page.evaluate(() => window.__sh.info());
const sh = (fn, ...args) => page.evaluate(([f, a]) => window.__sh[f](...a), [fn, args]);
const step = (msg) => console.log(`• ${msg}`);
let failed = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
async function until(cond, max = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await cond()) return true;
    await page.waitForTimeout(100);
  }
  return false;
}
/** Waits until `secs` of game time have gone by (software rendering can be slow). */
async function gameWait(secs, max = 60000) {
  const t0 = (await info()).t;
  const r0 = Date.now();
  while ((await info()).t - t0 < secs && Date.now() - r0 < max) await page.waitForTimeout(100);
}
/** Presses a key and holds it across a few frames. */
async function press(key) {
  await page.keyboard.down(key);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.keyboard.up(key);
}
const prompt = () => page.$eval('#prompt', (e) => e.textContent ?? '');
const use = async (place) => (await sh('uses')).find((u) => u.place === place);
const visible = (sel) => page.$eval(sel, (e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
/** The highest a value from the page gets over `secs` of game time (sampled every frame). */
const peak = (expr, secs) =>
  page.evaluate(
    ([e, s]) =>
      new Promise((done) => {
        const f = new Function(`return (${e})`);
        const t0 = window.__sh.info().t;
        let top = -Infinity;
        const tick = () => {
          top = Math.max(top, Number(f()));
          if (window.__sh.info().t - t0 < s) requestAnimationFrame(tick);
          else done(top);
        };
        tick();
      }),
    [expr, secs],
  );
async function visit(id) {
  await sh('visit', id);
  await until(async () => (await info()).where === id && (await info()).mode === 'foot', 20000);
}

await page.goto(`${BASE}?profile=interacttest&name=Ada&lang=en`);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#t-new');
await until(async () => (await info()).mode === 'foot', 20000);

step('Pebble: the Stargazer Dome telescope');
check(await sh('goNear', 'use:stargazer'), 'stand at the dome door');
check(await until(async () => (await prompt()).includes('telescope')), 'the door offers the telescope', await prompt());
const before = (await info()).pos;
await press('e');
check(await until(async () => (await info()).scope === 'dune'), 'E looks through it, at Dune first');
check(await visible('#scope'), 'the eyepiece shows');
check(!(await visible('#tracker')) && !(await visible('#prompt')), 'the ground HUD is out of the way');
await gameWait(3);
let v = await sh('scopeView');
check(v.off < 3 && v.fov < 25, 'the view turns to Dune and zooms in', JSON.stringify(v));
check(/Dune/.test(v.caption) && /storm/.test(v.caption), 'a caption says what you see', v.caption);
await page.screenshot({ path: `${SHOTS}interact-01-scope-dune.png` });
await page.keyboard.down('KeyW');
await gameWait(0.8);
await page.keyboard.up('KeyW');
const still = (await info()).pos;
check(Math.hypot(still[0] - before[0], still[2] - before[2]) < 1, 'walking keys do not move the astronaut while looking', `${before} -> ${still}`);
await press('d');
check(await until(async () => (await info()).scope === 'bloom'), 'D turns to the next sight: Bloom');
await gameWait(3);
v = await sh('scopeView');
check(v.off < 3 && /Bloom/.test(v.caption), 'Bloom in the middle, with its caption', JSON.stringify(v));
await page.screenshot({ path: `${SHOTS}interact-02-scope-bloom.png` });
await press('ArrowRight');
check(await until(async () => (await info()).scope === 'comet'), 'the arrow key turns to the comet');
await gameWait(3.5);
v = await sh('scopeView');
check(v.off < 4 && /comet/.test(v.caption), 'the comet in view', JSON.stringify(v));
await page.screenshot({ path: `${SHOTS}interact-03-scope-comet.png` });
await press('ArrowRight');
check(await until(async () => (await info()).scope === 'stars'), 'then to the giant drawn in stars');
await press('ArrowRight');
check(await until(async () => (await info()).scope === 'dune'), 'and round again to Dune');
await press('ArrowLeft');
check(await until(async () => (await info()).scope === 'stars'), 'left goes back');
await press('Escape');
check(await until(async () => (await info()).scope === null), 'Esc steps back out');
let i = await info();
check(i.overlay === null && !(await visible('#scope')), 'without opening the pause menu, and the eyepiece is gone', `overlay ${i.overlay}`);
check(await until(async () => (await prompt()).includes('telescope')), 'back at the door with the prompt');
await page.screenshot({ path: `${SHOTS}interact-04-scope-back.png` });
await press('e');
check(await until(async () => (await info()).scope === 'dune'), 'look again');
await press('e');
check(await until(async () => (await info()).scope === null), 'E steps back out too');
/** Holds a pad button until the condition is true (a short tap can fall between slow frames). */
async function padHold(b, cond) {
  await page.evaluate((k) => { window.__pad.buttons[k].pressed = true; }, b);
  const ok = await until(cond, 15000);
  await page.evaluate((k) => { window.__pad.buttons[k].pressed = false; }, b);
  await gameWait(0.2);
  return ok;
}
await page.evaluate(() => { window.__padOn = true; });
check(await padHold(2, async () => (await info()).scope === 'dune'), 'pad X looks through it');
check(await page.$eval('#scope-keys', (e) => e.textContent ?? '').then((x) => x.includes('LS')), 'the eyepiece shows pad buttons');
check(await padHold(1, async () => (await info()).scope === null), 'pad B steps back out');
i = await info();
check(i.overlay === null && i.mode === 'foot' && !i.autopilot, 'and nothing else happens', `overlay ${i.overlay}, mode ${i.mode}`);
await page.evaluate(() => { window.__padOn = false; });

step("Pebble: Pip's first lander");
check(await sh('goNear', 'use:lander'), 'stand by the lander');
check(await until(async () => (await prompt()).includes('old button')), 'it offers its old button', await prompt());
await press('e');
check(await until(async () => (await use('lander')).busy), 'pressing it starts the lander');
const hop = await peak("window.__sh.uses().find((u) => u.place === 'lander').lift", 2.6);
check(hop > 0.6 && hop < 2, 'it hops up off the ground', `${hop} m`);
check(await until(async () => !(await use('lander')).busy), 'and settles again');
check((await use('lander')).lift === 0, 'back where it stood', `${(await use('lander')).lift}`);
await page.screenshot({ path: `${SHOTS}interact-05-lander.png` });

step('Frost: knock on the Sleeping Giant');
await visit('frost');
check(await sh('goNear', 'use:giant'), 'stand at the ice in front of its face');
check(await until(async () => (await prompt()).includes('Knock')), 'the ice offers a knock', await prompt());
let eyeSeen = false;
for (let k = 1; k <= 3; k++) {
  await sh('setAir', 1);
  await press('e');
  check(await until(async () => (await use('giant')).count === k), `knock ${k}`);
  if (k === 1) {
    // a second knock while it snores is not counted
    await press('e');
    await gameWait(0.3);
    check((await use('giant')).count === 1, 'one knock at a time');
    check(await until(async () => /SNO/.test(await page.$eval('#toast', (e) => e.textContent ?? ''))), 'it snores');
    await page.screenshot({ path: `${SHOTS}interact-06-giant-snore.png` });
  }
  if (k === 3) {
    eyeSeen = (await peak("window.__sh.uses().find((u) => u.place === 'giant').eye ? 1 : 0", 2.6)) === 1;
  }
  // (after the third the eye now stays open for seven seconds of game time: longer on a slow computer)
  check(await until(async () => !(await use('giant')).busy, 60000), `the snore ${k} ends`);
}
check(eyeSeen, 'on the third knock an eye opens for a moment');
check(!(await use('giant')).eye, 'and shuts again');

step('Dune: turn the sun disc');
await visit('dune');
// find the place first, so its "new place" toast is over before the disc's own
await sh('goPlace', 'sunstones', 0, 10);
check(await until(async () => (await sh('places')).seen.includes('sunstones')), 'found the Sun Stones');
await gameWait(3.5);
check(await sh('goNear', 'use:sunstones'), 'stand by the altar');
check(await until(async () => (await prompt()).includes('sun disc')), 'the altar offers the sun disc', await prompt());
await sh('setAir', 1);
await press('e');
check(await until(async () => (await use('sunstones')).beam, 15000), 'a beam of light shines out');
const marks = await sh('markers');
const glass = marks.find((m) => m.label === '🔮');
check(!!glass && glass.dist > 100, 'and a marker shows the way to the Glass Field', JSON.stringify(glass));
check(/Glass Field/.test(await page.$eval('#toast', (e) => e.textContent ?? '')), 'the toast names it', await page.$eval('#toast', (e) => e.textContent ?? ''));
const u = await use('sunstones');
const [fx, , fz] = u.beamFrom;
const [ax, , az] = u.beamAt;
const dx = ax - fx, dz = az - fz, L = Math.hypot(dx, dz);
await sh('goTo', fx + dx * 0.5 - (dz / L) * 30 - (dx / L) * 10, fz + dz * 0.5 + (dx / L) * 30 - (dz / L) * 10, fx + dx * 0.5, fz + dz * 0.5);
await sh('look', 0, -0.1);
await gameWait(0.3);
await page.screenshot({ path: `${SHOTS}interact-07-sundisc.png` });

console.log(errors.length ? `\n${errors.length} console problem(s):\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
