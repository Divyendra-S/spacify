import { renderer, camera, composer, scene } from './view'
import { buildWorld } from './world'
import { startGame } from './game'

// LONG LIGHT. The renderer and the frame are in view.ts, the system's bodies and the base in world.ts, the state
// machine and the per-frame loop in game.ts. See AGENTS.md before changing any of it.

const $ = (id: string) => document.getElementById(id)!
const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()))
const say = async (s: string) => {
  $('loadtext').textContent = s
  await frame()
  await frame()
}

const world = await buildWorld(say)
await say('Warming up the shaders…')
// Compile against the target the frame really draws into: three keys programs on the output colour space, and the
// HDR buffer is linear where the screen is sRGB. Compiled with no target bound, every program would build again on
// the first frames (a hitch). Then one real frame, for the post passes.
// (you're hidden until you step out, but your program is built now with everything else)
// (and so are a house's room and the fireworks, which show only when you open a door or light the fuse, your magic, and
// the jobs' rings, wisps and targets)
world.walker.suit.group.visible = true
world.homes.warm(true)
world.fireworks.warm(true)
world.magic.warm(true)
world.jobs.warm(true)
world.folk.warm(true) // (and the townsfolk drawn whatever the view, so their meshes and maps go up in the frame below)
renderer.setRenderTarget(composer.readBuffer)
await renderer.compileAsync(scene, camera)
renderer.setRenderTarget(null)
world.walker.suit.group.visible = false
world.homes.warm(false)
world.fireworks.warm(false)
world.magic.warm(false)
world.jobs.warm(false)
composer.render(0)
world.folk.warm(false)
$('loading').classList.add('gone')
startGame(world)
