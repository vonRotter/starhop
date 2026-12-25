// The glimmer under Frost's ice (deep.ts): it comes to where you walk, waits at three places with thin
// ice, and you break the ice by landing hard on it, best of all right over its light. The third ice
// takes height, not hopping. Played by simulated players with human limits (see kit.mjs).
import { start } from './kit.mjs';

const k = await start('deep');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
await page.evaluate(() => {
  window.__sh.set('jetpack', true);
  window.__sh.set('board', true);
});
await sh('visit', 'frost');

step('it comes to where you walk');
let r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(30);
  const before = s.deep().state;
  s.sim(60, () => s.deep().state !== 'away');
  const v = s.deep();
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // it swims in under your feet
  let under = 99;
  s.sim(12, () => ((under = Math.min(under, D(s.deep().light, s.me().pos))), s.deep().state === 'wait'));
  return { before, after: v.state, places: v.places, under, wait: s.deep().state };
});
check(r.before === 'away' && r.after === 'swim' && r.wait === 'wait', 'it comes after a while, and waits at the thin ice', JSON.stringify(r));
check(r.under < 4, 'on its way it passes under your feet', `${r.under.toFixed(1)} m`);
r = await page.evaluate(() => {
  const s = window.__sh;
  const back = s.sim(60, () => s.deep().state === 'away');
  return { back, body: s.deep().body, hud: s.info().toast ?? null, knocks: s.me().knocks, done: s.deep().done, wait: s.deep().wait };
});
check(r.back > 25 && r.back < 40 && r.done.length === 0 && r.wait > 30 && r.knocks === 0, 'nobody comes: it turns back when its breath is out, and nothing else happens', `${r.back.toFixed(0)} s`);

step('the places');
r = await page.evaluate(() => {
  const s = window.__sh;
  const out = { plans: 0, none: 0, solid: 0, legs: [] };
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (let i = 0; i < 40; i++) {
    const a = i * 2.4;
    const far = 10 + i * 5.6;
    s.putAt(s.world(Math.cos(a) * far, Math.sin(a) * far));
    if (!s.deepCome()) {
      out.none++;
      continue;
    }
    out.plans++;
    const w = s.deep().way;
    for (const q of w) if (s.solidAt(q)) out.solid++;
    out.legs.push(D(s.me().pos, w[0]), D(w[0], w[1]), D(w[1], w[2]));
  }
  return { ...out, longest: Math.max(...out.legs), shortest: Math.min(...out.legs) };
});
check(r.none === 0 && r.plans === 40, 'from anywhere on Frost there are three places to run to', `${r.plans} of 40`);
check(r.solid === 0, 'and nothing stands on them');
check(r.shortest > 12 && r.longest < 95, 'each a run away from the last', `${r.shortest.toFixed(0)} to ${r.longest.toFixed(0)} m`);

step('breaking the ice');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.putAt(s.world(30, 30));
  s.deepCome();
  // plain drops from a height, straight down
  const fall = (h, at) => {
    s.deepSkip(0);
    s.sim(2, () => s.deep().state === 'wait');
    const ice = s.deep().ice;
    s.putAt(s.along(s.deep().mid, s.deep().light, at)); // (away from its light)
    s.liftMe(h);
    s.sim(6, () => s.me().onGround);
    s.sim(0.05);
    return +(ice - s.deep().ice).toFixed(3);
  };
  return { hop: fall(2.2, -2), mid: fall(8, -2), high: fall(18, -2), out: fall(18, -7) };
});
check(r.hop > 0.02 && r.hop < 0.1 && r.mid > r.hop * 3 && r.high > r.mid * 2, 'the harder you land, the more ice goes', JSON.stringify(r));
check(r.out === 0, 'and beside it nothing goes');

step('playing it');
const play = ({ kind, how, seed }) => {
  const s = window.__sh;
  window.__seed(seed);
  let z = seed * 7919;
  Math.random = () => ((z = (z * 48271) % 2147483647) / 2147483647);
  s.bot(null);
  if (s.board().on) (s.bot(() => ({ board: true })), s.sim(0.05), s.bot(null));
  s.sim(1);
  const a = seed * 1.7;
  s.putAt(s.world(Math.cos(a) * 60, Math.sin(a) * 60));
  if (!s.deepCome()) return { holes: -1 };
  let holes = 0;
  let was = '';
  let hits = 0;
  let one = 0;
  let aim = [0, 0, 0];
  let next = 0;
  let air = 1;
  let up = 0;
  const secs = window.__human(
    kind,
    240,
    () => ({ v: s.deep() }),
    ({ v }, me, now) => {
      if (now > next) (next = now + 1.5), (aim = window.__aim(kind, [0, 0, 0]));
      const to = (v.state === 'wait' ? v.light : v.mid).map((x, i) => x + aim[i]);
      const far = Math.hypot(...to.map((x, i) => x - me.pos[i]));
      if (v.state !== 'wait') return { to: v.mid, run: true };
      if (far > 5 && me.onGround) return { to, run: true };
      if (how === 'hop') return { to, jump: me.onGround && Math.floor(now * 8) % 2 === 0 };
      // up for as long as the fuel lasts (a newcomer lets go early), and down again on its light
      const long = kind === 'newcomer' ? 1.3 : 2.4;
      if (me.onGround) up = me.fuel > 0.6 ? now : up;
      return { to: far > 0.7 ? to : null, jump: me.onGround ? me.fuel > (kind === 'newcomer' ? 0.6 : 0.95) && Math.floor(now * 8) % 2 === 0 : now - up < long };
    },
    () => {
      const v = s.deep();
      if (v.state === 'up' && was !== 'up') {
        holes++;
        hits += v.hits;
        if (v.hits === 1) one++;
      }
      was = v.state;
      air = Math.min(air, s.info().air);
      return v.state === 'going' || v.state === 'away' || v.state === 'leap';
    },
  );
  return { holes, hits, one, secs, air, end: s.deep().state };
};
const got = {};
for (const [name, kind, how, tries] of [['practised', 'practised', 'jet', 6], ['newcomer', 'newcomer', 'jet', 6], ['hopping', 'practised', 'hop', 4]]) {
  got[name] = [];
  for (let i = 0; i < tries; i++) got[name].push(await page.evaluate(play, { kind, how, seed: 3 + i * 7 }));
  note(`${name}: ${got[name].map((g) => `${g.holes} (${g.hits} hits${g.one ? `, ${g.one} at once` : ''}, ${Math.round(g.secs ?? 0)} s)`).join(', ')}`);
}
check(got.practised.filter((g) => g.holes === 3).length >= 5, 'practised players open all three', `${got.practised.filter((g) => g.holes === 3).length} of 6`);
check(got.newcomer.every((g) => g.holes >= 1), 'newcomers get it a breath every time');
const hits = (a) => a.reduce((n, g) => n + g.hits, 0) / a.length;
check(got.newcomer.some((g) => g.holes === 3) && hits(got.newcomer) > hits(got.practised) * 1.6, 'and can get all three, with far more landings', `${hits(got.newcomer).toFixed(1)} and ${hits(got.practised).toFixed(1)} on average`);
check(got.hopping.every((g) => g.holes >= 1 && g.holes < 3), 'hopping opens the first ice, but never the third', got.hopping.map((g) => g.holes).join(', '));
check([...got.practised, ...got.newcomer].every((g) => g.air > 0.05), 'its warm breath fills your air: nobody runs out');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(8);
  return { ...s.deep(), up: s.me().alt - s.groundAhead(0) };
});

step('the leap, and afterwards');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.putAt(s.world(30, 30));
  s.deepCome();
  s.deepSkip(2);
  s.sim(2, () => s.deep().state === 'wait');
  for (let i = 0; i < 8 && s.deep().state === 'wait'; i++) (s.putAt(s.deep().light), s.liftMe(18), s.sim(5, () => s.me().onGround), s.sim(0.05));
  const open = s.deep().state;
  s.sim(12, () => s.deep().state === 'leap');
  const leap = s.deep().state;
  s.sim(5, () => s.deep().state === 'away');
  const v = s.deep();
  s.sim(6);
  return { open, leap, end: v.state, body: v.body, blaze: s.deep().blaze, done: s.deep().done };
});
check(r.open === 'up' && r.leap === 'leap' && r.end === 'away' && !r.body, 'after the third it leaps, and is gone', JSON.stringify(r));
check(r.blaze > 0.9 && r.done.includes('sky') && r.done.includes('air'), 'and leaves the northern lights');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(190);
  return s.deep().blaze;
});
check(r < 0.05, 'which fade again', r.toFixed(3));
r = await page.evaluate(() => {
  const s = window.__sh;
  s.putAt(s.world(30, 30));
  s.deepCome();
  s.sim(3);
  const g = s.board().lap.gates;
  s.putAt(g[0].p.map((x, i) => x - g[0].t[i] * 6));
  s.lookAt(g[0].p);
  s.sim(0.2);
  let n = 0;
  s.bot(() => ({ board: !s.board().on && n++ % 2 === 0, my: 1 }));
  s.sim(8, () => s.board().lap.running);
  const running = s.board().lap.running;
  s.sim(5);
  s.bot(null);
  return { running, state: s.deep().state };
});
check(r.running && r.state === 'away', 'it swims home when you start a ride through the gates', JSON.stringify(r));
await sh('save');
const saved = [...((await k.saved()).deep ?? [])];
check(saved.includes('air') && saved.includes('sky'), 'the save keeps it', saved.join(', '));
await page.keyboard.press('j');
await page.waitForTimeout(400);
check((await page.textContent('body')).includes('The glimmer under the ice'), 'and the log tells of it');
const old = await k.saved();
delete old.deep;
await k.load(old);
await k.play();
await sh('visit', 'frost');
check((await sh('deep')).done.length === 0, 'a save from before it still loads');
await k.done();
