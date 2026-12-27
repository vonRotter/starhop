// The giant's song, from the first bell to the moon: every clue is found by doing the right thing in the
// right place, wrong tries are answered honestly and cost nothing, nothing in the game points the way,
// hints come only when asked for, and it can be left and picked up again at every step.
import { start } from './kit.mjs';

const k = await start('mystery');
const { page, sh, check, step, note } = k;
await k.play('#t-new');
const song = () => sh('song');
const seen = async () => (await song()).state.seen;
const wait = (s) => sh('sim', s);
const NAMES = ['circle', 'triangle', 'square', 'star'];

/** The state survives leaving the game: reload, continue, and compare. */
async function comeBack(what) {
  const before = (await song()).state;
  await page.evaluate(() => window.__sh.save());
  await k.reload();
  await k.play();
  const after = (await song()).state;
  check(JSON.stringify(before) === JSON.stringify(after), `saved and found again: ${what}`, after.seen.join(' '));
}
const ringBell = (note) =>
  page.evaluate((note) => {
    const sh = window.__sh;
    const b = sh.song().bells[note];
    sh.setAir(1);
    sh.putAt(sh.along(b, sh.song().giant, -1.2));
    sh.sim(0.15);
    const n = sh.song().rung.length;
    sh.bot((t) => ({ use: true }));
    sh.sim(0.05);
    sh.bot(null);
    sh.sim(0.1);
    return [n, sh.song().rung.length];
  }, note);
async function play(notes) {
  for (const n of notes) await ringBell(n);
}

// ------------------------------------------------------------------ meeting it
step('Frost: the bells and the dark jewels');
await sh('visit', 'frost');
const first = await song();
const S = first.song;
note(`this game's song: ${S.order.map((x) => `${x} ${S.parts[x].map((n) => NAMES[n]).join(' ')}`).join(' | ')}`);
check(first.bells.length === 4 && first.lit.every((x) => !x), 'four bells, three jewels, all dark');
check((await seen()).length === 0, 'nothing in the notebook yet');
await sh('goNear', 'use:giant');
await wait(0.5);
let markers = await sh('markers');
check(!JSON.stringify(markers).match(/🎵|🔔.*bell/), 'no marker points at any part of it');
await page.keyboard.press('KeyJ');
await page.waitForTimeout(250);
check(!(await page.isVisible('#log [data-tab="song"]')), 'the log says nothing about it before you find it');
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const r = await ringBell(2);
check(r[0] === 0 && r[1] === 1, 'a bell rings, and its note shows under the first jewel');
check((await seen()).includes('bells'), 'and now the notebook has a page for it');
await wait(16);
check((await song()).rung.length === 0, 'left alone, the bells forget what was rung');
await comeBack('after the first bell');

// ------------------------------------------------------------------ wrong tries
step('wrong tries');
const wrongAll = S.notes.map((n) => (n + 1) % 4);
await play(wrongAll);
check((await song()).judging, 'after nine notes the jewels answer');
await wait(3.5);
let v = await song();
check(v.lit.every((x) => !x) && !v.state.done, 'all wrong: no jewel stays lit');
check(/No jewel/.test((await k.info()).toast ?? ''), 'and it says so', (await k.info()).toast);
await wait(5);
check((await song()).rung.length === 0, 'then you can try again');
// the right parts in the wrong order: only what stands in its own place counts
const swapped = [...S.parts[S.order[1]], ...S.parts[S.order[0]], ...S.parts[S.order[2]]];
const inv = (await k.info()).inv;
await play(swapped);
await wait(3.5);
v = await song();
check(v.lit.join() === 'false,false,true', 'right parts in the wrong order: only the one in its place stays lit', v.lit.join());
check(v.gold.join() === 'false,false,true', 'and only that one turns gold', v.gold.join());
check(/One jewel/.test((await k.info()).toast ?? ''), 'and it says how many', (await k.info()).toast);
check(JSON.stringify((await k.info()).inv) === JSON.stringify(inv), 'a wrong try costs nothing');
check((await song()).state.tries === 2, 'two tries so far');
await wait(5);
await ringBell(0);
await sh('visit', 'pebble');
await sh('visit', 'frost');
check((await song()).rung.length === 0, 'flying away in the middle of a try leaves nothing stuck');

// ------------------------------------------------------------------ hints
step('hints, only when asked for');
await page.keyboard.press('KeyJ');
await page.waitForTimeout(250);
await page.click('#log [data-tab="song"]');
let text = await page.textContent('#log-body');
check(!/A big sleeper|three parts|dots/.test(text), 'the notebook gives no advice by itself', text.trim().slice(0, 80));
const hints = [];
for (let i = 0; i < 12 && (await page.$('[data-songhint]')); i++) {
  await page.click('[data-songhint]');
  hints.push(await page.$$eval('#log-body .hint', (e) => e.at(-1).textContent));
}
check(hints.length === 8 && new Set(hints).size === 8, 'eight hints, from vague to plain', '');
for (const h of hints) note(h);
check(!hints.some((h) => /circle|triangle|square|red|yellow|blue|green/i.test(h)), 'none of them gives the notes');
await page.screenshot({ path: new URL('./shots/mystery-hints.png', import.meta.url).pathname });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
await comeBack('hints asked for');

// ------------------------------------------------------------------ snow
step('Frost: the eye');
await sh('goNear', 'use:giant');
await wait(0.3);
const knock = () =>
  page.evaluate(() => {
    const sh = window.__sh;
    sh.goNear('use:giant');
    sh.sim(0.1);
    sh.bot(() => ({ use: true }));
    sh.sim(0.05);
    sh.bot(null);
    const shown = [];
    sh.sim(8, () => {
      const n = sh.song().eye.filter(Boolean).length;
      if (n && shown.at(-1) !== n) shown.push(n);
      return false;
    });
    return shown;
  });
const k1 = await knock();
const k2 = await knock();
check(k1.length === 0 && k2.length === 0 && !(await seen()).includes('snow'), 'one knock or two: only snoring');
const k3 = await knock();
check(k3.join() === '1,2,3', 'the third knock: the eye stays open and shows three notes, one after another', k3.join());
check((await seen()).includes('snow'), 'and the notebook has them');
await comeBack('the eye');

// ------------------------------------------------------------------ flower
step('Bloom: the flowers');
await sh('visit', 'bloom');
const ring = (moving) =>
  page.evaluate((moving) => {
    const sh = window.__sh;
    const c = sh.song().ring;
    sh.putAt(sh.along(c, [0, 0, 0], 2));
    const shown = [];
    let t = 0;
    sh.bot(() => ((t += 1 / 60), moving ? { mx: t % 2 < 1 ? 1 : -1 } : {}));
    sh.sim(9, () => {
      const n = sh.song().sung.filter(Boolean).length;
      if (shown.at(-1) !== n) shown.push(n);
      return false;
    });
    sh.bot(null);
    return shown;
  }, moving);
const m1 = await ring(true);
check(m1.join() === '0' && !(await seen()).includes('flower'), 'walking about among them: no song', m1.join());
const m2 = await ring(false);
check(m2.slice(0, 4).join() === '0,1,2,3', 'standing quite still: three notes', m2.join());
check((await seen()).includes('flower'), 'and the notebook has them');
await comeBack('the flowers');

// ------------------------------------------------------------------ sun
step('Dune: the dark glass');
await sh('visit', 'dune');
const atGlass = (s) =>
  page.evaluate((s) => {
    const sh = window.__sh;
    sh.setAir(1);
    sh.putAt(sh.along(sh.song().glassAt, [0, 0, 0], 3));
    sh.sim(s, () => (sh.setAir(1), false));
    return sh.song().glass.filter(Boolean).length;
  }, s);
check((await atGlass(3)) === 0 && !(await seen()).includes('sun'), 'without the sun disc the glass is dark');
await sh('goNear', 'use:sunstones');
await wait(0.3);
await page.evaluate(() => {
  const sh = window.__sh;
  sh.bot(() => ({ use: true }));
  sh.sim(0.05);
  sh.bot(null);
  sh.sim(2);
});
const walk = await page.evaluate(() => {
  // on foot, all the way from the disc to the glass, at a run: is there time enough?
  const sh = window.__sh;
  const goal = sh.song().glassAt;
  let secs = 0;
  let away = 0;
  let side = 1;
  let last = null;
  let stuck = 0;
  sh.bot(() => {
    sh.setAir(1);
    const me = sh.me().pos;
    const d = Math.hypot(...me.map((x, i) => x - goal[i]));
    if (last !== null && last - d < 0.05) stuck++;
    else stuck = Math.max(0, stuck - 1);
    last = d;
    if (stuck > 15) {
      away = 40;
      stuck = 0;
      side = -side;
    }
    if (away-- > 0) return { mx: side, my: 0.3, run: true, jump: away % 20 === 0 };
    return { to: goal, run: true };
  });
  secs = sh.sim(170, () => Math.hypot(...sh.me().pos.map((x, i) => x - goal[i])) < 8);
  sh.bot(null);
  return { secs, charge: sh.song().charge };
});
check(walk.charge > 10, 'the glass keeps the light long enough to walk there', `${walk.secs.toFixed(0)} s on foot, ${walk.charge.toFixed(0)} s of light left`);
check((await atGlass(3)) === 3, 'with the sun disc turned, three notes stand in the glass');
check((await seen()).includes('sun'), 'and the notebook has them');
await comeBack('the glass');

// ------------------------------------------------------------------ stars
step('Pebble: the stars');
await sh('visit', 'pebble');
await sh('goNear', 'use:stargazer');
await page.waitForTimeout(300);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => !!window.__sh.info().scope, null, { timeout: 8000 }).catch(() => {});
await page.waitForTimeout(400);
// (held across a few frames, as a finger does: A is read as steering, and a tap between two slow frames is not seen)
await page.keyboard.down('KeyA');
await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));
await page.keyboard.up('KeyA');
await page.waitForFunction(() => window.__sh.info().scope === 'stars', null, { timeout: 8000 }).catch(() => {});
check((await k.info()).scope === 'stars', 'the telescope turns to a giant drawn in stars');
check((await seen()).includes('stars'), 'and the notebook has the signs and their dots');
await page.waitForTimeout(3500);
await k.shot('mystery-stars');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.keyboard.press('KeyJ');
await page.waitForTimeout(250);
await page.click('#log [data-tab="song"]');
await k.shot('mystery-notebook');
text = await page.textContent('#log-body');
check(/In the glass/.test(text) && /flowers sang/.test(text) && /giant's eye/.test(text) && /stars/.test(text), 'all four pages are in the notebook');
const page_ = () => page.$eval('#log-body', (e) => ({ top: Math.round(e.scrollTop), room: e.scrollHeight - e.clientHeight }));
await page.click('#log [data-tab="finds"]');
await page.waitForTimeout(150);
const shut = await page.$eval('#log-close', (e) => e.getBoundingClientRect().bottom < window.innerHeight);
await page.focus('#log-close');
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(150);
const read = await page_();
check(shut && read.room > 100 && read.top > 50, 'a long page can be read with the arrow keys, and Close stays in sight', JSON.stringify(read));
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
await comeBack('the stars');

// ------------------------------------------------------------------ the song
step('Frost: the whole song');
await sh('visit', 'frost');
check(!(await song()).moon, 'no moon yet');
await play(S.notes);
await wait(3);
check((await song()).lit.every(Boolean), 'all three jewels are lit');
await wait(1);
check((await song()).state.done, 'the giant wakes');
check((await sh('feast')).watching && !(await page.isVisible('#tracker')), 'and the camera shows it, with nothing in the way');
for (const [i, secs] of [2.2, 2.6, 3, 3].entries()) {
  await wait(secs);
  await page.waitForTimeout(250);
  await k.shot(`mystery-wake-${i + 1}`);
}
await wait(5);
check(!(await sh('feast')).watching, 'then the view is yours again');
v = await song();
check(v.moon && v.wake > 14, 'and its moon stands in the sky');
await k.shot('mystery-awake');
// what was ice is not an invisible wall
const wall = await page.evaluate(() => {
  const sh = window.__sh;
  const g = sh.song().giant;
  sh.putAt(sh.along(g, sh.song().bells[1], 9));
  sh.sim(0.2);
  sh.bot(() => ({ to: g }));
  sh.sim(4);
  sh.bot(null);
  const me = sh.me().pos;
  return Math.hypot(...me.map((x, i) => x - g[i]));
});
check(wall < 5, 'where the ice was you can walk right up to the giant', `${wall.toFixed(1)} m from its middle`);
await page.evaluate(() => {
  const sh = window.__sh;
  sh.goNear('use:giant');
  sh.sim(0.2);
  window.__a0 = sh.me().alt;
  sh.bot((t) => ({ use: true }));
  sh.sim(0.05);
  sh.bot(null);
  sh.sim(0.8);
});
check((await page.evaluate(() => window.__sh.me().alt - window.__a0)) > 8, 'say hello, and it tosses you up');
await wait(4);
check((await sh('me')).onGround, 'and you come down in one piece');
await comeBack('awake');
await sh('visit', 'pebble');
await wait(0.3);
check((await song()).moon, 'the moon is there from Pebble too, also after a reload');

// ------------------------------------------------------------------ other games, other songs
step('every new game has its own song');
const five = await page.evaluate(() => {
  const out = [];
  for (let i = 0; i < 5; i++) {
    window.__sh.newSong(1000 + i * 77);
    out.push(JSON.stringify(window.__sh.song().song.notes) + window.__sh.song().song.order.join());
  }
  return out;
});
check(new Set(five).size === 5, 'five seeds, five songs');

step('an old save, from before there was a song');
const old = await k.saved();
delete old.song;
delete old.trials;
await k.load(old);
await k.play();
const st = (await song()).state;
check(st.seen.length === 0 && !st.done && st.seed > 0, 'gets a song of its own and can begin', `seed ${st.seed}`);
await page.waitForTimeout(6500);
await page.evaluate(() => window.__sh.save());
const seed = (await k.saved()).song.seed;
await k.reload();
await k.play();
check((await song()).state.seed === seed && seed === st.seed, 'and keeps it');
await k.done();
