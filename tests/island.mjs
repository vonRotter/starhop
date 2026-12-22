// What the Couch island hears (src/game/island.ts): each thing done is written once with the time of the first one,
// an old save fills it in, and nothing is written when the game is played on its own. Run against
// `npx vite preview --port 4173` (URL env to override). Fails on any console error.
import { chromium } from 'playwright';
import { chromePath, driverNote } from './chrome.mjs';

const BASE = process.env.URL ?? 'http://localhost:4173/';
const KEY = 'p.kid.island.from.starhop';
const browser = await chromium.launch({
  executablePath: chromePath(),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errors = [];
page.on('console', (m) => {
  if ((m.type() === 'error' || m.type() === 'warning') && !driverNote(m.text())) errors.push(`${m.type()}: ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
let failed = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const sh = (fn, ...args) => page.evaluate(([f, a]) => window.__sh[f](...a), [fn, args]);
const until = (fn, max = 20000) => page.waitForFunction(fn, null, { timeout: max }).then(() => true, () => false);
const heard = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const ids = async () => Object.keys((await heard())?.done ?? {}).sort().join();
const put = (k, v) => page.evaluate(([a, b]) => localStorage.setItem(a, b), [k, typeof v === 'string' ? v : JSON.stringify(v)]);
const open = async (query = '') => {
  await page.goto(`${BASE}${query}`);
  await page.waitForFunction(() => !!window.__sh, null, { timeout: 60000 });
};
const save = (pip, bolt, more = {}) => ({
  v: 2, where: 'pebble', shipPos: [0, 0, 0], shipQuat: [0, 0, 0, 1], land: [0, 0], inv: { crystal: 0, ice: 0, fruit: 3 },
  finds: ['bouncer', 'shellby', 'flutter'], npc: { pip: { i: pip, acc: false }, bolt: { i: bolt, acc: false } }, probe: false, jetpack: pip > 0,
  hyperdrive: pip > 1, scanner2: false, target: 'bloom', visited: ['pebble', 'bloom'], ...more,
});

console.log('• on its own');
await open();
await put('starhop.save', save(2, 4));
await open();
check(!(await page.evaluate(() => Object.keys(localStorage).some((k) => k.includes('island.from')))), 'nothing is written');

console.log('• Pip\'s first quest, handed in');
await put('p.kid.starhop.save', save(0, 0, { npc: { pip: { i: 0, acc: true }, bolt: { i: 0, acc: false } } }));
await open('?profile=kid&name=Ada&lang=en');
check((await heard()) === null, 'not done yet: nothing written');
await page.waitForTimeout(600);
await page.click('#t-continue');
check(await until(() => window.__sh.info().mode === 'foot'), 'the game continues');
await sh('goNear', 'pip');
await page.waitForTimeout(300);
await page.keyboard.press('KeyE');
await until(() => window.__sh.info().quest === 1 || document.querySelector('#dialog.visible'));
for (let k = 0; k < 6 && (await sh('info')).quest === 0; k++) {
  await page.click('#dlg-buttons button.primary').catch(() => {});
  await page.waitForTimeout(400);
}
await sh('save');
const one = await heard();
check(one?.v === 1 && (await ids()) === 'pip1', 'handing it in is written', JSON.stringify(one));
await open('?profile=kid&name=Ada&lang=en');
check(JSON.stringify(await heard()) === JSON.stringify(one), 'a reload keeps the first time');

console.log('• an old save, far along');
const stones = ['stargazer', 'glowhollow', 'meteor', 'lander', 'spire', 'greattree', 'bouncemeadow', 'singingring', 'pond', 'giant', 'hotspring', 'tunnel', 'needle', 'sandship', 'oasis', 'sunstones', 'glassfield', 'nursery'];
await put('p.kid.starhop.save', save(4, 3, { echoes: stones.slice(1) }));
await open('?profile=kid&name=Ada&lang=en');
check((await ids()) === 'hyperdrive,party,pip1', 'the hyperdrive and the party are filled in; three of Bolt\'s quests and all stones but one are not enough', await ids());
check((await heard()).done.pip1 === one.done.pip1, 'the first quest keeps its first time');
await put('p.kid.starhop.save', save(4, 4, { echoes: stones }));
await open('?profile=kid&name=Ada&lang=en');
check((await ids()) === 'bolt,hyperdrive,party,pip1,stones', 'all of Bolt\'s quests and every echo stone', await ids());

console.log('• an unreadable list');
for (const junk of ['{oops', '7', '{"v":1,"done":[1]}']) {
  await put(KEY, junk);
  await open('?profile=kid&name=Ada&lang=en');
  check((await ids()) === 'bolt,hyperdrive,party,pip1,stones', `is written anew: ${junk}`);
}

console.log(errors.length ? `\n${errors.length} console problem(s):\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
