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
  the retargeting) and walking (`walker.ts`: moving, jumping, flying, the first- and third-person cameras).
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
  night's colours, the sun's path, the moon, stars, galaxy and aurora), `folk.ts` (the villagers), `rain.ts`.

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
- Third person is the default, over the right shoulder on springs, and pulled in by what it would go through; V
  switches (remembered in `localStorage`). In first person the suit still casts its shadow.
- Moving accelerates and stops on exponential curves; jumping has coyote time, a buffer and a short hop if you let go.
- Besides the ground and the Cistern's floors, the walker stands on `levels` (a room's floor, furniture, a trampoline:
  a rectangle or disc on the town's tilted plane; `bounce` throws you back up) and stops its head on `ceils`; the third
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
  trail and the arms take a flier's pose (`Drive.fly`). The camera's pivot is led by your speed while you fly, or its
  spring would trail metres behind. Under the dome you're kept 2 m inside the glass (`keepToDome()`, the town's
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
the button, turns it to a clear night and back), to walk round as any of the five figures, with three hamlets on isles
of their own joined to it by rope bridges: the Market (east: stalls, a well, the band's tent), the Mill (north-west: a
windmill whose sails turn, a field of lavender) and the Lookout (south: a lighthouse whose lamp sweeps, with a stair
inside up to its gallery). Two more are out on their own, to fly to: the Grove (north-east: a great tree in blossom,
lanterns and a swing in it, standing stones with runes alight, glowing mushrooms) and the Observatory (south-west: a
domed telescope turned to the ringed planet, an armillary sphere that turns, crystals). `main.ts` loads it instead of
the world and the game (both are dynamic imports), and `isles.ts` runs its own small loop on the same renderer, composer, floating origin, walker, suit,
shadows and lamp decals, under the dome's painter light (`airUniforms`, `uLook` 1, bloom at 2.2·K). Gravity is 7 m/s²,
with a 4.6 m/s jump (`WalkWorld.jump`); falling past −70 m puts you back at the start. Keys: E talks, boards the boat
or looks through the telescope; Q fishes; N night, R rain, T lets time pass (also buttons); M sound.

- The land is one function per isle (`mainTop()`, `townTop()`, `farTop()` in `shape.ts`, picked by `topOf()`): the
  walker's `groundY` (and the bridges' decks, `deckAt()`), the meshes and a baked map over the village and the hamlets
  (height, worn ways, flowers, grass: `bakeMap()`, 1440² over 448 m) all read it. Change the land there and nowhere
  else. Hills are `HILLS` on the main isle and an isle's own `hills`. Level ground (squares, yards, a house's footprint,
  the mill's and lighthouse's feet) is `FLATS`; what stands where is in `shape.ts` too.
- Each isle is a grass top and a rock shell hung from its rim (`land.ts`). The shell's first ring is the top's own edge:
  anywhere else, you see through the gap into the hollow isle. Mapped isles' tops are fine grids that read the map.
- Everything built is merged by `Kit` into one mesh per material, each part's look picked per vertex (`S` in `land.ts`,
  drawn in the shader with no textures): the near isles, the far ones, the village and hamlets, their cloth (banners,
  bunting and awnings sway), and the mill's sails, the boat and the armillary sphere's three rings (their own meshes,
  moved in the frame).
- Every house can be walked into: its wall has a doorway (its door stands open) and an inside face, and its room is in
  the village's mesh, furnished from its seed (`furnish()`: a hearth, a bed, a table, books, a painting, a lamp). An
  inside surface is its type plus `IN` and is lit by the room's lamps and a little of the day, not the sun. The walls
  are the walker's `rings`, the ceiling its `ceils`. In the lighthouse you see in first person (a 2 m tower leaves the
  camera's arm no room); its stair is 60 `levels` round a column, up through a hatch to the gallery.
- Grass, flowers and leaves (`flora.ts`) work as the dome's do: tiles of blades that repeat round the eye, in chunks,
  thinned and widened with distance, in clumps, under one gust field, lit through when the sun is behind them.
- The water (`water.ts`) is after water-world (MIT, `LICENSES/water-world.txt`): sum-of-sines slopes, rings where you
  wade, the bed seen by refraction against the map, absorption and scatter, lanterns' glints stretched down the water,
  and a mirror rendered at 0.35 of the screen (layer `REFLECT`) only within 220 m of the pond. Falls are curtains with
  drop streaks; one draw for them all. The pond is a lake now (12 m, with a jetty): nine koi swim in it, drawn in the
  water's own shader from a uniform array (`uFish`, moved by `swim()`; they flee you, and rise to make rings). E by the
  boat gets you in (W/S row, A/D turn, E ashore): it carries you, and stands you on a level that moves with it.
- The sky, the cloud sea and the puffs (`sky.ts`) are painted per pixel; puffs fade where the sea cuts them. The banks of
  cumulus on the horizon are a height field of billows baked at load (`bakeBanks()`, two rows, near and far) and lit
  in the sky's shader. Lanterns and lit windows get a soft halo each (`life.ts`, one instanced draw).
- The hour (`night.ts`) changes uniforms only: `atNight()` registers a uniform's night colour (and its dusk one), and
  `setNight(k, rain)` blends them day → dusk (k 0–0.45) → night, sets the sun's disc down and swings the shared `SUN`
  round under the horizon to the moon (so everything lit by the sun is moonlit, and its shadows
  follow: `Shadows.aim()` re-aims the cascades), and the sky shows `nightSky()`: a galaxy baked into a cube at load
  (`bakeGalaxy()`: its band, dust lanes and nebulae), hashed stars that twinkle, a falling star now and then, the moon
  with its maria and halo, and an aurora in the north (curtains raymarched in 14 slices). The ringed planet hangs in
  the sky by day too. The sky's reflection in the water is the same function. N eases to day or night over 4 s; T runs
  a 240 s day (day, sunset, night, dawn). In the console, `isles.hour(k)` jumps to an hour.
- Rain (R: a 45 s shower): `setNight`'s `rain` greys every colour and dims the sun, `weather()` (`SKY_GLSL`) draws the
  overcast over the sky and its reflection, drops ring the lake, and `rain.ts` is 6000 streaks in a 34 m box wrapped
  round the eye (one draw, camera-relative, hidden indoors). A shower that clears by day leaves a double rainbow.
- Twelve villagers (`folk.ts`, the town's `Person`s and light models): five keep a place (the fisher on the jetty, the
  miller, the keeper, the stallholder, the fiddler), seven walk a graph built from the paths and bridges (BFS), stop to
  talk and face you; E talks (a line over their head). At night all but the keeper go to the fire and stand round it,
  some dancing. The fire (village.ts: stones, logs, seat logs; `life.ts`'s flame billboards; embers are a `Sparks`)
  lights the ring through a lamp decal that flickers; sky lanterns rise from it and the village at night, and
  fireworks (the town's `Fireworks`) go up over the lake's east side every few seconds when it's clear.
- The Observatory can be walked into: a star-chart dome inside (`S.chart`), a desk, a globe, books, and the telescope
  through the slit. E at its eyepiece looks through it (the camera leaves for the dome's top, the field narrows, a
  `#scope` vignette): the ringed planet by day, and at night A/D swaps to the moon (the exposure stopped down).
- Fishing: Q at the jetty's end or in the boat casts 5.5 m out; a bite pulls the float under and Q strikes within 1.3 s;
  the koi (a `Kit` mesh in `S.koi`) flies to your hand and is let go. Now and then a koi leaps (hidden from `uFish`
  while it's out of the water).
- Sound (`sound.ts`'s Isles section, all synthesized, one `isles()` call a frame): wind by height, the lake lapping,
  the falls, the fire's roar and crackle, rain, birds by day, crickets, an owl and frogs by night, footsteps by
  surface, oars and splashes; the band (`radio(…, true)`) plays at the tent by day and the fire by night.
- At 1280×760 (ratio 1), day, night with the fire and fireworks, rain, the cycle, outside or in a room: 57–80 draws,
  3.6–5.1M triangles, 36 programs, no frame over 17 ms. Teleporting the camera (as screenshots do) drops a few frames; walking doesn't.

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
