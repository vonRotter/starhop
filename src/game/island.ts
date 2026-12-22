import { couch, profileKey } from '../couch';
import { PLACES } from './places';
import { QUESTS, questDone, type GameState } from './state';

// What the Couch island hears about this game: a short list of things done, each written once with
// the time of the first one and never taken away ("p.<id>.island.from.starhop"). The island only reads
// it. Played on its own, nothing is written.

const KEY = 'island.from.starhop';
const told = new Set<string>();

/** Tell the island about things the player has done (safe to call often: each is written once). */
export function tellIsland(done: string[]): void {
  if (!couch) return;
  const fresh = done.filter((id) => !told.has(id));
  if (!fresh.length) return;
  try {
    let book: Record<string, number> = {};
    try {
      const d = (JSON.parse(localStorage.getItem(profileKey(KEY)) ?? 'null') as { done?: unknown } | null)?.done;
      if (d && typeof d === 'object' && !Array.isArray(d)) book = d as Record<string, number>;
    } catch { /* unreadable: start a new list (this game's save fills it in again) */ }
    const add = fresh.filter((id) => !book[id]);
    for (const id of add) book[id] = Date.now();
    if (add.length) localStorage.setItem(profileKey(KEY), JSON.stringify({ v: 1, done: book }));
    for (const id of fresh) told.add(id);
  } catch { /* storage full or blocked: tried again next time */ }
}

/** What a save shows has been done: Pip's first quest, the hyperdrive, his star party, all of Bolt's quests, every echo stone. */
export function doneIn(s: GameState): string[] {
  const out: string[] = [];
  if (questDone(s, 'p1')) out.push('pip1');
  if (s.hyperdrive) out.push('hyperdrive');
  if (questDone(s, 'p4')) out.push('party');
  if (s.npc.bolt.i >= QUESTS.bolt.length) out.push('bolt');
  if (PLACES.every((p) => s.echoes.includes(p.id))) out.push('stones');
  return out;
}
