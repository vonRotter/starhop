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
/**
 * Waits on its way, sets off as it comes, and follows the lights. `heavy`: knows about the weight before a leap;
 * `back`: and lets the wave come up to about that many metres behind first. `reads`: knows nothing, but does what
 * the game says (`advice`) once they have seen it. Neither: a newcomer who heeds nothing.
 */
const surf = ({ kind, heavy, seed, reads = false, back = 0 }) => {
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
  let deaf = false;
  let call = null;
  let close = 0;
  window.__human(
    kind,
    110,
    () => {
      const v = s.serpent();
      return { v, to: s.serpentWay(v.s + (reads ? Math.min(36, Math.max(v.at.z, 4) + 20) : Math.max(v.at.z, 4) + (back ? 13 : 9))) };
    },
    (o, me, now) => {
      if (!s.board().on) return { board: n++ % 2 === 0 };
      const { v } = o;
      // somebody who goes by what the game says does it when they have seen it; one leap in four they do not catch it.
      // (practised: they know the leap themselves, let the wave come up close behind them first, about as close as they mean to)
      const say = reads ? v.advice?.kind : null;
      const near = v.x !== null && v.x > -40 && v.x < 0;
      if (near && call !== 'near') (deaf = window.__rnd() < 0.25), (close = back + (window.__rnd() * 2 - 1) * 3);
      call = near ? 'near' : null;
      if (now > next) (next = now + 2), (aim = window.__aim(kind, [0, 0, 0]));
      if (!on && (reads ? v.advice?.kind !== 'go' && v.at.z > 24 + off : v.at.z > 24 + off)) return {};
      const bear = s.bearing(o.to.map((x, i) => x + aim[i]));
      const far = kind === 'newcomer' ? 17 : 13;
      const leap = v.x !== null && v.x > -14 && v.x < 70;
      return { mx: Math.max(-1, Math.min(1, -bear * 1.6)), my: reads && on && !deaf && (say === 'close' || say === 'brake') ? -1 : back && on && v.x !== null && v.x > -40 && v.x < -18 ? (v.at.z > close ? -1 : v.at.z > close - 2 ? 0 : 1) : back && on && v.x !== null && v.x > 2 && v.at.z > 26 ? -1 : leap || !on ? 1 : v.at.z > far + 6 ? -1 : v.at.z > far ? 0 : 1, tuck: reads ? say === 'heavy' && !deaf : heavy && v.x !== null && v.x > (back ? -20 : -14) && v.x < 2 };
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
for (const [name, a, tries] of [
  ['practised', { kind: 'practised', heavy: true, back: 7 }, 8],
  ['newcomer', { kind: 'newcomer', reads: true }, 8],
  ['heedless', { kind: 'newcomer' }, 8],
]) {
  const got = [];
  for (let i = 0; i < tries; i++) got.push(await page.evaluate(surf, { ...a, seed: 3 + i * 7 }));
  rides[name] = got;
  note(`${name}: ${got.map((g) => (g.on ? `${g.m.toFixed(0)} m (${g.under})` : 'missed it')).join(', ')}`);
}
const mean = (a) => a.reduce((n, g) => n + (g.on ? g.m : 0), 0) / a.length;
check(rides.practised.filter((g) => g.on).length >= 5, 'practised players catch the wave', `${rides.practised.filter((g) => g.on).length} of 8`);
check(rides.newcomer.filter((g) => g.on).length >= 4, 'newcomers catch it about every other time or better', `${rides.newcomer.filter((g) => g.on).length} of 8`);
check(rides.practised.some((g) => g.share >= 1), 'practised players can ride it all the way round the world');
check(rides.practised.some((g) => g.share < 1), 'but not every time');
check(mean(rides.practised) > mean(rides.heedless) * 2, 'practice takes you much further than chance', `${mean(rides.practised).toFixed(0)} m and ${mean(rides.heedless).toFixed(0)} m on average`);
check(mean(rides.newcomer) > mean(rides.heedless) * 2, 'and so does doing what the signals say, even late', `${mean(rides.newcomer).toFixed(0)} m`);
check(rides.newcomer.filter((g) => g.under > 0).length >= 3, 'newcomers get through a leap', `${rides.newcomer.filter((g) => g.under > 0).length} of 8`);
const whole = (a) => a.filter((g) => g.share >= 1).length;
check(whole(rides.newcomer) < whole(rides.practised) && mean(rides.newcomer) < mean(rides.practised), 'but the practised still get further', `all the way round ${whole(rides.newcomer)} and ${whole(rides.practised)} of 8`);
// (whoever missed the wave and rides through the gate does start the race, as they should)
check(rides.practised.every((g) => (!g.on || !g.lap) && g.air > 0.05), 'coming through the first gate on the wave starts no race, and no ride ends for want of air', rides.practised.map((g) => `${g.on ? 'wave' : 'no wave'}${g.lap ? ', race' : ''}, air ${g.air.toFixed(2)}`).join('; '));
r = await sh('serpent');
check(['rode', 'leap', 'whole'].every((w) => r.done.includes(w)), 'the ride, the leap, and the whole way round are remembered', r.done.join(', '));

step('what it tells you');
r = await page.evaluate(() => {
  const s = window.__sh;
  const say = () => document.querySelector('#toast').textContent;
  const cue = () => (document.querySelector('#cue').className ? document.querySelector('#cue').textContent : null);
  s.set('serpent', []);
  s.set('bests', { whale: 0, serpent: 9, comet: 0 });
  // the leap with the longest quiet stretch before it
  const all = s.serpent().leaps;
  const before = all.map((q, i) => (i ? q - all[i - 1] : q + s.serpent().round - all[2]));
  const which = before.indexOf(Math.max(...before));
  const L = all[which];
  const go = (back) => {
    const v0 = s.serpent();
    const at = L - 118;
    s.bot(null);
    if (s.board().on) (s.bot(() => ({ board: true })), s.sim(0.05), s.bot(null));
    s.serpentCome(at - 90);
    s.putAt(s.serpentWay(at));
    s.lookAt(s.serpentWay(at + 8));
    s.setAir(1);
    let n = 0;
    const kinds = [];
    const cues = [];
    let flag = null;
    let first = null;
    s.bot(() => {
      if (!s.board().on) return s.serpent().at.z < 60 ? { board: n++ % 2 === 0 } : {};
      const v = s.serpent();
      if (!v.riding && v.at.z > 25) return {};
      const x = v.x ?? -99;
      const b = s.bearing(s.serpentWay(v.s + Math.max(v.at.z, 4) + 11));
      return { mx: back === 'side' && v.riding ? 1 : Math.max(-1, Math.min(1, -b * 1.6)), my: back === 'slow' && v.riding ? -1 : x > -40 && x < -18 && v.at.z > 7 ? -1 : 1, tuck: back === 'well' && x > -20 && x < 2 };
    });
    let was = false;
    s.sim(back === 'well' ? 20 : 25, () => {
      const v = s.serpent();
      // (what is on the screen is what it said a step ago)
      if (v.advice && kinds[kinds.length - 1] === v.advice.kind && cues.length < kinds.length) cues.push([v.x === null ? null : Math.round(v.x), cue()]);
      if (v.advice && kinds[kinds.length - 1] !== v.advice.kind) (cues.length < kinds.length && cues.push([null, null]), kinds.push(v.advice.kind));
      if (v.riding && flag === null) (flag = v.flag - v.s), (first = v.long[which]);
      if (was && !v.riding) return true;
      was = v.riding;
      return false;
    });
    s.sim(0.05);
    return { kinds, cues, flag, first, toast: say(), best: s.serpent().best, v0: v0.round };
  };
  const out = { well: go('well'), slow: go('slow'), side: go('side') };
  s.bot(null);
  return out;
});
check(['wait', 'go', 'heavy', 'loose'].every((w, i, a) => r.well.kinds.indexOf(w) >= 0 && (i === 0 || r.well.kinds.indexOf(w) > r.well.kinds.indexOf(a[i - 1]))), 'it says to get ready, to go, to be heavy, and to let go, in that order', r.well.kinds.join(', '));
check(r.well.cues.some((c) => c[1]?.includes('heavy')) && r.well.cues.find((c) => c[1]?.includes('heavy'))[0] < -10, 'and says so on the screen well before the leap', JSON.stringify(r.well.cues));
check(Math.abs(r.well.flag - r.well.v0 * 0.09) < 3, 'pennants hang where the best ride ended', `${r.well.flag.toFixed(0)} m on`);
check(/Stay in front/.test(r.slow.toast) && /Steer after the lights/.test(r.side.toast) && /\d+ %/.test(r.side.toast), 'whoever loses the wave is told why, and how far it was', `${r.slow.toast} | ${r.side.toast}`);
check(r.slow.first === 34, 'and the first leap of a ride is a short one');
await page.evaluate(() => (window.__sh.set('serpent', ['rode', 'leap', 'whole']), window.__sh.set('bests', { whale: 0, serpent: 100, comet: 0 })));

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
delete old.bests;
await k.load(old);
await k.play();
await sh('visit', 'dune');
check((await sh('serpent')).done.length === 0, 'a save from before the serpent still loads');
await k.load({ ...old, serpent: ['rode', 'leap', 'whole'], whale: ['rode', 'dust'], comet: ['head', 'round', 'sparks'] });
await k.play();
await sh('visit', 'dune');
r = await sh('serpent');
check(r.best === 100 && r.done.length === 3, 'and whoever had ridden it all the way round before there was a best has it now', `${r.best} %`);
await sh('save');
const kept = await k.saved();
check(kept.bests.whale === 5 && kept.bests.comet === 5 && kept.whale.length === 2 && kept.comet.length === 3, 'the same for the stardust and the sparks, and nothing they had done is lost', JSON.stringify(kept.bests));
await k.done();
