// The sand serpent of Dune (serpent.ts): it comes after a storm, its wave is ground that moves, you can
// ride it on the glide board if you are going fast enough when it reaches you, and it leaps over you.
// Ridden by simulated players with human limits (see kit.mjs).
import { start } from './kit.mjs';

const k = await start('serpent');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
await page.evaluate(() => {
  window.__sh.set('board', true);
  window.__sh.set('upgrades', ['suit']);
});
await sh('visit', 'dune');
const R = 105;

step('it comes after a storm');
let r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(20);
  const before = s.serpent().state;
  s.storm();
  s.sim(60, () => s.serpent().state !== 'away');
  const v = s.serpent();
  const storm = s.info().storm.phase;
  s.sim(60);
  return { before, after: v.state, storm, later: s.serpent().state, stormLater: s.info().storm.phase };
});
check(r.before === 'away' && r.after === 'coming', 'it lies still until a sandstorm has blown over', JSON.stringify(r));
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(120, () => s.serpent().state === 'away');
  const v = s.serpent();
  return { state: v.state, laps: v.gone / v.round, visible: v.visible };
});
check(r.state === 'away' && r.laps >= 2 && !r.visible, 'and dives for good after two rounds with nobody on its wave', r.laps.toFixed(2));

step('its way');
r = await page.evaluate((R) => {
  const s = window.__sh;
  const v = s.serpent();
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let uneven = 0;
  let turn = 0;
  let steep = 0;
  let pad = 999;
  const alt = (q) => Math.hypot(q[0], q[1] + R, q[2]) - R;
  let was = null;
  for (let q = 0; q < v.round; q += 2) {
    const a = s.serpentWay(q);
    const b = s.serpentWay(q + 2);
    uneven = Math.max(uneven, Math.abs(D(a, b) - 2));
    steep = Math.max(steep, Math.abs(alt(b) - alt(a)) / 2);
    // (its heading over the ground: hills do not count as bends)
    const u = [b[0], b[1] + R, b[2]].map((x) => x / Math.hypot(b[0], b[1] + R, b[2]));
    const e = b.map((x, i) => x - a[i]);
    const eu = e[0] * u[0] + e[1] * u[1] + e[2] * u[2];
    const f = e.map((x, i) => x - eu * u[i]);
    const h = f.map((x) => x / Math.hypot(...f));
    if (was) turn = Math.max(turn, Math.acos(Math.min(1, h[0] * was[0] + h[1] * was[1] + h[2] * was[2])) / 2);
    was = h;
    pad = Math.min(pad, D(a, [0, 0, 0]));
  }
  // something solid where you ride: the wave is ridden within about 3 m of the line
  const hard = [];
  for (let q = 0; q < v.round; q += 2) for (const x of [-3, 0, 3]) if (s.solidAt(s.serpentWay(q, x))) hard.push(`${Math.round(q)}/${x}`);
  const L = v.leaps;
  return { uneven, turn, steep, pad, hard, leaps: L.length, apart: Math.min(L[1] - L[0], L[2] - L[1], L[0] + v.round - L[2]) };
}, R);
check(r.hard.length === 0, 'nothing solid stands where you ride', r.hard.join(' '));
check(r.turn < 0.09 && r.uneven < 0.8, 'it has no sudden bends', `${((r.turn * 180) / Math.PI).toFixed(1)}° a metre`);
check(r.pad > 20, 'and keeps away from the landing pad', `${r.pad.toFixed(0)} m`);
check(r.leaps === 3 && r.apart > 120, 'it leaps in three places, well apart', `${r.apart.toFixed(0)} m`);

step('on foot, and standing still');
r = await page.evaluate(() => {
  const s = window.__sh;
  const L = s.serpent().leaps[0];
  s.serpentCome(L - 200);
  s.putAt(s.serpentWay(L - 60));
  const a0 = s.me().alt;
  let hi = 0;
  let under = 0;
  // a Scuttle may charge at anyone who stands about on Dune: that knock is not the wave's
  let had = s.me().knocks;
  let own = 0;
  const by = [];
  s.sim(20, () => {
    const n = s.me().knocks;
    if (n > had) {
      const d = Math.min(99, ...s.minds().filter((c) => c.species === 'scuttle').map((c) => c.dist));
      by.push(+d.toFixed(1));
      if (d > 6) own++;
      had = n;
    }
    hi = Math.max(hi, s.me().alt - a0);
    under = Math.min(under, s.me().alt - s.groundAhead(0));
    return s.serpent().at.z < -16;
  });
  s.sim(2);
  const on = s.serpent().riding;
  return { hi, under, end: Math.abs(s.me().alt - a0), knocks: own, by, on };
});
check(r.hi > 2 && r.end < 1.5 && r.under > -0.2 && r.knocks === 0, 'on foot the wave lifts you and sets you down again', `${r.hi.toFixed(1)} m up, ${r.end.toFixed(1)} m off afterwards, ${r.under.toFixed(2)} under, ${r.by.length ? `a Scuttle ${r.by.join(', ')} m away knocked` : 'no knocks'}`);
check(!r.on, 'and does not take you along');
r = await page.evaluate(() => {
  const s = window.__sh;
  let on = 0;
  // (twelve times, a little differently each time: it used to count as riding about one time in ten)
  for (let i = 0; i < 12; i++) {
    if (s.board().on) (s.bot(() => ({ board: true })), s.sim(0.05), s.bot(null));
    s.sim(0.3 + i * 0.37);
    const L = s.serpent().leaps[0];
    s.serpentCome(L - 200);
    s.putAt(s.serpentWay(L - 60));
    s.lookAt(s.serpentWay(L - 50));
    s.setAir(1);
    s.sim(0.05);
    let n = 0;
    let was = false;
    s.bot(() => (s.board().on ? {} : { board: n++ % 2 === 0 }));
    s.sim(20, () => ((was ||= s.serpent().riding), s.serpent().at.z < -16));
    s.bot(null);
    if (was) on++;
  }
  return { on };
});
check(r.on === 0, 'a board that lies still is passed by as well', `${r.on} of 12`);
r = await page.evaluate(() => {
  const s = window.__sh;
  const L = s.serpent().leaps[0];
  const at = s.serpentWay(L - 60);
  const was = s.parkShip(at);
  s.serpentCome(L - 200);
  let up = 0;
  const h0 = s.heightHere(at);
  s.sim(20, () => ((up = Math.max(up, s.heightHere(at) - h0)), s.serpent().s > L - 50));
  s.parkShip(was);
  return { up };
});
check(r.up < 0.05, 'the sand stays calm where the ship stands', `${r.up.toFixed(2)} m`);

step('riding the wave');
/** Waits on its way, sets off as it comes, and follows the lights; goes heavy before a leap if they know how. */
const surf = ({ kind, heavy, seed }) => {
  const s = window.__sh;
  window.__seed(seed);
  let z = seed * 7919;
  Math.random = () => ((z = (z * 48271) % 2147483647) / 2147483647);
  s.bot(null);
  const round = s.serpent().round;
  const at = ((seed * 131) % round) + 70;
  s.serpentCome(at - 130);
  s.putAt(s.serpentWay(at));
  s.lookAt(s.serpentWay(at + 8));
  s.setAir(1); // (each ride with a tank of its own)
  s.sim(0.05);
  const off = window.__off(kind) * 40;
  const knocks = s.me().knocks;
  let on = false;
  let aim = [0, 0, 0];
  let next = 0;
  let n = 0;
  let secs = 0;
  let air = 1;
  window.__human(
    kind,
    110,
    () => {
      const v = s.serpent();
      return { v, to: s.serpentWay(v.s + Math.max(v.at.z, 4) + 9) };
    },
    (o, me, now) => {
      if (!s.board().on) return { board: n++ % 2 === 0 };
      const { v } = o;
      if (now > next) (next = now + 2), (aim = window.__aim(kind, [0, 0, 0]));
      if (!on && v.at.z > 24 + off) return {};
      const bear = s.bearing(o.to.map((x, i) => x + aim[i]));
      const far = kind === 'newcomer' ? 17 : 13;
      const leap = v.x !== null && v.x > -14 && v.x < 70;
      return { mx: Math.max(-1, Math.min(1, -bear * 1.6)), my: leap || !on ? 1 : v.at.z > far + 6 ? -1 : v.at.z > far ? 0 : 1, tuck: heavy && v.x !== null && v.x > -14 && v.x < 2 };
    },
    () => {
      const v = s.serpent();
      secs += 1 / 60;
      air = Math.min(air, s.info().air);
      if (v.riding) on = true;
      return on ? !v.riding || v.state !== 'here' && v.state !== 'coming' : v.at.z < -25 || secs > 30;
    },
  );
  const v = s.serpent();
  s.bot(null);
  return { on, m: v.carried, share: v.carried / v.round, under: v.under, lap: s.board().lap.running, knocks: s.me().knocks - knocks, air };
};
const rides = {};
for (const [kind, heavy, tries] of [['practised', true, 8], ['newcomer', false, 8]]) {
  const got = [];
  for (let i = 0; i < tries; i++) got.push(await page.evaluate(surf, { kind, heavy, seed: 3 + i * 7 }));
  rides[kind] = got;
  note(`${kind}: ${got.map((g) => (g.on ? `${g.m.toFixed(0)} m (${g.under})` : 'missed it')).join(', ')}`);
}
const mean = (a) => a.reduce((n, g) => n + (g.on ? g.m : 0), 0) / a.length;
check(rides.practised.filter((g) => g.on).length >= 5, 'practised players catch the wave', `${rides.practised.filter((g) => g.on).length} of 8`);
check(rides.newcomer.filter((g) => g.on).length >= 4, 'newcomers catch it about every other time or better', `${rides.newcomer.filter((g) => g.on).length} of 8`);
check(rides.practised.some((g) => g.share >= 1), 'practised players can ride it all the way round the world');
check(rides.practised.some((g) => g.share < 1), 'but not every time');
check(mean(rides.practised) > mean(rides.newcomer) * 2, 'practice takes you much further', `${mean(rides.practised).toFixed(0)} m and ${mean(rides.newcomer).toFixed(0)} m on average`);
// (whoever missed the wave and rides through the gate does start the race, as they should)
check(rides.practised.every((g) => (!g.on || !g.lap) && g.air > 0.05), 'coming through the first gate on the wave starts no race, and no ride ends for want of air', rides.practised.map((g) => `${g.on ? 'wave' : 'no wave'}${g.lap ? ', race' : ''}, air ${g.air.toFixed(2)}`).join('; '));
r = await sh('serpent');
check(['rode', 'leap', 'whole'].every((w) => r.done.includes(w)), 'the ride, the leap, and the whole way round are remembered', r.done.join(', '));

step('when you are busy, and afterwards');
r = await page.evaluate(() => {
  const s = window.__sh;
  const L = s.serpent().leaps[0];
  s.serpentCome(L + 90);
  // off the board first: it would keep the way it points
  if (s.board().on) (s.bot(() => ({ board: true })), s.sim(0.05), s.bot(null));
  s.sim(5);
  const g = s.board().lap.gates;
  s.putAt(g[0].p.map((x, i) => x - g[0].t[i] * 6));
  s.lookAt(g[0].p);
  s.sim(0.2);
  let n = 0;
  s.bot(() => ({ board: !s.board().on && n++ % 2 === 0, my: 1 }));
  s.sim(8, () => s.board().lap.running);
  const running = s.board().lap.running;
  s.sim(14, () => s.serpent().state === 'away');
  s.bot(null);
  return { running, state: s.serpent().state };
});
check(r.running && r.state === 'away', 'it dives when you start a ride through the gates', JSON.stringify(r));
await sh('save');
check(JSON.stringify([...((await k.saved()).serpent ?? [])].sort()) === '["leap","rode","whole"]', 'the save keeps it');
await page.keyboard.press('j');
await page.waitForTimeout(400);
check((await page.textContent('body')).includes('You rode one wave round the world'), 'and the log tells of it');
const old = await k.saved();
delete old.serpent;
delete old.whale;
await k.load(old);
await k.play();
await sh('visit', 'dune');
check((await sh('serpent')).done.length === 0, 'a save from before the serpent still loads');
await k.done();
