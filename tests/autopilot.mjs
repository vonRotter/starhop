// The autopilot hands control back: Z turns it off (in the air and in space), steering by hand
// turns it off, and the message it shows goes away again within a couple of seconds (it used to
// stay up for good). Turning it off eases the throttle back to a calm cruise. Z or a firm push on
// the stick also stops the ship landing by itself. Fails on any console error.
// Run against `npx vite preview --port 4173` (URL env to override).
import { chromium } from 'playwright';
import { chromePath, driverNote } from './chrome.mjs';

const BASE = process.env.URL ?? 'http://localhost:4173/';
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
async function until(cond, max = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await cond(await info())) return true;
    await page.waitForTimeout(80);
  }
  return false;
}
/** Waits for `secs` of game time (a slow or busy computer runs the game slower than real time). */
async function gameWait(secs, max = 60000) {
  const t0 = (await info()).t;
  const r0 = Date.now();
  while ((await info()).t - t0 < secs && Date.now() - r0 < max) await page.waitForTimeout(80);
}
/** Presses a key and holds it across a few frames. */
async function press(key) {
  await page.keyboard.down(key);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.keyboard.up(key);
}
/** Real seconds until the toast has gone (Infinity if it stays past `max` ms). */
async function toastGone(max = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if ((await info()).toast === null) return (Date.now() - t0) / 1000;
    await page.waitForTimeout(80);
  }
  return Infinity;
}
/** Holds a key until the condition holds (or `max` ms). */
async function holdUntil(key, cond, max = 4000) {
  await page.keyboard.down(key);
  const ok = await until(cond, max);
  await page.keyboard.up(key);
  return ok;
}

await page.goto(`${BASE}?profile=autotest&name=Ada&lang=en`);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.click('#t-new');
await until((i) => i.mode === 'foot', 20000);
await sh('goNear', 'ship');
await press('KeyE');
check(await until((i) => i.mode === 'air', 20000), 'boarded and took off');
await until((i) => i.toast === null, 6000);
await gameWait(2.5); // past the 1.6 s take-off, when L is not read yet

let i;
let gone;

step('landing by itself can be stopped');
await press('KeyL');
check(await until((i) => i.autoLand), 'L starts setting down');
await press('KeyZ');
i = await info();
check(await until((i) => !i.autoLand && i.mode === 'air'), 'Z stops the landing, still flying', `${i.mode}`);
check(((await info()).toast ?? '').includes('Landing stopped'), 'and says so');
await page.waitForTimeout(600);
await press('KeyL');
check(await until((i) => i.autoLand), 'L again');
check(await holdUntil('ArrowUp', (i) => !i.autoLand), 'a firm pull on the stick stops it too');
i = await info();
check(i.mode === 'air' && !i.autopilot, 'and you fly on yourself', `${i.mode}`);
gone = await toastGone();
check(gone < 2.5, 'the message goes away', `${gone.toFixed(1)} s`);
// a short nudge does not stop it
await press('KeyL');
await until((i) => i.autoLand);
await press('ArrowUp');
await page.waitForTimeout(300);
check((await info()).autoLand || (await info()).mode === 'foot', 'a quick nudge does not stop the landing');
check(await until((i) => i.mode === 'foot', 60000), 'and it sets down');
await sh('goNear', 'ship');
await press('KeyE');
await until((i) => i.mode === 'air', 20000);
await gameWait(2.5);

step('in the air: Z on, Z off');
await press('KeyZ');
check(await until((i) => i.autopilot && (i.toast ?? '').includes('Autopilot')), 'Z turns the autopilot on and says so');
gone = await toastGone();
check(gone < 2.5, 'the message goes away', `${gone.toFixed(1)} s`);
await page.waitForTimeout(800);
await press('KeyZ');
check(await until((i) => !i.autopilot && (i.toast ?? '').includes('■')), 'Z again turns it off and says so');
i = await info();
check(i.throttle <= 0.5, 'and the ship eases off to a calm cruise', `throttle ${i.throttle}`);
gone = await toastGone();
check(gone < 2.5 && !(await info()).autopilot, 'the message goes away and the autopilot stays off', `${gone.toFixed(1)} s`);

step('in the air: steering by hand takes over');
await press('KeyZ');
await until((i) => i.autopilot);
check(await holdUntil('ArrowLeft', (i) => !i.autopilot), 'steering turns the autopilot off');
check(((await info()).toast ?? '').includes('■'), 'and says so');
gone = await toastGone();
check(gone < 2.5 && !(await info()).autopilot, 'the message goes away and it stays off', `${gone.toFixed(1)} s`);

step('in space: Z on, Z off, steer');
await sh('setSpeed', 3);
await press('KeyZ');
check(await until((i) => i.mode === 'space' && !i.fading, 120000), 'the autopilot climbs out to space');
await sh('setSpeed', 1);
if (!(await info()).autopilot) await press('KeyZ');
check(await until((i) => i.autopilot), 'autopilot on in space');
await page.waitForTimeout(1200);
await press('KeyZ');
check(await until((i) => !i.autopilot), 'Z turns it off in space');
i = await info();
check(i.throttle <= 0.5, 'and eases the throttle', `throttle ${i.throttle}`);
gone = await toastGone();
check(gone < 2.5 && !(await info()).autopilot, 'the message goes away and it stays off', `${gone.toFixed(1)} s`);
await press('KeyZ');
await until((i) => i.autopilot);
check(await holdUntil('ArrowLeft', (i) => !i.autopilot), 'steering turns it off in space');
gone = await toastGone();
check(gone < 2.5 && !(await info()).autopilot, 'the message goes away and it stays off', `${gone.toFixed(1)} s`);

console.log(errors.length ? `\nconsole errors:\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
if (failed || errors.length) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
