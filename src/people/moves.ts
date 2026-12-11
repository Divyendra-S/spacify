// Motion-captured clips (Mixamo's; LICENSES/mixamo.txt) in one file made by scripts/moves.mjs: every bone's turn in
// the figure's frame (facing -z) at 30 fps, and the hips' place in hip heights; a loop runs along -z at its `speed`
// (hip heights a second) from the left heel's strike, the right's at `right` of the way round. suit.ts plays them.

// A one-off also has where its hips began (ox, oz: hip heights, facing -z; a pair's two clips line up by them); with
// its drift along the ground taken out (scripts/moves.mjs's slide), how far it went (mx, mz), for the game to carry the
// body; and for a blow, when it lands (hit, s) and how far out (reach, hip heights).
export type Clip = { name: string; at: number; n: number; loop: boolean; speed: number; right: number; dur: number; ox?: number; oz?: number; mx?: number; mz?: number; hit?: number; reach?: number }
export type Moves = { bones: string[]; rest: number[]; clips: Record<string, Clip>; data: Int16Array; B: number; fps: number }

export async function loadMoves(url: string): Promise<Moves> {
  const buf = await (await fetch(url)).arrayBuffer()
  const len = new DataView(buf).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)))
  const clips: Record<string, Clip> = {}
  for (const c of head.clips) clips[c.name] = { ...c, dur: (c.loop ? c.n : c.n - 1) / head.fps }
  return { bones: head.bones, rest: head.rest, clips, data: new Int16Array(buf, 4 + len), B: head.bones.length + 1, fps: head.fps }
}

/** Add clip c at t s (a loop wraps; a one-off holds its ends), weighted w, to a pose: each bone's turn (summed on the
 * side of what's there), then the hips' place summed and the weight so far; all of it turned by `turn` (rad) about
 * the vertical (a clip played facing another way). `finish` makes it whole. */
export function addClip(m: Moves, c: Clip, t: number, w: number, pose: Float32Array, turn = 0) {
  if (w < 1e-4) return
  const cy = Math.cos(turn / 2), sy = Math.sin(turn / 2)
  let f = t * m.fps
  f = c.loop ? ((f % c.n) + c.n) % c.n : Math.min(Math.max(f, 0), c.n - 1)
  const i0 = Math.floor(f), a = f - i0
  const i1 = c.loop ? (i0 + 1) % c.n : Math.min(i0 + 1, c.n - 1)
  const d = m.data, S = m.B * 4, o0 = (c.at + i0) * S, o1 = (c.at + i1) * S
  for (let k = 0; k < S - 4; k += 4) {
    const x0 = d[o0 + k], y0 = d[o0 + k + 1], z0 = d[o0 + k + 2], w0 = d[o0 + k + 3]
    let x1 = d[o1 + k], y1 = d[o1 + k + 1], z1 = d[o1 + k + 2], w1 = d[o1 + k + 3]
    if (x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1 < 0) (x1 = -x1), (y1 = -y1), (z1 = -z1), (w1 = -w1)
    const xa = x0 + (x1 - x0) * a, ya = y0 + (y1 - y0) * a, za = z0 + (z1 - z0) * a, qa = w0 + (w1 - w0) * a
    const x = cy * xa + sy * za, y = cy * ya + sy * qa, z = cy * za - sy * xa, q = cy * qa - sy * ya
    const s = (pose[k] * x + pose[k + 1] * y + pose[k + 2] * z + pose[k + 3] * q < 0 ? -w : w) / Math.hypot(x, y, z, q)
    pose[k] += x * s
    pose[k + 1] += y * s
    pose[k + 2] += z * s
    pose[k + 3] += q * s
  }
  const k = S - 4
  const at = (j: number) => ((d[o0 + k + j] + (d[o1 + k + j] - d[o0 + k + j]) * a) / 2048) * w
  const c2 = Math.cos(turn), s2 = Math.sin(turn), hx = at(0), hz = at(2)
  pose[k] += hx * c2 + hz * s2
  pose[k + 1] += at(1)
  pose[k + 2] += hz * c2 - hx * s2
  pose[k + 3] += w
}

export function finish(pose: Float32Array) {
  const k = pose.length - 4, w = pose[k + 3]
  for (let i = 0; i < k; i += 4) {
    const l = Math.hypot(pose[i], pose[i + 1], pose[i + 2], pose[i + 3])
    if (l > 1e-6) for (let j = 0; j < 4; j++) pose[i + j] /= l
    else (pose[i] = pose[i + 1] = pose[i + 2] = 0), (pose[i + 3] = 1)
  }
  if (w > 0) for (let j = 0; j < 3; j++) pose[k + j] /= w
}
