// The sky whale (whale.ts): it comes by itself, dips where the stardust lies, can be jumped onto in time,
// carries you round the world, throws you up with its breath, and leaves you be when you are busy.
// Ridden by simulated players with human limits (see kit.mjs).
import { start } from './kit.mjs';

const k = await start('whale');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
const whale = () => sh('whale');

step('it comes');
let r = await page.evaluate(() => {
  const s = window.__sh;
  const w = s.whale();
  s.putAt(s.whaleWay(w.dips[1] + 30, 25));
  const before = w.visible;
  const waited = s.sim(200, () => s.whale().state !== 'away');
  const came = s.whale();
  const far = Math.hypot(...came.at);
  s.sim(12);
  return { before, waited, far, state: s.whale().state, dips: w.dips.length, round: w.round };
});
check(!r.before && r.waited > 60 && r.waited < 90, 'it comes by itself, a good minute after you land', `${r.waited.toFixed(0)} s`);
check(r.far > 90 && r.state === 'here', 'down from the sky, far round the planet', `${r.far.toFixed(0)} m`);
check(r.dips === 3, 'there are three places with stardust where it dips');
r = await page.evaluate(() => {
  const s = window.__sh;
  // how high its back is over the ground at the middle of each dip, and how low its belly gets over everything
  const R = 60;
  const alt = (q) => Math.hypot(q[0], q[1] + R, q[2]) - R;
  const need = [99, 99, 99];
  let belly = 99;
  s.sim(150, () => {
    const w = s.whale();
    if (w.state !== 'here') return w.state !== 'coming';
    for (const z of [-5, 0, 5]) belly = Math.min(belly, alt(s.whaleSpot(0, -1.3, z)) - alt(s.whaleWay(w.s + z)));
    w.dips.forEach((d, i) => {
      if (w.low > 0.99 && Math.abs(((w.s - d + w.round * 1.5) % w.round) - w.round / 2) < 4) need[i] = Math.min(need[i], alt(s.whaleSpot(0, 1.1, 0)) - alt(s.whaleWay(w.s)));
    });
    return false;
  });
  return { need, belly, state: s.whale().state };
});
check(r.need.every((h) => h > 1.8 && h < 3.5), 'at every dip its back is within a jump (3 m, and a scramble of 1 m)', r.need.map((x) => x.toFixed(1)).join(', '));
check(r.belly > 0, 'and it never touches the ground', `${r.belly.toFixed(2)} m`);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(60, () => s.whale().state === 'away');
  return s.whale();
});
check(r.state === 'away' && r.wait > 140 && !r.visible, 'after two rounds it goes, and stays away for some minutes', `${r.wait.toFixed(0)} s`);

step('jumping on');
/** Waits by the stardust, and when the whale is alongside runs in and jumps. */
const board = ({ kind, seed, dip }) => {
  const s = window.__sh;
  window.__seed(seed);
  s.bot(null);
  s.whaleCome(90);
  const w0 = s.whale();
  const side = seed % 2 ? 5 : -5;
  const wait = window.__aim(kind, s.whaleWay(w0.dips[dip], side));
  s.putAt(wait);
  s.sim(0.1);
  let tries = 0;
  let held = false;
  let off = window.__off(kind);
  const t = window.__human(
    kind,
    190,
    () => {
      const w = s.whale();
      return { at: w.at, low: w.low, to: s.whaleSpot(0, 0, 2.5), v: w.speed };
    },
    (o, me) => {
      const z = o.at[2];
      // they look at the whale coming; how far it is off is judged by eye
      if (o.low < 0.8 || z > 8.5 + off * 5 || z < -7) {
        held = false;
        return Math.hypot(...me.pos.map((x, i) => x - wait[i])) > 1.2 ? { to: wait } : {};
      }
      const jump = me.onGround && Math.abs(o.at[0]) < 4.6;
      if (jump && !held) (tries++, (off = window.__off(kind)));
      const press = jump && !held;
      held = jump;
      return { to: o.to, run: true, jump: press };
    },
    () => s.whale().aboard,
  );
  return { t, tries, done: s.whale().done };
};
for (const kind of ['practised', 'newcomer']) {
  const got = [];
  for (let i = 0; i < 12; i++) got.push(await page.evaluate(board, { kind, seed: 31 + i * 7, dip: i % 3 }));
  const on = got.filter((g) => g.t !== null);
  const jumps = on.map((g) => g.tries).sort((a, b) => a - b);
  note(`${kind}: on its back ${on.length} of 12 visits; jumps needed ${jumps.join(' ')}; seconds ${on.map((g) => g.t.toFixed(0)).join(' ')}`);
  check(on.length >= (kind === 'practised' ? 10 : 6), `${kind} players get on its back`, `${on.length} of 12 visits`);
}
check((await whale()).done.includes('rode'), 'and the first ride is remembered');
r = await page.evaluate(() => {
  const s = window.__sh;
  window.__seed(5);
  s.whaleCome(90);
  // someone who jumps too early, before it is there
  const w0 = s.whale();
  s.putAt(s.whaleWay(w0.dips[0], 3));
  let was = false;
  window.__human('none', 60, () => s.whale(), (w, me) => {
    const j = w.at[2] > 16 && w.at[2] < 30 && me.onGround && !was;
    was = j;
    return { jump: j };
  }, () => s.whale().at[2] < -12 && s.whale().low > 0);
  return { aboard: s.whale().aboard, knocks: s.me().knocks };
});
check(!r.aboard && r.knocks === 0, 'jumping before it is there does not work, and costs nothing');

step('riding');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.whaleCome(200);
  s.sim(12);
  s.whalePut(0, 0.5, -2);
  s.sim(1);
  const a = s.whale();
  let slip = 0;
  let offGround = 0;
  let high = 0;
  s.sim(62, () => {
    const w = s.whale();
    slip = Math.max(slip, Math.hypot(w.at[0] - a.at[0], w.at[2] - a.at[2]));
    if (!s.me().onGround) offGround++;
    high = Math.max(high, s.me().alt);
    return !w.aboard;
  });
  const b = s.whale();
  return { aboard: b.aboard, slip, offGround, high, done: b.done, state: b.state, carried: b.carried };
});
check(r.aboard && r.slip < 0.3 && r.offGround === 0, 'standing still on its back you stay where you are', `${r.slip.toFixed(2)} m of slipping, ${r.offGround} steps off your feet`);
check(r.done.includes('round') && r.carried > 377, 'it carries you all the way round the world', `${r.carried.toFixed(0)} m, up to ${r.high.toFixed(0)} m high`);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.sim(80);
  const stays = s.whale();
  // walk off the side
  s.lookAt(s.whaleSpot(12, 0, 0));
  s.bot(() => ({ my: 1 }));
  s.sim(6, () => !s.whale().aboard);
  const off = !s.whale().aboard;
  s.bot(null);
  s.sim(4, () => s.me().onGround);
  const ground = s.me();
  s.sim(130, () => s.whale().state === 'away');
  return { stays: stays.aboard && stays.state === 'here', gone: stays.gone, off, on: ground.onGround, knocks: ground.knocks, after: s.whale().state };
});
check(r.stays && r.gone > 760, 'it does not leave with somebody on its back', `${r.gone.toFixed(0)} m`);
check(r.off && r.on && r.knocks === 0, 'walking off the side is only a fall');
check(r.after === 'away', 'and then it leaves');

step('the breath and the stardust');
/** Stands on the blowhole, is blown up, steers for a star, and comes down on the back again. */
const dust = ({ kind, seed }) => {
  const s = window.__sh;
  window.__seed(seed);
  s.whaleCome(200);
  s.sim(12);
  s.whalePut(0, 0.3, 0);
  s.sim(0.5);
  let falls = 0;
  let blown = 0;
  let was = false;
  let miss = [0, 0];
  let up = false;
  const t = window.__human(
    kind,
    240,
    () => {
      const w = s.whale();
      return { w, at: w.at };
    },
    (o, me) => {
      const w = s.whale();
      if (!w.aboard) return {};
      const at = w.at; // where they themselves stand they know
      // the star they are after: the lowest one left, or the nearest when up in the air; they aim a little ahead of it
      const stars = o.w.stars.map((q, i) => ({ q, i })).filter((x) => o.w.dust[x.i]);
      if (!stars.length) return {};
      const next = me.onGround || stars[0].i < 2 ? stars[0] : stars.reduce((a, b) => (Math.hypot(a.q[0] - at[0], a.q[2] - at[2]) < Math.hypot(b.q[0] - at[0], b.q[2] - at[2]) ? a : b));
      const inAir = !me.onGround;
      if (inAir && !up) (miss = window.__aim(kind, [0, 0, 0]));
      up = inAir;
      const vy = me.vy;
      if (next.i < 2) {
        // a plain jump, from right under it
        const to = s.whaleSpot(next.q[0] + miss[0] * 0.5, 1, next.q[2] + miss[1] * 0.5);
        const near = Math.hypot(at[0] - next.q[0], at[2] - next.q[2]) < 0.9;
        const j = near && me.onGround && !was;
        was = j;
        return near && me.onGround ? { jump: j } : { to };
      }
      // up on the breath: wait on the hole; once in the air, over to the star, and back to the middle on the way down
      if (me.onGround) return Math.hypot(at[0], at[2] - 5.2) > 0.6 ? { to: s.whaleSpot(0, 1, 5.2) } : {};
      const rising = vy > -1;
      if (rising) return Math.hypot(at[0] - next.q[0], at[2] - next.q[2]) > 0.4 ? { to: s.whaleSpot(next.q[0] + miss[0], 1, next.q[2] + miss[1]) } : {};
      return Math.hypot(at[0], at[2] - 2) > 0.8 ? { to: s.whaleSpot(miss[0], 1, 2) } : {};
    },
    () => {
      const w = s.whale();
      if (w.breath < -0.55 && w.aboard && s.me().alt > w.alt + 4) blown = 1;
      if (!w.aboard) {
        falls++;
        return true;
      }
      return w.dust.every((x) => !x);
    },
  );
  const w = s.whale();
  return { t: w.aboard ? t : null, got: w.dust.filter((x) => !x).length, falls, blown, done: w.done };
};
// (a newcomer falls in about one ride of three: enough rides to see it)
for (const [kind, tries] of [['practised', 8], ['newcomer', 16]]) {
  const got = [];
  for (let i = 0; i < tries; i++) got.push(await page.evaluate(dust, { kind, seed: 11 + i * 5 }));
  note(`${kind}: stardust caught in one ride ${got.map((g) => g.got).join(' ')} of 5; all of it ${got.filter((g) => g.t !== null).length} of ${tries} (${got.filter((g) => g.t).map((g) => `${g.t.toFixed(0)} s`).join(', ')}); fell off ${got.filter((g) => g.falls).length}`);
  // (a fall ends it here; in the game you can jump on again while the whale is still about)
  const mean = got.reduce((n, g) => n + g.got, 0) / got.length;
  if (kind === 'practised') {
    check(mean >= 4 && got.some((g) => g.t !== null), 'practised players catch most of the stardust without falling once, and sometimes all', mean.toFixed(1));
    // (it used to drop whoever flew more than 18 m up, or a little way out past its side, right over its back or not: 23 rides of 32)
    check(got.filter((g) => g.falls).length <= 3, 'and mostly stay on', `${got.filter((g) => g.falls).length} of 8 fell`);
  }
  else check(got.every((g) => g.got >= 1) && got.some((g) => g.falls), 'newcomers catch some of it every time, and fall off now and then', mean.toFixed(1));
  check(got.some((g) => g.blown), `${kind}: its breath throws you up`);
}
check((await whale()).done.includes('dust'), 'catching all of it is remembered');

step('the beat of the breath');
/** On the hole, jumping `at` seconds before the blow (below 0: after it; null: not at all). How fast it throws you up. */
const blow = (at) =>
  page.evaluate((at) => {
    const s = window.__sh;
    s.bot(null);
    s.whaleCome(200);
    s.sim(12);
    s.whalePut(0, 0.2, 5.2);
    s.sim(0.4);
    s.sim(8, () => s.whale().breath > 3);
    s.bot(() => ({ jump: at !== null && s.whale().breath <= at + 1 / 60 }));
    let top = 0;
    s.sim(8, () => {
      if (s.whale().breath > -0.9 && s.whale().breath < -0.5) top = Math.max(top, s.me().vy);
      return top > 0 && s.whale().breath > 3;
    });
    s.bot(null);
    return top;
  }, at);
r = { stand: await blow(null), on: await blow(0.03), late: await blow(-0.05), early: await blow(0.3) };
check(r.on > 19 && r.late > 19, 'a jump on the fourth beat throws you much higher', `${r.on.toFixed(1)} and ${r.late.toFixed(1)} m/s`);
check(r.stand > 14 && r.stand < 17.5 && r.early < 17.5, 'just standing there, or a jump well before it, does not', `${r.stand.toFixed(1)} and ${r.early.toFixed(1)} m/s`);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.whaleCome(200);
  s.sim(12);
  s.whalePut(0, 26, 0);
  s.sim(0.2);
  const high = s.whale().aboard;
  s.whalePut(8, 9, 1);
  s.sim(0.2);
  const out = s.whale().aboard;
  s.lookAt(s.whaleSpot(0, 0, 1));
  s.bot(() => (Math.abs(s.whale().at[0]) > 1 ? { to: s.whaleSpot(0, 0, 1), run: true } : {}));
  s.sim(3, () => s.me().onGround || !s.whale().aboard);
  const back = s.whale().aboard && s.me().onGround;
  s.whalePut(9, 1, 1);
  s.bot(null);
  s.sim(1.5);
  return { high, out, back, down: s.whale().aboard };
});
check(r.high && r.out && r.back && !r.down, 'however high or far out you fly you can steer back; it is a fall when you come down past its side', JSON.stringify(r));
/**
 * Rides for as long as they stay on (at most `secs`): waits on the hole, jumps on the beat of the breath
 * (as far off it as their hands are), goes for a star in the air, and steers back over the whale.
 * `beat: false` is somebody who has not found out about the beat, and just stands there.
 */
const fly = ({ kind, seed, secs = 150, beat = true }) => {
  const s = window.__sh;
  window.__seed(seed);
  s.bot(null);
  s.whaleCome(200);
  s.sim(12);
  s.whalePut(0, 0.3, 3);
  s.sim(0.5);
  let up = false;
  let was = false;
  let miss = [0, 0];
  let off = window.__off(kind);
  let last = null;
  let lifts = 0;
  let high = 0;
  let haul = 0;
  let swarm = 0;
  let vy0 = 0;
  const t = window.__human(
    kind,
    secs,
    () => ({ w: s.whale(), t: s.info().time ?? 0 }),
    (o, me) => {
      const w = s.whale();
      if (!w.aboard) return {};
      const at = w.at; // (where they themselves are they know)
      if (me.vy > vy0 + 5) lifts++, (high += me.vy > 19 ? 1 : 0);
      vy0 = me.vy;
      const inAir = !me.onGround;
      if (inAir && !up) miss = window.__aim(kind, [0, 0, 0]);
      if (!inAir && up) off = window.__off(kind);
      up = inAir;
      const flying = inAir && me.alt > w.alt + 3;
      if (!inAir || !flying) {
        // to the hole; and up on the fourth beat, which the puffs before it let them foresee
        const far = Math.hypot(at[0], at[2] - 5.2);
        if (inAir) return {};
        // while there is time before the next breath: what hangs low is had with a plain jump
        const low = o.w.breath > 2.4 && o.w.stars.find((q, i) => o.w.dust[i] && q[1] < 5);
        if (low) {
          const near = Math.hypot(at[0] - low[0], at[2] - low[2]) < 0.8;
          const press = near && !was;
          was = near;
          return near ? { jump: press } : { to: s.whaleSpot(low[0] + miss[0] * 0.4, 1, low[2] + miss[1] * 0.4) };
        }
        if (far > 0.6) return { to: s.whaleSpot(0, 1, 5.2) };
        const j = beat && w.breath < 1.2 && w.breath + off < 1 / 60;
        const press = j && !was;
        was = j;
        return { jump: press };
      }
      was = false;
      // the star they go for: the nearest one they will still reach; aimed at where it will be, not where it is
      const vel = o.w.stars.map((q, i) => (last && last.length === 5 ? (q[0] - last[i][0]) * 60 : 0));
      last = o.w.stars.map((q) => [...q]);
      const g = 15.2;
      const top = at[1] + (me.vy > 0 ? (me.vy * me.vy) / (2 * g) : 0);
      const stars = o.w.stars.map((q, i) => ({ q: [q[0] + Math.max(-6, Math.min(6, vel[i])) * (kind === 'practised' ? 0.35 : 0.2), q[1], q[2]], i })).filter((x) => o.w.dust[x.i] && x.q[1] - 1 < top + 0.9 && (me.vy > 0 || x.q[1] - 1 < at[1] + 0.6));
      // time to think of the way down
      const left = me.vy < 0 || kind === 'practised' ? (me.vy + Math.sqrt(Math.max(0, me.vy ** 2 + 2 * g * (at[1] - 1.2)))) / g : 9;
      const home = kind === 'practised' ? left < Math.max(0, Math.abs(at[0]) - 1.5, at[2] - 7, -3.5 - at[2]) / 8 + 0.4 : me.vy < 0 && at[1] < 9;
      if (!stars.length || home) return Math.hypot(at[0], at[2] - 3.5) > 0.7 ? { to: s.whaleSpot(miss[0], 1, 3.5 + miss[1]), run: true } : {};
      const d = (x) => Math.hypot(x.q[0] - at[0], x.q[2] - at[2]) - x.q[1] * 0.25;
      const n = stars.reduce((a, b) => (d(a) < d(b) ? a : b));
      return Math.hypot(at[0] - n.q[0], at[2] - n.q[2]) > 0.4 ? { to: s.whaleSpot(n.q[0] + miss[0], 1, n.q[2] + miss[1]), run: true } : {};
    },
    () => {
      const w = s.whale();
      if (w.aboard) (haul = w.haul), (swarm = w.swarm);
      return !w.aboard;
    },
  );
  s.bot(null);
  return { haul, swarm, fell: t !== null, secs: t ?? secs, lifts, high, best: s.whale().best };
};
const rides = {};
const RIDES = 28; // (about 3 in 10 of the practised fall: with 14 rides more than half did by chance, once in thirty times)
for (const kind of ['practised', 'newcomer']) {
  const got = [];
  for (let i = 0; i < RIDES; i++) got.push(await page.evaluate(fly, { kind, seed: 11 + i * 5 }));
  rides[kind] = got;
  note(`${kind}: ${got.map((g) => `${g.haul} ✨${g.fell ? ` (fell after ${g.secs.toFixed(0)} s)` : ''}, on the beat ${g.high} times`).join('; ')}`);
}
const mean = (a) => a.reduce((n, g) => n + g.haul, 0) / a.length;
const fell = (a) => a.filter((g) => g.fell).length;
check(mean(rides.practised) > mean(rides.newcomer) * 1.25, 'practice brings home more stardust in one ride', `${mean(rides.practised).toFixed(1)} and ${mean(rides.newcomer).toFixed(1)}`);
// (in 24 rides each 5 and 9 fell: too few to compare head by head here, but for what they bring home the risk is three times as big)
const risk = (a) => (100 * fell(a)) / (mean(a) * a.length);
check(risk(rides.practised) < risk(rides.newcomer) && fell(rides.practised) <= RIDES / 2, 'and makes the same stardust less of a risk', `${fell(rides.practised)} and ${fell(rides.newcomer)} of ${RIDES} fell within 150 s: ${risk(rides.practised).toFixed(1)} and ${risk(rides.newcomer).toFixed(1)} falls for a hundred`);
// (about one newcomer in a hundred falls at the first breath, measured over 476 rides: "all 28 stay on" failed one time in
// four by chance. At most two may, and half of them must stay on for a minute and a half)
const long = rides.newcomer.map((g) => g.secs).sort((a, b) => a - b);
check(long[2] > 15 && long[RIDES / 2] >= 90 && mean(rides.newcomer) >= 5, 'and a newcomer still has a good ride', rides.newcomer.map((g) => `${g.secs.toFixed(0)} s`).join(', '));
check(rides.practised.some((g) => g.swarm >= 2), 'when all of it is caught a new swarm comes');
r = await whale();
check(r.best >= Math.max(...rides.practised.concat(rides.newcomer).filter((g) => g.fell).map((g) => g.haul)), 'the best ride is remembered', `${r.best}`);

step('when you are busy, and with the board');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.set?.('board', true);
  s.whaleCome(40);
  const g = s.board().lap.gates;
  s.putAt(g[0].p.map((x, i) => x - g[0].t[i] * 6));
  s.lookAt(g[0].p);
  s.sim(0.2);
  s.bot((t) => ({ board: t % 1 < 0.5 && !s.board().on, my: 1, steer: 0 }));
  s.sim(8, () => s.board().lap.running);
  const running = s.board().lap.running;
  s.bot(() => ({ my: 0.4 }));
  let low = 0;
  s.sim(3);
  s.sim(14, () => {
    if (s.board().lap.running) low = Math.max(low, s.whale().low);
    return false;
  });
  s.bot(null);
  return { running, low };
});
check(r.running && r.low < 0.12, 'it keeps high while you ride round the world', `down ${(r.low * 100).toFixed(0)} %`);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.whaleCome(200);
  s.sim(12);
  s.bot(null);
  // on the board, dropped from over its back
  s.whalePut(0, 3, 1);
  if (!s.board().on) (s.bot((t) => ({ board: true })), s.sim(0.05), s.bot(null));
  const on = s.board().on;
  s.sim(2);
  const a = { on: s.board().on, aboard: s.whale().aboard };
  s.bot(() => ({ board: true }));
  s.sim(0.1);
  s.bot(null);
  return { on, a, still: s.board().on };
});
check(!r.a.on && r.a.aboard && !r.still, 'on its back you stand on your feet, not on the board', JSON.stringify(r));
r = await page.evaluate(() => {
  const s = window.__sh;
  // right in its way at a dip, not moving
  s.whaleCome(60);
  const w = s.whale();
  s.sim(1);
  s.putAt(s.whaleWay(w.dips[0], 0.3));
  let under = 0;
  s.sim(25, () => {
    under = Math.min(under, s.me().alt - s.groundAhead(0));
    return s.whale().at[2] < -14;
  });
  return { under, me: s.me().onGround, knocks: s.me().knocks, side: Math.abs(s.whale().at[0]), aboard: s.whale().aboard };
});
check(r.me && r.under > -0.3 && r.side > 2.5, 'somebody in its way is moved gently aside', `${r.side.toFixed(1)} m`);
await sh('save');
check(JSON.stringify((await k.saved()).whale) === '["rode","round","dust"]', 'the save keeps it', JSON.stringify((await k.saved()).whale));
await page.keyboard.press('j');
await page.waitForTimeout(400);
check((await page.textContent('body')).includes('It has carried you round the world'), 'and the log tells of it');
await k.done();
