// The end of the game: it comes only when every one of Pip's and Bolt's quests is done, the player
// begins it, it can be skipped and seen again, it is saved, and saves from before it existed keep
// what they had: unfinished ones go on, finished ones are finished.
import { start } from './kit.mjs';

const k = await start('ending');
const { page, sh, check, step } = k;
const feast = () => sh('feast');
const text = (sel) => page.$eval(sel, (e) => e.textContent ?? '');
const island = () => page.evaluate(() => JSON.parse(localStorage.getItem('p.ending.couch.done') ?? 'null'));

await k.play('#t-new');
const fresh = await k.saved().then(async (s) => s ?? (await page.evaluate(() => window.__sh.save()), await k.saved()));
const FINDS = ['fernling', 'skitter', 'gloop', 'rollo', 'moonmoth', 'lilyhop', 'steamray', 'scuttle'];
/** A save with this many of Pip's and Bolt's quests done. */
const made = (pip, bolt, more = {}) => ({
  ...structuredClone(fresh),
  where: 'pebble',
  npc: { pip: { i: pip, acc: false }, bolt: { i: bolt, acc: false } },
  jetpack: true,
  hyperdrive: true,
  visited: ['pebble', 'bloom', 'frost', 'dune'],
  ...more,
});
async function go(save) {
  await k.load(save);
  await k.play();
  await sh('sim', 0.5);
}

step('it is not there before every quest is done');
for (const [p, b] of [[3, 4], [0, 0]]) {
  await go(made(p, b));
  const f = await feast();
  check(!f.lantern && !f.ended, `Pip ${p} of 4, Bolt ${b} of 4: no lantern`);
}
// the lantern walk (Pip's last quest) ends at the lantern: it stands there, but nothing lights it yet
const walking = made(3, 3);
walking.npc.pip.acc = true;
for (const [save, what] of [[made(4, 3), 'Pip 4 of 4, Bolt 3 of 4'], [walking, 'on the lantern walk']]) {
  await go(save);
  await sh('goNear', 'lantern');
  await sh('sim', 0.3);
  await page.waitForTimeout(300);
  check(!/lantern/i.test(await text('#prompt')), `${what}: the lantern cannot be lit`, await text('#prompt'));
  await page.keyboard.press('KeyE');
  await sh('sim', 0.5);
  await page.waitForTimeout(300);
  const f = await feast();
  check(f.t === null && !f.ended && f.guests === 0, 'and pressing does not begin the feast');
  check(!/star feast/i.test(await text('#tracker')), 'nor does the tracker speak of a feast', await text('#tracker'));
}

const last = made(3, 4, { inv: { crystal: 0, ice: 4, fruit: 4 }, finds: [] });
last.npc.pip.acc = true;
last.tale = { ...fresh.tale, lamps: [4, 3, 2, 1, 0], guests: ['bouncer', 'waddle', 'scuttle', 'shellby'] };
// the same quest in a save from when it asked for 4 star fruit and 4 ice, all gathered
const older = structuredClone(last);
delete older.tale;
let f;
for (const [save, what, left] of [[last, "Pip's last quest is handed in, with Bolt's all done", 4], [older, 'and in an older save, by what it asked then', 0]]) {
  step(what);
  await go(save);
  await sh('goNear', 'pip');
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(500);
  await page.click('#dialog button');
  await page.waitForTimeout(400);
  f = await feast();
  const i = await k.info();
  check(i.quest === 4 && f.lantern, 'the lantern stands by the pad');
  check(i.inv.fruit === left && i.inv.ice === left, left ? 'nothing is taken out of the bag' : 'the fruit and the ice are handed over', JSON.stringify(i.inv));
  check(i.hat === 'halo' && (await k.sh('places')).paints.includes('gold'), 'the orbit ring and the gold paint are given');
  check(!f.ended && f.t === null, 'and nothing begins by itself');
  check(/star feast/i.test(await text('#toast')), 'it is said aloud and in a line', await text('#toast'));
  check(/lantern/.test(await text('#tracker')), 'the tracker says what is left to do', await text('#tracker'));
  check(JSON.stringify(await sh('markers')).includes('🏮'), 'and a marker shows where');
}
await page.evaluate(() => window.__sh.save());
check((await k.saved()).ended === false, 'saved as not ended yet');
await k.reload();
await k.play();
check((await feast()).lantern && !(await feast()).ended, 'come back another day: it still waits');
await sh('visit', 'bloom');
await page.waitForTimeout(300);
check(/Pebble/.test(await text('#tracker')) && !(await feast()).lantern, 'from another planet: fly to Pebble first', await text('#tracker'));
await sh('visit', 'pebble');

step('the feast');
await go(made(4, 4, { finds: (await sh('info')).species ?? FINDS, trials: { hops: 12 }, echoes: [] }));
await sh('goNear', 'lantern');
await sh('sim', 0.2);
await page.waitForTimeout(300);
await k.shot('ending-lantern');
check(/lantern/.test(await text('#prompt')), 'the lantern offers to be lit', await text('#prompt'));
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.feast().t !== null, null, { timeout: 5000 });
f = await feast();
check(f.guests >= 2, 'Pip, Bolt and the creatures you know come', `${f.guests} guests`);
check(f.guests <= 11, 'but not a crowd');
check(f.ended, 'from the moment it is lit the game is finished');
const place = (await sh('me')).pos;
let caps = new Set();
for (const [at, name] of [[4, 'dusk'], [12, 'dance'], [18, 'lanterns'], [27, 'fireworks'], [33, 'sky']]) {
  await page.evaluate((at) => window.__sh.sim(60, () => window.__sh.feast().t >= at), at);
  await page.waitForTimeout(300);
  caps.add(await text('#toast'));
  await k.shot(`ending-${name}`);
}
check(caps.size >= 4, 'it tells what you did, a line at a time', [...caps].join(' | '));
check(Math.hypot(...(await sh('me')).pos.map((x, i) => x - place[i])) < 0.5, 'you stand among them and watch');
await page.evaluate(() => window.__sh.sim(20, () => window.__sh.feast().t >= 38.2));
await page.waitForTimeout(500);
check((await k.info()).overlay === 'ending', 'then the last card');
const card = await text('#e-rows');
check(/8\/8/.test(card) && /1\/6/.test(card), 'with your own numbers', card);
await k.shot('ending-card');
await page.click('#e-close');
await page.waitForTimeout(400);
f = await feast();
check(f.t === null && f.guests === 0 && !f.watching && (await k.info()).overlay === null, 'and you can play on');
await page.keyboard.down('KeyW');
await page.waitForTimeout(700);
await page.keyboard.up('KeyW');
check(Math.hypot(...(await sh('me')).pos.map((x, i) => x - place[i])) > 0.3, 'walking works again');
check((await k.saved()).ended === true, 'saved as ended');
await k.shot('ending-after');

step('again, and past it');
await sh('goNear', 'lantern');
await page.waitForTimeout(400);
check(/again/.test(await text('#prompt')), 'the feast can be had again', await text('#prompt'));
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.feast().t > 2.7, null, { timeout: 30000 });
await page.waitForTimeout(200);
check(/Skip/.test(await text('#prompt')), 'and it says how to skip');
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
check((await k.info()).overlay === 'pause', 'it can be paused');
const t0 = (await feast()).t;
await page.waitForTimeout(700);
check((await feast()).t === t0, 'and waits meanwhile');
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.keyboard.press('KeyE');
await page.waitForFunction(() => window.__sh.info().overlay === 'ending', null, { timeout: 8000 }).catch(() => {});
check((await k.info()).overlay === 'ending', 'skipping goes to the card');
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
check((await k.info()).overlay === null, 'Enter plays on');
await k.reload();
check(await page.$eval('#title', (e) => e.classList.contains('finished')), 'the title has a star');
await k.shot('ending-title');
await k.play();
check((await feast()).ended && (await feast()).lantern, 'still finished after a reload');

step("Bolt's last quest is the last one");
const bolts = made(4, 3, { where: 'bloom', gears: [0, 1, 2] });
bolts.npc.bolt.acc = true;
await go(bolts);
await sh('goNear', 'bolt');
await page.waitForTimeout(400);
await page.keyboard.press('KeyE');
await page.waitForTimeout(500);
await page.click('#dialog button');
await page.waitForTimeout(400);
f = await feast();
check(!f.lantern && !f.ended && /star feast/i.test(await text('#toast')), 'handed in on Bloom: told of the feast', await text('#toast'));
check(/Pebble/.test(await text('#tracker')), 'the tracker sends you to Pebble');
await sh('visit', 'pebble');
check((await feast()).lantern, 'where the lantern now stands');

step('saves from before there was an ending');
const old = (p, b) => {
  const s = made(p, b);
  delete s.ended;
  delete s.trials;
  delete s.song;
  return s;
};
await go(old(4, 4));
f = await feast();
check(f.ended && f.lantern, 'finished before: finished now, and the lantern is lit');
await page.evaluate(() => window.__sh.save());
check((await k.saved()).ended === true, 'and it is saved so');
await go(old(3, 4));
check(!(await feast()).ended && !(await feast()).lantern, 'unfinished before: goes on where it was');
await go({ ...old(4, 4), hats: ['none'], v: 1, quest: 4, npc: undefined });
check(!(await feast()).ended, "a save from before Bolt had quests: Pip's are done, Bolt's are not");
await k.done();
