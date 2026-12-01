import { DAY, YEAR } from './units'

// Universe time: seconds since the ark landed (AL), as a float64 (microsecond-precise over centuries). The game starts
// in 412 AL, day 37, a little after six in the morning in Port Halyard.
export const START = 412 * YEAR + 36 * DAY + 6.2 * 3600

export const WARPS = [1, 10, 100, 1000]

export const clock = {
  t: START,
  warp: 1, // sim seconds per real second
  dt: 0, // this frame, sim seconds
  real: 0, // this frame, real seconds
}

export function dateText(t: number) {
  const y = Math.floor(t / YEAR)
  const rest = t - y * YEAR
  const d = Math.floor(rest / DAY) + 1
  const s = rest - (d - 1) * DAY
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60)
  return `${y} AL · day ${d} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

// An angle that turns once per `period`, exact however large t gets.
export const turn = (t: number, period: number) => ((t % period) / period) * Math.PI * 2
