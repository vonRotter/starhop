# Starhop

A small, bright space adventure for children: fly a toon spaceship between a handful of
planets, land, hop out as a bean astronaut, scan creatures and plants, collect crystals, ice and
star fruit, and help Pip at the outpost with a few quests. Think a very small *No Man's Sky* with
the flight feel of [Tachyon](https://github.com/vonRotter/tachyon) and Couch Party Island's
bright palette, drawn with a fuller look than Couch (see **Look** below). Little reading, English and Norwegian
(bokmål), optional read-aloud.

Live build: **https://vonrotter.github.io/starhop/** (GitHub Actions deploys `dist` on every push
to `main`; Pages must use **Settings → Pages → Source: GitHub Actions**).

## The star system

- **Pebble**: the lilac home world with Pip's outpost and the landing pad.
- **Bloom**: green hills, trees and flowers; Bouncers, Shellbys and Flutters; star fruit bushes.
- **Frost**: snow, ice pillars (ice on top: use the jetpack) and geysers that throw you up high.
- **Dune**: sand, mesas and crystals, hidden behind a space storm. Needs the hyperdrive.

Quests from Pip: find Tass, Pip's shy pup, on Bloom, win him with star fruit and walk him to the ship,
and scan 3 kinds of creatures that live there (reward: jetpack); bring 5 ice
(reward: hyperdrive; a jump costs 1 crystal); find the lost probe on Dune (reward: super scanner);
and lead four guests home from the Glowwood to the star party, with a flame that the wind can blow out,
from way lamp to way lamp (reward: an orbit ring and gold paint).

**Bolt** the mechanic camps by his crashed ship on Bloom: push his runaway ball engine home, which
hiccups and jumps away from whoever stands by it (plans for a boost upgrade), put sensors on 3 Frost geysers between bursts (plans for an air suit), win a
medal in the ring race around Pebble (plans for a big energy tank), and, once you have the
hyperdrive, blow the sand off his 3 gears on Dune with the jetpack (super jetpack and his
welding visor).

These four are in `src/game/tale.ts`. Each leaves something behind for good: Tass lives with Pip, the ship is
whole, a windmill turns in Bolt's camp, and the way lamps burn. A save from before they were rewritten that had
already gathered what a quest asked for is handed in as it was agreed then.

The **workbench** in Pip's outpost turns resources into upgrades (boost, energy tank, air suit; each
needs Bolt's plans), ship paint (💎1 🧊1) and helmet gear (⭐2: antenna headset, holo visor, radar dish). Owned
paint and hats can be swapped there for free.

**Creatures with a mind.** Five kinds each have a habit to work out before you can get near enough to
scan them: the Rollo listens, the Moonmoth follows light, the Lilyhop always jumps for the lake, the
Steamray comes to geysers, and the Scuttle charges in a straight line (`src/game/behave.ts`). The
kinds Pip's first quest needs are as easy as before.

**Star trials.** Six short courses, one for each way of moving: hopping in low gravity, flying low
through arches, falling stones in the cave, breaking ice by jetpack, landing by hand on a perch, and
rolling stones in heavy gravity (`src/game/trials.ts`). Touch the star at the start to begin; each has
a gold time. The first star gives two crystals, all six give the starlight ship paint. In the air,
hard bumps dent the ship; the third forces it down, and it is mended when it lands. *Extra time* in
Options slows everything that is timed.

**The glide board.** It lies on a stand beside Pip's workbench from the start of the game (`src/game/board.ts`).
It hovers, so the hills do the work: hold the weight button down a slope and let go up the next one, and you gain
speed; over a crest you leave the ground. Turn left or right in the air to spin (a full turn landed gives speed,
landing sideways halves it). Hitting something solid at speed throws you off and costs nothing else. It glides
over water, works with each planet's own gravity and roundness, and is left behind in the cave and in star trials.
**Round the world** (`src/game/lap.ts`): one ride on each planet, through gates on a great circle back to where you
began, with waves in the ground to gain speed on. The first gate starts it, from either side. A gate you go past
costs 3 s and the ride goes on. Gold times: Pebble 31 s, Bloom 34 s, Frost 32 s, Dune 39 s. Your best ride comes
along as a ghost, and each planet's first ride gives two crystals and a colour in the board's trail.

**The sky whale.** Now and then a whale comes down out of Pebble's sky and drifts twice round the little planet
(`src/game/whale.ts`). You hear it before you see it. It dips low in three places, where stardust lies on the ground:
be there first, jump when it is low, and it carries you round the world for as long as you stay on. Its breath has a
beat: three puffs while a ring of light closes round the hole, and it blows on the fourth. Stand there and it lifts you;
jump right on the beat and it throws you half as high again. In the air a ring on its back shows where you will come
down (gold on it, red past its side), and you can steer back from as far out as you dare. When all five pieces of
stardust are caught a new swarm comes, higher and swinging wider, and the second piece in one flight counts two, the
third three. Your best ride is remembered. Fall off, and a marker shows where it dips next, and when. It comes about 75 s
after you land and then every few minutes, keeps high during rides and trials, and nothing depends on it. The log remembers a ride, a whole round, and all the stardust;
the last two give two crystals each, once.

**The sand serpent.** After a sandstorm on Dune a serpent comes up and swims twice round the planet just under the
sand, with a wave of sand in front of it (`src/game/serpent.ts`). The wave is ground that moves: the board, your feet,
the camera, and the drawn sand all ask the same function (`swell`). Be on the glide board and going when it reaches
you, and it carries you, faster than you can push. Its lit feelers reach far over the sand and show where it turns. Three
times on its way round it leaps right over you, and the wave is gone until it has dived: let the wave come up close behind
you, be heavy down its steep front just before the leap, and your speed takes you on to where the wave comes back, along
lights that lie on the sand all the way there. The first leap of a ride is short, the second long, and from the third on it
leaps as far as it can and does not wait for you. A line in the middle of the screen says what to do in good time, with the
key and a bar that runs out; if you lose the wave you are told why and how far it was, and next time pennants hang where
your best ride ended. A marker shows how many seconds the wave is away. It comes after the first storm and then after every other one, no storm
begins while it is up, and nothing depends on it. The log remembers a ride, a leap, and one wave all the way round;
the last two give two crystals each, once.

**The glimmer under the ice.** On Frost something large comes swimming under your feet (`src/game/deep.ts`): all you see
is its shadow and the warm light of its gills. It is short of breath. It waits at three places with thin ice, and you
break the ice by landing on it. Hops do a little, a long fall from the jetpack does a lot, and half as much again right
over its light. The ice is thicker and its breath shorter each time: hopping opens the first hole, never the third. Its
warm breath fills your own air. If it runs out it turns back, and tries again later. After three holes it leaps right out
of the ice in front of you, and the northern lights blaze for a few minutes.

**The hill that walks.** On Bloom one of the hills gets up now and then, comes over the rise with ten little ones on its
back, sits down in the open, and sneezes them all over the meadow (`src/game/flock.ts`). They run from you, faster the
louder you come, and they like company: go round to the far side of them and push them home together. Just running at the
nearest one gets you about half. One that has run far is out of breath for a moment, so you can get round it, and one
driven right out to the edge slips back past you. After 80 seconds the hill calls the rest home itself. With all ten home, flowers grow in its footsteps. You can ride on its back.

**The great stilt-walker.** Pip's lost probe came down on the back of a bird twelve metres high (`src/game/strider.ts`). It calls
in rings of light that run over the sand from wherever it is. Fly up while the bird has its head down, or when it lies down
in a storm; when it sees you fly it strides off. It lives on Dune from then on, and you can ride it.

**The river of light.** From wherever you come out into space a river of light runs to the planet you have chosen
(`src/game/river.ts`), another one each trip. Fly in it and it carries you; keep to its middle and it goes faster and faster,
from blue to gold. You steer all the way, and it bends. The autopilot flies past it, as slowly as before.

**The comet.** A comet goes round the sun in just under three minutes, past Pebble, Bloom, and Frost, and you can fly with it
(`src/game/comet.ts`). Fly into its tail (a marker shows where when it is near): the stream turns your nose to the head
and carries you along, steering moves the ship sideways, and the throttle climbs. Ice comes down the tail in patterns
with a way through; near the top, holes come in pairs. Up to a ring halfway a green ring shows the gap in each wall of
ice, and once you are through the halfway ring no knock throws you below it, but from there the ice comes closer together and
you find the gaps yourself. Being hit costs a stretch of the climb and nothing else. Flying in
close to the head from the side does not help: you are swept down the tail first. Behind the head it is calm, and ice
crystals drift by. Then it rounds the sun, which draws breath and blows, and only the head's shadow keeps the heat off,
while the head swings wider and quicker. While it draws breath a ring stands where the shadow will be as it blows, and
its first breath is a weak one that only pushes. Sun sparks hang just outside the shadow between two breaths, further on
two at a time, one on either side; the most you have caught on one ride is remembered. Space (LT) lets go at any
time. The log remembers the head, a whole trip round the sun, and five sparks on one trip; the last two give two crystals
each, once, and going round the sun turns the ship's engines comet blue for good.

**The giant's song.** A mystery across all four planets, told by places and never by a marker
(`src/game/mystery.ts`). The log gets a notebook page once you have found something; it writes down
only what you have seen, and gives a hint when you press for one. The answer differs from game to game.

**The end.** Pip's lantern walk ends at a big lantern by the pad on Pebble. When all of Pip's and Bolt's
quests are done, light it, and the star feast begins (`src/game/ending.ts`); afterwards you can play on. A save that
had finished every quest before there was an ending counts as finished.

What the game asks of the player, place by place and quest by quest: `docs/challenge.md`.

Air, ice and wind: on Frost and Dune an air meter runs down while you walk and refills by the
ship (the air suit doubles it); running out just puts you back at the ship and drops one of each
resource. Frost has slippery ice patches and geysers that rumble before they blow. Dune has
sandstorms every minute or so: the view closes in and the wind pushes you, unless you shelter on
the far side of a mesa. In space, the **ring race** loops around Pebble through an asteroid belt
(fly through the first ring to start; 🥇 38 s, 🥈 52 s, 🥉 75 s).

**Water.** Mirror Pond, the Warm Spring, the Oasis, the Jelly Nursery and Bloom's marsh lake can be
swum in: wade in at the edge, float with head and shoulders out where it is deep (slower, bobbing
on the surface, with ripples), and walk out wherever the bottom comes up again. Nobody drowns, and a
jump gets you out onto a bank or the pond's island. Three of Frost's seven geysers (the ones for
Bolt's sensors) lie within 40 m of the pad; each sits on a low terrace of mineral crust and lets off
a plume of steam between bursts that shows over the rise as you walk to it.

**Camera and markers on foot.** When a small creature is close in front of you, the camera eases up
and looks down over the astronaut's head (and back again a moment after); if the astronaut still
stands right in the way, it turns see-through. A marker for something round the far side of the
planet is never drawn through the ground: it shows faintly on the horizon in the direction to walk,
with a little arrow over it.

**Places.** Every landing zone has four or five landmarks spread around the pad, so each direction
has something to walk to; until you find one, a faint light column marks it. Pebble: the Stargazer
Dome, Glow Hollow, the Fallen Star, Pip's first lander and the Lookout Spire. Bloom: the Great Tree
(climb its shelf mushrooms), Bounce Meadow (springy caps up to a floating island), the Singing
Flowers (each sings a note as you pass) and Mirror Pond. Frost: the Sleeping Giant in the ice, the
Warm Spring (refills air), the Crystal Tunnel and the Aurora Needle. Dune: the Sand Ship, the Oasis
(refills air), the Sun Stones, the Glass Field and the Jelly Nursery. Each place has an **echo
stone** (E: listen): a line of the planet's story, read aloud if that is on, and a small cache of
crystals, ice or star fruit. Two stones sit up high and need the jetpack. Hearing every stone in the
system gives the nebula ship paint.

**Things to use in places** (walk up, E / X). The *Stargazer Dome*'s door: look through the telescope
at Dune inside its storm (with a hint about Pip's probe while that quest is on), at Bloom, at a
comet that loops round the sun, and at a giant drawn in stars (A D or the arrows / stick to turn, E, Esc or B to step back). Frost
hides behind the sun as seen from Pebble, so it is not one of the sights. *Pip's First Lander*: press
its old button and it sputters, pops and hops. *The Sleeping Giant*: knock on the ice and it snores
(every third knock one eye opens for seven seconds). *The Sun Stones*: turn the sun disc and a beam of
light and a marker show the way to the Glass Field, far round Dune, for 45 seconds. None of them
gives resources, and none adds a wall. Places are listed in the discovery log and counted on the planet
page.

The quest log (J / View) has the quests, a discovery log with pictures of every creature, plant
and resource (unknown ones as shadows), a planet page with three stars each (scan all, collect
all, all quests) and your gear. **Options** (title or pause menu): invert up/down, mouse and stick
speed, graphics (high, medium, low; see **Look**) and music. Each area has its own little
synthesized music loop.

**Characters and creatures.** The astronaut, Pip, and Bolt are Couch beans with jointed arms and
legs: the astronaut in a suit (belly unit with lights, rounded backpack with two air tanks), Pip
and Bolt in work clothes. Arms swing against the legs when walking, spread in a jump, and tuck
under the jetpack; the astronaut raises a scanner while scanning, and Pip and Bolt wave when you
come close. The twelve species are built from turned shapes, tubes and joints (the crab's legs and
snapping pincers, the jellyfish's wavy tentacles, the butterfly's patterned wings). The still parts
of each model are merged per material, so a creature costs about 10 to 35 draw calls.

**Props.** Pebble's outpost has domes with ribs, round windows, and an entrance tunnel facing the
pad, a radio mast with a dish and a blinking beacon, and framed supply crates; Bolt camps in a
tent. The workbench has a lit monitor, a toolbox, a lamp, and tools. Crystals grow as six-sided
clusters from a rock, ice comes in frosted chunks with shards, and star fruit hangs on a leafy
bush.

**Look.** Surfaces are physically based with a soft rim light in the sky's colour. The ground is
mottled at three scales from a baked tiling noise texture (fading with distance), with dry streaks
on Bloom, wind ripples on Dune, speckles on Pebble, and twinkling glints in Frost's snow. Bloom has
swaying grass tufts; each planet has drifting motes (sparkle, pollen, snow, dust). Graphics levels:
*high* adds sky reflections (an environment map made from the area's sky), bloom on bright things,
and a light colour grade with a vignette; *medium* drops those three and lifts the fill light;
*low* also draws everything with plain Lambert materials, skips grass, motes and shadows, and
renders at 0.75 resolution. Measured in software rendering (SwiftShader, 960x540, frames per
second averaged over the four landing zones; runs vary by about 20 %): high 3.4, medium 6.4, low
13.4. The earlier toon build ran at 9.1 (high) and 14.1 (low). A graphics card is far faster than
software rendering; the numbers only compare the levels.

## Controls

| | Keyboard / mouse | Gamepad |
|---|---|---|
| **Fly** speed | W / S | left stick up/down |
| Steer | arrow keys (or click to capture the mouse: mouse stick) | right stick |
| Roll / slide sideways | Q E / A D (R F up/down) | left stick left/right / D-pad |
| Boost / drift (Tachyon slide) | Shift / Space | A or RT / LT |
| Next planet / autopilot | Tab / Z | Y or LB / B |
| Land (near the ground) | L | X |
| Hyperjump (with hyperdrive) | H | RB |
| **Walk** / look | WASD / arrows or mouse | left stick / right stick |
| Jump (hold in the air: jetpack) | Space | A |
| Use, talk, get in, collect, workbench (hold for sensors) | E | X |
| Scan (hold) | F or right mouse | RT / LT |
| Glide board on / off | Q | B |
| On the board: push and brake / turn (in the air: spin) | W S / A D | left stick |
| On the board: heavy (hold) / jump | Shift / Space | LB / A |
| Quest log / pause / read aloud | J / Esc / V | View or Y / Start |

Fly into a planet's glow to land on it; fly up high to go back to space. The autopilot flies to
the target planet and lands on its pad, or climbs back to space if the target is another planet. Z
again, or steering by hand, turns it off (the ship eases back to a calm cruise); Z or a firm push on
the stick also stops the ship landing by itself.

## Couch Party Island

Opened from the island's solo mode as `?profile=<id>&name=<name>&return=<url>&lang=en|no`,
the game keeps its save per profile and offers a way back to the island in the title and pause menus (`src/couch.ts`).
Opened on its own, it saves in the browser as usual.

The island also hears what you have done here, so it can show it (`src/game/island.ts`): `p.<id>.island.from.starhop`
holds `{ v: 1, done: { pip1, hyperdrive, party, bolt, stones } }` with the time each was first done (Pip's first quest,
the hyperdrive, his star party, all of Bolt's quests, every echo stone). Each is written once and never removed, an
older save fills in what it shows, and only this game writes the key.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check and production build in dist/
npm test           # scripted Playwright play-through and the places check (needs a build and Chromium)
```

The play-through (`tests/playthrough.mjs`) runs against `npx vite preview --port 4173`: new game
with a Couch profile, quest 1 (scan, gather, autopilot to Bloom and back, land, hand in),
reload and Continue, quest log, Norwegian, a fake gamepad, and with `FULL=1` also quests 2 and 3
(jetpack, hyperjump, the probe). Then milestone 2 in a second profile: a milestone-1 save continues
(save migration), options, Bolt's four quests, crafting, geyser sensors, ice, running out of air,
the ring race, gears under the sand and a sandstorm with shelter, Pip's star party, log pictures and a reload.
`ONLY_M2=1` runs just that part, `SKIP_M2=1` leaves it out. `tests/autopilot.mjs` checks that the autopilot and
auto-landing hand control back (Z, steering) and that their messages go away. It fails on any console error or
warning. `tests/round.mjs` checks the round planets: walking round and back, gravity by size, lands, the
cave, the moss face's lighting, a small creature in front of the astronaut staying in view,
swimming in and out of water, the geysers' distance and markers over the horizon.
`tests/quests.mjs` checks that the Bloom scan quest counts only Bloom's creatures (a Pebble scan does not),
says so in English and Norwegian, and that a save from before keeps the progress its tracker showed (deliveries
of star fruit, ice and crystals count whatever you carry, wherever you got it).
`tests/island.mjs` checks what the island hears: a quest handed in, an old save filled in, nothing without a profile.
`tests/interact.mjs` uses all four (keyboard and pad for the telescope).
`tests/board.mjs` rides the glide board: finding it, what the hills give, spins, crashes, where it does not go, and a
ride round every planet by practised and newcomer riders (`PROBE=1 node tests/board.mjs frost` prints the numbers for one).
`tests/whale.mjs` rides the sky whale: when it comes and goes, boarding, staying on, the beat of its breath, flying and coming down, and keeping out of the way.
`tests/flock.mjs` herds the little ones: where the hill comes, how they run, riding it, and how going round them compares with chasing.
`tests/deep.mjs` breaks the ice for the glimmer: where it goes, what a landing does, all three holes, and the leap.
`tests/strider.mjs` hunts for the probe by its rings, and gets up on the stilt-walker's back.
`tests/river.mjs` flies the river of light between the planets: where it runs, and the trip with it, past it, and without it.
`tests/comet.mjs` flies with the comet: its way round, getting on, the ice, the ring halfway, the sun, the calm, and letting go.
`tests/serpent.mjs` rides the sand serpent's wave: when it comes, its way round, catching the wave, the leaps, what it tells you, and keeping out of the way.
`tests/story.mjs` plays the four quests that tell a story, the right way and the careless way: Tass, the runaway engine,
the gears under the sand and the lantern walk, with saves in the middle of each and saves from before them.
The challenge tests play with simulated players that see things late and make slips (`tests/kit.mjs`; the
numbers are assumptions): `tests/creatures.mjs` (each creature's habit), `tests/trials.mjs` (each trial;
`node tests/trials.mjs perch` runs one), `tests/mystery.mjs` (the whole song, wrong tries, hints, saves at each
step) and `tests/ending.mjs` (when it comes, skipping, again, old saves).
`tests/planets.mjs` takes screenshots of every planet. Set `CHROME` to the Chromium binary if it is not at
`/opt/pw-browsers/...`.

Built with three.js and TypeScript (Vite). All code and models were written by Claude
(Anthropic's AI) from plain-language direction.
