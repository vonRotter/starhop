// The glide board (board.ts) and the rides round each world (lap.ts), ridden by simulated players
// with human limits (see kit.mjs): picking it up, what the hills give and take, and what it costs
// to do it badly.
import { start } from './kit.mjs';

const k = await start('board');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
const board = () => sh('board');
const PLANETS = ['pebble', 'bloom', 'frost', 'dune'];
const only = process.argv[2];

/** Rides one lap; style: 'hills' uses the weight, 'plain' never does, 'held' never lets go. */
const ride = ({ kind, style, seed, secs }) => {
  const sh = window.__sh;
  window.__seed(seed);
  // the same creatures, storms, and geysers every time
  let z = seed * 7919;
  Math.random = () => ((z = (z * 48271) % 2147483647) / 2147483647);
  const B = () => sh.board();
  const G = B().lap.gates;
  // 14 m before the first gate, facing it
  const back = G[0].p.map((x, i) => x - G[0].t[i] * 14);
  sh.bot(null);
  sh.putAt(back);
  sh.lookAt(G[0].p);
  sh.sim(0.1);
  let aim = [0, 0, 0];
  let last = -1;
  let crashes = 0;
  let was = sh.me().knocks;
  const far0 = B().far;
  const where = [];
  // they look as far ahead as they know they are slow to react
  const lead = { none: 0, practised: 0.25, newcomer: 0.45 }[kind];
  let top = 0;
  let air = 0;
  let side = 0;
  let sideTill = 0;
  let started = false;
  const miss = [];
  const stuck = [];
  let slow = 0;
  let bestAir = 1;
  const t = window.__human(
    kind,
    secs,
    () => {
      const b = B();
      const near = sh.boardSees();
      return { b, bear: sh.bearing(b.lap.next.map((x, i) => x + aim[i])), d: Math.hypot(...b.lap.next.map((x, i) => x - sh.me().pos[i])), here: sh.groundAhead(lead * b.v), a: sh.groundAhead(lead * b.v + 1.6), near };
    },
    (s, me, now) => {
      const b = B();
      if (b.lap.running) started = true;
      if (me.knocks > was) (crashes++, (was = me.knocks), where.push(b.lap.passed));
      if (now % 0.5 < 0.02) bestAir = Math.min(bestAir, sh.info().air);
      slow = b.on && b.v < 1.5 && started ? slow + 1 / 60 : 0;
      if (slow > 4 && stuck.length < 4) (stuck.push({ map: sh.info().pos, v: b.v, near: s.near, bear: s.bear, d: s.d, here: sh.groundAhead(0), a: sh.groundAhead(1.5), g: me.onGround, water: sh.info().swim, biome: sh.info().biome }), (slow = -20));
      top = Math.max(top, b.v);
      if (!me.onGround) air += 1 / 60;
      if (b.lap.missed > miss.length) miss.push(b.lap.passed);
      if (b.lap.passed !== last) {
        last = b.lap.passed;
        const off = window.__aim(kind, [0, 0, 0]);
        aim = off;
      }
      if (!b.on) return { board: me.stun <= 0 && Math.floor(now * 4) % 2 === 0 };
      // towards the gate, round what is in the way
      let want = -s.bear * 1.3;
      if (s.near.way && s.near.d < s.d && s.near.d < 4 + b.v * 0.8) (side = s.near.way), (sideTill = now + 0.12);
      if (now < sideTill) want = side;
      const down = s.a < s.here - 0.12;
      const up = s.a > s.here + 0.05;
      const tuck = style === 'held' ? true : style === 'plain' ? false : down && !up;
      return { mx: me.onGround ? Math.max(-1, Math.min(1, want)) : 0, my: Math.abs(s.bear) > 0.8 && b.v > 6 ? -1 : kind === 'newcomer' && b.v > 9 ? 0 : 1, tuck };
    },
    () => started && !B().lap.running,
  );
  const b = B();
  return { t: t === null ? null : Math.round(b.lap.total * 10) / 10, passed: b.lap.passed, count: b.lap.count, missed: b.lap.missed, miss, crashes, stuck, why: [...sh.info().toast].join(''), ranOut: Math.round(b.lap.time), airLeft: sh.info().air, bestAir, where, avg: Math.round((b.far - far0) / Math.max(1, b.lap.time) * 10) / 10, m: Math.round(b.far - far0), top: Math.round(top * 10) / 10, air: Math.round(air) };
};
if (process.env.PROBE) {
  await page.evaluate(() => window.__sh.set('board', true));
  for (const p of PLANETS) {
    if (only && only !== p) continue;
    await sh('visit', p);
    await page.evaluate(() => window.__sh.set('upgrades', ['suit']));
    for (const [kind, style] of [['none', 'plain'], ['none', 'hills'], ['practised', 'plain'], ['practised', 'hills'], ['practised', 'held'], ['newcomer', 'plain'], ['newcomer', 'hills']]) {
      const r = [];
      for (let i = 0; i < 3; i++) r.push(await page.evaluate(ride, { kind, style, seed: 5 + i * 31, secs: 200 }));
      for (const x of r) for (const q of x.stuck) note(`   stuck ${JSON.stringify(q)}`);
      note(`${p} ${kind} ${style}: ${r.map((x) => `${x.t}s ${x.passed}/${x.count} miss ${x.missed}[${x.miss}] crash ${x.crashes}[${x.where}] avg ${x.avg} of ${x.m} m top ${x.top} air ${x.air}`).join(' | ')}`);
    }
  }
  await k.done();
}

const has = (o, want) => Object.entries(want).every(([a, b]) => o[a] === b);
const at = (fn, arg) => page.evaluate(fn, arg);
/** On the board, at a place, facing another, already moving. */
const onBoard = () => at(() => {
  const sh = window.__sh;
  let n = 0;
  sh.bot(() => (sh.board().on ? {} : { board: n++ % 2 === 0 }));
  sh.sim(1, () => sh.board().on);
  sh.bot(null);
  return sh.board().on;
});

// ------------------------------------------------------------------ getting it
step('Pebble: the board on its stand');
check(!(await board()).has, 'a new game starts without the board');
check(!(await onBoard()), 'nothing to step onto before it is found');
check(!(await board()).lap.gates.some((g) => g.shown), 'and no gates in sight');
await at(() => {
  const sh = window.__sh;
  const st = sh.board().stand;
  sh.putAt(sh.along(st, [0, 0, 0], 2));
  sh.lookAt(st);
  sh.sim(0.5);
});
check((await sh('markers')).length >= 0 && (await page.evaluate(() => document.getElementById('prompt').textContent)).includes('glide board'), 'the stand asks if you want it');
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.board().has, null, { timeout: 8000 }).catch(() => {});
check((await board()).has, 'E takes it');
check((await board()).lap.gates.filter((g) => g.shown).length === 1, 'the first gate of the ride stands there now, and only that one');
await page.keyboard.press('KeyQ');
await page.waitForFunction(() => window.__sh.board().on, null, { timeout: 8000 }).catch(() => {});
check((await board()).on, 'Q steps on');
const text = await page.evaluate(() => document.getElementById('controls').textContent);
check(text.includes('heavy') && text.includes('Step off'), 'the key list shows what the keys do on the board', text.slice(0, 80));
await page.keyboard.press('KeyQ');
await page.waitForFunction(() => !window.__sh.board().on, null, { timeout: 8000 }).catch(() => {});
check(!(await board()).on, 'and off again');

// ------------------------------------------------------------------ how it moves
step('How it moves');
// one big wave: over it with and without the weight
const wave = (when) => at((when) => {
  const sh = window.__sh;
  const L = sh.board().lap;
  // the big waves stand alone: farthest from their neighbours
  const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const w = [...L.waves].sort((a, b) => Math.min(...L.waves.filter((x) => x !== b).map((x) => D(b, x))) - Math.min(...L.waves.filter((x) => x !== a).map((x) => D(a, x))))[0];
  const g = L.gates.map((q) => q.p).sort((a, b) => D(a, w) - D(b, w))[0];
  sh.bot(null);
  const from = sh.along(w, g, 12);
  sh.putAt(from);
  sh.lookAt(w);
  let n = 0;
  let air = 0;
  let past = 0;
  let v = 0;
  sh.bot(() => {
    const b = sh.board();
    if (!b.on) return { board: n++ % 2 === 0 };
    const down = sh.groundAhead(1) < sh.groundAhead(-0.6);
    const up = sh.groundAhead(1) > sh.groundAhead(-0.6);
    air = Math.max(air, b.air);
    return { my: 1, mx: 0, tuck: when === 'down' ? down && !up : when === 'up' ? up : false };
  });
  sh.sim(8, () => {
    const b = sh.board();
    const d = D(sh.me().pos, w);
    if (d < 3) past = 1;
    if (past && d > 10.5) {
      v = b.v;
      return true;
    }
    return false;
  });
  sh.bot(null);
  return { v: Math.round(v * 10) / 10, air: Math.round(air * 100) / 100 };
}, when);
await sh('visit', 'dune');
const w0 = await wave('never');
const w1 = await wave('down');
const w2 = await wave('up');
note(`off the big wave on Dune: no weight ${w0.v} m/s, heavy going down ${w1.v}, heavy going up ${w2.v}; in the air ${w0.air}, ${w1.air}, and ${w2.air} s`);
check(w1.v > w0.v + 2, 'being heavy down the slope gives speed');
check(w2.v < w1.v - 2, 'being heavy up it does not');

const jump = (steer) => at((steer) => {
  const sh = window.__sh;
  const L = sh.board().lap;
  sh.bot(null);
  sh.putAt(L.gates[0].p);
  sh.lookAt(L.gates[1].p);
  let n = 0;
  let t0 = -1;
  let v0 = 0;
  const n0 = sh.board().landings.length;
  sh.bot((t) => {
    const b = sh.board();
    if (!b.on) return { board: n++ % 2 === 0 };
    const me = sh.me();
    if (t0 < 0 && b.v > 10 && me.onGround) {
      t0 = t;
      v0 = b.v;
      return { my: 1, jump: true };
    }
    if (t0 < 0) return { my: 1 };
    // let go for a moment, then hold: that is a spin
    const a = t - t0;
    return { mx: steer === 'turn' ? (a > 0.05 && a < 0.5 ? 1 : 0) : steer === 'held' ? (a > 0.05 ? 1 : 0) : 0 };
  });
  sh.sim(10, () => t0 > 0 && sh.me().onGround && sh.board().air === 0 && sh.board().landings.some((x) => x.air > 0.4) && sh.board().v !== v0 && sh.info().t - t0 > 0.4);
  sh.bot(null);
  const l = sh.board().landings.filter((x) => x.air > 0.4).slice(-1)[0];
  void n0;
  return { ...l, v0: Math.round(v0 * 10) / 10, v: Math.round(sh.board().v * 10) / 10 };
}, steer);
await sh('visit', 'pebble');
const j0 = await jump('no');
await sh('visit', 'pebble');
const j1 = await jump('turn');
note(`a jump on Pebble: ${JSON.stringify(j0)}; with a turn: ${JSON.stringify(j1)}`);
check(j0.air > 0.7 && j0.how !== 'sideways', 'a jump on Pebble is long, and lands straight by itself');
check(j1.turns === 1 && j1.v > j0.v + 1, 'a full turn in the air gives speed');
let bad = null;
for (const p of ['bloom', 'frost', 'dune']) {
  await sh('visit', p);
  const j = await jump('held');
  if (j.how === 'sideways') bad = j;
  note(`${p}: turning until it lands: ${JSON.stringify(j)}`);
}
check(!!bad && bad.v < bad.v0 * 0.75, 'landing sideways costs half the speed');

step('From a standstill');
const climbs = [];
for (const p of PLANETS) {
  await sh('visit', p);
  climbs.push(await at((heavy) => {
    const sh = window.__sh;
    const L = sh.board().lap;
    let worst = 99;
    for (const w of L.waves) {
      // at the foot of a wave, facing it, not moving
      const g = L.gates.map((q) => q.p).sort((a, b) => Math.hypot(a[0] - w[0], a[1] - w[1], a[2] - w[2]) - Math.hypot(b[0] - w[0], b[1] - w[1], b[2] - w[2]))[0];
      sh.bot(null);
      sh.putAt(sh.along(w, g, 4.5));
      sh.lookAt(w);
      if (sh.info().where === 'dune') sh.storm();
      let n = 0;
      sh.bot(() => (sh.board().on ? { my: 1, tuck: heavy } : { board: n++ % 2 === 0 }));
      const f0 = sh.board().far;
      sh.sim(3);
      worst = Math.min(worst, sh.board().far - f0);
    }
    sh.bot(null);
    return Math.round(worst * 10) / 10;
  }, true));
}
check(climbs.every((x) => x > 5), 'pushing gets you over any wave (4.5 m to the top) from a standstill, even heavy', `at least ${climbs.join(', ')} m in 3 s`);

step('What it runs into, and where it does not go');
const hit = await at(() => {
  const sh = window.__sh;
  const me = sh.me();
  const S = sh.solids().filter((c) => c.top - c.bottom > 2 && c.r > 0.5 && c.r < 4);
  void me;
  const inv = JSON.stringify(sh.info().inv);
  for (const c of S.slice(0, 40)) {
    const w = [c.p[0], c.p[2]];
    const l = Math.hypot(...w);
    if (l < 30 || l > 200) continue;
    if (c.top < sh.groundAt(...w) + 1.5) continue;
    sh.bot(null);
    const q = sh.world(w[0], w[1]);
    const from = sh.along(q, [0, 0, 0], 26);
    sh.putAt(from);
    sh.lookAt(q);
    const k0 = sh.me().knocks;
    let n = 0;
    sh.bot(() => (sh.board().on ? { my: 1, mx: Math.max(-1, Math.min(1, -2 * sh.bearing(q))) } : sh.me().knocks > k0 ? {} : { board: n++ % 2 === 0 }));
    sh.sim(5, () => sh.me().knocks > k0);
    if (sh.me().knocks > k0) {
      const on = sh.board().on;
      sh.sim(2);
      sh.bot(null);
      return { on, lost: JSON.stringify(sh.info().inv) !== inv, ground: sh.me().onGround };
    }
  }
  return null;
});
check(!!hit && !hit.on && !hit.lost && hit.ground, 'riding straight into something solid throws you off, and costs nothing from the bag', JSON.stringify(hit));

await sh('visit', 'pebble');
const inTrial = await at(() => {
  const sh = window.__sh;
  sh.putAt(sh.trials().list.find((t) => t.id === 'hops').start);
  sh.sim(0.3);
  const running = sh.trials().list.find((t) => t.id === 'hops').running;
  let n = 0;
  sh.bot(() => ({ board: n++ % 2 === 0 }));
  sh.sim(0.2);
  sh.bot(null);
  return { running, on: sh.board().on };
});
check(has(inTrial, { running: true, on: false }), 'no board in a star trial', JSON.stringify(inTrial));
await sh('visit', 'pebble');
const across = await at(() => {
  const sh = window.__sh;
  const T = () => sh.trials().list.find((t) => t.id === 'hops');
  sh.bot(null);
  sh.putAt(sh.along(T().start, [0, 0, 0], 9));
  sh.lookAt(T().start);
  sh.sim(0.3);
  let n = 0;
  let near = 99;
  let ran = false;
  sh.bot(() => (sh.board().on ? { my: 1, mx: Math.max(-1, Math.min(1, -2 * sh.bearing(T().start))) } : { board: n++ % 2 === 0 }));
  sh.sim(2.5, () => {
    near = Math.min(near, Math.hypot(...sh.me().pos.map((x, i) => x - T().start[i])));
    ran ||= T().running;
    return near < 1 && Math.hypot(...sh.me().pos.map((x, i) => x - T().start[i])) > 4;
  });
  const on = sh.board().on;
  sh.bot(null);
  return { near: Math.round(near * 10) / 10, ran, on };
});
check(across.near < 1.5 && !across.ran && across.on, 'riding across a trial\'s ring does not start it', JSON.stringify(across));
await sh('visit', 'bloom');
const cave = await at(() => {
  const sh = window.__sh;
  sh.putAt(sh.caveAt(0.4));
  sh.sim(0.2);
  let n = 0;
  sh.bot(() => ({ board: n++ % 2 === 0 }));
  sh.sim(0.2);
  sh.bot(null);
  return { cave: sh.info().inCave, on: sh.board().on };
});
check(has(cave, { cave: true, on: false }), 'nor in the cave', JSON.stringify(cave));
const lake = await at(() => {
  const sh = window.__sh;
  const far = sh.world(Math.PI * 95 - 1, 0);
  sh.putAt(far);
  sh.sim(0.5);
  const swim = sh.info().swim;
  let n = 0;
  sh.bot(() => (sh.board().on ? { my: 1 } : { board: n++ % 2 === 0 }));
  sh.sim(2);
  const b = sh.board();
  const on = { on: b.on, swim: sh.info().swim, v: b.v };
  sh.bot(null);
  return { before: swim, ...on };
});
check(lake.before && lake.on && !lake.swim && lake.v > 8, 'it glides over water', JSON.stringify(lake));

// ------------------------------------------------------------------ round each world
step('Round each world');
for (const p of PLANETS) {
  if (only && only !== p) continue;
  await sh('visit', p);
  const seen = await board();
  const waves = seen.lap.waves.length;
  check(waves >= seen.lap.count, `${p}: ${seen.lap.count} gates, ${waves} waves in the ground`);
  const run = async (kind, style, n) => {
    const r = [];
    for (let i = 0; i < n; i++) r.push(await at(ride, { kind, style, seed: 5 + i * 31, secs: 260 }));
    return r;
  };
  const say = (r) => r.map((x) => `${x.t ?? 'no'}${x.missed ? ` (${x.missed} missed)` : ''}`).join(', ');
  const hills = await run('practised', 'hills', 4);
  const plain = await run('practised', 'plain', 3);
  const newc = await run('newcomer', 'hills', 2);
  note(`practised, with the hills ${say(hills)}; just pushing ${say(plain)}; newcomers ${say(newc)}; gold ${seen.lap.par} s`);
  const mean = (r) => r.reduce((a, x) => a + x.t, 0) / r.length;
  const best = (r) => Math.min(...r.map((x) => x.t));
  check([...hills, ...plain].every((x) => x.t !== null && x.passed === x.count), `${p}: practised riders get round`);
  check(newc.every((x) => x.t !== null && x.passed === x.count), `${p}: newcomers get round too`, newc.filter((x) => x.passed !== x.count).map((x) => JSON.stringify(x)).join(' '));
  check(newc.concat(hills, plain).every((x) => x.stuck.length === 0), `${p}: nobody gets stuck`, newc.concat(hills, plain).flatMap((x) => x.stuck).map((x) => JSON.stringify(x)).join(' ').slice(0, 600));
  check(best(hills) < best(plain) && mean(hills) < mean(plain) + 1, `${p}: who uses the hills is faster`, `${best(hills)} against ${best(plain)} s`);
  check(best(hills) < seen.lap.par + 3 && best(plain) > seen.lap.par, `${p}: gold is in reach of good riding, and not of pushing alone`);
  const s = await board();
  check(s.laps[p] > 0 && s.laps[p] <= best(hills), `${p}: the best time is kept`, `${s.laps[p]}`);
}
if (!only) {
  const after = await at(() => {
    const sh = window.__sh;
    const G = sh.board().lap.gates;
    sh.bot(() => (sh.board().on ? { board: n++ % 2 === 0 } : {}));
    let n = 0;
    sh.sim(12); // back on your feet, and any ride over
    sh.bot(null);
    sh.putAt(G[0].p.map((x, i) => x - G[0].t[i] * 6));
    sh.lookAt(G[0].p);
    sh.bot(() => (sh.board().on ? { my: 1 } : { board: n++ % 2 === 0 }));
    sh.sim(3);
    const g = sh.board().lap;
    // off the board and away: it ends by itself
    sh.bot(() => (sh.board().on ? { board: n++ % 2 === 0 } : {}));
    sh.sim(12);
    sh.bot(null);
    return { ran: g.running, time: g.time, ghost: g.ghost, shown: g.gates.filter((q) => q.shown).length, over: !sh.board().lap.running };
  });
  check(after.ran && after.ghost, 'the best ride comes along as a ghost', JSON.stringify(after));
  check(after.over, 'stepping off for long ends the ride');
  await sh('save');
  const s = await k.saved();
  check(s.board === true && PLANETS.every((p) => s.laps[p] > 0 && s.rides[p].length > 60), 'saved with the game', `${JSON.stringify(s.rides).length} characters for the four ghosts`);
  await k.reload();
  await k.play();
  const b = await board();
  check(b.has && Object.keys(b.laps).length === 4, 'and there again after loading');
  await k.load({ ...s, board: undefined, laps: undefined, rides: undefined });
  await k.play();
  check(!(await board()).has, 'a save from before the board loads, and finds it on Pebble');
}
await k.done();
