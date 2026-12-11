# Notes for anyone changing this game (people and coding agents)

Coding agents load this file on every change (Claude Code reads it through `CLAUDE.md`). Keep it short and keep it true:
if you change something it describes, update it in the same commit. The long-range design is in `PLAN.md`.

## What this is

LONG LIGHT, a browser space game in Three.js (TypeScript, Vite). Today it's the vertical slice: one star system at
one-tenth real scale. Aurelia (an ocean planet, 600 km) has a ring of rocks (the Shoals). Vesk (a moon, 110 km) orbits
at 36,000 km and has a landable quadtree surface. The game opens on a camera tour (a 60× time-lapse). You fly to Vesk,
land at the Cistern base, walk in through an airlock, ride a lift 60 m down to a lava tube, and fly off again. Act I's
first jobs follow (a crash site, ice cores, a gate run, Vesk Station, the old town 1.8 km west), then the Glint: a
sphere in a gap in the Shoals that takes you to the Cinder system and its black hole, and back. The old town's middle is
under a glass dome with air in it: a painted sky, haze, a meadow rolling up into wooded hills, a pond, trees and
flowers (see "The dome"). Every house there can be gone into, and there are things to throw about, a football pitch,
trampolines and fireworks (see "The houses"). On foot you're one of five figures (Tab: the astronaut, a wizard, a
ninja, a knight, a cyborg) and you have magic: you fly, cast bolts, lift things from afar, blink, slam the ground and
slow time (see "Powers"). Sixteen townsfolk live under the dome, and five of them have jobs for you, with a
festival when they're all done (see "Townsfolk and jobs").
`npm run dev` serves it on http://localhost:5174 (`?town` starts on foot just inside the dome's west gate, as C on the
title does; `?isles` opens the Isles instead, a walk of its own: see "The Isles"); `npm run check` type-checks.

## Performance comes first

It has to hold a steady 60 fps without heating up a MacBook. Measured at 1280×760 (Apple M5): the tour runs about 60
draw calls and 1.35M triangles; inside the base, 25–70 draws; at Cinder, about 56 draws. Under the dome, at a Retina
screen's top ratio of 1.5 (1920×1140), with the figure in view: 140–320 draws and 3.2–5.5M triangles, and no frame in
240 over 16.7 ms anywhere, the heaviest view (from the south-west hill's top over the town) included: uncapped, it
takes about 11 ms. That view is bound by its pixels, so it's the one to time after a change to the grass, trees, sky or
lamps. On foot on Vesk in daylight the counts include the sun's shadow pass and the figure: on open ground 45–145
draws and 3.4–4.7M triangles, up to 185 draws and 5.4M with the Cistern and the town in view, and no frame over 17 ms
(the rocks are about 0.4M, nearly all of it collapsed to nothing in the vertex shader). The figure is one draw of 300k
triangles, and one more in the shadow pass: 0.2–0.7 ms a frame. Flying over the town at 25–45 m: 145–170 draws and
2.7–2.9M triangles; casting adds about 0.3 ms of JavaScript a frame. The townsfolk cost about 0.07 ms of JavaScript a
frame and, at ratio 1.5, 0.5–1 ms of GPU with the whole crowd in view (the festival in the square). In a house's room at ratio 1.5: 100–135 draws, no
dropped frames, and uncapped 6–7 ms with its door shut, 12–15 ms with it open (the outside through the doorway). There
are 65 shader programs, and none compile after load. Check new work against those numbers.

### Where things are

- `src/view.ts`: the renderer and composer, the camera and the floating-origin `root`.
- `src/world.ts`: everything built at load.
- `src/game.ts`: the state machine and the frame.
- `src/space/`: the clock, bodies, orbits and gravity.
- `src/terrain/`: the quadtree and the worker tiles; `scatter.ts`, the rocks on the ground; `boulders.ts`, the big ones.
- `src/base/`: the Cistern, with its layout, meshes, colliders, doors and lift.
- `src/people/`: the figure (`cast.ts`: the five models and their magic's colours; `suit.ts`: its shader, the gait and
  the retargeting; `moves.ts`, the Isles' mocap clips) and walking (`walker.ts`: moving, jumping, flying, the first-
  and third-person cameras). `scripts/moves.mjs` makes the clips' file.
- The townsfolk and their jobs: `src/city/folk.ts` (the people, how they walk and what they say), `src/city/jobs.ts`
  (the jobs, their rings, wisps and targets, and the diamonds over heads), and the town's part of `game.ts` (E to talk,
  the objective line, the speech bubble).
- Your powers: `src/fx/magic.ts` (their light: sparks, bolts, the beam, the shockwave), the walker (flight, blink,
  slam), `play.ts` (blasts, telekinesis) and the powers section of `game.ts` (keys, aiming, what a bolt hits).
- `src/flight.ts`: the tour, the pilot (flight, hover, landing, autopilot, boost) and the camera director.
- `src/input.ts`: keys by `e.code` and the mouse by pointer lock (raw movement), shared by every mode.
- `src/story/props.ts` and the story section of `game.ts`: Act I's jobs, objectives and the visor marker.
- `src/render/shadows.ts`: the sun's shadows. `src/render/lit.ts`: the shared lit material and the `Builder`.
- `src/city/town.ts`: Vesk Station, the old town; `houses.ts`, its houses. `src/space/glint.ts`: the Glint and Cinder.
- The houses' rooms and the things to do in town: `src/city/homes.ts` (doors, rooms, their light), `src/city/play.ts`
  (loose things and their physics, the pitch, trampolines), `src/fx/fireworks.ts`.
- The dome (`src/city/`): `relief.ts` (the lie of the land), `dome.ts` (its sky, glass, wall and gates), `air.ts` (its
  light and haze), `garden.ts` (what grows where), `grass.ts` (the grass and flowers), `trees.ts`, `pond.ts`.
- `src/audio/sound.ts`: every sound, synthesized (no files). `src/ui/map.ts`: the map (M).
- The Isles (`?isles`, `src/isles/`): `isles.ts` (the entry and its frame), `shape.ts` (the lie of the land, where
  everything stands, the colliders), `look.ts` (the light, the sky's colours, the shared lit GLSL), `land.ts`, `village.ts`,
  `flora.ts`, `water.ts`, `sky.ts`, `life.ts` (halos, the fire's flames, sky lanterns), `night.ts` (the hour: dusk and
  night's colours, the sun's path, the moon, stars, galaxy and aurora), `folk.ts` (who you can be, and the villagers;
  their models are `people/`), `talk.ts` (what they say, and answers to what you say), `regions.ts` (Frostpeak's,
  Haven's and Mirrormere's things), `atlas.ts` (the map and travel), `rain.ts` (rain, and Frostpeak's snow), `spells.ts` (your magic),
  `watch.ts` (the rival towns' guards: what they see of you, and where they go), `combat.ts` (every fight: your
  weapons, blows, counters, kills and takedowns, who swings when, health), `missions.ts` (Dorran's training, his
  contracts, the journal, the markers), `heist.ts` (the heists: Haven's key, the three shards, wards, purses, the
  village built up with them, and the raids on it).

### The frame (`src/game.ts`, `src/view.ts`, `src/post.ts`)

Scene into one half-float buffer (its depth a texture) → bloom → finish (ambient occlusion, sun lens flare, light
shafts (the Isles only: `uRays`, 18 taps toward the sun over the bright sky; skipped at 0), ACES tone mapping, grade,
vignette, grain) → FXAA.

- The ambient occlusion is worked out in the finish pass from the depth (one pass, 16 taps, within 150 m only, and
  mostly in the shade: where the sun falls directly it hardly shows; not under the dome, except in a house's rooms
  (`uIndoor`), where it reaches 28 cm and is softer). `depthW()` there gives the distance back from the depth (see
  "Depth").

- No multisampling and no `antialias: true`: on Metal a multisampled half-float buffer flickers black. FXAA does edges.
- No `OutputPass`: the finish pass already tone-maps. Put new screen effects in the finish shader, not a new pass.
- Only the resize handler and `adaptive()` call `setPixelRatio` / `setSize`.
- Keep the 60 fps cap at the top of the animation loop, and don't start a second `requestAnimationFrame` loop.
- Bloom's threshold is high (2.2): only truly hot things glow (sun, engines, the sea's glint, lamps' bulbs). Don't
  lower it to make something glow; make that thing brighter.

### Scale, time and the floating origin

- One-tenth scale, real units: metres, seconds, m/s². `src/space/units.ts` has the bodies.
- The universe clock (`clock.t`, float64 seconds) drives every orbit and spin. Time warp multiplies sim time only.
  The game picks the warp level and limits it near the ground.
- The world is centred on Aurelia, in float64. **The camera never moves from the origin.** `root` (in `view.ts`) holds
  the world and is shifted by minus the camera's world position each frame. Three's CPU matrix maths is float64, so
  the GPU only sees eye-relative numbers.
- Anything that writes its own positions must write them camera-relative and live in `scene`, not `root`. Today that's
  the terrain, trails, dust, plume and sky.
- The Cinder side sits at `CINDER` (4 million km out). Going through the Glint moves the ship there and swaps what's
  shown (`setRealm` in `game.ts`): never two skies or two sets of bodies at once.
- The old town has its own frame (`townPos`/`townQuat` in `world.ts`), upright for the moon 1.8 km from the Cistern;
  its colliders are converted into the Cistern's frame for walking.
- Never put a world position (millions of metres) into a float32 attribute or uniform.

### Bake once, look up every frame

Planet colours, relief, clouds, Vesk and the sky are painted into cube textures once at load (`bakeCube()` in
`src/bake.ts`). Expensive noise belongs in a bake or a terrain worker, never in a per-frame shader. The CPU's crater
noise (`src/terrain/noise.ts`) emulates float32 so the ground you land on matches Vesk's bake.

### Terrain (`src/terrain/terrain.ts`)

One instanced draw for the whole surface. Each tile is a 33×33 grid whose heights come from two float texture arrays
(1024 layers, LRU-evicted), and tiles are built in Web Workers. A tile splits at 2.5 of its widths, down to level 13
(about 0.7 m quads).

- New ground features are **stamps** in `src/base/layout.ts`: flatten, berm or pit. Don't add meshes that fight the
  terrain.
- Rocks (`src/terrain/scatter.ts`) are one more instanced draw over the terrain's own tiles within 100 m (the terrain
  puts those first: `rockTiles`). Nothing is stored: each rock is worked out in the vertex shader from a hash of its
  tile and number, sits on the tile's own triangles, and collapses when it would be under a pixel. Its size follows a
  power law whose floor grows with the tile, so every quadtree level shows the same rocks over a given size. Cleared
  ground (the Cistern's apron, the town) is `scatter.clear()`. Only rocks over 7 cm cast shadows. They have no
  colliders, so they stay under 0.42 m.
- Boulders (`src/terrain/boulders.ts`, 0.8–3.8 m) need colliders, so they're placed on the CPU: within 160 m of the
  camera near the Cistern, from a hash of 10 m cells in the base's frame, on the terrain's own height, a few frames'
  worth of new cells at a time. Their discs go to the walker (`WalkWorld.rocks`). They share the rocks' lighting
  (`ROCK_FRAG`).
- If `terrain.stats.building` sits at a constant value while the level stops rising, the atlas is too small.

### Depth: the scene spans 5 cm to 2 billion metres

The depth buffer is reversed and float (`reversedDepthBuffer: true` in `view.ts`): 1 at the near plane, 0 at the far,
so near and far both keep their precision. Distance from a depth `d` is `n·f / (n + d·(f − n))`. Never write
`gl_FragDepth`: it turns off the GPU's early depth test and Apple's hidden-surface removal, and every hidden pixel is then
shaded in full (a logarithmic depth buffer did this, and cost a third of the frame). The `LOGDEPTH_*` chunks in
`src/glsl.ts` are left over from it and do nothing now. Shadow maps compare with `GreaterEqualCompare`. A shader that
discards (leaves) draws after the solid scene (`renderOrder` 1), so the solid scene's hidden pixels are still removed.

### Lights

The only lights are the sun (directional), Aurelia's reflected light, a soft fill from the camera, and ambient.
Changing their intensities is fine (indoors the sun goes to 0). **Never add or remove a light mid-flight**: it
recompiles every material, which freezes the game.

The sun casts shadows on Vesk (`src/render/shadows.ts`): two cascades (110 m and 900 m half-widths), rendered when
you're within 6 km of the ground in daylight. Camera layers pick what casts: `castShadows(group)` puts solid meshes on
them by size (under 25 cm nothing, over 3 m the far cascade too); `castAsOne(group)` merges a ship into one depth proxy;
the terrain and the rocks have their own depth stand-ins (`addGround`). Custom shaders call `sunShadow(p, n)` from
`SHADOW_GLSL`; built-in materials are wrapped in `receiveShadow()`. `warm()` renders into both targets at load (a
cascade sampled before it's been rendered into is a GL error). Shade isn't black: it gets 2.5% of the sun and the
sunlit ground's glow, and among the town's buildings a bounce off the sunlit walls and streets (`litMaterial`'s
`bounce`, and the terrain's `uTown`). On foot in shade the eye adapts (exposure up to 1.3 over a second or so); in
daylight the sky's
stars dim to 4%, as they would for an eye adapted to the ground.

Base lamps, floodlights and cave lights are **light decals** (`src/render/lamps.ts`): a 16-entry uniform array of the
lamps nearest the camera, read by the terrain and base shaders. Only lamps whose reach is in view get a slot, and a
lamp has a zone: under the dome only its own lanterns count, and they're out by day (every pixel loops over the 16, so
empty slots are the cheap ones). Intensities are calibrated so a wall 2 m from a lamp
reads about 1. Anything brighter blows out under bloom, so check new lamps against that. Things that glow (engines,
bulbs, screens) are bright `MeshBasicMaterial`s and bloom.

### Shaders and materials

- Create every material at load. `main.ts` precompiles with the composer's HDR target bound: three keys programs on the
  output colour space, so compiling with no target builds the wrong variants and they all compile again on the
  first frames.
- Something that appears later: add it at load with `visible = false`. The interior, suit, plume, gear and hover jets
  all work this way.
- At runtime change uniforms, not what a program is built from (no `needsUpdate`, no toggling `transparent`/`side`).
  The atmosphere has two meshes (outside / inside) for this reason; we just show one.
- No NaNs: guard `normalize`, `sqrt`, division and `pow` in GLSL (`pow` of a negative is undefined). One NaN pixel
  becomes a black square under bloom.
- Base surfaces share one program (`litMaterial` in `src/render/lit.ts`). The `Builder` merges every wall into one mesh
  per material. `litMaterial(..., town = true)` is the town's program: the `Builder`'s `surf` picks a surface type
  per vertex (`SURF`: facades with precast panels, joints, dust and lit windows with reveals; dirt; streets with
  rovers' ruts), all drawn in the shader with no textures and no extra geometry. The plain material also works on an
  `InstancedMesh` (rovers, people).

### Geometry and draw calls

- Many copies of one thing: `InstancedMesh`. The belt is ~2800 rocks in 8 draws; rocks tumble in the vertex shader.
- Things built from many still parts are merged by material: the town by `Builder.meshes(material, 100)` (one mesh per
  100 m cell, so it's culled by cell), a ship by `Ship.merge()` (its gear apart, as it comes and goes).
- Keep triangle counts tiered: detailed meshes only for the few big or close things.
- Transparent surfaces (clouds, atmosphere, rings, trails, plume) are few and drawn in a set `renderOrder`; keep it
  that way.

### The dome (`src/city/`)

Under it the look is a painter's, after Small Magic v2.2.1 (MIT, `LICENSES/small-magic.txt`: take code only from
v2.2.1 or earlier, never its art). Outside, Vesk stays airless.

- Light and haze are in `air.ts`. Small Magic's units are ours ÷ `K` (3.4 / 1.22), so its colours are scaled by `K`.
  Inside, bloom's threshold is scaled by `K` and the finish blends to Small Magic's tone curve (`uLook`).
- The land is one function, `domeRelief()` in `relief.ts`: the town's cross of blocks level, the meadow round it rolling
  up into hills that bury the wall's foot, a higher hill in the south-west, a pond's hollow in the north-east, and the
  avenues to the gates in cuttings. The terrain's workers add it (the `'dome'` stamp), the town stands its houses and
  trees on it, and the grass reads it baked (`uRelief`, via `domeGround()`, only outside the town's cross). Change the
  land there and nowhere else, or what you walk on and what you see part.
- What's where on the ground (paving, earth paths, flower beds, how well grass grows) and the meadow's colours are
  painted into two textures at load (`garden.ts`); the terrain, the grass and the flowers read them.
- Grass and flowers (`grass.ts`) are instanced blades in tiles that repeat round the eye, each tile at least twice its
  fade's reach. A tile's blades are sorted into square chunks, each its own draw, culled and moved to the copy nearest
  the eye every frame (`updateMeadow`); the vertex shader also drops blades outside the view or the fade.
- Trees (`trees.ts`): crowns of leaf dabs (quads shaped in the fragment shader), in 96 m cells with every leaf within
  50 m and a lighter set beyond, and a cheaper set again for their shadows. Trunks are part of the town's mesh. Four
  kinds (`TREE`): the town's round trees, and in the woods pines (needle dabs), bushes and lighter, hollow-crowned
  trees; the woods have cells of their own. A dab smaller on screen than `uDabLod` is drawn as a plain blot. About 470k
  dabs near, 250k far and 140k for the shadows: the trees are the dome's biggest cost after the grass.
- Half the houses are half-timbered (`houses.ts`: studs, rails, braces and gable struts, boxes in the town's mesh). The
  wall's inner face is ivy (`LOOK.ivy`). Lamps are iron lantern posts, merged into the town's mesh and its glow.
- A window's glass (`LOOK.glass` in `lit.ts`) shows a room behind it by interior mapping: the eye's ray through the
  pane meets a box of a room (walls, a dado, a picture, floorboards, a ceiling, curtains), each window's own; dim by
  day, and by night half of them lamplit. No geometry and no textures.
- One green out of the square (`garden.pitch`) is a football pitch, mown short; the town keeps its trees off it.
- The pond (`pond.ts`, after Small Magic's water) is one disc at the town's level, drawn where the ground under it is
  lower, so its shore is wherever `domeRelief()` brings the land down to it.
- Clouds' shadows (`cloudShade()` in `air.ts`) cross everything lit under the dome.
- The dome's sky (`dome.ts`) is painted per pixel and drawn first, so everything outside it fails the depth test.
  Its skyline (mountains, downs, woods: noise of the azimuth only) is baked at load into a 4096×1 strip (`bakeRidges()`),
  and clouds stop early where they'd be clear.
  Woods are painted along the glass's foot to fill the gaps between the real ones; they fade out within 80 m of the eye.
  The sky is direction-only, so from above the wall's top (flying, a trampoline's throw) the eye looks down at the
  glass's foot: from 11 m up, below the horizon blends to land painted on a plane at the town's level (fields and woods
  in the haze of distance), and the woods on the glass's foot go. From the ground none of it is drawn.
  From inside (`terrain.enclosed`) the terrain draws outside tiles only where a gate's mouth could show them
  (`terrain.windows`), and the background is the haze's colour. A tile wholly inside the wall splits no further than
  level 11 (`terrain.flat`): the floor's level, and drawn by its shader.

### The houses (`src/city/homes.ts`, `play.ts`, `src/fx/fireworks.ts`)

- Every house's door is one instance of one draw (`Homes.doors`), hinged and swung inward; the house's wall has a hole
  cut for it (`holed()` in `houses.ts`). Its ground floor is a furnished room, built (`furnish()`, a few milliseconds,
  from the house's own measure and seed: its windows where its windows are) when you come within 7 m of its door. Only
  one room exists at a time, and the last four are kept. The house's own collider box is switched off (`Box.on`) while
  its room's walls, furniture, floors and ceiling are the walker's (`WalkWorld.house`, `levels`, `ceils`).
- A room is lit as a room is, all in its own shader (`homeMaterial`, `ROOM_GLSL`, shared by the suit and the props):
  the sun through each window (and the open door) as a patch cut by the glazing bars, worked out from the openings'
  rectangles and dappled by the shadow map where the ray leaves the room; the sky and garden through each opening; up
  to four lamps; and all that bounced round the room, worked out once a frame on the CPU and tinted by the room's own
  colours. Sunbeams are one box inside the walls, drawn from inside (`shaftMaterial`): each window's beam is its panes swept along the sun, and how much of the eye's ray is in it is worked out exactly, not marched. Inside,
  the eye adapts (exposure 1.5) and there's no haze.
- Seen from inside a room, the outside is drawn only where the open doorway shows it, and not at all with the door shut
  (`Homes.outlook()`, and the end of the frame in `game.ts`: everything but the room, the doors, the loose things and
  you is hidden for the main pass, after the shadow pass, which still needs it). Behind the room's walls it would cost
  as much as the room.
- E works the door, the lights, the radio (a little band made up as it plays: `sound.radio()`), the stove, and the bed
  (you sleep half a Vesk day: `clock.t` jumps 4.2 days while the screen is dark).
- Loose things (`play.ts`): chairs, pillows, cushions and plants come with a room; crates and barrels stand by doors;
  balls lie on the greens. Each kind is one instanced draw. Its own small rigid-body sim in the town's frame (box
  corners or a sphere against the ground, floors, the town's boxes and trees, the room's walls; impulses with
  friction; asleep when still). E picks up, a click throws (or kicks a ball at your feet); walking into things shoves
  them. The pitch has goals that cheer and set off a salute; trampolines throw you up to about 18 m (hold Space), and
  past 6 m/s the figure flips.
- Fireworks: every spark is a point in one draw whose path (drag and gravity, exact) is worked out in the vertex shader
  from where, when and how fast it started; sparks are written to a ring buffer and only the written part is uploaded
  (`Sparks` in `fireworks.ts`; your magic has its own).
  A burst lights the town through one light decal. E at the cart in the square starts a show.

### The figure (`src/people/`)

- The suit is a model: `src/people/astronaut.glb`, Grab3D's "Astronaut in Spacesuit" (CC0, AI-assisted; see
  `LICENSES/astronaut-grab3d.txt`). One skinned mesh of 300k triangles on a 24-bone humanoid rig, with 2K colour,
  roughness/metal and normal maps; 14 MB (the townsfolk's light copies are another 9 MB). `buildWorld()` starts loading it first and
  `dress()`es the walker with it. Its own walk and run clips aren't used. If it fails to load, you walk unseen.
- It's drawn with our own shader (`suit.ts`): GGX on its maps, lit as the base or the dome would light it, dust on the
  boots, the gold visor sharpened to near a mirror (the maps have it rough). Outside, its white is held just under
  bloom's threshold in the raw sun. The shadow pass needs the skinned depth program, so `warm()` in `shadows.ts`
  compiles one, and `main.ts` shows the suit while it precompiles.
- The gait is procedural, not clips, on a skeleton of our own that nothing draws: feet are planted in the world and
  swung to where the body will be, a walk's foot down 60% of its stride and a sprint's a fifth, rolling heel to toe
  (the toes stay flat); two-bone IK puts the legs on them, the hips drop a few centimetres to reach, and the body
  leans and banks. Low gravity lengthens the stride. `dress()` gives our skeleton the model's proportions (each leg's
  own lengths and ankle height: the rig isn't symmetrical), and `retarget()` turns the model's bones to match ours
  every frame, its A-pose's limbs first turned to hang straight as ours do.
- On the Isles the figures move by motion capture instead (`Suit.moves`, `moves.ts`; the gait is still what flies,
  casts and waves). The clips are Mixamo's (`LICENSES/mixamo.txt`), sampled by `scripts/moves.mjs` from FBX files
  that stay off the repo (`scripts/moves.json` names them, trims them and says which loop) into one file,
  `src/isles/people/moves.bin` (88 clips, about 2.5 MB): each bone's world turn per frame, in the figure's frame, as Int16.
  `dress()` maps them onto a figure by their rest poses (its limbs straightened as for the gait). Standing, walking,
  jogging, running and sprinting blend by speed, each played at the rate that keeps its feet from sliding (one phase
  for all, from the left heel's strike: footsteps fall on the strikes); the jump's clip follows the jump's arc by how
  fast you rise or fall, a long fall flails, a landing plays a clip (a hard one from high up), and letting go at a
  run plays a run's stop (on whichever foot is ahead: the clip and its mirror), its feet held where they land. Our
  leg IK goes on after, for slopes and steps (the ankles to the ground, the hips down to let the lower reach), and the
  head, neck and chest turn to where you look. About 0.02 ms of JavaScript a figure.
- Third person is the default, over the right shoulder, and pulled in by what it would go through (eased over a few
  frames; at once only if the camera's in something); V switches (remembered in `localStorage`). Only the pivot's
  offset from you is on a spring, never its place in the world: a spring on a moving point trails 2v/k (metres in a
  fall or at flying speed, and a little more or less each frame when frames come unevenly, so you judder on the
  screen). In first person the suit still casts its shadow.
- Moving accelerates and stops on exponential curves (from a run, over a runner's last steps, about 0.75 m); jumping has coyote time, a buffer and a short hop if you let go.
- Besides the ground and the Cistern's floors, the walker stands on `levels` (a room's floor, furniture, a trampoline:
  a rectangle or disc on the town's tilted plane, or a dome or cone of a roof; `bounce` throws you back up) and stops its head on `ceils`; the third
  person camera keeps 45 cm under a ceiling, clear of its beams. `rings` are round walls with doorways (`Ring`: a
  house's or a tower's, from `y0` to `top`), held against by you and the camera alike.
- There are five figures (`cast.ts`), all Grab3D's (CC0, AI-assisted; `LICENSES/astronaut-grab3d.txt`,
  `LICENSES/characters-grab3d.txt`), all on the same 24-bone rig, so one gait drives any of them. Only the one you are
  is loaded (whoever you were last: `localStorage` `ll-char`); Tab fetches the next and `dress()`es again (the last
  one's mesh and maps are freed; its maps go to the GPU at once). Same material, same program: per figure only
  uniforms change (`uVisor`, the astronaut's mirror visor; `uWhite`, what the raw sun is held to). The first frame of
  a new figure costs about 45 ms (its geometry going up).

### Powers (`src/fx/magic.ts`, `walker.ts`, `play.ts`, the powers section of `game.ts`)

- F flies (not in the Cistern): where you look, Space up, C down (on the ground: land), ⇧ fast (30 m/s). The body tips
  into its line as it speeds up (upright climbing, head first diving), banks into turns, and trails motes; the legs
  trail and the arms take a flier's pose (`Drive.fly`). Under the dome you're kept 2 m inside the glass (`keepToDome()`, the town's
  frame; the wall below its top is the walker's ring, `ring.top`); from outside, 2 m off it. At most 600 m up.
- A click (or R) is a bolt, unless you're holding something or there's a ball at your feet: an orb from your right
  hand to what's under the middle of the view, trailing sparks, bursting on whatever it meets (`solidAt()`: the
  ground, every collider, the glass, the loose things) and blasting them away. G lifts the loose thing you look at
  (with nothing solid in between) by telekinesis: a damped spring holds it in the middle of the view, a beam of two
  twisting strands to it from your hand; a click flings it. Q blinks up to 24 m along the view, short of anything
  solid. X slams: from the air, a dive; on landing (or at once on the ground), a ring of light along the ground and a
  blast. T slows the world (not you) to a fifth for 8 s: the finish pass drains and cools the colour (`uSlow`).
- All of it is built at load and warmed in `main.ts`: the sparks (the fireworks' `Sparks`, a second instance), the
  orbs (one instanced draw), the beam and the ring (a draw each, shown only when in use), and three light decals
  (zone 1, so they count under the dome and out). Two programs more than without. The figure's edges glow in your
  magic's colour (`uAura` in `suit.ts`) while you fly, cast or slow time.

### Townsfolk and jobs (`src/city/folk.ts`, `jobs.ts`)

- Sixteen people under the dome, each one of the five figures in a light copy of its model (`src/people/folk/`: 20k
  triangles against 300k, 1K maps against 2K; 1.6–2 MB each, all five loaded at start). Made from the figures with
  meshoptimizer's `simplifyWithAttributes` (in `node_modules`), the clips dropped and the maps scaled down; see
  `LICENSES/characters-grab3d.txt`. Each person is a `Suit` of their own (its own skeleton, the same gait as yours, a
  material of their own on the same program); the clones of one figure share its geometry and maps. `uHue` in
  `suit.ts` turns a figure's colours (not skin's, gold's or greys'), so two of the same figure look like two people.
- Unlike you they're frustum-culled (a sphere round the figure at rest). Drawn within 170 m of the eye; posed only in
  view, every frame within 45 m, at 30 Hz to 90 m and 15 Hz past it. `warm()` in `main.ts` draws them all once at load
  so their meshes and maps are on the GPU before you see them.
- Six keep to a spot (the jobs' givers: `Jobs.givers`); ten walk the lanes between the crossings, keeping to the
  right, and stop now and then. They face you when you're near, step aside if you walk into them, run from a blast
  and are thrown by a close one (bolts stop on them: `folk.hit` in `solidAt()`), wave, and talk: a line over the
  speaker's head (`#bubble`). Colliders are the town's boxes and discs, bucketed in 8 m cells.
- E talks (`folk.nearest`): to a giver, it starts their job (one job at a time; starting another drops the last); to
  anyone else, small talk. Under the dome the objective line and the marker are the town's (`jobs.objective()`,
  `jobs.target`): the job under way, or the nearest giver with a gold diamond over their head.
- The jobs: Pip's loop (12 rings round the dome, flown, timed), Old Bram's wisps (8, one up under the glass; they shy
  from you), Sable's targets (10 over the pond in 45 s, with bolts), Coach Dunn's hat-trick (`play.onGoal`), Mara's
  crates (3 crates or barrels at rest in the ring by her stall). Mayor Odette in the square introduces them, and when
  all five are done throws the festival (the crowd comes to the square along the lanes, and a fireworks show).
  What's done and the bests are in `localStorage` (`ll-jobs`); the credits they pay go into the save.
- The rings, the wisps and targets' hearts, and the diamonds are three instanced `MeshBasicMaterial` draws (no new
  programs), made at load and shown only while in use; sparkle is the fireworks' `Sparks`.

### The Isles (`?isles`, `src/isles/`)

A second place, not part of the story: a village on a floating rock over a sea of cloud, an hour before sunset (N, or
the button, turns it to a clear night and back), to walk round as one of its villagers (see below), with three hamlets on isles
of their own joined to it by rope bridges: the Market (east: stalls, a well, the band's tent), the Mill (north-west: a
windmill whose sails turn, a field of lavender) and the Lookout (south: a lighthouse whose lamp sweeps, with a stair
inside up to its gallery). Two more are out on their own, to fly to: the Grove (north-east: a great tree in blossom,
lanterns and a swing in it, standing stones with runes alight, glowing mushrooms) and the Observatory (south-west: a
domed telescope turned to the ringed planet, an armillary sphere that turns, crystals). Four of the outer isles are
lived on, to fly to (`OUTER`, unmapped; `regions.ts` builds them): Shepherd's Rest (a paddock and its flock), Highkeep
(a tower, a curtain wall, banners), a travellers' camp (tents, a wagon, a fire) and an orchard (fruit trees, hives);
the old temple's ruin has lanterns and a hermit, and walking through its gate takes you to one of the map's stops. Past walls of cloud, half a kilometre off, are three more
regions, each a big isle and its neighbours, a world of its own with its own sky and hour: Frostpeak (north-west: a snowy mountain with a summit cairn and a ledge, a
lodge village round a fire, a hot spring, a frozen pond, pines, a woodcutter's isle, a bell on a high isle) and Haven
(south-east: a town of tiled two-storey houses on a ring road, a plaza with a fountain and stalls, a clock
tower, a tavern, docks with two airships tied up; a third airship flies a loop through all three regions). Mirrormere
(south-west) is the strange one, after water-world: a bowl of pale stone hexagons round a clear turquoise lagoon over
white sand, columns of limestone round its shore and out of its water (one a stair up out of it), stalks of light, a town of salvaged houseboats under neon moored along
boardwalks from a hub (a pavilion under a glass dome, a fire) to a market barge, three isles floating over it pouring
falls into it, a spout that throws you up onto the lowest (and a high board to dive off it), the Halo (a ring of metal
hung over the west islet, pouring thirty streams round a monolith), and a mosaic on the lagoon's floor round the hub whose
rings light up at night. M opens the map (`atlas.ts`): every isle, you on it, and travel to ten stops (the regions, the Grove, the
Observatory, Highkeep, the farm, the camp, the old temple), by a click or 0–9. Until you first open it, a line at the start says where all this is. `main.ts` loads it instead of
the world and the game (both are dynamic imports), and `isles.ts` runs its own small loop on the same renderer, composer, floating origin, walker, suit,
shadows and lamp decals, under the dome's painter light (`airUniforms`, `uLook` 1, bloom at 2.2·K). Gravity is 7 m/s²,
with a 4.6 m/s jump (`WalkWorld.jump`); falling past −70 m puts you back at the start. Keys: ⇧ held runs free (climbs,
hangs, vaults: see below); E talks, takes, searches, builds, boards the boat or looks through the telescope; Q fishes (anywhere else, blinks); 1–6 or the wheel picks a weapon (fists, the wrist blade, the sword, knives, smoke, magic: with magic, a click casts a spell and the wheel picks one); a click strikes, a right-click counters or kicks, Space in a fight jumps back; X
slams; Z senses the guards through walls; J the journal; N night, R rain, T lets time pass (also buttons); M the map; K sound.

- The land is one function per isle (`mainTop()`, `townTop()`, `farTop()` in `shape.ts`, picked by `topOf()`): the
  walker's `groundY` (and the bridges' decks, `deckAt()`), the meshes and a baked map per region (`REGIONS`: height,
  worn ways, flowers, grass; `bakeMap(region)`, the village's 1440² over 448 m, the others' 1024² over 392 m) all read
  it. The shaders read the eye's region's map (`mapU`, `MAP_GLSL`; `useRegion()` swaps it when the eye crosses over),
  so a region's ground and grass are only right near it; where that map has no isle (the outer scenery) the land
  shader draws plain meadow. Frostpeak's snow is `snowAt()` (`SNOW_GLSL`, in the lit GLSL:
  it also turns the ground's bounce light white), by distance from its region's centre. Mirrormere's top is `lakeTop()`
  (a ridge, its islets, the notch it spills by; under water you stand chest-deep, swimming), and its stone is
  `crater()` and `hexCell()` (`CRATER_GLSL`: the ground's hexagons, sand at the shore, seams lit only at night, and the
  lake's floor); its columns are `S.basalt`. Change the land there and nowhere
  else. Hills are `HILLS` on the main isle and an isle's own `hills`. Level ground (squares, yards, a house's footprint,
  the mill's and lighthouse's feet) is `FLATS`; what stands where is in `shape.ts` too.
- Only the eye's region is drawn (the nearest of `REGIONS`' centres, so the borders are where two are equally near): its
  own meshes are shown and the others' hidden (`own` in `isles.ts`), and the draws shared by every region (the isles,
  the falls) drop the others' vertices in their vertex shader (`AWAY_GLSL`, `uHere`). Each region has its own mood: its
  day colours (`moods()` in `night.ts`, after a uniform's village value: Frostpeak's cold morning, Haven's bright
  afternoon, Mirrormere's noon) and its sun (`SUNS`), swapped by `setMood()` as you cross. Between them is a wall of
  cloud: within 90 m of a border the haze thickens (`uAirK`), and within 26 m a white veil (`#veil`) covers the screen,
  so you never see a region pop in.
- Each isle is a grass top and a rock shell hung from its rim (`land.ts`). The shell's first ring is the top's own edge:
  anywhere else, you see through the gap into the hollow isle. Mapped isles' tops are fine grids that read the map.
- Everything built is merged by `Kit` into one mesh per material and region (`into(x, z)` in `village.ts` picks the
  region's kits), each part's look picked per vertex
  (`S` in `land.ts`, drawn in the shader with no textures: snow, ice, the spring's water, tiles and the clock's face
  among them): the near isles, the far ones, the village and hamlets, their cloth (banners,
  bunting and awnings sway), and the mill's sails, the boat and the armillary sphere's three rings (their own meshes,
  moved in the frame).
- Every house can be walked into: its wall has a doorway (its door stands open) and an inside face, and its room is in
  the village's mesh, furnished from its seed (`furnish()`: a hearth, a bed, a table, books, a painting, a lamp). An
  inside surface is its type plus `IN` and is lit by the room's lamps and a little of the day, not the sun. The walls
  are the walker's `rings`, the ceiling its `ceils`. A house's `style` gives it a snowy dome (Frostpeak) or a cone of
  tiles (Haven); a `tall` one has a second row of windows and a board ceiling. In the lighthouse you see in first person (a 2 m tower leaves the
  camera's arm no room); its stair is 60 `levels` round a column, up through a hatch to the gallery.
- Grass, flowers and leaves (`flora.ts`) work as the dome's do: tiles of blades that repeat round the eye, in chunks,
  thinned and widened with distance, in clumps, under one gust field, lit through when the sun is behind them. The
  grass is short and fine, a lawn more than a meadow: blades 8–40 cm tall and 2 cm wide, about 480 a square metre,
  three triangles each, gone by 16 m (the ground's own colour carries it on), each blade a shade of its own, some dry,
  dark at the roots.
- The water (`water.ts`) is after water-world (MIT, `LICENSES/water-world.txt`): sum-of-sines slopes, rings where you
  wade, the bed seen by refraction against the map, absorption and scatter, lanterns' glints stretched down the water,
  and a mirror rendered at 0.35 of the screen (layer `REFLECT`) only within 220 m of the pond. Falls are curtains with
  drop streaks; one draw for them all. The pond is a lake now (12 m, with a jetty): nine koi swim in it, drawn in the
  water's own shader from a uniform array (`uFish`, moved by `swim()`; they flee you, and rise to make rings). E by the
  boat gets you in (W/S row, A/D turn, E ashore): it carries you, and stands you on a level that moves with it.
  Mirrormere's lake is the same program in a sheet of its own with its own uniforms (`bodyUniforms()`): longer waves,
  clear over white sand and sea grass (`uLagoon`; a mosaic of tiles round the hub, `uMosaic`), where falls land churned white
  (`uFoot`, and `uRing` for the Halo's), glowing where it's stirred at night, its own fish; the mirror goes to
  whichever water is near and in view (`uMirror`), and sees that region's meshes only (swapped in `isles.ts` as you
  cross over). Mist off its falls is a `Sparks` (`mist`), kept out of the mirror: dim and additive, it'd read as dark.
- The sky, the cloud sea and the puffs (`sky.ts`) are painted per pixel; puffs fade where the sea cuts them. The banks of
  cumulus on the horizon are a height field of billows baked at load (`bakeBanks()`, two rows, near and far) and lit
  in the sky's shader. Lanterns and lit windows get a soft halo each (`life.ts`, one instanced draw): drawn toward the
  eye but shrunk to keep its size on screen, and faded out within 1–3 of its sizes, or it veils the view as you walk up
  to it. Keep lights soft:
  a lantern's glass (`S.glow`) sits under bloom's threshold and its glow is the halo, wide with no hard core; the fire's
  heart is orange, not white; lamp decals 1.2–2.6.
- The hour (`night.ts`) changes uniforms only: `atNight()` registers a uniform's night colour (and its dusk one), and
  `setNight(k, rain)` blends them day → dusk (k 0–0.45) → night, sets the sun's disc down and swings the shared `SUN`
  round under the horizon to the moon (so everything lit by the sun is moonlit, and its shadows
  follow: `Shadows.aim()` re-aims the cascades), and the sky shows `nightSky()`: a galaxy baked into a cube at load
  (`bakeGalaxy()`: its band, dust lanes and nebulae), hashed stars that twinkle, a falling star now and then, the moon
  with its maria and halo, and an aurora in the north (curtains raymarched in 14 slices). The ringed planet hangs in
  the sky by day too. The sky's reflection in the water is the same function. N eases to day or night over 4 s; T runs
  a 240 s day (day, sunset, night, dawn). In the console, `isles.hour(k)` jumps to an hour, and
  `isles.view(from, at)` holds the camera at a place looking at another (`isles.view()` lets go).
- Rain (R: a 45 s shower): `setNight`'s `rain` greys every colour and dims the sun, `weather()` (`SKY_GLSL`) draws the
  overcast over the sky and its reflection, drops ring the lake, and `rain.ts` is 6000 streaks in a 34 m box wrapped
  round the eye (one draw, camera-relative, hidden indoors). A shower that clears by day leaves a double rainbow. At
  Frostpeak the streaks are flakes (`uSnow`): always a few, many in a shower.
- Who you are and who lives here (`folk.ts`): eight figures from Quaternius' free fantasy outfits and base characters
  (CC0; `LICENSES/quaternius.txt`): a ranger (you, at first), a huntress, a villager, a farmer, an elder, a maid, a baker
  and a lass. Each is one skinned mesh of 18–32k triangles with one atlas (colour 2048×1024, the rest 1024×512),
  1.2–2.1 MB, made at the desk (an outfit, the head cut from a base body, eyes, brows, hair; the bones renamed to the
  rig the gait drives), so `Suit.dress()` takes them as it takes the Grab3D ones, and they all move by the clips. Tab goes through them (`ll-isle-char`);
  the villagers are clones of the same eight (`loadIsleFolk()`), told apart by hair, colours and `uHue`; what they say
  about you goes by which you are (`ABOUT`).
- Eighty-eight villagers (three of them raiders, out of sight till a raid, and two wardens, till they're taken on) (`folk.ts`, the town's `Person`s on the figures above), each of a region. Some keep a place and do
  something there (the fisher, the miller, the keeper, stallholders, musicians, the woodcutter chopping, a reader, the
  guard, the harbour master, two in the hot spring, the boat folk on their bows; `Person.arm` raises the arm for it);
  some keep a beat (skaters round the ice, children chasing round the fire or the fountain, scaled to 0.72, dockhands,
  a sweeper, swimmers in Mirrormere); the rest walk
  a graph built from the paths and bridges (BFS). Two walkers who meet near you may stop and talk, and the pairs who
  keep a place talk now and then: lines in turn over their heads (`talk.ts`'s `TALKS`, `PAIRS`; four bubbles at once).
  At night all but a few go to their region's fire (Haven: the fountain; Mirrormere: the hub's) and stand round it, some dancing; the outer
  isles' (`out`) stay where they are, as no way leads home from there. More than
  230 m from the eye they wait where they are, unseen, and cost nothing. The fires (`village.ts`, `regions.ts`;
  `life.ts`'s flame billboards; embers are a `Sparks`) light their rings through lamp decals that flicker; sky
  lanterns rise from the village's at night, and fireworks (the town's `Fireworks`) go up far off, one every 5–14 s when
  it's clear, from the Grove, the Observatory or a far isle (`FW_SPOTS`, 200–600 m): near and often, they made the
  night busy. The hot spring steams and the fountain sprays (`Sparks` too).
- E talks: a panel (`#talk`) with their name and what they do, what they say, five replies (1–5) and a box to type in
  (a letter starts typing; Enter says it). Typed words are matched by keywords to an answer (`answer()` in `talk.ts`:
  places, news, weather, the night, jokes, help, thanks, goodbye), no model behind it. You stand still while it's open;
  E or Esc leaves. `input.ts` ignores keys typed into a text box.
- Your magic (`spells.ts`): a bar of nine spells (`#spells`, 1–9 or the wheel), cast with a click at the middle of the
  view (the `#reticle`): Titan (ten times as tall for 30 s: each stride and landing a shockwave that throws people) and
  Pixie (a tenth, for a minute), both the walker's `size` (speeds, jump and flight by its root, reach, steps and the
  camera by it, colliders ignored past 2; the gait runs in a frame scaled down to 1, and the figure hangs under a
  `scaler` group in `isles.ts`); Time Stop (7 s: the world's clock `wtime`/`wdt` in `isles.ts` stands, and so do the
  people, water, rain, fire, sparks and spells, while you move; the finish's `uSlow` drains the colour); Sky Lance (a
  column of light out of the sky that follows your aim for 4 s, blasting all it touches); Supernova (you rise and charge
  1.4 s, then a flash, a ball of fire, a ring racing out and everyone within 70 m thrown into the sky); Thunderstorm
  (six bolts of lightning, each a fractal path of sparks struck three times, round the mark); Starfall (fourteen meteors
  trailing fire from beyond the mark); Skyhook (the telekinetic beam to what you aim at, and you hauled along it,
  swinging under it: isle to isle); Black Hole (drags everyone in, you too, for 5 s, then bursts). Q blinks, X slams (the
  walker's). Its light is the town's `Magic` (`fx/magic.ts`: sparks, orbs, the beam, the shockwave: its three programs
  warmed at load), in your figure's colours; the lance, the fireball and its ring are the isles' material (`S.glow`),
  the black hole's heart a black `MeshBasicMaterial`: no new programs. What a spell hits is `solid()` (the ground, `boxes`, `discs`, people) or water; the villagers it
  throws, floats or drags in (`IsleFolk.throwAt`, `pull`) fly with their own gravity and tumble, say so (`FLUNG`,
  `FLOATING`, `LANDED` in `talk.ts`) and go back to what they were doing; out over the clouds, they're put back where
  they were thrown from. Its JavaScript is about 0.35 ms a frame in a storm of spells.
- Free running (`WalkWorld.climb`, the walker's `reach()` and `holding()`): with ⇧ held you take hold of what's in
  front of you, found among the colliders as they are (nothing placed by hand): an edge (a box's top, a ring wall's top
  with nothing over it, a level's rim: a roof's eave, a deck's side, the lighthouse's gallery) or a face (a ring's or a
  box's side, 2 m tall or more). Running at a face you run up it; at something low (a box, a ring wall, from inside
  too) you vault it. With C held, walking off an edge drops you to hang from it (the camera comes round). Hanging, A/D
  go along (round a ring, not through a doorway), W hops up a face (on up a tower's bands, up to a rim over you) or
  climbs over onto what's at the top, S hops down, C lets go, Space jumps off; Space with A, D or W leaps to the next
  hold that way (along, across a doorway or a gap, or an edge up to 1.7 m over your hands). Every move is a clip
  (`d.act`), anchored where it began while the walker moves you (so the camera glides and the body follows the clip),
  or carried by the walker with its own travel taken out (`still` in `moves.json`); a clip fading out keeps the
  facing it had (the drop ends turned round to the wall). Roofs are levels shaped as they look (`Level.dome`, `cone`),
  and box tops are ground (come down on one within 0.4 m of its top and you're stood on it, not shoved off its
  side). The lighthouse is climbed in about 20 s, and so is Haven's clock tower, into its belfry.
- Falls hurt (`isles.ts`): landing faster than 11 m/s (about 9 m) costs 25 health per m/s over, so the lighthouse's
  gallery kills; going on as you land, you roll (13.5 m/s), and deep water takes all of it; not after flying, and a
  giant's or a pixie's by their size. Hurt, the screen's edge reddens (`#hurt`) and you heal after 3 s; at none you wake
  where you came into the region.
- Haven's watch (`watch.ts`): five guards in its colours (`folk.ts`' 'guard' and 'patrol' jobs: two round the ring road,
  one round the fountain, posts at the clock tower and on the way to the bridge; on duty at night too). Each has a
  meter over the head (a DOM diamond, no program) that fills while they see you: by how near and how much in front
  of them you are, how you move (standing, or going carefully with C, little; running more; climbing, hanging and
  flying most, and heard close by), less by night and in rain; a wall (a ring or a box, tested ten times a second)
  hides you, and so do two villagers within 2 m, or a stallholder (you're a customer). Half full they come to look
  (`IsleFolk.steer`); full they run at you shouting, the guards who can see them join in, the bell rings
  (`sound.bell`) and Haven's notoriety goes up a star (they see you sooner; a star wears off every 90 s unseen); close,
  they fight. Lost, they search where they lost you for 6 s, then go back. Woken (after a beating or a fall), they
  don't see you for 8 s. Z shows them all, through walls, for 5 s (then a wait of 15).
  Frostpeak and Mirrormere have watches too (`Watch.byTown`, by `IsleFolk.place`): Frostpeak's on the way up the
  mountain and at the square, Mirrormere's along the west and south boardwalks, and each town's champion (the
  'champion' job: six blows, blocks half) by its shard. Only the town you're in has its watch; the rest stand down,
  and notoriety is kept a town each. Frostpeak's frozen pond is loud underfoot; in Mirrormere's water, swimming,
  you're hard to see.
- Fights (`combat.ts`; `watch.ts` only sees and steers, through the `Eyes` it gives combat). Everyone who can be hit
  is a `Fighter` (a side: the watch and raiders, your wardens, villagers, Dorran sparring), with health, a bar over
  the head while it matters (`.hpb`: white before a blow you can counter, orange before one you can't, blue when
  their guard's up, yellow reeling), and the clips they play carried where they stand. Six weapons (`#arms`, 1–6 or
  the wheel): fists (a chain of jab, cross, hook, uppercut; knockouts, not kills), the wrist blade (quiet kills:
  from behind, from above, off a ledge, two side by side, out of a crowd; in a fight, stabs), the sword (slashes),
  throwing knives and smoke bombs (stocks: Dorran refills them), and magic (the spells). A click is the next blow
  of the weapon's chain at whoever's most in front of you (a lunge closes the gap); right-click is a kick, which
  breaks a guard's guard (they reel: anything lands), or, on a white flash, a counter (fists or a champion: a throw;
  a blade: a kill). Space on an orange flash jumps back. A guard catches a third blow in a row and swings back at
  once, so a fight is read, not clicked through. Takedowns and kills are pairs of clips authored together on
  Mixamo (the `_a`/`_v` clips in `moves.json`: strangle, assassinate, brutal, uppercut, throw, slam, sword kill),
  the victim placed from the pair's own start (`PAIR`). A kill starts a streak: for 2.6 s the next foe falls to one
  blow. Hits stop the clock for a few frames (`timeScale()`), shake the camera, throw sparks and knock the hit one
  back; your blows hurt the guards, theirs knock you about or down (`fly_back`, then up again). E by a body
  searches it (coins). Swords and knives are `Kit` meshes (the village's material, no new program) hung from a hand
  bone (`grip()`). The nearest guards come in to fight (two at three stars), the rest circle; from afar they
  sprint. The fallen lie where they fell (`IsleFolk.knock`) till the watch resets (you leave the town, or wake), and
  a guard who sees one raises the alarm and searches there. Loud spells in Haven bring the whole watch at three
  stars (`spells.onCast`); time stopped stops them, and a pixie is hard to see. Smoke blinds and dazes all within
  5.5 m and hides you from the watch.
- Training and contracts (`missions.ts`; saved in `localStorage` `ll-isle-missions`): the first time, a card says
  what this place is and what to do; Dorran, master-at-arms in the square (a gold marker), teaches five lessons in
  turn (a combo, a kick through a guard, a counter, a takedown from behind, a bout), each a mode of his sparring
  (`Combat.sparWith`), and pays 20 coins and a belt of knives and smoke. After that, E by him gives a contract (one
  at a time, eleven in all: knock out a guard with fists, a quiet takedown, a marked guard in each town (a red
  marker), death from above, knives, three in one fight, two at once, off an edge, a streak), each with its pay. The
  objective line shows the heist's step and the contract under it (`Heist.also`); markers (`.wp`) point the way,
  held to the screen's edge when off it. J opens the journal: the story so far, the contract, how to fight.
- Haven's heist (`heist.ts`; saved in `localStorage` `ll-isle-heist`): E at the village's shrine tells it (the
  skystone stolen and broken in three). Lift the belfry's key from Brandt, captain of the watch (E from behind him
  unseen, or off him once he's down: `Watch.canLift`), climb the clock tower into its belfry (its colliders leave it
  open between four posts) and take the shard: the bell, and the whole watch after you (`Watch.uproar()`). Too heavy
  to fly with, and the map won't take you while a guard chases you (`Watch.chased`, not counting one who's down; the
  objective says which, in red while they're after you and green with an M prompt once they've given up); beaten or fallen into the
  clouds, it's back in the belfry. Home, E at the shrine sets it there (it floats by the star) and pays 50 coins.
  Purses lie on Haven's stalls' counters and its houses' tables (`PURSES`, pushed where those are built): taken
  where a guard sees, the alarm (`Watch.theft`); lost if you're beaten, banked as you come home (and they're back).
  Coins build the village up at plots with a sign: a watchtower by the square (40), gates at its three bridges (60),
  made at load and shown when built, their colliders boxes switched on (`Box.on`). All on the isles' material: no
  new programs. The objective and the coins are the `#objective` line.
  The other two shards, in any order (`Heist.rivals`): Frostpeak's behind the summit's cairn, Mirrormere's on the
  west islet under the Halo. Each can be taken only once its champion is down (`Watch.isDown`), and has three ward
  lanterns round it that stop you flying within 70 or 55 m (E puts one out, in a guard's sight the alarm; all lit
  again if you're beaten). One shard at a time. Home, each floats round the shrine's star; all three, they come
  together over it as the stone made whole, 150 coins and fireworks (`Heist.onWhole`).
  Raids (`Heist.raid()`, at dusk while you're home with a shard there): three raiders ('raider' job, kept at y −500
  till then) cross one of the village's bridges in the colours of the town whose shard they're after, and go by the
  ways (`IsleFolk.send`) to the shrine. The watch runs them (`Watch.raid`: the village's watch, raiders only); one
  takes the shard and runs (`Watch.flee`), and if they reach the bridge's far end it goes back to its town (and so it
  does if you leave the village's region mid-raid). All three down: 30 coins. The watchtower marks them and rings the
  bell (`Watch.marked`); the gates hold them 12 s; snares (30), one on each way in a few metres past its gate, each
  catch the first raider over it, held reeling 10 s (`Watch.snare`: one blow puts them down), and are set again after
  the raid. The guard post (80, west of the square) brings two wardens, Garth and Tilda ('warden' job, kept at y −500
  till then), to posts either side of the shrine (`Watch.enlist`); in a raid they go for the raiders within 30 m of
  their posts (45 once the other's out), and for the runner wherever they are, with the guards' blows and clips (five
  blows put one down; up again after the raid), and a raider with a warden at hand fights the warden. With no shard
  home, at half the dusks Haven's raiders come for the village's coffer at the shrine's foot instead (shown while
  there are coins at home): the runner takes a third of it, at least 10.
- The Observatory can be walked into: a star-chart dome inside (`S.chart`), a desk, a globe, books, and the telescope
  through the slit. E at its eyepiece looks through it (the camera leaves for the dome's top, the field narrows, a
  `#scope` vignette): the ringed planet by day, and at night A/D swaps to the moon (the exposure stopped down).
- Fishing: Q at the jetty's end or in the boat casts 5.5 m out; a bite pulls the float under and Q strikes within 1.3 s;
  the koi (a `Kit` mesh in `S.koi`) flies to your hand and is let go. Now and then a koi leaps (hidden from `uFish`
  while it's out of the water).
- Sound (`sound.ts`'s Isles section, all synthesized, one `isles()` call a frame): wind by height, the lake lapping,
  the falls, the fire's roar and crackle, rain, birds by day, crickets, an owl and frogs by night, footsteps by
  surface, oars and splashes; the band (`radio(…, true)`) plays at the tent and Haven's plaza by day and the fires and
  the fountain by night.
- At 1280×760 (ratio 1), day, night with the fire and fireworks, rain, the cycle, outside or in a room, every spell:
  60–98 draws, 2.9–4.5M triangles, 39 programs, no frame over 17 ms; at Frostpeak 43–75 draws and 2.0–2.8M triangles, in Haven's
  plaza 57–95 and 3.3–4.7M (at night, everyone at the fountain, at ratio 1.5 too). At Mirrormere, counted over every
pass (the frame, its mirror, both cascades): 111–120 draws, the same 39 programs, 60 fps. Every region's map and meshes go to the GPU at load (the warm-up's frame draws them all),
  so travel costs one frame of about 50 ms. Teleporting the camera (as screenshots do) drops a few frames; walking doesn't.
  A raid in the village, the raiders and both wardens fighting, by day or night: 60 fps, no frame over 17 ms,
  109–117 draws over every pass, 4.5–4.7M triangles, the same 39 programs. A fight with Haven's whole watch: 60 fps,
  80–113 draws, 3.4–4.6M triangles, 39 programs, 0–4 frames in 600 over 17 ms.

### Per-frame code

- No `new THREE.Vector3()` (or arrays, closures) per frame: reuse module-level temporaries, and give helpers their own
  scratch vectors so they don't clobber a caller's.
- No `scene.traverse` per frame.
- Update DOM text only when it changes (`Hud.text` caches it); the readout updates at 10 Hz.

### Checking a change

The browser console has `renderer`, `scene`, `director`, `hero`, `pilot`, `walker`, `cistern`, `terrain`, `clock`,
`quality`, `perf` and `game`, plus two camera helpers:

- `closeup([x, y, z])` pauses and puts the camera at that offset from the lead ship.
- `view(from, at, up?)` freezes the camera at world positions (`up` defaults to world +y); `view()` lets go.

For performance:

- `perf.report()` gives fps, p99, frames over 17 ms, draws, triangles and programs; `?perf` in the URL logs it every
  10 s; P shows it on screen.
- It warns in the console if a shader program compiles after load.
- Fly the tour for a minute, and land with B. Frames over 17 ms, or fans spinning up, mean something got expensive.
