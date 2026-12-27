// The hill that walks (flock.ts): it comes, sits down, and sneezes its ten little ones all over the
// meadow. They run from you, so you bring them home by standing on the far side of them.
// Herded by simulated players with human limits (see kit.mjs).
import { start } from './kit.mjs';

const k = await start('flock');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
await page.evaluate(() => window.__sh.set('board', true));
await sh('visit', 'bloom');

step('it comes over the rise');
let r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(50);
  const before = s.flock().state;
  s.sim(80, () => s.flock().state !== 'away');
  const after = s.flock().state;
  const secs = s.sim(40, () => s.flock().state === 'sneeze');
  s.sim(2);
  const riding = s.flock().little.every((q) => q.state === 'ride');
  s.sim(6, () => s.flock().state === 'gather' && s.flock().little.every((q) => q.state === 'out'));
  const v = s.flock();
  return { before, after, secs, riding, out: v.little.filter((q) => q.state === 'out').length, near: Math.min(...v.little.map((q) => q.far)), far: Math.max(...v.little.map((q) => q.far)) };
});
check(r.before === 'away' && r.after === 'coming' && r.secs < 25, 'after a while a hill comes walking, and sits down', JSON.stringify(r));
check(r.riding && r.out === 10 && r.near > 9 && r.far < 40, 'it sneezes, and all ten fly off');
r = await page.evaluate(() => {
  const s = window.__sh;
  // somebody who keeps well away
  s.putAt(s.along(s.flock().pos, s.me().pos, 70));
  s.sim(130, () => s.flock().state === 'leaving');
  const v = s.flock();
  s.sim(6);
  const w = s.flock();
  s.sim(60, () => s.flock().state === 'away');
  return { home: v.home, out: w.little.filter((q) => q.state !== 'ride').length, flowers: w.flowers, end: s.flock().state, visible: s.flock().visible, done: s.flock().done };
});
check(r.home === 0 && r.out === 0 && r.flowers === 0 && r.end === 'away' && !r.visible && r.done.length === 0, 'nobody helps: it calls them home itself, and goes', JSON.stringify(r));

step('the places');
r = await page.evaluate(() => {
  const s = window.__sh;
  let none = 0;
  let wet = 0;
  let solid = 0;
  for (let i = 0; i < 24; i++) {
    const a = i * 2.4;
    s.putAt(s.world(Math.cos(a) * (12 + i * 11), Math.sin(a) * (12 + i * 11)));
    if (!s.flockCome()) {
      none++;
      continue;
    }
    s.sim(26, () => s.flock().state === 'sneeze');
    if (s.solidAt(s.flock().pos)) solid++;
    s.sim(5, () => s.flock().state === 'gather');
    s.sim(1);
    for (const q of s.flock().little) if (s.solidAt(q.p) && q.state === 'out') wet++;
  }
  return { none, wet, solid };
});
check(r.none === 0, 'from anywhere on Bloom there is room for it near you', `${24 - r.none} of 24`);
check(r.solid === 0 && r.wet <= 6, 'it sits in the open, and the little ones do not stand in trees', JSON.stringify(r));

step('how they behave');
r = await page.evaluate(() => {
  const s = window.__sh;
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const go = (run) => {
    s.putAt(s.world(30, 30));
    s.flockCome();
    s.sim(40, () => s.flock().state === 'gather');
    s.sim(1);
    const i = s.flock().little.reduce((b, q, j, all) => (q.far > all[b].far ? j : b), 0);
    const L = () => s.flock().little[i];
    // from the far side of it, straight towards home
    s.putAt(s.along(L().p, s.flock().pos, -13));
    const far = L().far;
    let near = 99;
    s.bot(() => ({ to: L().p, run }));
    s.sim(3.2, () => ((near = Math.min(near, D(L().p, s.me().pos))), false));
    s.bot(null);
    return { gain: far - L().far, near };
  };
  const some = (run) => {
    // (one run differs from the next by up to 5 m: with 5 of each the slower came out ahead once in 25 times)
    const all = Array.from({ length: 20 }, () => go(run));
    return { gain: all.reduce((n, q) => n + q.gain, 0) / all.length, near: Math.min(...all.map((q) => q.near)) };
  };
  const walk = some(false);
  const run = some(true);
  return { walk, run };
});
check(r.walk.gain > 2 && r.run.gain > r.walk.gain, 'pushed from behind they run home, faster when you run', `${r.walk.gain.toFixed(1)} and ${r.run.gain.toFixed(1)} m in 3 s`);
check(r.walk.near > 1.5, 'and you cannot run them down', `${r.walk.near.toFixed(1)} m`);

step('on its back');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.putAt(s.world(30, 30));
  s.flockCome();
  s.sim(5);
  s.putAt(s.flock().pos);
  s.liftMe(9);
  s.sim(2.5);
  const on = s.flock().aboard;
  const a = s.me().pos;
  const h = s.flock().pos;
  s.sim(2);
  const D = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const me = D(a, s.me().pos);
  const it = D(h, s.flock().pos);
  // and nobody walks through it
  s.putAt(s.along(s.flock().pos, s.me().pos, 0.5));
  s.sim(0.4);
  return { on, me, it, still: s.flock().aboard, off: D(s.me().pos, s.flock().pos) };
});
check(r.on && Math.abs(r.me - r.it) < 1 && r.it > 3, 'you can ride on its back', `${r.me.toFixed(1)} of ${r.it.toFixed(1)} m`);
check(r.off > 3.5, 'and are pushed out of the way of its feet', `${r.off.toFixed(1)} m`);

step('herding them home');
const herd = ({ kind, way, seed }) => {
  const s = window.__sh;
  window.__seed(seed);
  let z = seed * 7919;
  Math.random = () => ((z = (z * 48271) % 2147483647) / 2147483647);
  s.bot(null);
  const a = seed * 1.7;
  s.putAt(s.world(Math.cos(a) * 50, Math.sin(a) * 50));
  if (!s.flockCome()) return { home: -1 };
  s.sim(45, () => s.flock().state === 'gather');
  let aim = [0, 0, 0];
  let next = 0;
  let pick = -1;
  const sub = (p, q) => p.map((x, i) => x - q[i]);
  const len = (p) => Math.hypot(...p);
  window.__human(
    kind,
    150,
    () => s.flock(),
    (v, me, now) => {
      const out = v.little.map((q, i) => ({ ...q, i })).filter((q) => q.state === 'out');
      if (!out.length) return {};
      if (now > next) (next = now + 2), (aim = window.__aim(kind, [0, 0, 0]));
      // the chaser just runs at the nearest one
      if (way === 'chase') return { to: out.sort((p, q) => len(sub(p.p, me.pos)) - len(sub(q.p, me.pos)))[0].p, run: true };
      if (!out.some((q) => q.i === pick)) pick = out.sort((p, q) => q.far - len(sub(q.p, me.pos)) * 0.5 - (p.far - len(sub(p.p, me.pos)) * 0.5))[0].i;
      const L = out.find((q) => q.i === pick) ?? out[0];
      const behind = s.along(L.p, v.pos, kind === 'newcomer' ? -4 : -3).map((x, i) => x + aim[i]);
      // round it, not through it, when it is between you and that spot
      const toL = sub(L.p, me.pos);
      const toH = sub(v.pos, L.p);
      const wrong = toL.reduce((n, x, i) => n + x * toH[i], 0) / (len(toL) * len(toH)) < -0.2;
      if (wrong && len(toL) < 12) {
        const c = [toH[1] * toL[2] - toH[2] * toL[1], toH[2] * toL[0] - toH[0] * toL[2], toH[0] * toL[1] - toH[1] * toL[0]];
        const up = sub(me.pos, [0, -95, 0]);
        const side = [up[1] * toL[2] - up[2] * toL[1], up[2] * toL[0] - up[0] * toL[2], up[0] * toL[1] - up[1] * toL[0]];
        const n = len(side) * (c.reduce((q, x, i) => q + x * up[i], 0) > 0 ? -1 : 1);
        return { to: L.p.map((x, i) => x + (side[i] / n) * 9), run: true };
      }
      return { to: behind, run: true };
    },
    () => s.flock().state !== 'gather',
  );
  const v = s.flock();
  return { home: v.home, left: Math.max(0, Math.round(v.left)) };
};
const got = {};
for (const [name, kind, way, tries] of [['practised', 'practised', 'round', 5], ['newcomer', 'newcomer', 'round', 5], ['chasing', 'practised', 'chase', 10]]) {
  got[name] = [];
  for (let i = 0; i < tries; i++) got[name].push(await page.evaluate(herd, { kind, way, seed: 3 + i * 7 }));
  note(`${name}: ${got[name].map((g) => `${g.home}${g.home === 10 ? ` (${g.left} s left)` : ''}`).join(', ')}`);
}
const mean = (a) => a.reduce((n, g) => n + g.home, 0) / a.length;
check(got.practised.filter((g) => g.home === 10).length >= 3, 'practised players mostly bring all ten home', `${got.practised.filter((g) => g.home === 10).length} of 5`);
check(mean(got.newcomer) >= 5, 'newcomers bring home half or more', mean(got.newcomer).toFixed(1));
const all = (a) => a.filter((g) => g.home === 10).length / a.length;
check(all(got.chasing) < all(got.practised) && mean(got.chasing) < mean(got.practised), 'and just running after them does worse than going round', `all ten: ${Math.round(all(got.chasing) * 100)} % of the time, not ${Math.round(all(got.practised) * 100)} %`);

step('afterwards');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(20);
  return { ...s.flock(), little: 0 };
});
check(r.done.includes('all') && r.done.includes('some'), 'it is remembered', r.done.join(', '));
r = await page.evaluate(() => {
  const s = window.__sh;
  s.putAt(s.world(30, 30));
  s.flockCome();
  s.sim(45, () => s.flock().state === 'gather');
  s.sim(2);
  const g = s.board().lap.gates;
  s.putAt(g[0].p.map((x, i) => x - g[0].t[i] * 6));
  s.lookAt(g[0].p);
  s.sim(0.2);
  let n = 0;
  s.bot(() => ({ board: !s.board().on && n++ % 2 === 0, my: 1 }));
  s.sim(8, () => s.board().lap.running);
  const running = s.board().lap.running;
  s.sim(1);
  s.bot(null);
  return { running, state: s.flock().state };
});
check(r.running && r.state === 'leaving', 'it goes when you start a ride through the gates', JSON.stringify(r));
await sh('save');
check(((await k.saved()).flock ?? []).includes('all'), 'the save keeps it');
await page.keyboard.press('j');
await page.waitForTimeout(400);
check((await page.textContent('body')).includes('The hill that walks'), 'and the log tells of it');
const old = await k.saved();
delete old.flock;
await k.load(old);
await k.play();
await sh('visit', 'bloom');
check((await sh('flock')).done.length === 0, 'a save from before it still loads');
await k.done();
