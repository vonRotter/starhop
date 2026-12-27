// The river of light between the planets (river.ts): it leads there, keeps clear of what it must, carries you faster
// the better you hold it, and leaves alone whoever does not want it.
// Flown by simulated players with human limits (see kit.mjs). N=12 for more flights each.
import { start } from './kit.mjs';

const SAVE = { v: 2, where: 'space', shipPos: [2100, 0, 800], shipQuat: [0, 0, 0, 1], target: 'bloom', hyperdrive: true, npc: { pip: { i: 3, acc: false }, bolt: { i: 0, acc: false } } };
const k = await start('river', { save: SAVE });
const { page, check, step, note } = k;
await k.play();
await page.evaluate(() => {
  const s = window.__sh;
  const P = { pebble: [2400, 0, 600, 170], bloom: [-900, 150, 3000, 330], frost: [-3000, -250, -1500, 290], dune: [6200, 400, 5600, 360] };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const add = (a, b, f) => a.map((v, i) => v + b[i] * f);
  const unit = (a) => a.map((v) => v / len(a));
  const c1 = (v) => Math.max(-1, Math.min(1, v));
  /** Puts the ship over `from`, as if it had just come up, with river number `seed` to `to`. */
  const leave = (from, to, seed) => {
    s.set('target', to);
    const d = unit(sub(P[to], P[from]));
    s.shipAt(add(P[from].slice(0, 3), d, P[from][3] * 1.5), P[to].slice(0, 3), 80);
    s.riverSeed(seed);
    s.sim(1 / 60);
    return s.river();
  };
  /**
   * One trip. how: 'river', 'straight' (no notice of the river), or 'none' (there is no river at all). A player
   * looks some way ahead along the river and steers there; a newcomer steers less exactly. Both let the
   * boost go when the river gets away from them.
   */
  const trip = (kind, from, to, how, seed) => {
    window.__seed(seed * 31 + 7);
    const river = leave(from, to, how === 'none' ? null : seed);
    const pts = river.pts;
    const nearest = (p) => {
      let [b, bd] = [0, Infinity];
      pts.forEach((q, i) => {
        const d = len(sub(q, p));
        if (d < bd) [b, bd] = [i, d];
      });
      return b;
    };
    const slip = kind === 'newcomer' ? 0.08 : 0.02;
    const wob = { t: 0, x: 0, y: 0 };
    let [inside, gold, top, frames] = [0, 0, 0, 0];
    const there = () => len(sub(s.river().pos, P[to])) < P[to][3] * 1.2 + 30;
    const secs = window.__human(kind, 60, () => s.river().off, (off, _me, now) => {
      // (where the river runs and how your own ship lies you see ahead of time; how far out you are, late)
      const me = s.river();
      if (now > wob.t) {
        wob.t = now + 0.6;
        [wob.x, wob.y] = [(window.__rnd() * 2 - 1) * slip, (window.__rnd() * 2 - 1) * slip];
      }
      let goal = P[to].slice(0, 3);
      if (how === 'river' && pts.length) {
        const g = nearest(me.pos) + Math.round(Math.max(130, me.speed * (kind === 'newcomer' ? 0.75 : 0.55)) / 24);
        if (g < pts.length) goal = pts[g];
      }
      const d = unit(sub(goal, me.pos));
      const [x, y, z] = [dot(d, me.right) + wob.x, dot(d, me.up) + wob.y, dot(d, me.fwd)];
      const gain = kind === 'newcomer' ? 2.2 : 3;
      return { yaw: z < 0 ? Math.sign(x) : c1(x * gain), pitch: c1(y * gain), roll: c1(me.right[1] * 1.5), thr: 1, boost: z > 0.95 && !(how === 'river' && off > 0.8 && off < 2) };
    }, () => {
      const r = s.river();
      frames++;
      if (r.inside) inside++;
      if (r.flow > 1.5) gold++;
      top = Math.max(top, r.speed);
      return there();
    });
    return { secs: secs ?? 60, ok: secs !== null, inside: inside / frames, gold: gold / frames, top };
  };
  window.__river = { P, leave, trip, sub, len, dot };
});

step('where it runs');
let r = await page.evaluate(() => {
  const { P, leave, len, sub } = window.__river;
  const out = { sun: 9999, planet: 9999, race: 9999, n: 0, bend: 9999, same: 0 };
  let last = '';
  for (const from of Object.keys(P))
    for (const to of Object.keys(P))
      if (from !== to)
        for (let seed = 1; seed <= 12; seed++) {
          const v = leave(from, to, seed);
          if (!v.pts.length) continue;
          out.n++;
          const key = JSON.stringify(v.pts[40]);
          if (key === last) out.same++;
          last = key;
          out.sun = Math.min(out.sun, v.sun);
          v.pts.forEach((p, i) => {
            for (const id of Object.keys(P)) out.planet = Math.min(out.planet, len(sub(p, P[id])) - P[id][3] * 1.2 - (id === to || id === from ? 0 : v.r[i]));
            out.race = Math.min(out.race, len(sub(p, P.pebble)) - v.r[i]);
            if (i > 1 && i < v.pts.length - 2) {
              const [e, f] = [sub(p, v.pts[i - 2]), sub(v.pts[i + 2], p)];
              out.bend = Math.min(out.bend, len(e) / Math.max(Math.acos(Math.min(1, window.__river.dot(e, f) / len(e) / len(f))), 1e-6));
            }
          });
        }
  return out;
});
note(JSON.stringify(r));
check(r.n >= 100 && r.same === 0, 'there is a river between any two planets, and another one every time', `${r.n} laid`);
check(r.sun > 570 + 110, 'none goes through the heat of the sun', `${Math.round(r.sun)} m`);
check(r.planet > 0, 'nor through a planet on the way');
check(r.race > 640, 'and none through the ring race', `${Math.round(r.race)} m from Pebble`);
check(r.bend > 400, 'it bends, and has no corners', `${Math.round(r.bend)} m`);

step('with it, past it, and without it');
const N = Number(process.env.N ?? 12);
const runs = await page.evaluate((N) => {
  const { trip } = window.__river;
  const ways = [['pebble', 'bloom'], ['bloom', 'pebble'], ['frost', 'bloom'], ['pebble', 'frost']];
  const out = {};
  for (const kind of ['practised', 'newcomer'])
    for (const how of ['none', 'straight', 'river']) out[`${kind} ${how}`] = Array.from({ length: N * 4 }, (_, i) => trip(kind, ...ways[i % 4], how, 100 + i));
  return out;
}, N);
const mean = (a, f) => a.reduce((n, x) => n + f(x), 0) / a.length;
for (const [who, a] of Object.entries(runs)) note(`${who}: ${mean(a, (x) => x.secs).toFixed(1)} s (${Math.min(...a.map((x) => x.secs)).toFixed(0)}-${Math.max(...a.map((x) => x.secs)).toFixed(0)}), in the river ${Math.round(100 * mean(a, (x) => x.inside))} % of the time, at its fastest ${Math.round(100 * mean(a, (x) => x.gold))} %, top speed ${Math.round(mean(a, (x) => x.top))}`);
const T = (who) => mean(runs[who], (x) => x.secs);
check(Object.values(runs).flat().every((x) => x.ok), 'everybody gets there, whichever way');
check(T('practised river') < T('practised none') * 0.8, 'whoever holds the river gets there much sooner than without one', `${T('practised river').toFixed(1)} and ${T('practised none').toFixed(1)} s`);
check(T('newcomer river') < T('newcomer none'), 'a newcomer gains by it too', `${T('newcomer river').toFixed(1)} and ${T('newcomer none').toFixed(1)} s`);
check(T('practised river') < T('practised straight') - 0.5, 'flying straight on through it is not as good as following it', `${T('practised straight').toFixed(1)} s`);
check(mean(runs['practised river'], (x) => x.gold) > mean(runs['newcomer river'], (x) => x.gold), 'and a practised pilot has more of its fastest', `${Math.round(100 * mean(runs['practised river'], (x) => x.gold))} and ${Math.round(100 * mean(runs['newcomer river'], (x) => x.gold))} %`);

step('nobody has to');
r = await page.evaluate(() => {
  const s = window.__sh;
  const { leave, P, len, sub } = window.__river;
  leave('pebble', 'bloom', 5);
  s.bot(() => ({}));
  s.set('target', 'frost');
  s.sim(1);
  const turned = s.river().to;
  // the planets are leafed through: one river, for the last of them
  // straying far off: after a while there is a new one ahead
  const old = JSON.stringify(s.river().pts[5]);
  s.shipAt([2400, 2600, 600], P.frost.slice(0, 3), 100);
  s.sim(6);
  const v = s.river();
  s.bot(null);
  // Dune lies behind the storm: no river leads into it without the hyperdrive
  s.set('hyperdrive', false);
  s.set('target', 'dune');
  s.sim(1);
  const dune = s.river().to;
  s.set('hyperdrive', true);
  return { turned, moved: JSON.stringify(v.pts[5]) !== old, ahead: v.pts.length ? len(sub(v.pts[0], v.pos)) : null, dune };
});
check(r.turned === 'frost', 'another planet chosen, another river');
check(r.moved && r.ahead < 900, 'whoever strays far from it finds a new one ahead', JSON.stringify(r));
check(r.dune === null, 'none leads into the storm without the hyperdrive');

await k.done();
