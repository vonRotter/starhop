// Quest counting: an objective that names a planet counts only what happens there. Pip's first
// quest ("scan 3 creature kinds on Bloom") does not count creatures scanned on Pebble; its text
// and tracker say "on Bloom"; an older save keeps the progress its tracker already showed.
// Fails on any console error. Run against `npx vite preview --port 4173` (URL env to override).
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
async function until(cond, max = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < max) {
    if (await cond()) return true;
    await page.waitForTimeout(100);
  }
  return false;
}
async function holdUntil(key, cond, max = 8000) {
  await page.keyboard.down(key);
  const t0 = Date.now();
  while (Date.now() - t0 < max && !(await cond())) await page.waitForTimeout(100);
  await page.keyboard.up(key);
}
async function scan(species) {
  for (let tries = 0; tries < 4; tries++) {
    if ((await info()).finds.includes(species)) return true;
    if (!(await sh('goNear', species))) return false;
    await page.waitForTimeout(150);
    await holdUntil('KeyF', async () => (await info()).finds.includes(species));
  }
  return (await info()).finds.includes(species);
}
const scanObj = async () => (await info()).objectives.pip.find((o) => o.label.startsWith('oScanKinds'));
const tracker = () => page.$eval('#tracker', (e) => e.textContent ?? '');
async function start(profile, save) {
  await page.goto(`${BASE}?profile=${profile}&name=Ada&lang=en`);
  await page.evaluate(() => localStorage.clear());
  if (save) await page.evaluate(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`p.${profile}.starhop.save`, save]);
  await page.reload();
  await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
  await page.waitForTimeout(1200);
  await page.click(save ? '#t-continue' : '#t-new');
  await until(async () => (await info()).mode === 'foot', 20000);
  await sh('setSpeed', 3);
}

step('a new game: accept "Life on Bloom" on Pebble');
await start('questtest');
await sh('goNear', 'pip');
await page.waitForTimeout(150);
await page.keyboard.press('KeyE');
await page.waitForSelector('#dialog.visible', { timeout: 5000 });
const offer = await page.textContent('#dlg-text');
check(/live there/.test(offer), "Pip's offer says the creatures must live on Bloom", offer);
await page.click('#dlg-buttons button.primary');
check(await until(async () => (await info()).accepted), 'quest accepted');
check((await tracker()).includes('on Bloom'), 'the tracker says where the scans count', await tracker());

step('scans on Pebble do not count');
check(await scan('rockpup'), 'scanned a Rockpup on Pebble');
let o = await scanObj();
check(o.have === 0, 'a Pebble creature does not count for the Bloom quest', `${o.have}/${o.need}`);
await sh('set', 'finds', ['rockpup', 'rollo', 'moonmoth', 'glowcap']);
o = await scanObj();
check(o.have === 0, 'three Pebble kinds (and a plant) still count 0', `${o.have}/${o.need}`);
await page.screenshot({ path: `${SHOTS}quests-01-pebble.png` });

step('scans on Bloom count');
await sh('visit', 'bloom');
await until(async () => (await info()).where === 'bloom' && (await info()).mode === 'foot', 20000);
check(await scan('bouncer'), 'scanned a Bouncer on Bloom');
o = await scanObj();
check(o.have === 1, 'the Bloom creature counts', `${o.have}/${o.need}`);
await page.screenshot({ path: `${SHOTS}quests-02-bloom.png` });

step('Norwegian tracker names the planet too');
await page.keyboard.press('Escape');
await page.waitForSelector('#pause.visible');
await page.click('#p-no');
await page.click('#p-resume');
await page.waitForTimeout(400);
check((await tracker()).includes('på Blomst'), 'the Norwegian tracker says "på Blomst"', await tracker());

step('an older save keeps the progress its tracker showed');
// saved before the fix: quest 1 under way with two Pebble kinds and one Bloom kind (3/3 then)
const old = { v: 2, where: 'pebble', shipPos: [0, 0, 0], shipQuat: [0, 0, 0, 1], land: [0, 0], inv: { crystal: 0, ice: 0, fruit: 1 }, finds: ['rockpup', 'rollo', 'bouncer', 'glowcap'], npc: { pip: { i: 0, acc: true }, bolt: { i: 0, acc: false } }, probe: false, jetpack: false, hyperdrive: false, scanner2: false, target: 'bloom', visited: ['pebble', 'bloom'] };
await start('questold', old);
o = await scanObj();
check(o.have === 3, 'the old save still shows 3/3', `${o.have}/${o.need}, credit ${JSON.stringify((await info()).credit)}`);
await sh('save');
await page.reload();
await page.waitForTimeout(1200);
await page.click('#t-continue');
await until(async () => (await info()).mode === 'foot', 20000);
o = await scanObj();
check(o.have === 3, 'and keeps it after saving and loading again', `${o.have}/${o.need}`);

step('an older save with the quest not yet taken gets no extra credit');
await start('questold2', { ...old, npc: { pip: { i: 0, acc: false }, bolt: { i: 0, acc: false } } });
o = await scanObj();
check(o.have === 1, 'only the Bloom kind counts', `${o.have}/${o.need}`);

step('an older save part way: new scans elsewhere still do not count');
await start('questold3', { ...old, finds: ['rockpup'] });
o = await scanObj();
check(o.have === 1, 'the one Pebble kind it had counted stays', `${o.have}/${o.need}`);
await sh('set', 'finds', ['rockpup', 'rollo']);
o = await scanObj();
check(o.have === 1, 'a second Pebble kind scanned now does not add', `${o.have}/${o.need}`);
await sh('set', 'finds', ['rockpup', 'rollo', 'shellby', 'flutter']);
o = await scanObj();
check(o.have === 3, 'two Bloom kinds finish it', `${o.have}/${o.need}`);

console.log(errors.length ? `\n${errors.length} console problem(s):\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
