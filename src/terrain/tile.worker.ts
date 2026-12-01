// A tile worker: builds terrain tiles off the main thread, so streaming ground never costs a frame.
import { GRID, genTile } from './tilegen'
import { veskShape, type Shape } from './vesk'

let shape: ((x: number, y: number, z: number) => number) | undefined

type Job = { id: number; face: number; level: number; x: number; y: number }

self.onmessage = (e: MessageEvent) => {
  const m = e.data
  if (m.type === 'init') {
    shape = veskShape(m.shape as Shape)
    return
  }
  if (!shape) return
  const j = m as Job
  const fine = new Float32Array(GRID * GRID * 4)
  const coarse = new Float32Array(GRID * GRID * 4)
  const info = genTile(shape, j.face, j.level, j.x, j.y, fine, coarse)
  ;(self as unknown as Worker).postMessage({ id: j.id, info, fine, coarse }, [fine.buffer, coarse.buffer])
}
