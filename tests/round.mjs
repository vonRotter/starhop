// Round planets: walking straight on takes you all the way round and back to where you started;
// small planets pull less (you jump higher); every creature and plant stays in the lands it lives
// in; Bloom's moss cave can be walked into, has a floor under the hill and a ceiling over you, and
// its driplings live in it and can be scanned there. Fails on any console error.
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
/** Waits until `secs` of game time have gone by (software rendering can be slow). */
async function gameWait(secs, max = 60000) {
  const t0 = (await info()).t;
  const r0 = Date.now();
  while ((await info()).t - t0 < secs && Date.now() - r0 < max) await page.waitForTimeout(100);
}
/** The highest the astronaut gets (above where they stood) in `secs` of game time with Space held. */
async function jumpHeight(secs = 2.5) {
  const y0 = (await info()).py;
  await page.keyboard.down('Space');
  const top = await page.evaluate(
    (s) =>
      new Promise((done) => {
        const t0 = window.__sh.info().t;
        let top = -Infinity;
        const tick = () => {
          const i = window.__sh.info();
          top = Math.max(top, i.py);
          if (i.t - t0 < s) requestAnimationFrame(tick);
          else done(top);
        };
        tick();
      }),
    secs,
  );
  await page.keyboard.up('Space');
  return top - y0;
}

await page.goto(`${BASE}?profile=roundtest&name=Ada&lang=en`);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#t-new');
const t0 = Date.now();
while ((await info()).mode !== 'foot' && Date.now() - t0 < 20000) await page.waitForTimeout(100);

step('Pebble: walk straight on and come back round');
await sh('goTo', 12, 0, 30, 0);
await sh('setSpeed', 4);
const start = (await info()).pos;
await page.keyboard.down('KeyW');
await page.keyboard.down('ShiftLeft');
let far = 0;
let back = null;
const r0 = Date.now();
while (Date.now() - r0 < 240000) {
  await page.waitForTimeout(200);
  const [x, , z] = (await info()).pos;
  far = Math.max(far, Math.hypot(x, z));
  // came round from the other side: back by the pad, on the line it set out along
  if (far > 150 && Math.abs(x) < 40) {
    back = [x, z];
    break;
  }
}
await page.keyboard.up('ShiftLeft');
await page.keyboard.up('KeyW');
await sh('setSpeed', 1);
check(far > 150, 'walked out to the far side of the planet', `${Math.round(far)} m from the pad`);
check(!!back && Math.abs(back[1]) < 8, 'and came back past the start without turning', back ? `start ${start[0]}, ${start[2]}; back at ${back[0]}, ${back[1]}` : 'never came back');
await page.screenshot({ path: `${SHOTS}round-walk-back.png` });

step('small planets pull less');
const jumps = {};
for (const id of ['pebble', 'dune']) {
  if (id !== 'pebble') await sh('visit', id);
  await gameWait(1);
  await sh('goTo', 14, 6);
  await gameWait(0.6);
  jumps[id] = await jumpHeight();
  await gameWait(1.5);
}
check(jumps.pebble > jumps.dune * 1.3, 'you jump higher on little Pebble than on big Dune', `Pebble ${jumps.pebble.toFixed(2)} m, Dune ${jumps.dune.toFixed(2)} m`);

step('creatures and plants stay in their own lands');
for (const id of ['pebble', 'bloom', 'frost', 'dune']) {
  await sh('visit', id);
  await sh('setSpeed', 4);
  await gameWait(12);
  await sh('setSpeed', 1);
  const w = await sh('wildlife');
  const out = w.filter((c) => !c.ok);
  const lands = new Set(w.map((c) => c.biome));
  check(out.length === 0, `${id}: every one is in a land it lives in`, out.length ? out.map((c) => `${c.species} in ${c.biome}`).join(', ') : `${w.length} in ${[...lands].join(', ')}`);
}

step('Bloom: the moss cave');
await sh('visit', 'bloom');
await gameWait(1);
await sh('goCave', -0.8);
await gameWait(0.5);
let cv = await sh('cave');
check(cv && !cv.inCave, 'the ravine is outside');
await page.keyboard.down('KeyW');
const w0 = Date.now();
while (!(await sh('cave')).inCave && Date.now() - w0 < 40000) await page.waitForTimeout(150);
await page.keyboard.up('KeyW');
check((await sh('cave')).inCave, 'walking down the ravine takes you in');
check((await info()).biome === 'cave', 'and it counts as its own land');
await sh('goCave', 0.45);
await gameWait(1);
cv = await sh('cave');
check(cv.inCave && cv.alt < cv.ground - 4, 'deep in, the floor is well under the hill', `floor ${cv.alt.toFixed(1)}, hill ${cv.ground.toFixed(1)}`);
check(cv.ceil != null && cv.ceil > cv.alt + 2, 'with a ceiling over your head', `ceiling ${cv.ceil?.toFixed(1)}`);
// with the jetpack, holding jump would go well past the roof: the roof stops you
await sh('set', 'jetpack', true);
const jh = await jumpHeight(2.5);
const top = cv.alt + jh;
cv = await sh('cave');
check(top > cv.ceil - 3 && top < cv.ceil && cv.inCave, 'the jetpack takes you up to the roof, and not through it', `up ${jh.toFixed(1)} m to ${top.toFixed(1)}, roof ${cv.ceil.toFixed(1)}`);
await sh('set', 'jetpack', false);
await gameWait(1.5);
const drips = (await sh('wildlife')).filter((c) => c.species === 'dripling');
check(drips.length > 0 && drips.every((c) => c.biome === 'cave' && c.alt < c.ground - 3), 'driplings live in the cave', `${drips.length}`);
check(await sh('goNear', 'dripling'), 'a dripling can be walked up to');
check((await sh('cave')).inCave, 'and that is inside the cave');
await page.keyboard.down('KeyF');
const s0 = Date.now();
while (!(await info()).finds.includes('dripling') && Date.now() - s0 < 20000) await page.waitForTimeout(150);
await page.keyboard.up('KeyF');
check((await info()).finds.includes('dripling'), 'and scanned there');
await page.screenshot({ path: `${SHOTS}round-cave.png` });

console.log(errors.length ? `\nconsole errors:\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
if (failed || errors.length) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
