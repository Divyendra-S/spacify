import * as THREE from 'three'
import { NOISE } from './glsl'

// Paints a procedural function of direction into a cube texture, once, at load. Planets, clouds and the sky are far
// too costly to compute per pixel every frame; baked, each frame only looks them up.
//
// `body` is GLSL that reads `vec3 dir` (unit length) and sets `vec4 outColor`. It may use the shared noise, and
// functions declared in `head`.
export function bakeCube(renderer: THREE.WebGLRenderer, size: number, body: string, opts: { srgb?: boolean; head?: string; uniforms?: Record<string, THREE.IUniform> } = {}) {
  const target = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    colorSpace: opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
    depthBuffer: false,
  })
  const material = new THREE.ShaderMaterial({
    uniforms: opts.uniforms ?? {},
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying vec3 vDir;
      ${NOISE}
      ${opts.head ?? ''}
      void main() {
        vec3 dir = normalize(vDir);
        vec4 outColor = vec4(0.0);
        ${body}
        gl_FragColor = outColor;
      }`,
  })
  const scene = new THREE.Scene()
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material)
  scene.add(box)
  const cam = new THREE.CubeCamera(0.1, 10, target)
  const tm = renderer.toneMapping
  renderer.toneMapping = THREE.NoToneMapping
  cam.update(renderer, scene)
  renderer.toneMapping = tm
  box.geometry.dispose()
  material.dispose()
  return target
}
