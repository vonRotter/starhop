// The creatures that think: each is scanned by the right approach, visibly not by the wrong one, and
// comes back so that nothing is ever lost. Played by simulated players (see kit.mjs) who react late.
import { start } from './kit.mjs';

const k = await start('creatures');
const { page, sh, check, step, note } = k;
await k.play('#t-new');

/** Puts the player `d` metres from the first creature of a kind, on the side of the pad, and lets things settle. */
const approach = (species, d) =>
  page.evaluate(([s, d]) => {
    const sh = window.__sh;
    const m = sh.minds().find((x) => x.species === s);
    sh.putAt(sh.along(m.pos, sh.me().pos, d));
    sh.sim(1.5);
    return m.uid;
  }, [species, d]);
const found = async (s) => (await k.info()).finds.includes(s);
const forget = () => sh('set', 'finds', []);
const TRIES = 6;

// ------------------------------------------------------------------ rollo
step('Pebble: the rollo hears you');
await sh('visit', 'pebble');
const rollo = (kind, way) =>
  page.evaluate(([kind, way]) => {
    const sh = window.__sh;
    const near = () => sh.minds().filter((m) => m.species === 'rollo').sort((a, b) => a.dist - b.dist)[0];
    let states = new Set();
    const t = window.__human(kind, 60, near, (m, me) => {
      states.add(m.state);
      const d = m.dist;
      if (way === 'run') return { to: m.pos, run: true, scan: d < 5 };
      if (way === 'walk') return { to: d > 4 ? m.pos : undefined, scan: d < 5 };
      // watch: walk while its nose is down, stand still while its head is up
      if (m.state === 'shut') return { to: d < 8 ? m.pos : undefined, away: true };
      if (m.cue === '?' || m.state === 'roll') return { scan: d < 5 };
      return { to: d > 4.2 ? m.pos : undefined, scan: d < 5 };
    }, () => sh.info().finds.includes('rollo'));
    return { t, states: [...states], me: sh.me() };
  }, [kind, way]);
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  for (let i = 0; i < TRIES; i++) {
    await forget();
    await approach('rollo', 26);
    const r = await rollo(kind, 'watch');
    times.push(r.t);
  }
  check(times.every((t) => t !== null), `${kind}: walking while it eats and standing still while it listens works`, times.map((t) => t?.toFixed(0) ?? 'no').join(', ') + ' s');
}
await forget();
await approach('rollo', 26);
let r = await rollo('practised', 'run');
check(r.t === null && r.states.includes('roll'), 'running after it never works: it rolls away', r.states.join(' '));
let heard = 0;
for (let i = 0; i < TRIES; i++) {
  await forget();
  await approach('rollo', 26);
  if ((await rollo('practised', 'walk')).states.includes('roll')) heard++;
}
check(heard >= TRIES - 1, 'walking on without watching sets it rolling', `${heard} of ${TRIES}`);
r = await page.evaluate(() => { const sh = window.__sh; sh.goTo(12, 0); window.__human('none', 20, () => 0, () => ({}), null); return window.__sh.minds().filter((m) => m.species === 'rollo').map((m) => m.state); });
check(r.every((s) => ['calm', 'perk', 'listen'].includes(s)), 'left alone, every one uncurls again', r.join(' '));

// ------------------------------------------------------------------ moonmoth
step('Pebble: the moonmoth follows light');
const moth = (kind, way) =>
  page.evaluate(([kind, way]) => {
    const sh = window.__sh;
    let next = null;
    let low = 99;
    const nearest = () => sh.minds().filter((m) => m.species === 'moonmoth').sort((a, b) => a.dist - b.dist)[0];
    // begin beside the lamp nearest a moth
    const t = window.__human(kind, 70, () => ({ m: nearest(), lamps: sh.lamps() }), (o, me, time) => {
      low = Math.min(low, o.m.alt);
      if (way === 'chase') return { to: o.m.pos, scan: true };
      if (way === 'jet') return { to: o.m.pos, jump: time % 3 > 0.2, scan: true };
      if (o.m.open) return { to: o.m.dist > 4 ? o.m.pos : undefined, scan: true };
      const lit = o.lamps.map((l, i) => ({ ...l, i })).filter((l) => l.t > 0);
      if (next === null) next = o.lamps.map((l, i) => ({ d: l.dist, i })).sort((a, b) => a.d - b.d)[0].i;
      const L = o.lamps[next];
      // wake this one; when the moth has come to it, go on to the one beside it
      if (L.t <= 0) return L.dist > 1.8 ? { to: L.pos } : { use: time % 0.6 < 0.3 };
      const over = Math.hypot(...o.m.pos.map((x, k) => x - L.pos[k])) < 10.5 && lit.length;
      if (over && L.t < 11 * 1 - 1.5 && Math.hypot(o.m.pos[0] - L.pos[0], o.m.pos[2] - L.pos[2]) < 4) next = (next + 1) % o.lamps.length;
      return {};
    }, () => sh.info().finds.includes('moonmoth'));
    return { t, low };
  }, [kind, way]);
const mothStart = () => page.evaluate(() => { const sh = window.__sh; sh.putAt(sh.lamps()[0].pos); sh.sim(14); });
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  for (let i = 0; i < 4; i++) {
    await forget();
    await mothStart();
    times.push((await moth(kind, 'lead')).t);
  }
  check(times.every((t) => t !== null), `${kind}: waking one lamp after another brings it down`, times.map((t) => t?.toFixed(0) ?? 'no').join(', ') + ' s');
}
await forget();
await mothStart();
// (the player before this one led it down: begin when the lamps are out and it is back at the treetops)
const rested = await page.evaluate(() => {
  const sh = window.__sh;
  const up = () => sh.lamps().every((l) => l.t <= 0) && sh.minds().filter((m) => m.species === 'moonmoth').every((m) => m.n === 0 && m.alt > 9.5);
  sh.sim(60, up);
  return up();
});
check(rested, 'when the lamps go out it flies up to the treetops again');
r = await moth('practised', 'chase');
check(r.t === null && r.low > 6, 'walking about under it does nothing', `never lower than ${r.low.toFixed(1)} m`);
await sh('set', 'jetpack', true);
r = await moth('practised', 'jet');
check(r.t === null, 'the jetpack only frightens it higher');
await sh('set', 'jetpack', false);

// ------------------------------------------------------------------ lilyhop
step('Bloom: the lilyhop flees from you');
await sh('visit', 'bloom');
const frog = (kind, way) =>
  page.evaluate(([kind, way]) => {
    const sh = window.__sh;
    const LAKE = [0, -2 * 95, 0];
    const uid = sh.minds().find((m) => m.species === 'lilyhop').uid;
    const see = () => sh.minds().find((m) => m.uid === uid);
    const states = new Set();
    const t = window.__human(kind, 70, see, (m, me) => {
      states.add(m.state);
      if (m.open) return { to: m.dist > 7 ? m.pos : undefined, scan: m.dist < 9 };
      if (way === 'straight') return { to: m.visible ? m.pos : undefined, run: true, scan: true };
      if (m.state === 'dive' || m.state === 'under' || m.state === 'back') {
        // wait well out in the water, over from its bit of shore
        return {};
      }
      // from the water's side
      return { to: m.pos };
    }, () => sh.info().finds.includes('lilyhop'));
    return { t, states: [...states] };
  }, [kind, way]);
/** Side 'water': in the lake, 14 m from the frog; side 'land': 14 m inland of it. */
const frogStart = (side) =>
  page.evaluate((side) => {
    const sh = window.__sh;
    const m = sh.minds().find((x) => x.species === 'lilyhop');
    sh.putAt(sh.along(m.pos, [0, -190, 0], 40));
    sh.sim(9);
    const h = sh.minds().find((x) => x.species === 'lilyhop');
    sh.putAt(sh.along(h.pos, [0, -190, 0], side === 'water' ? 14 : -14));
    sh.sim(0.5);
  }, side);
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  for (let i = 0; i < TRIES; i++) {
    await forget();
    await frogStart('water');
    times.push((await frog(kind, 'water')).t);
  }
  check(times.every((t) => t !== null), `${kind}: coming from the water drives it inland, out of breath`, times.map((t) => t?.toFixed(0) ?? 'no').join(', ') + ' s');
}
await forget();
await frogStart('land');
r = await frog('practised', 'straight');
check(r.states.includes('dive') && r.states.includes('under'), 'coming from the land sends it into the lake', `${r.states.join(' ')}; scanned: ${r.t?.toFixed(0) ?? 'no'}`);
await page.evaluate(() => { const sh = window.__sh; const m = sh.minds().find((x) => x.species === 'lilyhop'); sh.putAt(sh.along(m.pos, [0, -190, 0], -40)); sh.sim(14); });
r = (await sh('minds')).filter((m) => m.species === 'lilyhop');
check(r.every((m) => m.state === 'calm' && m.visible), 'and it always comes back to its shore', r.map((m) => m.state).join(' '));

// ------------------------------------------------------------------ steamray
step('Frost: the steamray rides on steam');
await sh('visit', 'frost');
const ray = (kind, dist) =>
  page.evaluate(([kind, dist]) => {
    const sh = window.__sh;
    const uid = sh.minds().find((m) => m.species === 'steamray').uid;
    const see = () => sh.minds().find((m) => m.uid === uid);
    const states = new Set();
    let mine = null;
    const t = window.__human(kind, 40, see, (m, me) => {
      sh.setAir(1);
      states.add(m.state);
      return { mx: 0, scan: m.open };
    }, () => sh.info().finds.includes('steamray'));
    return { t, states: [...states], knocks: sh.me().knocks };
  }, [kind, dist]);
const rayStart = (d) =>
  page.evaluate((d) => {
    const sh = window.__sh;
    const v = sh.vent(3);
    sh.putAt(sh.along(v, [0, 0, 0], d));
    sh.lookAt(v);
    sh.sim(3);
    sh.lookAt(v);
  }, d);
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  for (let i = 0; i < TRIES; i++) {
    await forget();
    await rayStart(8);
    times.push((await ray(kind)).t);
  }
  check(times.every((t) => t !== null), `${kind}: waiting a few steps from the geyser works`, times.map((t) => t?.toFixed(0) ?? 'no').join(', ') + ' s');
}
await forget();
await rayStart(4);
r = await ray('practised');
check(r.t === null && !r.states.includes('ride'), 'standing right by the geyser keeps it hidden', r.states.join(' '));

// ------------------------------------------------------------------ scuttle
step('Dune: the scuttle charges');
await sh('visit', 'dune');
const crab = (kind, way) =>
  page.evaluate(([kind, way]) => {
    const sh = window.__sh;
    const near = () => sh.minds().filter((m) => m.species === 'scuttle').sort((a, b) => a.dist - b.dist)[0];
    const k0 = sh.me().knocks;
    const states = new Set();
    let side = 1;
    const t = window.__human(kind, 60, near, (m, me) => {
      sh.setAir(1);
      states.add(m.state);
      if (m.open) return { to: m.dist > 7 ? m.pos : undefined, scan: m.dist < 9, run: true };
      if (way === 'stand') return { to: m.dist > 5 && m.state === 'calm' ? m.pos : undefined, scan: true };
      // claws up: run sideways, and keep running until it has gone by
      if (m.state === 'warn' || m.state === 'dash') {
        sh.lookAt(m.pos);
        return { mx: side, run: true };
      }
      return { to: m.dist > 6 ? m.pos : undefined };
    }, () => sh.info().finds.includes('scuttle'));
    return { t, states: [...states], hits: sh.me().knocks - k0, inv: sh.info().inv };
  }, [kind, way]);
for (const kind of ['practised', 'newcomer']) {
  const times = [];
  let hits = 0;
  for (let i = 0; i < TRIES; i++) {
    await forget();
    await approach('scuttle', 14);
    const x = await crab(kind, 'dodge');
    times.push(x.t);
    hits += x.hits;
  }
  check(times.every((t) => t !== null), `${kind}: stepping aside leaves it stuck in the sand`, `${times.map((t) => t?.toFixed(0) ?? 'no').join(', ')} s, knocked over ${hits} times in ${TRIES}`);
}
await forget();
await sh('set', 'inv', { crystal: 5, ice: 0, fruit: 0 });
await approach('scuttle', 14);
r = await page.evaluate(() => {
  const sh = window.__sh;
  const near = () => sh.minds().filter((m) => m.species === 'scuttle').sort((a, b) => a.dist - b.dist)[0];
  const k0 = sh.me().knocks;
  window.__human('none', 25, near, (m) => ({ to: m.dist > 5 && m.state === 'calm' ? m.pos : undefined }), () => sh.me().knocks > k0);
  return { hits: sh.me().knocks - k0, inv: sh.info().inv };
});
check(r.hits === 1 && r.inv.crystal === 4, 'standing in its way: thrown back, and one thing lost from the bag', JSON.stringify(r));

// ------------------------------------------------------------------ hints
step('hints only when asked for');
await forget();
await sh('visit', 'pebble');
await page.keyboard.press('KeyJ');
await page.waitForTimeout(300);
await page.click('#log [data-tab="finds"]');
check(!/It hears you/.test(await page.textContent('#log-body')), 'the log does not give the answer away');
await page.click('[data-hint="rollo"]');
check(/It hears you/.test(await page.textContent('#log-body')), 'until you press the lamp');
await page.screenshot({ path: new URL('./shots/hint.png', import.meta.url).pathname });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// ------------------------------------------------------------------ the setting
step('Extra time is a setting, off from the start');
await sh('visit', 'pebble');
check((await page.evaluate(() => localStorage.getItem('p.creatures.starhop.extra'))) !== '1', 'off until chosen');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.click('#p-options');
check(/off/.test(await page.textContent('#o-extra')), 'the menu says it is off', await page.textContent('#o-extra'));
await page.click('#o-extra');
check(/on/.test(await page.textContent('#o-extra')), 'and turns it on', await page.textContent('#o-extra'));
await k.reload();
await k.play();
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.click('#p-options');
check(/on/.test(await page.textContent('#o-extra')), 'and it is remembered');

await k.done();
