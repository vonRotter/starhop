// The menus with a controller only: something is chosen from the start (also after a click beside the panel) and shows
// it, A picks it, the sticks and the D-pad move, B goes back, and "Back to the island" is in the title and pause menus
// when the game was opened from the island. A device that only lists itself as a controller does not get in the way.
import { chromium } from 'playwright';
import { chromePath } from './chrome.mjs';

const URL_ = process.env.URL || 'http://localhost:5230/';
const browser = await chromium.launch({ executablePath: chromePath(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails++; };
const errors = [];

async function open(query = '', phantom = false) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((phantom) => {
    const make = (index, mapping) => ({ id: `pad ${index}`, index, connected: true, mapping, timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) });
    const pads = phantom ? [make(0, ''), make(1, 'standard')] : [make(0, 'standard')];
    window.__pad = pads[pads.length - 1];
    navigator.getGamepads = () => pads;
  }, phantom);
  await page.goto(URL_ + query);
  await page.waitForFunction(() => !!window.__sh);
  await frames(page, 3);
  return page;
}
/** Wait for n drawn frames (a slow software renderer can take a while over each). */
const frames = (page, n) => page.evaluate((n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); }), n);
async function btn(page, i) {
  await page.evaluate((i) => { window.__pad.buttons[i].pressed = true; }, i); await frames(page, 3).catch(() => {});
  // (the page may be on its way to another address)
  await page.evaluate((i) => { window.__pad.buttons[i].pressed = false; }, i).catch(() => {}); await frames(page, 3).catch(() => {});
}
async function stick(page, y) { await page.evaluate((y) => { window.__pad.axes[1] = y; }, y); await frames(page, 3); await page.evaluate(() => { window.__pad.axes[1] = 0; }); await frames(page, 3); }
const see = (page) => page.evaluate(() => { const e = document.activeElement; return { id: e.id || e.textContent, marked: getComputedStyle(e).outlineStyle === 'solid' && getComputedStyle(e).outlineWidth !== '0px', overlay: document.querySelector('.overlay.visible')?.id ?? null }; });
/** Move down until the button with this id is chosen. */
async function to(page, id) { for (let k = 0; k < 12 && (await see(page)).id !== id; k++) await btn(page, 13); return (await see(page)).id === id; }

for (const phantom of [false, true]) {
  const name = phantom ? 'with another device listed first' : 'one controller';
  const page = await open('', phantom);
  let s = await see(page);
  check(s.overlay === 'title' && s.id === 't-new' && s.marked, `${name}: the title opens with a choice made, and it shows (${JSON.stringify(s)})`);
  await page.mouse.click(60, 600); await frames(page, 3); await btn(page, 13); s = await see(page);
  check(s.id !== 'BODY' && s.marked, `${name}: after a click beside the menu the controller still moves it, and it shows (${s.id})`);
  const was = s.id; await stick(page, 1); check((await see(page)).id !== was, `${name}: the left stick moves it too`);
  check(await to(page, 't-options'), `${name}: the options can be reached`);
  await btn(page, 0); check((await see(page)).overlay === 'options', `${name}: A opens them`);
  await btn(page, 1); s = await see(page); check(s.overlay === 'title' && s.id === 't-options', `${name}: B goes back to the title`);
  check(await page.evaluate(() => getComputedStyle(document.getElementById('t-island')).display === 'none'), `${name}: not opened from the island, so no way back is offered`);
  await to(page, 't-new'); await btn(page, 0);
  check((await see(page)).overlay === null, `${name}: A on New game starts it`);
  await btn(page, 9); s = await see(page); check(s.overlay === 'pause' && s.id === 'p-resume' && s.marked, `${name}: Start opens the pause menu with a choice made`);
  await btn(page, 0); check((await see(page)).overlay === null, `${name}: A plays on`);
  await page.context().close();
}
{
  const back = `${new URL(URL_).origin}/?island=1`, q = `?profile=t1&name=Test&return=${encodeURIComponent(back)}&lang=en`;
  const page = await open(q);
  check(await to(page, 't-island'), 'opened from the island: the title menu has a way back');
  check((await page.locator('a').count()) === 0, 'the small link in the corner is gone');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await btn(page, 0); await page.waitForURL(back, { timeout: 20000 }).catch(() => {});
  check(page.url() === back, `A on it goes there (${page.url()})`);
  await page.goto(URL_ + q); await page.waitForFunction(() => !!window.__sh); await frames(page, 3);
  await to(page, 't-new'); await btn(page, 0); await btn(page, 9);
  check(await to(page, 'p-island'), 'the pause menu has one too');
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('p.t1.')) localStorage.removeItem(k); });
  await btn(page, 0); await page.waitForURL(back, { timeout: 20000 }).catch(() => {});
  check(page.url() === back && (await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('p.t1.')))), 'A on it saves the game and goes there');
}
check(!errors.length, `no errors (${errors.join('; ')})`);
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exitCode = fails ? 1 : 0;
