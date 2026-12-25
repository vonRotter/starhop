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

Every new thing can be left alone. No quest needs a trial or the mystery, and the quests' own counts
are as they were. "Extra time" in Options makes everything timed go slower; it is off unless the
player turns it on.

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
stardust over it asks for more: stand on the blowhole when it bubbles, meet a star that swings out past the whale's
side, and steer back before you come down. Falling off costs the ride and nothing else, and it dips again further on.

Simulated players (`tests/whale.mjs`): on its back in 12 of 12 visits, practised and newcomer alike, with one or two
jumps. Of the five stars, in one ride with no fall: practised players 4 or 5 (all five in 3 rides of 8), newcomers 3 to
5 (all five in 2 of 8), and 5 and 6 of the 8 rides ended with a fall. In a first version the stars hung still, and
everybody had all five in 17 seconds; that is why they swing.

### The sand serpent's wave

It asks for three things, one after another. To be going already when the wave reaches you: somebody standing still is
passed by. To read ahead: the serpent weaves, and its lights show the next bend. And to use the weight at the right
moment: before a leap the wave rises, and only speed taken down its front carries you to where it comes back. The
longer the ride, the faster it goes. Losing the wave costs nothing, and it comes round again within a minute.

Simulated players (`tests/serpent.mjs`): over three runs the practised caught it in 18
visits of 24 and rode it all the way round in 15; newcomers caught it in 5 of 8 every time and stayed on for about 90 m
of 675. In a separate probe, practised players who never used the weight got all the way round in 0 of 8. The simulated
players know the exact line of the way
ahead, which a person has to read from the lights, so the practised numbers are likely too good.

### The comet

Space had the ring race and nothing else that asked anything. The comet asks for three things, one after another: to
read a pattern and be in the right place when it arrives; to stay in a shadow that moves; and to choose, between two
breaths of the sun, whether a spark is worth leaving the shadow for. Everything can be tried again at once, and the first
patterns are plain.

Simulated players (`tests/comet.mjs`): the practised went round the sun in 6 rides of 6, with 3 to 6 sparks and no
knocks. Newcomers reached the head in 5 of 6 after 2 to 5 knocks, and went round the sun in 1 of 6 within 170 seconds. Without
steering nobody gets up there (0 of 3). Boosting all the way cost a knock each time. The practised player finds the way
through each pattern exactly, which a person has to see for themselves, so those numbers are likely too good.

### The mystery: the giant's song

Four bells and three dark jewels stand before the sleeping giant on Frost. Each planet has a piece of
its song: three notes in the glass on Dune, only while the sun disc shines; three from the flowers on
Bloom, only for someone who stands still; three in the giant's own eye, after a third knock. The
stars, through Pebble's telescope, show which piece comes first. Each new game has its own song. The
notebook keeps what you have seen and nothing else; a hint comes only when its button is pressed. A
wrong try lights the jewels that were right, says how many, and costs nothing. Waking it puts a moon
in the sky for good.

### The ending

When all of Pip's and Bolt's quests are done a big lantern stands by the pad on Pebble. The player
lights it when they like: evening falls, Pip, Bolt and the creatures you have found dance, lanterns
rise, there are fireworks, and a last card shows what you have done and what is still out there.

### How it was checked

With simulated players (`tests/kit.mjs`): a practised one who sees things 0.25 s late, and a newcomer
who sees them 0.6 s late and slips one time in eight. These numbers are assumptions, not
measurements of children or of anyone else. No real person has tried any of it yet.
