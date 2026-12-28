import * as THREE from 'three';
import { couch } from '../couch';
import { setGlide, setHum, setMusic, setMusicOn, sfx, unlockAudio, type MusicArea } from '../core/audio';
import { getLang, onLangChange, setLang, t, type Lang } from '../core/i18n';
import { Input, type Action, type FlightInput, type FootInput } from '../core/input';
import { clamp, dampFactor, rand } from '../core/math';
import { makeComposer, skyEnvironment, type Composer } from '../core/look';
import { COLORS, RIM, basic, liteSwap } from '../core/palette';
import { hasVoice, say, setVoice, stopVoice, voiceOn } from '../core/voice';
import { Hud, keyCap, RES_ICON, type Cue, type Marker } from '../ui/hud';
import { itemName, renderCraft, renderLog, type LogTab } from '../ui/menus';
import { portraits, thumbnails } from '../ui/thumbs';
import { Board, TOP, TRAIL, type RideWorld } from './board';
import { LAPS, type LapEvent } from './lap';
import { THICK } from './deep';
import { HEAD_R, MID, SPARKS, START, cometAt, type CometEvent } from './comet';
import { COUNT } from './flock';
import type { Advice } from './serpent';
import { LIFT, backY, type Whale } from './whale';
import { Bean, CHAR_HEIGHT } from './models';
import { HOSTILE, PLANETS, SPECIES, STORM_RADIUS, SUN_RADIUS, planetById, type PlanetDef, type PlanetId, type ResourceId } from './planets';
import { PLACES, hushStone, placesOn, type PlaceRt } from './places';
import { Race, RING_R } from './race';
import { River, type RiverEvent } from './river';
import { AIR_FLIGHT, SPACE_FLIGHT, Ship, type FlightParams } from './ship';
import { Space } from './space';
import { Globe } from './globe';
import { BIOMES } from './biomes';
import { Lander } from './lander';
import { FEAST, captions } from './ending';
import { STARS_DIR, songHints, type SongEvent } from './mystery';
import { PERCH_RING, TRIALS, type TrialEvent } from './trials';
import { CEILING, Surface, type Creature, type PlaceUse, type Placed, type ResourceNode, type SandStorm, type Scannable } from './surface';
import {
  NPC_HOME,
  PAINT_COLORS,
  QUESTS,
  allDone,
  RACE_MEDALS,
  RECIPES,
  clearState,
  craft,
  currentQuest,
  owns,
  questActive,
  questDone,
  type NpcId,
  type HatId,
  type PaintId,
  loadSetting,
  loadState,
  newState,
  questReady,
  saveSetting,
  saveState,
  GUESTS,
  type GameState,
  handIn,
  objectivesOf,
  thanksOf,
} from './state';
import { Strider } from './strider';
import { Engine, Heaps, Mill, Tass, Walk, windLeft, type TaleSees } from './tale';
import { doneIn, tellIsland } from './island';

type Mode = 'title' | 'space' | 'air' | 'foot';
type Overlay = 'title' | 'pause' | 'log' | 'dialog' | 'options' | 'craft' | 'ending' | null;
type Quality = 'high' | 'medium' | 'low';
const OVERLAYS = ['title', 'pause', 'log', 'dialog', 'options', 'craft', 'ending'];
const SENS = [0.5, 0.75, 1, 1.4, 2];
/** Seconds of air on hostile planets (without / with the air suit). */
const AIR_SECS = [75, 150];
/** So near you see that the stilt-walker lies down in the storm. */
const SEE_LIE = 60;
/** Seconds of looking for the probe before a marker helps. */
const PROBE_HELP = 60;

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _qi = new THREE.Quaternion();
const _fq = new THREE.Quaternion();
const _fu = new THREE.Vector3();
const _w = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** What the Stargazer Dome's telescope can be turned to (Frost hides behind the sun from Pebble). */
const SIGHTS = ['dune', 'bloom', 'comet', 'stars'] as const;
const USE_PROMPT: Record<PlaceUse['kind'], [string, string]> = { scope: ['pScope', '🔭'], knock: ['pKnock', '✊'], sundisc: ['pSunDisc', '☀️'], lander: ['pLander', '🔘'] };
type Sight = (typeof SIGHTS)[number];

/** Ship centre height above the ground when standing on its legs. */
const LAND_H = 1.75;
const BEAN_SCALE = 1.4;
const PAD_TOP = 0.37;
/** How deep the astronaut's feet hang when swimming (the water comes up to the chest). */
const SWIM_DEPTH = 0.8;

/** What a test's simulated player holds down (map to the same controls as the keys). */
export interface BotOut {
  /** Walk: ahead and to the right of the view, -1..1; or towards a world point. */
  mx?: number;
  my?: number;
  to?: number[];
  away?: boolean;
  run?: boolean;
  jump?: boolean;
  /** Step on or off the glide board; heavy while on it. */
  board?: boolean;
  tuck?: boolean;
  use?: boolean;
  scan?: boolean;
  /** Flight. */
  pitch?: number;
  yaw?: number;
  roll?: number;
  thr?: number;
  boost?: boolean;
  land?: boolean;
  slide?: boolean;
}

/** How fast the ship must hit the ground, or something on it, to be dented (m/s). */
const DENT_DOWN = 15;
const DENT_SPEED = 18;

interface Fade {
  t: number;
  dur: number;
  mid: () => void;
  fired: boolean;
}

interface AutoLand {
  /** Where the ship will stand (world), its up, and its height above the base radius. */
  at: THREE.Vector3;
  n: THREE.Vector3;
  a: number;
  phase: 'move' | 'down';
}

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.5, 30000);
  readonly input: Input;
  readonly hud = new Hud();
  readonly space = new Space();
  surface: Surface | null = null;
  readonly ship = new Ship();
  readonly bean = new Bean(COLORS.sky, { helmet: true });
  readonly board = new Board();
  state: GameState = newState();
  mode: Mode = 'title';
  overlay: Overlay = 'title';
  private time = 0;
  private last = performance.now();
  autopilot = false;
  private autoLand: AutoLand | null = null;
  private takeoff = 0;
  private hyper: { t: number; to: PlanetId } | null = null;
  private fade: Fade | null = null;
  private readonly camQuat = new THREE.Quaternion();
  private readonly camLag = new THREE.Vector3();
  private readonly prevVel = new THREE.Vector3();
  private shake = 0;
  // on foot
  readonly player = { pos: new THREE.Vector3(), vy: 0, vx: 0, vz: 0, onGround: true, jetFuel: 1, jetting: false };
  footYaw = 0;
  footPitch = 0.35;
  private scanTarget: Scannable | null = null;
  private scanProgress = 0;
  private scanTick = 0;
  private readonly beam: THREE.Mesh;
  private saveTimer = 0;
  private stormCooldown = 0;
  /**
   * The view frame on a round planet: its +y is the ground's up where the player (or the ship)
   * is, and it is carried along as they move. Walking "straight" in it follows a great circle,
   * so you come back to where you started. The player's velocity and facing live in it.
   */
  private readonly frameQ = new THREE.Quaternion();
  private readonly frameUp = new THREE.Vector3(0, 1, 0);
  private readonly frameInv = new THREE.Quaternion();
  /** Inside Bloom's moss cave. */
  inCave = false;
  /** Afloat in deep water (ponds, springs, the marsh lake). */
  swimming = false;
  private npcReady: Record<NpcId, boolean> = { pip: false, bolt: false };
  private logTab: LogTab = 'quests';
  private titleAngle = 0;
  readonly race = new Race();
  /** The river of light to the planet you are flying to (river.ts). */
  readonly river = new River();
  private riverSeed = Math.floor(Math.random() * 1e6);
  private riverWait = 0;
  /** (Tests: space without rivers, to compare.) */
  private riverOff = false;
  private toldRiver = 0;
  private riverNote = 0;
  private readonly riverParams: FlightParams = { ...SPACE_FLIGHT };
  private readonly racePrev = new THREE.Vector3();
  private raceMsg = 0;
  private bumpCooldown = 0;
  raceAuto = false;
  /** Air left on hostile planets, 0..1. */
  air = 1;
  private airWarned = false;
  private sensorProgress = 0;
  private stormPhase = '';
  private landCam = 0;
  /** How long the stick has been pushed firmly while landing by itself. */
  private landHold = 0;
  private cine = 0;
  private optionsFrom: Overlay = 'title';
  private quality: Quality = 'high';
  private readonly post: Composer;
  private readonly envs = new Map<string, THREE.Texture>();
  /** What is being scanned right now (the camera steps aside for it). */
  private scanAim: THREE.Vector3 | null = null;
  /** Whether you were near each helper last frame, and how long they keep waving. */
  private readonly npcWave = new Map<string, { near: boolean; t: number }>();
  private readonly lastAim = new THREE.Vector3();
  private readonly aimVec = new THREE.Vector3();
  private shoulder = 0;
  /**
   * A small creature close by and ahead: the camera lifts and leans towards it so the astronaut
   * does not hide it (eases in and out, and holds a moment so it does not twitch).
   */
  private peek = 0;
  private peekHold = 0;
  private readonly peekAt = new THREE.Vector3();
  /** The astronaut fades a little while standing right between the camera and a small creature. */
  private beanAlpha = 1;
  private beanAlphaShown = 1;
  private musicOn = true;
  private spaceParams: FlightParams = SPACE_FLIGHT;
  private airParams: FlightParams = AIR_FLIGHT;
  /** Simulation steps per rendered frame (1 in play; tests raise it). */
  substeps = 1;
  /** Simulated seconds (all substeps), for tests that wait by game time. */
  private simTime = 0;
  /** Looking through the Stargazer Dome's telescope: which sight, and where the view points and how far it zooms. */
  /** Seconds the astronaut is still reeling from a knock, and how long before the next one counts. */
  private stun = 0;
  private safe = 0;
  /** Dents in the ship: hard knocks while flying low. The third one makes it land. */
  private dents = 0;
  private dentCool = 0;
  /** The ship has had enough and is setting down whether you like it or not. */
  private limping = false;
  /** Setting down by hand on the Perch. */
  private lander: Lander | null = null;
  private readonly trialPrev = new THREE.Vector3();
  /** While the word that the jetpack does not work here stays up. */
  private noJetFor = 0;
  /** How loud the astronaut is right now (see Sense in behave.ts). */
  private noise = 0;
  /** The "Extra time" setting: warnings last longer. */
  private extraTime = false;
  private denyTick = 0;
  /** Tests: a player made of code, asked for its controls each step. */
  private bot: ((t: number) => BotOut | null | undefined) | null = null;
  private botNow: BotOut | null = null;
  private botWas: BotOut | null = null;
  private scope: { i: number; dir: THREE.Vector3; fov: number } | null = null;
  private readonly scopeCam = new THREE.PerspectiveCamera(40, 1, 1, 40000);

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Neutral tone mapping keeps the bright colours bright (ACES would grey them).
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.post = makeComposer(this.renderer);
    this.space.scene.userData.env = this.envFor('space');
    this.input = new Input(this.renderer.domElement);
    this.bean.group.scale.setScalar(BEAN_SCALE);
    this.bean.frame = this.frameQ;
    this.board.model.scale.setScalar(BEAN_SCALE);
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4cfcd2, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.beam.visible = false;
    this.space.scene.add(this.ship.root, this.race.group, this.river.group);
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.domElement.addEventListener('click', () => {
      if (!this.overlay && this.mode !== 'title') this.input.requestPointerLock();
    });
    const unlock = (): void => unlockAudio();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('mousemove', (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.pointing = true;
    });
    window.addEventListener('keydown', unlock);

    // settings: language and read-aloud
    const lang = (loadSetting('lang') as Lang | null) ?? (couch ? (couch.lang as Lang) : /^(nb|nn|no)/i.test(navigator.language) ? 'no' : 'en');
    setLang(lang === 'no' ? 'no' : 'en');
    const v = loadSetting('voice');
    setVoice(v === null ? !!couch : v === '1');
    this.input.invertY = loadSetting('invert') === '1';
    this.input.mouseSens = Number(loadSetting('mouse')) || 1;
    this.input.stickSens = Number(loadSetting('stick')) || 1;
    const q = loadSetting('quality');
    this.quality = q === 'medium' || q === 'low' ? q : 'high';
    this.extraTime = loadSetting('extra') === '1';
    this.musicOn = loadSetting('music') !== '0';
    setMusicOn(this.musicOn);
    this.applyQuality();
    onLangChange(() => this.refreshTexts());
    this.wireMenus();
    this.refreshTexts();
    this.offerIsland();
    const old = loadState();
    if (old) tellIsland(doneIn(old)); // what an earlier save shows
    this.titleCamera(0);
    (window as unknown as { __sh: unknown }).__sh = this.testApi();
    requestAnimationFrame(() => this.frame());
  }

  private applyQuality(): void {
    const q = this.quality;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(window.devicePixelRatio, 1.5) : q === 'medium' ? 1 : 0.75);
    const shadows = q !== 'low';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      // materials must recompile with or without shadow code
      for (const sc of [this.space.scene, this.surface?.scene]) {
        sc?.traverse((o) => {
          const m = (o as THREE.Mesh).material;
          if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
        });
      }
    }
    if (q !== 'low') for (const sc of [this.space.scene, this.surface?.scene]) if (sc) liteSwap(sc, false);
    if (this.surface) {
      const sun = this.surface.sun;
      sun.castShadow = shadows;
      const size = q === 'high' ? 1024 : 512;
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.setScalar(size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    }
    this.resize();
  }

  /**
   * Renders with sky reflections, bloom, and the vignette on high graphics; without them on
   * medium; and on low also with cheap materials (new objects are switched as they appear).
   */
  private draw(scene: THREE.Scene, cam: THREE.PerspectiveCamera = this.camera): void {
    if (this.quality === 'low') liteSwap(scene, true);
    scene.environment = this.quality === 'high' ? ((scene.userData.env as THREE.Texture | undefined) ?? null) : null;
    if (this.surface && scene === this.surface.scene) this.surface.hemi.intensity = this.surface.def.ambient * (scene.environment ? 1 : 1.3) * (1 - this.surface.dim);
    if (this.quality === 'high') this.post.draw(scene, cam);
    else this.renderer.render(scene, cam);
  }

  /** The sky's reflection for an area, made once. */
  private envFor(id: PlanetId | 'space'): THREE.Texture {
    let e = this.envs.get(id);
    if (!e) {
      const d = id === 'space' ? null : planetById(id);
      e = d ? skyEnvironment(this.renderer, d.skyTop, d.skyHorizon, d.ground[1], d.sunColor) : skyEnvironment(this.renderer, 0x0c0a24, 0x3a2a6a, 0x120c2a, 0xfff0d0);
      this.envs.set(id, e);
    }
    return e;
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.post?.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.post?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.surface?.fx.setViewport(h * this.renderer.getPixelRatio(), this.camera.fov);
  }

  // ================================================================== menus

  private wireMenus(): void {
    $('t-continue').addEventListener('click', () => this.continueGame());
    $('e-close').addEventListener('click', () => this.endFeast());
    $('t-new').addEventListener('click', () => {
      if (loadState()) {
        $('t-confirm').classList.add('on');
        this.focusFirst($('t-cancel'));
      } else this.newGame();
    });
    $('t-yes').addEventListener('click', () => {
      $('t-confirm').classList.remove('on');
      this.newGame();
    });
    $('t-cancel').addEventListener('click', () => {
      $('t-confirm').classList.remove('on');
      this.focusFirst();
    });
    for (const id of ['t', 'p']) {
      $(`${id}-en`).addEventListener('click', () => this.setLanguage('en'));
      $(`${id}-no`).addEventListener('click', () => this.setLanguage('no'));
      $(`${id}-voice`).addEventListener('click', () => this.toggleVoice());
    }
    $('p-resume').addEventListener('click', () => this.closeOverlay());
    $('p-log').addEventListener('click', () => this.openLog());
    $('p-quit').addEventListener('click', () => {
      this.save();
      this.toTitle();
    });
    $('log-close').addEventListener('click', () => this.closeOverlay());
    $('t-options').addEventListener('click', () => this.openOptions('title'));
    $('p-options').addEventListener('click', () => this.openOptions('pause'));
    $('o-back').addEventListener('click', () => this.closeOptions());
    $('o-invert').addEventListener('click', () => {
      this.input.invertY = !this.input.invertY;
      saveSetting('invert', this.input.invertY ? '1' : '0');
      this.refreshTexts();
    });
    const cycle = (v: number): number => SENS[(SENS.indexOf(v) + 1) % SENS.length] ?? 1;
    $('o-mouse').addEventListener('click', () => {
      this.input.mouseSens = cycle(this.input.mouseSens);
      saveSetting('mouse', String(this.input.mouseSens));
      this.refreshTexts();
    });
    $('o-stick').addEventListener('click', () => {
      this.input.stickSens = cycle(this.input.stickSens);
      saveSetting('stick', String(this.input.stickSens));
      this.refreshTexts();
    });
    $('o-quality').addEventListener('click', () => {
      this.quality = this.quality === 'high' ? 'medium' : this.quality === 'medium' ? 'low' : 'high';
      saveSetting('quality', this.quality);
      this.applyQuality();
      this.refreshTexts();
    });
    $('o-extra').addEventListener('click', () => {
      this.extraTime = !this.extraTime;
      saveSetting('extra', this.extraTime ? '1' : '0');
      this.refreshTexts();
      say(`${$('o-extra').textContent}. ${t('optExtraWhat')}`);
    });
    $('o-music').addEventListener('click', () => {
      this.musicOn = !this.musicOn;
      saveSetting('music', this.musicOn ? '1' : '0');
      setMusicOn(this.musicOn);
      this.refreshTexts();
    });
    $('c-close').addEventListener('click', () => this.closeOverlay());
    $('c-body').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-item]');
      if (b) this.useItem(b.dataset.item!);
    });
    document.querySelectorAll<HTMLButtonElement>('#log .tabs button').forEach((b) =>
      b.addEventListener('click', () => {
        this.logTab = b.dataset.tab as LogTab;
        this.renderLogPanel();
      }),
    );
    $('log-body').addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-songhint]')) {
        sfx.click();
        const g = this.state.song;
        const h = songHints(g);
        g.hints = Math.min(g.hints + 1, h.length);
        this.renderLogPanel();
        $('log-body').scrollTop = 1e6; // the new one is the last
        say(t(h[g.hints - 1]));
        this.save();
        $('log-close').focus({ preventScroll: true });
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-hint]');
      if (!b) return;
      sfx.click();
      const id = b.dataset.hint!;
      this.hints.add(id);
      this.renderLogPanel();
      say(t(`hint_${id}`));
      $('log-close').focus({ preventScroll: true });
    });
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => sfx.click()));
  }

  /** Opened from the island: a way back to it in the title and pause menus. */
  private offerIsland(): void {
    for (const id of ['t-island', 'p-island']) {
      const b = $(id);
      b.style.display = couch?.back ? '' : 'none';
      b.addEventListener('click', () => {
        if (!couch?.back) return;
        if (this.mode !== 'title') this.save();
        stopVoice();
        location.href = couch.back;
      });
    }
  }

  private setLanguage(l: Lang): void {
    setLang(l);
    saveSetting('lang', l);
  }

  private toggleVoice(): void {
    setVoice(!voiceOn());
    saveSetting('voice', voiceOn() ? '1' : '0');
    this.refreshTexts();
    if (voiceOn()) say(t('voiceOn'));
  }

  private refreshTexts(): void {
    $('t-tag').textContent = t('tagline');
    $('t-continue').textContent = t('continue');
    $('t-new').textContent = t('newGame');
    $('t-confirm-text').textContent = t('confirmNew');
    $('t-yes').textContent = t('yesNew');
    $('t-cancel').textContent = t('no');
    $('p-title').textContent = t('paused');
    $('p-resume').textContent = t('resume');
    $('p-log').textContent = t('questLog');
    $('p-quit').textContent = t('quitTitle');
    $('t-island').textContent = `🏝️ ${t('toIsland')}`;
    $('p-island').textContent = `🏝️ ${t('saveToIsland')}`;
    $('log-close').textContent = t('close');
    $('t-options').textContent = `⚙ ${t('options')}`;
    $('p-options').textContent = `⚙ ${t('options')}`;
    $('o-title').textContent = t('options');
    $('o-back').textContent = t('back');
    $('o-invert').textContent = t('optInvert', { v: this.input.invertY ? t('on') : t('off') });
    const dots = (v: number): string => '●'.repeat(SENS.indexOf(v) + 1 || 3) + '○'.repeat(SENS.length - (SENS.indexOf(v) + 1 || 3));
    $('o-mouse').textContent = t('optMouse', { v: dots(this.input.mouseSens) });
    $('o-stick').textContent = t('optStick', { v: dots(this.input.stickSens) });
    $('o-quality').textContent = t('optQuality', { v: t(this.quality === 'high' ? 'qHigh' : this.quality === 'medium' ? 'qMedium' : 'qLow') });
    $('o-music').textContent = t('optMusic', { v: this.musicOn ? t('on') : t('off') });
    $('o-extra').textContent = t('optExtra', { v: this.extraTime ? t('on') : t('off') });
    $('o-extra-what').textContent = t('optExtraWhat');
    $('c-title').textContent = `🔧 ${t('benchTitle')}`;
    $('c-close').textContent = t('close');
    if (this.overlay === 'craft') this.renderCraftPanel();
    for (const id of ['t', 'p']) {
      $(`${id}-voice`).textContent = !voiceOn() ? t('voiceOff') : hasVoice() ? t('voiceOn') : t('voiceNone');
      $(`${id}-voice`).classList.toggle('on', voiceOn());
      $(`${id}-en`).classList.toggle('on', getLang() === 'en');
      $(`${id}-no`).classList.toggle('on', getLang() === 'no');
    }
    const tabs = document.querySelectorAll<HTMLButtonElement>('#log .tabs button');
    const names: Record<string, string> = { quests: t('tabQuests'), finds: t('tabFinds'), planets: t('tabPlanets'), gear: t('tabGear'), song: `📓 ${t('tabSong')}` };
    tabs.forEach((b) => (b.textContent = names[b.dataset.tab!]));
    const saved = loadState();
    ($('t-continue') as HTMLButtonElement).style.display = saved ? '' : 'none';
    $('title').classList.toggle('finished', !!saved?.ended);
    if (this.overlay === 'log') this.renderLogPanel();
    this.hud.inventory(this.state);
    this.hud.tracker(this.state);
  }

  private showOverlay(o: Overlay): void {
    for (const id of OVERLAYS) $(id).classList.toggle('visible', id === o);
    this.overlay = o;
    if (o) {
      this.input.exitPointerLock();
      this.focusFirst();
    }
  }

  private closeOverlay(): void {
    if (this.mode === 'title') return;
    stopVoice();
    this.showOverlay(null);
  }

  private focusFirst(el?: HTMLElement): void {
    const target = el ?? this.menuButtons().find((b) => b.classList.contains('primary')) ?? this.menuButtons()[0];
    target?.focus();
  }

  private menuButtons(): HTMLButtonElement[] {
    if (!this.overlay) return [];
    const root = $(this.overlay);
    return Array.from(root.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.offsetParent !== null && !b.disabled);
  }

  private menuInput(): void {
    const i = this.input;
    const list = this.menuButtons();
    // something is always chosen, whatever happened to the focus (a click beside the panel, a page redrawn): else A
    // would do nothing. The browser shows its own mark only after keys, so the choice gets one of ours
    if (!list.includes(document.activeElement as HTMLButtonElement)) this.focusFirst();
    const cur = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (d: number): void => {
      const n = list.length;
      if (!n) return;
      list[(cur < 0 ? 0 : cur + d + n) % n].focus();
    };
    // up and down read on through a log page that is longer than the panel; at its end they move
    // on to the next button, as left and right always do
    const read = (d: number): boolean => {
      const body = $('log-body');
      const room = d > 0 ? body.scrollHeight - body.clientHeight - body.scrollTop : body.scrollTop;
      if (this.overlay !== 'log' || room < 2) return false;
      body.scrollTop += d * 110;
      return true;
    };
    if (i.pressed('menuLeft') || (i.pressed('menuUp') && !read(-1))) move(-1);
    if (i.pressed('menuRight') || (i.pressed('menuDown') && !read(1))) move(1);
    // Enter on a focused button clicks natively; the gamepad's A needs a nudge
    if (i.pressed('confirm') && i.device === 'gamepad') (document.activeElement as HTMLButtonElement | null)?.click?.();
    if (i.pressed('back') && this.overlay === 'options') this.closeOptions();
    else if (i.pressed('back') && (this.overlay === 'log' || this.overlay === 'pause' || this.overlay === 'craft')) this.closeOverlay();
    else if (i.pressed('log') && this.overlay === 'log') this.closeOverlay();
    this.markChoice();
  }

  /** The mark on the chosen button (on the controller and the keys: with the mouse, the pointer shows it). */
  private markChoice(): void {
    const on = this.overlay && !this.pointing ? document.activeElement : null;
    if (on === this.marked) return;
    this.marked?.classList.remove('focus');
    this.marked = on;
    on?.classList.add('focus');
  }
  private marked: Element | null = null;
  /** The mouse moved last (a key or the controller takes over again). */
  private pointing = false;

  private openLog(): void {
    this.showOverlay('log');
    this.renderLogPanel();
    this.focusFirst($('log-close'));
  }

  private openOptions(from: Overlay): void {
    this.optionsFrom = from;
    this.refreshTexts();
    this.showOverlay('options');
    this.focusFirst($('o-invert'));
  }

  private closeOptions(): void {
    this.showOverlay(this.optionsFrom);
    this.focusFirst(this.optionsFrom === 'title' ? $('t-options') : $('p-options'));
  }

  private openCraft(): void {
    this.hud.prompt(null);
    this.hud.scanRing(this.camera, null);
    this.showOverlay('craft');
    this.renderCraftPanel();
    this.focusFirst($('c-body').querySelector<HTMLButtonElement>('button') ?? undefined);
  }

  private renderCraftPanel(): void {
    const s = this.state;
    $('c-inv').innerHTML = `${RES_ICON.crystal} ${s.inv.crystal} &nbsp; ${RES_ICON.ice} ${s.inv.ice} &nbsp; ${RES_ICON.fruit} ${s.inv.fruit}`;
    $('c-body').innerHTML = renderCraft(s, (id) => '#' + PAINT_COLORS[id as PaintId].toString(16).padStart(6, '0'));
  }

  /** Workbench button: equip what you have, or make it if you can. */
  useItem(key: string): boolean {
    const s = this.state;
    const [kind, id] = key.split(':') as ['upgrade' | 'paint' | 'hat', string];
    let ok = false;
    if (owns(s, kind, id)) {
      if (kind === 'paint') s.paint = id as PaintId;
      if (kind === 'hat') s.hat = id as HatId;
      ok = kind !== 'upgrade';
      if (ok) sfx.pickup();
    } else {
      const r = RECIPES.find((x) => x.kind === kind && x.id === id);
      if (r && craft(s, r)) {
        ok = true;
        sfx.craft();
        const msg = t('crafted', { x: itemName(r) });
        this.hud.toast(msg, 2.5);
        say(msg);
      } else sfx.deny();
    }
    this.applyGear();
    this.hud.inventory(s);
    this.save();
    this.renderCraftPanel();
    $('c-body').querySelector<HTMLButtonElement>(`button[data-item="${key}"]`)?.focus();
    return ok;
  }

  /** Paint, hat and the flight numbers from upgrades. */
  private applyGear(): void {
    // round the sun with a comet: its blue stays in the engines
    const blue = this.state.comet.includes('round');
    for (const f of this.ship.model.flames) f.material = basic(blue ? 0x58c8ff : 0xffa040, { transparent: true, opacity: 0.8, additive: true });
    for (const g of this.ship.model.glows) if (g instanceof THREE.Sprite) g.material.color.setHex(blue ? 0x70d0ff : 0xffb060);
    const s = this.state;
    const paint = this.ship.model.paint;
    paint.color.setHex(PAINT_COLORS[s.paint] ?? PAINT_COLORS.coral);
    paint.emissive.setHex(s.paint === 'gold' ? 0x403000 : s.paint === 'nebula' ? 0x1a0c60 : s.paint === 'starlight' ? 0x3a3470 : 0x000000);
    this.bean.setHat(s.hat);
    const tune = (b: FlightParams): FlightParams => ({
      ...b,
      boostSpeed: b.boostSpeed * (s.upgrades.includes('boost') ? 1.2 : 1),
      boostDrain: b.boostDrain * (s.upgrades.includes('boost') ? 0.8 : 1),
      energy: b.energy * (s.upgrades.includes('tank') ? 1.6 : 1),
    });
    this.spaceParams = tune(SPACE_FLIGHT);
    this.airParams = tune(AIR_FLIGHT);
    this.ship.params = this.surface ? this.airParams : this.spaceParams;
  }

  /** Hints asked for in the log since the game was opened. */
  private readonly hints = new Set<string>();

  private renderLogPanel(): void {
    const song = document.querySelector<HTMLElement>('#log .tabs [data-tab="song"]')!;
    song.style.display = this.state.song.seen.length ? '' : 'none';
    if (this.logTab === 'song' && !this.state.song.seen.length) this.logTab = 'quests';
    $('log-body').innerHTML = renderLog(this.state, this.logTab, this.logTab === 'finds' ? thumbnails(this.renderer) : {}, this.hints);
    document.querySelectorAll<HTMLButtonElement>('#log .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.logTab));
  }

  private dialog(text: string, extra: string, buttons: { label: string; action: () => void }[], npc: NpcId = 'pip'): void {
    $('dlg-who').textContent = t(`${npc}Name`);
    $('dialog').classList.toggle('bolt', npc === 'bolt');
    const pic = portraits(this.renderer)[npc];
    const portrait = document.querySelector<HTMLElement>('#dialog .portrait');
    if (portrait && pic) {
      portrait.style.backgroundImage = `url(${pic})`;
      portrait.classList.add('pic');
    }
    $('dlg-text').textContent = text;
    $('dlg-extra').innerHTML = extra;
    const box = $('dlg-buttons');
    box.innerHTML = '';
    buttons.forEach((b, i) => {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (i === 0) el.className = 'primary';
      el.addEventListener('click', () => {
        sfx.click();
        b.action();
      });
      box.appendChild(el);
    });
    this.showOverlay('dialog');
    say(text, { pitch: npc === 'bolt' ? 0.9 : 1.25 });
  }

  // ================================================================== game flow

  private newGame(): void {
    clearState();
    this.state = newState();
    this.startPlaying();
    this.enterSurface('pebble', 'landed');
    // stand facing Pip
    this.padPoint(3, 9, undefined, this.player.pos);
    this.carryFrame(this.player.pos);
    this.footYaw = this.yawTo(this.surface!.pipPos);
    this.save();
    this.hud.toast(t('talkToPip'), 4);
    say(t('talkToPip'));
  }

  private continueGame(): void {
    const s = loadState();
    if (!s) return this.newGame();
    this.state = s;
    this.startPlaying();
    if (s.where === 'space') this.enterSpace(null);
    else this.enterSurface(s.where, 'landed');
  }

  private startPlaying(): void {
    this.showOverlay(null);
    this.hud.show(true);
    this.autopilot = false;
    this.autoLand = null;
    this.hyper = null;
    this.takeoff = 0;
    this.race.reset();
    this.air = 1;
    for (const n of Object.keys(this.npcReady) as NpcId[]) this.npcReady[n] = questReady(this.state, n);
    this.space.setSong(this.state.song);
    this.applyGear();
    this.hud.inventory(this.state);
    this.hud.tracker(this.state);
  }

  private toTitle(): void {
    this.mode = 'title';
    this.leaveSurface();
    this.space.scene.add(this.ship.root);
    this.hud.show(false);
    this.hud.race(null);
    this.hud.air(null);
    this.hud.status(null);
    setHum(0, false);
    this.refreshTexts();
    this.showOverlay('title');
  }

  save(): void {
    const s = this.state;
    if (this.mode === 'space') {
      s.where = 'space';
      s.shipPos = [this.ship.pos.x, this.ship.pos.y, this.ship.pos.z];
      s.shipQuat = [this.ship.quat.x, this.ship.quat.y, this.ship.quat.z, this.ship.quat.w];
    } else if (this.surface && (this.mode === 'foot' || this.mode === 'air')) {
      s.where = this.surface.def.id;
      const m = this.surface.globe.toMap(this.ship.pos, _v);
      s.land = [m.x, m.z];
    }
    saveState(s);
    tellIsland(doneIn(s));
  }

  private leaveSurface(): void {
    this.closeScope(true);
    this.feast = null;
    this.bean.wave = false;
    if (this.watching) $('hud').classList.remove('watching');
    this.watching = false;
    if (this.surface) {
      this.surface.dispose();
      this.surface = null;
    }
    this.bean.group.removeFromParent();
    this.stepOff(false);
    this.board.trail.mesh.removeFromParent();
    this.beam.removeFromParent();
  }

  private enterSpace(from: PlanetDef | null): void {
    this.leaveSurface();
    this.mode = 'space';
    this.ship.params = this.spaceParams;
    this.ship.energy = Math.min(this.ship.energy, this.spaceParams.energy);
    this.hud.air(null);
    this.hud.status(null);
    this.ship.landed = false;
    this.space.scene.add(this.ship.root);
    RIM.color.value.set(0x9a8cff);
    this.camera.far = 30000;
    this.camera.updateProjectionMatrix();
    if (from) {
      const target = planetById(this.state.target);
      const dir = target.id !== from.id ? _v.subVectors(target.pos, from.pos).normalize() : _v.copy(from.pos).negate().normalize();
      dir.addScaledVector(UP, 0.15).normalize();
      const p = from.pos.clone().addScaledVector(dir, from.radius * 1.5);
      this.ship.placeAt(p, p.clone().add(dir), 80);
    } else {
      const s = this.state;
      this.ship.pos.set(...s.shipPos);
      this.ship.quat.set(...s.shipQuat);
      this.ship.vel.set(0, 0, 0);
      this.ship.forward(this.ship.vel).multiplyScalar(30);
      this.ship.controls.throttle = 0.2;
    }
    this.river.clear();
    this.riverWait = 0;
    this.camQuat.copy(this.ship.quat);
    this.camLag.set(0, 0, 0);
    this.prevVel.copy(this.ship.vel);
    this.state.where = 'space';
    this.save();
  }

  private enterSurface(id: PlanetId, how: 'fly' | 'landed'): void {
    this.leaveSurface();
    const def = planetById(id);
    const s = this.state;
    if (this.race.running) this.race.reset();
    this.hud.race(null);
    const surf = new Surface(def, {
      probe: questActive(s, 'p3') && !s.probe,
      gears: questActive(s, 'b4') ? s.gears : null,
      sensors: s.sensors,
      shadows: this.quality !== 'low',
      shadowSize: this.quality === 'high' ? 1024 : 512,
      detail: this.quality !== 'low',
      song: s.song,
    });
    this.tales = { tass: null, engine: null, heaps: null, mill: null, walk: null };
    if (allDone(s)) surf.addParty(s.ended);
    this.lookedAway = false;
    this.air = 1;
    this.stormPhase = '';
    this.surface = surf;
    surf.lap.best = s.rides[id] ?? null;
    this.board.trail.clear();
    surf.scene.add(this.board.trail.mesh);
    this.paintTrail();
    if (surf.boardStand) surf.boardStand.board.visible = !s.board;
    surf.markPlaces(s.places, s.echoes);
    surf.onSound = (name, dist) => {
      if (dist < 30 && this.mode === 'foot') sfx[name]();
    };
    this.stun = this.safe = this.noise = 0;
    this.aboard = false;
    this.dents = this.dentCool = 0;
    this.limping = false;
    this.lander = null;
    surf.scene.userData.env = this.envFor(id);
    surf.scene.environmentIntensity = 0.55;
    RIM.color.value.set(def.skyHorizon);
    surf.scene.add(this.ship.root, this.beam);
    surf.fx.setViewport(window.innerHeight * this.renderer.getPixelRatio(), this.camera.fov);
    this.camera.far = 1500;
    this.camera.updateProjectionMatrix();
    this.ship.params = this.airParams;
    this.river.clear();
    if (!s.visited.includes(id)) s.visited.push(id);
    s.where = id;
    this.frameQ.identity();
    this.frameUp.set(0, 1, 0);
    this.frameInv.identity();
    if (how === 'fly') {
      // come in high over the pad from the side you arrived on
      const a = Math.atan2(this.ship.pos.z - def.pos.z, this.ship.pos.x - def.pos.x);
      const p = this.padPoint(Math.cos(a) * 140, Math.sin(a) * 140, 120);
      this.ship.landed = false;
      this.ship.placeAt(p, this.padPoint(0, 0, 70), 40, surf.up(p));
      this.camQuat.copy(this.ship.quat);
      this.carryFrame(p);
      this.mode = 'air';
    } else {
      let [x, z] = s.land;
      // a saved spot is a map point round the pad; one right at the far pole is ambiguous
      if (!(Math.hypot(x, z) < Math.PI * surf.globe.r * 0.95)) [x, z] = [0, 0];
      const spot = this.clearSpot(x, z);
      this.ship.pos.copy(spot);
      this.ship.quat.setFromAxisAngle(UP, 0.6).premultiply(_q.setFromUnitVectors(UP, surf.up(spot)));
      this.ship.vel.set(0, 0, 0);
      this.ship.angVel.set(0, 0, 0);
      this.ship.landed = true;
      this.ship.syncTransform();
      this.landed(false);
    }
    this.syncTales();
  }

  /** The stories that go on here (tale.ts). */
  private tales: { tass: Tass | null; engine: Engine | null; heaps: Heaps | null; mill: Mill | null; walk: Walk | null } = { tass: null, engine: null, heaps: null, mill: null, walk: null };

  /** Puts what the quests have come to in the world: on arrival, and when one is taken or handed in. */
  private syncTales(): void {
    const surf = this.surface;
    if (!surf) return;
    const s = this.state;
    const T = this.tales;
    const old = (id: string): boolean => s.tale.old.includes(id);
    if (surf.def.id === 'bloom') {
      if (s.tale.lying && !T.tass) {
        // you left (or closed the game) with a fruit lying in front of him: it is back in your bag
        s.tale.lying = false;
        s.inv.fruit += 1;
        this.hud.inventory(s);
      }
      if (questActive(s, 'p1') && !old('p1') && !s.tale.aboard) T.tass ??= new Tass(surf, s.tale.fed, 'lost');
      if (questDone(s, 'b1') || (questActive(s, 'b1') && !old('b1'))) T.engine ??= new Engine(surf, s.tale.engine, s.tale.mended || questDone(s, 'b1'));
      if (questDone(s, 'b1') && !T.engine!.home) T.engine!.finish();
      if (questDone(s, 'b4')) T.mill ??= new Mill(surf);
    } else if (surf.def.id === 'pebble') {
      // fresh off the ship he runs to Pip; from then on he lives there
      if (questDone(s, 'p1') || s.tale.aboard) T.tass ??= new Tass(surf, 3, 'home', questDone(s, 'p1') ? null : this.ship.pos);
      const on = questActive(s, 'p4') && !old('p4');
      if (on || questDone(s, 'p4')) {
        if (T.walk?.on && !on) T.walk.rest();
        T.walk ??= new Walk(surf, on ? s.tale.lamps : [0, 1, 2, 3, 4], s.tale.guests, on, on || !s.ended);
        // the lantern waits there from the start of the walk; once everyone is home its strings of lights burn
        if (!s.ended) {
          surf.addParty(false);
          surf.party?.strings(!on || s.tale.guests.length >= GUESTS.length);
        }
      }
    } else if (surf.def.id === 'dune') {
      if (surf.gears.length) T.heaps ??= new Heaps(surf);
      // (where it lives is each game's own, as the giant's song is)
      if (questActive(s, 'p3') || questDone(s, 'p3')) surf.strider ??= new Strider(surf, s.song.seed);
    }
  }

  /** A landing spot (world point of the ship's centre) near map point (x, z), not inside a rock or tree. */
  private clearSpot(x: number, z: number): THREE.Vector3 {
    const surf = this.surface!;
    const onPad = Math.hypot(x, z) < 9;
    if (onPad) return this.padPoint(0, 0, PAD_TOP + LAND_H);
    const p = this.padPoint(x, z, -100);
    for (let k = 0; k < 4; k++) surf.collideP(p, 3.5, 1000);
    return surf.globe.setAlt(p, surf.heightUnder(p) + LAND_H);
  }

  /** World point over map point (x, z) round the pad: at height y, or on the ground. */
  private padPoint(x: number, z: number, y?: number, out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.surface!.globe;
    if (y === undefined) {
      g.dirOf(g.pad, x, z, out);
      y = g.heightAt(out);
    }
    return g.toWorld(g.pad, x, y, z, out);
  }

  /** Carries the view frame along to the ground's up under p. */
  private carryFrame(p: THREE.Vector3): void {
    const up = this.surface!.up(p, _fu);
    if (up.dot(this.frameUp) > 1 - 1e-12) return;
    _fq.setFromUnitVectors(this.frameUp, up);
    this.frameQ.premultiply(_fq).normalize();
    this.frameUp.copy(up);
    this.frameInv.copy(this.frameQ).invert();
  }

  /** A vector given in the view frame (x right-ish, y up, z ahead-ish), in world space. */
  private wv(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(x, y, z).applyQuaternion(this.frameQ);
  }

  /** A world vector in the view frame. */
  private lv(v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(v).applyQuaternion(this.frameInv);
  }

  /** The yaw (in the view frame) that faces from the player towards world point q. */
  private yawTo(q: THREE.Vector3): number {
    const d = this.lv(_w.subVectors(q, this.player.pos), _w);
    return Math.atan2(d.x, d.z);
  }

  /** Turns the astronaut to look at world point q. */
  private faceTo(q: THREE.Vector3): void {
    const d = this.lv(_w.subVectors(q, this.player.pos), _w);
    this.bean.face(d.x, d.z);
  }

  /** Puts the camera behind the astronaut (no easing), `up` metres up. */
  private snapFootCamera(back = 7, up = 4.5): void {
    this.camera.position.copy(this.player.pos).add(this.wv(-Math.sin(this.footYaw) * back, up, -Math.cos(this.footYaw) * back, _w));
  }

  // ================================================================== main loop

  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.simTime += dt * this.substeps;
    this.input.poll();
    if (this.input.anyKeyPressed) {
      unlockAudio();
      this.pointing = false;
    }
    // tests may run the simulation faster than real time (several steps per rendered frame)
    for (let k = 0; k < this.substeps; k++) {
      this.step(dt, k === this.substeps - 1);
      this.input.endFrame();
    }
  }

  step(dt: number, render = true): void {
    if (this.bot) {
      this.botWas = this.botNow;
      this.botNow = this.bot(this.simTime) ?? {};
    }
    const i = this.input;
    // on a planet "up" is wherever you stand; in space it is the solar system's up
    this.camera.up.copy(this.surface ? this.frameUp : UP);
    if (this.mode === 'title') {
      setMusic('title');
      this.menuInput();
      this.titleCamera(dt);
      this.space.update(dt, this.time, this.camera);
      if (render) this.draw(this.space.scene);
      return;
    }
    if (i.pressed('voice')) this.toggleVoice();
    if (this.overlay) {
      const was = this.overlay;
      this.menuInput();
      if (i.pressed('pause') && was === 'pause' && this.overlay === 'pause') this.closeOverlay();
    } else {
      if (this.scope && i.pressed('back')) {
        // Esc / B steps back from the telescope (not the pause menu)
        this.closeScope();
      } else if (i.pressed('pause')) {
        this.showOverlay('pause');
      } else if (i.pressed('log')) {
        this.openLog();
      } else {
        this.updateFade(dt);
        this.space.comet.clock += dt;
        if (this.mode === 'space') this.updateSpace(dt);
        else if (this.mode === 'air') this.updateAir(dt);
        else if (this.mode === 'foot') this.updateFoot(dt);
        this.checkQuest();
        this.saveTimer += dt;
        if (this.saveTimer > 5 && !this.fade) {
          this.saveTimer = 0;
          this.save();
        }
      }
    }
    if (this.songAfter > 0 && !this.overlay) {
      this.songAfter -= dt;
      if (this.songAfter <= 0) {
        sfx.medal();
        this.hud.toast(`🌙 ${t('songAfter')}`, 5);
        say(t('songAfter'));
      }
    }
    this.hud.update(dt);
    if (this.raceMsg > 0) this.raceMsg -= dt;
    this.updateHud();
    const scene = this.surface ? this.surface.scene : this.space.scene;
    if (this.surface) {
      const focus = this.mode === 'foot' ? this.player.pos : this.ship.pos;
      this.carryFrame(focus);
      const sense = this.surface.sense;
      // (on the serpent's wave nothing charges at you: everything small has long got out of its way)
      sense.here = this.mode === 'foot' && !this.fade && !this.surface.serpent?.riding;
      sense.noise = sense.here ? this.noise : 0;
      sense.slow = this.extraTime ? 1.7 : 1;
      this.surface.bump = null;
      const res = this.surface.update(this.overlay && this.overlay !== 'ending' ? 0 : dt, this.time, this.player.pos, focus, this.camera, this.frameQ);
      const bump = this.surface.bump as Surface['bump'];
      if (bump && this.mode === 'foot' && !this.overlay) this.knock(bump.from, bump.force);
      if (res.geyserLaunch && this.mode === 'foot' && !this.overlay) {
        if (this.sensorProgress > 0) {
          this.sensorProgress = 0;
          this.hud.toast(t('sensorBlown'), 2.5);
          say(t('sensorBlown'));
        }
        this.player.vy = 22;
        this.player.onGround = false;
        this.bean.squash(1.4);
        sfx.geyser();
      }
      if (res.bounce && this.mode === 'foot' && !this.overlay && this.player.onGround) {
        this.player.vy = 24;
        this.player.onGround = false;
        this.bean.squash(1.5);
        sfx.bounce();
      }
      if (!this.overlay && !this.fade) {
        this.stepWhale(dt);
        this.stepSerpent(dt);
        this.stepDeep(dt);
        this.stepFlock(dt);
        this.stepStrider(dt);
        this.stepTales(dt);
        this.stepTrials(dt);
        this.stepLap(dt);
        const e = this.surface.song?.update(dt, this.time, { foot: this.mode === 'foot', pos: this.player.pos, noise: this.noise });
        if (e) this.songEvent(e);
      }
      if (!this.feast && this.surface) {
        const want = this.eveningFor();
        const e = this.surface.night;
        if (e !== want) this.surface.night = Math.abs(want - e) < 0.01 ? want : e + (want - e) * Math.min(1, dt * 0.7);
        this.surface.evening = 0;
      }
      if (res.chime >= 0 && this.mode === 'foot') sfx.chime(res.chime);
      // the things in places finish what they are doing, even if you take off meanwhile
      if (!this.overlay) this.updateUses(dt);
    } else {
      this.space.update(dt, this.time, this.camera);
      if (render && !this.overlay) this.river.draw(dt);
    }
    // behind the card the feast goes on
    if (this.feast && this.overlay === 'ending') {
      this.stepFeast(dt);
      this.surface!.party!.view(this.feast.t, this.camera.position, _v2);
      this.camera.lookAt(_v2);
    }
    const area: MusicArea = this.feast ? 'feast' : this.race.running ? 'race' : this.surface ? this.surface.def.id : 'space';
    setMusic(area);
    if (this.scope) {
      // through the telescope: the star system as seen from Pebble (without the race rings round it)
      this.space.update(this.overlay ? 0 : dt, this.time, this.scopeCam);
      this.race.group.visible = false;
      if (render) this.draw(this.space.scene, this.scopeCam);
      this.race.group.visible = true;
    } else if (render) this.draw(scene);
  }

  private titleCamera(dt: number): void {
    this.titleAngle += dt * 0.06;
    const p = planetById('pebble');
    const r = p.radius * 3.2;
    this.camera.position.set(p.pos.x + Math.cos(this.titleAngle) * r, p.pos.y + 120 + Math.sin(this.titleAngle * 0.7) * 60, p.pos.z + Math.sin(this.titleAngle) * r);
    this.camera.lookAt(_v.copy(p.pos).add(_v2.set(-200, 0, 0)));
    this.ship.root.position.set(p.pos.x + Math.cos(this.titleAngle + 0.25) * r * 0.85, p.pos.y + 90, p.pos.z + Math.sin(this.titleAngle + 0.25) * r * 0.85);
    this.ship.root.lookAt(p.pos.x + Math.cos(this.titleAngle + 0.4) * r * 0.85, p.pos.y + 90, p.pos.z + Math.sin(this.titleAngle + 0.4) * r * 0.85);
    this.ship.root.rotateY(Math.PI);
    this.ship.model.body.rotation.z = -0.3;
  }

  private startFade(text: string, mid: () => void, dur = 1.8, color = '#ffffff'): void {
    if (this.fade) return;
    $('fade').style.background = color;
    $('fade-text').textContent = text;
    this.fade = { t: 0, dur, mid, fired: false };
    if (text) say(text);
  }

  private updateFade(dt: number): void {
    const f = this.fade;
    if (!f) return;
    f.t += dt;
    if (!f.fired && f.t >= f.dur * 0.45) {
      f.fired = true;
      f.mid();
    }
    const a = clamp(Math.min(f.t / (f.dur * 0.35), (f.dur - f.t) / (f.dur * 0.4)), 0, 1);
    $('fade').style.opacity = String(a);
    if (f.t >= f.dur) {
      this.fade = null;
      $('fade').style.opacity = '0';
    }
  }

  // ================================================================== flight

  /** The flight controls: the player's, or a test player's. */
  private flightInput(): FlightInput {
    const b = this.botNow;
    if (!b) return this.input.readFlight();
    return { pitch: b.pitch ?? 0, yaw: b.yaw ?? 0, roll: b.roll ?? 0, throttleDelta: b.thr ?? 0, strafeX: 0, strafeY: 0, boost: !!b.boost, slide: !!b.slide };
  }

  /** The walking controls: the player's, or a test player's. */
  private footInput(dt: number): FootInput {
    const b = this.botNow;
    if (!b) return this.input.readFoot(dt);
    let mx = b.mx ?? 0;
    let my = b.my ?? 0;
    if (b.to && this.surface) {
      // towards a point: turn the view that way and walk ahead
      const q = _w.fromArray(b.to);
      if (this.surface.ground(q, this.player.pos) > 0.15) {
        const want = this.yawTo(_w.fromArray(b.to)) + (b.away ? Math.PI : 0);
        this.footYaw = want;
        my = 1;
      }
    }
    return { moveX: mx, moveY: my, lookX: 0, lookY: 0, jumpHeld: !!b.jump, run: !!b.run, tuck: !!b.tuck, useHeld: !!b.use, scanHeld: !!b.scan };
  }

  /** Whether an action was pressed just now (by the player or a test player). */
  private hit(a: Action): boolean {
    const b = this.botNow;
    if (!b) return this.input.pressed(a);
    const w = this.botWas;
    if (a === 'jump') return !!b.jump && !w?.jump;
    if (a === 'use') return !!b.use && !w?.use;
    if (a === 'board') return !!b.board && !w?.board;
    if (a === 'land') return !!b.land && !w?.land;
    return false;
  }

  /** Pilot input into ship controls (Tachyon's throttle handling). Returns true if the pilot touched the stick. */
  private pilot(dt: number): boolean {
    const f = this.flightInput();
    const c = this.ship.controls;
    const manual = Math.abs(f.pitch) > 0.2 || Math.abs(f.yaw) > 0.2 || Math.abs(f.roll) > 0.3 || f.slide;
    // steering by hand takes over from the autopilot (and says so)
    if (this.autopilot && manual) this.setAutopilot(false);
    c.pitch = f.pitch;
    c.yaw = f.yaw;
    c.roll = f.roll;
    c.strafeX = f.strafeX;
    c.strafeY = f.strafeY;
    c.boost = f.boost;
    c.slide = f.slide;
    c.throttle = clamp(c.throttle + f.throttleDelta * dt * 0.8, -0.25, 1);
    return manual;
  }

  /** Points the nose along a world direction (autopilot), keeping the wings level. */
  private steer(dir: THREE.Vector3, gain = 2.5): number {
    const s = this.ship;
    _qi.copy(s.quat).invert();
    const local = _v3.copy(dir).normalize().applyQuaternion(_qi);
    let yaw = clamp(local.x * gain, -1, 1);
    const pitch = clamp(local.y * gain, -1, 1);
    if (local.z > 0) yaw = local.x >= 0 ? 1 : -1;
    s.controls.yaw = yaw;
    s.controls.pitch = pitch;
    s.right(_v2);
    s.controls.roll = clamp(_v2.dot(this.upHere()) * 2, -1, 1);
    return -local.z; // 1 when lined up
  }

  private levelWings(): void {
    this.ship.right(_v2);
    if (Math.abs(this.ship.controls.roll) < 0.1) this.ship.controls.roll = clamp(_v2.dot(this.upHere()) * 1.6, -1, 1);
  }

  /** Which way is up for the wings: the ground's up over a planet, the system's up in space. */
  private upHere(): THREE.Vector3 {
    return this.surface ? this.frameUp : UP;
  }

  private updateSpace(dt: number): void {
    const s = this.ship;
    const i = this.input;
    if (i.pressed('target')) this.cycleTarget();
    if (this.space.comet.riding && (i.pressed('autopilot') || i.pressed('hyper'))) {
      // off somewhere else: the comet's tail lets go first
      this.space.comet.release();
      this.cometEvent({ kind: 'out' });
    }
    if (i.pressed('autopilot')) this.setAutopilot(!this.autopilot);
    if (i.pressed('hyper')) this.tryHyper();
    if (i.pressed('land')) this.hud.toast(t('tooHigh'));
    const comet = this.space.comet;
    if (comet.riding) {
      if (this.river.to) this.river.clear();
      return this.rideComet(dt);
    }
    if (!this.hyper) this.pilot(dt);
    if (this.autopilot && !this.hyper) {
      const target = planetById(this.state.target);
      const to = _v.subVectors(target.pos, s.pos);
      const dist = to.length();
      const aligned = this.steer(to);
      const near = dist - target.radius;
      s.controls.throttle = near > 600 ? 1 : 0.7;
      s.controls.boost = near > 900 && aligned > 0.97;
      s.controls.slide = false;
    }
    if (this.hyper) {
      this.hyper.t += dt;
      s.controls.boost = false;
      this.shake = Math.max(this.shake, this.hyper.t * 0.6);
      if (this.hyper.t > 1.4) {
        const to = planetById(this.hyper.to);
        this.hyper = null;
        this.startFade(
          t(to.id),
          () => {
            const dir = _v.copy(to.pos).negate().normalize().addScaledVector(UP, 0.2).normalize();
            const p = to.pos.clone().addScaledVector(dir, to.radius * 2.2);
            s.placeAt(p, to.pos, 60);
            this.camQuat.copy(s.quat);
            this.prevVel.copy(s.vel);
          },
          1.4,
          '#e8f8ff',
        );
      }
    }
    if (this.raceAuto && !this.hyper) {
      const ring = this.race.rings[this.race.running ? this.race.next : 0];
      const to = _v.subVectors(ring.pos, s.pos);
      const aligned = this.steer(to, 3);
      s.controls.throttle = 1;
      s.controls.boost = aligned > 0.97 && to.length() > 120;
      s.controls.slide = false;
    }
    this.racePrev.copy(s.pos);
    this.flowRiver(dt);
    s.updateFlight(dt);
    this.raceEvent(this.race.update(dt, this.racePrev, s.pos, s.vel));
    if (!this.hyper && !this.fade && !this.autopilot && !this.raceAuto && !this.race.running && !this.river.inside) this.meetComet(dt);
    // the sun is too hot to touch
    const ds = s.pos.length();
    if (ds < SUN_RADIUS * 1.5) {
      s.pos.setLength(SUN_RADIUS * 1.5);
      s.vel.addScaledVector(_v.copy(s.pos).normalize(), 60);
    }
    // the storm
    if (this.stormCooldown > 0) this.stormCooldown -= dt;
    const dune = planetById('dune');
    const toDune = _v.subVectors(s.pos, dune.pos);
    if (!this.state.hyperdrive && toDune.length() < STORM_RADIUS) {
      toDune.setLength(STORM_RADIUS);
      s.pos.copy(dune.pos).add(toDune);
      const n = toDune.normalize();
      const vn = s.vel.dot(n);
      if (vn < 0) s.vel.addScaledVector(n, -vn * 1.6);
      this.shake = 1;
      if (this.stormCooldown <= 0) {
        this.stormCooldown = 3;
        this.hud.toast(t('storm'), 3);
        say(t('storm'));
        sfx.deny();
      }
      if (this.autopilot) this.setAutopilot(false);
    }
    // enter an atmosphere
    if (!this.fade && !this.hyper) {
      for (const p of PLANETS) {
        if (s.pos.distanceTo(p.pos) < p.radius * 1.2) {
          if (this.state.target === p.id) this.autopilot = this.autopilot && true;
          else this.autopilot = false;
          sfx.whoosh();
          this.startFade(t('entering', { p: t(p.id) }), () => this.enterSurface(p.id, 'fly'), 2.0, '#' + p.atmosphere.toString(16).padStart(6, '0'));
          break;
        }
      }
    }
    s.updateVisuals(dt, this.time);
    setHum(0.3 + s.thrust * 0.7, s.boosting);
    this.chaseCamera(dt);
  }

  /**
   * The river of light to where you are going: laid when you come out into space or choose another planet, and
   * again when you have strayed far from it. In it the ship flies as always, only faster the longer you hold it.
   */
  private flowRiver(dt: number): void {
    const s = this.ship;
    const river = this.river;
    const target = planetById(this.state.target);
    const open = !this.riverOff && !this.hyper && !this.fade && !this.raceAuto && !this.race.running && (this.state.hyperdrive || !target.locked);
    s.params = this.spaceParams;
    if (!open) {
      if (river.to) river.clear();
      this.riverWait = 0;
      return;
    }
    if (river.to !== target.id || river.lost) {
      // (not while the planets are still being leafed through)
      this.riverWait += dt;
      if (this.riverWait < 0.4 && river.to !== null) return;
      this.riverWait = 0;
      this.riverSeed += 1;
      if (river.lay(s.pos, target, this.riverSeed, this.extraTime ? 1.45 : 1) && this.toldRiver++ < 1) {
        this.hud.toast(`🌊 ${t('riverSee')}`, 5);
        say(t('riverSee'));
      }
    }
    for (const e of river.update(dt, s, !this.autopilot)) this.riverEvent(e);
    if (river.flow > 0) {
      const { cruise, boost } = river.carry();
      Object.assign(this.riverParams, this.spaceParams);
      this.riverParams.maxSpeed *= cruise;
      this.riverParams.boostSpeed *= boost;
      s.params = this.riverParams;
    }
    // a rising row of notes while it takes hold
    const note = Math.floor(river.flow * 3 + 0.05);
    if (note > this.riverNote) sfx.chime(note - 1);
    this.riverNote = note;
  }

  private riverEvent(e: RiverEvent): void {
    if (e === 'in') sfx.whoosh();
    else if (e === 'full') {
      this.shake = Math.max(this.shake, 0.4);
      sfx.ring();
    }
  }

  /** Near the comet: a word about it the first time, its hard head, and the stream that takes hold. */
  private meetComet(dt: number): void {
    const s = this.ship;
    const comet = this.space.comet;
    comet.place();
    const far = comet.local(s.pos, _w).length();
    if (!this.toldComet && !this.state.comet.includes('head') && far < 1900) {
      this.toldComet = true;
      this.hud.toast(`☄️ ${t('cometSee')}`, 6);
      say(t('cometSee'));
    }
    if (far < HEAD_R + 6) {
      comet.world(_w.setLength(HEAD_R + 6), s.pos);
      _v.subVectors(s.pos, comet.group.position).normalize();
      s.vel.copy(comet.vel).addScaledVector(_v, 60);
      this.shake = 1.2;
      sfx.bump();
      return;
    }
    if (!comet.catchShip(s.pos, dt)) return;
    this.letGoHeld = true;
    this.cometEvent({ kind: 'in' });
  }

  /** In the comet's stream: it holds the nose to the head; steering moves the ship sideways. */
  private rideComet(dt: number): void {
    const s = this.ship;
    const comet = this.space.comet;
    const f = this.flightInput();
    const letGo = f.slide && !this.letGoHeld;
    this.letGoHeld = f.slide;
    if (s.energy <= 1) s.boostLocked = true;
    else if (s.energy > s.params.energy * 0.3) s.boostLocked = false;
    s.boosting = f.boost && !s.boostLocked && !comet.aboard && comet.stun <= 0;
    s.sliding = false;
    s.energy = clamp(s.energy + (s.boosting ? -s.params.boostDrain * 1.6 : s.params.energyRegen * (comet.aboard ? 2 : 1)) * dt, 0, s.params.energy);
    comet.place();
    const evs = comet.ride(dt, { x: f.yaw + f.strafeX + f.roll * 0.6, y: f.pitch + f.strafeY, climb: f.throttleDelta, boost: s.boosting, letGo }, this.extraTime ? 1.7 : 1);
    comet.world(comet.at, s.pos);
    // the nose to the head, leaning into the way it moves, and right round when it is hit
    const lean = clamp(comet.v.x / 62, -1, 1);
    const roll = comet.stun > 0 ? Math.pow(comet.stun / 1.1, 1.5) * Math.PI * 4 : 0;
    _q.setFromEuler(_e.set(clamp(comet.v.y / 62, -1, 1) * 0.16, -lean * 0.16, 0));
    s.quat.slerp(_q.premultiply(comet.group.quaternion), dampFactor(5, dt));
    s.angVel.set(0, 0, 0);
    s.forward(s.vel).multiplyScalar(Math.max(0, -comet.v.z));
    s.thrust = s.boosting ? 1 : clamp(0.45 + f.throttleDelta * 0.4, 0.1, 1);
    s.updateVisuals(dt, this.time);
    s.root.rotateZ(-lean * 0.55 + roll);
    setHum(0.3 + s.thrust * 0.7, s.boosting);
    this.chaseCamera(dt);
    for (const e of evs) this.cometEvent(e);
    if (comet.riding) {
      const fl = comet.flare;
      const hot = comet.aboard && comet.sunDist < 2100;
      const best = this.state.bests.comet;
      const caught = comet.sparks < SPARKS && best < SPARKS ? `${comet.sparks}/${SPARKS}` : `${comet.sparks} · ${t('best')} ${Math.max(best, comet.sparks)}`;
      // (below the ring halfway, that is the first goal)
      this.hud.status(!comet.aboard ? `${comet.at.z > MID ? '⭕' : '☄️'} ${Math.max(0, Math.round((comet.at.z - (comet.at.z > MID ? MID : 130)) / 10) * 10)} m` : hot ? `☀️ ${Math.round(comet.round * 100)} % · ✨ ${caught}` : null);
      // round the sun: to the ring before it blows, and along with the shadow while it does
      const goal = comet.target;
      if (goal) {
        const [dx, dy] = [goal.x - comet.at.x, goal.y - comet.at.y];
        const off = Math.hypot(dx, dy) > 18;
        const way = !off ? '☀️' : `${Math.abs(dx) > 9 ? (dx < 0 ? '◀' : '▶') : ''}${Math.abs(dy) > 9 ? (dy > 0 ? '▲' : '▼') : ''}`;
        this.cue = { html: `${way} ${t(off ? 'cometCueRing' : 'cometCueStay')}`, tone: off ? 'go' : 'say', left: fl.t / 2.6 };
      } else if (hot && fl.state === 'blow') this.cue = { html: `☀️ ${t('cometHide')}`, tone: comet.shaded ? 'say' : 'warn', left: fl.t / 1.1 };
    }
  }

  private cometEvent(e: CometEvent): void {
    const s = this.state;
    const comet = this.space.comet;
    const tell = (key: string, secs: number, extra = ''): void => {
      this.hud.toast(`☄️ ${t(key)}${extra}`, secs);
      say(t(key));
    };
    const first = (what: string): boolean => {
      if (s.comet.includes(what)) return false;
      s.comet.push(what);
      this.save();
      return true;
    };
    const prize = (n: number): void => {
      s.inv.crystal += n;
      this.hud.inventory(s, 'crystal');
      sfx.medal();
      this.save();
    };
    if (e.kind === 'in') {
      sfx.whoosh();
      tell('cometIn', 5);
    } else if (e.kind === 'hit') {
      this.shake = 1.6;
      sfx.bump();
      // the first few knocks say what helps
      if (++this.cometHits <= 3) this.hud.toast(`☄️ ${t(comet.mid ? 'cometHitHigh' : 'cometHit', { k: this.input.device === 'gamepad' ? 'LS ↓' : 'S' })}`, 3.5);
      else this.hud.toast(t('bump'), 1);
    } else if (e.kind === 'mid') {
      sfx.ring();
      this.hud.toast(`☄️ ${t('cometMid')}`, 3.5);
      if (!s.comet.includes('head')) say(t('cometMid'));
    } else if (e.kind === 'wave') sfx.icePast();
    else if (e.kind === 'head') {
      sfx.discover();
      first('head');
      tell(comet.sunDist < 2100 ? 'cometHeadHot' : 'cometHead', 6);
    } else if (e.kind === 'warn') {
      sfx.sunWarn();
      if (e.weak) tell('cometWeak', 2.6);
      else if (++this.toldFlare <= 2) tell('cometWarn', 2.5);
    } else if (e.kind === 'blow') {
      sfx.sunBlow();
      this.shake = Math.max(this.shake, e.weak ? 0.25 : 0.6);
      if (e.weak && !e.safe) tell('cometWeakOut', 4);
    } else if (e.kind === 'off') {
      this.shake = 2;
      tell(e.far ? 'cometOffFar' : 'cometOff', 4.5);
    } else if (e.kind === 'spark') {
      sfx.chime(e.n);
      if (e.n > s.bests.comet) {
        s.bests.comet = e.n;
        if (e.n > SPARKS) this.hud.toast(`✨ ${t('newBest', { x: e.n })}`, 1.6);
        this.save();
      }
      if (e.n === SPARKS) {
        const got = first('sparks');
        tell('cometSparks', 4, got ? ' +2 💎' : '');
        if (got) prize(2);
      }
    } else if (e.kind === 'gem') {
      s.inv.ice += 1;
      this.hud.inventory(s, 'ice');
      sfx.pickup();
    } else if (e.kind === 'round') {
      if (e.whole) {
        const got = first('round');
        tell('cometRound', 6, got ? ' +2 💎' : '');
        if (got) prize(2);
        this.applyGear();
      }
    } else {
      // out of the stream, and on under your own power, along with it for a start
      const p = this.ship;
      p.forward(p.vel).multiplyScalar(70);
      p.controls.throttle = 0.5;
      this.camLag.set(0, 0, 0);
      this.prevVel.copy(p.vel);
      sfx.whoosh();
      this.hud.status(null);
      this.hud.toast(`☄️ ${t('cometOut')}`, 2);
    }
  }

  private camBack = 0;
  private toldComet = false;
  private toldFlare = 0;
  private cometHits = 0;
  private letGoHeld = false;

  private raceEvent(ev: ReturnType<Race['update']>): void {
    if (this.bumpCooldown > 0) this.bumpCooldown -= 1 / 60;
    const r = this.race;
    if (ev === 'start') {
      sfx.ring();
      this.hud.toast(t('raceStart'), 2);
      say(t('raceStart'));
    } else if (ev === 'ring') sfx.ring();
    else if (ev === 'bump' && this.bumpCooldown <= 0) {
      this.bumpCooldown = 1;
      sfx.bump();
      this.shake = 1.2;
      this.hud.toast(t('bump'), 1);
    } else if (ev === 'lost') {
      this.hud.toast(t('raceLost'), 3);
      sfx.deny();
    } else if (ev === 'finish') {
      const time = Math.round(r.time * 10) / 10;
      const st = this.state;
      if (st.raceBest === null || time < st.raceBest) st.raceBest = time;
      const medal = time <= RACE_MEDALS[0] ? 'medalGold' : time <= RACE_MEDALS[1] ? 'medalSilver' : time <= RACE_MEDALS[2] ? 'medalBronze' : null;
      const icon = medal === 'medalGold' ? '🥇' : medal === 'medalSilver' ? '🥈' : medal ? '🥉' : '🏁';
      const msg = medal ? `${icon} ${t(medal)} ${t('raceDone', { t: time.toFixed(1) })}` : t('raceSlow', { t: time.toFixed(1) });
      this.hud.toast(msg, 5);
      say(msg);
      if (medal) sfx.medal();
      else sfx.quest();
      this.raceMsg = 6;
      this.lastRace = `${icon} ${time.toFixed(1)} s<small>${t('best')} ${st.raceBest.toFixed(1)} s</small>`;
      this.save();
    }
  }

  private lastRace = '';

  private updateAir(dt: number): void {
    const s = this.ship;
    const surf = this.surface!;
    const g = surf.globe;
    const i = this.input;
    if (i.pressed('target')) this.cycleTarget();
    if (i.pressed('autopilot')) {
      if (this.lander || this.limping) sfx.deny();
      else if (this.autoLand) this.cancelAutoLand();
      else this.setAutopilot(!this.autopilot);
    }
    if (i.pressed('hyper')) this.hud.toast(t('flyUp'));
    const up = surf.up(s.pos, _v3);
    if (this.takeoff > 0) {
      this.takeoff -= dt;
      s.pos.addScaledVector(up, dt * 9);
      s.vel.copy(up).multiplyScalar(9);
      s.angVel.set(0, 0, 0);
      s.thrust = 0.6;
      if (this.takeoff <= 0) {
        s.forward(s.vel).multiplyScalar(8);
        s.controls.throttle = 0.35;
      }
    } else if (this.lander) {
      this.updateLander(dt);
      if (!this.surface || this.mode !== 'air') return;
    } else if (this.autoLand && !this.takeBackControl(dt)) {
      this.updateAutoLand(dt);
    } else {
      const manual = this.pilot(dt);
      if (!manual) this.levelWings();
      if (this.hit('land')) this.tryLand();
      if (this.autopilot) {
        if (this.state.target === surf.def.id) {
          // home to the landing pad (over the curve if need be) and set down
          const hd = g.arc(up, UP);
          const to = g.towards(up, UP, _v).multiplyScalar(hd);
          const wantA = Math.max(surf.heightUnder(s.pos) + 25, 35);
          to.addScaledVector(up, (wantA - surf.alt(s.pos)) * 1.5);
          this.steer(to, 2);
          s.controls.throttle = hd > 60 ? 1 : 0.45;
          s.controls.boost = hd > 120;
          if (hd < 24) this.startAutoLand(0, 0);
        } else {
          // climb out towards space
          s.forward(_v);
          _v.addScaledVector(up, -_v.dot(up));
          if (_v.lengthSq() < 0.01) this.wv(0, 0, -1, _v);
          _v.normalize().multiplyScalar(0.8).addScaledVector(up, 0.75);
          this.steer(_v, 2);
          s.controls.throttle = 1;
          s.controls.boost = true;
        }
      }
    }
    const free = !this.autoLand && !this.lander && this.takeoff <= 0;
    if (free) s.updateFlight(dt);
    if (surf.storm && surf.storm.amount > 0.05 && free) s.vel.addScaledVector(surf.storm.windW, surf.storm.amount * 5 * dt);
    // terrain and props
    surf.up(s.pos, up);
    const gh = surf.heightUnder(s.pos);
    if (this.dentCool > 0) this.dentCool -= dt;
    if (free && surf.alt(s.pos) < gh + 3) {
      g.setAlt(s.pos, gh + 3);
      const vn = s.vel.dot(up);
      if (vn < -DENT_DOWN) this.dent();
      if (vn < 0) s.vel.addScaledVector(up, -vn * 1.3);
    }
    if (free) {
      _w.copy(s.pos);
      surf.collideP(s.pos, 2.6, 2);
      // straight into something, at speed (brushing past it does not count)
      const out = _w.subVectors(s.pos, _w);
      const deep = out.length();
      if (deep > 0.01) {
        const into = -s.vel.dot(out.divideScalar(deep));
        if (into > DENT_SPEED) {
          s.vel.addScaledVector(out, into * 1.2);
          this.dent();
        }
      }
      const fast = s.vel.length();
      if (surf.trials.arches?.graze(s.pos, s.vel) && fast > 12) this.dent();
    }
    this.carryFrame(s.pos);
    if (surf.alt(s.pos) > CEILING && !this.fade) {
      sfx.whoosh();
      const from = surf.def;
      this.startFade(t('leaving'), () => this.enterSpace(from), 1.8, '#1a1440');
    }
    s.updateVisuals(dt, this.time);
    if (this.dents > 0 && Math.random() < dt * 9 * this.dents) surf.fx.emit(s.pos, _v2.set(rand(-1, 1), rand(1, 3), rand(-1, 1)), 0x5a5468, 1.6, 1.2, { grow: 2, drag: 1 });
    // dust under a low ship
    if (surf.alt(s.pos) - gh < 12 && Math.random() < dt * 14) {
      _v.copy(s.pos).add(this.wv(rand(-2, 2), 0, rand(-2, 2), _v2));
      g.setAlt(_v, surf.heightUnder(_v) + 0.3);
      surf.fx.emit(_v, _v2.set(rand(-4, 4), rand(0.5, 2), rand(-4, 4)), this.surface!.def.ground[2], 1.8, 1.0, { grow: 1.5, drag: 1 });
    }
    setHum(this.autoLand?.phase === 'down' ? 0.35 : 0.3 + s.thrust * 0.6, s.boosting);
    this.chaseCamera(dt);
    // keep the camera above ground
    const cam = this.camera.position;
    const cg = surf.heightUnder(cam) + 1.5;
    if (surf.alt(cam) < cg) g.setAlt(cam, cg);
  }

  /** A hard knock in flight. Two you can fly on with; at the third the ship sets itself down. */
  private dent(): void {
    if (this.dentCool > 0 || this.autopilot || this.fade) return;
    this.dentCool = 1.3;
    this.dents++;
    this.shake = 1.4;
    sfx.bump();
    const surf = this.surface!;
    for (let k = 0; k < 12; k++) surf.fx.emit(this.ship.pos, _v2.set(rand(-6, 6), rand(0, 5), rand(-6, 6)), 0xffc56a, 1.2, 0.7, { g: 9 });
    if (this.dents < 3) {
      this.hud.toast(`💥 ${t('dent', { n: this.dents })}`, 1.6);
      return;
    }
    this.hud.toast(`💥 ${t('dented')}`, 3.5);
    say(t('dented'));
    const m = surf.globe.toMap(this.ship.pos, _v2);
    this.startAutoLand(m.x, m.z);
    this.limping = true;
  }

  /** Whether the Land button would try the Perch from here. */
  private overPerch(): boolean {
    const surf = this.surface!;
    const p = surf.trials.perch;
    if (!p) return false;
    const a = surf.alt(this.ship.pos);
    return a > p.top - 3 && a < p.top + 45 && surf.globe.arc(surf.up(this.ship.pos, _w), p.d) < 30;
  }

  private startLander(): void {
    const surf = this.surface!;
    this.lander = new Lander(this.ship, surf, LAND_H);
    this.autopilot = false;
    this.trialEvent(surf.trials.perch!.begin());
  }

  private updateLander(dt: number): void {
    const surf = this.surface!;
    const perch = surf.trials.perch!;
    const L = this.lander!;
    // Land again: give up and fly on
    let ev = this.hit('land') ? ('missed' as const) : L.update(dt, this.flightInput(), this.time);
    if (L.waiting) perch.time = 0;
    perch.shade(this.ship.pos, L.good && L.over < PERCH_RING);
    if (!ev) return;
    if (ev === 'hard') {
      sfx.bump();
      this.shake = 1;
      this.dustRing(12, 1, 6);
      this.hud.toast(L.over < PERCH_RING ? t('perchHard') : t('perchBeside'), 1.6);
      return;
    }
    perch.shade(null, false);
    this.lander = null;
    if (ev === 'soft') {
      this.trialEvent(perch.end(true));
      this.landed(true);
      return;
    }
    this.trialEvent(perch.end(false));
    // it finds its own feet again and flies on
    const s = this.ship;
    if (ev === 'empty') surf.globe.setAlt(s.pos, Math.max(surf.alt(s.pos), perch.top + 6));
    this.cancelAutoLand();
    const msg = t(ev === 'empty' ? 'perchEmpty' : 'perchMissed');
    this.hud.toast(`↺ ${msg}`, 3);
    say(msg);
  }

  // ------------------------------------------------------------------ the giant's song

  private songEvent(e: SongEvent): void {
    const g = this.state.song;
    const see = (c: SongEvent['clue']): void => {
      if (!c || g.seen.includes(c)) return;
      g.seen.push(c);
      this.hud.toast(`📓 ${t('songNote')}`, 2.5);
      sfx.discover();
      this.save();
    };
    if (e.kind === 'ring') {
      sfx.bell(e.note!);
      see('bells');
    } else if (e.kind === 'note') sfx.bell(e.note!);
    else if (e.kind === 'seen') see(e.clue);
    else if (e.kind === 'part') sfx.jewel(!!e.right);
    else if (e.kind === 'fade') sfx.jewel(false);
    else if (e.kind === 'wrong') {
      sfx.snore();
      const msg = t(`songWrong${e.right}`);
      this.hud.toast(`💤 ${msg}`, 3.5);
      say(msg);
      this.save();
    } else if (e.kind === 'solved') {
      this.space.setSong(g);
      this.shake = 1.5;
      sfx.waking();
      this.hud.toast(t('songSolved'), 4);
      say(t('songSolved'));
      this.songAfter = 7;
      this.save();
    }
  }
  /** Seconds until the giant's gift is spoken of. */
  private songAfter = 0;

  // ------------------------------------------------------------------ the star trials

  private stepTrials(dt: number): void {
    const surf = this.surface!;
    const foot = this.mode === 'foot';
    const pos = foot ? this.player.pos : this.ship.pos;
    const evs = surf.trials.update(dt, this.time, { foot, ride: this.board.on, pos, prev: this.trialPrev, slow: this.extraTime ? 1.7 : 1, hit: (from, force) => this.knock(from, force) });
    this.trialPrev.copy(pos);
    for (const e of evs) this.trialEvent(e);
  }

  private trialEvent(e: TrialEvent): void {
    const s = this.state;
    const def = TRIALS.find((d) => d.id === e.id)!;
    if (e.kind === 'start') {
      sfx.ring();
      this.raceMsg = 0;
      if (s.trials[e.id] === undefined) {
        const name = t(`trial_${e.id}`);
        this.hud.toast(`${def.icon} ${name}`, 2.5);
        say(name);
      }
    } else if (e.kind === 'step') sfx.ring();
    else if (e.kind === 'done') {
      const time = Math.round(e.time * 10) / 10;
      const first = s.trials[e.id] === undefined;
      const best = first ? time : Math.min(s.trials[e.id], time);
      s.trials[e.id] = best;
      const gold = time <= def.par;
      const msg = t(gold ? 'trialGold' : 'trialStar', { t: time.toFixed(1) });
      this.hud.toast(`${gold ? '🌟' : '⭐'} ${msg}`, 4);
      say(msg);
      if (gold) sfx.medal();
      else sfx.star();
      if (first) {
        s.inv.crystal += 2;
        this.hud.inventory(s, 'crystal');
      }
      if (TRIALS.every((d) => s.trials[d.id] !== undefined) && !s.paints.includes('starlight')) {
        s.paints.push('starlight');
        setTimeout(() => {
          sfx.medal();
          this.hud.toast(`🎨 ${t('trialsAll')}`, 5);
          say(t('trialsAll'));
        }, 4200);
      }
      this.raceMsg = 6;
      this.lastRace = `${gold ? '🌟' : '⭐'} ${time.toFixed(1)} s<small>${t('best')} ${best.toFixed(1)} s · 🌟 ${def.par} s</small>`;
      this.save();
    }
  }

  private tryLand(): void {
    const s = this.ship;
    const surf = this.surface!;
    if (this.overPerch()) return this.startLander();
    const alt = surf.alt(s.pos) - surf.heightUnder(s.pos);
    if (alt > 70) {
      this.hud.toast(t('tooHigh'));
      sfx.deny();
      return;
    }
    if (surf.globe.arc(surf.up(s.pos, _v3), UP) < 30) return this.startAutoLand(0, 0);
    // a little ahead of the ship, along its motion
    _v.copy(s.vel).addScaledVector(_v3, -s.vel.dot(_v3)).multiplyScalar(0.6).clampLength(0, 25).add(s.pos);
    const m = surf.globe.toMap(_v, _v2);
    this.startAutoLand(m.x, m.z);
  }

  /** Starts setting down near map point (x, z). */
  private startAutoLand(x: number, z: number): void {
    const surf = this.surface!;
    const at = this.clearSpot(x, z);
    this.autoLand = { at, n: surf.up(at), a: surf.alt(at), phase: 'move' };
    this.landCam = 0;
    this.autopilot = false;
  }

  /** While landing by itself: a firm push on the stick, held a moment (a nudge does not count), stops the landing. */
  private takeBackControl(dt: number): boolean {
    const f = this.flightInput();
    if (this.limping) return false;
    const firm = Math.abs(f.pitch) > 0.6 || Math.abs(f.yaw) > 0.6;
    this.landHold = firm ? this.landHold + dt : 0;
    if (this.landHold < 0.25) return false;
    this.cancelAutoLand();
    return true;
  }

  /** Stops setting down and gives the ship back to the player, flying on gently from where it is. */
  private cancelAutoLand(): void {
    const s = this.ship;
    const surf = this.surface!;
    this.autoLand = null;
    this.landHold = 0;
    this.landCam = 0;
    this.autopilot = false;
    const up = surf.up(s.pos, _v3);
    // keep clear of the ground, and keep a little way on so it flies
    const gh = surf.heightUnder(s.pos);
    if (surf.alt(s.pos) < gh + 4) surf.globe.setAlt(s.pos, gh + 4);
    s.forward(_v);
    _v.addScaledVector(up, -_v.dot(up));
    if (_v.lengthSq() < 1e-6) this.wv(0, 0, -1, _v);
    if (s.vel.length() < 8) s.vel.copy(_v.normalize()).multiplyScalar(8).addScaledVector(up, 2);
    s.angVel.set(0, 0, 0);
    s.controls.throttle = 0.35;
    s.controls.boost = false;
    this.hud.toast(`■ ${t('landingOff')}`, 1.8);
  }

  private updateAutoLand(dt: number): void {
    const s = this.ship;
    const surf = this.surface!;
    const g = surf.globe;
    const L = this.autoLand!;
    const up = surf.up(s.pos, _v3);
    // level out, nose along the ground the way it points
    s.forward(_v);
    _v.addScaledVector(up, -_v.dot(up));
    if (_v.lengthSq() < 1e-6) this.wv(0, 0, -1, _v);
    Globe.basis(up, _v.normalize().negate(), _q);
    s.quat.slerp(_q, dampFactor(3, dt));
    s.angVel.multiplyScalar(1 - dampFactor(4, dt));
    const alt = surf.alt(s.pos);
    const d = g.arc(up, L.n);
    if (L.phase === 'move') {
      const dir = g.towards(up, L.n, _v2);
      const sp = Math.min(28, d * 1.2 + 1);
      const k = dampFactor(3, dt);
      const va = s.vel.dot(up);
      s.vel.addScaledVector(up, -va);
      s.vel.lerp(dir.multiplyScalar(sp), k);
      const wantA = Math.max(L.a + 6, surf.heightUnder(s.pos) + 6, Math.min(alt, L.a + 30));
      s.vel.addScaledVector(up, va + ((wantA - alt) * 1.5 - va) * k);
      s.pos.addScaledVector(s.vel, dt);
      s.thrust = 0.4;
      if (d < 0.6) L.phase = 'down';
    } else {
      s.vel.set(0, 0, 0);
      const dir = g.towards(up, L.n, _v2);
      const nd = g.step(up, dir, d * dampFactor(4, dt), _v);
      const na = alt - Math.max(1.5, (alt - L.a) * 1.4) * dt;
      s.pos.copy(g.c).addScaledVector(nd, g.r + na);
      s.thrust = 0.3;
      this.landCam = Math.min(1, this.landCam + dt * 0.5);
      if (na <= L.a + 0.02) {
        s.pos.copy(L.at);
        s.quat.copy(_q);
        this.autoLand = null;
        this.landed(true);
      }
    }
  }

  /** The ship has set down: hop out. */
  private landed(withEffects: boolean): void {
    const s = this.ship;
    const surf = this.surface!;
    s.landed = true;
    s.vel.set(0, 0, 0);
    s.angVel.set(0, 0, 0);
    s.thrust = 0;
    s.syncTransform();
    s.updateVisuals(0.016, this.time);
    this.mode = 'foot';
    this.autopilot = false;
    setHum(0, false);
    s.right(_v);
    const p = this.player;
    // step out beside the wing, a little behind the cockpit
    p.pos.copy(s.pos).addScaledVector(_v, 5.5).addScaledVector(s.forward(_v2), -1.5);
    surf.collideP(p.pos, 0.6, 1.6);
    surf.globe.setAlt(p.pos, surf.groundAtP(p.pos, surf.alt(p.pos) + 2));
    this.carryFrame(p.pos);
    p.vy = 0;
    p.vx = p.vz = 0;
    p.onGround = true;
    p.jetFuel = 1;
    surf.scene.add(this.bean.group);
    this.bean.group.position.copy(p.pos);
    this.bean.squash(0.6);
    this.lv(s.forward(_v), _v);
    this.footYaw = Math.atan2(_v.x, _v.z);
    this.bean.targetYaw = this.bean.yaw = this.footYaw;
    this.footPitch = 0.35;
    if (!withEffects) this.snapFootCamera();
    this.air = 1;
    this.airWarned = false;
    if (withEffects) {
      // the camera swoops from the landing view down behind the astronaut
      this.cine = 1.4;
      sfx.land();
      this.dustRing(18, 2, 8);
      if (this.dents > 0) this.hud.toast(`🔧 ${t('mended')}`, 2.5);
      else if (this.raceMsg <= 0) this.hud.toast(t(surf.def.id), 2.5);
    }
    this.dents = 0;
    this.limping = false;
    const m = surf.globe.toMap(s.pos, _v);
    this.state.land = [m.x, m.z];
    this.save();
  }

  private boardShip(): void {
    this.stepOff(false);
    this.bean.group.removeFromParent();
    this.beam.visible = false;
    this.mode = 'air';
    this.ship.landed = false;
    this.takeoff = 1.6;
    this.ship.energy = this.airParams.energy;
    this.air = 1;
    this.hud.air(null);
    this.hud.status(null);
    this.ship.controls.throttle = 0.3;
    this.camQuat.copy(this.ship.quat);
    sfx.whoosh();
    this.dustRing(20, 0, 9);
  }

  /** A ring of dust puffs blown out from under the ship's feet. */
  private dustRing(n: number, r: number, speed: number): void {
    const surf = this.surface!;
    const sp = this.ship.pos;
    const up = surf.up(sp, _v3);
    _q.setFromUnitVectors(UP, up);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      _v.set(Math.cos(a) * r, -LAND_H + 0.3, Math.sin(a) * r).applyQuaternion(_q).add(sp);
      _v2.set(Math.cos(a) * speed, 1, Math.sin(a) * speed).applyQuaternion(_q);
      surf.fx.emit(_v, _v2, surf.def.ground[2], 2, 1.0, { grow: 1.5, drag: 1.5, world: true });
    }
  }

  private setAutopilot(on: boolean): void {
    if (on && this.mode === 'space') {
      const target = planetById(this.state.target);
      if (target.locked && !this.state.hyperdrive) {
        this.hud.toast(t('locked'));
        sfx.deny();
        return;
      }
    }
    const was = this.autopilot;
    this.autopilot = on;
    this.hud.toast(on ? `▶ ${t('autopilotOn')}` : `■ ${t('autopilotOn')}`, 1.5);
    if (was && !on) this.calmDown();
  }

  /**
   * Handing back to the player: ease off the full throttle and boost the autopilot left set, so
   * the ship cruises calmly instead of racing on as if it were still flying itself.
   */
  private calmDown(): void {
    const c = this.ship.controls;
    c.throttle = Math.min(c.throttle, 0.5);
    c.boost = false;
  }

  private cycleTarget(): void {
    const ids = PLANETS.map((p) => p.id);
    const k = ids.indexOf(this.state.target);
    this.state.target = ids[(k + 1) % ids.length];
    this.hud.toast(`${t('target')}: ${t(this.state.target)}`, 1.5);
    sfx.click();
  }

  private tryHyper(): void {
    const s = this.state;
    if (this.hyper || this.fade) return;
    if (!s.hyperdrive) {
      this.hud.toast(t('hyperNeed'));
      sfx.deny();
      return;
    }
    const to = planetById(s.target);
    if (this.ship.pos.distanceTo(to.pos) < to.radius * 3) {
      this.hud.toast(t('hyperHere'));
      return;
    }
    if (s.inv.crystal < 1) {
      this.hud.toast(t('hyperNoCrystal'));
      sfx.deny();
      return;
    }
    s.inv.crystal -= 1;
    this.hud.inventory(s, 'crystal');
    this.hyper = { t: 0, to: to.id };
    this.autopilot = false;
    this.hud.toast(t('hyperCharging'), 1.5);
    sfx.whoosh();
  }

  /** Tachyon's chase camera: lags the nose, pushed back by acceleration, wider FOV at speed. */
  private chaseCamera(dt: number): void {
    const p = this.ship;
    if (this.takeoff > 0 || this.autoLand || this.lander) this.camQuat.slerp(p.quat, dampFactor(3, dt));
    else this.camQuat.slerp(p.quat, dampFactor(p.sliding ? 6 : 9, dt));
    const off = _v.copy(p.model.cameraOffset);
    off.z += p.boosting ? 2.5 : 0;
    // in a comet's tail: from further back, to see the way through the ice, and the shadow with its edge
    const comet = this.space.comet;
    this.camBack += ((this.surface || !comet.riding ? 0 : comet.aboard ? 40 : 7) - this.camBack) * dampFactor(1.6, dt);
    if (this.camBack > 0.01) {
      off.z += this.camBack;
      off.y += this.camBack * 0.12;
    }
    off.applyQuaternion(this.camQuat);
    this.camera.position.copy(p.pos).add(off);
    _v3.subVectors(p.vel, this.prevVel).divideScalar(Math.max(dt, 1e-3));
    this.prevVel.copy(p.vel);
    p.forward(_v2);
    const along = _v3.dot(_v2);
    _v3.addScaledVector(_v2, -along).multiplyScalar(-0.002).addScaledVector(_v2, -along * 0.009);
    if (_v3.length() > 2.2) _v3.setLength(2.2);
    this.camLag.lerp(_v3, dampFactor(3, dt));
    this.camera.position.add(this.camLag);
    if (p.boosting) this.shake = Math.max(this.shake, 0.22);
    this.camera.quaternion.copy(this.camQuat);
    // look a little above the ship so it sits in the lower third
    this.camera.rotateX(-0.08);
    // takeoff and landing: swing round to the side and look at the ship
    const swing = this.takeoff > 0 ? this.takeoff / 1.6 : this.autoLand?.phase === 'down' ? this.landCam : 0;
    if (swing > 0.001 && this.surface) {
      const e = swing * swing * (3 - 2 * swing);
      const up = this.upHere();
      off.copy(p.model.cameraOffset).applyQuaternion(this.camQuat).applyAxisAngle(up, e * 1.3);
      off.addScaledVector(up, e * -1.2);
      this.camera.position.copy(p.pos).add(off);
      _q.copy(this.camera.quaternion);
      this.camera.lookAt(p.pos);
      this.camera.quaternion.slerp(_q, 1 - e);
    }
    if (this.lander) {
      // from behind and above, looking down past the ship at the ring
      const up = this.upHere();
      p.forward(_v2);
      this.landCam = Math.min(1, this.landCam + dt * 1.2);
      const e = this.landCam * this.landCam * (3 - 2 * this.landCam);
      off.copy(p.pos).addScaledVector(_v2, -13).addScaledVector(up, 15);
      this.camera.position.lerp(off, e);
      _q.copy(this.camera.quaternion);
      this.camera.lookAt(_w.copy(p.pos).addScaledVector(up, -1.5));
      _q.slerp(this.camera.quaternion, e);
      this.camera.quaternion.copy(_q);
    }
    if (this.shake > 0.001) {
      const sh = Math.min(this.shake, 2);
      this.camera.position.add(_v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(sh * 0.3));
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    const speedFrac = p.speed / p.params.maxSpeed;
    const fov = 70 + clamp(speedFrac - 1, 0, 1) * 14 + (this.hyper ? this.hyper.t * 20 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * dampFactor(4, dt);
      this.camera.updateProjectionMatrix();
      this.surface?.fx.setViewport(window.innerHeight * this.renderer.getPixelRatio(), this.camera.fov);
    }
  }

  // ================================================================== on foot

  private updateFoot(dt: number): void {
    if (this.scope) return this.updateScope(dt);
    if (this.watch(dt)) return;
    const surf = this.surface!;
    const p = this.player;
    const s = this.state;
    const f = this.footInput(dt);
    this.footYaw -= f.lookX;
    this.footPitch = clamp(this.footPitch + f.lookY, -0.25, 1.0);
    const reeling = this.stun > 0;
    if (this.stun > 0) {
      // reeling: carried along by the knock for a moment
      this.stun -= dt;
      f.moveX = f.moveY = 0;
      f.jumpHeld = false;
    }
    if (this.safe > 0) this.safe -= dt;
    if (this.hit('board') && !reeling) this.toggleBoard();
    if (this.board.on) return this.updateRide(dt, f);
    // move relative to the camera
    const fx = Math.sin(this.footYaw);
    const fz = Math.cos(this.footYaw);
    // swimming is slower, and glides a little
    const speed = (f.run ? 9.5 : 6) * (this.swimming ? 0.5 : 1);
    const wx = (fx * f.moveY - fz * f.moveX) * speed;
    const wz = (fz * f.moveY + fx * f.moveX) * speed;
    // slippery ice: you keep sliding and steer slowly
    const slip = p.onGround && surf.slippery(p.pos);
    const k = dampFactor(reeling ? 1.5 : p.onGround ? (slip ? 0.9 : this.swimming ? 3 : 12) : 4, dt);
    p.vx += (wx * (slip ? 1.3 : 1) - p.vx) * k;
    p.vz += (wz - p.vz) * k;
    const grav = 24 * surf.def.gravity * surf.trials.pull(p.pos);
    if (this.hit('jump') && p.onGround && !reeling) {
      p.vy = 9.5;
      p.onGround = false;
      this.bean.squash(1.3);
      sfx.jump();
    }
    this.jetFor -= dt;
    p.jetting = false;
    const jet = surf.trials.jet(p.pos);
    const noJet = s.jetpack && !p.onGround && f.jumpHeld && jet === 'off';
    if (s.jetpack && jet !== 'off' && !p.onGround && f.jumpHeld && p.jetFuel > 0 && p.vy < 7) {
      p.vy += 40 * dt;
      p.jetFuel = Math.max(0, p.jetFuel - dt / (s.upgrades.includes('superjet') && jet !== 'small' ? 4.8 : 2.4));
      p.jetting = true;
      this.jetFor = 0.25; // (at full speed it burns in bursts)
      if (Math.random() < 0.6) {
        _v.copy(p.pos).add(this.wv(-Math.sin(this.bean.yaw) * 0.6, 0.3, -Math.cos(this.bean.yaw) * 0.6, _v2));
        surf.fx.emit(_v, _v2.set(rand(-1, 1), -6, rand(-1, 1)), 0xffb347, 1.3, 0.5, { grow: 1 });
      }
    }
    p.vy -= grav * dt;
    // along the ground in the view frame, then up or down
    const a0 = surf.alt(p.pos);
    p.pos.add(this.wv(p.vx * dt, 0, p.vz * dt, _v));
    // sandstorm wind pushes you unless a mesa shelters you
    let status: string | null = slip ? `⛸ ${t('slippery')}` : this.swimming ? `🌊 ${t('swimming')}` : null;
    if (surf.storm) {
      const st = surf.storm;
      this.stormWord(st.phase);
      if (st.amount > 0.3) {
        if (surf.sheltered(p.pos)) status = `🪨 ${t('sheltered')}`;
        else {
          p.pos.addScaledVector(st.windW, st.amount * 4.2 * dt);
          status = `!🌪 ${t('sandstorm')}`;
        }
      }
    }
    if (noJet) this.noJetFor = 1.2;
    if (this.noJetFor > 0) {
      this.noJetFor -= dt;
      status = `!🎒 ${t('noJet')}`;
    }
    this.hud.status(status);
    const g = surf.globe;
    g.setAlt(p.pos, a0 + p.vy * dt);
    surf.collideP(p.pos, 0.55, 1.6);
    // the ship stands in the way too
    const sh = this.ship.pos;
    let pa = surf.alt(p.pos);
    // in the cave: mind your head
    const ceil = surf.caveCeil(p.pos, pa);
    if (ceil !== null && pa + 1.75 > ceil) {
      pa = Math.max(surf.groundAtP(p.pos, pa), ceil - 1.75);
      g.setAlt(p.pos, pa);
      if (p.vy > 0) p.vy = 0;
    }
    if (surf.ground(p.pos, sh) < 2.8 && pa < surf.alt(sh) + 0.6) {
      const sd = g.up(sh, _v2);
      g.step(sd, g.towards(sd, g.up(p.pos, _v3), _v3), 2.8, _v);
      p.pos.copy(g.c).addScaledVector(_v, g.r + pa);
    }
    // deep water holds you up at the surface (head and shoulders out); shallow water you wade in,
    // and where the bottom comes up you walk out again
    const lvl = surf.waterAt(p.pos);
    const bottom = surf.groundAtP(p.pos, pa);
    const float = lvl !== null ? lvl - SWIM_DEPTH : -Infinity;
    const back = (surf.whale ?? surf.flock ?? surf.strider)?.backAt(p.pos, p.onGround ? 0.65 : 1) ?? null; // (a jump that all but makes it scrambles up)
    const ground = Math.max(bottom, float, back ?? -Infinity);
    const wasAir = !p.onGround;
    const wasSwimming = this.swimming;
    if (pa <= ground) {
      if (wasAir && p.vy < -6) this.bean.squash(0.7);
      g.setAlt(p.pos, ground);
      p.vy = 0;
      p.onGround = true;
      p.jetFuel = Math.min(1, p.jetFuel + dt * 0.8);
    } else if (pa > ground + 0.15) p.onGround = false;
    else if (p.onGround) g.setAlt(p.pos, ground); // stick to slopes walking down
    if (p.onGround) this.aboard = back !== null && ground === back;
    this.carryFrame(p.pos);
    this.inCave = surf.inCave(p.pos);
    this.swimming = float > bottom && p.onGround;
    // model
    const hs = Math.hypot(p.vx, p.vz);
    if (hs > 0.5) this.bean.face(p.vx, p.vz);
    this.bean.group.position.copy(p.pos);
    if (this.swimming) {
      // bob on the water, with ripples as you paddle
      this.bean.group.position.addScaledVector(this.frameUp, Math.sin(this.time * 2.6) * 0.08);
      if (Math.random() < dt * (hs > 0.5 ? 8 : 1.5)) {
        _v.copy(p.pos).add(this.wv(rand(-0.8, 0.8), 0, rand(-0.8, 0.8), _v2));
        surf.globe.setAlt(_v, lvl! + 0.05);
        surf.fx.emit(_v, _v2.set(rand(-0.6, 0.6), 0.3, rand(-0.6, 0.6)), 0xeaf8ff, 1.1, 0.9, { grow: 2.2, drag: 1 });
      }
      if (!wasSwimming) {
        sfx.splash();
        for (let n = 0; n < 14; n++) {
          _v.copy(p.pos);
          surf.globe.setAlt(_v, lvl! + 0.1);
          surf.fx.emit(_v, _v2.set(rand(-2.5, 2.5), rand(2, 4.5), rand(-2.5, 2.5)), 0xdff4ff, 0.9, 0.8, { g: 10 });
        }
      }
    }
    // how loud you are: creatures that listen care
    this.noise = p.jetting ? 3 : hs > 7.4 && p.onGround ? 2 : hs > 0.9 || (wasAir && p.onGround) ? 1 : 0;
    this.bean.scanning = !!this.scanAim;
    this.bean.update(dt, clamp(hs / 6, 0, 1.4), p.onGround, p.vy, p.jetting);
    this.hud.jet(s.jetpack && (p.jetFuel < 0.999 || p.jetting), p.jetFuel);
    this.afterFoot(dt, f);
  }

  /** What follows every step on foot or on the board: things to use, places, air, helpers, and the camera. */
  private afterFoot(dt: number, f: FootInput): void {
    const surf = this.surface!;
    const p = this.player;
    this.interact(dt, f.useHeld, f.scanHeld);
    this.checkPlaces();
    // (its message would cover the next gate; a land is met again soon enough)
    if (!surf.lap.running) this.checkLand();
    this.updateAirMeter(dt);

    // Pip and Bolt turn to watch you, and wave when you come close
    for (const n of surf.npcs) {
      // in the helper's own frame
      const d = _v.subVectors(p.pos, n.pos);
      if (n.bean.frame) d.applyQuaternion(_qi.copy(n.bean.frame).invert());
      n.bean.face(d.x, d.z);
      const w = this.npcWave.get(n.id) ?? { near: false, t: 0 };
      const near = surf.ground(p.pos, n.pos) < 8;
      if (near && !w.near) w.t = 2.2;
      w.near = near;
      w.t -= dt;
      this.npcWave.set(n.id, w);
      n.bean.wave = w.t > 0;
      if (n.id === 'pip') n.bean.update(dt, 0, true, 0);
      n.bean.pivot.position.y = Math.abs(Math.sin(this.time * 2 + (n.id === 'pip' ? 0 : 1))) * 0.05;
    }
    this.footCamera(dt);
  }

  /**
   * Something hit the astronaut: thrown back from it, dizzy for a moment, and one thing falls out
   * of the bag. Never worse than that, and never twice in a row.
   */
  knock(from: THREE.Vector3, force: number, spill = true): void {
    if (this.safe > 0 || this.fade) return;
    this.stepOff(false);
    this.aboard = false;
    const surf = this.surface!;
    const p = this.player;
    const s = this.state;
    const d = this.lv(_v.subVectors(p.pos, from), _v2);
    const l = Math.hypot(d.x, d.z) || 1;
    p.vx = (d.x / l) * force;
    p.vz = (d.z / l) * force;
    p.vy = 5;
    p.onGround = false;
    this.stun = 0.55;
    this.safe = 1.6;
    this.shake = 0.8;
    this.scanProgress = 0;
    this.knocks++;
    this.bean.squash(0.6);
    sfx.bump();
    for (let k = 0; k < 14; k++) surf.fx.emit(surf.lift(p.pos, 1), _v.set(rand(-4, 4), rand(1, 5), rand(-4, 4)), 0xffe47a, 1, 0.7, { g: 9 });
    // what you have most of
    const r = (Object.keys(RES_ICON) as ResourceId[]).reduce((a, b) => (s.inv[b] > s.inv[a] ? b : a));
    if (spill && s.inv[r] > 0) {
      s.inv[r] -= 1;
      this.hud.inventory(s, r);
      this.hud.toast(`−1 ${RES_ICON[r]}`, 1.6);
      this.hud.tracker(s);
    }
  }
  /** Times knocked over since the game was loaded (tests). */
  private knocks = 0;

  /** Air on hostile planets: drains on foot, refills by the ship; running out is never game over. */
  private updateAirMeter(dt: number): void {
    const surf = this.surface!;
    const s = this.state;
    if (!HOSTILE.includes(surf.def.id)) {
      this.hud.air(null);
      return;
    }
    const p = this.player;
    const nearShip = surf.ground(p.pos, this.ship.pos) < 7;
    const pd = surf.up(p.pos, _v3);
    const warm = surf.airSpots.some((w) => surf.globe.arc(pd, w.d) < w.r);
    if (warm && this.air < 0.999) this.hud.status(`♨️ ${t('warmAir')}`);
    if (nearShip || warm) this.air = Math.min(1, this.air + dt * 0.5);
    else this.air = Math.max(0, this.air - dt / AIR_SECS[s.upgrades.includes('suit') ? 1 : 0]);
    if (this.air < 0.3 && !this.airWarned) {
      this.airWarned = true;
      this.hud.toast(t('airLow'), 3);
      say(t('airLow'));
      sfx.lowAir();
    } else if (this.air > 0.5) this.airWarned = false;
    this.hud.air(this.air);
    if (this.air <= 0 && !this.fade) {
      sfx.deny();
      this.startFade(
        t('airOut'),
        () => {
          // back beside the ship, a little lighter
          this.stepOff(false);
          const lost: string[] = [];
          for (const r of Object.keys(RES_ICON) as ResourceId[]) {
            if (s.inv[r] > 0) {
              s.inv[r] -= 1;
              lost.push(`1 ${RES_ICON[r]}`);
            }
          }
          this.ship.right(_v);
          p.pos.copy(this.ship.pos).addScaledVector(_v, 5.5);
          surf.globe.setAlt(p.pos, surf.groundAtP(p.pos, surf.alt(p.pos) + 4));
          this.carryFrame(p.pos);
          p.vx = p.vy = p.vz = 0;
          this.air = 1;
          this.airWarned = false;
          this.hud.inventory(s);
          if (lost.length) this.hud.toast(t('airLost', { x: lost.join(' ') }), 3);
          this.save();
        },
        2.2,
        '#bfe6ff',
      );
    }
  }

  /** Says when a sandstorm is coming, here, and gone. */
  private stormWord(phase: SandStorm['phase']): void {
    if (phase !== this.stormPhase) {
      if (this.stormPhase) {
        const key = phase === 'warn' ? 'stormSoon' : phase === 'storm' ? 'sandstorm' : 'stormOver';
        this.hud.toast(t(key), 3.5);
        say(t(key));
        if (phase !== 'calm') sfx.wind();
      }
      this.stormPhase = phase;
    }
  }

  // ================================================================== the glide board

  private takeBoard(): void {
    const s = this.state;
    const st = this.surface!.boardStand!;
    s.board = true;
    st.board.visible = false;
    sfx.quest();
    const msg = t(this.input.device === 'gamepad' ? 'gotBoardPad' : 'gotBoard');
    this.hud.toast(`🛹 ${msg}`, 4.5);
    say(t('gotBoardSay'));
    this.save();
  }

  /** Why the board cannot be used right here (a text key), or null. */
  private noBoard(): string | null {
    const surf = this.surface!;
    if (this.inCave) return 'boardCave';
    if (this.aboard) return surf.strider ? 'boardStrider' : 'boardWhale';
    const tr = surf.trials.now;
    if (tr && tr.def.id !== 'arches' && tr.def.id !== 'perch') return 'boardTrial';
    return null;
  }

  private toggleBoard(): void {
    if (!this.state.board) return;
    if (this.board.on) return this.stepOff(true);
    const no = this.noBoard();
    if (no) {
      sfx.deny();
      this.hud.toast(t(no), 2);
      return;
    }
    const surf = this.surface!;
    const p = this.player;
    this.board.mount(this.footYaw, p);
    surf.scene.add(this.board.model);
    this.footPitch = Math.min(this.footPitch, 0.35);
    this.bean.squash(0.75);
    sfx.boardOn();
    if (!this.toldHeavy && Object.keys(this.state.laps).length === 0) {
      this.toldHeavy = true;
      this.hud.toast(t(this.input.device === 'gamepad' ? 'boardHowPad' : 'boardHow'), 6);
      say(t('boardHowSay'));
    }
  }
  /** How to get speed from the hills has been told since the game was opened. */
  private toldHeavy = false;

  private stepOff(sound: boolean): void {
    if (!this.board.on) return;
    this.board.off();
    this.board.model.removeFromParent();
    setGlide(0, false, false);
    this.bean.ride = 0;
    if (sound) sfx.boardOff();
  }

  /** The last landings: how long in the air, full turns, and how it went (tests). */
  private readonly landings: { air: number; turns: number; how: string }[] = [];

  /** One step on the board (see board.ts for how it moves). */
  private updateRide(dt: number, f: FootInput): void {
    const surf = this.surface!;
    const p = this.player;
    const b = this.board;
    // down onto the whale's back: off the board, and standing on it
    const back = p.vy <= 0 && !p.onGround ? surf.whale?.backAt(p.pos) : null;
    if (back != null && surf.alt(p.pos) < back + 0.5) {
      this.stepOff(true);
      this.aboard = true;
      return this.afterFoot(dt, f);
    }
    if (this.noBoard()) {
      const why = this.noBoard()!;
      this.hud.toast(t(why), 2);
      this.stepOff(true);
      return this.afterFoot(dt, f);
    }
    // use and scan need your feet on the ground
    if ((this.hit('use') && this.canUse) || (f.scanHeld && this.canScan)) {
      this.stepOff(true);
      return this.afterFoot(dt, f);
    }
    const st = surf.storm;
    let status: string | null = surf.slippery(p.pos) && p.onGround ? `⛸ ${t('slippery')}` : null;
    let wind: THREE.Vector3 | null = null;
    if (st) {
      this.stormWord(st.phase);
      if (st.amount > 0.3) {
        if (surf.sheltered(p.pos)) status = `🪨 ${t('sheltered')}`;
        else {
          wind = _v3.copy(st.windW).multiplyScalar(st.amount * 4).clone();
          status = `!🌪 ${t('sandstorm')}`;
        }
      }
    }
    this.hud.status(status);
    this.hud.jet(false);
    // looking with the mouse or the arrows turns the board as well, as it turns your steps on foot
    // (in the air it only turns your head: the footYaw line above has done that)
    if (p.onGround) b.yaw -= f.lookX;
    const sh = this.ship.pos;
    const world: RideWorld = {
      surf,
      wv: (x, y, z, out) => this.wv(x, y, z, out),
      lv: (v, out) => this.lv(v, out),
      gravity: 24 * surf.def.gravity * surf.trials.pull(p.pos),
      wind,
      keepOut: (q) => {
        const a = surf.alt(q);
        if (surf.ground(q, sh) >= 2.8 || a >= surf.alt(sh) + 0.6) return;
        const g = surf.globe;
        const sd = g.up(sh, _v2);
        g.step(sd, g.towards(sd, g.up(q, _v3), _v3), 2.8, _v);
        q.copy(g.c).addScaledVector(_v, g.r + a);
      },
    };
    const evs = b.ride(dt, { steer: f.moveX, push: f.moveY, heavy: f.tuck, jump: this.hit('jump') }, p, world);
    this.carryFrame(p.pos);
    this.inCave = surf.inCave(p.pos);
    this.swimming = false;
    for (const e of evs) {
      if (e.kind === 'jump') {
        sfx.jump();
        this.bean.squash(1.25);
      } else if (e.kind === 'scrape') {
        if (this.scrapeFor <= 0) sfx.bump();
        this.scrapeFor = 0.4;
      } else if (e.kind === 'crash') {
        this.knock(e.at, clamp(e.speed * 0.45, 5, 9), false);
        this.safe = 0.6;
        return this.afterFoot(dt, f);
      } else {
        this.landings.push({ air: e.air, turns: e.turns, how: e.how });
        if (this.landings.length > 40) this.landings.shift();
        if (e.air < 0.3) continue;
        this.bean.squash(e.how === 'flat' ? 0.7 : 0.82);
        if (e.how === 'sideways') sfx.skid();
        else sfx.touch();
        if (e.turns > 0) {
          sfx.spin();
          this.hud.toast(`🌀 ${e.turns * 360}°`, 1.4);
        }
        this.boardPuff(e.how === 'flat' ? 10 : 16, e.turns > 0 ? 0xffe47a : surf.def.ground[2]);
      }
    }
    if (this.scrapeFor > 0) this.scrapeFor -= dt;
    // the astronaut stands sideways on it, knees bent, arms out
    const tilt = b.pose(dt, this.time, p, world, this.frameQ, this.frameUp);
    const bean = this.bean;
    bean.group.position.copy(b.model.position).addScaledVector(this.frameUp, 0.08);
    bean.ride = 1;
    bean.rideLean = b.lean;
    bean.rideLow = b.heavy ? 1 : p.onGround ? 0.25 : 0;
    bean.targetYaw = b.yaw + b.spin;
    bean.yaw = bean.targetYaw;
    bean.scanning = false;
    bean.update(dt, 0, true, 0);
    bean.group.quaternion.premultiply(tilt);
    // spray from the tail when it carves hard, and off the water
    const v = b.speed;
    const lvl = surf.waterAt(p.pos);
    if (p.onGround && v > 8 && Math.random() < dt * (Math.abs(b.lean) > 0.6 ? 40 : lvl !== null ? 26 : 6)) {
      _v.copy(p.pos).add(this.wv(-Math.sin(b.yaw) * 1, 0.15, -Math.cos(b.yaw) * 1, _v2));
      surf.fx.emit(_v, _v2.set(rand(-1.5, 1.5), rand(1, 3), rand(-1.5, 1.5)), lvl !== null ? 0xdff4ff : surf.def.ground[2], 0.5, 0.6, { g: 7, grow: 0.8 });
    }
    // the view follows the board
    const lag = dampFactor(p.onGround ? 7 : 2.5, dt);
    this.footYaw += Math.atan2(Math.sin(b.yaw - this.footYaw), Math.cos(b.yaw - this.footYaw)) * lag;
    this.noise = v > 12 ? 2 : v > 1 ? 1 : 0;
    setGlide(clamp(0.12 + v / TOP, 0, 1), b.heavy, !p.onGround);
    this.afterFoot(dt, f);
  }
  private scrapeFor = 0;
  /** Something is in reach to use or to scan (the board is left for it). */
  private canUse = false;
  private canScan = false;

  private boardPuff(n: number, color: number): void {
    const surf = this.surface!;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      surf.fx.emit(surf.lift(this.player.pos, 0.2, _v), _v2.set(Math.cos(a) * 4, rand(0.8, 2), Math.sin(a) * 4), color, 0.7, 0.55, { grow: 1, drag: 2 });
    }
  }

  /** The trail carries the colours of the worlds ridden round. */
  private paintTrail(): void {
    this.board.trail.paint(PLANETS.filter((p) => this.state.laps[p.id] !== undefined).map((p) => TRAIL[p.id]));
  }

  private stepLap(dt: number): void {
    const surf = this.surface!;
    const lap = surf.lap;
    const p = this.player.pos;
    // (on the serpent's wave you may well come through the first gate: that is no start)
    const surfing = !lap.running && !!surf.serpent?.riding;
    const e = lap.update(dt, { riding: this.board.on && !surfing, foot: this.mode === 'foot', pos: p, prev: this.lapPrev, slow: this.extraTime ? 1.7 : 1 });
    this.lapPrev.copy(p);
    if (e) this.lapEvent(e);
    lap.show(this.state.board);
  }
  private readonly lapPrev = new THREE.Vector3();

  /** Standing on the sky whale, or in the air over it after a jump from its back. */
  private aboard = false;
  /** Metres it has carried the astronaut without a break. */
  private carried = 0;
  private toldWhale = false;

  /** The sky whale moves on, and takes whoever stands on it along. */
  private stepWhale(dt: number): void {
    const surf = this.surface!;
    const whale = surf.whale;
    if (!whale) return;
    const p = this.player;
    const s = this.state;
    const foot = this.mode === 'foot';
    if (!foot) this.aboard = false;
    const busy = surf.lap.running || !!surf.trials.now || !!this.feast || this.taleBusy();
    const evs = whale.update(dt, this.time, { foot, pos: foot ? p.pos : this.ship.pos, aboard: this.aboard, busy, grounded: p.onGround, jumped: foot && !this.board.on && this.hit('jump'), slow: this.extraTime ? 1.7 : 1 });
    if (this.aboard) {
      this.hud.status(`✨ ${whale.haul}${s.bests.whale ? ` · ${t('best')} ${Math.max(s.bests.whale, whale.haul)}` : ''}`);
      const a = surf.alt(p.pos);
      p.pos.applyMatrix4(whale.moved);
      // in the air only along with it: up and down is the jump's own
      if (!p.onGround) surf.globe.setAlt(p.pos, a);
      this.camera.position.applyMatrix4(whale.moved);
      this.bean.group.position.copy(p.pos);
      this.carryFrame(p.pos);
      this.carried += whale.speed * dt;
      // the first few times: the beat, spelled out
      const left = p.onGround && this.whaleBeats < 3 ? whale.countdown(p.pos) : null;
      if (left !== null) this.cue = { html: `${keyCap('Space', 'A', this.input.device)}${t('whaleNow')}`, tone: left < 0.06 ? 'go' : 'say', left };
      if (!whale.over(p.pos)) {
        // off the side: its speed goes with you
        this.aboard = false;
        const v = this.lv(_v.copy(p.pos).applyMatrix4(whale.moved).sub(p.pos).divideScalar(Math.max(dt, 1e-4)), _v2);
        p.vx += v.x;
        p.vz += v.z;
      } else if (p.onGround && !s.whale.includes('rode')) {
        s.whale.push('rode');
        sfx.discover();
        this.hud.toast(`🐋 ${t('whaleOn')}`, 6);
        say(t('whaleOn'));
        this.save();
      } else if (this.carried > whale.round && !s.whale.includes('round')) {
        s.whale.push('round');
        s.inv.crystal += 2;
        this.hud.inventory(s, 'crystal');
        sfx.medal();
        this.hud.toast(`🐋 ${t('whaleRound')} +2 💎`, 5);
        say(t('whaleRound'));
        this.save();
      }
    } else {
      this.carried = 0;
      if (whale.haul > 0) this.endWhaleRide(whale);
      if (foot) whale.nudge(p.pos, dt);
      if (foot && !this.toldWhale && !busy && whale.state === 'here' && !s.whale.includes('rode') && s.npc.pip.acc && whale.group.position.distanceTo(p.pos) < 48) {
        this.toldWhale = true;
        this.hud.toast(`🐋 ${t('whaleSee')}`, 6);
        say(t('whaleSee'));
      }
    }
    for (const e of evs) {
      if (e.kind === 'launch') {
        p.vy = e.beat ? LIFT.beat : LIFT.stand;
        p.onGround = false;
        this.bean.squash(e.beat ? 1.6 : 1.4);
        sfx.geyser();
        if (e.beat) {
          sfx.spin();
          this.shake = Math.max(this.shake, 0.3);
          if (++this.whaleBeats <= 3) this.hud.toast(`🐋 ${t('whaleBeat')}`, 1.6);
        } else if (this.whaleBeats === 0 && ++this.whaleLifts <= 3) {
          this.hud.toast(`🐋 ${t('whaleHow')}`, 5);
          if (this.whaleLifts === 1) say(t('whaleHow'));
        }
      } else if (e.kind === 'puff') {
        const near = clamp(1 - e.dist / 40, 0, 1);
        if (near > 0) sfx.whalePuff(e.n, near);
      } else if (e.kind === 'swarm') {
        sfx.discover();
        this.hud.toast(`✨ ${t(whale.swarm === 1 ? 'whaleMore' : 'whaleMoreAgain')}`, 4);
        if (whale.swarm === 1) say(t('whaleMore'));
      } else if (e.kind === 'dust') {
        sfx.chime(e.n - 1);
        if (e.flight > 1) sfx.spin();
        this.hud.toast(e.flight > 1 ? `✨ ${t('whaleChain', { n: e.flight })} +${e.flight}` : `✨ ${e.n}/5`, 1.5);
        if (e.all) {
          sfx.medal();
          sfx.whale(1);
          const first = !s.whale.includes('dust');
          if (first) {
            s.whale.push('dust');
            s.inv.crystal += 2;
            this.hud.inventory(s, 'crystal');
          }
          this.hud.toast(`✨ ${t('whaleAll')}${first ? ' +2 💎' : ''}`, 4);
          say(t('whaleAll'));
          this.save();
        }
      } else {
        const near = clamp(1 - e.dist / 130, 0, 1);
        if (near <= 0) continue;
        if (e.kind === 'song') sfx.whale(near);
        else if (e.kind === 'dip') sfx.whaleDip(near);
        else if (e.dist < 40) sfx.whaleBreath(near);
      }
    }
  }

  private whaleBeats = 0;
  private whaleLifts = 0;

  /** Off the whale: what the ride brought, and the best one so far. */
  private endWhaleRide(whale: Whale): void {
    const s = this.state;
    const n = whale.haul;
    const best = s.bests.whale;
    whale.startOver();
    if (n > best) {
      s.bests.whale = n;
      this.save();
      if (best > 0) sfx.medal();
    }
    this.hud.toast(`🐋 ${n > best && best > 0 ? t('newBest', { x: `${n} ✨` }) : `${n} ✨ · ${t('best')} ${s.bests.whale}`}`, 3.5);
  }

  /** The view tilts up while the serpent leaps over. */
  private above = 0;
  private toldSerpent = false;

  /** The sand serpent swims on, and you may be on its wave. */
  private stepSerpent(dt: number): void {
    const surf = this.surface!;
    const snake = surf.serpent;
    if (!snake) return;
    const p = this.player;
    const s = this.state;
    const foot = this.mode === 'foot';
    const busy = surf.lap.running || !!surf.trials.now || !!this.feast || this.taleBusy();
    snake.best = s.bests.serpent / 100;
    const evs = snake.update(dt, this.time, { pos: foot ? p.pos : this.ship.pos, riding: foot && this.board.on, busy, ship: this.ship.pos });
    if (snake.state === 'away') return;
    if (foot) snake.nudge(p.pos, dt);
    const say2 = (key: string, icon: string, secs: number, extra = ''): void => {
      this.hud.toast(`${icon} ${t(key)}${extra}`, secs);
      say(t(key));
    };
    const first = (what: string): boolean => {
      if (s.serpent.includes(what)) return false;
      s.serpent.push(what);
      return true;
    };
    if (foot && !this.toldSerpent && !busy && !snake.riding && !s.serpent.includes('rode') && snake.near(p.pos) < 60) {
      this.toldSerpent = true;
      say2(s.board ? 'serpentSee' : 'serpentNoBoard', '🐍', 6);
    }
    if (snake.riding) {
      this.air = Math.max(this.air, 0.35); // (the wind in your face: no ride ends for want of air)
      const now = Math.min(100, Math.floor((snake.carried / snake.round) * 100));
      this.hud.status(`🐍 ${now} %${s.bests.serpent ? ` · ${t('best')} ${Math.max(now, s.bests.serpent)} %` : ''}`);
    }
    if (foot && s.board && snake.advice) this.cue = this.serpentCue(snake.advice);
    for (const e of evs) {
      if (e.kind === 'on') {
        sfx.ring();
        if (first('rode')) {
          say2('serpentOn', '🐍', 5);
          this.save();
        }
      } else if (e.kind === 'under') {
        sfx.medal();
        const got = first('leap');
        if (got) s.inv.crystal += 2;
        say2('serpentUnder', '🐍', 3, got ? ' +2 💎' : '');
        if (got) {
          this.hud.inventory(s, 'crystal');
          this.save();
        }
      } else if (e.kind === 'whole') {
        sfx.medal();
        sfx.serpentCall(1);
        const got = first('whole');
        if (got) s.inv.crystal += 2;
        say2('serpentWhole', '🐍', 5, got ? ' +2 💎' : '');
        s.bests.serpent = 100;
        this.hud.inventory(s, 'crystal');
        this.save();
      } else if (e.kind === 'best') {
        sfx.medal();
        this.hud.toast(`🐍 ${t('serpentBest')}`, 2.5);
      } else if (e.kind === 'lost') {
        // every try teaches something: how far, and why it ended (not after the whole way round: that is no loss)
        const pct = Math.min(100, Math.floor(e.share * 100));
        const better = pct > s.bests.serpent;
        if (!snake.told) {
          const why = t(`serpentWhy_${e.why}`, { k: this.input.device === 'gamepad' ? 'LB' : 'Shift' });
          this.hud.toast(`🐍 ${pct} %. ${why}`, 5);
          say(why);
        }
        if (better) {
          s.bests.serpent = pct;
          this.save();
        }
      } else if ('dist' in e) {
        const near = clamp(1 - e.dist / 110, 0, 1);
        if (near <= 0) continue;
        if (e.kind === 'rumble') sfx.serpentRoll(near * near);
        else if (e.kind === 'leap') sfx.serpentLeap(near);
        else if (e.kind === 'dive') sfx.serpentDive(near);
        else sfx.serpentCall(near);
        if (e.kind === 'leap' && e.dist < 30 && foot) this.shake = Math.max(this.shake, 0.3);
        if (e.kind === 'call' && snake.riding && !s.serpent.includes('leap')) say(t('serpentSoon'));
      }
    }
  }

  /** What to do now, for whoever waits for the wave or rides it: the key, a word, and the time there is for it. */
  private serpentCue(a: Advice): Cue | null {
    const k = (kb: string, pad: string): string => keyCap(kb, pad, this.input.device);
    // (who has ridden it round knows all this: only the leap is still called)
    const known = this.state.serpent.includes('whole');
    if (known && a.kind !== 'heavy' && a.kind !== 'soon' && a.kind !== 'close') return null;
    const say = (key: string, cap: string, tone: Cue['tone']): Cue => ({ html: `${cap}${t(key)}`, tone, left: a.left });
    if (a.kind === 'board') return say('serpentCueBoard', k('Q', 'B'), 'say');
    if (a.kind === 'wait') return say('serpentCueWait', '🐍 ', 'say');
    if (a.kind === 'go') return say('serpentCueGo', k('W', 'LS ↑'), 'go');
    if (a.kind === 'soon') return say('serpentCueSoon', '🐍 ', 'say');
    if (a.kind === 'close') return say('serpentCueClose', k('S', 'LS ↓'), 'say');
    if (a.kind === 'heavy') return say('serpentCueHeavy', k('Shift', 'LB'), 'go');
    if (a.kind === 'loose') return { html: t('serpentCueLoose', { k: k('Shift', 'LB') }), tone: 'say', left: a.left };
    if (a.kind === 'left') return say('serpentCueSide', `${k('A', 'LS ←')}◀ `, 'warn');
    if (a.kind === 'right') return say('serpentCueSide', `${k('D', 'LS →')}▶ `, 'warn');
    if (a.kind === 'push') return say('serpentCuePush', k('W', 'LS ↑'), 'warn');
    return say('serpentCueBrake', k('S', 'LS ↓'), 'warn');
  }

  /** How fast the astronaut was falling before this step, and whether they were in the air. */
  private fall = { v: 0, air: false };
  private toldDeep = { see: false, help: false, hops: 0 };

  /** What swims under Frost's ice, and the holes you break for it. */
  private stepDeep(dt: number): void {
    const surf = this.surface!;
    const deep = surf.deep;
    if (!deep) return;
    const p = this.player;
    const s = this.state;
    const foot = this.mode === 'foot';
    const busy = surf.lap.running || !!surf.trials.now || !!this.feast || this.taleBusy() || this.inCave;
    const evs = deep.update(dt, this.time, { pos: foot ? p.pos : this.ship.pos, foot, busy, ship: this.ship.pos, look: this.wv(Math.sin(this.footYaw), 0, Math.cos(this.footYaw), new THREE.Vector3()), slow: this.extraTime ? 1.7 : 1 });
    // down on the ice (`fall` still holds the speed from the step before)
    if (foot && this.fall.air && p.onGround) evs.push(...deep.hit(p.pos, this.fall.v));
    this.fall.air = foot && !p.onGround;
    this.fall.v = -p.vy;
    if (deep.state === 'away') return;
    if (foot) deep.nudge(p.pos, dt);
    const tell = (key: string, secs: number, extra = ''): void => {
      this.hud.toast(`🫧 ${t(key)}${extra}`, secs);
      say(t(key));
    };
    const first = (what: string): boolean => {
      if (s.deep.includes(what)) return false;
      s.deep.push(what);
      return true;
    };
    if (deep.state === 'wait') this.hud.status(`${deep.breath < 8 ? '!' : ''}🫧 ${Math.ceil(deep.breath)} · 🧊 ${Math.max(1, Math.ceil((deep.ice / THICK[deep.leg]) * 100))} %`);
    for (const e of evs) {
      if (e.kind === 'hit') {
        sfx.iceCrack(e.power);
        this.shake = Math.max(this.shake, Math.min(1, e.power * 1.1));
        if (e.near && e.power > 0.1) sfx.chime(4);
        // hopping will do it on the first ice; from then on it takes height
        if (e.power < 0.12 && ++this.toldDeep.hops === 5) tell('deepHigh', 3.5);
      } else if (e.kind === 'open') {
        sfx.iceBreak();
        sfx.deepThanks();
        this.shake = Math.max(this.shake, 1);
        this.stepOff(false);
        // off the edge as it comes up
        const d = this.lv(_v.subVectors(p.pos, e.at), _v2);
        const l = Math.hypot(d.x, d.z) || 1;
        p.vx = (d.x / l) * 5.5;
        p.vz = (d.z / l) * 5.5;
        p.vy = 9;
        p.onGround = false;
        this.fall.air = false;
        this.air = 1;
        if (e.one && first('one')) {
          s.inv.crystal += 2;
          this.hud.inventory(s, 'crystal');
          tell('deepSmash', 3, ' +2 💎');
        } else if (e.n < 3) tell(first('air') || e.n === 1 ? 'deepOpen' : 'deepNext', 3.5);
        first('air');
        this.save();
      } else {
        const near = clamp(1 - e.dist / 70, 0, 1);
        if (e.kind === 'comes') {
          sfx.deepCall(1);
          if (!this.toldDeep.see) tell('deepSee', 5);
          this.toldDeep.see = true;
        } else if (e.kind === 'waits') {
          sfx.deepCall(near);
          if (near > 0 && !this.toldDeep.help) {
            this.toldDeep.help = true;
            tell('deepHelp', 5);
          }
        } else if (e.kind === 'gasp') {
          if (near > 0) sfx.deepGasp(near, clamp(deep.breath / 14, 0, 1));
        } else if (e.kind === 'back') {
          sfx.deepCall(near);
          if (near > 0) tell('deepBack', 4);
        } else if (e.kind === 'last') {
          tell('deepLast', 4);
          sfx.deepCall(1);
        } else if (e.kind === 'leap') {
          sfx.serpentLeap(1);
          sfx.deepThanks();
          this.shake = Math.max(this.shake, 0.5);
        } else {
          sfx.serpentDive(1);
          sfx.waking();
          const got = first('sky');
          if (got) {
            s.inv.crystal += 3;
            this.hud.inventory(s, 'crystal');
          }
          tell('deepLights', 5, got ? ' +3 💎' : '');
          this.save();
        }
      }
    }
  }

  private toldFlock = { see: false, help: false };
  /** Seconds on foot in search of the probe without having seen it: after a while a marker helps. */
  private probeFor = 0;
  private toldStrider = new Set<string>();
  private probeKnown(): boolean {
    return !!this.surface?.strider?.seen || this.probeFor > PROBE_HELP;
  }

  /** Dune's great stilt-walker, with the probe on its back. */
  private stepStrider(dt: number): void {
    const surf = this.surface!;
    const it = surf.strider;
    if (!it) return;
    const p = this.player;
    const foot = this.mode === 'foot';
    if (!foot) this.aboard = false;
    const evs = it.update(dt, this.time, { pos: foot ? p.pos : this.ship.pos, foot, flying: foot && !p.onGround && (p.jetting || this.jetFor > 0), aboard: this.aboard, slow: this.extraTime ? 1.7 : 1 });
    if (this.aboard) {
      const a = surf.alt(p.pos);
      p.pos.applyMatrix4(it.moved);
      if (!p.onGround) surf.globe.setAlt(p.pos, a);
      this.camera.position.applyMatrix4(it.moved);
      this.bean.group.position.copy(p.pos);
      this.carryFrame(p.pos);
      if (it.backAt(p.pos, 1.2) === null) this.aboard = false;
    }
    const hunt = !!surf.probe && !surf.probe.taken;
    if (hunt && foot && !it.seen) this.probeFor += dt;
    const once = (key: string, secs: number, icon: string): void => {
      if (this.toldStrider.has(key)) return;
      this.toldStrider.add(key);
      this.hud.toast(`${icon} ${t(key)}`, secs);
      say(t(key));
    };
    for (const e of evs) {
      const near = clamp(1 - e.dist / 70, 0, 1);
      if (e.kind === 'step' && near > 0) {
        sfx.hillStep(near * near);
        if (e.dist < 12 && foot && !this.aboard) this.shake = Math.max(this.shake, 0.12);
      } else if (e.kind === 'ring') {
        sfx.probeCall(clamp(1 - e.dist / 200, 0.15, 1));
        if (foot) once('probeRing', 6, '📡');
      } else if (e.kind === 'shies') {
        sfx.hillCall(Math.max(0.5, near));
        if (hunt) once('probeShy', 5, '👀');
      } else if (e.kind === 'seen') once('probeSeen', 5, '📡');
      else if (e.kind === 'stop' && hunt && it.seen && e.dist < 45) sfx.hillCall(near * 0.7);
      else if (e.kind === 'lies' && hunt && it.seen && e.dist < SEE_LIE) once('probeLies', 4.5, '🌪');
    }
  }


  /** The hill that walks, and the little ones to bring home. */
  private stepFlock(dt: number): void {
    const surf = this.surface!;
    const flock = surf.flock;
    if (!flock) return;
    const p = this.player;
    const s = this.state;
    const foot = this.mode === 'foot';
    if (!foot) this.aboard = false;
    const busy = surf.lap.running || !!surf.trials.now || !!this.feast || this.taleBusy() || this.inCave;
    const evs = flock.update(dt, this.time, { pos: foot ? p.pos : this.ship.pos, foot, busy, noise: this.board.on ? 3 : this.noise, slow: this.extraTime ? 1.7 : 1 });
    if (flock.state === 'away') {
      this.aboard = false;
      return;
    }
    if (this.aboard) {
      // on its back: along with it
      const a = surf.alt(p.pos);
      p.pos.applyMatrix4(flock.moved);
      if (!p.onGround) surf.globe.setAlt(p.pos, a);
      this.camera.position.applyMatrix4(flock.moved);
      this.bean.group.position.copy(p.pos);
      this.carryFrame(p.pos);
      if (flock.backAt(p.pos, 1) === null) this.aboard = false;
    } else if (foot) flock.nudge(p.pos);
    const tell = (key: string, secs: number, extra = ''): void => {
      this.hud.toast(`🐑 ${t(key)}${extra}`, secs);
      say(t(key));
    };
    const first = (what: string): boolean => {
      if (s.flock.includes(what)) return false;
      s.flock.push(what);
      return true;
    };
    if (flock.state === 'gather') this.hud.status(`${flock.left < 12 ? '!' : ''}🐑 ${flock.home}/${COUNT} · ⏱ ${Math.ceil(flock.left)}`);
    for (const e of evs) {
      if (e.kind === 'home') {
        sfx.littleHome(e.n);
        if (e.drive && first('drive')) {
          s.inv.crystal += 2;
          this.hud.inventory(s, 'crystal');
          tell('flockMany', 2.5, ' +2 💎');
          this.save();
        }
        if (e.n === 5 && first('some')) this.save();
      } else if (e.kind === 'done') {
        if (e.n < COUNT) continue;
        sfx.medal();
        sfx.hillCall(1);
        const got = first('all');
        if (got) {
          s.inv.crystal += 3;
          this.hud.inventory(s, 'crystal');
        }
        tell('flockDone', 5, got ? ' +3 💎' : '');
        this.save();
      } else {
        const near = clamp(1 - e.dist / 80, 0, 1);
        if (near <= 0) continue;
        if (e.kind === 'step') {
          sfx.hillStep(near * near);
          if (e.dist < 16 && foot) this.shake = Math.max(this.shake, 0.12);
        } else if (e.kind === 'comes') {
          sfx.hillCall(near);
          if (!this.toldFlock.see) tell('flockSee', 5);
          this.toldFlock.see = true;
        } else if (e.kind === 'sniff') sfx.hillSniff(near);
        else if (e.kind === 'sneeze') {
          sfx.hillSneeze(near);
          if (foot && e.dist < 40) this.shake = Math.max(this.shake, 0.7 * near);
          if (!this.toldFlock.help) tell('flockHelp', 6);
          this.toldFlock.help = true;
        } else {
          sfx.hillCall(near);
          tell('flockCalls', 3.5);
        }
      }
    }
  }

  private readonly taleSees: TaleSees = { pos: new THREE.Vector3(), foot: false, vel: new THREE.Vector3(), noise: 0, slow: 1, ship: null };
  private toldTale = new Set<string>();
  private jetFor = 0;

  /** Tass, Bolt's engine, the gears in the sand and the lantern walk (tale.ts). */
  private stepTales(dt: number): void {
    const surf = this.surface!;
    const T = this.tales;
    if (!T.tass && !T.engine && !T.heaps && !T.mill && !T.walk) return;
    const s = this.state;
    const p = this.player;
    const foot = this.mode === 'foot';
    const see = this.taleSees;
    see.pos.copy(foot ? p.pos : this.ship.pos);
    see.foot = foot;
    this.wv(p.vx, 0, p.vz, see.vel);
    if (!foot) see.vel.set(0, 0, 0);
    see.noise = this.board.on ? Math.max(2, this.noise) : this.noise;
    see.slow = this.extraTime ? 1.7 : 1;
    see.ship = this.ship.landed ? this.ship.pos : null;
    const tell = (key: string, secs = 3.5, icon = '', vars: Record<string, string | number> = {}): void => {
      this.hud.toast(`${icon ? `${icon} ` : ''}${t(key, vars)}`, secs);
      say(t(key, vars));
    };
    /** Said once in a visit to the game. */
    const once = (key: string, secs = 5, icon = ''): void => {
      if (this.toldTale.has(key)) return;
      this.toldTale.add(key);
      tell(key, secs, icon);
    };
    if (T.tass) {
      const tass = T.tass;
      if (T.walk?.on && foot) tass.goal = T.walk.lead(p.pos);
      else tass.goal = null;
      if (tass.crowded) this.cue = { html: `🐾 ${t('tassRoom')}`, tone: 'say' };
      for (const e of tass.update(dt, this.time, see)) {
        if (e.kind === 'see') tell(s.inv.fruit > 0 ? 'tassSee' : 'tassSeeNone', 5, '🐾');
        else if (e.kind === 'scared') {
          sfx.yip(false);
          tell('tassScared', 2.5, '🐾');
        } else if (e.kind === 'eat') {
          sfx.munch();
          s.tale.lying = false;
          s.tale.fed = Math.max(s.tale.fed, e.n);
          this.save();
        } else if (e.kind === 'friend') {
          sfx.yip(true);
          tell('tassFriend', 5, '🧡');
        } else if (e.kind === 'wait') {
          sfx.yip(false);
          tell('tassWait', 3.5, '🐾');
        } else if (e.kind === 'again' || e.kind === 'hello') sfx.yip(true);
        else if (e.kind === 'dig') sfx.dig();
        else if (e.kind === 'spanner') {
          sfx.pickup();
          tell('tassSpanner', 4, '🔧');
        } else if (e.kind === 'aboard') {
          sfx.yip(true);
          s.tale.aboard = true;
          if (!questReady(s)) tell('tassAboard', 3.5, '🐾');
          this.save();
        }
      }
    }
    if (T.engine) {
      const eng = T.engine;
      if (foot) {
        eng.keep(p.pos);
        this.bean.group.position.copy(p.pos);
      }
      const evs = eng.update(this.fade ? 0 : dt, see);
      if (eng.tremble > 0) this.cue = { html: `💨 ${t('engineCue')}`, tone: 'warn', left: eng.tremble / 1.7 };
      if (!eng.home) this.engineAt(eng);
      for (const e of evs) {
        if (e.kind === 'near') once('engineNear', 5, '🔩');
        else if (e.kind === 'bump') sfx.thud(e.power);
        else if (e.kind === 'cough') sfx.cough();
        else if (e.kind === 'kick') {
          sfx.kick();
          if (foot && surf.ground(eng.pos, p.pos) < 12) this.shake = Math.max(this.shake, 0.3);
        } else {
          sfx.medal();
          s.tale.mended = true;
          s.tale.engine = null;
          tell('engineHome', 4, '🔩');
          this.save();
        }
      }
    }
    T.mill?.update(this.time);
    if (T.heaps) {
      const evs = T.heaps.update(this.fade ? 0 : dt, this.time, see, foot && (p.jetting || (this.jetFor > 0 && !p.onGround)));
      if (T.heaps.blowing && Math.random() < dt * 9) sfx.sand();
      for (const e of evs) {
        if (e.kind === 'near') once('heapNear', 5, '🚀');
        else if (e.kind === 'clear') sfx.discover();
        else if (e.kind === 'sleeper') {
          sfx.yip(false);
          tell('heapSleeper', 3, '🦀');
        } else if (e.kind === 'boot') {
          sfx.pop();
          tell('heapBoot', 3, '🥾');
        } else if (e.kind === 'rolls') {
          sfx.kick();
          tell('heapRolls', 3.5, '⚙️');
        } else sfx.bump();
      }
    }
    const walk = T.walk;
    if (!walk) return;
    walk.show(!this.feast);
    for (const e of walk.update(this.fade ? 0 : dt, this.time, see, surf.viewRight)) {
      if (e.kind === 'camp') tell('walkCamp', 5.5, '🏮');
      else if (e.kind === 'catch') {
        sfx.lamp();
        once('walkCatch', 5, '🏮');
      } else if (e.kind === 'lamp') {
        sfx.wayLamp(5 - e.n);
        if (!s.tale.lamps.includes(e.n)) s.tale.lamps.push(e.n);
        this.save();
      } else if (e.kind === 'low') sfx.lowAir();
      else if (e.kind === 'out') {
        sfx.puff();
        tell('walkOut', 3, '🌑');
      } else if (e.kind === 'warn') sfx.wind();
      else if (e.kind === 'left') {
        sfx.yip(false);
        if (e.n < 4) tell('walkLeft', 3, '👣');
      } else if (e.kind === 'home') {
        sfx.littleHome(e.n + 4);
        const id = walk.guests.filter((x) => x.state === 'home').map((x) => x.id);
        s.tale.guests = id;
        this.save();
      } else if (e.kind === 'all') {
        sfx.medal();
        surf.party?.strings(true);
      }
    }
    if (!walk.on) return;
    if (walk.wind.phase !== 'calm' && walk.flame > 0 && foot) this.cue = { html: `🌬 ${t('walkWind')}`, tone: this.noise > 0 ? 'warn' : 'go', left: walk.wind.phase === 'warn' ? windLeft(walk, see.slow) : 0 };
    if (walk.flame > 0 && walk.left > 0) this.hud.status(`${walk.flame < 0.35 ? '!' : ''}🔥 ${Math.ceil(walk.flame * 100)} %   👣 ${walk.withYou}/${walk.left}`);
  }

  /** In the middle of something: the great guests do not come now. */
  private taleBusy(): boolean {
    const T = this.tales;
    // (digging for a gear, or running after one: the serpent would shove you along)
    if (T.heaps?.near(this.player.pos)) return true;
    return !!T.walk?.on || (!!T.engine && !T.engine.home && !!this.surface && this.surface.ground(T.engine.pos, this.player.pos) < 14) || (!!T.tass && T.tass.state === 'follow');
  }

  /** Where the engine lies, for the save. */
  private engineAt(e: Engine): void {
    const m = this.surface!.globe.toMap(e.pos, _v);
    this.state.tale.engine = [Math.round(m.x * 10) / 10, Math.round(m.z * 10) / 10];
  }

  /** Evening comes to Pebble with the lantern walk, and stays until the feast is over. */
  private eveningFor(): number {
    const s = this.state;
    const T = this.tales;
    if (!T.walk || s.ended) return 0;
    if (T.walk.on) return T.walk.flame > 0 || s.tale.lamps.length ? 0.85 : 0.35;
    return allDone(s) ? 0.7 : 0;
  }

  private lapEvent(e: LapEvent): void {
    const s = this.state;
    const surf = this.surface!;
    const id = surf.def.id;
    if (e.kind === 'start') {
      sfx.ring();
      this.raceMsg = 0;
      this.air = 1; // a deep breath to start with
      const msg = t('lapStart', { p: t(id) });
      this.hud.toast(`🌍 ${msg}`, 2.5);
      say(msg);
    } else if (e.kind === 'gate') {
      sfx.ring();
      // a breath of air at every gate, where air runs out
      this.air = Math.min(1, this.air + 0.12);
    } else if (e.kind === 'miss') {
      sfx.deny();
      this.hud.toast(t('lapMiss'), 1.6);
    } else if (e.kind === 'over') {
      if (this.mode === 'foot') this.hud.toast(t('lapOver'), 2.5);
    } else {
      const time = Math.round(e.time * 10) / 10;
      const first = s.laps[id] === undefined;
      const record = first || time < s.laps[id];
      const gold = time <= LAPS[id].par;
      if (record) {
        s.laps[id] = time;
        s.rides[id] = surf.lap.last;
        surf.lap.best = surf.lap.last;
      }
      const best = s.laps[id];
      const msg = t(gold ? 'lapGold' : record && !first ? 'lapRecord' : 'lapDone', { t: time.toFixed(1), p: t(id) });
      this.hud.toast(`${gold ? '🌟' : '⭐'} ${msg}`, 4);
      say(msg);
      if (gold) sfx.medal();
      else sfx.star();
      if (first) {
        s.inv.crystal += 2;
        this.hud.inventory(s, 'crystal');
        this.paintTrail();
        const all = PLANETS.every((p) => s.laps[p.id] !== undefined);
        setTimeout(() => {
          if (all) sfx.medal();
          this.hud.toast(`🛹 ${t(all ? 'lapAll' : 'lapTrail')}`, 4);
          say(t(all ? 'lapAll' : 'lapTrail'));
        }, 4200);
      }
      this.raceMsg = 6;
      this.lastRace = `${gold ? '🌟' : '⭐'} ${time.toFixed(1)} s<small>${t('best')} ${best.toFixed(1)} s · 🌟 ${LAPS[id].par} s</small>`;
      this.save();
    }
  }

  /** The next gate while you ride, or the start when it is near. */
  private lapMarks(): Marker[] {
    const surf = this.surface!;
    const lap = surf.lap;
    if (!this.state.board) return [];
    const q = lap.nextGate;
    const d = surf.ground(q.p, this.player.pos);
    if (lap.running) return [{ pos: surf.lift(q.p, 6.2), label: lap.passed + 1 >= lap.count ? '🏁' : `${lap.passed + 1}`, sub: `${Math.round(d)} m`, color: '#ffd23f', target: true }];
    if (d < 6 || d > 60 || surf.trials.now) return [];
    const best = this.state.laps[surf.def.id];
    return [{ pos: surf.lift(q.p, 6.8), label: '🛹', sub: best === undefined ? '☆' : best <= lap.def.par ? '🌟' : '⭐', color: '#ffd23f' }];
  }

  /** Where the whale dips next, once you know it, for whoever is not on its back. */
  private visitMarks(): Marker[] {
    const surf = this.surface!;
    const s = this.state;
    const out: Marker[] = [];
    if (surf.lap.running || surf.trials.now) return out;
    const dip = surf.whale && !this.aboard && (this.toldWhale || s.whale.length) ? surf.whale.nextDip() : null;
    if (dip) {
      const pos = _w.copy(dip.d).multiplyScalar(surf.globe.r + surf.globe.heightAt(dip.d) + 3).add(surf.globe.c).clone();
      if (surf.ground(pos, this.player.pos) < 130) out.push({ pos, label: '🐋', sub: `${Math.ceil(dip.secs)} s`, color: '#ffe47a' });
    }
    // the serpent, and how long till its wave is here
    const snake = surf.serpent;
    const secs = snake && s.board && !snake.riding && (this.toldSerpent || s.serpent.length) ? snake.comesIn(this.player.pos) : null;
    if (snake && secs !== null) out.push({ pos: surf.lift(snake.head.position, 4), label: '🐍', sub: `${Math.ceil(secs)} s`, color: '#ffc94a' });
    return out;
  }

  /** The keys for the board: stepping on it, and what they do while you ride. */
  private boardRows(rows: [string, string][], k: (kb: string, pad: string) => string): void {
    if (!this.state.board) return;
    const pad = this.input.device === 'gamepad';
    const onOff: [string, string] = [k('Q', 'B'), t(this.board.on ? 'cBoardOff' : 'cBoard')];
    if (!this.board.on) {
      rows.splice(pad ? 3 : 4, 0, onOff);
      return;
    }
    rows.length = 0;
    rows.push(
      [pad ? k('', 'LS ↕') : k('W', '') + k('S', ''), t('cPush')],
      [pad ? k('', 'LS ↔') : k('A', '') + k('D', ''), t('cCarve')],
      [k('Shift', 'LB'), t('cHeavy')],
      [k('Space', 'A'), t('cJump')],
      onOff,
      [k('J', 'Y'), t('cLog')],
      [k('Esc', 'Start'), t('cPause')],
    );
  }

  private rush = 0;
  /** By the stilt-walker: up at it from the ground, and down at its back from over it. */
  private striderLook(it: Strider): number {
    const p = this.player;
    const d = this.surface!.ground(p.pos, it.group.position);
    if (this.aboard || d > 34 || (!it.seen && !it.free)) return 0;
    const over = this.surface!.alt(p.pos) - this.surface!.alt(it.top(_v2));
    return over > 0.5 ? (d < 12 ? -0.7 : 0) : over < -3 ? 0.9 * (1 - THREE.MathUtils.smoothstep(d, 26, 34)) : 0.2;
  }

  /** On the whale: how far the view turns up (1) or down (-1). */
  private glance = 0;

  private footCamera(dt: number): void {
    const p = this.player;
    const surf = this.surface!;
    const fx = Math.sin(this.footYaw);
    const fz = Math.cos(this.footYaw);
    // a small creature close in front: look down on it over the astronaut's head
    const small = this.smallCreatureNear();
    if (small && !this.scanAim) {
      if (this.peek < 0.02) this.peekAt.copy(small);
      else this.peekAt.lerp(small, dampFactor(3, dt));
      this.peekHold = 1.2;
    } else this.peekHold -= dt;
    this.peek += ((this.peekHold > 0 ? 1 : 0) - this.peek) * dampFactor(2.2, dt);
    // on the board the camera falls back and the view widens with speed
    const rush = this.board.on ? clamp((this.board.speed - 6) / (TOP - 6), 0, 1) : 0;
    this.rush += (rush - this.rush) * dampFactor(3, dt);
    this.above += (Math.max(surf.serpent?.overhead ?? 0, surf.deep?.overhead ?? 0) - this.above) * dampFactor(4, dt);
    // on the whale: up at the stardust while the breath gathers and carries you, down at its back as you fall
    const look = surf.strider ? this.striderLook(surf.strider) : !this.aboard || !surf.whale ? 0 : p.onGround ? (surf.whale.countdown(p.pos) !== null ? 1 : 0) : p.vy > 1 ? 1 : -1;
    this.glance += (look - this.glance) * dampFactor(3.5, dt);
    const upward = Math.max(0, this.glance);
    const down = Math.max(0, -this.glance);
    const dist = 7.5 + 1.2 * this.peek + 2.2 * this.rush + 3.5 * this.above + 2.5 * Math.abs(this.glance);
    const flat = Math.max(this.above * 0.8, upward * 0.75);
    const pitch = THREE.MathUtils.lerp(THREE.MathUtils.lerp(Math.min(1.15, this.footPitch + 0.32 * this.peek), 0.02, flat), 0.85, down * 0.8);
    const target = _v.copy(p.pos).addScaledVector(this.frameUp, 1.9 + 2.3 * upward);
    if (this.peek > 0.01) target.lerp(this.peekAt, 0.35 * this.peek);
    const cp = Math.cos(pitch);
    // behind and above, in the view frame
    const off = _v3.set(-fx * cp * dist, Math.sin(pitch) * dist, -fz * cp * dist);
    // while scanning, step over the shoulder so the astronaut does not hide what is scanned
    this.shoulder += ((this.scanAim ? 1 : 0) - this.shoulder) * dampFactor(6, dt);
    if (this.shoulder > 0.01) {
      off.x += -fz * 2.4 * this.shoulder;
      off.z += fx * 2.4 * this.shoulder;
      off.y += 0.6 * this.shoulder;
      if (this.scanAim) this.lastAim.copy(this.scanAim);
      target.lerp(_v2.copy(target).lerp(this.lastAim, 0.5), this.shoulder);
    }
    const want = off.applyQuaternion(this.frameQ).add(target);
    if (surf.cave && (this.inCave || surf.inCave(want))) {
      // in the cave the camera stays between the walls
      surf.cave.keepCamera(target, want);
    } else {
      const g = surf.heightUnder(want) + 0.8;
      if (surf.alt(want) < g) surf.globe.setAlt(want, g);
    }
    surf.whale?.keepCamera(want);
    surf.serpent?.keepCamera(want);
    surf.flock?.keepCamera(want);
    // and out of the water
    const lvl = surf.waterAt(want);
    if (lvl !== null && surf.alt(want) < lvl + 0.6) surf.globe.setAlt(want, lvl + 0.6);
    if (this.cine > 0) this.cine -= dt;
    this.camera.position.lerp(want, dampFactor(this.cine > 0 ? 2.5 : 14, dt));
    this.camera.up.copy(this.frameUp);
    this.camera.lookAt(target);
    // still in the way (very close): let the creature show through the astronaut
    this.beanAlpha += ((small && this.beanBlocks(small) ? 0.35 : 1) - this.beanAlpha) * dampFactor(8, dt);
    this.fadeBean(this.beanAlpha);
    const fov = 65 + 17 * this.rush;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * dampFactor(5, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  /** The middle of the nearest small creature within a few steps, ahead of the camera (or null). */
  private smallCreatureNear(): THREE.Vector3 | null {
    const surf = this.surface!;
    const pp = this.player.pos;
    let best: THREE.Vector3 | null = null;
    let bd = 6.5;
    for (const c of surf.creatures) {
      if (c.kind !== 'creature' || c.model.hover > 3 || c.model.radius > 1) continue;
      const o = c.obj.position;
      if (Math.abs(surf.alt(o) - surf.alt(pp)) > 4) continue;
      const d = surf.ground(o, pp);
      if (d >= bd) continue;
      // ahead: within about 70 degrees of where the camera looks
      let da = this.yawTo(o) - this.footYaw;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      if (d > 0.8 && Math.abs(da) > 1.2) continue;
      bd = d;
      best = surf.lift(o, c.model.hover + 0.45, this.smallAt);
    }
    return best;
  }
  private readonly smallAt = new THREE.Vector3();

  /** Whether the line from the camera to world point q passes through the astronaut. */
  private beanBlocks(q: THREE.Vector3): boolean {
    const feet = this.player.pos;
    const up = this.frameUp;
    const top = CHAR_HEIGHT * BEAN_SCALE + 0.05;
    const cam = this.camera.position;
    for (let k = 1; k < 16; k++) {
      const pt = _w.copy(cam).lerp(q, k / 16).sub(feet);
      const h = pt.dot(up);
      if (h < 0 || h > top) continue;
      if (pt.addScaledVector(up, -h).length() < 0.72) return true;
    }
    return false;
  }

  /**
   * Fades the astronaut (alpha 1 = solid). The materials are shared with other models, so it
   * draws with its own copies while faded and gets the shared ones back when solid again.
   */
  private fadeBean(alpha: number): void {
    const solid = alpha > 0.985;
    if (solid && this.beanAlphaShown === 1) return;
    if (!solid && Math.abs(alpha - this.beanAlphaShown) < 0.01) return;
    this.beanAlphaShown = solid ? 1 : alpha;
    this.bean.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const ud = m.userData;
      if (solid) {
        if (ud.fadeMat && m.material === ud.fadeMat) m.material = ud.fadeFor;
        return;
      }
      if (!ud.fadeMat || (m.material !== ud.fadeMat && m.material !== ud.fadeFor)) {
        // first fade, or the graphics level swapped the material: copy what it draws with now
        ud.fadeFor = m.material;
        ud.fadeMat = (m.material as THREE.Material).clone();
        ud.fadeMat.transparent = true;
        // (a copy leaves out the rim light added at compile time)
        ud.fadeMat.onBeforeCompile = (m.material as THREE.Material).onBeforeCompile;
        ud.fadeMat.customProgramCacheKey = (m.material as THREE.Material).customProgramCacheKey;
        ud.base = (m.material as THREE.Material).opacity;
      }
      const fm = ud.fadeMat as THREE.Material;
      fm.opacity = (ud.base as number) * alpha;
      m.material = fm;
    });
  }

  private interact(dt: number, useHeld: boolean, scanHeld: boolean): void {
    this.scanAim = null;
    const surf = this.surface!;
    const p = this.player;
    const s = this.state;
    const dev = this.input.device;
    const use = keyCap('E', 'X', dev);
    let prompt: string | null = null;
    const pa = surf.alt(p.pos);
    const pd = surf.up(p.pos);
    // along the ground, and not far above or below
    const near = (o: THREE.Vector3, r: number): boolean => surf.ground(o, p.pos) < r && Math.abs(surf.alt(o) - pa) < 3;
    const pressed = this.hit('use');
    const onStand = !s.board && surf.boardStand && near(surf.boardStand.pos, 3) ? surf.boardStand : null;
    const npc = surf.npcs.find((n) => near(n.pos, 3.4));
    const geyser = questActive(s, 'b2') ? surf.geysers.findIndex((g, gi) => !s.sensors.includes(gi) && surf.globe.arc(g.d, pd) < 2.2) : -1;
    const gear = surf.gears.find((g) => !g.taken && !g.buried && near(g.group.position, 2.8));
    // the echo stone of a place: in reach, or (when it sits up high) right below it
    const echo = surf.places.find((pl) => near(pl.stonePos, 2.8) || (pl.def.high && !s.echoes.includes(pl.def.id) && surf.ground(pl.stonePos, p.pos) < 4 && pa < surf.alt(pl.stonePos) - 2));
    // a thing to use in a place (telescope, the giant's ice, the sun disc, the old lander); the nearer of it and an echo stone wins
    const thing = surf.uses.find((u) => near(u.pos, u.r));
    const useThing = !!thing && (!echo || surf.ground(thing.pos, p.pos) < surf.ground(echo.stonePos, p.pos));
    if (geyser < 0) this.sensorProgress = 0;
    const tass = this.tales.tass;
    if (surf.party && allDone(s) && near(surf.party.pos, 3)) {
      prompt = `${use}${t(s.ended ? 'pFeastAgain' : 'pFeast')} 🏮`;
      if (pressed) return this.startFeast();
    } else if (npc) {
      prompt = `${use}${t('pTalk')}`;
      if (pressed) return this.talk(npc.id);
    } else if (onStand) {
      prompt = `${use}${t('pBoard')} 🛹`;
      if (pressed) this.takeBoard();
    } else if (tass && s.inv.fruit > 0 && !this.swimming && tass.wants(p.pos) && !surf.resources.some((r) => !r.done && near(r.group.position, 3))) {
      prompt = `${use}${t('pFruit')} ⭐`;
      if (pressed) {
        s.inv.fruit -= 1;
        s.tale.lying = true;
        this.hud.inventory(s, 'fruit');
        // a step ahead of you, on his side
        const g = surf.globe;
        const at = g.step(pd, g.towards(pd, g.up(tass.pos, _v), _v3), 1.1, _v2);
        tass.put(_v.copy(g.c).addScaledVector(at, g.r));
        sfx.drop();
        this.save();
      }
    } else if (surf.bench && near(surf.bench, 3.2)) {
      prompt = `${use}${t('pBench')} 🔧`;
      if (pressed) return this.openCraft();
    } else if (geyser >= 0) {
      prompt = `${use}${t('pSensor')} 📍`;
      if (useHeld && !surf.geysers[geyser].erupting) {
        this.sensorProgress += dt / 1.5;
        if (Math.random() < dt * 10) sfx.mine();
        if (this.sensorProgress >= 1) {
          this.sensorProgress = 0;
          s.sensors.push(geyser);
          surf.placeSensor(geyser);
          sfx.pickup();
          const msg = t('sensorDone', { n: Math.min(3, s.sensors.length) });
          this.hud.toast(msg, 2.5);
          say(msg);
          this.save();
        }
      } else if (!useHeld) this.sensorProgress = Math.max(0, this.sensorProgress - dt);
    } else if (gear) {
      prompt = `${use}${t('pGear')} ⚙️`;
      if (pressed) {
        gear.taken = true;
        gear.group.visible = false;
        if (!s.gears.includes(gear.idx)) s.gears.push(gear.idx);
        sfx.quest();
        const msg = t('gotGear', { n: s.gears.length });
        this.hud.toast(msg, 3);
        say(msg);
        this.save();
      }
    } else if (near(surf.lift(this.ship.pos, -LAND_H, _v), 4.8)) {
      prompt = `${use}${t('pGetIn')}`;
      if (pressed) {
        this.hud.prompt(null);
        this.hud.scanRing(this.camera, null);
        return this.boardShip();
      }
    } else if (thing && useThing) {
      const [ask, icon] = thing.kind === 'knock' && surf.song?.awake ? ['pGiant', '👋'] : USE_PROMPT[thing.kind];
      prompt = `${use}${t(ask)} ${icon}`;
      if (pressed) this.useThing(thing);
    } else if (echo) {
      if (echo.def.high && !s.jetpack && pa < surf.alt(echo.stonePos) - 2) prompt = `🚀 ${t('needJet')}`;
      else if (near(echo.stonePos, 2.8)) {
        prompt = `${use}${t('pEcho')} 🔔`;
        if (pressed) this.listen(echo);
      }
    } else if (surf.song?.bellNear(p.pos)) {
      prompt = `${use}${t('pBell')} 🔔`;
      if (pressed) for (const e of surf.song.ring(surf.song.bellNear(p.pos)!)) this.songEvent(e);
    } else if (surf.lamps.some((l) => near(l.pos, 2.4))) {
      const lamp = surf.lamps.find((l) => near(l.pos, 2.4))!;
      prompt = `${use}${t('pLamp')} 💡`;
      if (pressed) {
        lamp.t = 11 * surf.sense.slow;
        lamp.lit.visible = true;
        sfx.lamp();
      }
    } else if (surf.probe && !surf.probe.taken && near(surf.probe.group.position, 3.2)) {
      prompt = `${use}${t('pProbe')}`;
      if (pressed) {
        surf.probe.taken = true;
        surf.probe.group.visible = false;
        s.probe = true;
        sfx.quest();
        this.hud.toast(t('gotProbe'), 3);
        say(t('gotProbe'));
        this.save();
      }
    } else {
      let best: ResourceNode | null = null;
      let bd = 3.0;
      for (const n of surf.resources) {
        if (n.done) continue;
        const d = surf.ground(n.group.position, p.pos);
        if (d < bd && Math.abs(surf.alt(n.group.position) - pa) < 2.5) {
          bd = d;
          best = n;
        }
      }
      if (best) {
        prompt = `${use}${t('pGather')} ${RES_ICON[best.kind]}`;
        if (useHeld) this.gather(best, dt);
        else best.progress = Math.max(0, best.progress - dt);
      }
    }
    // scanner
    const range = s.scanner2 ? 20 : 9;
    let target: Scannable | null = null;
    let bestScore = -1;
    this.camera.getWorldDirection(_v2);
    for (const c of surf.scannables) {
      if (!c.obj.visible) continue;
      // no scanning through the rock: cave creatures from inside the cave only, and the other way round
      if (!!(c as { cave?: boolean }).cave !== this.inCave) continue;
      const cpos = surf.lift(c.obj.position, c.centerY * c.obj.scale.y, _v);
      const d = cpos.distanceTo(p.pos);
      if (d > range + 6) continue;
      cpos.sub(this.camera.position).normalize();
      const facing = cpos.dot(_v2);
      if (facing < 0.75) continue;
      const score = facing * 2 - d / range;
      if (score > bestScore) {
        bestScore = score;
        target = c;
      }
    }
    if (surf.serpent?.riding) target = null; // (no time for that on a wave)
    if (target !== this.scanTarget) this.scanProgress = 0;
    this.scanTarget = target;
    this.beam.visible = false;
    if (target) {
      const tp = surf.lift(target.obj.position, target.centerY * target.obj.scale.y, _v);
      const known = s.finds.includes(target.species);
      const d = tp.distanceTo(p.pos);
      // creatures with a mind of their own must be close, and only show themselves at the right moment
      const mind = (target as Creature).mind;
      const near2 = d <= (mind ? mind.reach : range);
      const shut = !!mind && !mind.open;
      const inRange = near2 && !shut;
      let name = known ? `✓ ${t(target.species)}` : '?';
      if (!known && !inRange) name = near2 ? '✖' : t('tooFar');
      if (!known && near2 && shut && scanHeld) {
        // the scanner finds nothing to hold on to
        this.denyTick -= dt;
        if (this.denyTick <= 0) {
          this.denyTick = 0.6;
          sfx.deny();
        }
      } else this.denyTick = 0;
      surf.holdStill = scanHeld && !known && inRange ? target : null;
      if (scanHeld && !known && inRange) {
        this.scanProgress += dt / (s.scanner2 ? 0.8 : 1.6);
        this.scanTick -= dt;
        if (this.scanTick <= 0) {
          this.scanTick = 0.15;
          sfx.scanTick();
        }
        // the beam from the helmet to the target
        const from = surf.lift(p.pos, 1.4, _v3);
        this.beam.up.copy(this.frameUp);
        this.beam.position.copy(from);
        this.beam.lookAt(tp);
        this.beam.scale.set(1, 1, from.distanceTo(tp));
        this.beam.visible = true;
        this.faceTo(tp);
        this.scanAim = this.aimVec.copy(tp);
        if (this.scanProgress >= 1) {
          s.finds.push(target.species);
          sfx.scanDone();
          const msg = t('newFind', { x: t(target.species) });
          this.hud.toast(msg, 3);
          say(msg);
          for (let k = 0; k < 24; k++) surf.fx.emit(tp, _v2.set(rand(-5, 5), rand(-2, 6), rand(-5, 5)), 0x4cfcd2, 1.2, 0.9, { g: 6 });
          this.hud.tracker(s);
          this.save();
        }
      } else this.scanProgress = Math.max(0, this.scanProgress - dt);
      if (!prompt && !known && inRange) prompt = `${keyCap('F', 'RT', this.input.device)}${t('pScan')}`;
      this.hud.scanRing(this.camera, tp, known ? 1 : this.scanProgress, name, known);
    } else {
      this.hud.scanRing(this.camera, null);
      surf.holdStill = null;
    }
    this.hud.prompt(prompt);
    this.canScan = !!target && !s.finds.includes(target.species) && prompt?.includes(t('pScan')) === true;
    this.canUse = !!prompt && !this.canScan;
  }

  /** Walking up to a place finds it: its name, a sound, and its light column goes out. */
  private checkPlaces(): void {
    const surf = this.surface!;
    const s = this.state;
    const p = this.player.pos;
    for (const pl of surf.places) {
      if (s.places.includes(pl.def.id)) continue;
      if (surf.placeDist(pl, p) > pl.def.r) continue;
      s.places.push(pl.def.id);
      pl.beam.visible = false;
      sfx.discover();
      const msg = t('newPlace', { x: `${pl.def.icon} ${t(`place_${pl.def.id}`)}` });
      this.hud.toast(msg, 3);
      say(msg);
      this.save();
    }
  }

  /** Walking into a land (biome) for the first time ever says its name. */
  private checkLand(): void {
    const surf = this.surface!;
    const land = this.inCave ? 'cave' : surf.biomeUnder(this.player.pos);
    const key = `${surf.def.id}.${land}`;
    if (this.state.lands.includes(key)) return;
    this.state.lands.push(key);
    // the home land round the pad needs no announcement
    if (land === BIOMES[surf.def.id][0]) return;
    const msg = t('newLand', { x: t(`biome_${land}`) });
    this.hud.toast(`🧭 ${msg}`, 3);
    say(msg);
    sfx.discover();
  }

  /** An echo stone tells a little of the planet's story and gives its cache, once. */
  private listen(pl: PlaceRt): void {
    const s = this.state;
    const surf = this.surface!;
    const id = pl.def.id;
    sfx.echo();
    const lore = t(`lore_${id}`);
    if (s.echoes.includes(id)) {
      this.hud.toast(`🔔 ${lore}`, 6);
      say(lore);
      return;
    }
    s.echoes.push(id);
    if (!s.places.includes(id)) s.places.push(id);
    pl.beam.visible = false;
    const [kind, n] = pl.def.cache;
    s.inv[kind] += n;
    this.hud.inventory(s, kind);
    const gift = t('echoGift', { x: `${n} ${RES_ICON[kind]}` });
    this.hud.toast(`🔔 ${t(`place_${id}`)}: ${lore} ${gift}`, 7);
    say(`${lore} ${gift}`);
    for (let k = 0; k < 30; k++) surf.fx.emit(surf.lift(pl.stonePos, 1.5), _v2.set(rand(-4, 4), rand(1, 6), rand(-4, 4)), 0x7ff6ff, 1.1, 1.1, { g: 4 });
    hushStone(pl.stone);
    const planet = surf.def.id;
    if (placesOn(planet).every((x) => s.echoes.includes(x.id))) {
      const msg = t('placesPlanet', { x: t(planet) });
      setTimeout(() => {
        sfx.quest();
        this.hud.toast(msg, 4);
        say(msg);
      }, 2500);
    }
    if (PLACES.every((x) => s.echoes.includes(x.id)) && !s.paints.includes('nebula')) {
      s.paints.push('nebula');
      setTimeout(() => {
        sfx.medal();
        this.hud.toast(t('placesAll'), 5);
        say(t('placesAll'));
      }, 5000);
    }
    this.save();
  }

  // ------------------------------------------------------------------ things to use in places

  /** Using a thing in a place: each does something of its own. */
  private useThing(u: PlaceUse): void {
    const surf = this.surface!;
    switch (u.kind) {
      case 'scope':
        return this.openScope();
      case 'knock':
        // one knock at a time: wait for the snore to finish
        if (u.t > 0) return;
        if (surf.song?.awake) {
          // awake: it tosses you up, just because it can
          u.count++;
          u.t = 0;
          this.player.vy = 26;
          this.player.onGround = false;
          this.bean.squash(1.5);
          sfx.bounce();
          return;
        }
        if (surf.song && surf.song.wake >= 0) return;
        u.count++;
        u.t = u.count % 3 === 0 ? 7 : 3;
        u.stage = 0;
        sfx.knock();
        return;
      case 'sundisc': {
        u.count++;
        u.t = 45;
        u.stage = 0;
        sfx.sunDisc();
        const glass = surf.places.find((pl) => pl.def.id === 'glassfield');
        const msg = t(glass && this.state.places.includes('glassfield') ? 'sunDiscDone' : 'sunDiscHint');
        this.hud.toast(`☀️ ${msg}`, 5);
        say(msg);
        return;
      }
      case 'lander': {
        if (u.t > 0) return;
        u.count++;
        u.t = 2.4;
        u.stage = 0;
        sfx.sputter();
        const msg = t('landerHop');
        this.hud.toast(msg, 3.5);
        say(msg);
        return;
      }
    }
  }

  /** What the things in places are doing: the giant's snore, the sun disc's beam, the lander's hop. */
  private updateUses(dt: number): void {
    const surf = this.surface!;
    for (const u of surf.uses) {
      if (u.t <= 0) continue;
      u.t = Math.max(0, u.t - dt);
      if (u.kind === 'knock') {
        const eyeKnock = u.count % 3 === 0;
        const since = (eyeKnock ? 7 : 3) - u.t;
        const body = u.parts.body;
        // half a second after the knock: a huge snore, its body swelling, snow shaken off the block
        if (u.stage === 0 && since > 0.5) {
          u.stage = 1;
          sfx.snore();
          const eyeOpens = u.count % 3 === 0;
          const msg = t(eyeOpens ? 'giantEye' : 'giantSnore');
          this.hud.toast(eyeOpens ? `👁️ ${msg}` : `💤 ${msg}`, 3);
          say(msg);
          const pl = surf.places.find((x) => x.def.id === u.place);
          if (pl) {
            for (let k = 0; k < 40; k++) surf.fx.emit(surf.lift(pl.centre, 7.6, _v), _v2.copy(surf.up(pl.centre, _v3)).multiplyScalar(rand(1, 4)).add(_w.set(rand(-4, 4), rand(-1, 1), rand(-4, 4))), 0xffffff, 1.1, 1.6, { g: 3 });
          }
          u.parts.lid.getWorldPosition(_v);
          for (let k = 0; k < 14; k++) surf.fx.emit(_v, _v2.set(rand(-1.5, 1.5), rand(0.5, 2.5), rand(-1.5, 1.5)), 0xeaf6ff, 1.4, 1.4, { grow: 2.4, drag: 0.6 });
        }
        const k = since > 0.5 ? Math.sin(Math.PI * clamp((since - 0.5) / 2.5, 0, 1)) : 0;
        body.scale.set(3.4 * (1 + 0.08 * k), 2.5 * (1 + 0.12 * k), 2.8 * (1 + 0.08 * k));
        const open = eyeKnock && since > 1 && since < 6.6;
        const e = surf.song?.eye(open ? since - 1.2 : -1);
        if (e) this.songEvent(e);
        u.parts.eye.visible = open;
        u.parts.lid.visible = !open;
      } else if (u.kind === 'sundisc') {
        const since = 45 - u.t;
        const mover = surf.movers.find((m) => m.o === u.parts.disc);
        // the disc spins up, slows again, and its light shines out over the sand
        if (mover) mover.amp = 0.3 + 8 * Math.max(0, 1 - since / 2.5);
        if (u.stage === 0 && since > 1.2) {
          u.stage = 1;
          this.sunBeam(u, true);
          sfx.discover();
        }
        if (u.t <= 0) this.sunBeam(u, false);
        const beam = u.parts.beam as THREE.Mesh | undefined;
        if (beam) ((beam.material as THREE.MeshBasicMaterial).opacity = 0.6 * Math.min(1, u.t / 3) * (0.85 + Math.sin(this.time * 3) * 0.15));
      } else if (u.kind === 'lander') {
        const since = 2.4 - u.t;
        const pod = u.parts.pod;
        const pl = pod.userData.placed as Placed | undefined;
        if (!pl) continue;
        // a shake, a pop of smoke, a little hop, a clank, a wobble
        let h = 0;
        if (since < 0.6) h = Math.abs(Math.sin(since * 60)) * 0.05;
        else if (since < 1.5) h = Math.sin((Math.PI * (since - 0.6)) / 0.9) * 1.2;
        else h = Math.abs(Math.sin((since - 1.5) * 9)) * 0.18 * Math.max(0, 1 - (since - 1.5) / 0.9);
        pod.position.copy(pl.p0).addScaledVector(pl.up, h);
        u.parts.button.scale.setScalar(since < 0.3 ? 0.7 : 1);
        if (u.stage === 0 && since > 0.6) {
          u.stage = 1;
          sfx.pop();
          for (let k = 0; k < 26; k++) surf.fx.emit(_v.copy(pl.p0).addScaledVector(pl.up, 0.4), _v2.set(rand(-4, 4), rand(0, 2), rand(-4, 4)), k % 3 ? 0xd8d4ee : 0xffb347, 1.4, 1.2, { grow: 2.2, drag: 1.2 });
        }
        if (u.stage === 1 && since > 1.5) {
          u.stage = 2;
          sfx.land();
          for (let k = 0; k < 16; k++) surf.fx.emit(_v.copy(pl.p0).addScaledVector(pl.up, 0.2), _v2.set(rand(-3, 3), rand(0.5, 1.5), rand(-3, 3)), 0xc9b8f0, 1.2, 0.9, { grow: 1.6, drag: 1.4 });
        }
        if (u.t <= 0) pod.position.copy(pl.p0);
      }
    }
  }

  /** The sun disc's light: a golden beam from the disc out along the way to the Glass Field. */
  private sunBeam(u: PlaceUse, on: boolean): void {
    const surf = this.surface!;
    let beam = u.parts.beam as THREE.Mesh | undefined;
    if (!on) {
      if (beam) beam.visible = false;
      return;
    }
    const glass = surf.places.find((pl) => pl.def.id === 'glassfield');
    if (!glass) return;
    if (!beam) {
      beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 3.2, 1, 14, 1, true).translate(0, 0.5, 0),
        new THREE.MeshBasicMaterial({ color: 0xfff2a8, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      );
      beam.renderOrder = 3;
      surf.scene.add(beam);
      u.parts.beam = beam;
    }
    const g = surf.globe;
    const from = u.parts.disc.getWorldPosition(_v);
    const d0 = g.up(from, _v2);
    const way = g.towards(d0, g.up(glass.centre, _v3), _v3);
    // out towards it like a searchlight, rising so it shows over the stones and the hills
    const dir = _w.copy(way).multiplyScalar(Math.cos(0.35)).addScaledVector(d0, Math.sin(0.35)).normalize();
    beam.position.copy(from);
    beam.quaternion.setFromUnitVectors(UP, dir);
    beam.scale.set(1, 140, 1);
    beam.visible = true;
  }

  // ================================================================== scenes to watch, and the end

  /** The feast: seconds since the lantern was lit, and the captions still to come. */
  private feast: { t: number; next: number } | null = null;
  private watching = false;
  /** The player looked away from the giant waking (it goes on). */
  private lookedAway = false;

  /** A scene the camera shows by itself (the giant waking, the feast). True while it does. */
  private watch(dt: number): boolean {
    const surf = this.surface!;
    let on = false;
    const skip = this.hit('use') || this.hit('jump');
    if (this.feast) {
      on = true;
      this.stepFeast(dt);
      surf.party!.view(this.feast.t, _v, _v2);
      const g = surf.heightUnder(_v) + 1.5;
      if (surf.alt(_v) < g) surf.globe.setAlt(_v, g);
      if (skip && this.feast.t > 2.5 && this.feast.t < FEAST) this.feast.t = FEAST;
    } else if (surf.song && !this.lookedAway && surf.song.shot(_v, _v2)) {
      on = true;
      if (skip && surf.song.wakeTime > 2.5) this.lookedAway = true;
    }
    if (on !== this.watching) {
      this.watching = on;
      if (!on && surf.song?.awake) {
        // back in your own boots, looking up at the new moon
        this.footYaw = this.yawTo(surf.moonDir(_v).multiplyScalar(40).add(this.player.pos));
        this.footPitch = -0.1;
      }
      $('hud').classList.toggle('watching', on);
      if (on) {
        this.hud.prompt(null);
        this.hud.scanRing(this.camera, null);
        this.beam.visible = false;
        this.fadeBean(1);
      }
    }
    if (!on) return false;
    this.camera.position.copy(_v);
    this.camera.up.copy(this.frameUp);
    this.camera.lookAt(_v2);
    const t0 = this.feast ? this.feast.t : surf.song!.wakeTime;
    this.hud.prompt(t0 > 2.5 && !this.overlay ? `${keyCap('E', 'X', this.input.device)}${t('feastSkip')}` : null);
    this.safe = Math.max(this.safe, 0.5);
    this.noise = 0;
    const p = this.player;
    p.vx = p.vz = p.vy = 0;
    surf.globe.setAlt(p.pos, surf.groundAtP(p.pos, surf.alt(p.pos)));
    this.bean.group.position.copy(p.pos);
    this.bean.wave = !!this.feast;
    this.bean.update(dt, 0, true, 0, false);
    return true;
  }

  /** Every quest is done: the lantern stands by the pad. */
  private readyFeast(): void {
    this.surface?.addParty(false);
    this.state.target = 'pebble';
    this.hud.toast(`🏮 ${t('feastReady')}`, 5);
    say(t('feastReady'));
    this.save();
  }

  private startFeast(): void {
    const surf = this.surface!;
    const party = surf.party!;
    this.state.ended = true;
    this.save();
    this.feast = { t: 0, next: 0 };
    party.begin(this.state.finds);
    if (surf.pip) surf.pip.group.visible = false;
    this.player.pos.copy(party.stand);
    this.carryFrame(this.player.pos);
    this.footYaw = this.yawTo(party.pos);
    this.bean.face(Math.sin(this.footYaw), Math.cos(this.footYaw));
    sfx.medal();
  }

  private stepFeast(dt: number): void {
    const f = this.feast!;
    const surf = this.surface!;
    f.t += dt;
    surf.evening = Math.min(1, f.t / 4);
    surf.night = Math.min(surf.night, 1 - surf.evening);
    surf.party!.update(dt, this.time, f.t);
    if (surf.party!.bang) sfx.burst();
    const cap = captions(this.state)[f.next];
    if (cap && f.t >= cap.at && f.t < FEAST) {
      f.next++;
      const text = t(cap.key, cap.vars);
      this.hud.toast(text, 5.5);
      say(text);
    }
    if (f.t >= FEAST && this.overlay !== 'ending') this.showCard();
  }

  /** The last page: what you have done, and what is still out there. */
  private showCard(): void {
    const s = this.state;
    const n = QUESTS.pip.length + QUESTS.bolt.length;
    const rows: [string, string, number, number][] = [
      ['📜', 'endQuests', Math.min(n, s.npc.pip.i + s.npc.bolt.i), n],
      ['🔎', 'endFinds', s.finds.length, SPECIES.length],
      ['🔔', 'endStones', s.echoes.length, PLACES.length],
      ['⭐', 'endTrials', TRIALS.filter((d) => s.trials[d.id] !== undefined).length, TRIALS.length],
    ];
    $('e-title').textContent = `🏮 ${t('endTitle')}`;
    $('e-rows').innerHTML =
      rows.map(([icon, key, a, b]) => `<div class="${a >= b ? 'full' : ''}">${icon} ${t(key)}<b>${a}/${b}</b></div>`).join('') +
      `<div class="${s.song.done ? 'full' : ''}">🧊 ${t('endGiant')}<b>${s.song.done ? '🌙' : '💤'}</b></div>`;
    $('e-close').textContent = t('endPlay');
    this.hud.toast('', 0.01);
    this.hud.prompt(null);
    this.showOverlay('ending');
    say(t('endTitle'));
    sfx.quest();
  }

  /** Back to the game: the guests go home, the day comes back, the lantern stays lit. */
  private endFeast(): void {
    this.feast = null;
    const surf = this.surface;
    if (surf) {
      surf.party?.clear();
      if (surf.pip) surf.pip.group.visible = true;
    }
    this.bean.wave = false;
    this.closeOverlay();
  }

  /** Steps up to the Stargazer Dome's telescope: the view turns to the star system, starting on Dune. */
  private openScope(): void {
    const from = planetById('pebble').pos;
    this.scope = { i: 0, dir: this.sightAt(0, new THREE.Vector3()).sub(from).normalize(), fov: 55 };
    this.hud.prompt(null);
    this.hud.scanRing(this.camera, null);
    this.beam.visible = false;
    $('scope').classList.add('on');
    $('hud').classList.add('scoping');
    sfx.whoosh();
    this.scopeCaption();
  }

  private closeScope(silent = false): void {
    if (!this.scope) return;
    this.scope = null;
    $('scope').classList.remove('on');
    $('hud').classList.remove('scoping');
    if (!silent) sfx.click();
  }

  /** Where a sight is in the star system, and how much of the sky to show around it. */
  private sightAt(i: number, out: THREE.Vector3): THREE.Vector3 {
    const sight: Sight = SIGHTS[i];
    if (sight === 'comet') {
      // the head and the first part of its tail
      cometAt(this.space.comet.clock, out);
      return out.addScaledVector(_w.copy(out).normalize(), 380);
    }
    if (sight === 'stars') return out.copy(planetById('pebble').pos).addScaledVector(STARS_DIR, 6000);
    return out.copy(planetById(sight).pos);
  }

  private sightSize(i: number): number {
    const sight: Sight = SIGHTS[i];
    if (sight === 'comet') return 700;
    if (sight === 'stars') return 1500;
    const p = planetById(sight);
    return p.radius * (sight === 'dune' ? 2.1 : 1.5);
  }

  private scopeCaption(): void {
    const sc = this.scope;
    if (!sc) return;
    const s = this.state;
    const sight: Sight = SIGHTS[sc.i];
    if (sight === 'stars' && !s.song.seen.includes('stars')) this.songEvent({ kind: 'seen', clue: 'stars' });
    const key = sight === 'stars' ? (s.song.done ? 'scopeStarsAwake' : 'scopeStars') : sight === 'dune' ? (questActive(s, 'p3') && !s.probe ? 'scopeDuneProbe' : s.hyperdrive ? 'scopeDuneOpen' : 'scopeDune') : sight === 'bloom' ? 'scopeBloom' : 'scopeComet';
    const text = t(key);
    $('scope-cap').textContent = text;
    $('scope-dots').innerHTML = SIGHTS.map((_x, k) => `<i${k === sc.i ? ' class="on"' : ''}></i>`).join('');
    const dev = this.input.device;
    const turn = dev === 'gamepad' ? keyCap('', 'LS ↔', dev) : keyCap('A', '', dev) + keyCap('D', '', dev);
    $('scope-keys').innerHTML = `${turn}${t('scopeNext')} &nbsp; ${keyCap('E', 'X', dev)}${t('scopeBack')}`;
    say(text);
  }

  private updateScope(dt: number): void {
    const sc = this.scope!;
    const i = this.input;
    if (i.pressed('use') || i.pressed('jump')) return this.closeScope();
    i.readFoot(dt); // (uses up what the mouse moved)
    // A / D: one sight per press (the stick already flicks with menuLeft / menuRight)
    const step = i.pressed('menuLeft') || i.pressed('prev') ? -1 : i.pressed('menuRight') || i.pressed('next') ? 1 : 0;
    if (step) {
      sc.i = (sc.i + step + SIGHTS.length) % SIGHTS.length;
      sfx.click();
      this.scopeCaption();
    }
    // the view swings round to the sight and zooms in on it
    const from = planetById('pebble');
    const target = this.sightAt(sc.i, _v);
    sc.dir.lerp(_v2.copy(target).sub(from.pos).normalize(), dampFactor(3.5, dt)).normalize();
    const eye = _v3.copy(from.pos).addScaledVector(sc.dir, from.radius * 1.15);
    const want = (2 * Math.atan(this.sightSize(sc.i) / target.distanceTo(eye)) * 180) / Math.PI;
    sc.fov += (want - sc.fov) * dampFactor(2.5, dt);
    const cam = this.scopeCam;
    cam.position.copy(eye);
    cam.up.copy(UP);
    cam.lookAt(_v2.copy(eye).add(sc.dir));
    cam.fov = sc.fov;
    cam.aspect = this.camera.aspect;
    cam.updateProjectionMatrix();
    this.hud.prompt(null);
  }

  private gather(n: ResourceNode, dt: number): void {
    const surf = this.surface!;
    const p = this.player;
    n.progress += dt / 1.1;
    const tp = surf.lift(n.group.position, 0.8, _v);
    const from = surf.lift(p.pos, 1.0, _v3);
    this.beam.up.copy(this.frameUp);
    this.beam.position.copy(from);
    this.beam.lookAt(tp);
    this.beam.scale.set(2, 2, from.distanceTo(tp));
    this.beam.visible = true;
    this.faceTo(tp);
    n.group.position.addScaledVector(this.wv(1, 0, 0, _v2), Math.sin(this.time * 60) * 0.01);
    if (Math.random() < dt * 20) {
      surf.fx.emit(tp, _v2.set(rand(-3, 3), rand(1, 4), rand(-3, 3)), n.kind === 'fruit' ? 0xffb347 : n.kind === 'ice' ? 0xbfefff : 0xff8fd8, 0.9, 0.6, { g: 10 });
      sfx.mine();
    }
    if (n.progress >= 1) {
      n.done = true;
      n.group.visible = false;
      const st = this.state;
      st.inv[n.kind] += n.amount;
      if (!st.got.includes(n.uid)) st.got.push(n.uid);
      sfx.pickup();
      this.hud.toast(t('gotItem', { n: n.amount, x: `${RES_ICON[n.kind]} ${t(n.kind)}` }), 1.6);
      this.hud.inventory(st, n.kind);
      for (let k = 0; k < 16; k++) surf.fx.emit(tp, _v2.set(rand(-4, 4), rand(2, 7), rand(-4, 4)), 0xffe47a, 1.2, 0.8, { g: 12 });
      this.hud.tracker(st);
      this.save();
    }
  }

  private talk(npc: NpcId): void {
    const s = this.state;
    const st = s.npc[npc];
    const q = currentQuest(s, npc);
    const name = couch?.name || (getLang() === 'no' ? 'venn' : 'friend');
    const close = { label: t('ok'), action: () => this.closeOverlay() };
    this.hud.prompt(null);
    this.hud.scanRing(this.camera, null);
    if (!q) return this.dialog(t(`${npc}AllDone`), '', [close], npc);
    if (!st.acc) {
      const hello = st.i === 0 ? t(`${npc}Hello`, { name }) + ' ' : '';
      const blocked = q.blocked?.(s);
      if (blocked) return this.dialog(hello + t(blocked), '', [close], npc);
      this.dialog(
        hello + t(q.offer),
        `🎁 ${t('reward')}: <b>${t(q.reward)}</b>`,
        [
          {
            label: t('ok'),
            action: () => {
              st.acc = true;
              this.npcReady[npc] = questReady(s, npc);
              s.target = q.planet;
              this.hud.tracker(s);
              this.closeOverlay();
              this.hud.toast(t('questNew'));
              sfx.quest();
              this.syncTales();
              this.save();
            },
          },
        ],
        npc,
      );
      return;
    }
    if (questReady(s, npc)) {
      this.dialog(
        t(thanksOf(s, q)),
        `🎁 <b>${t(q.reward)}</b>`,
        [
          {
            label: t('yay'),
            action: () => {
              handIn(s, q);
              st.i += 1;
              st.acc = false;
              this.syncTales();
              this.npcReady[npc] = false;
              sfx.quest();
              this.applyGear();
              this.hud.inventory(s);
              this.hud.tracker(s);
              this.save();
              if (s.jetpack && q.id === 'p1') this.hud.toast(t('jetpackHint'), 4);
              // straight on to the next job
              const next = currentQuest(s, npc);
              if (next) this.talk(npc);
              else {
                this.closeOverlay();
                if (allDone(s) && !s.ended) this.readyFeast();
              }
            },
          },
        ],
        npc,
      );
      return;
    }
    const objs = objectivesOf(s, q).map((o) => `${o.icon} ${t(o.label)} ${o.need > 1 ? `${o.have}/${o.need}` : ''}${o.have >= o.need ? ' ✓' : ''}`).join('<br>');
    const eng = this.tales.engine;
    if (npc === 'bolt' && q.id === 'b1' && eng && !eng.home) {
      // stuck somewhere? he can wind it back to where it lay
      const wind = {
        label: `↩ ${t('engineWind')}`,
        action: () => {
          eng.reset();
          sfx.whoosh();
          this.closeOverlay();
        },
      };
      return this.dialog(t('boltBusy1'), objs, [close, wind], npc);
    }
    const hint = q.id === 'p1' ? 'pipBusy1' : q.id === 'b4' ? 'boltBusy4' : q.id === 'p4' ? 'pipBusy4' : `${npc}Busy`;
    this.dialog(t(s.tale.old.includes(q.id) ? `${npc}Busy` : hint), objs, [close], npc);
  }

  private checkQuest(): void {
    for (const npc of Object.keys(QUESTS) as NpcId[]) {
      const ready = questReady(this.state, npc);
      if (ready && !this.npcReady[npc]) {
        const msg = npc === 'pip' ? t('questComplete') : t('questCompleteBolt');
        this.hud.toast(msg, 3.5);
        say(msg);
        sfx.quest();
        this.state.target = NPC_HOME[npc];
      }
      this.npcReady[npc] = ready;
    }
  }

  // ================================================================== HUD

  /** What the player should do right now, told in the middle of the screen (set anew every step). */
  private cue: Cue | null = null;

  private updateHud(): void {
    if (this.mode === 'title') return;
    this.hud.cue(this.overlay || this.fade ? null : this.cue);
    this.cue = null;
    const s = this.state;
    const dev = this.input.device;
    const k = (kb: string, pad: string) => keyCap(kb, pad, dev);
    const markers: Marker[] = [];
    const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0');
    this.hud.tracker(s);
    this.hud.inventory(s);
    if (this.race.running) this.hud.race(`⏱ ${this.race.time.toFixed(1)} s<small>${t('raceRing', { n: this.race.next, m: this.race.count })} · 🥇 ${RACE_MEDALS[0]} s</small>`);
    else this.hud.race(this.surface?.lap.text(s.laps[this.surface.def.id]) ?? this.surface?.trials.now?.text() ?? (this.raceMsg > 0 ? this.lastRace : null));
    if (this.mode === 'space' || this.mode === 'air') {
      const ship = this.ship;
      const target = planetById(s.target);
      let alt: number | null = null;
      let tgt = `🎯 ${t(target.id)}`;
      if (this.mode === 'space') {
        const camUp = _v3.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
        if (!this.space.comet.riding) for (const p of PLANETS) {
          const d = ship.pos.distanceTo(p.pos) - p.radius;
          markers.push({
            // above the planet's disc rather than on top of it
            pos: p.pos.clone().addScaledVector(camUp, p.radius * 1.3),
            label: t(p.id),
            sub: p.locked && !s.hyperdrive ? `🔒 ${(d / 1000).toFixed(1)} km` : `${(d / 1000).toFixed(1)} km`,
            color: css(p.atmosphere),
            target: p.id === s.target,
          });
        }
        tgt += ` · ${((ship.pos.distanceTo(target.pos) - target.radius) / 1000).toFixed(1)} km`;
        // the comet, when it comes by
        const comet = this.space.comet;
        const cd = comet.group.position.distanceTo(ship.pos);
        if (!comet.riding && !this.race.running && cd < 3200) markers.push({ pos: comet.world(_v.set(0, 0, START), new THREE.Vector3()).addScaledVector(camUp, 90), label: `☄️ ${t('comet')}`, sub: `${(cd / 1000).toFixed(1)} km`, color: '#9ff6ff' });
        // the ring race: the next ring, or the start ring when you are near Pebble
        const r = this.race;
        const ring = r.rings[r.running ? r.next : 0];
        const d = ring.pos.distanceTo(ship.pos);
        if (!comet.riding && (r.running || d < 1400 || questActive(s, 'b3'))) {
          markers.push({ pos: ring.pos.clone().add(_v.set(0, RING_R + 8, 0)), label: r.running ? `${r.next + 1}/${r.count}` : `🏁 ${t('race')}`, sub: `${Math.round(d)} m`, color: '#ffd23f', target: r.running });
        }
      } else {
        const surf = this.surface!;
        alt = surf.alt(ship.pos) - surf.heightUnder(ship.pos);
        // (not while the clock runs through the seven rings: only the next ring counts then)
        if (!surf.trials.arches?.running) markers.push({ pos: this.padPoint(0, 0, PAD_TOP + 2), label: '🛬', sub: t('landHere'), color: '#ffd23f', target: s.target === surf.def.id });
        if (surf.probe && !surf.probe.taken && this.probeKnown()) markers.push({ pos: surf.lift(surf.probe.group.position, 2), label: '📡', sub: t('probe'), color: '#ff5d73' });
        for (const m of this.trialMarks()) markers.push(m);
        this.hud.status(this.lander ? `${this.lander.good ? '' : '!'}⬇ ${Math.max(0, this.lander.down).toFixed(1)}   ↔ ${this.lander.side.toFixed(1)} m/s` : this.dents > 0 ? `!💥 ${this.dents}/3` : null);
        if (s.target !== surf.def.id) tgt = `▲ ${t('flyUp')}`;
      }
      this.hud.flight(true, ship.speed / ship.params.boostSpeed, this.lander ? this.lander.fuel : ship.energy / ship.params.energy, alt, tgt, this.autopilot);
      this.hud.jet(false);
      this.hud.reticle(false);
      const rows: [string, string][] =
        dev === 'gamepad'
          ? [
              [k('', 'LS ↕'), t('cThrottle')],
              [k('', 'RS'), t('cSteer')],
              [k('', 'LS ↔'), t('cRoll')],
              [k('', 'A'), t('cBoost')],
              [k('', 'LT'), t('cSlide')],
              [k('', 'Y'), t('cTarget')],
              [k('', 'B'), t('cAuto')],
            ]
          : [
              [k('W', '') + k('S', ''), t('cThrottle')],
              [k('↑↓←→', ''), t('cSteer')],
              [k('Q', '') + k('E', ''), t('cRoll')],
              [k('A', '') + k('D', ''), t('cStrafe')],
              [k('Shift', ''), t('cBoost')],
              [k('Space', ''), t('cSlide')],
              [k('Tab', ''), t('cTarget')],
              [k('Z', ''), t('cAuto')],
            ];
      if (this.mode === 'air') rows.push([k('L', 'X'), t('cLand')]);
      if (this.mode === 'space' && s.hyperdrive) rows.push([k('H', 'RB'), t('cHyper')]);
      if (this.space.comet.riding) {
        rows.length = 0;
        rows.push([dev === 'gamepad' ? k('', 'RS') : k('↑↓←→', ''), t('cometSide')]);
        if (!this.space.comet.aboard) rows.push([dev === 'gamepad' ? k('', 'LS ↕') : k('W', '') + k('S', ''), t('cometClimb')], [dev === 'gamepad' ? k('', 'A') : k('Shift', ''), t('cBoost')]);
        rows.push([dev === 'gamepad' ? k('', 'LT') : k('Space', ''), t('cometLet')]);
      }
      rows.push([k('J', 'View'), t('cLog')], [k('Esc', 'Start'), t('cPause')]);
      if (this.lander) {
        rows.length = 0;
        rows.push([dev === 'gamepad' ? k('', 'A') : k('Shift', ''), t('perchUp')], [dev === 'gamepad' ? k('', 'RS') : k('↑↓←→', ''), t('perchSide')]);
      }
      this.hud.controls(rows);
      // On the way to a planet you have not been to yet (or off the planet you want), point at
      // the autopilot; over the planet you want, at landing.
      const elsewhere = this.mode === 'space' || s.target !== this.surface?.def.id;
      const autoHint = !this.autopilot && !this.autoLand && !this.race.running && elsewhere && (this.mode === 'air' || !s.visited.includes(s.target));
      if (this.lander) this.hud.prompt(this.lander.waiting ? `${dev === 'gamepad' ? k('', 'A') : k('Shift', '')}${t('perchUp')}` : null, true);
      else if (this.mode === 'air' && !this.autoLand && this.takeoff <= 0 && this.overPerch()) this.hud.prompt(`${k('L', 'X')}${t('perchLand')} 🛬`, true);
      else if (this.mode === 'space' && (this.space.comet.riding || this.river.inside)) this.hud.prompt(null);
      else if (autoHint) this.hud.prompt(`${k('Z', 'B')}${t('autoTo', { p: t(s.target) })}`, true);
      else if (this.mode === 'space') this.hud.prompt(null);
      else if (this.surface?.trials.arches?.running) this.hud.prompt(null); // it would hide the next ring
      else if (!this.autoLand && this.takeoff <= 0 && alt !== null && alt < 70) this.hud.prompt(`${k('L', 'X')}${t('cLand')}`, true);
      else this.hud.prompt(null);
      this.hud.scanRing(this.camera, null);
    } else if (this.mode === 'foot') {
      const surf = this.surface!;
      this.hud.flight(false);
      this.hud.reticle(false);
      const pp = this.player.pos;
      const lift = (o: THREE.Vector3, k: number) => surf.lift(o, k);
      if (this.ship.pos.distanceTo(pp) > 14) markers.push({ pos: lift(this.ship.pos, 3), label: '🚀', color: '#ff5d73' });
      for (const n of surf.npcs) {
        const q = currentQuest(s, n.id);
        if (n.pos.distanceTo(pp) > 6) markers.push({ pos: lift(n.pos, 3.2), label: t(`${n.id}Name`), sub: '💬', color: n.id === 'pip' ? '#ff8c42' : '#3ddc97', target: !!q && (!s.npc[n.id].acc || questReady(s, n.id)) && !q.blocked?.(s) });
      }
      const lamp = surf.party?.pos.distanceTo(pp) ?? 0;
      if (surf.party && allDone(s) && lamp > 6 && (!s.ended || lamp < 60)) markers.push({ pos: lift(surf.party!.pos, 6), label: '🏮', color: '#ffb347', target: !s.ended });
      markers.push(...this.trialMarks(), ...this.lapMarks(), ...this.visitMarks());
      if (!s.board && surf.boardStand && surf.boardStand.pos.distanceTo(pp) > 5) markers.push({ pos: lift(surf.boardStand.pos, 2.6), label: '🛹', color: '#ff5d73' });
      if (surf.bench && surf.bench.distanceTo(pp) > 5 && surf.bench.distanceTo(pp) < 40) markers.push({ pos: lift(surf.bench, 2.6), label: '🔧', color: '#ffc93c' });
      const T = this.tales;
      if (T.tass && surf.def.id === 'bloom' && !s.tale.aboard) {
        const d = surf.ground(T.tass.pos, pp);
        if (d > 9) markers.push({ pos: lift(T.tass.pos, 2.4), label: '🐾', sub: `${Math.round(d)} m`, color: '#ff8c42', target: s.tale.fed >= 3 || s.inv.fruit > 0 });
      }
      if (T.engine && !T.engine.home) {
        const d = surf.ground(T.engine.pos, pp);
        if (d > 7) markers.push({ pos: lift(T.engine.pos, 2.4), label: '🔩', sub: `${Math.round(d)} m`, color: '#3ddc97', target: true });
        else markers.push({ pos: lift(T.engine.goal, 5), label: '🏠', sub: `${Math.round(T.engine.left)} m`, color: '#3ddc97', target: true });
      }
      if (T.walk?.on && T.walk.left > 0) {
        const at = T.walk.lead(pp);
        const d = surf.ground(at, pp);
        const sad = T.walk.flame > 0 && T.walk.guests.some((x) => x.state !== 'home' && x.state !== 'with');
        if (d > 4) markers.push({ pos: lift(at, 3.6), label: T.walk.flame > 0 && sad ? '👣' : '🏮', sub: `${Math.round(d)} m`, color: '#ffb347', target: true });
      }
      for (const g of surf.gears) {
        const at = g.taken ? null : (T.heaps?.mark(g.idx, pp) ?? null);
        if (at) markers.push({ pos: lift(at, g.buried ? 3.6 : 2.2), label: '⚙️', sub: `${Math.round(at.distanceTo(pp))} m`, color: '#ffd23f', target: true });
      }
      const pd = surf.up(pp);
      if (questActive(s, 'b2')) {
        // the three nearest geysers without a sensor
        surf.geysers
          .map((g, gi) => ({ g, gi, d: surf.globe.arc(g.d, pd) }))
          .filter((x) => !s.sensors.includes(x.gi))
          .sort((a, b) => a.d - b.d)
          .slice(0, 3)
          .forEach(({ g, d }) => markers.push({ pos: lift(g.pos, 2.5), label: '📍', sub: `${Math.round(d)} m`, color: '#3ddc97' }));
      }
      // places: the two nearest not yet found, and echo stones not yet heard nearby
      surf.places
        .filter((pl) => !s.places.includes(pl.def.id))
        .map((pl) => ({ pl, d: surf.placeDist(pl, pp) }))
        .filter((x) => x.d < 140)
        .sort((a, b) => a.d - b.d)
        .slice(0, 2)
        .forEach(({ pl, d }) => markers.push({ pos: lift(pl.centre, 6), label: '❔', sub: `${Math.round(d)} m`, color: '#bff6ff' }));
      for (const pl of surf.places) {
        if (!s.places.includes(pl.def.id) || s.echoes.includes(pl.def.id)) continue;
        const d = pl.stonePos.distanceTo(pp);
        if (d > 4 && d < 60) markers.push({ pos: lift(pl.stonePos, 2.8), label: '🔔', sub: `${Math.round(d)} m`, color: '#7ff6ff' });
      }
      if (surf.probe && !surf.probe.taken && this.probeKnown()) markers.push({ pos: lift(surf.probe.group.position, 2), label: '📡', sub: `${Math.round(surf.probe.group.position.distanceTo(pp))} m`, color: '#ff5d73', target: true });
      // while the sun disc shines, the way to the Glass Field
      const disc = surf.uses.find((u) => u.kind === 'sundisc' && u.stage > 0 && u.t > 0);
      const glass = disc && surf.places.find((pl) => pl.def.id === 'glassfield');
      if (glass) markers.push({ pos: lift(glass.centre, 6), label: '🔮', sub: `${Math.round(surf.placeDist(glass, pp))} m`, color: '#ffd23f', target: true });
      // through the telescope, or watching a scene: nothing on the ground is pointed at
      if (this.scope || this.watching) markers.length = 0;
      const rows: [string, string][] =
        dev === 'gamepad'
          ? [
              [k('', 'LS'), t('cMove')],
              [k('', 'RS'), t('cLook')],
              [k('', 'A'), s.jetpack ? t('cJet') : t('cJump')],
              [k('', 'X'), t('cUse')],
              [k('', 'RT'), t('cScan')],
              [k('', 'Y'), t('cLog')],
              [k('', 'Start'), t('cPause')],
            ]
          : [
              [k('W', '') + k('A', '') + k('S', '') + k('D', ''), t('cMove')],
              [k('←→↑↓', ''), t('cLook')],
              [k('Space', ''), s.jetpack ? t('cJet') : t('cJump')],
              [k('Shift', ''), t('cRun')],
              [k('E', ''), t('cUse')],
              [k('F', ''), t('cScan')],
              [k('J', ''), t('cLog')],
              [k('Esc', ''), t('cPause')],
            ];
      this.boardRows(rows, k);
      this.hud.controls(rows);
    }
    if (this.surface) this.overHorizon(markers);
    this.lastMarkers = markers;
    this.hud.markers(this.camera, this.overlay ? [] : markers);
  }

  /** Markers for the star trials: the star while the clock runs, else the start of one close by. */
  private trialMarks(): Marker[] {
    const surf = this.surface!;
    const foot = this.mode === 'foot';
    const me = foot ? this.player.pos : this.ship.pos;
    const out: Marker[] = [];
    for (const tr of surf.trials.list) {
      const flying = tr.def.id === 'arches' || tr.def.id === 'perch';
      if (flying === foot) continue;
      const at = tr.mark();
      const d = at.distanceTo(me);
      if (this.lander || (tr.running ? d < 2.5 : d < 5 || d > (flying ? 150 : 34))) continue;
      const best = this.state.trials[tr.def.id];
      out.push({ pos: at.clone(), label: tr.running ? '⭐' : tr.def.icon, sub: tr.running ? `${Math.round(d)} m` : best === undefined ? '☆' : best <= tr.def.par ? '🌟' : '⭐', color: '#ffd23f', target: tr.running });
    }
    return out;
  }

  private lastMarkers: Marker[] = [];

  /**
   * A marker whose thing is round the far side of the planet would be drawn on the ground in
   * front of you, as if it were under your feet. Those are shown faintly on the horizon instead,
   * in the direction to walk, marked as being over it.
   */
  private overHorizon(markers: Marker[]): void {
    const g = this.surface!.globe;
    const cam = this.camera.position;
    const C = g.c;
    const cd = cam.distanceTo(C);
    // the planet as a ball just under its base radius: a hill may still hide a marker, as any
    // landmark can, but the planet itself never sits between you and one that is drawn
    const R = Math.min(g.r - 1, cd - 1);
    const cu = g.up(cam, _v3);
    for (const m of markers) {
      // closest approach of the line of sight (camera to marker) to the planet's centre
      const d = _v.subVectors(m.pos, cam);
      const k = clamp(_v2.subVectors(C, cam).dot(d) / Math.max(d.lengthSq(), 1e-9), 0, 1);
      if (_v2.copy(cam).addScaledVector(d, k).distanceTo(C) >= R) continue;
      m.over = true;
      m.at = m.pos;
      // on the horizon you see from the camera, the way to the marker's thing
      const th = Math.acos(clamp(g.r / cd, -1, 1));
      const tw = g.towards(cu, g.up(m.pos, _w), _w);
      m.pos = new THREE.Vector3().copy(cu).multiplyScalar(Math.cos(th)).addScaledVector(tw, Math.sin(th)).multiplyScalar(g.r + 2).add(C);
    }
  }

  // ================================================================== test hooks

  /** A world point as [x, height, z] round the pad on a planet, or as is in space. */
  private mapPos(p: THREE.Vector3): number[] {
    return this.surface ? this.surface.globe.toMap(p, _v).toArray() : p.toArray();
  }

  /** Test setup: stands the astronaut `dist` metres from world point q (on the side they are on), on the ground at or below height a. */
  private standNear(q: THREE.Vector3, dist: number, a: number): void {
    const surf = this.surface!;
    const g = surf.globe;
    const qd = g.up(q, _v3);
    const t = g.towards(qd, g.up(this.player.pos, _v2), _v2);
    const p = this.player.pos.copy(g.c).addScaledVector(g.step(qd, t, dist, _v), g.r + a);
    g.setAlt(p, surf.groundAtP(p, a));
    this.player.vx = this.player.vz = this.player.vy = 0;
    this.carryFrame(p);
  }

  private testApi(): Record<string, unknown> {
    return {
      info: () => ({
        t: this.simTime,
        mode: this.mode,
        overlay: this.overlay,
        where: this.surface?.def.id ?? 'space',
        // on a planet: map coordinates round the pad (x, height, z); in space: world
        pos: this.mapPos(this.mode === 'foot' ? this.player.pos : this.ship.pos).map((x) => Math.round(x)),
        inv: { ...this.state.inv },
        finds: [...this.state.finds],
        quest: this.state.npc.pip.i,
        accepted: this.state.npc.pip.acc,
        ready: questReady(this.state),
        bolt: { ...this.state.npc.bolt, ready: questReady(this.state, 'bolt') },
        py: this.surface ? this.surface.alt(this.player.pos) : this.player.pos.y,
        biome: this.surface ? (this.inCave ? 'cave' : this.surface.biomeUnder(this.mode === 'foot' ? this.player.pos : this.ship.pos)) : null,
        inCave: this.inCave,
        swim: this.swimming,
        lands: [...this.state.lands],
        air: Math.round(this.air * 100) / 100,
        storm: this.surface?.storm ? { phase: this.surface.storm.phase, amount: Math.round(this.surface.storm.amount * 100) / 100, sheltered: this.surface.sheltered(this.player.pos), fogFar: Math.round((this.surface.scene.fog as THREE.Fog).far) } : null,
        upgrades: [...this.state.upgrades],
        plans: [...this.state.plans],
        paint: this.state.paint,
        hat: this.state.hat,
        sensors: [...this.state.sensors],
        gears: [...this.state.gears],
        got: this.state.got.length,
        raceBest: this.state.raceBest,
        race: { running: this.race.running, next: this.race.next, time: Math.round(this.race.time * 10) / 10 },
        energy: Math.round(this.ship.params.energy),
        slippery: !!this.surface?.slippery(this.player.pos),
        nodes: this.surface?.resources.length ?? 0,
        overlayVisible: OVERLAYS.filter((o) => $(o).classList.contains('visible')),
        autopilot: this.autopilot,
        autoLand: !!this.autoLand,
        throttle: Math.round(this.ship.controls.throttle * 100) / 100,
        toast: this.hud.toastText(),
        fading: !!this.fade,
        landed: this.ship.landed,
        target: this.state.target,
        jetpack: this.state.jetpack,
        hyperdrive: this.state.hyperdrive,
        /** The current quest's objectives per helper (label key, count, need). */
        objectives: Object.fromEntries((Object.keys(QUESTS) as NpcId[]).map((n) => {
          const q = currentQuest(this.state, n);
          return [n, q ? objectivesOf(this.state, q).map((o) => ({ label: o.label, have: o.have, need: o.need })) : []];
        })),
        credit: { ...this.state.credit },
        scope: this.scope ? SIGHTS[this.scope.i] : null,
      }),
      /** The things to use here: which place, what kind, how often used, and whether busy. */
      uses: () =>
        this.surface?.uses.map((u) => ({
          place: u.place,
          kind: u.kind,
          count: u.count,
          busy: u.t > 0,
          stage: u.stage,
          // the lander's height over where it stands; the giant's eye; the sun beam
          lift: u.kind === 'lander' ? Math.round(this.surface!.alt(u.parts.pod.position) * 100 - this.surface!.alt((u.parts.pod.userData.placed as Placed).p0) * 100) / 100 : 0,
          eye: u.kind === 'knock' ? u.parts.eye.visible : false,
          beam: !!u.parts.beam?.visible,
          // where the sun beam starts and a point 40 m along it (map x, height, z)
          beamFrom: u.parts.beam?.visible ? this.mapPos(u.parts.beam.position).map(Math.round) : null,
          beamAt: u.parts.beam?.visible ? this.mapPos(_v.set(0, 40 / u.parts.beam.scale.y, 0).applyMatrix4(u.parts.beam.matrixWorld)).map(Math.round) : null,
        })) ?? [],
      /** The telescope's view: the sight, its field of view and how far off the sight is from the middle (degrees). */
      scopeView: () => {
        const sc = this.scope;
        if (!sc) return null;
        const target = this.sightAt(sc.i, new THREE.Vector3());
        const dir = target.sub(this.scopeCam.position).normalize();
        const off = (Math.acos(clamp(dir.dot(this.scopeCam.getWorldDirection(new THREE.Vector3())), -1, 1)) * 180) / Math.PI;
        return { sight: SIGHTS[sc.i], fov: Math.round(sc.fov * 10) / 10, off: Math.round(off * 10) / 10, caption: $('scope-cap').textContent };
      },
      /** Puts the astronaut next to a thing of the given kind, facing it. */
      goNear: (what: string, high = false) => {
        const surf = this.surface;
        if (!surf || this.mode !== 'foot') return false;
        let pos: THREE.Vector3 | null = null;
        let dist = 3;
        const npc = surf.npcs.find((n) => n.id === what);
        if (npc) pos = npc.pos;
        else if (what === 'bench') pos = surf.bench;
        else if (what === 'lantern') {
          pos = surf.party?.pos ?? null;
          dist = 2;
        }
        else if (what === 'gear') {
          pos = surf.gears.find((g) => !g.taken)?.group.position ?? null;
          dist = 1.6;
        }
        else if (what === 'geyser') {
          const g = surf.geysers.find((_g, gi) => !this.state.sensors.includes(gi));
          pos = g ? g.pos : null;
          dist = 1.2;
        } else if (what === 'ice-patch') {
          const ip = surf.icePatches[0];
          pos = ip ? surf.globe.toWorld(surf.globe.pad, ip.x, surf.globe.heightAt(ip.d), ip.z) : null;
          // at the patch's edge, facing across it, so a walk forward stays on the ice
          dist = ip ? ip.r * 0.8 : 0.5;
        } else if (what === 'ship') {
          pos = this.ship.pos.clone();
          dist = 3.6;
        } else if (what === 'probe') {
          // (up on the stilt-walker's back)
          const it = surf.strider;
          if (!it || !surf.probe) return false;
          this.player.pos.copy(it.top());
          this.player.vx = this.player.vz = this.player.vy = 0;
          this.player.onGround = this.aboard = true;
          this.carryFrame(this.player.pos);
          return true;
        }
        else if (what.startsWith('use:')) {
          // stand on the spot for a place's usable thing, facing the place
          const u = surf.uses.find((x) => x.place === what.slice(4));
          const pl = surf.places.find((x) => x.def.id === what.slice(4));
          if (!u || !pl) return false;
          this.standNear(u.pos, 0.3, 500);
          this.footYaw = this.yawTo(pl.centre);
          this.footPitch = 0.25;
          this.snapFootCamera(7, 3);
          return true;
        } else if (what.startsWith('place:')) {
          const pl = surf.places.find((x) => x.def.id === what.slice(6));
          pos = pl ? pl.stonePos.clone() : null;
          dist = 1.8;
        }
        else if (SPECIES.some((x) => x.id === what)) {
          const c = surf.scannables.find((x) => x.species === what);
          pos = c ? c.obj.position.clone() : null;
          dist = 5;
          if (c && pos && surf.creatures.find((x) => x.uid === c.uid)?.cave) {
            // cave creatures: stand on the cave floor near it, not on the hill above
            this.standNear(pos, 2.2, surf.alt(pos) + 1);
            this.inCave = surf.inCave(this.player.pos);
            this.footYaw = this.yawTo(pos);
            this.footPitch = 0.2;
            this.snapFootCamera(5, 2);
            return true;
          }
        } else {
          const n = surf.resources.find((r) => !r.done && r.kind === (what as ResourceId) && (surf.alt(r.group.position) - surf.heightUnder(r.group.position) < 1) !== high);
          pos = n ? n.group.position : null;
          dist = 1.8;
        }
        if (!pos) return false;
        this.standNear(pos, dist, 500);
        this.footYaw = this.yawTo(pos);
        this.footPitch = 0.2;
        this.snapFootCamera(7, 3);
        return true;
      },
      places: () => ({
        here: this.surface?.places.map((p) => p.def.id) ?? [],
        seen: [...this.state.places],
        heard: [...this.state.echoes],
        warm: this.surface?.airSpots.length ?? 0,
        pads: this.surface?.bouncePads.map((b) => {
          const m = this.surface!.globe.toMap(_v.copy(b.d).multiplyScalar(this.surface!.globe.r).add(this.surface!.globe.c));
          return { x: m.x, z: m.z, top: b.top };
        }) ?? [],
        paints: [...this.state.paints],
        centres: this.surface?.places.map((p) => ({ id: p.def.id, x: p.def.x, z: p.def.z, high: !!p.def.high })) ?? [],
      }),
      /** Puts the astronaut at (x, z) on the ground. */
      goTo: (x: number, z: number, lookX?: number, lookZ?: number) => {
        const surf = this.surface;
        if (!surf || this.mode !== 'foot') return false;
        const p = this.padPoint(x, z, 500, this.player.pos);
        surf.globe.setAlt(p, surf.groundAtP(p, surf.inCave(p, surf.alt(p) + 0.5) ? surf.alt(p) + 0.5 : 500));
        this.player.vx = this.player.vz = this.player.vy = 0;
        this.carryFrame(p);
        if (lookX !== undefined && lookZ !== undefined) {
          this.footYaw = this.yawTo(this.padPoint(lookX, lookZ));
          this.footPitch = 0.15;
          this.snapFootCamera(7, 3);
        }
        return true;
      },
      /** Puts the astronaut (dx, dz) metres from a place's centre, laid out the way the place is (its own frame). */
      goPlace: (id: string, dx: number, dz: number) => {
        const surf = this.surface;
        const pl = surf?.places.find((x) => x.def.id === id);
        if (!surf || !pl || this.mode !== 'foot') return false;
        const g = surf.globe;
        const p = g.toWorld(g.frameAt(g.pad, pl.def.x, pl.def.z), pl.def.x + dx, 500, pl.def.z + dz, this.player.pos);
        g.setAlt(p, surf.groundAtP(p, 500));
        this.player.vx = this.player.vz = this.player.vy = 0;
        this.carryFrame(p);
        return true;
      },
      /** Every creature and plant here: its kind, the land it stands in, and whether it may live there. */
      wildlife: () =>
        this.surface?.creatures.map((c) => {
          const land = this.surface!.landOf(c);
          return { species: c.species, kind: c.kind, biome: land, ok: (c.biomes as string[]).includes(land), alt: this.surface!.alt(c.obj.position) - c.model.hover, ground: this.surface!.heightUnder(c.obj.position) };
        }) ?? [],
      /** Turns the view (and the astronaut's heading) by da radians; sets the camera pitch. */
      /** Stands the astronaut on the cave floor at u (0 = mouth .. 1 = far end), facing deeper in (or out); u < 0 is out in the ravine (-1 = its top end), facing the mouth. */
      goCave: (u: number, out = false) => {
        const surf = this.surface;
        if (!surf?.cave || this.mode !== 'foot') return false;
        if (u < 0) {
          const p = surf.cave.rampPoint(-u, this.player.pos);
          surf.globe.setAlt(p, surf.groundAtP(p, surf.inCave(p, surf.alt(p) + 0.5) ? surf.alt(p) + 0.5 : 500));
          this.player.vx = this.player.vz = this.player.vy = 0;
          this.carryFrame(p);
          this.inCave = false;
          this.footYaw = this.yawTo(surf.cave.floorPoint(0.05));
          this.footPitch = 0.15;
          this.snapFootCamera(7, 3);
          return true;
        }
        const p = surf.cave.floorPoint(u, 0, this.player.pos);
        surf.globe.setAlt(p, surf.alt(p) + 0.05);
        this.player.vx = this.player.vz = this.player.vy = 0;
        this.carryFrame(p);
        this.inCave = surf.inCave(p);
        this.footYaw = this.yawTo(surf.cave.floorPoint(out ? u - 0.1 : u + 0.1));
        this.footPitch = 0.15;
        this.snapFootCamera(5, 2);
        return true;
      },
      /** The cave: whether you are in it, and the floor and the ground above you. */
      cave: () => {
        const surf = this.surface;
        if (!surf?.cave) return null;
        const p = this.player.pos;
        return { inCave: this.inCave, alt: surf.alt(p), ground: surf.heightUnder(p), ceil: surf.caveCeil(p) };
      },
      look: (da: number, pitch = 0.3) => {
        this.footYaw += da;
        this.footPitch = pitch;
        this.snapFootCamera(7, 3);
      },
      speciesHere: () => this.surface?.speciesHere().filter((x) => SPECIES.find((y) => y.id === x)?.kind === 'creature') ?? [],
      visit: (id: PlanetId) => {
        this.state.land = [0, 0];
        this.enterSurface(id, 'landed');
      },
      /** The nearest ice pillar with ice on top: position and top height. */
      pillar: () => {
        const surf = this.surface;
        const n = surf?.resources.find((r) => !r.done && surf.alt(r.group.position) - surf.heightUnder(r.group.position) > 3);
        if (!surf || !n) return null;
        const nd = surf.up(n.group.position);
        const c = surf.colliders.find((c) => surf.globe.arc(c.d, nd) < 0.5)!;
        // stand beside it, facing it
        const cp = _v2.copy(c.d).multiplyScalar(surf.globe.r + c.top).add(surf.globe.c);
        this.standNear(cp, c.r + 1.2, surf.alt(this.player.pos) + 1);
        this.footYaw = this.yawTo(cp);
        return { top: c.top, y: surf.alt(this.player.pos) };
      },
      setTarget: (id: PlanetId) => {
        this.state.target = id;
      },
      setAir: (x: number) => {
        this.air = x;
      },
      storm: () => this.surface?.forceStorm(),
      /** Stands the astronaut downwind of the biggest mesa (or upwind with exposed = true). */
      mesa: (exposed = false) => {
        const surf = this.surface;
        if (!surf?.storm || !surf.mesas.length) return false;
        const g = surf.globe, st = surf.storm, p = this.player.pos;
        // the biggest mesa whose upwind side is open (exposed) or whose lee is sheltered: with several mesas, the spot
        // upwind of one can lie in the lee of another
        for (const m of [...surf.mesas].sort((a, b) => b.r - a.r)) {
          // the wind blows in the frame carried along with you: carry it to the mesa first, then take the wind there
          // (the wind seen from far round the globe points elsewhere once you arrive)
          this.carryFrame(_v.copy(g.c).addScaledVector(m.d, g.r));
          st.windW.copy(st.wind).applyQuaternion(this.frameQ);
          // downwind (or upwind) along the ground from the mesa's centre
          const w = _v2.copy(st.windW).addScaledVector(m.d, -st.windW.dot(m.d)).normalize();
          p.copy(g.c).addScaledVector(g.step(m.d, w, exposed ? -(m.r + 6) : m.r + 3, _v), g.r + 500);
          g.setAlt(p, surf.groundAtP(p, 500));
          this.carryFrame(p);
          st.windW.copy(st.wind).applyQuaternion(this.frameQ);
          if (surf.sheltered(p) !== exposed) break;
        }
        this.player.vx = this.player.vz = this.player.vy = 0;
        return true;
      },
      geyser: () => {
        const g = this.surface?.geysers.find((_g, gi) => !this.state.sensors.includes(gi));
        return g ? { erupting: g.erupting, timer: g.timer, x: g.x, y: g.y, z: g.z } : null;
      },
      give: (r: ResourceId, n: number) => {
        this.state.inv[r] += n;
        this.hud.inventory(this.state);
      },
      useItem: (key: string) => this.useItem(key),
      save: () => this.save(),
      /** Test setup: overwrite one top-level save field. */
      set: (key: string, value: unknown) => {
        (this.state as unknown as Record<string, unknown>)[key] = value;
        for (const n of Object.keys(this.npcReady) as NpcId[]) this.npcReady[n] = questReady(this.state, n);
        this.hud.inventory(this.state);
      },
      quality: () => ({ q: this.quality, shadows: this.renderer.shadowMap.enabled, ratio: this.renderer.getPixelRatio() }),
      /** Puts the ship in space just before the race's start ring, facing it. */
      raceStart: () => {
        if (this.mode !== 'space') return false;
        const r0 = this.race.rings[0];
        const p = r0.pos.clone().addScaledVector(r0.normal, -160);
        this.ship.placeAt(p, r0.pos, 120);
        this.camQuat.copy(this.ship.quat);
        this.race.reset();
        return true;
      },
      river: () => ({ ...this.river.view(), pos: this.ship.pos.toArray(), vel: this.ship.vel.toArray(), speed: this.ship.speed, fwd: this.ship.forward(new THREE.Vector3()).toArray(), right: this.ship.right(new THREE.Vector3()).toArray(), up: this.ship.up(new THREE.Vector3()).toArray(), off: this.river.where(this.ship.pos)?.off ?? null }),
      /** Test setup: which river the next one is, or none. */
      riverSeed: (n: number | null) => {
        this.riverOff = n === null;
        this.riverSeed = n ?? 0;
        this.river.clear();
      },
      comet: () => ({ ...this.space.comet.view(), done: [...this.state.comet], best: this.state.bests.comet, pos: this.space.comet.group.position.toArray() }),
      /** Test setup: the comet's clock, and the ship in its tail, `z` metres behind the head. */
      cometIn: (time: number, z: number) => {
        if (this.mode !== 'space') return false;
        const c = this.space.comet;
        if (c.riding) c.release();
        c.clock = time;
        c.place();
        c.world(_w.set(0, 0, z), this.ship.pos);
        this.ship.placeAt(this.ship.pos, c.group.position.clone(), 60);
        this.camQuat.copy(this.ship.quat);
        this.autopilot = false;
        this.toldComet = true;
        this.race.reset();
        c.catchShip(this.ship.pos, 10);
        return c.riding;
      },
      cometAt: (time: number) => cometAt(time).toArray(),
      cometClock: (time: number) => {
        this.space.comet.clock = time;
      },
      /** Test setup: the ship somewhere in space, flying at a point. */
      shipAt: (p: number[], to: number[], speed: number) => {
        this.ship.placeAt(new THREE.Vector3().fromArray(p), new THREE.Vector3().fromArray(to), speed);
        this.camQuat.copy(this.ship.quat);
      },
      /** Test setup: straight up to the calm behind the head (or to z metres from it). */
      cometUp: (z = 100) => {
        const c = this.space.comet;
        c.stun = 0;
        c.at.set(0, 0, z);
        this.step(1 / 60, false);
      },
      cometMove: (x: number, y: number) => {
        this.space.comet.at.x = x;
        this.space.comet.at.y = y;
      },
      raceAuto: (on: boolean) => {
        this.raceAuto = on;
      },
      thumbs: () => Object.keys(thumbnails(this.renderer)).length,
      bean: () => this.mapPos(this.bean.group.position),
      charHeight: CHAR_HEIGHT * BEAN_SCALE,
      /** Debug: what is drawn under a screen point (names and colours of the hit objects). */
      pick: (x: number, y: number) => {
        const sc = this.surface?.scene ?? this.space.scene;
        const rc = new THREE.Raycaster();
        rc.setFromCamera(new THREE.Vector2((x / window.innerWidth) * 2 - 1, 1 - (y / window.innerHeight) * 2), this.camera);
        return rc.intersectObjects(sc.children, true).slice(0, 5).map((h) => {
          const m = (h.object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          let path = '';
          for (let o: THREE.Object3D | null = h.object; o && o !== sc; o = o.parent) path = `${o.type}:${o.name}/` + path;
          return { d: Math.round(h.distance * 10) / 10, path, color: m?.color?.getHexString?.() };
        });
      },
      /**
       * The markers drawn last frame: label, whether shown as over the horizon, and how deep under
       * the ground the line of sight from the camera to the marked thing goes (a hill: a few metres;
       * the planet in between: tens).
       */
      markers: () =>
        this.lastMarkers.map((m) => {
          const surf = this.surface;
          const at = m.at ?? m.pos;
          let depth = 0;
          if (surf) {
            for (let k = 1; k < 48; k++) {
              const pt = _w.copy(this.camera.position).lerp(at, k / 48);
              depth = Math.max(depth, surf.heightUnder(pt) - surf.alt(pt));
            }
          }
          return { label: m.label, over: !!m.over, depth: Math.round(depth * 10) / 10, dist: Math.round(this.camera.position.distanceTo(at)) };
        }),
      /** Test setup: stands a creature of this kind `dist` metres ahead of the astronaut (along the view), and keeps it there. */
      creatureAhead: (species: string, dist: number) => {
        const surf = this.surface;
        const c = surf?.creatures.find((x) => x.species === species && !x.cave);
        if (!surf || !c || this.mode !== 'foot') return false;
        const g = surf.globe;
        const pd = g.up(this.player.pos, _v3);
        const fwd = g.towards(pd, this.wv(Math.sin(this.footYaw), 0, Math.cos(this.footYaw), _v2), _v2);
        g.step(pd, fwd, dist, c.dir);
        c.target.copy(c.dir);
        c.home.copy(c.dir);
        c.wait = 1e9;
        c.shy = false;
        return true;
      },
      /**
       * How much of a creature shows on screen: the pixels it changes with the astronaut there, as a
       * share of the pixels it changes with the astronaut away (1 = nothing hides it).
       */
      seen: (species: string) => {
        const surf = this.surface;
        const c = surf?.creatures.find((x) => x.species === species && x.wait > 1e8);
        if (!surf || !c) return null;
        const w = 320;
        const h = Math.round((w * window.innerHeight) / window.innerWidth);
        const rt = new THREE.WebGLRenderTarget(w, h);
        const shot = (creature: boolean, bean: boolean): Uint8Array => {
          c.obj.visible = creature;
          this.bean.group.visible = bean;
          this.renderer.setRenderTarget(rt);
          this.renderer.render(surf.scene, this.camera);
          const px = new Uint8Array(w * h * 4);
          this.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
          return px;
        };
        const casts: THREE.Object3D[] = [];
        c.obj.traverse((o) => {
          if (o.castShadow) casts.push(o);
          o.castShadow = false;
        });
        const diff = (a: Uint8Array, b: Uint8Array): number => {
          let n = 0;
          for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
          return n;
        };
        const shown = diff(shot(true, true), shot(false, true));
        const full = diff(shot(true, false), shot(false, false));
        c.obj.visible = true;
        this.bean.group.visible = true;
        for (const o of casts) o.castShadow = true;
        this.renderer.setRenderTarget(null);
        rt.dispose();
        return { shown, full, share: full ? Math.round((shown / full) * 100) / 100 : 0, beanAlpha: Math.round(this.beanAlpha * 100) / 100, peek: Math.round(this.peek * 100) / 100 };
      },
      // ---- a player made of code (tests): runs the game's own steps without drawing them
      /** Sets the player: a function called each step that returns what it holds down (null: hands it back). */
      bot: (f: ((t: number) => BotOut | null) | null) => {
        this.bot = f;
        this.botNow = this.botWas = null;
      },
      /** Runs `secs` of game time at once, in steps of dt, until stop() says so. Returns the seconds run. */
      sim: (secs: number, stop?: () => boolean, dt = 1 / 60) => {
        let run = 0;
        while (run < secs) {
          this.time += dt;
          this.simTime += dt;
          run += dt;
          this.step(dt, false);
          if (stop?.()) break;
        }
        return run;
      },
      /** What a player can see of the creatures that think: where, how far, what they are doing. */
      minds: () =>
        this.surface?.creatures.filter((c) => c.mind).map((c) => {
          const m = c.mind!;
          return { uid: c.uid, species: c.species, state: m.state, open: m.open, cue: m.cue, t: m.t, n: m.n, pos: c.obj.position.toArray(), alt: this.surface!.alt(c.obj.position) - this.surface!.heightUnder(c.obj.position), dist: this.surface!.ground(c.obj.position, this.player.pos), visible: c.obj.visible };
        }) ?? [],
      trials: () => ({
        list: this.surface?.trials.list.map((x) => ({ id: x.def.id, running: x.running, time: x.time, won: x.won, start: x.start.toArray(), mark: x.mark().toArray(), par: x.def.par })) ?? [],
        best: { ...this.state.trials },
        drips: this.surface?.trials.drips?.view() ?? null,
        heavy: this.surface?.trials.heavy ? { ...this.surface.trials.heavy.view(), me: this.surface.trials.heavy.polar(this.player.pos) } : null,
        steps: this.surface?.trials.list.flatMap((x) => (x as unknown as { steps?: { d: THREE.Vector3; at: number; c: { top: number } }[] }).steps?.map((q) => ({ id: x.def.id, pos: this.surface!.globe.c.clone().addScaledVector(q.d, this.surface!.globe.r + q.at).toArray(), there: q.c.top > -500, at: q.at })) ?? []) ?? [],
        rings: this.surface?.trials.arches?.rings.map((q) => ({ pos: q.p.toArray(), n: q.n.toArray(), r: q.r })) ?? [],
        next: this.surface?.trials.arches?.next ?? 0,
        lander: this.lander ? { fuel: this.lander.fuel, waiting: this.lander.waiting, down: this.lander.down, side: this.lander.side, over: this.lander.over, h: this.surface!.alt(this.ship.pos) - this.surface!.trials.perch!.top - LAND_H } : null,
        dents: this.dents,
      }),
      /** The ship: place, speed and which way it points, and any point seen from the cockpit. */
      caveAt: (u: number) => this.surface?.cave?.floorPoint(u).toArray() ?? null,
      ship: (q?: number[]) => {
        const v = q ? _v.fromArray(q).sub(this.ship.pos) : null;
        const d = v?.length() ?? 0;
        const l = v?.applyQuaternion(_qi.copy(this.ship.quat).invert()).normalize();
        this.ship.right(_v2);
        return { pos: this.ship.pos.toArray(), v: this.ship.vel.length(), thr: this.ship.controls.throttle, energy: this.ship.energy, d, dir: l ? l.toArray() : null, bank: this.surface ? _v2.dot(this.upHere()) : 0, vel: _w.copy(this.ship.vel).applyQuaternion(_qi.copy(this.ship.quat).invert()).toArray(), alt: this.surface ? this.surface.alt(this.ship.pos) - this.surface.heightUnder(this.ship.pos) : 0 };
      },
      /** Puts the ship in the air at a world point `h` over the ground, facing another, at a speed. */
      flyFrom: (q: number[], h: number, to: number[], speed: number, keepDents = false) => {
        const surf = this.surface!;
        if (this.mode === 'foot') this.boardShip();
        this.takeoff = 0;
        this.autoLand = null;
        this.lander = null;
        const p = new THREE.Vector3().fromArray(q);
        surf.globe.setAlt(p, surf.heightUnder(p) + h);
        const at = new THREE.Vector3().fromArray(to);
        surf.globe.setAlt(at, Math.max(surf.alt(at), surf.alt(p) - 4));
        this.ship.placeAt(p, at, speed, surf.up(p));
        for (const x of surf.trials.list) x.won = x.running = false;
        if (!keepDents) this.dents = 0;
        this.limping = false;
        this.ship.energy = this.airParams.energy;
        this.camQuat.copy(this.ship.quat);
        this.trialPrev.copy(p);
        this.carryFrame(p);
      },
      /** Another game's song, here and now. */
      newSong: (seed: number) => {
        this.state.song = { seed, seen: [], hints: 0, done: false, tries: 0 };
        this.space.setSong(this.state.song);
        this.enterSurface(this.surface!.def.id, 'landed');
      },
      /** The feast: seconds in, or null; and the guests round the lantern. */
      feast: () => ({ t: this.feast?.t ?? null, guests: this.surface?.party?.guestCount ?? 0, lantern: this.surface?.party?.pos.toArray() ?? null, ended: this.state.ended, watching: this.watching }),
      song: () => ({ ...(this.surface?.song?.view() ?? {}), state: { ...this.state.song }, moon: !!this.surface?.scene.getObjectByName('moon') }),
      whale: () => (this.surface?.whale ? { ...this.surface.whale.view(), aboard: this.aboard, carried: this.carried, at: this.surface.whale.local(this.player.pos).toArray(), done: [...this.state.whale], best: this.state.bests.whale } : null),
      whaleCome: (before = 60) => {
        const w = this.surface!.whale!;
        w.come(w.dips[0] - before);
      },
      /** The ground s metres along the whale's way, `side` metres to the left of it. */
      whaleWay: (s: number, side = 0) => {
        const w = this.surface!.whale!;
        const g = this.surface!.globe;
        const d = w.dirAt(s);
        const u = g.towards(d, w.dirAt(s + 1));
        const e = g.step(d, new THREE.Vector3().crossVectors(d, u), side);
        return e.clone().multiplyScalar(g.r + g.heightAt(e)).add(g.c).toArray();
      },
      /** On its back, or over it. */
      whalePut: (x: number, up: number, z: number) => {
        const w = this.surface!.whale!;
        const p = this.player;
        p.pos.set(x, backY(x, z) + up, z).applyMatrix4(w.mat);
        p.vx = p.vz = p.vy = 0;
        p.onGround = false;
        this.aboard = true;
        this.carryFrame(p.pos);
      },
      whaleSpot: (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(this.surface!.whale!.mat).toArray(),
      serpent: () => (this.surface?.serpent ? { ...this.surface.serpent.view(), done: [...this.state.serpent], best: this.state.bests.serpent } : null),
      serpentCome: (s: number) => this.surface!.serpent!.come(s),
      /** The ground at station s of the serpent's way, `side` metres to the left of it. */
      serpentWay: (s: number, side = 0) => {
        const g = this.surface!.globe;
        const v = (): THREE.Vector3 => new THREE.Vector3();
        const h = this.surface!.serpent!.headAt(s, { d: v(), f: v(), s: v() }, side, false);
        return h.d.multiplyScalar(g.r + g.heightAt(h.d)).add(g.c).toArray();
      },
      deep: () => (this.surface?.deep ? { ...this.surface.deep.view(), done: [...this.state.deep] } : null),
      /** It comes now (true), or there is no thin ice near (false). */
      deepCome: () => this.surface!.deep!.come(this.player.pos, this.ship.pos),
      /** Straight on to its breathing place: `n` of the three. */
      deepSkip: (n: number) => {
        const d = this.surface!.deep! as unknown as { freeze(n: number): void; d: THREE.Vector3; way: THREE.Vector3[]; state: string };
        d.freeze(n);
        d.d.copy(d.way[n]);
        d.state = 'swim';
      },
      /** The middle of the planet. */
      centre: () => this.surface?.globe.c.toArray() ?? null,
      strider: () => (this.surface?.strider ? { ...this.surface.strider.view(), aboard: this.aboard, known: this.probeKnown(), me: this.player.pos.toArray() } : null),
      flock: () => (this.surface?.flock ? { ...this.surface.flock.view(), aboard: this.aboard, done: [...this.state.flock] } : null),
      flockCome: () => this.surface!.flock!.come(this.player.pos),
      /** Straight up, h metres. */
      liftMe: (h: number) => {
        const surf = this.surface!;
        surf.globe.setAlt(this.player.pos, surf.alt(this.player.pos) + h);
        this.player.onGround = false;
        this.player.vy = 0;
      },
      heightHere: (q: number[]) => this.surface!.heightUnder(_v.fromArray(q)),
      solidAt: (q: number[]) => !this.surface!.isOpen(this.surface!.globe.up(_v.fromArray(q), new THREE.Vector3()), 0.6),
      /** Stands the ship at a world point, and tells where it stood. */
      parkShip: (q: number[]) => {
        const was = this.ship.pos.toArray();
        this.ship.pos.fromArray(q);
        return was;
      },
      serpentNear: (q: number[]) => this.surface!.serpent!.nearest(new THREE.Vector3().fromArray(q)),
      lamps: () => this.surface?.lamps.map((l) => ({ pos: l.pos.toArray(), t: l.t, dist: this.surface!.ground(l.pos, this.player.pos) })) ?? [],
      /** The glide board, the ride round this planet, and its gates (world points). */
      board: () => {
        const b = this.board;
        const l = this.surface?.lap;
        const v = this.wv(this.player.vx, this.player.vy, this.player.vz, _v2);
        return {
          has: this.state.board,
          on: b.on,
          v: b.speed,
          vy: this.player.vy,
          vel: v.toArray(),
          air: b.air,
          spin: b.spin,
          heavy: b.heavy,
          far: b.far,
          stand: this.surface?.boardStand?.pos.toArray() ?? null,
          lap: l ? { running: l.running, time: l.time, total: l.total, passed: l.passed, missed: l.missed, count: l.count, par: l.def.par, next: l.nextGate.p.toArray(), ghost: this.surface!.scene.getObjectByName('ghost')?.visible ?? false, waves: l.waveAt.map((d) => d.clone().multiplyScalar(this.surface!.globe.r + this.surface!.globe.heightAt(d)).add(this.surface!.globe.c).toArray()), gates: l.gates.map((q) => ({ p: q.p.toArray(), t: q.t.toArray(), shown: q.g.visible })) } : null,
          laps: { ...this.state.laps },
          landings: [...this.landings],
        };
      },
      /** What a rider sees in the way ahead: which way round it (-1 left, 1 right, 0 clear), and how far off it is. */
      boardSees: () => {
        const surf = this.surface!;
        const g = surf.globe;
        const yaw = this.board.yaw;
        const pa = surf.alt(this.player.pos);
        const fwd = this.wv(Math.sin(yaw), 0, Math.cos(yaw), new THREE.Vector3());
        const right = this.wv(-Math.cos(yaw), 0, Math.sin(yaw), new THREE.Vector3());
        const up = g.up(this.player.pos, new THREE.Vector3());
        let near = 6 + this.board.speed * 0.9;
        let out = 0;
        for (const c of surf.colliders) {
          if (c.top < pa + 0.5 || c.bottom > pa + 2) continue;
          const rel = _v.copy(c.d).sub(up).multiplyScalar(g.r);
          const along = rel.dot(fwd);
          const side = rel.dot(right);
          if (along < 0 || along - c.r > near || Math.abs(side) > c.r + 1.6) continue;
          near = along - c.r;
          out = side > 0 ? -1 : 1;
        }
        return { way: out, d: near };
      },
      /** Which way to steer to face a world point: -1..1 (and how far off, in radians, positive to the left). */
      bearing: (q: number[]) => {
        const d = this.yawTo(_v2.fromArray(q)) - (this.board.on ? this.board.yaw : this.footYaw);
        return Math.atan2(Math.sin(d), Math.cos(d));
      },
      /** Ground height (or water) a world point's `d` metres on from the astronaut along the way they move. */
      groundAhead: (d: number) => {
        const surf = this.surface!;
        const yaw = this.board.on ? this.board.yaw : this.footYaw;
        const q = _v.copy(this.player.pos).add(this.wv(Math.sin(yaw) * d, 0, Math.cos(yaw) * d, _w));
        return Math.max(surf.heightUnder(q), surf.waterAt(q) ?? -Infinity);
      },
      me: () => ({ pos: this.player.pos.toArray(), alt: this.surface ? this.surface.alt(this.player.pos) : 0, onGround: this.player.onGround, vy: this.player.vy, fuel: this.player.jetFuel, noise: this.noise, stun: this.stun, knocks: this.knocks, scan: this.scanProgress, v: Math.hypot(this.player.vx, this.player.vz) }),
      /** World point `d` metres from a along the ground towards b (or away from it, d < 0). */
      along: (a: number[], b: number[], d: number) => {
        const g = this.surface!.globe;
        const da = g.up(new THREE.Vector3().fromArray(a));
        const n = g.step(da, g.towards(da, g.up(new THREE.Vector3().fromArray(b)), new THREE.Vector3()), d);
        return n.multiplyScalar(g.r + g.heightAt(n)).add(g.c).toArray();
      },
      /** Turns the view (and the astronaut's heading) to a world point. */
      lookAt: (q: number[]) => {
        this.footYaw = this.yawTo(_v2.fromArray(q));
      },
      /** Everything solid here (map x, z, radius, top) and the ground's height at map points (tests). */
      solids: () => this.surface?.colliders.map((c) => ({ p: this.mapPos(_v.copy(c.d).multiplyScalar(this.surface!.globe.r).add(this.surface!.globe.c)), r: c.r, top: c.top, bottom: c.bottom })) ?? [],
      groundAt: (x: number, z: number) => this.surface?.globe.heightAt(this.surface.globe.dirOf(this.surface.globe.pad, x, z)),
      /** World point on the ground at map point (x, z). */
      world: (x: number, z: number) => this.padPoint(x, z).toArray(),
      /** World point of geyser i. */
      vent: (i: number) => this.surface?.geysers[i]?.pos.toArray() ?? null,
      /** Puts the astronaut on the ground at a world point. */
      putAt: (q: number[]) => {
        const surf = this.surface!;
        const p = this.player.pos.fromArray(q);
        surf.globe.setAlt(p, surf.groundAtP(p, surf.inCave(p, surf.alt(p) + 0.5) ? surf.alt(p) + 0.5 : 500));
        this.player.vx = this.player.vz = this.player.vy = 0;
        this.carryFrame(p);
      },
      /** What stands and lies here, as a player sees it: things to collect, creatures, helpers, gears, the probe, and the ship. */
      things: () => {
        const surf = this.surface;
        if (!surf) return null;
        const far = (o: THREE.Vector3): number => surf.ground(o, this.player.pos);
        return {
          resources: surf.resources.filter((r) => !r.done).map((r) => ({ kind: r.kind, pos: r.group.position.toArray(), dist: far(r.group.position), up: surf.alt(r.group.position) - surf.heightUnder(r.group.position) })),
          creatures: surf.creatures.filter((c) => c.kind === 'creature' && !c.cave).map((c) => ({ uid: c.uid, species: c.species, pos: c.obj.position.toArray(), dist: far(c.obj.position) })),
          npcs: Object.fromEntries(surf.npcs.map((n) => [n.id, n.pos.toArray()])),
          gears: surf.gears.filter((x) => !x.taken).map((x) => ({ pos: x.group.position.toArray(), dist: far(x.group.position) })),
          probe: surf.probe && !surf.probe.taken ? { pos: surf.probe.group.position.toArray(), dist: far(surf.probe.group.position) } : null,
          geysers: surf.geysers.map((x, i) => ({ i, pos: x.pos.toArray(), dist: far(x.pos), erupting: x.erupting, timer: x.timer })),
          ship: { pos: this.ship.pos.toArray(), dist: far(this.ship.pos) },
          places: surf.places.map((x) => ({ id: x.def.id, pos: x.centre.toArray(), dist: far(x.centre) })),
        };
      },
      /** The quest stories here: Tass, Bolt's engine, the gears in the sand, and the lantern walk. */
      tale: () => {
        const T = this.tales;
        return { tass: T.tass?.view() ?? null, engine: T.engine?.view() ?? null, heaps: T.heaps?.view() ?? null, mill: !!T.mill, walk: T.walk?.view() ?? null, saved: structuredClone(this.state.tale), noise: this.noise, night: this.surface?.night ?? 0, cue: document.querySelector('#cue')?.className };
      },
      extra: (on: boolean) => {
        this.extraTime = on;
      },
      setSpeed: (n: number) => {
        this.substeps = Math.max(1, Math.round(n));
      },
    };
  }
}
