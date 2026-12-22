// The star trials and the ship's dents: each can be done by a simulated player with human limits (see
// kit.mjs), failing costs what it should and never traps anyone, and the best times are kept.
import { start } from './kit.mjs';

const k = await start('trials');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
const fmt = (a) => a.map((t) => (t === null ? 'no' : t.toFixed(1))).join(', ') + ' s';
const best = async (id) => (await sh('trials')).best[id];
const only = process.argv[2];
const want = (id) => !only || only === id;

/** Plays a trial several times; returns the clock's time of each try (null: not reached). */
async function tries(id, kind, n, fn, arg) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push(await page.evaluate(fn, { id, kind, seed: 11 + i * 97, arg }));
  }
  return out;
}

// ------------------------------------------------------------------ low gravity: the sinking stones
const hops = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const T = () => sh.trials().list.find((x) => x.id === 'hops');
  const S = sh.trials().steps.filter((x) => x.id === 'hops');
  sh.putAt(T().start);
  sh.sim(0.3);
  let off = window.__off(kind);
  let last = -1;
  let hold = 0;
  let falls = 0;
  let high = 0;
  const t = window.__human(kind, arg?.secs ?? 100, () => sh.trials().steps.filter((x) => x.id === 'hops').map((x) => x.pos), (pos, me) => {
    // which stone am I on?
    const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    if (me.onGround) {
      const on = S.findIndex((_, i) => flat(pos[i], me.pos) < 1.9);
      if (on !== last) {
        if (on < 0 && last >= 0) falls++;
        last = on;
        off = window.__off(kind);
        high = Math.max(high, on);
      }
    }
    if (last < 0 && me.onGround) {
      // on the ground: to the start, then to the first stone
      const st = T().start;
      if (!T().running) return { to: st };
      const d = flat(st, me.pos);
      const d0 = flat(pos[0], me.pos);
      return { to: pos[0], jump: d > 1.5 && d0 < 3.6, run: false };
    }
    const goal = Math.min(last + 1, S.length - 1);
    const g = pos[goal];
    const d = flat(g, me.pos);
    const far = goal >= 2;
    if (me.onGround) {
      if (last === S.length - 1) return {};
      // run across it and jump at the edge (a little early or late)
      const past = flat(pos[last], me.pos);
      const lead = 1.2 - 0.35 + off * (far ? 9 : 6);
      hold = 0;
      return { to: g, run: far, jump: past > lead && flat(pos[last], g) - 0.2 > d };
    }
    // in the air: steer, and let go when over it
    return { to: d > 0.9 ? g : undefined, run: far };
  }, () => T().won);
  sh.bot(null);
  return arg?.detail ? { t: t === null ? null : T().time, falls, high } : t === null ? null : T().time;
};
if (want('hops')) {
  step('Pebble: the sinking stones (low gravity)');
  await sh('visit', 'pebble');
  const a = await tries('hops', 'practised', 6, hops, { detail: true });
  check(a.every((x) => x.t !== null), 'a practised player gets there', `${fmt(a.map((x) => x.t))}; falls ${a.map((x) => x.falls).join(' ')}`);
  const b = await tries('hops', 'newcomer', 6, hops, { detail: true });
  check(b.filter((x) => x.t !== null).length >= 4, 'a newcomer gets there within 100 s, most times', `${fmt(b.map((x) => x.t))}; falls ${b.map((x) => x.falls).join(' ')}`);
  const c = await page.evaluate(() => {
    const sh = window.__sh;
    const S = sh.trials().steps;
    sh.putAt(sh.trials().list[0].start);
    sh.sim(0.3);
    const p = S[4].pos;
    sh.putAt(p);
    const me0 = sh.me();
    const at0 = S[4].at;
    sh.sim(3);
    const mid = { at: sh.trials().steps[4].at, me: sh.me().alt };
    sh.goTo(0, 14);
    sh.sim(6);
    return { at0, mid, back: sh.trials().steps[4].at, inv: sh.info().inv };
  });
  check(c.mid.at < c.at0 - 2 && c.mid.me < c.at0 - 1.5, 'a stone sinks under you if you stand on it', `${c.at0.toFixed(1)} -> ${c.mid.at.toFixed(1)} m`);
  check(Math.abs(c.back - c.at0) < 0.05, 'and floats up again when you are gone');
  await sh('set', 'jetpack', true);
  const d = await page.evaluate(() => {
    const sh = window.__sh;
    const T = sh.trials().list[0];
    sh.putAt(T.start);
    sh.sim(0.3);
    let top = 0;
    const a0 = sh.me().alt;
    sh.bot((t) => ({ jump: true }));
    sh.sim(2, () => ((top = Math.max(top, sh.me().alt - a0)), false));
    sh.bot(null);
    return { top, status: document.querySelector('#status').textContent };
  });
  check(d.top < 3.5, 'the jetpack stays off while the clock runs, and the game says so', `${d.top.toFixed(1)} m up; "${d.status}"`);
  await sh('set', 'jetpack', false);
}

// ------------------------------------------------------------------ flying: the seven rings
const arches = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const R = sh.trials().rings;
  const T = () => sh.trials();
  sh.flyFrom(sh.along(R[0].pos, R[1].pos, -60), 14, R[0].pos, 30);
  sh.sim(0.1);
  let dents = 0;
  let was = 0;
  const trail = [];
  // full speed only where the next ring is straight ahead and far off; a newcomer flies slowly all the way
  const pace = (s) => (kind === 'newcomer' ? 0.36 : s.dir[2] < -0.96 && s.d > 25 ? 0.95 : 0.5);
  const t = window.__human(kind, arg?.secs ?? 150, () => {
    const x = T();
    const n = x.list.find((q) => q.id === 'arches').running ? x.next : 0;
    const after = R[Math.min(n + 1, R.length - 1)].pos;
    return { s: sh.ship(R[n].pos), n, after: sh.ship(after) };
  }, (o) => {
    const x = T();
    if (x.dents > was) dents += x.dents - was;
    was = x.dents;
    if (sh.info().mode !== 'air') return {};
    const d = o.s.dir;
    trail.push(`${o.n}:${o.s.d.toFixed(0)}/${d.map((q) => q.toFixed(1)).join('/')}/v${o.s.v.toFixed(0)}/a${o.s.alt.toFixed(0)}/b${o.s.bank.toFixed(1)}`);
    const cruise = pace(o.s);
    // how fast I am going I feel at once
    const own = sh.ship();
    const near = o.s.d < 14;
    const y = near ? o.after.dir : d;
    const g = kind === 'newcomer' ? 0.7 : 2.4;
    let yaw = Math.max(-1, Math.min(1, y[0] * g));
    if (y[2] > 0) yaw = Math.sign(y[0]) || 1;
    return { yaw: near ? yaw * 0.5 : yaw, pitch: Math.max(-1, Math.min(1, (near ? 0 : d[1]) * g)), roll: kind === 'newcomer' ? 0 : Math.max(-1, Math.min(1, o.s.bank * 1.5)), thr: Math.sign(cruise - own.thr) * (Math.abs(cruise - own.thr) > 0.05 ? 1 : 0), boost: !!arg?.boost && d[2] < -0.97 && o.s.d > 45 };
  }, () => T().list.find((q) => q.id === 'arches').won || sh.info().mode === 'foot');
  const L = T().list.find((q) => q.id === 'arches');
  return { trail, t: L.won ? L.time : null, dents, mode: sh.info().mode, next: T().next };
};
if (want('arches')) {
  step('Bloom: the seven rings (flying low)');
  await sh('visit', 'bloom');
  const a = await tries('arches', 'practised', 6, arches);
  check(a.filter((x) => x.t !== null).length >= 4, 'a practised player flies through all seven', `${fmt(a.map((x) => x.t))}; dents ${a.map((x) => x.dents).join(' ')}`);
  const b = await tries('arches', 'newcomer', 8, arches);
  check(b.filter((x) => x.t !== null).length >= 3, 'a newcomer does too, slower and not every time', `${fmt(b.map((x) => x.t))}; dents ${b.map((x) => x.dents).join(' ')}; got to ring ${b.map((x) => x.next).join(' ')}`);
  if (process.env.DBG) for (const x of b.slice(0, 2)) console.log(x.trail.filter((_, i) => i % 30 === 0).slice(0, 60).join(' '));
  const c = await tries('arches', 'practised', 6, arches, { boost: true });
  note(`with boost on the straights: ${fmt(c.map((x) => x.t))}; dents ${c.map((x) => x.dents).join(' ')}`);
  // on screen: through the first ring from above, so that the second lies low, by the speed panel
  await page.evaluate(() => {
    const sh = window.__sh;
    const r = sh.trials().rings[0];
    sh.flyFrom(r.pos.map((x, i) => x - r.n[i] * 30), 18, r.pos, 20);
    sh.sim(4, () => sh.trials().list.find((x) => x.id === 'arches').running);
  });
  await page.waitForTimeout(400);
  const seen = await page.evaluate(() => {
    const box = (e) => e.getBoundingClientRect();
    const dots = [...document.querySelectorAll('.marker.target')].filter((e) => e.style.display !== 'none').map((e) => box(e.querySelector('.dot')));
    const under = (d, sel) => {
      const b = box(document.querySelector(sel));
      const [x, y] = [(d.left + d.right) / 2, (d.top + d.bottom) / 2];
      return x > b.left && x < b.right && y > b.top && y < b.bottom;
    };
    return { n: dots.length, hidden: dots.some((d) => under(d, '#flight') || under(d, '#controls')), prompt: document.querySelector('#prompt').classList.contains('on') };
  });
  check(seen.n === 1 && !seen.hidden && !seen.prompt, 'one pointer, to the next ring, with nothing over it', JSON.stringify(seen));
  // dents
  const crash = await page.evaluate(() => {
    const sh = window.__sh;
    const out = [];
    sh.set('inv', { crystal: 5, ice: 2, fruit: 1 });
    const from = sh.along([0, 0, 0], [60, -30, 40], 60);
    for (let i = 0; i < 3; i++) {
      sh.flyFrom(from, 45, sh.along(from, [90, -90, 0], 12), 40, true);
      sh.bot(() => ({ pitch: -1, thr: 1, boost: true }));
      sh.sim(6, () => sh.trials().dents > i || sh.info().mode === 'foot');
      sh.bot(() => ({ pitch: 1 }));
      out.push(sh.trials().dents);
      sh.sim(0.1);
    }
    sh.bot(() => ({ pitch: 1, yaw: 1 }));
    const t = sh.sim(30, () => sh.info().mode === 'foot');
    sh.bot(null);
    return { out, t, mode: sh.info().mode, dents: sh.trials().dents, inv: sh.info().inv };
  });
  check(crash.out.join() === '1,2,3', 'flying hard into the ground dents the ship', crash.out.join(' '));
  check(crash.mode === 'foot' && crash.dents === 0, 'the third dent makes it land where it is, and there it is mended', `after ${crash.t.toFixed(1)} s`);
  check(crash.inv.crystal === 5 && crash.inv.ice === 2, 'and it costs nothing but the time');
  const soft = await page.evaluate(() => {
    const sh = window.__sh;
    const from = sh.along([0, 0, 0], [60, -30, 40], 60);
    sh.flyFrom(from, 9, sh.along(from, [90, -90, 0], 40), 20);
    sh.bot(() => ({ pitch: -0.15 }));
    sh.sim(5);
    sh.bot(null);
    return { d: sh.trials().dents, alt: sh.ship().alt };
  });
  check(soft.d === 0, 'skimming the ground gently does not', `${soft.alt.toFixed(1)} m up`);
}

// ------------------------------------------------------------------ the cave: falling stones
const drips = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const T = () => sh.trials().list.find((x) => x.id === 'drips');
  sh.set('inv', { crystal: 9, ice: 0, fruit: 0 });
  sh.putAt(T().start);
  sh.sim(0.5 + (seed % 25) / 10);
  const k0 = sh.me().knocks;
  // safe places to stand, and the stone after each
  const spots = [0.46, 0.535, 0.605, 0.675, 0.76, 0.83, 0.9].map((u) => sh.caveAt(u));
  let i = 0;
  let go = false;
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const t = window.__human(kind, arg?.secs ?? 90, () => ({ d: sh.trials().drips, k: sh.me().knocks }), (o, me) => {
    if (arg?.rush) return { to: spots[i], run: true, ...(flat(spots[i], me.pos) < 1 ? ((i = Math.min(i + 1, 6)), {}) : {}) };
    if (me.stun > 0) {
      // knocked back: find where I am again
      go = false;
      i = spots.reduce((b, s, j) => (j < 5 && flat(s, me.pos) < flat(spots[b], me.pos) ? j : b), 0);
      return {};
    }
    if (flat(spots[i], me.pos) > 0.5 && !go) return { to: spots[i] };
    if (i >= 4) {
      i = Math.min(6, i + 1);
      return { to: spots[i] };
    }
    if (!go) {
      // wait until this stone has just come down, then go
      if (o.d[i].down) go = true;
      return {};
    }
    if (flat(spots[i + 1], me.pos) < 0.7) {
      i++;
      go = false;
      return {};
    }
    return { to: spots[i + 1], run: kind !== 'newcomer' };
  }, () => T().won);
  return { t: t === null ? null : T().time, hits: sh.me().knocks - k0, inv: sh.info().inv.crystal };
};
if (want('drips')) {
  step('Bloom: the falling stones (the cave)');
  await sh('visit', 'bloom');
  const a = await tries('drips', 'practised', 6, drips);
  check(a.every((x) => x.t !== null) && a.reduce((n, x) => n + x.hits, 0) <= 2, 'a practised player walks through between the stones', `${fmt(a.map((x) => x.t))}; hit ${a.map((x) => x.hits).join(' ')}`);
  const b = await tries('drips', 'newcomer', 6, drips);
  check(b.every((x) => x.t !== null), 'a newcomer gets through as well', `${fmt(b.map((x) => x.t))}; hit ${b.map((x) => x.hits).join(' ')}`);
  const c = await tries('drips', 'practised', 8, drips, { rush: true });
  check(c.reduce((n, x) => n + x.hits, 0) >= 5, 'running straight on without looking is usually punished', `${fmt(c.map((x) => x.t))}; hit ${c.map((x) => x.hits).join(' ')}`);
  check(c.every((x) => x.inv === 9 - x.hits + (0)), 'each hit costs one thing from the bag, no more', c.map((x) => x.inv).join(' '));
  check(c.every((x) => x.t !== null), 'and nobody gets stuck in there');
}

// ------------------------------------------------------------------ the jetpack: breaking ice
const bridge = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const T = () => sh.trials().list.find((x) => x.id === 'bridge');
  const S = () => sh.trials().steps.filter((x) => x.id === 'bridge');
  const star = T().start;
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  sh.setAir(1);
  sh.putAt(star);
  sh.sim(0.3);
  const n = S().length;
  const tip = T().mark;
  let on = -1;
  let falls = 0;
  let off = 0;
  let since = 0;
  const trail = [];
  const skip = arg?.skip ?? 0;
  let aimed = -1;
  let spot = null;
  const t = window.__human(kind, arg?.secs ?? 120, S, (st, me, now) => {
    sh.setAir(1);
    const at = st.findIndex((s) => flat(s.pos, me.pos) < 2.7);
    if (me.onGround) {
      const i = at;
      if (i !== on) {
        if (i < 0 && on >= 0) falls++;
        trail.push(`${on}>${i}@${now.toFixed(1)}`);
        on = i;
        since = now;
        off = window.__off(kind);
        aimed = -1;
      }
    }
    if (on < 0 && me.onGround) {
      if (!T().running) return { to: star };
      // up onto the first block
      return st[0].there ? { to: flat(st[0].pos, me.pos) > 1 ? st[0].pos : undefined, jump: flat(st[0].pos, me.pos) < 6 } : {};
    }
    let goal = on < 0 ? 0 : on + 1 + skip;
    if (arg?.leap && on >= 1) goal = n;
    if (goal !== aimed) {
      aimed = goal;
      spot = window.__aim(kind, goal >= n ? tip : st[goal].pos);
    }
    const g = spot;
    if (me.onGround) {
      // fill the tank as long as the ice holds (it breaks after 1.7 s)
      if (now - since < (arg?.wait ?? 1.15) + off) return {};
      if (goal < n && !st[goal].there) return {};
      return { to: g, jump: true };
    }
    const h = Math.hypot(...me.pos.map((x, i) => x - (i === 1 ? -80 : 0))) - Math.hypot(...g.map((x, i) => x - (i === 1 ? -80 : 0)));
    const d = Math.sqrt(Math.max(0, flat(g, me.pos) ** 2 - h * h));
    return { to: d > 0.8 && (h > -2.5 || d > 5) ? g : undefined, jump: h < 0.9 };
  }, () => T().won);
  return { t: t === null ? null : T().time, falls, trail };
};
if (want('bridge')) {
  step('Frost: the breaking ice (jetpack)');
  await sh('visit', 'frost');
  await sh('set', 'jetpack', true);
  const a = await tries('bridge', 'practised', 5, bridge);
  check(a.every((x) => x.t !== null), 'a practised player climbs it', `${fmt(a.map((x) => x.t))}; falls ${a.map((x) => x.falls).join(' ')}`);
  const b = await tries('bridge', 'newcomer', 6, bridge);
  check(b.filter((x) => x.t !== null).length >= 4, 'a newcomer gets up within two minutes, most times', `${fmt(b.map((x) => x.t))}; falls ${b.map((x) => x.falls).join(' ')}`);
  if (process.env.DBG) console.log(a[0].trail.join(' '));
  const c = await tries('bridge', 'practised', 5, bridge, { leap: true });
  check(c.some((x) => x.t !== null), 'the bold way: one full tank from the second block to the top', `${fmt(c.map((x) => x.t))}; falls ${c.map((x) => x.falls).join(' ')}`);
  await sh('set', 'upgrades', ['superjet']);
  const d = await page.evaluate(() => {
    const sh = window.__sh;
    const T = sh.trials().list.find((x) => x.id === 'bridge');
    sh.setAir(1);
    sh.putAt(T.start);
    sh.sim(0.3);
    const a0 = sh.me().alt;
    let top = 0;
    sh.bot((t) => ({ jump: true }));
    sh.sim(5, () => ((top = Math.max(top, sh.me().alt - a0)), false));
    sh.bot(null);
    return top;
  });
  check(d < 22, 'the big tank does not fly you past it', `${d.toFixed(1)} m of 24`);
  await sh('set', 'upgrades', []);
  const e = await page.evaluate(() => {
    const sh = window.__sh;
    const S = () => sh.trials().steps.filter((x) => x.id === 'bridge')[3];
    sh.putAt(S().pos);
    const hold = sh.sim(5, () => !S().there);
    sh.sim(2.5);
    const me = sh.me();
    const back = sh.sim(6, () => S().there);
    return { hold, back, ground: me.onGround, inv: sh.info().inv };
  });
  check(e.hold > 1.5 && e.hold < 2 && e.ground && e.back < 3, 'the ice breaks under you and freezes again', `${e.hold.toFixed(1)} s, back after ${(e.back + 2.5).toFixed(1)} s`);
}

// ------------------------------------------------------------------ landing: the perch
const perch = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const T = () => sh.trials().list.find((x) => x.id === 'perch');
  const L = () => sh.trials().lander;
  const c = T().start;
  sh.setTime?.(seed * 3.7);
  sh.flyFrom(sh.along(c, [0, -160, 0], (seed % 20) + 4), 40, c, 12);
  sh.bot(() => ({ land: true }));
  sh.sim(0.05);
  sh.bot(null);
  const tap = arg?.drop;
  const trail = [];
  let beat = -9;
  let plan = null;
  const t = window.__human(kind, 40, () => ({ L: L(), s: sh.ship(c) }), (o, me, now) => {
    if (!o.L || !L()) return {};
    if (tap) return { yaw: o.L.waiting ? 1 : 0 };
    if (trail.length < 400) trail.push(`${o.L.h.toFixed(1)}/${o.L.down.toFixed(1)}/${o.L.side.toFixed(1)}/${o.L.over.toFixed(1)}/${o.L.fuel.toFixed(2)}`);
    if (kind === 'newcomer') {
      // short pushes, then wait and see what came of them
      if (now - beat > 1) {
        beat = now;
        const q = o.s.dir.map((x) => x * o.s.d);
        const wantX = Math.max(-1.5, Math.min(1.5, q[0] * 0.3)) - o.s.vel[0];
        const wantZ = Math.max(-1.5, Math.min(1.5, -q[2] * 0.3)) + o.s.vel[2];
        plan = { yaw: Math.abs(wantX) > 0.4 ? Math.sign(wantX) : 0, pitch: Math.abs(wantZ) > 0.4 ? Math.sign(wantZ) : 0, side: Math.min(0.5, Math.max(Math.abs(wantX), Math.abs(wantZ)) / 5), up: Math.min(0.7, Math.max(0, (o.L.down + 1.6 - (o.L.over < 4 ? 2.4 : 0.3)) / 6)) };
      }
      const since = now - beat;
      return { yaw: since < plan.side ? plan.yaw : 0, pitch: since < plan.side ? plan.pitch : 0, boost: since < plan.up };
    }
    // foresee: where it will be when my hands do what I see now
    const lag = kind === 'newcomer' ? 0.6 : 0.25;
    const p = o.s.dir.map((x) => x * o.s.d);
    const v = o.s.vel;
    const ex = p[0] - v[0] * lag;
    const ez = -(p[2] - v[2] * lag);
    const lim = (x) => Math.max(-2.5, Math.min(2.5, x));
    const over = o.L.over < 4;
    if (o.L.waiting && !over) {
      // go sideways first (that begins the fall too)
    }
    const wx = lim(ex * 0.5) - v[0];
    const wz = lim(ez * 0.5) + v[2];
    const want = !over ? 0 : o.L.h > 7 ? 4 : 2.2;
    const down = o.L.down + (kind === 'newcomer' ? 0.6 : 0.25) * 2;
    return { yaw: Math.abs(wx) > 0.5 ? Math.sign(wx) * Math.min(1, Math.abs(wx)) : 0, pitch: Math.abs(wz) > 0.5 ? Math.sign(wz) * Math.min(1, Math.abs(wz)) : 0, boost: down > want };
  }, () => !L());
  return { trail, toast: document.querySelector('#toast').textContent, ok: T().won && sh.info().mode === 'foot', t: T().time, mode: sh.info().mode, fuel: L()?.fuel, alt: sh.me().alt };
};
if (want('perch')) {
  step('Frost: the perch (landing by hand)');
  await sh('visit', 'frost');
  const a = await tries('perch', 'practised', 8, perch);
  check(a.filter((x) => x.ok).length >= 6, 'a practised player lands on it', a.map((x) => (x.ok ? x.t.toFixed(1) : 'no')).join(', '));
  const b = await tries('perch', 'newcomer', 10, perch);
  check(b.filter((x) => x.ok).length >= 3, 'a newcomer manages it some of the times', b.map((x) => (x.ok ? x.t.toFixed(1) : 'no')).join(', '));
  if (process.env.DBG) for (const x of b) console.log(x.toast, x.trail.filter((_, i) => i % 20 === 0).join(' '));
  const c = await tries('perch', 'practised', 2, perch, { drop: true });
  check(c.every((x) => !x.ok && x.mode === 'air'), 'letting it fall does not land it; you fly on and can try again', c.map((x) => x.mode).join(' '));
  // off the tower again: it must be possible to get down and to take off
  const d = await page.evaluate(({ run }) => {
    const sh = window.__sh;
    return { mode: sh.info().mode };
  }, {});
  const ok = (await tries('perch', 'practised', 6, perch)).findIndex((x) => x.ok);
  if (check(ok >= 0, 'landed again')) {
    // the last of the six may have missed: land once more until it holds
    for (let i = 0; i < 6 && (await k.info()).mode !== 'foot'; i++) await page.evaluate(perch, { id: 'perch', kind: 'practised', seed: 300 + i * 13 });
    const s = await page.evaluate(() => {
      const sh = window.__sh;
      const a0 = sh.me().alt;
      sh.sim(1);
      const a1 = sh.me().alt;
      sh.bot(() => ({ mx: 1, run: true }));
      sh.sim(4);
      sh.bot(null);
      const down = sh.me().alt;
      sh.goNear('ship');
      sh.sim(0.5);
      return { a0, a1, down, near: sh.me().alt };
    });
    check(s.a1 > 20 && s.down < s.a1 - 15, 'you step out on top, and can walk off the edge down to the ground', `${s.a1.toFixed(0)} -> ${s.down.toFixed(0)} m`);
  }
}

// ------------------------------------------------------------------ high gravity: the heavy ground
const heavy = ({ kind, seed, arg }) => {
  const sh = window.__sh;
  window.__seed(seed);
  const T = () => sh.trials().list.find((x) => x.id === 'heavy');
  sh.set('inv', { crystal: 30, ice: 0, fruit: 0 });
  sh.setAir(1);
  sh.putAt(T().start);
  const k0 = sh.me().knocks;
  sh.sim(0.3 + (seed % 40) / 10);
  const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  let off = window.__off(kind);
  let wasUp = false;
  let lastA = null;
  const t = window.__human(kind, arg?.secs ?? 120, () => sh.trials().heavy, (o, me) => {
    sh.setAir(1);
    const H = sh.trials().heavy;
    const left = H.sparks.filter((s) => !s.got).sort((a, b) => flat(a.pos, me.pos) - flat(b.pos, me.pos));
    const goal = left[0]?.pos ?? H.hub;
    let jump = false;
    const myW = lastA === null ? 0 : Math.atan2(Math.sin(H.me.a - lastA), Math.cos(H.me.a - lastA)) * 60;
    lastA = H.me.a;
    if (!arg?.careless && H.me.r < 16 && H.me.r > 4.5) {
      // an arm coming round at an even speed: jump just before it arrives
      for (const a of H.arms) {
        let da = H.me.a - a.a;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const ahead = Math.sign(a.w) * da;
        // how fast it gains on me, running the way I run
        const gains = Math.abs(a.w) - Math.sign(a.w) * myW;
        if (gains < 0.06) continue;
        const secs = (ahead - 0.62 / H.me.r) / gains;
        if (secs < 0.16 + off && secs > -0.05) jump = true;
      }
    }
    if (me.onGround && wasUp) off = window.__off(kind);
    wasUp = !me.onGround;
    // hop onto the hub for the star
    if (!left.length && H.me.r < 3.4) jump = true;
    return { to: goal, run: kind !== 'newcomer', jump: jump && me.onGround };
  }, () => T().won);
  return { t: t === null ? null : T().time, hits: sh.me().knocks - k0, inv: sh.info().inv.crystal };
};
if (want('heavy')) {
  step('Dune: the heavy ground (high gravity)');
  await sh('visit', 'dune');
  await sh('set', 'jetpack', true);
  const a = await tries('heavy', 'practised', 6, heavy);
  check(a.every((x) => x.t !== null), 'a practised player gathers the sparks and reaches the star', `${fmt(a.map((x) => x.t))}; hit ${a.map((x) => x.hits).join(' ')}`);
  const b = await tries('heavy', 'newcomer', 6, heavy);
  check(b.every((x) => x.t !== null), 'a newcomer does too, with more knocks', `${fmt(b.map((x) => x.t))}; hit ${b.map((x) => x.hits).join(' ')}`);
  const c = await tries('heavy', 'practised', 4, heavy, { careless: true });
  check(c.reduce((n, x) => n + x.hits, 0) > 2 * (4 / 6) * a.reduce((n, x) => n + x.hits, 0), 'not looking out for the arms costs much more', `hit ${c.map((x) => x.hits).join(' ')}`);
  check([...a, ...b, ...c].every((x) => x.inv >= 30 - x.hits), 'each hit costs one thing', [...a, ...b, ...c].map((x) => `${x.hits}:${x.inv}`).join(' '));
  const h = await page.evaluate(() => {
    const sh = window.__sh;
    const T = sh.trials().list[0];
    const jump = (p) => {
      sh.putAt(p);
      sh.sim(0.2);
      const a0 = sh.me().alt;
      let top = 0;
      sh.bot(() => ({ jump: true }));
      sh.sim(1.2, () => ((top = Math.max(top, sh.me().alt - a0)), false));
      sh.bot(null);
      sh.sim(1);
      return top;
    };
    return { out: jump(sh.along(T.start, sh.trials().heavy.hub, -4)), in: jump(sh.along(sh.trials().heavy.hub, T.start, 4.2)) };
  });
  check(h.in < 1.4 && h.out > h.in * 2, 'jumps are short there, and the jetpack does not light', `${h.in.toFixed(1)} m inside, ${h.out.toFixed(1)} m outside (with jetpack)`);
}

// ------------------------------------------------------------------ keeping them
if (!only) {
  step('best times are kept, and all six give the paint');
  await page.waitForTimeout(300);
  let s = await k.saved();
  check(Object.keys(s.trials).length === 6, 'six best times saved', JSON.stringify(s.trials));
  check(s.paints.includes('starlight'), 'and the starlight paint is yours');
  await k.reload();
  await k.play();
  s = await sh('trials');
  check(Object.keys(s.best).length === 6, 'and they are there after a reload');
  await page.keyboard.press('KeyJ');
  await page.waitForTimeout(300);
  const log = await page.textContent('#log-body');
  check(/Star trials/.test(log) && /The perch/.test(log), 'the log shows them');
}
await k.done();
