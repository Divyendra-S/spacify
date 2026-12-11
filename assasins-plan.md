# Assassin plan: sneak into rival towns, climb anything, take what's theirs

The plan for turning the Isles (`?isles`) into a stealth and parkour game: single player first, live multiplayer
after. Written 2026-12-11 from the research listed at the end. Step 1 (movement) is built: see "Progress".

**One sentence:** sneak into a rival floating town, climb anything, take what's theirs and get out without being
caught, while they try to do the same to yours.

The genre (parkour, social stealth, takedowns) is shared by many games; the names, look and story are ours. We don't use
another game's terms (no "hidden blade", "eagle vision", "leap of faith" and so on), characters or art.

## What the research showed

| Game or source | What it does | What we take |
|---|---|---|
| Assassin's Creed Unity | Parkour is two held intents, **parkour up** and **parkour down**: hold one while running and the character finds the way up the building, or back down to the ground. The team removed moments where the character "got sucked into" a move the player didn't choose. | Shift held is free-run up, C held is free-run down. The body never takes a move you didn't ask for. |
| Assassin's Creed Shadows | Some surfaces can't be climbed: you have to find real handholds. | Climbing follows real edges (ledges, sills, beams, roof rims), so a building is a route to read, not a wall to hold W against. |
| Assassin's Creed (first game, II, III) | Low-profile actions (walking) don't draw attention; high-profile ones (running, climbing) do. Guards have an awareness meter that fills. There's **notoriety** that rises with kills and theft, and you lower it by removing wanted posters. You blend into crowds or sit on benches. | The same split, guards' meters, a per-town notoriety, hiding in crowds and other spots. |
| Hitman | Guards notice you less when you're facing away. Some characters see through a disguise. | Guards notice you less from behind, and captains see through a disguise. |
| Watch Dogs (online hacking) | Another player invades your game looking like an ordinary passer-by. You have to find them among the crowd while they finish their hack. Invaders get caught when they **move differently from the crowd** (running, hiding in obvious places). | The live raid: the invader looks like one of the town's villagers; the defender has to pick them out. |
| Clash of Clans | Raid a copy of a player's base while they're away; they watch the replay and take revenge. | Offline raids on real players' towns, defended by their guards (see `ideas.md` and the last chat). |
| Motion matching (Ubisoft's For Honor, then Unreal and others) | Instead of hand-made blend trees, every frame or so the game searches a mocap database for the clip frame that best matches where you're going. That's why modern movement looks natural. Three.js has no motion-matching library: we'd write our own, and a brute-force search is enough at our size. | Step A5, only if blending clips isn't enough. |
| Free animation | Quaternius' **Universal Animation Library 1 and 2** are CC0 (free for commercial use). The free Standard versions have about 45 and 36–42 clips. Library 1 as a whole covers locomotion in 8 directions, jog, sprint and crawl (its pages don't say which of those are in the free part). Library 2's free part lists climb up 1 m, slides, jumps and lands, sword combos and knockback. Library 1's rig uses the **same naming as the outfits and base characters our Isles figures are built from**. **100STYLE** mocap is CC BY 4.0 (commercial use with credit). **LaFAN1** (Ubisoft) is non-commercial and can't be used. | Clips from both Quaternius libraries (free Standard versions only). |

## Why the walk looks like a robot today

Every move of the figure is worked out by hand in `src/people/suit.ts`. It's a procedural gait:
- Feet are planted and swung by formula.
- Each arm is a single swing angle.
- The chest twists on a sine.
- Breathing is a sine.

That gets the feet right, but a real body has none of that regularity. Weight shifts before a step, elbows bend and
lag, the head steadies itself against the bob, and starts, stops and turns all have their own shapes. No formula we
tune will match motion-captured movement. Better tuning isn't the fix; captured movement is, with our IK kept on top for
what clips can't know (slopes, stairs, where the hands must grip).

## The pillars

1. **Movement that looks real:** mocap clips, smooth transitions, feet that stick to the ground.
2. **Climb anything that has an edge:** every wall, roof, beam and rope is a route.
3. **Hide in plain sight:** crowds, benches, haystacks, tall lavender, the cloud fog; night and rain help.
4. **One hit from the shadows, a fair fight in the open:** takedowns are instant; getting caught means a real fight.
5. **Towns worth robbing:** loot builds up your own island, which others will then come for.
6. **Live raids:** the town's owner is there, looking for you in the crowd.

## Part A: movement (the robot fix)

- **A1. Clips.**
  - Bring in the two Quaternius libraries' free clips and rename their bones the way the Isles figures were renamed
    (`pelvis -> Hips`, and so on; `LICENSES/quaternius.txt`).
  - Keep only the clips we use, trimmed into one small file.
  - Same figures, same skinning, same shader: **no new shader programs**.
- **A2. Locomotion.**
  - Idle, walk, jog, run and sprint, blended by speed, with 8 directions for strafing.
  - Stride matching: each clip plays at the rate that makes its feet move at the ground's speed, so feet never skate.
- **A3. Transitions.**
  - Start, stop, turn on the spot, a quick 180° turn, and landings that scale with the fall (small dip, hard land, roll).
  - We have no start and stop clips: make them by blending the idle and walk clips with a short lean.
- **A4. Our IK on top.**
  - Keep the feet-on-the-ground IK from `suit.ts` as a correction layer after the clip, for slopes, stairs and steps.
  - The head looks where you look, the lean into turns stays, and the hands reach for ledges in Part B.
- **A5. Motion matching (only if needed).**
  - If blended clips still look stiff in turns, build a small motion-matching search over the same clips. Each tenth of
    a second, compare future path, foot positions and hip velocity against every frame.
  - Ours is a few thousand frames, well under a millisecond in JavaScript.
- **The villagers get the same clips.** They're `Suit`s too, so the whole town stops walking like robots at once. They
  stay posed only in view and at lower rates far off, as now.
- **The camera follows Assassin's Creed's style:**
  - pulled back and wider when sprinting, close when sneaking;
  - tucked in against a wall when hanging;
  - still sprung only on its offset from you, never its place in the world (AGENTS.md "The figure").

**Done when:** a side-by-side clip of walking, running, stopping and turning looks natural next to a real game.

## Part B: parkour

- **Ledges from what's already there.**
  - At load, the colliders (`boxes`' top edges, the `rings`' rims, `levels`' edges, the bridges' ropes and the
    lighthouse's gallery) become a **ledge map**: a grid of edges you can hang from, with corners and gaps marked.
  - Nothing is ray-cast against meshes each frame: the walker asks the grid for the edges near it.
- **Moves:**
  - run a few metres up a wall;
  - grab a ledge, hang, and shimmy along it, round corners;
  - climb up from a hang, or drop from a roof to hang off its edge;
  - jump from ledge to ledge (the jump aims for the edge in the direction you hold);
  - vault low walls and fences, and slide under beams (`SLIDE`, a clip we have);
  - balance along the rope bridges' rails and beams;
  - roll on a hard landing;
  - dive from a height into a haycart, an awning, a net or deep water, taking no damage.
- **Controls:**
  - Hold ⇧ while running to free-run up: climb, vault, wall-run.
  - Hold C to free-run down: drop to a hang, climb down, jump down to the ground.
  - Space jumps on its own.
  - Nothing climbs unless you hold ⇧, so you never stick to a wall you're walking past.
- **Fall damage** (a long fall hurts, a longer one kills) so heights matter. Rolls and dives are how you survive them.
- **Flight and towns:** flying (F) would make every wall pointless.
  - Each rival town has **ward lanterns** that pull fliers down inside its walls.
  - Put a ward out (climb to it, cut it) and that part of the sky opens.
  - Breaking in becomes a puzzle, and flight stays useful outside.
- **Clips:** we have `CLIMB_UP_1M`, jumps, lands and slides. Hangs, shimmies, vaults and wall runs aren't in the free
  clips we could see.
  - Our IK can make them: hands pinned to the edge and the body hanging and swinging under them, which is what procedural
    animation is good at.
  - Or the user takes clips from a free source and gives us the files (see Open questions).

**Done when:** you can get from the village square to the top of the lighthouse and down without touching a stair,
and it's fun.

## Part C: stealth

- **Guards:**
  - New villagers in armour (the eight figures, hues and a helmet), who walk patrols or stand posts.
  - Archers on some rooftops, so roofs are fast but not safe.
  - Captains who see through disguises.
  - Hounds that sniff out hiding spots.
- **Awareness, per guard:** a meter over their head fills while they can see you. How fast depends on:
  - distance;
  - whether you're in front or behind;
  - light: lanterns and lamp decals light you, dark doesn't;
  - your profile: walking is quiet, sprinting and climbing are loud;
  - rain, which dulls sight and hearing.

  Half full, they come to look; full, they chase and call others, and the town's bell rings.
  After a search, they go back.
- **Hiding:**
  - Walk in a crowd: three or more villagers walking or talking, and the villagers already do both.
  - Sit on a bench, stand at a market stall, lie in tall lavender, sink into the lake, or go into a house and shut the
    door.
  - In the cloud fog at a town's edge, you can't be seen at all.
- **Notoriety, per town:**
  - Kills, theft and being seen fill it.
  - Higher notoriety means guards recognise you sooner and more of them patrol.
  - Tear down posters with your face, or pay the town crier, to lower it.
- **Sense:** a key that briefly shows guards, loot and ledges through walls, with a cooldown so it doesn't replace
  looking.
- **Night matters:**
  - Lanterns are danger, and you can put some out.
  - Guards carry torches at night.
  - The day and night cycle (T) becomes a tool: wait for dark.

**Done when:** you can cross Haven's plaza at noon without being seen, by reading the crowd.

## Part D: fights

- **Takedowns** are one hit and silent, from:
  - behind;
  - above (dropping from a ledge or roof);
  - a hang (pulling a guard over the edge);
  - a haycart or a crowd;
  - two guards side by side, at once.

  Bodies can be found, which raises the alarm, so drop them in the clouds or the lake.
- **Open fights** when caught:
  - lock on, light and heavy strikes (the sword clips we have);
  - a parry with a tight window that turns into a counter-kill;
  - a dodge-roll, thrown knives, and a smoke bomb to break line of sight and run.

  Guards come at you one or two at a time, and a crowd of five is still deadly.
- **Your nine powers in a town:**
  - **Loud, and they cost a lot:** Supernova and Titan max out notoriety at once.
  - **Stealth tools:**
    - Time Stop: freeze the guards and slip past.
    - Pixie: crawl through a crack in a wall.
    - Skyhook: a grappling line up a tower.
    - Blink: across a gap.
- **Health:** you have health; at zero you wake at your last safe spot, and what you were carrying is lost.
- **Civilians:** hurting townsfolk who aren't guards maxes notoriety and costs you rewards. You're a thief, not a
  monster.

## Part E: single-player missions and the loop

- **The setup:** your village's skystone has been stolen and broken in three. Frostpeak, Haven and Mirrormere each hold
  a shard in their vault, behind their wards and their champion.
- **Mission types:**
  - **steal:** a vault, a shard, a relic, a captain's key;
  - **take down:** a captain, then the town's champion;
  - **free:** a villager held in a cell;
  - **sabotage:** cut an airship's mooring ropes, put out a town's ward lanterns, ring their bell at the wrong time;
  - **tail and eavesdrop:** follow someone through the town unseen and hear what they say (`talk.ts` bubbles), to learn
    the vault's code or the patrol's gap.
- **Loot** (coins, sky-iron, relics) builds up **your own island**: walls, guard posts, lanterns, traps, recruited
  guards and better gear (a quieter blade, more knives, a longer Sense).
  - This is the Clash of Clans half, and it's needed before multiplayer, because your island is what others will raid.
- **AI raids at dusk:** now and then a rival town sends thieves to your island. You defend it yourself, and your guards
  help. This is how the single-player game teaches defending.
- **Each town plays differently:**
  - **Haven:** busy streets and plazas, the best crowd town; airships to ride between districts.
  - **Frostpeak:** snow shows footprints, and frozen ponds are loud underfoot.
  - **Mirrormere:** water and rooftops, so swim under the boardwalks and climb the limestone columns.

## Part F: multiplayer (after single player works)

- **Live raids, after Watch Dogs' invasions:**
  - While a player is in their own town, another can invade it, looking exactly like one of its villagers (a figure,
    hair and hue from the same set).
  - After 20 seconds the owner is told "someone is in your town". The invader has to:
    - steal from the vault, or take down the owner, and get out;
    - **while moving like a villager**, because the owner is searching the crowd for someone who doesn't.
  - Caught: the invader loses and the owner gets a bounty. Escaped: the invader keeps the loot.
  - Rounds of 3–5 minutes. The clips are funny and tense, and that's what spreads.
- **Offline raids, after Clash of Clans:** when the owner is away, their guards and traps defend, and they watch the
  replay later and can take revenge.
- **Towns:** friends moor their islands together with rope bridges; later, town against town.
- **How, on Outlier's server** (`fpp`, read 2026-12-11):
  - Rooms, invite links, a seat kept 90 s through a refresh, movement at 20 Hz drawn 130 ms behind.
  - Proximity voice through Cloudflare's relay. The Isles runs as its **own process** on the same EC2, so a slow tick
    in one game never freezes the other.
  - **The crowd must be the same on both screens**, or blending in means nothing. The owner's browser runs the
    villagers and sends their places 10 times a second (72 villagers is about 4 KB/s), and the invader draws them.
  - **Ping:** Outlier's server is about 350 ms there and back. Hide-and-seek can live with that; a sword fight can't.
    Fights go straight between the two players' browsers over WebRTC (Outlier already connects players' browsers
    directly for voice), with the server only refereeing loot.
  - Offline raids need almost no network: fetch a town, send back the result and the replay.

## Performance (the rules in AGENTS.md hold)

- 60 fps, no shader program compiled after load (still 39), no allocations per frame.
- The clips are the same skinned meshes and the same material.
- Clip mixing runs only for figures in view, at the rates the villagers already use far off. Budget: all of the
  animation together under 1 ms of JavaScript a frame.
- The ledge map and patrol routes are built at load.
- Each guard checks for you alone, about ten times a second, against the collider grid. With 30 guards that's a few
  hundred checks a second.
- Awareness meters are one instanced draw, like the job diamonds.

## Build order (playable after each step)

| Step | What you can do once it's built |
|---|---|
| 1. Movement (A1–A4) | Walk, run, stop and turn like a person. The villagers do too. Needs the two free Quaternius downloads (CC0, about 15 and 17 MB). |
| 2. Parkour (B) | Climb, hang, shimmy, jump between roofs, vault, roll, dive into hay. Fall damage. |
| 3. Guards and stealth (C) in Haven | Sneak through Haven: guards, meters, hiding in crowds and spots, notoriety, night. |
| 4. Fights (D) | Takedowns of every kind, open fights with parries, the powers as stealth tools. |
| 5. Haven's mission chain (E) | Steal Haven's shard. Loot starts building your island. |
| 6. Frostpeak and Mirrormere | Their missions, wards, champions; the stone made whole. |
| 7. Your island under attack | Build defences; AI raids at dusk. |
| 8. Live raids (F) | Two players: one invades, one hunts. Then offline raids and replays, then towns. |

Step 1 comes first on purpose: if moving doesn't feel good, nothing built on it will.

## Progress

- **Step 1, movement: built (2026-12-11).** The clips came from Mixamo, not Quaternius: Mixamo has every move this plan
  needs, hangs, shimmies, climbs, wall runs, vaults, rolls and takedowns included (`LICENSES/mixamo.txt`). The raw FBX
  files stay off the repo; `scripts/moves.mjs` turns the ones `scripts/moves.json` names into
  `src/isles/people/moves.bin`. Idle, walk, jog, run and sprint blended by speed with stride matching; the jump's arc,
  a long fall, light and hard landings; a run's stop on either foot; our leg IK for slopes; the head turned to where
  you look. You and all 72 villagers, about 0.02 ms a figure, no new shader programs.
  - Left for later: strafing in 8 directions (third person turns the body to where it goes, so strafing doesn't show
    yet), turns on the spot and quick 180s as clips (the body turns in about a fifth of a second), a roll on landing
    (it comes with Part B's fall damage).
- **Step 2, parkour: the core is built (2026-12-11).** ⇧ held runs free. Holds are found among the colliders as they
  are, so every house, wall, stall, deck and tower can be climbed with nothing placed by hand: edges (box tops, wall
  tops, the rims of roofs, decks and the gallery) and faces (ring walls, box sides). Run up a wall, grab, hang braced or
  free, shimmy round, hop up and down a face, climb over the top, vault low walls and railings, roll out of a long
  drop. Roofs can be stood on (domes and cones). The lighthouse's "done when" works: from the ground up its face, under
  the gallery, onto it, over the railing and down, without a stair. Then: C held walks you off an edge into a hang from
  it; Space with a direction leaps from hold to hold (along, across gaps and doorways, up); falls hurt (a roll or deep
  water saves you; a lighthouse's height kills), health shown as a reddening edge, waking where you came in.
  - Left for later: hands pinned to the edge by IK, balancing along the rope bridges, haycarts and awnings to land in
    (none stand in the Isles yet: they come with Haven's guards), and the ward lanterns that stop fliers (with the
    rival towns, step 3 on).
- **Step 3, guards and stealth in Haven: the core is built (2026-12-11).** Five guards (two on the ring road, one round
  the fountain, posts at the clock tower and the bridge road), each with a meter over the head that fills by distance,
  where you are in their view, how you move (careful, walking, running, climbing, flying), the night and the rain,
  blocked by walls. Hidden among two villagers or at a market stall. Half full: they come to look; full: they chase,
  call the guards in sight of them, the bell rings, and they strike when close (fights come in step 4). They search
  where they lost you, then go back. Notoriety in stars raises how fast they see you and wears off. Z senses every
  guard through walls. Crossing the plaza by day works only from crowd to stall to crowd.
  - Left for step 3: archers on rooftops, captains who see through disguise, hounds, the sense showing loot and
    ledges, lanterns that light you and can be put out, torches carried at night, benches and lavender to hide in,
    posters and the crier to lower notoriety, and the bell rung from the clock tower itself.

- **Step 4, fights: the core is built (2026-12-11).** Ten more Mixamo clips (sword stance, two slashes, a heavy leaping
  slash, a parry, a blow taken, falls forward and back, a jump back, a knife's stab). Silent takedowns of guards who
  haven't seen you, from behind, two at once, and from above as you land; open fights with your sword (out only in a
  fight): the nearest guard comes in, the rest hold off, each blow telegraphed by its meter (white: parry it and they
  reel for a one-blow counter; orange: a heavy you must jump back from), three blows to put one down, and they block
  some. Bodies are found and raise the alarm. Loud spells max out notoriety and bring the whole watch; Time Stop freezes
  them; a pixie is hard to see. Every guard carries a sword. 60 fps with all five fighting, no new shader programs.
  - Left for step 4: takedowns from a hang and from a haycart or a crowd, carrying bodies to drop in the clouds or the
    lake, a lock-on camera, thrown knives and a smoke bomb, losing what you carry when you fall, and the civilians'
    rule (hurting them costs rewards: nothing is carried yet, so it waits for step 5's loot).
- **Step 5, Haven's mission chain: the first heist is built (2026-12-11).** E at the village's shrine tells the
  story (the skystone stolen and broken in three). Lift the belfry's key from Brandt, captain of Haven's watch (from
  behind him, unseen, or off him once he's down), climb the clock tower into its belfry (now open between its four
  posts) and take the shard: the bell rings and the whole watch comes. It's too heavy to fly with and the map won't
  take you while they chase you, so you lose them first; beaten, or fallen into the clouds, it's back in the belfry.
  Home, it goes on the shrine and the village pays 50 coins. Nineteen purses on Haven's stalls and tables: taken in a
  guard's sight, the alarm; lost if you're beaten, banked when you're home. Coins build the village up: a watchtower
  (40) and gates at the bridges (60) so far. 60 fps, 39 programs.
  - Left for step 5: more missions in the chain (tail and eavesdrop for the patrol's gap, free a prisoner, sabotage
    the airships' moorings), a captain who looks the part, carrying bodies, the civilians' rule now that there's loot
    to lose, more to build (walls, lanterns, recruited guards) and better gear to buy (a quieter blade, a longer Sense).
- **Step 6, Frostpeak and Mirrormere: built (2026-12-11).** Each has a watch of its own now (Frostpeak: up and down
  the way to the summit and a post at the square; Mirrormere: along the west and south boardwalks), and a champion by
  its shard (Ingrid at Frostpeak's cairn, Corvin on Mirrormere's west islet under the Halo): six blows to put down, half
  their blows blocked, and the shard can't be taken while they stand. Three ward lanterns round each shard stop fliers
  (70 m at Frostpeak, so you climb the mountain; 55 m at Mirrormere, so you swim out), and E puts one out. Frostpeak's
  frozen pond is loud underfoot; in Mirrormere's water you're hard to see. Shards in any order, one at a time; all
  three home, the stone is whole over the shrine (150 coins, fireworks). Notoriety is kept per town. 60 fps, 39
  programs.
  - Left for step 6: footprints in Frostpeak's snow, the vault and the eavesdropping missions, a champion with moves of
    their own (today they fight as guards do, only harder), and what the whole stone does for your island (step 7).

- **Step 7, your island under attack: built (2026-12-11).** At dusk, with a shard home, the town it came from sends
  three raiders over one of the village's bridges for it. One takes it from the shrine and runs; if they get back over
  the bridge, it's theirs again, and so it is if you leave the village while they're there. Put the runner down and
  it's back on the shrine (the next raider there may take it again); put them all down for 30 coins. Defences to
  build: the watchtower marks them and warns you; the gates hold them up; snares on the ways in each catch one, held
  reeling (one blow puts them down); the guard post brings two wardens, Garth and Tilda, who keep the shrine and go out
  together to fight raiders near it, and the runner anywhere. With every defence built, a raid is often seen off with
  no help from you. With no shard home, Haven's raiders come at half the dusks for the village's coffer instead, and
  the runner takes a third of it. Raiders reach the shrine at a jog, in about a minute. A raid costs nothing measurable
  (60 fps, the same 39 programs). (A wall across the way to the Mill had no gap for walkers; it has one now. The
  Lookout's bridge ended 3.8 m over the Lookout's ground, so nobody could walk off it there: the bridges' ends were
  found with their own decks counted as ground. They're on the ground now.)
  - Left for step 7: walls (the villagers walk round stones, not along a wall, so one would trap them as the Mill's
    did, and the gates already hold the ways), lanterns (the square has its lantern posts, and the watchtower already
    marks raiders), and raids that the wardens and traps defend while you're away (today a raid needs you home).

- **Fights and missions, redone (2026-12-11).** Played, the game had no point and no weight: one sword, one takedown,
  no fists, nothing to tell you what to do, and a blow given or taken meant little. Now:
  - Fighting is its own system (`combat.ts`) on 59 new Mixamo clips (punches, kicks, hit reactions, knockdowns,
    getting up, deaths, blocks, side steps, and seven takedowns authored as pairs: strangle, assassinate, brutal,
    uppercut, throw, slam, sword kill). Six weapons, switched with 1–6 or the wheel: fists (combos, knockouts), the
    wrist blade (quiet kills from behind, above, a ledge, a crowd, two at once), the sword, throwing knives, smoke
    bombs, magic. A click strikes, a right-click kicks through a guard or counters a white flash, Space jumps back
    from an orange one. Guards block a third blow in a row and swing back, so clicking on and on loses.
  - Weight: hit-stop, camera shake, sparks, knockback, reactions by where the blow lands, a health bar over whoever's
    in the fight, your own health bar, and being knocked down; a kill starts a streak (the next falls to one blow).
    Bodies can be searched for coins.
  - What to do: a first-time card, then Dorran in the village square trains you in five lessons (combo, guard
    break, counter, takedown, a bout), then gives contracts (eleven, paid in coins) alongside the skystone's story;
    the objective line, markers to the next place or target, and a journal (J).
  - Tested in the browser: the five lessons, a takedown from behind in Haven, searching the body, a sword fight with
    the whole watch (idle, they hurt you fast; fighting, you win only by reading them), knives, smoke, taking a
    contract. 60 fps, 39 programs.
  - Left: guards patrol alone, so a fight is often one at a time while the rest sprint in; groups of three on patrol
    would make fights bigger. Hit reactions to kicks from behind, carrying bodies, a lock-on camera.

## Open questions

- ~~Clips the free sets don't have~~: answered, Mixamo (see "Progress").
- **Name:** the working title is ours to pick; it can't use another game's name.
- **The old space game's five figures** (`cast.ts`) keep the procedural gait for now; this plan is for the Isles only.

## Sources

- Assassin's Creed Unity's parkour: [GameSpot](https://www.gamespot.com/articles/assassins-creed-unity-completely-rebuilds-the-seri/1100-6421616/), [Kotaku](https://kotaku.com/assassins-creed-unity-is-bringing-back-the-series-great-1596479794)
- Assassin's Creed Shadows' handholds: [GamesRadar](https://www.gamesradar.com/games/assassin-s-creed/assassins-creed-shadows-has-unclimbable-surfaces-that-force-you-to-find-physical-handholds-because-ubisoft-wants-to-be-more-thoughtful-about-parkour)
- The series' stealth: [Ubisoft, "The evolution of Assassin's Creed's stealth"](https://news.ubisoft.com/en-us/article/1hges9IWLOmNAFpiavYmKl/the-evolution-of-assassins-creeds-stealth), [Game Developer on social stealth](https://gamedeveloper.com/design/why-assassin-s-creed-series-isn-t-social-stealth-and-what-to-do-about-that-)
- Watch Dogs' online hacking: [Xbox Wire](https://news.xbox.com/en-us/2014/06/02/games-watch-dogs-one-on-one-multiplayer/), [GamingBible](https://www.gamingbible.com/features/games-the-social-stealth-of-watch-dogs-was-perfection-in-a-flawed-game-20200527), [Watch Dogs Wiki](https://watchdogs.fandom.com/wiki/Online_Hacking)
- Motion matching: [Ubisoft La Forge, learned motion matching](https://www.ubisoft.com/en-us/studio/laforge/news/6xXL85Q3bF2vEj76xmnmIu/introducing-learned-motion-matching), [Unreal Engine docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/motion-matching-in-unreal-engine), [an MIT Unity implementation](https://github.com/JLPM22/MotionMatching)
- Free animation: [Universal Animation Library](https://quaternius.itch.io/universal-animation-library), [Universal Animation Library 2](https://quaternius.itch.io/universal-animation-library-2), [100STYLE](https://ianxmason.github.io/100style), [LaFAN1's licence](https://github.com/NeoZng/LAFAN)
- Outlier's server: `fpp` (`server/src/index.ts`, `AGENTS.md` "Other players", `VOICE_SCALING.md`)
