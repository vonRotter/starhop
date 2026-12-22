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
