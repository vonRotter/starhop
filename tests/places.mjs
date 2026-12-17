// Places: every planet has landmarks to walk to. Checks discovery, echo stones (story and
// cache), the jetpack hint on high stones, Bloom's bounce caps, Frost's warm spring refilling
// air, the log, and the nebula paint for hearing every stone. Fails on any console error.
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
/** Waits (in real time) until the condition holds; software rendering can be slow. */
async function until(cond, max = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await cond()) return true;
    await page.waitForTimeout(100);
  }
  return false;
}
/** Presses a key and holds it across a few frames. */
async function press(key) {
  await page.keyboard.down(key);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.keyboard.up(key);
}
const prompt = () => page.$eval('#prompt', (e) => e.textContent ?? '');

await page.goto(`${BASE}?profile=placestest&name=Ada&lang=en`);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#t-new');
await until(async () => (await info()).mode === 'foot', 20000);

step('Pebble: places around the pad');
let pl = await sh('places');
check(pl.here.length === 5, 'Pebble has five places', pl.here.join(', '));
const angles = pl.centres.map((c) => Math.atan2(c.z, c.x)).sort((a, b) => a - b);
const gaps = angles.map((a, i) => (i ? a - angles[i - 1] : a + Math.PI * 2 - angles[angles.length - 1]));
check(Math.max(...gaps) < Math.PI * 0.8, 'they lie in every direction, no big empty side', gaps.map((g) => Math.round((g * 180) / Math.PI)).join('°, ') + '°');

const star = pl.centres.find((c) => c.id === 'stargazer');
await sh('goTo', star.x, star.z + 9);
check(await until(async () => (await sh('places')).seen.includes('stargazer')), 'walking up to the dome finds it');
const crystals = (await info()).inv.crystal;
await sh('goNear', 'place:stargazer');
check(await until(async () => (await prompt()).includes('Listen')), 'the echo stone offers to listen', await prompt());
await press('e');
check(await until(async () => (await sh('places')).heard.includes('stargazer')), 'listening is remembered');
check((await info()).inv.crystal === crystals + 2, 'the stone gives its cache', `${crystals} -> ${(await info()).inv.crystal}`);
await page.screenshot({ path: `${SHOTS}places-01-echo.png` });
await press('e');
await page.waitForTimeout(400);
check((await info()).inv.crystal === crystals + 2, 'listening again gives nothing more');

step('a high stone asks for the jetpack');
const spire = pl.centres.find((c) => c.id === 'spire');
await sh('goTo', spire.x + 3, spire.z);
check(await until(async () => (await prompt()).toLowerCase().includes('jetpack')), 'below the spire: you need a jetpack', await prompt());

step('the log lists places');
await page.keyboard.press('j');
await page.waitForTimeout(600);
await page.click('#log .tabs button[data-tab="finds"]');
await page.waitForTimeout(600);
const logText = await page.$eval('#log-body', (e) => e.textContent ?? '');
check(logText.includes('Stargazer Dome') && logText.includes('counted stars'), 'the discoveries page has the place and its story');
await page.screenshot({ path: `${SHOTS}places-02-log.png` });
await page.keyboard.press('j');
await page.waitForTimeout(400);

step('Bloom: bounce caps');
await sh('visit', 'bloom');
await until(async () => (await info()).where === 'bloom' && (await info()).mode === 'foot', 20000);
pl = await sh('places');
check(pl.pads.length >= 4, 'Bounce Meadow has springy caps', `${pl.pads.length}`);
const pad = pl.pads[0];
await sh('goTo', pad.x, pad.z);
check(await until(async () => (await info()).py > pad.top + 5, 6000), 'standing on a cap throws you high', `top ${pad.top.toFixed(1)}, now ${(await info()).py.toFixed(1)}`);

step('Frost: the warm spring refills air');
await sh('visit', 'frost');
await until(async () => (await info()).where === 'frost' && (await info()).mode === 'foot', 20000);
pl = await sh('places');
const spring = pl.centres.find((c) => c.id === 'hotspring');
await sh('goTo', spring.x + 3, spring.z);
await sh('setAir', 0.3);
check(await until(async () => (await info()).air > 0.6, 8000), 'air fills up in the spring', `${(await info()).air}`);
await page.screenshot({ path: `${SHOTS}places-03-spring.png` });
step('every echo stone heard: nebula paint');
const all = ['stargazer', 'glowhollow', 'meteor', 'lander', 'spire', 'greattree', 'bouncemeadow', 'singingring', 'pond', 'giant', 'tunnel', 'needle', 'sandship', 'oasis', 'sunstones', 'glassfield', 'nursery'];
await sh('set', 'echoes', all);
await sh('goNear', 'place:hotspring');
await until(async () => (await prompt()).includes('Listen'));
await press('e');
check(await until(async () => (await sh('places')).paints.includes('nebula')), 'the last stone unlocks the nebula paint');

console.log(errors.length ? `\n${errors.length} console problem(s):\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
