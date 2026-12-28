// The four quests that tell a story (tale.ts): Tass the lost pup, Bolt's runaway engine, the gears under
// the sand, and the lantern walk to the star party. Each is played by simulated players (see kit.mjs)
// both the right way and the careless way; what goes wrong can always be mended; saves from before, also
// in the middle of a quest, go on fairly.
import { start } from './kit.mjs';

const k = await start('story');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
await sh('save');
const fresh = await k.saved();
const text = (sel) => page.$eval(sel, (e) => e.textContent ?? '');
const tale = () => sh('tale');
const N = Number(process.env.RUNS ?? 4);

/** A save on `where` with these quests done and, if asked, the next one taken. */
const made = (where, pip, pacc, bolt, bacc, more = {}) => ({
  ...structuredClone(fresh),
  where,
  npc: { pip: { i: pip, acc: pacc }, bolt: { i: bolt, acc: bacc } },
  jetpack: pip > 0,
  hyperdrive: pip > 1,
  visited: ['pebble', 'bloom', 'frost', 'dune'],
  ...more,
});
/** The same as an older version saved it. */
const before = (s) => {
  const o = structuredClone(s);
  delete o.tale;
  return o;
};
async function go(save) {
  await k.load(save);
  await k.play();
  await sh('sim', 0.3);
}
async function talk(npc) {
  await sh('goNear', npc);
  await page.waitForTimeout(300);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('#dialog.visible', { timeout: 8000 });
}
const ok = async () => {
  await page.click('#dlg-buttons button.primary');
  await page.waitForTimeout(300);
};
const mean = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(0);

/** Helpers for the players, in the page. */
const helpers = () => {
  window.__len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
};

// ------------------------------------------------------------------ Tass
step('Tass: he comes for star fruit when you give him room');
const lost = made('bloom', 0, true, 0, false, { inv: { crystal: 0, ice: 0, fruit: 3 } });
const feed = (kind, way, secs = 90) =>
  page.evaluate(([kind, way, secs]) => {
    const w = window.__sh;
    const len = window.__len;
    w.putAt(w.along(w.tale().tass.pos, w.world(0, 0), 14));
    let scares = 0;
    let was = '';
    const t = window.__human(kind, secs, () => w.tale().tass, (o, me, t) => {
      const s = w.tale().tass.state;
      if (s === 'back' && was !== 'back') scares++;
      was = s;
      if (o.fed >= 3) return {};
      if (!o.fruit) return len(o.pos, me.pos) > 10 ? { to: o.pos } : { use: Math.floor(t * 3) % 2 === 0 };
      if (way === 'rush' && o.state !== 'shy' && o.state !== 'back') return { to: o.pos, run: true };
      if (way === 'stay') return {};
      return o.crowded ? { to: o.fruit, away: true } : {};
    }, () => w.tale().tass.fed >= 3);
    return { t, scares, fed: w.tale().tass.fed, fruit: w.info().inv.fruit };
  }, [kind, way, secs]);
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  for (let i = 0; i < N; i++) {
    await go(lost);
    await page.evaluate(helpers);
    await page.evaluate((n) => window.__seed(n), i * 977 + 5);
    times.push((await feed(kind, 'room')).t);
  }
  check(times.every((t) => t !== null), `${kind}: three fruits, stepping back each time`, `${times.map((t) => t?.toFixed(0) ?? 'no').join(', ')} s`);
}
check((await k.info()).inv.fruit === 0, 'the three fruits are eaten');
await go(lost);
await page.evaluate(helpers);
let r = await feed('practised', 'rush', 25);
check(r.t === null && r.scares > 0, 'running at him when he comes never works: he hides in his box', JSON.stringify(r));
r = await feed('practised', 'room');
check(r.t !== null, 'and he comes again: nothing is lost', JSON.stringify(r));
await go(lost);
await page.evaluate(helpers);
r = await feed('practised', 'stay', 20);
check(r.t === null && r.fed === 0 && (await tale()).tass.crowded, 'standing over the fruit, he stays away');
await page.waitForTimeout(300);
check(/room/i.test(await text('#cue')), 'and the screen says why', await text('#cue'));
// the game is closed with the fruit lying there: it is in the bag again, not lost
const bag = (await k.info()).inv.fruit;
check((await tale()).saved.lying === true, 'the fruit lies in front of him');
await k.reload();
await k.play();
check((await k.info()).inv.fruit === bag + 1 && !(await tale()).saved.lying, 'closed and opened again: the fruit is back in the bag', `${bag} -> ${(await k.info()).inv.fruit}`);

step('Tass: he follows a walk, not a run, and digs something up');
await go(lost);
await page.evaluate(helpers);
await feed('practised', 'room');
const lead = (run) =>
  page.evaluate((run) => {
    const w = window.__sh;
    const seen = new Set();
    const t = window.__human('practised', 60, () => w.things().ship.pos, (o, me) => {
      const T = w.tale().tass;
      seen.add(T.state);
      if (T.state === 'sit' && !run) return { to: T.pos };
      if (T.state === 'dig') return {};
      if (run) return { to: o, away: true, run: true };
      return window.__len(o, me.pos) > 6 ? { to: o } : {};
    }, () => (run ? w.tale().tass.state === 'sit' : w.tale().saved.aboard));
    return { t, seen: [...seen] };
  }, run);
r = await lead(true);
check(r.t !== null, 'run off, and he sits down and waits');
r = await lead(false);
check(r.t !== null && r.seen.includes('dig'), 'go back for him, and walk: he digs on the way, and comes aboard', `${r.t?.toFixed(0)} s, ${r.seen.join(' ')}`);
check((await k.info()).objectives.pip.slice(1).every((o) => o.have === o.need), 'the tracker has it', JSON.stringify((await k.info()).objectives.pip));
check(!(await k.info()).ready, 'the three kinds are still to be scanned');
await sh('set', 'finds', ['bouncer', 'shellby', 'flutter']);
await sh('save');
await k.reload();
await k.play();
check((await k.info()).ready && (await tale()).tass === null, 'saved: come back, and he is still aboard, not in his box');
await sh('visit', 'pebble');
await sh('sim', 6);
check((await tale()).tass?.state !== undefined, 'on Pebble he runs home to Pip');
await talk('pip');
check(/Tass/.test(await text('#dlg-text')), 'and Pip is glad', await text('#dlg-text'));
await ok();
check((await k.info()).jetpack && (await k.info()).quest === 1, 'the jetpack is yours');
await go(made('pebble', 2, false, 0, false));
check(['home', 'greet'].includes((await tale()).tass?.state), 'from then on he lives there');

// ------------------------------------------------------------------ the engine
step("Bolt's engine: push it home, and mind the hiccup");
const push = (kind, wise, secs = 200) =>
  page.evaluate(([kind, wise, secs]) => {
    const w = window.__sh;
    const len = window.__len;
    const e0 = w.tale().engine;
    w.putAt(w.along(e0.pos, w.world(0, 0), 6));
    const R = 95;
    const t = window.__human(kind, secs, () => w.tale().engine, (o, me) => {
      const b = o.pos;
      const up = [b[0], b[1] + R, b[2]];
      const ul = Math.hypot(...up);
      const flat = (v) => {
        const s = (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / ul / ul;
        return v.map((x, i) => x - s * up[i]);
      };
      const u = flat(o.goal.map((x, i) => x - b[i]));
      const l = Math.hypot(...u) || 1;
      const m = flat(me.pos.map((x, i) => x - b[i]));
      const along = (m[0] * u[0] + m[1] * u[1] + m[2] * u[2]) / l;
      const side = m.map((x, i) => x - (along * u[i]) / l);
      const off = Math.hypot(...side);
      const behind = w.along(b, o.goal, -2.6);
      // about to jump, away from wherever you stand: get behind it. The careless one does not care
      if (o.tremble > 0) return wise && len(behind, me.pos) > 0.6 ? { to: behind, run: true } : {};
      if (along > -0.8 || off > 1.3) {
        if (along > -1 && off < 2.6) return { to: b.map((x, i) => x + (side[i] * 3.4) / (off || 1) - (u[i] / l) * 1.5) };
        return { to: behind };
      }
      return { to: b, run: true };
    }, () => w.tale().engine.home);
    return { t, kicks: w.tale().engine.kicks, left: w.tale().engine.left };
  }, [kind, wise, secs]);
const rolling = made('bloom', 1, false, 0, true);
const took = {};
for (const [kind, wise] of [['practised', true], ['newcomer', true], ['newcomer', false]]) {
  const times = [];
  for (let i = 0; i < N; i++) {
    await go(rolling);
    await page.evaluate(helpers);
    await page.evaluate((n) => window.__seed(n), i * 977 + 5);
    const x = await push(kind, wise);
    times.push(x.t);
  }
  took[`${kind}${wise}`] = times;
  check(times.every((t) => t !== null), `${kind}${wise ? '' : ', who takes no notice of the hiccup'}: home`, `${times.map((t) => t?.toFixed(0) ?? 'no').join(', ')} s`);
}
// (a hiccup may help a careless player by luck, so this is only told; what it does is checked below)
note(`newcomers who stand behind it when it hiccups: ${mean(took.newcomertrue)} s; who do not: ${mean(took.newcomerfalse)} s`);
check((await tale()).saved.mended && (await k.info()).bolt.ready, 'and the ship is whole');
const jump = await page.evaluate(() => {
  const w = window.__sh;
  return w.tale().engine.home;
});
check(jump, 'it stays in its place');

step('the engine: it jumps away from you, and it can be wound back');
await go(rolling);
await page.evaluate(helpers);
r = await page.evaluate(() => {
  const w = window.__sh;
  const e = () => w.tale().engine;
  // walk into it until it trembles, then stand on the ship's side of it
  w.putAt(w.along(e().pos, w.world(0, 0), 4));
  w.bot(() => ({ to: e().pos }));
  w.sim(12, () => e().tremble > 0);
  w.bot(null);
  const trembled = e().tremble > 0;
  w.putAt(w.along(e().pos, e().goal, 3.5));
  const from = e().left;
  w.sim(4);
  const wrong = e().left - from;
  w.bot(() => ({ to: e().pos }));
  w.sim(20, () => e().tremble > 0);
  w.bot(null);
  w.putAt(w.along(e().pos, e().goal, -3.5));
  const from2 = e().left;
  w.sim(4);
  return { trembled, wrong, right: e().left - from2, kicks: e().kicks };
});
check(r.trembled && r.wrong > 4, 'stand on the wrong side, and it goes the wrong way', `${r.wrong.toFixed(0)} m further off`);
check(r.right < -4, 'stand behind it, and it helps you', `${(-r.right).toFixed(0)} m nearer`);
await sh('putAt', await page.evaluate(() => window.__sh.world(0, 0))); // (away from it, so that it comes to rest)
await sh('sim', 8);
const at = (await tale()).engine.left;
await sh('save');
await k.reload();
await k.play();
await sh('sim', 0.2);
check(Math.abs((await tale()).engine.left - at) < 1, 'saved: it lies where you left it', `${at.toFixed(0)} m, then ${(await tale()).engine.left.toFixed(0)} m`);
await talk('bolt');
const buttons = await page.$$eval('#dlg-buttons button', (b) => b.map((x) => x.textContent));
check(buttons.some((b) => /Wind/.test(b)), 'Bolt offers to wind it back to where it lay', buttons.join(' | '));
await page.click('#dlg-buttons button:not(.primary)').catch(async () => page.click('#dlg-buttons button:nth-child(2)'));
await page.waitForTimeout(400);
check((await tale()).engine.left > 55 && (await k.info()).overlay === null, 'and does', `${(await tale()).engine.left.toFixed(0)} m`);

// ------------------------------------------------------------------ gears
step('gears: the jetpack blows the sand away, best from low over it');
const sand = made('dune', 3, false, 3, true, { upgrades: ['suit'] });
await go(sand);
await page.evaluate(helpers);
const blow = (gear, what, height) =>
  page.evaluate(([gear, what, height]) => {
    const w = window.__sh;
    const h = () => w.tale().heaps.heaps.find((x) => x.gear === gear && x.what === what);
    w.setAir(1);
    w.putAt(w.along(h().pos, w.world(0, 0), 1));
    w.sim(1.5);
    const base = w.me().alt;
    let t = 0;
    let low = 1;
    const was = h().left;
    w.bot(() => ((t += 1 / 60), (low = Math.min(low, h().left)), { jump: t > 0.1 && w.me().fuel > 0.02 && w.me().alt - base < height }));
    w.sim(4.5, () => h().open);
    w.bot(null);
    return { open: h().open, blown: was - Math.max(0, low), t };
  }, [gear, what, height]);
const high = await blow(0, 'gear', 40);
await go(sand); // (a whole heap again)
await page.evaluate(helpers);
const low = await blow(0, 'gear', 3);
note(`one go: ${(high.blown * 100).toFixed(0)} % of a heap straight up in ${high.t.toFixed(1)} s, ${(low.blown * 100).toFixed(0)} % low over it in ${low.t.toFixed(1)} s`);
check(!high.open && high.blown > 0.3, 'straight up blows some of it away, but not all');
check(low.open, 'low over it, one go is enough');
check((await tale()).heaps.gears[0].buried === false, 'the gear lies free');
await sh('goNear', 'gear');
await page.waitForTimeout(300);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.info().gears.length === 1, null, { timeout: 8000 }).catch(() => {});
check((await k.info()).gears.length === 1, 'and is picked up');
r = await blow(1, 'sleeper', 3);
check(r.open && (await tale()).heaps.gears[1].buried, 'three heaps: somebody sleeps in the wrong one, and the gear is still hidden');
r = await blow(1, 'gear', 3);
check(r.open && !(await tale()).heaps.gears[1].buried, 'the one that glints has it');
for (const [who, run] of [['on foot', true]]) {
  await blow(2, 'gear', 3);
  const c = await page.evaluate((run) => {
    const w = window.__sh;
    const g = () => w.tale().heaps.gears[2];
    const from = g().pos;
    const t = window.__human('newcomer', 40, () => g().pos, (o) => ({ to: o, run, use: Math.floor(w.info().t * 4) % 2 === 0 && window.__len(g().pos, w.me().pos) < 4 }), () => g().taken);
    return { t, went: window.__len(from, g().pos) };
  }, run);
  check(c.t !== null && c.went > 8, `the last one rolls off, and a newcomer ${who} gets it in the end`, `${c.t?.toFixed(0)} s, ${c.went.toFixed(0)} m`);
}
await go(sand);
r = await page.evaluate(() => {
  const w = window.__sh;
  const at = w.tale().heaps.heaps.find((x) => x.gear === 2).pos;
  w.putAt(w.along(at, w.world(0, 0), 3));
  const from = w.me().pos;
  // it is on its way here, and dives before it arrives
  w.serpentCome(w.serpentNear(at) - 140);
  w.sim(12);
  const moved = Math.hypot(...w.me().pos.map((x, i) => x - from[i]));
  const gone = w.serpent().state;
  // and however long you dig, through storm after storm (you stay by the heap), it does not come
  let came = false;
  for (let n = 0; n < 400; n++) {
    w.setAir(1);
    w.putAt(from);
    w.sim(1);
    came ||= w.serpent().state !== 'away';
  }
  return { moved, gone, came };
});
check(r.gone === 'away' && r.moved < 1 && !r.came, 'the sand serpent keeps away while you dig', JSON.stringify(r));
await go(made('bloom', 3, false, 4, false));
check((await tale()).mill && (await tale()).engine.home, 'afterwards the camp has a windmill, and the engine in its ship');

// ------------------------------------------------------------------ the lantern walk
step('the star party: lead the guests home through the dark');
const dark = made('pebble', 3, true, 4, false);
const walkHome = (kind, way, secs = 400) =>
  page.evaluate(([kind, way, secs]) => {
    const w = window.__sh;
    const len = window.__len;
    w.putAt(w.along(w.tale().walk.camp, w.tale().walk.party, 12));
    let out = 0;
    let left = 0;
    let flame = 0;
    let sat = 0;
    const t = window.__human(kind, secs, () => ({ w: w.tale().walk, lamps: w.lamps() }), (o, me, t) => {
      const now = w.tale().walk;
      if (flame > 0 && now.flame <= 0) out++;
      flame = now.flame;
      const s = now.guests.filter((g) => g.state === 'sit').length;
      if (s > sat) left += s - sat;
      sat = s;
      const v = o.w;
      if (v.flame <= 0) {
        const lit = v.lamps.filter((l) => l.lit).sort((a, b) => len(a.pos, me.pos) - len(b.pos, me.pos))[0];
        if (lit) return { to: lit.pos };
        const lamp = [...o.lamps].sort((a, b) => len(a.pos, v.camp) - len(b.pos, v.camp))[0];
        return len(lamp.pos, me.pos) > 2 ? { to: lamp.pos } : { use: Math.floor(t * 3) % 2 === 0 };
      }
      if (way === 'watch' && v.wind !== 'calm') return {};
      const sad = v.guests.filter((g) => g.state === 'camp' || g.state === 'sit').sort((a, b) => len(a.pos, me.pos) - len(b.pos, me.pos))[0];
      if (sad && way !== 'alone') return { to: sad.pos };
      return { to: len(v.next, me.pos) > 2 ? v.next : undefined, run: way !== 'watch' };
    }, () => w.info().ready);
    const e = w.tale().walk;
    return { t, out, left, home: e.guests.filter((g) => g.state === 'home').length, lit: e.lamps.filter((l) => l.lit).length };
  }, [kind, way, secs]);
const walks = {};
for (const [kind, way] of [['practised', 'watch'], ['newcomer', 'watch'], ['newcomer', 'rush']]) {
  const runs = [];
  for (let i = 0; i < N; i++) {
    await go(dark);
    await page.evaluate(helpers);
    await page.evaluate((n) => window.__seed(n), i * 977 + 5);
    runs.push(await walkHome(kind, way));
  }
  walks[kind + way] = runs;
  check(runs.every((x) => x.t !== null && x.home === 4 && x.lit === 5), `${kind}, who ${way === 'watch' ? 'stands still in the wind' : 'only runs'}: all four home, all five lamps lit`, runs.map((x) => `${x.t?.toFixed(0) ?? 'no'} s, out ${x.out}, left behind ${x.left}`).join('; '));
}
const slips = (a) => a.reduce((n, x) => n + x.out + x.left, 0);
check(slips(walks.newcomerrush) > slips(walks.newcomerwatch), 'running costs light and leaves guests in the dark', `${slips(walks.newcomerrush)} slips against ${slips(walks.newcomerwatch)}`);
await go(dark);
await page.evaluate(helpers);
r = await walkHome('practised', 'alone', 120);
check(r.t === null && r.home < 4, 'the light alone is not enough: the guests must come too', JSON.stringify(r));

step('the lantern walk: a lit lamp is a safe place');
await go(dark);
await page.evaluate(helpers);
await page.evaluate(() => {
  const w = window.__sh;
  w.putAt(w.along(w.tale().walk.camp, w.tale().walk.party, 4));
});
check((await tale()).walk.flame === 0 && (await tale()).walk.guests.every((g) => g.state === 'camp'), 'without light nobody dares to walk');
await page.evaluate(() => {
  const w = window.__sh;
  const len = window.__len;
  // two lamps on the way, and then leave the game
  const old = window.__human('practised', 200, () => w.tale().walk, (v, me, t) => {
    if (v.flame <= 0) {
      const lamp = w.lamps().sort((a, b) => len(a.pos, v.camp) - len(b.pos, v.camp))[0];
      return len(lamp.pos, me.pos) > 2 ? { to: lamp.pos } : { use: Math.floor(t * 3) % 2 === 0 };
    }
    if (v.wind !== 'calm') return {};
    const sad = v.guests.find((g) => g.state !== 'with' && g.state !== 'home');
    return { to: sad ? sad.pos : v.next };
  }, () => w.tale().walk.lamps.filter((l) => l.lit).length === 2);
  return old;
});
await sh('save');
await k.reload();
await k.play();
await sh('sim', 0.3);
let w = (await tale()).walk;
const lastLit = w.lamps.filter((l) => l.lit).sort((a, b) => Math.hypot(...a.pos) - Math.hypot(...b.pos))[0];
check(w.lamps.filter((l) => l.lit).length === 2 && w.guests.every((g) => Math.hypot(...g.pos.map((x, i) => x - lastLit.pos[i])) < 6), 'saved: the lamps burn, and the guests wait at the last of them');
const secs = await page.evaluate(() => {
  const s = window.__sh;
  const burn = (extra) => {
    s.extra(extra);
    const lit = s.tale().walk.lamps.filter((l) => l.lit)[1].pos;
    s.putAt(s.along(lit, s.world(0, 0), 1.5));
    s.sim(3, () => s.tale().walk.flame >= 1);
    s.putAt(s.along(lit, s.world(0, 0), 60));
    let t = 0;
    s.sim(60, () => ((t += 1 / 60), s.tale().walk.flame <= 0));
    return t;
  };
  return [burn(false), burn(true)];
});
await sh('extra', false);
check(secs[1] > secs[0] * 1.5, 'the option for more time makes the flame last longer', `${secs.map((x) => x.toFixed(0)).join(' s, then ')} s`);

step('the lantern walk leads into the feast');
await go(made('pebble', 3, true, 4, false, { tale: { ...fresh.tale, lamps: [0, 1, 2, 3, 4], guests: ['bouncer', 'waddle', 'scuttle', 'shellby'] } }));
await sh('sim', 6);
check((await tale()).night > 0.5, 'night has fallen, so that the lamps show');
await talk('pip');
await ok();
w = (await tale()).walk;
check(!w.on && w.lamps.every((l) => l.lit) && w.guests.length === 4 && w.guests.every((g) => g.state === 'home'), 'handed in: the lamps burn on, the guests stay');
check((await sh('feast')).lantern !== null, 'and the big lantern is yours to light');
await sh('goNear', 'lantern');
await page.waitForTimeout(400);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.feast().t !== null, null, { timeout: 8000 });
await sh('sim', 3);
check((await sh('feast')).guests >= 2, 'the feast begins');

// ------------------------------------------------------------------ saves from before
step('older saves, in the middle of a quest that has changed');
const done = [
  ['Pip 1, all gathered', made('pebble', 0, true, 0, false, { inv: { crystal: 1, ice: 0, fruit: 4 }, finds: ['bouncer', 'shellby', 'flutter'] }), 'pip', { fruit: 1, crystal: 1 }, (i) => i.jetpack],
  ['Bolt 1, all gathered', made('bloom', 1, false, 0, true, { inv: { crystal: 4, ice: 0, fruit: 2 } }), 'bolt', { fruit: 0, crystal: 1 }, (i) => i.plans.includes('boost')],
  ['Pip 4, all gathered', made('pebble', 3, true, 2, false, { inv: { crystal: 0, ice: 5, fruit: 4 } }), 'pip', { fruit: 0, ice: 1 }, (i) => i.hat === 'halo'],
  ['Bolt 4, all three gears', made('bloom', 3, false, 3, true, { gears: [2, 0, 1] }), 'bolt', {}, (i) => i.upgrades.includes('superjet')],
];
for (const [what, save, npc, left, got] of done) {
  await go(before(save));
  let i = await k.info();
  check(npc === 'pip' ? i.ready : i.bolt.ready, `${what}: still ready to hand in`);
  await sh('save');
  await k.reload();
  await k.play();
  i = await k.info();
  check(npc === 'pip' ? i.ready : i.bolt.ready, 'also after saving and loading again');
  await talk(npc);
  await ok();
  i = await k.info();
  check(got(i) && Object.entries(left).every(([a, b]) => i.inv[a] === b), 'the reward is given for what was agreed', JSON.stringify(i.inv));
}
await go(before(made('bloom', 0, true, 0, false, { inv: { crystal: 0, ice: 0, fruit: 2 }, finds: ['bouncer', 'shellby'] })));
let i = await k.info();
check(!i.ready && i.objectives.pip[0].have === 2 && i.inv.fruit === 2 && (await tale()).tass?.fed === 0, 'Pip 1 half way: the scans count, the fruit is there for Tass', JSON.stringify(i.objectives.pip));
await go(before(made('bloom', 1, false, 0, true, { inv: { crystal: 2, ice: 0, fruit: 1 } })));
i = await k.info();
check(!i.bolt.ready && i.inv.crystal === 2 && i.inv.fruit === 1 && (await tale()).engine?.home === false, 'Bolt 1 half way: what was gathered stays yours, the engine is there');
await go(before(made('dune', 3, false, 3, true, { gears: [1] })));
i = await k.info();
let T = await tale();
check(i.objectives.bolt[0].have === 1 && T.heaps.gears.length === 2 && T.heaps.heaps.every((h) => h.gear !== 1), 'Bolt 4 with one gear: it counts, two are left in the sand');
await go(before(made('pebble', 3, true, 4, false, { inv: { crystal: 0, ice: 1, fruit: 4 } })));
i = await k.info();
T = await tale();
check(!i.ready && i.inv.fruit === 4 && i.inv.ice === 1 && T.walk.on, 'Pip 4 half way: what was gathered stays yours, the walk is there');
await go(before(made('pebble', 4, false, 4, false, { ended: true })));
T = await tale();
check(T.walk.lamps.every((l) => l.lit) && !T.walk.on && T.tass && T.night === 0, 'finished long ago: the lamps burn, Tass is home, and it is day');

step('with a gamepad: the same, by stick and buttons');
const padOn = () =>
  page.evaluate(() => {
    const pad = { id: 'test pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad];
  });
const button = (i, down) => page.evaluate(([i, d]) => Object.assign(window.__pad.buttons[i], { pressed: d, value: d ? 1 : 0 }), [i, down]);
const until = (f, arg, ms = 30000) => page.waitForFunction(f, arg, { timeout: ms }).then(() => true, () => false);
const X = 2;
await go(lost);
await padOn();
await button(1, true); // (any button: the pad is in use)
await page.waitForTimeout(200);
await button(1, false);
await page.evaluate(() => { const w = window.__sh; const T = w.tale().tass.pos; w.putAt(w.along(T, w.world(0, 0), 7)); w.lookAt(T); });
await page.waitForTimeout(400);
check(/X/.test(await text('#prompt')) && /star fruit/.test(await text('#prompt')), 'the prompt names the button of the pad', await text('#prompt'));
await button(X, true);
check(await until(() => !!window.__sh.tale().tass.fruit), 'X puts the fruit down');
await button(X, false);
await go(rolling);
await padOn();
await page.evaluate(() => { const w = window.__sh; const e = w.tale().engine; w.putAt(w.along(e.pos, e.goal, -3)); w.lookAt(e.pos); });
const far0 = (await tale()).engine.left;
await page.evaluate(() => (window.__pad.axes[1] = -1));
check(await until((l) => window.__sh.tale().engine.left < l - 2, far0), 'the stick pushes the engine');
await page.evaluate(() => (window.__pad.axes[1] = 0));
await go(sand);
await padOn();
await page.evaluate(() => { const w = window.__sh; const h = w.tale().heaps.heaps.find((x) => x.gear === 0); w.putAt(w.along(h.pos, w.world(0, 0), 1)); });
await button(0, true);
check(await until(() => window.__sh.tale().heaps.heaps.find((x) => x.gear === 0).left < 0.8), 'A held is the jetpack, and blows the sand');
await button(0, false);
await go(dark);
await padOn();
await page.evaluate(() => { const w = window.__sh; const c = w.tale().walk.camp; const len = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])); const l = w.lamps().map((x) => x.pos).sort((a, b) => len(a, c) - len(b, c))[0]; w.putAt(w.along(l, c, 1.8)); w.lookAt(l); });
await page.waitForTimeout(400);
await button(X, true);
check(await until(() => window.__sh.tale().walk.flame > 0.9), 'X wakes the lamp, and the flame is yours');
await button(X, false);

step('in Norwegian, and with little to read');
await go(made('pebble', 0, false, 0, false));
await page.keyboard.press('Escape');
await page.click('#p-no');
await page.click('#p-resume');
await talk('pip');
const no = await text('#dlg-text');
check(/Valpen/.test(no) && no.split(/\s+/).length < 45, 'Pip asks in Norwegian', no);
await k.done();
