// The comet (comet.ts): its tail takes hold of a ship flown into it, ice comes down the tail with a way
// through, behind the head it is calm, and round the sun only the head's shadow keeps the heat off.
// Played by simulated players with human limits (see kit.mjs).
import { start } from './kit.mjs';

const SAVE = { v: 2, where: 'space', shipPos: [2400, 400, 1300], shipQuat: [0, 0, 0, 1], npc: { pip: { i: 1, acc: false }, bolt: { i: 0, acc: false } } };
const k = await start('comet', { save: SAVE });
const { page, check, step, note } = k;
await k.play();

step('its way round');
let r = await page.evaluate(() => {
  const s = window.__sh;
  const P = { pebble: [2400, 0, 600, 170], bloom: [-900, 150, 3000, 330], frost: [-3000, -250, -1500, 290], dune: [6200, 400, 5600, 360] };
  const near = {};
  let clear = 9999;
  let sun = 9999;
  for (let t = 0; t < 173; t++) {
    const c = s.cometAt(t);
    const d = Math.hypot(...c);
    sun = Math.min(sun, d);
    for (const [id, [x, y, z, rad]] of Object.entries(P)) {
      near[id] = Math.min(near[id] ?? 1e9, Math.round(Math.hypot(c[0] - x, c[1] - y, c[2] - z)));
      for (let q = 0; q <= 2400; q += 60) {
        const g = c.map((v) => v * (1 + q / d));
        clear = Math.min(clear, Math.hypot(g[0] - x, g[1] - y, g[2] - z) - rad * 1.2 - 36 - q * 0.031);
      }
    }
  }
  return { near, clear: Math.round(clear), sun: Math.round(sun) };
});
check(r.near.pebble < 1300 && r.near.bloom < 1300 && r.near.frost < 1300, 'it passes near Pebble, Bloom, and Frost', JSON.stringify(r.near));
check(r.near.pebble > 960, 'and stays outside the ring race');
check(r.clear > 60 && r.sun > 1000, 'its whole tail keeps clear of every planet, all the way round', `${r.clear} m to spare, ${r.sun} m from the sun`);

step('getting on');
r = await page.evaluate(() => {
  const s = window.__sh;
  const tail = (t, z, side) => {
    const c = s.cometAt(t);
    const d = Math.hypot(...c);
    return c.map((v, i) => v * (1 + z / d) + (i === 1 ? side : 0));
  };
  // flown by hand at the tail, from the side of it
  s.cometIn(60, 900);
  s.bot(() => ({ slide: true }));
  s.sim(0.1);
  s.bot(() => ({}));
  s.sim(0.1);
  s.bot(() => ({ slide: true }));
  s.sim(0.1);
  s.bot(() => ({}));
  const off = !s.comet().riding;
  s.sim(1);
  const quiet = !s.comet().riding;
  let on = null;
  for (const from of [420, -420]) {
    s.cometClock(70);
    s.shipAt(tail(70, 900, from), tail(72.8, 900, 0), 150);
    s.sim(12, () => s.comet().riding);
    on = on === false ? false : s.comet().riding;
    const v = s.comet();
    if (v.riding) (s.bot(() => ({ slide: true })), s.sim(0.1), s.bot(() => ({})), s.sim(5));
  }
  return { off, quiet, on, after: s.comet().riding };
});
check(r.off && r.quiet, 'Space lets go of it, and it does not grab you again at once');
check(r.on, 'flying into the tail from above or below is enough');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.cometIn(20, 1500);
  s.bot(() => ({ yaw: 1 }));
  const out = s.sim(8, () => !s.comet().riding);
  return { out, riding: s.comet().riding };
});
check(!r.riding && r.out > 1.5, 'steering on out of the side takes you out', `${r.out.toFixed(1)} s`);

step('playing it');
// (`reads`: goes to the ring that shows where the shadow will be; it stands still, so seeing it late matters less)
const play = ({ kind, how, seed, at = 176, from = 1500, long = 120, reads = false }) => {
  const s = window.__sh;
  window.__seed(seed);
  let z0 = seed * 7919;
  Math.random = () => ((z0 = (z0 * 48271) % 2147483647) / 2147483647);
  s.bot(null);
  s.set('comet', []);
  s.cometIn(at + (seed % 5), from);
  const miss = kind === 'newcomer' ? 7 : 2;
  let aim = [0, 0];
  let next = 0;
  let hits = 0;
  let was = 0;
  let waves = 0;
  let blown = 0;
  let aboard = false;
  let head = null;
  let sparks = 0;
  let plan = null;
  let old = [0, 0, 0];
  // the way through a wave: the free spot nearest to where I am
  const gap = (w, me) => {
    const wide = 36 + w.z * 0.031;
    const eta = Math.max(0, (me[2] - w.z) / 200);
    const c = Math.cos(w.spin * eta);
    const q = Math.sin(w.spin * eta);
    const bits = w.bits.map(([x, y, rad]) => [x * c - y * q, x * q + y * c, rad]);
    let best = null;
    for (let x = -0.85; x <= 0.86; x += 0.085)
      for (let y = -0.85; y <= 0.86; y += 0.085) {
        if (Math.hypot(x, y) > 0.86) continue;
        const p = [x * wide, y * wide];
        const room = Math.min(...bits.map((b) => Math.hypot(b[0] - p[0], b[1] - p[1]) - b[2])) - 2.2;
        if (room < 1) continue;
        const cost = Math.hypot(p[0] - me[0], p[1] - me[1]) - Math.min(room, 9) * 3;
        if (!best || cost < best.cost) best = { cost, p };
      }
    return best?.p ?? [me[0], me[1]];
  };
  const go = (p, me) => ({ yaw: Math.max(-1, Math.min(1, (p[0] - me[0]) / 9)), pitch: Math.max(-1, Math.min(1, (p[1] - me[1]) / 9)) });
  const secs = window.__human(
    kind,
    long,
    () => ({ v: s.comet() }),
    ({ v }, _me, now) => {
      if (now > next) (next = now + 1.2), (aim = [(window.__rnd() * 2 - 1) * miss, (window.__rnd() * 2 - 1) * miss]);
      const me = s.comet().at; // (one's own ship is felt, not seen)
      if (how === 'idle') return {};
      if (!v.riding) return {};
      if (!v.aboard) {
        const w = v.waves.filter((q) => q.z < me[2] - 4).sort((a, b) => b.z - a.z)[0];
        const thr = how === 'boost' ? 0 : kind === 'newcomer' ? 0 : 1;
        if (!w || w.bits.length < 3) return { ...go([0, 0], me), thr, boost: how === 'boost' };
        plan = gap(w, me);
        // too far to go in the time there is: ease off, and let it come
        const need = Math.hypot(plan[0] - me[0], plan[1] - me[1]) / 62 + 0.35;
        const tight = how !== 'flat out' && how !== 'boost' && need > (me[2] - w.z) / 230;
        return { ...go([plan[0] + aim[0], plan[1] + aim[1]], me), thr: tight ? -1 : how === 'flat out' ? 1 : thr, boost: how === 'boost' };
      }
      // behind the head: go with it as it swings (steady movement can be foreseen), out for a spark in between
      const h = v.head;
      const vel = [h[0] - old[0], h[1] - old[1]];
      old = [h[0], h[1]];
      // the ring that shows where the shadow will be stands still: seeing it late does not matter much
      if (reads && v.target) return go([v.target[0] + aim[0], v.target[1] + aim[1]], me);
      const lead = kind === 'newcomer' ? 26 : 14;
      let to = [h[0] + vel[0] * lead + aim[0], h[1] + vel[1] * lead + aim[1]];
      if (how !== 'safe' && v.spark && v.flare.state === 'rest' && v.flare.t > (kind === 'newcomer' ? 1.2 : 0.6)) to = [v.spark[0] + vel[0] * lead + aim[0], v.spark[1] + vel[1] * lead + aim[1]];
      return go(to, me);
    },
    () => {
      const v = s.comet();
      if (v.stun > was + 0.5) hits++;
      was = v.stun;
      if (v.aboard && !aboard) head ??= s.info().time ?? 1;
      if (aboard && !v.aboard && v.riding) (blown++, hits--);
      aboard = v.aboard;
      sparks = Math.max(sparks, v.caught);
      waves = Math.max(waves, v.waves.length);
      return !v.riding || v.done.includes('round');
    },
  );
  s.bot(null);
  const v = s.comet();
  return { hits, blown, head: v.done.includes('head'), round: v.done.includes('round'), sparks, secs, met: v.met, riding: v.riding };
};
const got = {};
for (const [name, a, tries] of [
  ['practised', { kind: 'practised', reads: true }, 6],
  ['newcomer', { kind: 'newcomer', reads: true, at: 130, long: 170 }, 8],
  ['nobody steering', { kind: 'practised', how: 'idle' }, 3],
  ['never easing off', { kind: 'practised', how: 'flat out' }, 4],
  ['boosting all the way', { kind: 'practised', how: 'boost' }, 4],
]) {
  got[name] = [];
  for (let i = 0; i < tries; i++) got[name].push(await page.evaluate(play, { ...a, seed: 3 + i * 7 }));
  note(`${name}: ${got[name].map((g) => `${g.head ? 'head' : '-'}${g.round ? '+round' : ''} (${g.hits} hits, ${g.blown} blown, ${g.sparks} sparks, ${Math.round(g.secs ?? 120)} s)`).join(', ')}`);
}
const n = (a, f) => got[a].filter(f).length;
check(n('practised', (g) => g.round) >= 5, 'practised players go round the sun with it', `${n('practised', (g) => g.round)} of 6`);
check(n('newcomer', (g) => g.head) >= 6, 'newcomers reach the head, after some knocks', `${n('newcomer', (g) => g.head)} of 8`);
check(n('newcomer', (g) => g.round) >= 1 && n('newcomer', (g) => g.round) < 8, 'and some of them go round the sun within three minutes, not all', `${n('newcomer', (g) => g.round)} of 8`);
check(n('newcomer', (g) => g.hits + g.blown > 0) >= 6, 'and it is no walkover for them');
check(n('nobody steering', (g) => g.head) === 0, 'nobody gets up there without steering');
check(n('boosting all the way', (g) => g.hits > 0) >= 2, 'boosting up costs knocks');

step('no short way in');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({}));
  s.set('comet', []);
  s.cometIn(120, 200);
  s.sim(1.2);
  return { z: s.comet().at[2], done: s.comet().done };
});
check(r.z > 900 && r.done.length === 0, 'flying in right behind the head, you are swept down the tail first', `${Math.round(r.z)} m`);

step('learning it in steps');
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({}));
  // hit by the ice above the ring halfway, and below it (nobody steers: sooner or later they meet some)
  const fall = (z) => {
    for (let i = 0; i < 12; i++) {
      s.cometIn(60, 1190);
      s.sim(2);
      s.cometUp(z);
      let hit = false;
      let most = 0;
      s.sim(12, () => {
        const v = s.comet();
        if (v.stun > 1) hit = true;
        if (hit) most = Math.max(most, v.at[2]);
        return (hit && v.stun <= 0) || v.aboard;
      });
      if (hit) return most;
    }
    return null;
  };
  return { above: fall(640), below: fall(1050) };
});
check(r.above !== null && r.above <= 701 && r.below > 1000, 'once through the ring halfway, no knock throws you below it', `down to ${Math.round(r.above)} m, and from below it to ${Math.round(r.below)} m`);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({}));
  const up = () => (s.cometIn(200, 1300), s.cometUp());
  up();
  // out in the light for the first breath
  s.sim(12, () => (s.cometMove(s.comet().head[0] + 40, s.comet().head[1]), s.comet().flare.state === 'blow'));
  const weak = s.comet().weak;
  s.sim(1.3);
  const still = s.comet().aboard;
  s.sim(12, () => (s.comet().aboard && s.cometMove(s.comet().head[0] + 40, s.comet().head[1]), !s.comet().aboard));
  const second = s.comet().aboard;
  // and in the ring, sitting still from the moment it shows
  up();
  let safe = 0;
  let to = null;
  let two = 0;
  s.sim(40, () => {
    const v = s.comet();
    if (!v.aboard) return true;
    if (v.target) (to ??= v.target);
    else to = null;
    const p = to ?? v.head;
    s.cometMove(p[0], p[1]);
    safe = v.met;
    two = Math.max(two, v.sparks.length);
    return v.met >= 5;
  });
  return { weak, still, second, safe, two };
});
check(r.weak && r.still && !r.second, 'the first breath of the sun only pushes, the next one throws you off', JSON.stringify(r));
check(r.safe >= 4, 'whoever goes to the ring and stays there is in the shadow when it blows', `${r.safe} breaths`);
check(r.two === 2, 'further on two sparks hang out in the light at a time');

step('in the calm');
const follow = (secs, out, stop) =>
  page.evaluate(
    ([secs, out, stop]) => {
      const s = window.__sh;
      s.bot(() => ({}));
      const f = () => {
        const v = s.comet();
        const to = out === 'gem' && v.spark ? v.spark : [v.head[0] + (out === 'light' ? 40 : 0), v.head[1]];
        if (v.aboard) s.cometMove(to[0], to[1]);
        return stop === 'met' ? v.met > 0 : stop === 'off' ? !v.aboard : false;
      };
      return s.sim(secs, f);
    },
    [secs, out, stop],
  );
const aboard = (t) =>
  page.evaluate((t) => {
    const s = window.__sh;
    s.bot(() => ({}));
    s.cometIn(t, 1300);
    s.cometUp();
    return s.comet().aboard;
  }, t);
check(await aboard(110), 'behind the head');
const ice = await page.evaluate(() => window.__sh.info().inv.ice);
await follow(40, 'gem');
r = await page.evaluate(() => window.__sh.info().inv.ice);
check(r - ice === 3, 'ice crystals drift by on the long way there, three to a ride', `${r - ice}`);
await aboard(200);
r = { secs: await follow(30, 'light', 'off'), v: await page.evaluate(() => window.__sh.comet()) };
check(r.v.riding && !r.v.aboard, 'in the light when the sun blows: thrown back down the tail', `${r.secs.toFixed(1)} s`);
await page.evaluate(() => window.__sh.sim(2));
r = await page.evaluate(() => window.__sh.comet().at[2]);
check(r > 400 && r < 1100, 'part of the way, not all of it', `${Math.round(r)} m`);

step('a pause, the autopilot, and the log');
await aboard(200);
await page.keyboard.press('Escape');
r = await page.evaluate(() => {
  const s = window.__sh;
  const a = s.comet().pos;
  s.sim(20);
  const b = s.comet().pos;
  return Math.hypot(...a.map((x, i) => x - b[i]));
});
check(r < 40, 'it stands still while the game is paused', `${r.toFixed(1)} m`);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
r = await page.evaluate(() => {
  const s = window.__sh;
  s.bot(() => ({ slide: true }));
  s.sim(0.1);
  s.bot(null);
  s.set('comet', ['head', 'round']);
  s.save();
  return s.comet().riding;
});
check(!r && (await k.saved()).comet.join() === 'head,round', 'let go; and what you have done is saved');
await page.evaluate(() => (window.__sh.sim(5), window.__sh.cometIn(60, 1300), window.__sh.bot(null)));
await page.keyboard.press('KeyZ');
await page.waitForTimeout(400);
r = await page.evaluate(() => ({ riding: window.__sh.comet().riding, auto: window.__sh.info().autopilot }));
check(!r.riding && r.auto === true, 'the autopilot lets go of the comet and flies on', JSON.stringify(r));
await page.keyboard.press('KeyZ');
await page.keyboard.press('KeyJ');
await page.waitForTimeout(300);
r = await page.evaluate(() => document.querySelector('#log-body').textContent);
check(/The comet/.test(r) && /round the sun in its shadow/.test(r) && !/five sun sparks/.test(r), 'the log tells it');
await k.done();
