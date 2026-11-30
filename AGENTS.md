# Notes for anyone changing this game (people and coding agents)

Coding agents load this file on every change (Claude Code reads it through `CLAUDE.md`). Keep it short and keep it true:
if you change something it describes, update it in the same commit.

## What this is

A browser space game in Three.js (TypeScript, Vite). Today: one star system, Aurelia (an ocean planet with clouds,
city lights and a ray-marched atmosphere), a cratered moon, a ringed gas giant, an asteroid belt, and three ships flying
a camera tour you can take over. `npm run dev` serves it on http://localhost:5174.

## Performance comes first

It has to hold a steady 60 fps without heating up a MacBook. Right now, at 1.5x resolution: 60 fps, ~44 shader programs,
~115 draw calls, ~1.3M triangles. Check new work against those numbers.

### The frame (`src/main.ts`, `src/post.ts`)

Scene into one half-float buffer → bloom → finish (sun lens flare, ACES tone mapping, grade, vignette, grain) → FXAA.

- No multisampling and no `antialias: true`: on Metal a multisampled half-float buffer flickers black. FXAA does edges.
- No `OutputPass`: the finish pass already tone-maps. Put new screen effects in the finish shader, not a new pass.
- Only the resize handler and `adaptive()` call `setPixelRatio` / `setSize`.
- Keep the 60 fps cap at the top of the animation loop, and don't start a second `requestAnimationFrame` loop.
- Bloom's threshold is high (2.2): only truly hot things glow (sun, engines, the sea's glint, cities). Don't lower it to
  make something glow; make that thing brighter.

### Bake once, look up every frame

Planet colors, relief, clouds, the moon, the gas giant and the sky are painted into cube textures once at load
(`bakeCube()` in `src/bake.ts`). Expensive noise belongs in a bake, never in a per-frame shader. A new planet = new bakes.

### Depth: the scene spans a metre to 200 km

The renderer uses a logarithmic depth buffer. Every custom `ShaderMaterial` must include the `LOGDEPTH_*` chunks from
`src/glsl.ts` (vertex and fragment), or it will sort wrongly against everything else.

### Lights

One sun (directional), the planet's reflected light, and a soft fill from the camera. That's all. Things that glow
(engines, nav lights, windows) use bright `MeshBasicMaterial` / emissive colours and bloom, not real lights. Never add
or remove lights mid-flight: it recompiles every material, which freezes the game.

### Shaders and materials

- Create every material at load; `renderer.compileAsync()` precompiles the scene before the loading screen goes.
  Something that appears later: add it at load with `visible = false`.
- At runtime change uniforms, not what a program is built from (no `needsUpdate`, no toggling `transparent`/`side`).
  The atmosphere has two meshes (outside / inside) for this reason; we just show one.
- No NaNs: guard `normalize`, `sqrt`, division and `pow` in GLSL. One NaN pixel becomes a black square under bloom.

### Geometry and draw calls

- Many copies of one thing: `InstancedMesh`. The belt is ~2800 rocks in 8 draws; rocks tumble in the vertex shader.
- Keep triangle counts tiered: detailed meshes only for the few big or close things.
- Transparent surfaces (clouds, atmosphere, rings, trails) are few and drawn in a set `renderOrder`; keep it that way.

### Per-frame code

No `new THREE.Vector3()` (or arrays, closures) per frame: reuse module-level temporaries. No `scene.traverse` per
frame. Update DOM text only when it changes.

### Checking a change

The browser console has `renderer`, `scene`, `director`, `hero`, `quality`, and two camera helpers:
`closeup([x, y, z])` pauses and puts the camera at that offset from the lead ship; `view(from, at)` freezes the camera
at world positions (`view()` lets go). `renderer.info.programs.length` should only grow at load. Fly the tour for a
minute with DevTools' frame stats on; frames over 17 ms or fans spinning up mean something got expensive.
