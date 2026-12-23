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
for (const kind of ['practised', 'newcomer']) {
  const got = [];
  for (let i = 0; i < 8; i++) got.push(await page.evaluate(dust, { kind, seed: 11 + i * 5 }));
  note(`${kind}: stardust caught in one ride ${got.map((g) => g.got).join(' ')} of 5; all of it ${got.filter((g) => g.t !== null).length} of 8 (${got.filter((g) => g.t).map((g) => `${g.t.toFixed(0)} s`).join(', ')}); fell off ${got.filter((g) => g.falls).length}`);
  // (a fall ends it here; in the game you can jump on again while the whale is still about)
  const mean = got.reduce((n, g) => n + g.got, 0) / got.length;
  if (kind === 'practised') check(mean >= 4 && got.some((g) => g.t !== null), 'practised players catch most of the stardust without falling once, and sometimes all', mean.toFixed(1));
  else check(got.every((g) => g.got >= 1) && got.some((g) => g.falls), 'newcomers catch some of it every time, and fall off now and then', mean.toFixed(1));
  check(got.some((g) => g.blown), `${kind}: its breath throws you up`);
}
check((await whale()).done.includes('dust'), 'catching all of it is remembered');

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
