# What Starhop asks of the player

Starhop should be accessible, not simple. The controls, what to do next and why something failed
stay easy to see. The timing, the planning, the watching and the learning from mistakes are real.
Challenge is not made weak to help beginners: help is a setting the player chooses.

This file has two parts. The first lists what the game asked **before** the challenge work (commit
`af72124`), read from the code. The second is what was built from that list.

## 1. Before

"Can go wrong" means something the player notices. "Better" is what a player who has played for a
while does that a new player does not.

### Quest by quest

| Quest | What it asks | What can go wrong | What is learned | How a player gets better |
| --- | --- | --- | --- | --- |
| Pip 1: scan 3 kinds on Bloom, 3 fruit | Fly there, walk up to three creatures, hold F | Nothing. Creatures hop away at 4.5 m, the scanner reaches 9 m, and a creature freezes while it is scanned | The controls | Hardly |
| Pip 2: 5 ice on Frost | Jetpack up on ice pillars | Miss the pillar and try again; air runs out (75 s) | Fuel, height, watching the air | Real: fewer tries, a shorter route |
| Pip 3: the probe on Dune | Hyperdrive, a walk to a marker | Air, a sandstorm pushes you | Shelter behind a mesa | A little |
| Pip 4: 4 fruit, 4 ice | Gather again | As above | Nothing new | Knows where things grow |
| Bolt 1: 3 crystals, 2 fruit | Gather | Nothing | The map | No |
| Bolt 2: 3 geyser sensors | Hold E for 1.5 s between two bursts | Thrown up in the air, start again | **Timing**: read the rumble before the burst | Real |
| Bolt 3: a race medal (75 s) | Ten rings round Pebble | Too slow, bumps cost speed | Boost, drift, lines | **Real, and the best in the game**: 75, 52 and 38 s |
| Bolt 4: 3 gears on Dune | Walk to three markers | Air, storm | Planning a route on one tank of air | A little |

### Place by place

| Where | What it asks | What can go wrong |
| --- | --- | --- |
| Pebble: observatory, Glow Hollow, meteor, first lander | Walk there | Nothing |
| Pebble: spire | Jetpack, 14 m up | Fall, climb again |
| Bloom: great tree | 14 shelves, one jump apart | Fall, climb again (the best climb before the jetpack) |
| Bloom: bounce meadow | Aim a bounce at a floating island | Miss, bounce again |
| Bloom: singing ring, pond | Walk, swim | Nothing |
| Bloom: the cave | Walk in | Nothing. The cave has no danger in it at all |
| Frost: giant, tunnel, hot spring | Walk there on a tank of air | Air |
| Frost: needle | Jetpack, 12 m up | Fall, climb again |
| Dune: ship, oasis, sun stones, nursery | Walk there on a tank of air | Air, storm |
| Dune: Glass Field | Turn the sun disc or find it far round | Air |

### Moving

| What | Demand | Cost of failing |
| --- | --- | --- |
| Flying in an atmosphere | None. The ground and every rock push the ship away softly | None |
| Landing | None. Below 70 m the ship lands itself on a spot already cleared of rocks | None |
| Flying in space | The race. Its rocks lie at least 44 m from the best line | Speed |
| Jetpack | 2.4 s of fuel, 0.8 of it back per second on the ground | A fall, which costs only the climb |
| Gravity (0.63, 1, 0.84, 1.1) | Jumps feel different; nothing is built on that difference | None |
| Air on Frost and Dune | Real planning | Back to the ship, one of each thing lost |
| Slippery ice, sandstorm | Real but mild | A detour |

### Creatures

All fifteen kinds behave alike: they wander, and six of them hop away at 4.5 m. None of them asks
the player to work anything out.

### Is "many places but gentle hazards and little that reacts to the player" right?

Mostly. It is right about the creatures, flying, landing, the cave and gravity. It is wrong in
these places:

- The ring race asks for real skill and has three levels of it.
- The geyser sensors ask for real timing, and failing is visible and fair.
- Air on Frost and Dune asks for planning.
- The ice pillars, the spire, the needle and the great tree ask for climbing skill.
- Things do react: shy creatures, singing flowers, the giant, the sun disc, Pip and Bolt. But none
  of these reactions *means* anything. They are answers without a question.

The last point is where most of the design below comes from.

## Part 2: what was built from that list

Every new thing can be left alone, except the four quests below. No quest needs a trial or the mystery. "Extra time" in Options makes everything timed go slower; it is off unless the
player turns it on.

### Four quests with a story

Everything round the main story had come to ask something, but the story itself was still the errands of the table
above, which is what everybody meets first. Played through from the first word to the ending by simulated players
(8 practised, 8 newcomers), 84 % of the time was flying, walking or holding a button with nothing to decide. The four
weakest, weakest first, were rewritten; rewards and their order are the same (`src/game/tale.ts`).

| Quest | Why it was weak | What it asks now | What can go wrong | What stays behind |
| --- | --- | --- | --- | --- |
| Bolt 4: gears | Three walks to three markers, nothing else | The gears lie under heaps of sand: blow it away with the jetpack, low over the heap. The heap that glints has the gear | Too high, and the sand settles again; somebody is asleep in the wrong heap; the last gear rolls off; air, storm | A windmill turns in Bolt's camp |
| Pip 4: the star party | Fruit and ice a second time; the only skill was the ice pillars of Pip 2 again | Fetch a flame from a lamp in the Glowwood and lead four guests home in the dark, from way lamp to way lamp | The flame burns down; in the wind it goes out unless you stand still; whoever loses the light sits down and waits | Five lamps burn along the way, and the party hangs ready for the feast |
| Bolt 1: the ship | Two kinds of things to search for, and the longest flights | Push the runaway ball engine home. When it trembles it is about to jump, away from whoever stands by it | Stand on the wrong side, and it jumps off the wrong way. Bolt can wind it back | The ship is whole and stops smoking |
| Pip 1: life on Bloom | Three scans, three fruit, nothing to work out | The scans, and Tass, Pip's shy pup: put star fruit down and step back; then walk, not run, to the ship | Too near, and he hides; run, and he sits down. Nothing is lost | Tass lives with Pip, and comes along on the lantern walk |

The whale, the serpent, the giant of the ice and the flock keep away while one of these is going on.

The first quest starts as gently as before: walk, look, scan, gather. The new thing comes last, has no time limit, and
says why when it does not work. What was gathered before a quest was taken stays in the bag; only Tass eats three star
fruit. A save from before that had already gathered what the old quest asked is handed in as it was agreed then, with
the old thanks; one that was half way keeps its scans, gears and things and goes on with the new quest.

Simulated players, 8 runs of the whole line each, before and after (seconds, all flights included; the ring race itself
was not flown; every second newcomer took no notice of the engine's hiccups or of the wind):

| Quest | Practised | of it nothing to decide | Newcomer | of it nothing to decide |
| --- | --- | --- | --- | --- |
| Pip 1 | 128, now 150 | 84 %, now 79 % | 162, now 182 | 79 %, now 74 % |
| Bolt 1 | 200, now 66 | 75 %, now 66 % | 258, now 89 | 70 %, now 57 % |
| Bolt 4 | 119, now 117 | 100 %, now 81 % | 172, now 177 | 100 %, now 74 % |
| Pip 4 | 156, now 90 | 80 %, now 56 % | 195, now 112 | 79 %, now 57 % |
| All eight | 994, now 809 | 84 %, now 79 % | 1220, now 992 | 84 %, now 77 % |

What is left of it is mostly flying between planets, which was not touched. Newcomers who stood
still in the wind never lost the light in 8 more walks, and left a guest behind three times in all; those who only
ran lost it one to three times on each of 8 walks and left guests behind more than ten times, but got everybody home as well.
The simulated players know where everything is and what the
signals mean, which a person has to find out, so real times will be longer. The next one to look at is Pip 3, the
probe: still a walk to a marker, though in a sandstorm.

### The lost probe

Pip's third quest was the next weakest: a walk of 120 m to a marker and one press of a button. Now the probe lies on the
back of Dune's great stilt-walker (`src/game/strider.ts`), in one of four places, and no marker says where. It calls: a
ring of light runs out from it over the sand, and whoever sees which way the ring runs goes against it. The stilt-walker
is twelve metres high. With its head up it sees whoever flies and strides off; with its head down in the sand it does not.
In a sandstorm it lies down, and its back is half as high, with shelter beside it. After 60 seconds of looking without
seeing it a marker helps. It stays on Dune afterwards, and carries whoever gets up on it.

Simulated players (`tests/strider.mjs`), 8 hunts each, who take a ring's direction up to 10 degrees wrong (the practised) or
26 (newcomers): found by the rings alone in 11 and 19 seconds, probe in hand after 23 and 35, on one tank of air, 16 of 16.
Flying up while its head is down took 1.0 and 1.1 flights for each probe; flying while it walks took 12 (4 of 8 ran out of
air first) and 2.1.

### Creatures that must be worked out

| Creature | What works | How you first meet it safely |
| --- | --- | --- |
| Rollo (Pebble) | It hears you. Stand still when its head is up, walk when it is down | It rolls away; nothing is lost |
| Moonmoth (Pebble, far side) | It flies to light. Light lamps until it settles where you can reach | The lamps can be lit with no moth near |
| Lilyhop (Bloom) | It always jumps for the lake. Get between it and the lake, and it hops the wrong way | It hops in and comes out again |
| Steamray (Frost) | It rides on steam. Wait by a geyser, not too close, until it blows | It glides past, too high to scan |
| Scuttle (Dune) | It charges in a straight line. Step aside, and it lies stunned | It stamps first; a bump costs one thing |

### Star trials: one for each way of moving

| Trial | What it asks | Gold |
| --- | --- | --- |
| The sinking stones (Pebble) | Low gravity: timing jumps | 9 s |
| The falling stones (Bloom's cave) | Reading a rhythm: the shadow, then the stone | 4 s |
| The seven rings (Bloom) | Flying low by hand | 17 s |
| The breaking ice (Frost) | Jetpack: fuel against distance; or one bold leap | 16 s |
| The perch (Frost) | Landing by hand: short pushes | 9 s |
| The heavy ground (Dune) | High gravity: short jumps over rolling stones | 9 s |

Failing costs the climb, or a few seconds. Three hard bumps force the ship down, and it is mended when
it lands.

### The glide board

Crossing a planet used to ask for nothing but holding a key. The board makes it a skill. Pushing
alone takes you to 12 m/s and no further; everything above that comes from the hills, by being heavy
down a slope and light up the next. Holding the weight all the time gives about what pushing alone
gives. It can be ignored: every place can still be walked to.

Rides round each planet by simulated riders (seconds with missed gates added; fastest and slowest
in two runs of `tests/board.mjs`):

| Planet | Gold | Practised, using the hills | Practised, only pushing | Newcomer |
| --- | --- | --- | --- | --- |
| Pebble | 31 | 28.5 to 37.4 | 33.6 to 38.6 | 82 to 106 |
| Bloom | 34 | 31.8 to 34.8 | 44.6 to 48.5 | 101 to 135 |
| Frost | 32 | 28.7 to 32.3 | 39.9 to 40.4 | 114 to 144 |
| Dune | 39 | 34.2 to 48.4 | 47.1 to 50.0 | 112 to 151 |

What going wrong costs: past a gate, 3 s; landing sideways, half the speed; into a rock, the ride
goes on if you are back on the board within 8 s.

### The sky whale

It asks you to notice where it is going, be there first, and jump in time. Standing on its back asks nothing. The
stardust over it asks for more: its breath has a beat, three puffs and then the blow, and a jump on the fourth beat
throws you much higher than standing there does. Then meet a star that swings out past the whale's side, take another
in the same flight if you dare (the second counts two, the third three), and steer back before you come down. Falling
off costs the ride and nothing else, and a marker shows where it dips next.

Simulated players (`tests/whale.mjs`): on its back in 12 of 12 visits, practised and newcomer alike, with one or two
jumps. In rides of at most 150 seconds, 24 each, the practised brought home 19.0 stardust on average and fell off in 5;
newcomers 11.1, and fell off in 9; newcomers who never tried for the beat 7.7, and fell off in 6. The first swarm alone
does not tell them apart: played the plain way, both get 4 or 5 of its five stars. It takes the beat and the flights
after it.

It used to drop whoever flew more than 18 m up, or a little way out past its side, even right over its back: of 32 rides
23 practised and 27 newcomer rides ended like that or with a real fall. Now it is a fall when you come down past its side.

### The sand serpent's wave

It asks for three things, one after another. To be going already when the wave reaches you: somebody standing still is
passed by. To read ahead: the serpent weaves, and its lights show the next bend. And to use the weight at the right
moment: before a leap the wave rises, and only speed taken down its steep front carries you to where it comes back, so
let the wave come up close behind you first. The first leap of a ride is 34 m, the second 60, and from the third on 100.
What to do is said on the screen a moment before it is time, and why you lost the wave when you did. Losing it costs
nothing, and it comes round again within a minute.

Simulated players (`tests/serpent.mjs`), 32 visits each, before and after the signals and the growing leaps:

| Player | Caught it | Metres on average | All the way round |
| --- | --- | --- | --- |
| Practised, before | 27 | 579 | 17 |
| Practised, who lets the wave come close before a leap | 31 | 690 | 18 |
| Practised, who rides as before | 30 | 382 | 1 |
| Newcomer, before | 20 | 80 | 0 |
| Newcomer, who does what the signals say three times out of four | 30 | 448 | 4 |
| Newcomer, who heeds no signal | 23 | 88 | 0 |

So what helps newcomers is the signals and not an easier serpent. How often real newcomers heed them is a guess. Whoever
had learned the old serpent has something new to learn: the second leap is too long for the old way. The simulated
players know the exact line of the way ahead, which a person has to read from the lights, so the numbers are likely
too good.

### The river of light

The way between two planets was flown by the autopilot or straight on, 14 seconds with nothing to do. Now a river runs
there (`src/game/river.ts`), another one each trip. It takes hold in a second, and then it speeds the ship up for as long as
it keeps to the middle, from blue to gold; near the edge it only holds, and outside it the speed is soon gone. So the
better you fly the faster you go, and the faster you go the harder the bends are. The current turns the way you move along
with it, never the ship. The autopilot takes no notice of it and is as slow as it was, and Extra time makes it wider.

Simulated players (`tests/river.mjs`), 48 trips of each kind, from over one planet to the edge of another: 14.4 seconds with no river (the newcomer
14.6), 9.5 (9.7) following it, and 11.0 (11.5) flying straight at the planet through whatever they meet of it. A first design
that parted in a wide blue arm and a narrow gold one with rocks was dropped: both arms took the same 11.3 seconds.

### The comet

Space had the ring race and nothing else that asked anything. The comet asks for three things, one after another: to
read a pattern and be in the right place when it arrives; to stay in a shadow that moves; and to choose, between two
breaths of the sun, whether a spark is worth leaving the shadow for. Everything can be tried again at once, and it is
learned in steps: green rings show the gaps up to a ring halfway, that ring is kept once you have it, and the sun's first
breath only pushes. Above the ring the ice comes closer together and nothing shows the gaps.

Simulated players (`tests/comet.mjs`), 18 rides each: the practised went round the sun in 18, before and now, with 5 to 10
sparks (4 to 6 before) and no knocks. Newcomers who go to the ring that shows where the shadow will be reached the head in
18 (16 before) and went round the sun in 8 within 170 seconds (2 before). Without steering nobody gets up there (0 of 3).
Boosting all the way cost a knock each time. The simulated players find the way through each pattern exactly, the newcomer
later and less exactly, which a person has to see for themselves, so those numbers are likely too good.

### The mystery: the giant's song

Four bells and three dark jewels stand before the sleeping giant on Frost. Each planet has a piece of
its song: three notes in the glass on Dune, only while the sun disc shines; three from the flowers on
Bloom, only for someone who stands still; three in the giant's own eye, after a third knock. The
stars, through Pebble's telescope, show which piece comes first. Each new game has its own song. The
notebook keeps what you have seen and nothing else; a hint comes only when its button is pressed. A
wrong try lights the jewels that were right, says how many, and costs nothing. Waking it puts a moon
in the sky for good.

### The ending

The lantern walk of Pip's last quest ends at a big lantern by the pad on Pebble. When all of Pip's and
Bolt's quests are done, night stays over Pebble until the player lights it, when they like: evening falls, Pip, Bolt and the creatures you have found dance, lanterns
rise, there are fireworks, and a last card shows what you have done and what is still out there.

### How it was checked

With simulated players (`tests/kit.mjs`): a practised one who sees things 0.25 s late, and a newcomer
who sees them 0.6 s late and slips one time in eight. These numbers are assumptions, not
measurements of children or of anyone else. No real person has tried any of it yet.
