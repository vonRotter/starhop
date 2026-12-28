import { newSong, type SongState } from './mystery';
import { profileKey } from '../couch';
import { SPECIES, type PlanetId, type ResourceId, type SpeciesId } from './planets';

// Everything that is saved, per Couch profile (profileKey) or plain when played on its own.

export type NpcId = 'pip' | 'bolt';
export const NPC_HOME: Record<NpcId, PlanetId> = { pip: 'pebble', bolt: 'bloom' };

export type UpgradeId = 'boost' | 'tank' | 'suit' | 'superjet';
export type PaintId = 'coral' | 'sky' | 'mint' | 'grape' | 'sun' | 'gold' | 'nebula' | 'starlight';
export type HatId = 'none' | 'antenna' | 'visor' | 'radar' | 'welder' | 'halo';

/** Hat ids before the gear became science fiction (milestone 2 saves). */
const OLD_HATS: Record<string, HatId> = { party: 'antenna', flower: 'visor', propeller: 'radar', hardhat: 'welder', crown: 'halo' };

export interface GameState {
  v: 2;
  where: 'space' | PlanetId;
  shipPos: [number, number, number];
  shipQuat: [number, number, number, number];
  /** Where the ship stands on `where` (surface coordinates). */
  land: [number, number];
  inv: Record<ResourceId, number>;
  finds: SpeciesId[];
  /** Per NPC: index into QUESTS[npc] (length = all done) and whether it is accepted. */
  npc: Record<NpcId, { i: number; acc: boolean }>;
  probe: boolean;
  jetpack: boolean;
  hyperdrive: boolean;
  scanner2: boolean;
  target: PlanetId;
  visited: PlanetId[];
  // milestone 2
  /** Workbench plans the player has been given. */
  plans: UpgradeId[];
  upgrades: UpgradeId[];
  paints: PaintId[];
  hats: HatId[];
  paint: PaintId;
  hat: HatId;
  /** Resource node uids ever collected (planet completion). */
  got: string[];
  /** Geyser indices on Frost with one of Bolt's sensors. */
  sensors: number[];
  /** Bolt's gear parts found on Dune (indices). */
  gears: number[];
  raceBest: number | null;
  /** Places found (walked up to) and places whose echo stone was heard. */
  places: string[];
  echoes: string[];
  /** Lands (biomes) walked into: each says its name the first time only. */
  lands: string[];
  /**
   * Quest progress carried over from an older save whose count no longer follows the new rule (by
   * objective key): e.g. creature kinds scanned on other planets before "scan on Bloom" counted
   * Bloom only. Added to the count so an old save never loses what its tracker showed.
   */
  credit: Record<string, number>;
  /** Best times in the star trials (seconds), by trial. */
  trials: Record<string, number>;
  /** The mystery of the giant's song (mystery.ts). */
  song: SongState;
  /** The glide board (board.ts) has been picked up on Pebble. */
  board: boolean;
  /** Best rides round each planet (lap.ts): seconds, and the line taken. */
  laps: Record<string, number>;
  rides: Record<string, number[]>;
  /** The sky whale (whale.ts): 'rode', 'round', and 'dust', each once done. */
  whale: string[];
  /** The best single go at each event: stardust in one ride on the whale, the share of the way round on the serpent's wave, and sparks on one trip with the comet. */
  bests: { whale: number; serpent: number; comet: number };
  /** The sand serpent (serpent.ts): 'rode', 'leap', and 'whole', each once done. */
  serpent: string[];
  /** The glimmer under the ice (deep.ts): 'air', 'sky', and 'one', each once done. */
  deep: string[];
  /** The hill that walks (flock.ts): 'some', 'drive', and 'all', each once done. */
  flock: string[];
  /** The comet (comet.ts): 'head', 'round', and 'sparks', each once done. */
  comet: string[];
  /** The feast lantern has been lit: the game has been finished (ending.ts). */
  ended: boolean;
  /** How far the stories of Tass, Bolt's engine and the lantern walk have come (tale.ts). */
  tale: TaleState;
}

export interface TaleState {
  /** Star fruit Tass has eaten out of your hand, 0..3, and whether the pup has come aboard your ship. */
  fed: number;
  aboard: boolean;
  /** A fruit you put down lies in front of him (it goes back in the bag if you leave before he takes it). */
  lying?: boolean;
  /** Where Bolt's engine was left (map x, z on Bloom), and whether it is back in the ship. */
  engine: [number, number] | null;
  mended: boolean;
  /** Pebble's way lamps that burn, and the party guests led home. */
  lamps: number[];
  guests: string[];
  /** Quests an older save had finished gathering for: handed in as they were. */
  old: string[];
}

/** How many way lamps there are, and who is lost on the way to the party. */
export const WAY = 5;
export const GUESTS = ['bouncer', 'waddle', 'scuttle', 'shellby'] as const;

export function newState(): GameState {
  return {
    v: 2,
    where: 'pebble',
    shipPos: [0, 0, 0],
    shipQuat: [0, 0, 0, 1],
    land: [0, 0],
    inv: { crystal: 0, ice: 0, fruit: 0 },
    finds: [],
    npc: { pip: { i: 0, acc: false }, bolt: { i: 0, acc: false } },
    probe: false,
    jetpack: false,
    hyperdrive: false,
    scanner2: false,
    target: 'bloom',
    visited: ['pebble'],
    plans: [],
    upgrades: [],
    paints: ['coral'],
    hats: ['none'],
    paint: 'coral',
    hat: 'none',
    got: [],
    sensors: [],
    gears: [],
    raceBest: null,
    places: [],
    echoes: [],
    lands: [],
    credit: {},
    trials: {},
    song: newSong(),
    board: false,
    laps: {},
    rides: {},
    whale: [],
    bests: { whale: 0, serpent: 0, comet: 0 },
    serpent: [],
    deep: [],
    flock: [],
    comet: [],
    ended: false,
    tale: { fed: 0, aboard: false, engine: null, mended: false, lamps: [], guests: [], old: [] },
  };
}

/** Every quest from Pip and from Bolt is done. */
export const allDone = (s: GameState): boolean => s.npc.pip.i >= QUESTS.pip.length && s.npc.bolt.i >= QUESTS.bolt.length;

/** Brings an older save up to the current format (milestone 1 saves are v1). */
export function migrate(raw: Record<string, unknown>): GameState | null {
  const base = newState();
  if (raw.v === 1) {
    const quest = typeof raw.quest === 'number' ? raw.quest : 0;
    const accepted = !!raw.accepted;
    delete raw.quest;
    delete raw.accepted;
    raw.npc = { pip: { i: quest, acc: accepted }, bolt: { i: 0, acc: false } };
    raw.v = 2;
  }
  if (raw.v !== 2) return null;
  const s = raw as Partial<GameState>;
  // Old hat ids (party hat, crown...) become their science-fiction replacements.
  if (Array.isArray(s.hats)) s.hats = [...new Set(s.hats.map((h) => OLD_HATS[h] ?? h))] as HatId[];
  if (s.hat && OLD_HATS[s.hat]) s.hat = OLD_HATS[s.hat];
  const out = {
    ...base,
    ...s,
    inv: { ...base.inv, ...(s.inv ?? {}) },
    npc: { pip: { ...base.npc.pip, ...(s.npc?.pip ?? {}) }, bolt: { ...base.npc.bolt, ...(s.npc?.bolt ?? {}) } },
    credit: { ...(s.credit ?? {}) },
    trials: { ...(s.trials ?? {}) },
    laps: { ...(s.laps ?? {}) },
    rides: { ...(s.rides ?? {}) },
    // (what older saves had done already counts as a best)
    bests: { whale: s.whale?.includes('dust') ? 5 : 0, serpent: s.serpent?.includes('whole') ? 100 : 0, comet: s.comet?.includes('sparks') ? 5 : 0, ...(s.bests ?? {}) },
    song: { ...base.song, ...(s.song ?? {}) },
    tale: { ...base.tale, ...(s.tale ?? {}) },
  } as GameState;
  // Finished before there was an ending: stays finished, with the lantern already lit.
  if (s.ended === undefined) out.ended = allDone(out);
  // Saves from before quest counts followed the planet: "scan 3 creature kinds on Bloom" used to
  // count kinds from every planet. If that quest is under way, keep the kinds from elsewhere that
  // were already counted, so its tracker does not go backwards.
  if (!s.credit && out.npc.pip.i === 0 && out.npc.pip.acc) {
    const elsewhere = Math.min(3, creatureKinds(out)) - Math.min(3, creatureKindsOn(out, 'bloom'));
    if (elsewhere > 0) out.credit.p1scan = elsewhere;
  }
  // Saves from when these quests were errands: whoever had gathered everything hands it in as it
  // was agreed. Otherwise the new quest goes on with what is already done, and what was gathered
  // stays in the bag (the fruit is just what Tass likes).
  if (!s.tale) {
    for (const npc of Object.keys(QUESTS) as NpcId[]) {
      const q = currentQuest(out, npc);
      if (q?.before && out.npc[npc].acc && q.before.objectives(out).every((o) => o.have >= o.need)) out.tale.old.push(q.id);
    }
  }
  return out;
}

const SAVE_KEY = 'starhop.save';

export function loadState(): GameState | null {
  try {
    const raw = localStorage.getItem(profileKey(SAVE_KEY));
    if (!raw) return null;
    return migrate(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return null;
  }
}

export function saveState(s: GameState): void {
  try {
    localStorage.setItem(profileKey(SAVE_KEY), JSON.stringify(s));
  } catch {
    /* storage full or blocked */
  }
}

export function clearState(): void {
  try {
    localStorage.removeItem(profileKey(SAVE_KEY));
  } catch {
    /* ignore */
  }
}

export function loadSetting(key: string): string | null {
  try {
    return localStorage.getItem(profileKey(`starhop.${key}`));
  } catch {
    return null;
  }
}

export function saveSetting(key: string, value: string): void {
  try {
    localStorage.setItem(profileKey(`starhop.${key}`), value);
  } catch {
    /* ignore */
  }
}

export const creatureKinds = (s: GameState): number =>
  s.finds.filter((f) => SPECIES.find((x) => x.id === f)?.kind === 'creature').length;

/** Creature kinds scanned that live on this planet (they are only found there). */
export const creatureKindsOn = (s: GameState, planet: PlanetId): number =>
  s.finds.filter((f) => {
    const sp = SPECIES.find((x) => x.id === f);
    return sp?.kind === 'creature' && sp.planet === planet;
  }).length;

// ------------------------------------------------------------------ quests

export interface Objective {
  icon: string;
  label: string; // i18n key
  have: number;
  need: number;
}

export interface QuestDef {
  id: string;
  npc: NpcId;
  /** Where the quest happens (planet completion stars; the target planet on accept). */
  planet: PlanetId;
  title: string;
  offer: string;
  thanks: string;
  reward: string; // i18n key of the reward
  /** i18n key of what the NPC says when the quest cannot be started yet. */
  blocked?(s: GameState): string | null;
  objectives(s: GameState): Objective[];
  /** Takes the delivered items and hands out the reward. */
  complete(s: GameState): void;
  /** What the quest asked before it was changed, for a save that had already done it (TaleState.old). */
  before?: { objectives(s: GameState): Objective[]; thanks: string; pay(s: GameState): void };
}

/** The quest was finished by its older rules in an older save. */
const byOld = (s: GameState, q: QuestDef): boolean => !!q.before && s.tale.old.includes(q.id);
export const objectivesOf = (s: GameState, q: QuestDef): Objective[] => (byOld(s, q) ? q.before!.objectives(s) : q.objectives(s));
export const thanksOf = (s: GameState, q: QuestDef): string => (byOld(s, q) ? q.before!.thanks : q.thanks);
/** Hands the quest in: pays what an older save had gathered for it, and gives the reward. */
export function handIn(s: GameState, q: QuestDef): void {
  if (byOld(s, q)) {
    q.before!.pay(s);
    s.tale.old = s.tale.old.filter((x) => x !== q.id);
  }
  q.complete(s);
}

const take = (s: GameState, r: ResourceId, n: number): void => {
  s.inv[r] = Math.max(0, s.inv[r] - n);
};
const have = (s: GameState, r: ResourceId, n: number): number => Math.min(n, s.inv[r]);

/** Only kinds that live on Bloom count (plus what an older save had already counted). */
const scanBloom = (s: GameState): Objective => ({ icon: '🔍', label: 'oScanKindsBloom', have: Math.min(3, creatureKindsOn(s, 'bloom') + (s.credit.p1scan ?? 0)), need: 3 });

export const QUESTS: Record<NpcId, QuestDef[]> = {
  pip: [
    {
      id: 'p1',
      npc: 'pip',
      planet: 'bloom',
      title: 'q1Title',
      offer: 'pipQ1',
      thanks: 'pipThanks1',
      reward: 'gearJetpack',
      objectives: (s) => [
        scanBloom(s),
        { icon: '⭐', label: 'oFeed', have: s.tale.fed, need: 3 },
        { icon: '🐾', label: 'oTass', have: s.tale.aboard ? 1 : 0, need: 1 },
      ],
      complete: (s) => {
        s.jetpack = true;
      },
      before: {
        objectives: (s) => [scanBloom(s), { icon: '⭐', label: 'oFruit', have: have(s, 'fruit', 3), need: 3 }],
        thanks: 'pipThanks1Old',
        pay: (s) => take(s, 'fruit', 3),
      },
    },
    {
      id: 'p2',
      npc: 'pip',
      planet: 'frost',
      title: 'q2Title',
      offer: 'pipQ2',
      thanks: 'pipThanks2',
      reward: 'gearHyper',
      objectives: (s) => [{ icon: '🧊', label: 'oIce', have: have(s, 'ice', 5), need: 5 }],
      complete: (s) => {
        take(s, 'ice', 5);
        s.hyperdrive = true;
        s.inv.crystal += 3;
        s.target = 'dune';
      },
    },
    {
      id: 'p3',
      npc: 'pip',
      planet: 'dune',
      title: 'q3Title',
      offer: 'pipQ3',
      thanks: 'pipThanks3',
      reward: 'gearScanner2',
      objectives: (s) => [{ icon: '📡', label: 'oProbe', have: s.probe ? 1 : 0, need: 1 }],
      complete: (s) => {
        s.probe = false;
        s.scanner2 = true;
      },
    },
    {
      id: 'p4',
      npc: 'pip',
      planet: 'pebble',
      title: 'q4Title',
      offer: 'pipQ4',
      thanks: 'pipThanks4',
      reward: 'rewardHalo',
      objectives: (s) => [
        { icon: '🏮', label: 'oWay', have: s.tale.lamps.length, need: WAY },
        { icon: '👣', label: 'oGuests', have: s.tale.guests.length, need: GUESTS.length },
      ],
      before: {
        objectives: (s) => [
          { icon: '⭐', label: 'oFruit', have: have(s, 'fruit', 4), need: 4 },
          { icon: '🧊', label: 'oIce', have: have(s, 'ice', 4), need: 4 },
        ],
        thanks: 'pipThanks4Old',
        pay: (s) => {
          take(s, 'fruit', 4);
          take(s, 'ice', 4);
        },
      },
      complete: (s) => {
        if (!s.hats.includes('halo')) s.hats.push('halo');
        if (!s.paints.includes('gold')) s.paints.push('gold');
        s.hat = 'halo';
      },
    },
  ],
  bolt: [
    {
      id: 'b1',
      npc: 'bolt',
      planet: 'bloom',
      title: 'b1Title',
      offer: 'boltQ1',
      thanks: 'boltThanks1',
      reward: 'rewardPlanBoost',
      objectives: (s) => [{ icon: '🔩', label: 'oEngine', have: s.tale.mended ? 1 : 0, need: 1 }],
      before: {
        objectives: (s) => [
          { icon: '💎', label: 'oCrystal', have: have(s, 'crystal', 3), need: 3 },
          { icon: '⭐', label: 'oFruit', have: have(s, 'fruit', 2), need: 2 },
        ],
        thanks: 'boltThanks1Old',
        pay: (s) => {
          take(s, 'crystal', 3);
          take(s, 'fruit', 2);
        },
      },
      complete: (s) => {
        if (!s.plans.includes('boost')) s.plans.push('boost');
      },
    },
    {
      id: 'b2',
      npc: 'bolt',
      planet: 'frost',
      title: 'b2Title',
      offer: 'boltQ2',
      thanks: 'boltThanks2',
      reward: 'rewardPlanSuit',
      objectives: (s) => [{ icon: '📍', label: 'oSensors', have: Math.min(3, s.sensors.length), need: 3 }],
      complete: (s) => {
        if (!s.plans.includes('suit')) s.plans.push('suit');
      },
    },
    {
      id: 'b3',
      npc: 'bolt',
      planet: 'pebble',
      title: 'b3Title',
      offer: 'boltQ3',
      thanks: 'boltThanks3',
      reward: 'rewardPlanTank',
      objectives: (s) => [{ icon: '🏁', label: 'oRace', have: s.raceBest !== null && s.raceBest <= RACE_MEDALS[2] ? 1 : 0, need: 1 }],
      complete: (s) => {
        if (!s.plans.includes('tank')) s.plans.push('tank');
      },
    },
    {
      id: 'b4',
      npc: 'bolt',
      planet: 'dune',
      title: 'b4Title',
      offer: 'boltQ4',
      thanks: 'boltThanks4',
      reward: 'rewardSuperjet',
      blocked: (s) => (s.hyperdrive ? null : 'boltNeedHyper'),
      objectives: (s) => [{ icon: '⚙️', label: 'oGears', have: Math.min(3, s.gears.length), need: 3 }],
      complete: (s) => {
        if (!s.upgrades.includes('superjet')) s.upgrades.push('superjet');
        if (!s.hats.includes('welder')) s.hats.push('welder');
      },
    },
  ],
};

/** Gold, silver and bronze times for the ring race (seconds). */
export const RACE_MEDALS = [38, 52, 75];

export const currentQuest = (s: GameState, npc: NpcId): QuestDef | undefined => QUESTS[npc][s.npc[npc].i];

export function questReady(s: GameState, npc: NpcId = 'pip'): boolean {
  const q = currentQuest(s, npc);
  return !!q && s.npc[npc].acc && objectivesOf(s, q).every((o) => o.have >= o.need);
}

export const questDone = (s: GameState, id: string): boolean => {
  for (const npc of Object.keys(QUESTS) as NpcId[]) {
    const k = QUESTS[npc].findIndex((q) => q.id === id);
    if (k >= 0) return s.npc[npc].i > k;
  }
  return false;
};

/** True while this quest is the accepted, unfinished one. */
export const questActive = (s: GameState, id: string): boolean => {
  for (const npc of Object.keys(QUESTS) as NpcId[]) {
    const q = currentQuest(s, npc);
    if (q?.id === id) return s.npc[npc].acc;
  }
  return false;
};

// ------------------------------------------------------------------ workbench

export type ItemKind = 'upgrade' | 'paint' | 'hat';
export interface Recipe {
  id: string;
  kind: ItemKind;
  icon: string;
  cost: Partial<Record<ResourceId, number>>;
  /** Needs a plan from Bolt first. */
  plan?: boolean;
}

export const PAINT_COLORS: Record<PaintId, number> = {
  coral: 0xff5d73,
  sky: 0x4cc9f0,
  mint: 0x3ddc97,
  grape: 0x9b5de5,
  sun: 0xffc93c,
  gold: 0xffd23f,
  nebula: 0x6a4cff,
  starlight: 0xf4f0ff,
};

export const RECIPES: Recipe[] = [
  { id: 'boost', kind: 'upgrade', icon: '🚀', cost: { crystal: 3, ice: 2 }, plan: true },
  { id: 'tank', kind: 'upgrade', icon: '🔋', cost: { crystal: 2, ice: 3 }, plan: true },
  { id: 'suit', kind: 'upgrade', icon: '🫧', cost: { ice: 2, fruit: 3 }, plan: true },
  { id: 'sky', kind: 'paint', icon: '🎨', cost: { crystal: 1, ice: 1 } },
  { id: 'mint', kind: 'paint', icon: '🎨', cost: { crystal: 1, ice: 1 } },
  { id: 'grape', kind: 'paint', icon: '🎨', cost: { crystal: 1, ice: 1 } },
  { id: 'sun', kind: 'paint', icon: '🎨', cost: { crystal: 1, ice: 1 } },
  { id: 'antenna', kind: 'hat', icon: '📡', cost: { fruit: 2 } },
  { id: 'visor', kind: 'hat', icon: '🥽', cost: { fruit: 2 } },
  { id: 'radar', kind: 'hat', icon: '🛰️', cost: { fruit: 2 } },
];

export function owns(s: GameState, kind: ItemKind, id: string): boolean {
  if (kind === 'upgrade') return s.upgrades.includes(id as UpgradeId);
  if (kind === 'paint') return s.paints.includes(id as PaintId);
  return s.hats.includes(id as HatId);
}

export const canAfford = (s: GameState, r: Recipe): boolean =>
  (Object.entries(r.cost) as [ResourceId, number][]).every(([k, n]) => s.inv[k] >= n);

export function craft(s: GameState, r: Recipe): boolean {
  if (owns(s, r.kind, r.id) || !canAfford(s, r) || (r.plan && !s.plans.includes(r.id as UpgradeId))) return false;
  for (const [k, n] of Object.entries(r.cost) as [ResourceId, number][]) s.inv[k] -= n;
  if (r.kind === 'upgrade') s.upgrades.push(r.id as UpgradeId);
  else if (r.kind === 'paint') {
    s.paints.push(r.id as PaintId);
    s.paint = r.id as PaintId;
  } else {
    s.hats.push(r.id as HatId);
    s.hat = r.id as HatId;
  }
  return true;
}
