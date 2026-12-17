// Round planets: walking straight on takes you all the way round and back to where you started;
// small planets pull less (you jump higher); every creature and plant stays in the lands it lives
// in; Bloom's moss cave can be walked into, has a floor under the hill and a ceiling over you, and
// its driplings live in it and can be scanned there; the moss face over its mouth is lit like the
// hill; a small creature right in front of you is not hidden; you swim in deep water and can always
// walk out; Bolt's geysers are near the pad; markers round the far side show over the horizon, not
// through the planet. Fails on any console error.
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


step('Bloom: the moss face over the cave mouth is lit like the hill round it');
await sh('goCave', -1);
await sh('look', 0, 0.15);
await gameWait(1.5);
{
  // what is under each point of a grid round the mouth: the moss face or the plain ground
  const hits = await page.evaluate(() => {
    const out = [];
    for (let y = 120; y <= 330; y += 14)
      for (let x = 280; x <= 680; x += 20) {
        const h = window.__sh.pick(x, y)[0];
        if (h) out.push({ x, y, what: h.path.includes('caveFace') ? 'face' : h.path.includes('ground') ? 'ground' : 'other', d: h.d });
      }
    return out;
  });
  const png = (await page.screenshot({ path: `${SHOTS}round-cave-face.png` })).toString('base64');
  const lum = await page.evaluate(
    async ([b64, pts]) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const cv = new OffscreenCanvas(img.width, img.height);
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(img, 0, 0);
      return pts.map((p) => {
        const [r, g, b] = cx.getImageData(p.x, p.y, 1, 1).data;
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      });
    },
    [png, hits],
  );
  hits.forEach((h, k) => (h.l = lum[k]));
  // the moss: the upper part of the face (round the opening it is stone)
  const face = hits.filter((h) => h.what === 'face').sort((a, b) => a.y - b.y);
  const moss = face.slice(0, Math.max(1, Math.ceil(face.length * 0.4)));
  const fd = moss.reduce((a, h) => a + h.d, 0) / moss.length;
  const hill = hits.filter((h) => h.what === 'ground' && Math.abs(h.d - fd) < 8);
  const avg = (xs) => xs.reduce((a, h) => a + h.l, 0) / Math.max(1, xs.length);
  check(moss.length >= 3 && hill.length >= 3, 'the face and the hill beside it are in view', `${moss.length} face, ${hill.length} hill points`);
  check(avg(moss) > avg(hill) * 0.75, 'the moss face is about as bright as the hill', `face ${avg(moss).toFixed(0)}, hill ${avg(hill).toFixed(0)}`);
}

step('Bloom: a small creature right in front of you is not hidden by the astronaut');
for (const [sp, dist] of [['shellby', 2.2], ['shellby', 3.5]]) {
  await sh('goNear', sp);
  await sh('look', 0, 0.35);
  check(await sh('creatureAhead', sp, dist), `a ${sp} stands ${dist} m ahead`);
  await gameWait(3);
  const v = await sh('seen', sp);
  check(v && v.full > 30 && v.share > 0.5, `most of it shows`, v ? `${Math.round(v.share * 100)} % of ${v.full} px, camera lift ${v.peek}, astronaut ${v.beanAlpha}` : 'none');
}
// and the camera settles back once it has gone
await sh('creatureAhead', 'shellby', 30);
await gameWait(4);
check((await sh('seen', 'shellby'))?.peek < 0.05, 'the camera settles back when nothing small is close');

step('swimming: the marsh lake on Bloom');
await sh('goTo', Math.PI * 95 - 28, 0, Math.PI * 95, 0);
await gameWait(0.5);
await page.keyboard.down('KeyW');
let swam = false;
let lowest = Infinity;
const sw0 = Date.now();
let last = (await info()).pos;
while (Date.now() - sw0 < 90000) {
  await page.waitForTimeout(150);
  const i = await info();
  if (i.swim) {
    swam = true;
    lowest = Math.min(lowest, i.py);
  }
  last = i.pos;
  // across the far pole and out the other side
  if (swam && !i.swim && i.pos[0] < 0) break;
}
await page.keyboard.up('KeyW');
let i = await info();
check(swam, 'walking into deep water, you swim');
check(lowest > -1.0 - 1.3, 'afloat at the surface, not on the bottom', `feet at ${lowest.toFixed(2)}, water at -1.0`);
check(!i.swim && i.pos[0] < 0, 'and you swim across and walk out the other side', `at ${i.pos.join(', ')}`);
await page.screenshot({ path: `${SHOTS}round-swim-out.png` });

step('swimming: out of Mirror Pond from the middle');
// the pond is at (-14, 118) on the pad's map
await sh('goTo', -14 + 4.2, 118, -14 + 30, 118);
await gameWait(0.8);
i = await info();
check(i.swim, 'in the middle of the pond you swim', `feet at ${i.py.toFixed(2)}`);
await page.screenshot({ path: `${SHOTS}round-swim-pond.png` });
await page.keyboard.down('KeyW');
const pw0 = Date.now();
while ((await info()).swim && Date.now() - pw0 < 30000) await page.waitForTimeout(150);
await gameWait(1.5); // walk on up the bank (game time: a busy computer runs slower)
await page.keyboard.up('KeyW');
i = await info();
check(!i.swim && Math.hypot(i.pos[0] + 14, i.pos[2] - 118) > 9, 'and can always walk out', `at ${i.pos.join(', ')}`);

step('Frost: the geysers for Bolt are a short walk from the pad');
await sh('visit', 'frost');
await gameWait(1);
const arcs = [];
for (let k = 0; k < 7; k++) {
  await sh('set', 'sensors', Array.from({ length: k }, (_, j) => j));
  const g = await sh('geyser');
  if (g) arcs.push(Math.round(Math.hypot(g.x, g.z)));
}
await sh('set', 'sensors', []);
const near3 = [...arcs].sort((a, b) => a - b).slice(0, 3);
check(near3.length === 3 && near3[2] <= 45, 'the three nearest are within 45 m', near3.join(', ') + ' m');

step('markers never show through the planet');
await sh('visit', 'pebble');
await gameWait(1);
await sh('goTo', 0, -18, 9, 5);
await gameWait(1);
let mk = await sh('markers');
let pip = mk.find((m) => m.label === 'Pip');
check(pip && !pip.over, 'Pip close by: an ordinary marker', JSON.stringify(pip));
// round the far side: the pad is 85 m round little Pebble, well over the horizon
await sh('goTo', 0, -85, 0, 0);
await gameWait(1);
mk = await sh('markers');
pip = mk.find((m) => m.label === 'Pip');
check(pip && pip.over && pip.depth > 10, 'Pip round the far side: shown over the horizon', JSON.stringify(pip));
const through = mk.filter((m) => !m.over && m.depth > 4);
check(through.length === 0, 'no marker is drawn through the ground', through.map((m) => `${m.label} ${m.depth} m deep`).join(', ') || `${mk.length} markers`);
const overEl = await page.$$eval('.marker.over', (els) => els.filter((e) => e.style.display !== 'none').length);
check(overEl > 0, 'they are drawn faintly, as over the horizon', `${overEl}`);
await page.screenshot({ path: `${SHOTS}round-markers-horizon.png` });
// turning round does not bring them back through the ground
for (const da of [Math.PI / 2, Math.PI / 2, Math.PI / 2]) {
  await sh('look', da, 0.3);
  await gameWait(0.4);
  mk = await sh('markers');
  const bad = mk.filter((m) => !m.over && m.depth > 4);
  check(bad.length === 0, 'turned round: still none through the ground', bad.map((m) => m.label).join(', ') || `${mk.length} markers`);
}

console.log(errors.length ? `\nconsole errors:\n${errors.join('\n')}` : '\nno console errors');
await browser.close();
if (failed || errors.length) {
  console.log(`\n${failed} FAILED`);
  process.exit(1);
}
