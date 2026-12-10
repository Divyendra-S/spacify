import { BARGE, BELL, CAIRN, CAMP, CLOCK, DOCK, FAR, FARMI, FROST_SQ, HALO, KEEP, KEEPI, LAKE, ORCHI, OUTFLOW, PADDOCK, GROVE, HAVEN_SQ, ICE, ISLES, LIGHTHOUSE, MARKET_SQ, PLAZA, REGIONS, SPOUT, SPRING, STARS, WINDMILL, rimAt } from './shape'

// The map (M): every isle seen from above, the places named, you on it; and travel, a click (or 1–6) to any of the
// stops, so the far regions are a moment away. Drawn on a canvas when it opens (nothing per frame while it's shut).

type Stop = { name: string; x: number; z: number; yaw: number }
const W = 720, H = 560
// (every isle in view, the same scale both ways, a margin round them)
const X0 = Math.min(...ISLES.map(s => s.x - s.r)) - 40, X1 = Math.max(...ISLES.map(s => s.x + s.r)) + 40
const Z0 = Math.min(...ISLES.map(s => s.z - s.r)) - 40, Z1 = Math.max(...ISLES.map(s => s.z + s.r)) + 40
const K = Math.min(W / (X1 - X0), H / (Z1 - Z0)), OX = (W - (X1 - X0) * K) / 2, OZ = (H - (Z1 - Z0) * K) / 2
const sx = (x: number) => OX + (x - X0) * K, sz = (z: number) => OZ + (z - Z0) * K

export function makeAtlas(go: (s: Stop) => void) {
  const STOPS: Stop[] = [
    { name: REGIONS[0].name, ...REGIONS[0].spawn },
    { name: REGIONS[1].name, ...REGIONS[1].spawn },
    { name: REGIONS[2].name, ...REGIONS[2].spawn },
    { name: REGIONS[3].name, ...REGIONS[3].spawn },
    { name: 'The Grove', x: GROVE.x - 20, z: GROVE.z + 14, yaw: Math.atan2(-20, 14) },
    { name: 'The Observatory', x: STARS.x + 14, z: STARS.z + 13, yaw: Math.atan2(14, 13) },
    { name: 'Highkeep', x: KEEPI.x, z: KEEPI.z + 22, yaw: 0 },
    { name: "Shepherd's Rest", x: FARMI.x - 3, z: FARMI.z + 1, yaw: -Math.PI / 2 },
    { name: "Travellers' Camp", x: CAMP.x - 2, z: CAMP.z + 11, yaw: Math.atan2(-2, 11) },
    { name: 'The Old Temple', x: FAR[0].x, z: FAR[0].z + 24, yaw: 0 },
  ]
  const PLACES: [string, number, number][] = [
    ['the square', PLAZA.x, PLAZA.z], ['market', MARKET_SQ.x, MARKET_SQ.z], ['mill', WINDMILL.x, WINDMILL.z], ['lighthouse', LIGHTHOUSE.x, LIGHTHOUSE.z],
    ['grove', GROVE.x, GROVE.z], ['observatory', STARS.x, STARS.z], ['lodge', FROST_SQ.x, FROST_SQ.z], ['hot spring', SPRING.x, SPRING.z],
    ['frozen pond', ICE.x, ICE.z], ['summit', CAIRN.x, CAIRN.z], ['bell', BELL.x, BELL.z], ['plaza', HAVEN_SQ.x, HAVEN_SQ.z], ['clock tower', CLOCK.x, CLOCK.z], ['docks', DOCK.x, DOCK.z],
    ['keep', KEEP.x, KEEP.z], ['sheep farm', PADDOCK.x, PADDOCK.z], ['camp', CAMP.x, CAMP.z], ['orchard', ORCHI.x, ORCHI.z], ['old temple', FAR[0].x, FAR[0].z],
    ['market barge', (BARGE.x0 + BARGE.x1) / 2, BARGE.z0], ['the Halo', HALO.x, HALO.z], ['spout', SPOUT.x, SPOUT.z], ['the great fall', OUTFLOW.x, OUTFLOW.z],
  ]
  const el = document.createElement('div')
  el.id = 'atlas'
  el.className = 'hud'
  el.innerHTML = `<div class="at-head"><b>THE ISLES</b><span>click a place to go there (or 0–9) · <kbd>M</kbd> close</span></div>`
  const cv = document.createElement('canvas')
  cv.width = W * 2
  cv.height = H * 2
  cv.style.width = W + 'px'
  cv.style.height = H + 'px'
  el.appendChild(cv)
  const list = document.createElement('div')
  list.className = 'at-stops'
  STOPS.forEach((s, i) => {
    const b = document.createElement('button')
    b.className = 'isbtn'
    b.innerHTML = `${s.name} <kbd>${(i + 1) % 10}</kbd>`
    b.addEventListener('click', e => (e.stopPropagation(), go(s), atlas.toggle(false)))
    list.appendChild(b)
  })
  el.appendChild(list)
  document.body.appendChild(el)
  cv.addEventListener('click', e => {
    // (the nearest stop to where you clicked)
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top
    let best = STOPS[0], bd = Infinity
    for (const s of STOPS) {
      const d = Math.hypot(sx(s.x) - mx, sz(s.z) - my)
      if (d < bd) (bd = d), (best = s)
    }
    if (bd < 60) go(best), atlas.toggle(false)
  })

  const draw = (px: number, pz: number, yaw: number) => {
    const g = cv.getContext('2d')!
    g.setTransform(2, 0, 0, 2, 0, 0)
    g.clearRect(0, 0, W, H)
    // the cloud sea, and the isles on it
    const sea = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7)
    sea.addColorStop(0, '#f3e6d8')
    sea.addColorStop(1, '#d9c6c4')
    g.fillStyle = sea
    g.fillRect(0, 0, W, H)
    for (const s of ISLES) {
      g.beginPath()
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2, r = Math.max(rimAt(s, a), 3)
        const x = sx(s.x + Math.cos(a) * r), z = sz(s.z + Math.sin(a) * r)
        if (i) g.lineTo(x, z)
        else g.moveTo(x, z)
      }
      g.fillStyle = s.snow ? '#f4f7fb' : FAR.includes(s) && !s.town ? '#a9b48a' : '#7fa35a'
      g.strokeStyle = s.snow ? '#9aa6b8' : '#5c6e3e'
      g.lineWidth = 1
      g.fill()
      g.stroke()
      if (s === LAKE) {
        // (Mirrormere: its lake)
        g.beginPath()
        for (let i = 0; i <= 64; i++) {
          const a = (i / 64) * Math.PI * 2, r = rimAt(s, a) - 15
          if (i) g.lineTo(sx(s.x + Math.cos(a) * r), sz(s.z + Math.sin(a) * r))
          else g.moveTo(sx(s.x + Math.cos(a) * r), sz(s.z + Math.sin(a) * r))
        }
        g.fillStyle = '#6fc3d0'
        g.fill()
      }
    }
    g.font = '600 11px ui-rounded, system-ui, sans-serif'
    g.textAlign = 'center'
    for (const [name, x, z] of PLACES) {
      g.fillStyle = '#3a3026'
      g.beginPath()
      g.arc(sx(x), sz(z), 2, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#3a3026cc'
      g.fillText(name, sx(x), sz(z) - 6)
    }
    g.font = '700 15px ui-rounded, system-ui, sans-serif'
    for (const [i, r] of REGIONS.entries()) {
      g.fillStyle = '#2a2018'
      const y = sz(r.z) + (i ? 62 : 74)
      g.fillText(`${r.name.toUpperCase()}  ${i + 1}`, sx(r.x), y < H - 8 ? y : sz(r.z) - 52) // (above, if it'd fall off the bottom)
    }
    // you: an arrow, the way you face
    g.save()
    g.translate(sx(px), sz(pz))
    g.rotate(-yaw)
    g.fillStyle = '#d0382a'
    g.strokeStyle = '#fff'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(0, -9)
    g.lineTo(6, 6)
    g.lineTo(0, 3)
    g.lineTo(-6, 6)
    g.closePath()
    g.stroke()
    g.fill()
    g.restore()
  }

  const atlas: { open: boolean; used: boolean; where: { x: number; z: number; yaw: number }; toggle(on?: boolean): void; go(i: number): void } = {
    open: false,
    used: false, // (opened yet: isles.ts's hint stops)
    where: { x: 0, z: 0, yaw: 0 },
    toggle(on = !atlas.open) {
      atlas.open = on
      el.classList.toggle('on', on)
      if (on) atlas.used = true
      if (on) {
        draw(atlas.where.x, atlas.where.z, atlas.where.yaw)
        document.exitPointerLock?.()
      }
    },
    go(i: number) {
      if (!STOPS[i]) return
      go(STOPS[i])
      atlas.toggle(false)
    },
  }
  return atlas
}
