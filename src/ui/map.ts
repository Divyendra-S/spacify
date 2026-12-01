// The map (M): first the ground round the Cistern, then the whole system, then off. A 2D canvas over the game, drawn
// at 10 Hz while it's open (never per frame), from plain numbers the game hands it.

export type MapData = {
  step: string
  you: { x: number; z: number; yaw: number; ship: boolean } // base frame; yaw 0 faces north (-z)
  ship: { x: number; z: number } | undefined // your parked ship, when you're on foot
  target: { x: number; z: number } | undefined
  town: { x: number; z: number; cell: number; radius: number; street: number; boxes: { x0: number; z0: number; x1: number; z1: number }[] }
  wreck: { x: number; z: number } | undefined
  ice: { x: number; z: number }[]
  gates: { x: number; z: number }[]
  gateNext: number
  wings: { x: number; z: number; name: string }[]
  driver: { x: number; z: number; len: number }
  sys: {
    you: { x: number; z: number }
    vesk: { x: number; z: number }
    veskOrbit: number
    aurelia: number // radius
    belt: [number, number]
    gap: number
    glint: { x: number; z: number } | undefined
    sun: { x: number; z: number } // unit, toward the sun
  }
}

const css = `
#map { position: fixed; inset: 0; z-index: 3; display: none; background: radial-gradient(#05080dee, #020305f5); pointer-events: none; }
#map.on { display: block; }
#map canvas { width: 100%; height: 100%; display: block; }
`

export class MapView {
  mode = 0 // 0 off, 1 local, 2 system
  private el = document.createElement('div')
  private cv = document.createElement('canvas')
  private g = this.cv.getContext('2d')!

  constructor() {
    const st = document.createElement('style')
    st.textContent = css
    document.head.appendChild(st)
    this.el.id = 'map'
    this.el.appendChild(this.cv)
    document.body.appendChild(this.el)
  }

  toggle() {
    this.mode = (this.mode + 1) % 3
    this.el.classList.toggle('on', this.mode > 0)
  }

  draw(d: MapData, time: number) {
    if (!this.mode) return
    const dpr = Math.min(devicePixelRatio, 2)
    const W = innerWidth, H = innerHeight
    if (this.cv.width !== W * dpr) (this.cv.width = W * dpr), (this.cv.height = H * dpr)
    const g = this.g
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, W, H)
    g.font = '11px ui-monospace, Menlo, monospace'
    g.textBaseline = 'middle'
    if (this.mode === 1) this.local(d, W, H, time)
    else this.system(d, W, H)
    g.fillStyle = '#ffffff88'
    g.textAlign = 'left'
    g.fillText(this.mode === 1 ? 'M: system map  ·  M again: close' : 'M: close', 24, H - 24)
  }

  private label(x: number, y: number, text: string, color = '#cfe6f5', align: CanvasTextAlign = 'left') {
    const g = this.g
    g.fillStyle = '#000a'
    g.textAlign = align
    const w = g.measureText(text).width
    g.fillRect(align === 'left' ? x - 3 : align === 'right' ? x - w - 3 : x - w / 2 - 3, y - 8, w + 6, 16)
    g.fillStyle = color
    g.fillText(text, x, y)
  }

  private local(d: MapData, W: number, H: number, time: number) {
    const g = this.g
    // centred between you and the Cistern, 7 km across
    const span = 7000
    const s = Math.min(W, H) / span
    const cx = W / 2 - (d.you.x * 0.5 - 900) * s, cz = H / 2 - d.you.z * 0.5 * s
    const X = (x: number) => cx + x * s, Z = (z: number) => cz + z * s
    // the grid, every 500 m
    g.strokeStyle = '#ffffff10'
    g.lineWidth = 1
    for (let v = -6000; v <= 6000; v += 500) {
      g.beginPath()
      g.moveTo(X(v), 0)
      g.lineTo(X(v), H)
      g.moveTo(0, Z(v))
      g.lineTo(W, Z(v))
      g.stroke()
    }
    // the old town: streets, then buildings
    const T = d.town
    g.fillStyle = '#2a2620'
    g.beginPath()
    g.arc(X(T.x), Z(T.z), T.radius * s, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#5a5246'
    g.lineWidth = Math.max(1, T.street * s)
    for (let v = -T.cell * 4.5; v <= T.cell * 4.5 + 1; v += T.cell) {
      const half = Math.sqrt(Math.max(0, T.radius * T.radius - v * v))
      g.beginPath()
      g.moveTo(X(T.x + v), Z(T.z - half))
      g.lineTo(X(T.x + v), Z(T.z + half))
      g.moveTo(X(T.x - half), Z(T.z + v))
      g.lineTo(X(T.x + half), Z(T.z + v))
      g.stroke()
    }
    g.fillStyle = '#b9a98c'
    for (const b of T.boxes) g.fillRect(X(T.x + b.x0), Z(T.z + b.z0), Math.max(1, (b.x1 - b.x0) * s), Math.max(1, (b.z1 - b.z0) * s))
    g.fillStyle = '#5ee08a'
    g.beginPath()
    g.arc(X(T.x), Z(T.z), Math.max(3, 30 * s), 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#7fd8ff'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(X(T.x + d.driver.x), Z(T.z + d.driver.z))
    g.lineTo(X(T.x + d.driver.x), Z(T.z + d.driver.z - d.driver.len))
    g.stroke()
    this.label(X(T.x), Z(T.z - T.radius) - 14, 'VESK STATION · the old town', '#ffd9a0', 'center')
    this.label(X(T.x + d.driver.x) + 8, Z(T.z + d.driver.z - d.driver.len), 'mass driver', '#9fd8ff')
    // the Cistern: pad, hab, skylight
    g.strokeStyle = '#7fd8ff'
    g.lineWidth = 2
    g.beginPath()
    g.arc(X(0), Z(0), Math.max(4, 13 * s), 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = '#cfe6f5'
    g.fillRect(X(34), Z(-2.4), Math.max(3, 16 * s), Math.max(2, 4.8 * s))
    g.fillStyle = '#000'
    g.strokeStyle = '#7fd8ff'
    g.beginPath()
    g.arc(X(48.5), Z(112), Math.max(3, 30 * s), 0, Math.PI * 2)
    g.fill()
    g.stroke()
    this.label(X(0) + 12, Z(0) + 16, 'THE CISTERN', '#7fd8ff')
    // the job
    if (d.wreck) {
      g.strokeStyle = '#ff5a3c'
      g.lineWidth = 2
      const x = X(d.wreck.x), z = Z(d.wreck.z)
      g.beginPath()
      g.moveTo(x - 6, z - 6)
      g.lineTo(x + 6, z + 6)
      g.moveTo(x + 6, z - 6)
      g.lineTo(x - 6, z + 6)
      g.stroke()
      this.label(x + 10, z, 'KESTREL (crashed)', '#ff8a70')
    }
    g.fillStyle = '#7fd8ff'
    for (const p of d.ice) {
      g.beginPath()
      g.arc(X(p.x), Z(p.z), 3, 0, Math.PI * 2)
      g.fill()
    }
    if (d.gates.length) {
      g.strokeStyle = '#ffb34766'
      g.lineWidth = 1.5
      g.beginPath()
      d.gates.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))))
      g.stroke()
      d.gates.forEach((p, i) => {
        g.fillStyle = i < d.gateNext ? '#5ee08a' : i === d.gateNext ? '#ffb347' : '#8a6a3a'
        g.beginPath()
        g.arc(X(p.x), Z(p.z), i === d.gateNext ? 5 : 3, 0, Math.PI * 2)
        g.fill()
      })
      this.label(X(d.gates[0].x) + 8, Z(d.gates[0].z) - 12, 'survey line', '#ffb347')
    }
    for (const w of d.wings) {
      g.fillStyle = '#5ee0d0'
      g.beginPath()
      g.arc(X(w.x), Z(w.z), 3, 0, Math.PI * 2)
      g.fill()
      this.label(X(w.x) + 7, Z(w.z), w.name, '#5ee0d0')
    }
    if (d.ship) {
      g.fillStyle = '#ffffff'
      g.fillRect(X(d.ship.x) - 3, Z(d.ship.z) - 3, 6, 6)
      this.label(X(d.ship.x) + 8, Z(d.ship.z), 'your ship', '#ffffffcc')
    }
    if (d.target) {
      const pulse = 6 + 3 * Math.sin(time * 5)
      g.strokeStyle = '#ffb347'
      g.lineWidth = 2
      g.beginPath()
      const x = X(d.target.x), z = Z(d.target.z)
      g.moveTo(x, z - pulse)
      g.lineTo(x + pulse, z)
      g.lineTo(x, z + pulse)
      g.lineTo(x - pulse, z)
      g.closePath()
      g.stroke()
    }
    // you
    const x = X(d.you.x), z = Z(d.you.z)
    g.save()
    g.translate(x, z)
    g.rotate(-d.you.yaw)
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.moveTo(0, -10)
    g.lineTo(6, 7)
    g.lineTo(0, 3)
    g.lineTo(-6, 7)
    g.closePath()
    g.fill()
    g.restore()
    this.label(x + 12, z + 12, 'YOU', '#ffffff')
    // the scale bar and the title
    g.fillStyle = '#ffffffcc'
    g.fillRect(W - 24 - 1000 * s, H - 30, 1000 * s, 2)
    g.textAlign = 'right'
    g.fillText('1 km', W - 24, H - 42)
    g.font = '600 14px ui-monospace, Menlo, monospace'
    g.textAlign = 'left'
    g.fillStyle = '#ffffffdd'
    g.fillText('VESK · THE CISTERN AND THE OLD TOWN', 24, 32)
    g.font = '11px ui-monospace, Menlo, monospace'
    g.fillStyle = '#ffffff88'
    g.fillText('north is up · objective in amber', 24, 52)
  }

  private system(d: MapData, W: number, H: number) {
    const g = this.g, S = d.sys
    // a square-root scale, so the Shoals (1,400 km) and Vesk's orbit (36,000 km) both fit
    const R = Math.min(W, H) * 0.44
    const max = S.veskOrbit * 1.15
    const k = (r: number) => R * Math.sqrt(r / max)
    const cx = W / 2, cz = H / 2
    const P = (p: { x: number; z: number }) => {
      const r = Math.hypot(p.x, p.z), f = r > 0 ? k(r) / r : 0
      return [cx + p.x * f, cz + p.z * f]
    }
    g.strokeStyle = '#ffffff22'
    g.lineWidth = 1
    g.beginPath()
    g.arc(cx, cz, k(S.veskOrbit), 0, Math.PI * 2)
    g.stroke()
    // the Shoals, with the gap Neis found
    g.lineWidth = Math.max(2, k(S.belt[1]) - k(S.belt[0]))
    g.strokeStyle = '#8a7a6255'
    g.beginPath()
    g.arc(cx, cz, (k(S.belt[0]) + k(S.belt[1])) / 2, 0, Math.PI * 2)
    g.stroke()
    g.lineWidth = 1.5
    g.strokeStyle = '#05080d'
    g.beginPath()
    g.arc(cx, cz, k(S.gap), 0, Math.PI * 2)
    g.stroke()
    g.fillStyle = '#3d7fd0'
    g.beginPath()
    g.arc(cx, cz, Math.max(5, k(S.aurelia)), 0, Math.PI * 2)
    g.fill()
    this.label(cx, cz + Math.max(5, k(S.aurelia)) + 14, 'AURELIA', '#9fc8ff', 'center')
    this.label(cx + k(S.belt[1]) + 6, cz - 10, 'THE SHOALS', '#c8b89a')
    const [vx, vz] = P(S.vesk)
    g.fillStyle = '#c9c4b8'
    g.beginPath()
    g.arc(vx, vz, 5, 0, Math.PI * 2)
    g.fill()
    this.label(vx + 9, vz, 'VESK', '#e8e2d6')
    if (S.glint) {
      const [x, z] = P(S.glint)
      g.strokeStyle = '#c89bff'
      g.lineWidth = 2
      g.beginPath()
      g.arc(x, z, 6, 0, Math.PI * 2)
      g.stroke()
      this.label(x + 10, z, 'THE GAP · ?', '#c89bff')
    }
    const [yx, yz] = P(S.you)
    g.fillStyle = '#ffffff'
    g.fillRect(yx - 3, yz - 3, 6, 6)
    this.label(yx + 8, yz + 12, 'YOU', '#ffffff')
    // toward the sun, off the edge
    g.strokeStyle = '#ffd27a'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(cx + S.sun.x * (R + 20), cz + S.sun.z * (R + 20))
    g.lineTo(cx + S.sun.x * (R + 50), cz + S.sun.z * (R + 50))
    g.stroke()
    this.label(cx + S.sun.x * (R + 62), cz + S.sun.z * (R + 62), 'to the sun', '#ffd27a', 'center')
    g.font = '600 14px ui-monospace, Menlo, monospace'
    g.textAlign = 'left'
    g.fillStyle = '#ffffffdd'
    g.fillText('THE AURELIA SYSTEM', 24, 32)
    g.font = '11px ui-monospace, Menlo, monospace'
    g.fillStyle = '#ffffff88'
    g.fillText('square-root distance scale · seen from above', 24, 52)
  }
}
