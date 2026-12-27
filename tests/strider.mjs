// Pip's lost probe (strider.ts): it is on the back of Dune's great stilt-walker, and calls in rings of light. Whoever
// sees which way the rings run over the sand can go against them; whoever flies up when it stands still, or waits for the
// storm that makes it lie down, gets on its back. Played by simulated players with human limits (kit.mjs). N=12 for more.
import { start } from './kit.mjs';

const save = (seed, i = 2) => ({ v: 2, where: 'dune', land: [0, 0], jetpack: true, hyperdrive: true, probe: false, npc: { pip: { i, acc: i === 2 }, bolt: { i: 0, acc: false } }, song: { seed, heard: [], done: false } });
const k = await start('strider', { save: save(4) });
const { page, check, step, note } = k;

const hunt = (kind, seed, plan) => page.evaluate(([kind, seed, plan]) => {
  const s = window.__sh;
  window.__seed(seed * 77 + 5);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const len = (a) => Math.hypot(...a);
  const far = () => { const v = s.strider(); return len(sub(v.pos, v.me)); };
  const out = { found: null, up: null, tries: 0, turns: 0, fell: 0, state: null };
  const T0 = s.info().t;
  const slack = kind === 'newcomer' ? 0.45 : 0.17;
  // which way a ring ran when it went past: that way back, more or less
  let goal = null;
  let last = null;
  let heard = false;
  window.__human(kind, 150, () => s.strider(), (v) => {
    const me = s.strider().me;
    if (v.ring) {
      const c = s.centre();
      const R = len(sub(me, c));
      const d = sub(me, c).map((x) => x / R);
      const at = v.ring.at;
      const arc = Math.acos(Math.min(1, d.reduce((n, x, i) => n + x * at[i], 0))) * R;
      if (last !== null && v.ring.r > arc && !heard) {
        heard = true;
        out.turns++;
        const dot = at.reduce((n, x, i) => n + x * d[i], 0);
        const t = at.map((x, i) => x - d[i] * dot);
        const tl = len(t);
        const u = t.map((x) => x / tl);
        const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        const a = (window.__rnd() * 2 - 1) * slack;
        goal = me.map((x, i) => x + (u[i] * Math.cos(a) + w[i] * Math.sin(a)) * 60);
      }
      if (v.ring.r < arc) heard = false;
      last = v.ring.r;
    }
    return goal ? { to: goal, run: kind === 'practised' } : {};
  }, () => s.strider().seen || s.info().air <= 0.02);
  if (!s.strider().seen) return out;
  out.found = s.info().t - T0;
  // up on its back
  const inTime = () => s.info().air > 0.02;
  while (!s.strider().aboard && out.tries < 12 && inTime()) {
    window.__human(kind, 40, () => s.strider(), (v) => ({ to: far() > 14 ? s.strider().pos : undefined, run: true, look: v.state }), () => {
      if (far() > 17 || s.me().fuel < 0.98 || !inTime()) return !inTime();
      const v = s.strider();
      return (plan === 'walk' && v.state === 'walk' && !v.shy && v.t > 3) || (plan === 'stop' && v.state === 'stop' && v.t > 3) || (plan === 'storm' && v.state === 'lie' && v.high < 5);
    });
    out.tries++;
    const aim = window.__aim(kind, [0, 0, 0]);
    let over = false;
    window.__human(kind, 9, () => s.strider(), (v, me, t) => {
      const goal = v.top.map((x, i) => x + aim[i]);
      const c = s.centre();
      const h = len(sub(me.pos, c)) - len(sub(v.top, c));
      over ||= h > 1.6;
      return { to: goal, run: h > -5 || t > 0.8, jump: h < (over ? 0.5 : 2.2) };
    }, () => s.strider().aboard || (over && s.me().onGround));
    if (!s.strider().aboard) out.fell++;
  }
  if (s.strider().aboard) {
    out.up = s.info().t - T0;
    out.state = s.strider().state;
    window.__human(kind, 6, () => 0, (o, me, t) => ({ to: t < 1.5 ? s.things().probe?.pos : undefined, use: t > 1.2 }), () => s.info().ready);
  }
  out.got = s.info().ready;
  out.secs = s.info().t - T0;
  return out;
}, [kind, seed, plan]);

step('where it lives');
let r = [];
for (const seed of [0, 1, 2, 3]) {
  await k.load(save(seed));
  await k.play();
  r.push(await page.evaluate(() => {
    const s = window.__sh;
    s.bot(() => ({}));
    const v0 = s.strider();
    const slide = [];
    let gap = 0;
    let was = v0.feet;
    let high = [99, 0];
    s.sim(26, () => {
      const v = s.strider();
      // a foot stands still, or is on its way: never both at once
      const moved = v.feet.map((f, i) => Math.hypot(...f.map((x, j) => x - was[i][j])));
      if (moved.every((m) => m > 0.02)) gap++;
      slide.push(Math.min(...moved));
      was = v.feet;
      high = [Math.min(high[0], v.high), Math.max(high[1], v.high)];
      return false;
    });
    return { way: v0.way, dist: Math.hypot(...v0.pos.map((x, i) => x - v0.me[i])), known: v0.known, gap, high, moved: Math.hypot(...s.strider().pos.map((x, i) => x - v0.pos[i])), pos: v0.pos.map(Math.round).join() };
  }));
}
note(JSON.stringify(r.map(({ pos: _p, ...x }) => x)));
check(new Set(r.map((x) => x.pos)).size === 4, 'four places it may live, one in each game');
check(r.every((x) => x.way >= 5 && x.moved > 3), 'it has room to walk about in every one of them');
check(r.every((x) => x.dist > 70 && !x.known), 'a good way off, and no marker says where');
check(r.every((x) => x.gap < 60), 'one foot at a time, and the other stands still', r.map((x) => x.gap).join(' '));

step('the hunt');
const N = Number(process.env.N ?? 8);
const all = {};
for (const [who, kind, plan] of [['practised', 'practised', 'stop'], ['newcomer', 'newcomer', 'stop'], ['practised, while it walks', 'practised', 'walk'], ['newcomer, while it walks', 'newcomer', 'walk']]) {
  all[who] = [];
  for (let n = 0; n < N; n++) {
    await k.load(save(n));
    await k.play();
    all[who].push(await hunt(kind, n + 1, plan));
  }
  const a = all[who];
  const mean = (f) => a.reduce((x, y) => x + (f(y) ?? 0), 0) / a.length;
  note(`${who}: found it in ${a.filter((x) => x.found !== null).length}/${N}, ${mean((x) => x.found).toFixed(0)} s, after ${mean((x) => x.turns).toFixed(1)} rings; got it in ${a.filter((x) => x.got).length}/${N}, ${mean((x) => x.secs).toFixed(0)} s, ${mean((x) => x.tries).toFixed(1)} flights up`);
}
check(all.practised.every((x) => x.got), 'a practised player finds it by the rings and gets the probe on one tank of air');
check(all.newcomer.filter((x) => x.found !== null).length >= N * 0.75, 'most newcomers find it by the rings too');
const flights = (w) => all[w].reduce((n, x) => n + x.tries, 0) / Math.max(1, all[w].filter((x) => x.got).length);
check(['practised', 'newcomer'].every((w) => flights(w) * 1.5 < flights(`${w}, while it walks`)), 'whoever flies while its head is up mostly flies in vain', ['practised', 'newcomer'].map((w) => `${w} ${flights(w).toFixed(1)} and ${flights(`${w}, while it walks`).toFixed(1)}`).join(', ') + ' flights for each probe');

step('in the storm');
await k.load(save(1));
await k.play();
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({}));
  s.storm();
  const top = () => s.strider().high;
  const before = top();
  s.sim(12);
  const v = s.strider();
  return { before, state: v.state, high: v.high };
});
check(r.state === 'lie' && r.high < r.before * 0.45, 'it lies down, and its back is less than half as high', JSON.stringify(r));
r = await page.evaluate(() => {
  const s = window.__sh;
  s.goNear('probe');
  s.bot(() => ({}));
  s.sim(30, () => s.strider().state === 'walk' && s.strider().high > 9.5);
  const v = s.strider();
  const a = v.me;
  s.sim(6);
  const w = s.strider();
  return { aboard: v.aboard && w.aboard, went: Math.hypot(...w.me.map((x, i) => x - a[i])), off: Math.hypot(...w.me.map((x, i) => x - w.top[i])) };
});
check(r.aboard && r.went > 6 && r.off < 3, 'whoever is on its back gets up with it, and goes along', JSON.stringify(r));

step('afterwards');
await k.load(save(1, 3));
await k.play();
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({}));
  let ring = false;
  s.sim(10, () => { ring ||= !!s.strider()?.ring; return false; });
  return { there: !!s.strider(), ring };
});
check(r.there && !r.ring, 'it lives on there, without the probe, and is quiet');
await k.load(save(1, 1));
await k.play();
check((await k.sh('strider')) === null, 'nobody meets it before Pip has told of the probe');

await k.done();
