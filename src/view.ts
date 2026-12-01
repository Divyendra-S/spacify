import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js'
import { adaptive, finishPass, tameBloom } from './post'

// The renderer, the scene graph's two halves, and the frame: scene into an HDR buffer, bloom, the lens and grade, FXAA.

// A zero-length normal made unit length is NaN, and bloom would spread that pixel into a black square: guard three's
// own shaders (as the game does).
THREE.ShaderChunk.common += '\nvec3 normalizeSafe( vec3 v ) { float l = dot( v, v ); return l > 1e-24 ? v * inversesqrt( l ) : vec3( 0.0, 0.0, 1.0 ); }\n'
THREE.ShaderChunk.normal_vertex = THREE.ShaderChunk.normal_vertex.replace('vNormal = normalize( transformedNormal );', 'vNormal = normalizeSafe( transformedNormal );')
THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace('vec3 normal = normalize( vNormal );', 'vec3 normal = normalizeSafe( vNormal );')

// No multisampling (FXAA does the edges; on Metal a multisampled half-float buffer flickers black). Reversed depth in a
// float buffer: the scene runs from a helmet visor 5 cm away to a planet 36,000 km off, and a float's precision follows
// 1/distance, so near and far both keep theirs. (A logarithmic depth buffer would too, but it writes gl_FragDepth in
// every shader, which turns off the GPU's early depth test and its hidden-surface removal: every hidden pixel is then
// shaded in full. AGENTS.md "Depth".)
export const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', reversedDepthBuffer: true })
renderer.setSize(innerWidth, innerHeight)
renderer.info.autoReset = false // count the whole frame's draws, not just the last pass's
document.body.prepend(renderer.domElement)

export const scene = new THREE.Scene()

// The floating origin. The camera never moves from (0, 0, 0); `root` holds the world (float64 metres, centred on
// Aurelia) and is shifted by minus the camera's world position each frame. three.js multiplies matrices on the CPU in
// float64, so what reaches the GPU is already relative to the eye: no jitter at 36,000 km. Things that build their own
// camera-relative geometry (terrain, trails, dust, plume, sky) sit in `scene` directly, outside `root`.
export const root = new THREE.Group()
scene.add(root)
export const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 1e10)

// (its depth is a texture: the finish pass reads it for ambient occlusion)
export const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 0, depthTexture: new THREE.DepthTexture(innerWidth, innerHeight, THREE.FloatType) }))
composer.addPass(new RenderPass(scene, camera))
export const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.45, 2.2)
tameBloom(bloom)
composer.addPass(bloom)
export const finish = finishPass(1.0)
composer.addPass(finish)
composer.addPass(new FXAAPass())
export const quality = adaptive(renderer, composer)
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  quality.resize()
})
