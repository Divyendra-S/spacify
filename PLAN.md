# LONG LIGHT: the plan

*Working title. Written 2026-12-01. This is where the game is going: an open universe you can fly across, land
anywhere in, build homes on, and live a whole life in, with a story running through it. [AGENTS.md](AGENTS.md) still
rules: every step below has to hold 60 fps on a MacBook. Where the two disagree, AGENTS.md wins and this file gets
fixed.*

**Tagline:** *Everyone you love lives at a different speed.*

**Contents:** 1 The game on one page · 2 Where we start · 3 Decisions to make first · 4 The universe · 5 Getting
around · 6 Bases · 7 Life · 8 Story · 9 Technical architecture · 10 Budgets · 11 Roadmap · 12 Risks · 13 Sources

---

## 1. The game on one page

You're born on Aurelia, an ocean world settled 412 years ago by a sleeper ark from Earth. You learn to fly, and you
take a job on its moon. Someone finds a wormhole hiding in the planet's debris ring. Over one lifetime (and maybe
your children's) you build homes on airless moons, on the twilight line of a world that always faces its star, and
under the sky of other galaxies. You follow a network of wormholes that move you through time as well as space, and
you hold a conversation with beings who live a thousand times slower than you.

**What you do, minute to minute:** fly anything from a shuttle to a torch ship. Come down from orbit to the ground
with no loading screen. Land on a pad at a base, step out in a suit and walk in through the airlock. Build, repair,
and keep people alive. Talk to them. Make choices that stay made.

**Pillars.** Each one comes with a test we can check a feature against:

| Pillar | Test |
|---|---|
| **Land anywhere, seamlessly.** Space → orbit → atmosphere → ground → airlock → inside, in one continuous world. | Can you do it without a fade, a loading screen or a hitch over 17 ms? |
| **Build to live.** A base is a life-support machine. It runs on real numbers: oxygen, water, heat, power, radiation. | Would an engineer nod at why this base failed? |
| **One miracle, everything else real.** The wormholes (the game calls them *straits*) are the one thing physics hasn't shown can exist. Everything else follows from published science, including what straits do to time. | Can we cite it, or derive it from something we cite? |
| **Time is the currency.** Travel, gravity wells and wormhole loops cost years. People age at different rates. | Does this choice cost someone time? |
| **A story you live.** An authored spine of four acts and four endings, plus stories that grow out of the simulation. | Would a player retell this moment? |

---

## 2. Where we start

The repo today is a graphics test (about 2,100 lines). Almost all of it carries forward:

| Exists | File | Becomes |
|---|---|---|
| Aurelia: baked colours, relief, clouds, ray-marched atmosphere with outside and inside meshes, city lights | `src/bodies.ts` | The template for every planet with air. The inside mesh is already what you'll see while descending. |
| Moon (Vesk), gas giant with rings | `src/bodies.ts` | Templates for airless moons and gas giants |
| `bakeCube()` | `src/bake.ts` | The planet factory: each world type is a set of bakes |
| Baked sky, bright stars, sun sprite | `src/sky.ts` | Per-galaxy skies (the Milky Way band, the view from the LMC, an elliptical's glow) |
| Instanced, tumbling belt | `src/asteroids.ts` | The Shoals (Aurelia's debris ring), plus all scatter: boulders, rocks, base clutter |
| Three ships, chase and cockpit cameras, camera tour | `src/ship.ts`, `src/flight.ts` | Your ship, your twin's ship and your classmate's ship. The tour becomes the prologue's graduation flight. |
| HDR → bloom → finish → FXAA, adaptive resolution | `src/post.ts` | Unchanged. New effects (re-entry glow, dust on the visor, wormhole flash) go into the finish shader. |

**What has to change first.** Today's Aurelia has a radius of 600 units, which is 600 *metres* at the ships' scale. That
works as a diorama, but you can't land on it. Everything lives in one star system with no surface, no simulation, no
saves, and one 283-line `main.ts`. Section 11, milestone M0, fixes this before anything else.

---

## 3. Decisions to make first

These change everything downstream. Each has a recommendation; the rest of this plan assumes it.

**D1. Scale.** *Recommended: "one-tenth reality."* Inside a star system, bodies and orbits are 1/10 of real size. Surface
gravity, air pressure, temperature, day length and radiation stay real. Interstellar distances stay real (light-years).

| | Real scale | **One-tenth (recommended)** | Today (diorama) |
|---|---|---|---|
| Earth-like planet radius | 6,371 km | 637 km | 0.6 km |
| Speed to orbit it | 7.9 km/s | 2.5 km/s | n/a |
| Moon-like body, speed to orbit | 1.7 km/s | 0.53 km/s (two boosts) | n/a |
| Precision on the surface (float32, see §9.2) | 0.5 m: needs floating origin | 6 cm: needs floating origin | fine |
| Feel | Months between planets; heavy time warp | Hours between planets; light time warp | Toy |

At one-tenth scale, takeoff and landing on a moon feel like a hop, and reaching orbit from Aurelia is a real ascent.
Gravity, weather and radiation stay true, and nothing in the game's numbers would surprise a planetary scientist except
the sizes. Kerbal Space Program uses roughly this compromise for the same reasons.

**D2. On foot.** *Recommended:* a third-person suit camera, with a first-person helmet view on a key. Interiors are
first-person only.

**D3. Renderer.** *Recommended:* stay on `WebGLRenderer` (WebGL2) through the vertical slice. Three's `WebGPURenderer`
falls back to WebGL2, but compute shaders don't run on that fallback, and our logarithmic depth buffer needs
re-checking there. Revisit at M8, when terrain generation would gain the most from compute. Keep bakes and terrain
code independent of the renderer so the swap stays small.

**D4. Real or invented universe.** *Recommended: both.* The home system (Aurelia) is invented. It sits 49 light-years
from a real Sol, in the real Milky Way. Stars near home come from real catalogues (HYG or Gaia). The other galaxies are
real ones (LMC, Andromeda, M87) with procedurally generated interiors that follow each galaxy's real properties.

**D5. Players.** *Recommended:* single-player and offline, with local saves. Multiplayer multiplies every problem in
this file.

**D6. Tone.** *Recommended:* hopeful hard science fiction. People die (radiation, accidents, old age) and the game
doesn't flinch, but it's about building and connection, not horror.

---

## 4. The universe

### 4.1 Structure

Every place has an address: **galaxy → sector → star system → body → surface tile**. Each level is generated from a
seed hashed from its parent's seed and its own coordinates. The same seed always gives the same place, so the universe
costs nothing to store. Hand-built *anchor* systems (Aurelia, Cinder, the story's sites) replace the generator at
their addresses. The save stores only what the player changed: bases, terrain stamps, discoveries, people.

### 4.2 Galaxies (real ones)

A galaxy's age, gas and metallicity decide what you find there. Giant planets are more common around metal-rich
stars (Fischer & Valenti 2005), so a metal-poor galaxy is short of giants, and of the rocky building material that
metals provide.

| Galaxy | Real facts | The sky there | What you find |
|---|---|---|---|
| **Milky Way** (home) | Barred spiral; Sol and Aurelia sit in the Orion Spur | The familiar band of stars and dust | Real stars near home; everything else procedural |
| **Large Magellanic Cloud** | Irregular satellite about 160,000 ly away; the Tarantula Nebula is the Local Group's most active star-forming region; about half the Sun's metallicity | Glowing nebulae, hot blue stars, the Milky Way spread across a huge arc of sky | Young, hot, UV-blasted systems; few giant planets; metals are scarce and valuable |
| **Andromeda (M31)** | Spiral about 2.5 million ly away, larger than ours; whether it merges with the Milky Way is now judged closer to a coin flip over the next 10 billion years | A bigger, brighter galactic band | Metal-rich, with many giants; the derelict Dyson swarm (Act III) |
| **M87** | Giant elliptical about 53 million ly away; old red stars and little gas; central black hole of 6.5 billion suns, imaged by the EHT in 2019; jet about 5,000 ly long | A smooth golden glow of old stars, with the jet as a blade of blue light across it | Old, quiet, metal-rich systems; almost no young worlds; the Unhurried (Act IV) |
| **Hoag's Object** (late, optional) | Ring galaxy about 600 million ly away; a ring of young blue stars around an old yellow core, origin still debated | A ring of blue fire around the sky | A real unsolved mystery, left unsolved on purpose |

### 4.3 Star systems from physics

The generator runs the same chain an astronomer would, so worlds make sense together:

1. **Star:** mass drawn from an initial mass function. Luminosity follows from mass (roughly L ∝ M^3.5 on the main
   sequence), and so do colour and lifetime. Remnants (white dwarfs, neutron stars, dormant black holes like Gaia BH1)
   appear at their real rates.
2. **Habitable zone:** the conservative and optimistic edges come from luminosity (Kopparapu et al. 2013).
3. **Planets:** mass → radius from empirical mass-radius relations (Chen & Kipping 2017). Equilibrium temperature is
   T = 278.6 K × L^¼ / √a × (1−A)^¼ (a in AU, L in suns, A albedo); an Earth-like albedo at 1 AU gives 255 K, and the
   greenhouse effect makes up the rest.
4. **Air:** kept or lost by escape velocity against stellar irradiation (the "cosmic shoreline": Zahnle & Catling
   2017). M-dwarf planets lose their primordial hydrogen to flares, as JWST's TRAPPIST-1 results suggest.
5. **Tides:** close-in planets around small stars are tidally locked, giving one day side, one night side and a
   twilight ring.
6. **Moons, rings, belts:** rings appear inside the Roche limit. Icy moons of giants are heated by tides.

### 4.4 Kinds of world

Each kind of world is a set of bakes and shader uniforms, not a new shader program (see §9.4).

| Kind | Real analogue | What makes a base hard | The moment players remember |
|---|---|---|---|
| Airless rocky moon | The Moon | 15-day nights, radiation, sharp dust | Earthrise over a crater rim; walking into a lava tube |
| Thin-air cold desert | Mars | Dust storms that last months, perchlorate in the soil, thin CO₂ air | A blue sunset (fine dust scatters blue light forward, so the sky around the setting sun glows blue) |
| Ocean world with land | Earth | Storms, salt, depth and pressure | Landing on a floating city at night |
| Tidally locked "eyeball" | Proxima b, TRAPPIST-1e | Flares from the star, a scorched day side, a frozen night side, permanent winds | A sun that never moves, low on the horizon forever |
| Ice-shell ocean moon | Europa, Enceladus | The giant's radiation belts (sieverts per day at the surface), 20–40 km of ice | Plumes erupting into space; a melt probe going down |
| Haze moon with methane seas | Titan | 94 K, about 1.5 bar of nitrogen | Flying with strapped-on wings in thick air at 1/7 g |
| Venus-like | Venus | 92 bar and 460 °C at the surface | Aerostat cities near 50 km up, where pressure is Earth-like |
| Gas giant | Saturn, Jupiter | No surface; 1.07 g at Saturn's 1-bar level, 2.5 g at Jupiter's | A helium-3 skimmer above banded storms |
| Lava world | 55 Cancri e | Surface hot enough to melt rock | Mining by drone, watching from a moon |
| Mini-Neptune / possible ocean world | K2-18b (much debated) | Crushing depth beneath hydrogen | A science quest, not a home |
| Rogue planet | Free-floating planets | No sun at all | A base heated by the planet's own core |
| Two suns | Kepler-16b | Shifting light and seasons | Double sunsets (a second light slot: §9.6) |
| Around a dead star | WD 1856+534 b, the pulsar planets | Hard radiation | Light from a white dwarf the size of a planet |
| Asteroid or comet | Belt objects, Bennu | Almost no gravity | Hollowing out a rock and spinning it up for gravity |

### 4.5 The home system (anchor)

- **Aurelia:** the ocean world (exists). Cities, seasteads, the capital Port Halyard.
- **The Shoals:** the ring of broken rock round Aurelia (exists as the belt). In the lore it's the remains of a
  second moon that strayed inside the Roche limit. It hides the Glint.
- **Vesk:** the cratered moon (exists). Lava-tube skylights, ice in shadowed polar craters, "peaks of eternal light" on
  crater rims.
- **Orun:** the ringed gas giant (exists; since M0 it sits at its true distance, 0.4 AU out, so from Aurelia it's a bright amber point until you fly there). Gains two moons: **Ketl** (an Enceladus-like moon with plumes and possible
  microbes) and **Murk** (Titan-like).
- **The Undertow:** a second strait, out beyond Orun.

---

## 5. Getting around

### 5.1 Seamless descent (the core feature)

One world, with renderers handing off by altitude. None of these handoffs may stall a frame:

| Altitude (one-tenth scale) | What draws the ground | Notes |
|---|---|---|
| Far away | A sphere drawn at a capped distance (§9.3) | Baked colours, one draw call |
| Orbit to about 60 km | The baked sphere (today's renderer) | Clouds and atmosphere shells as now |
| About 60 km down to the surface | A quadtree terrain on the cube-sphere (§9.4) | Fades in under the sphere, then the sphere is hidden |
| Inside the cloud layer | Screen fog plus the inside atmosphere mesh | Re-entry glow goes in the finish pass |
| Last kilometre | Terrain tiles, boulder scatter and base modules | Landing lights are emissive decals, not real lights |
| Pad, then airlock | Base exterior, then interior | The interior is geometry compiled at load and shown while you're near or inside |

### 5.2 Flight model

- **Now:** arcade flight, where the velocity pulls onto the nose (`integrate()` in `src/flight.ts`).
- **Next:** Newtonian flight with a flight assist you can switch off. Bodies move on Kepler orbits (on rails). Ships use
  patched conics: one dominant body at a time, with a trajectory prediction line. The rocket equation is real: Δv =
  v_e · ln(m₀/m₁). Ships run fusion drives (plausible but not yet built), so fuel and mass are always a resource.
- **Time warp:** available when no engine is firing and nothing is near. Bases keep running during warp (§9.9).

### 5.3 Landing, by kind of world

- **No air** (Vesk): a powered descent all the way down. Engine plumes blast regolith sideways at high speed; in 1969
  Apollo 12 sandblasted the Surveyor 3 probe from about 160 m away. So pads need berms, and landing off-pad sandblasts
  nearby modules (which then need maintenance).
- **Thin air** (Mars-like): a heat shield, then supersonic retro-propulsion. Dust storms ground flights.
- **Thick air** (Aurelia, Murk): re-entry heating, wings and lift, clouds and weather. Ocean pads on seasteads.
- **No surface** (gas giants): dock with aerostats at the 1-bar level.

### 5.4 On foot and on wheels

- **Gait follows gravity.** People switch from walking to running at a Froude number near 0.5 (v = √(0.5 g L)). With
  0.9 m legs that gives 2.1 m/s on Earth, 1.3 m/s on Mars and 0.85 m/s on the Moon. That's why Apollo astronauts
  loped and skipped. The animation blends on that number, not on fixed speeds.
- **Dust is an enemy.** Lunar dust is sharp, charged and sticky. Mars dust carries perchlorate (0.5–1% of the soil at
  the Phoenix site), which is bad for the thyroid. Suitports and dust locks are modules you'll want.
- **Rovers** have real suspension in low gravity: they bounce, slide and roll over.

### 5.5 The slow road (no wormholes)

Without straits, star travel is honest and brutal. These are figures for constant 1 g, accelerating half the way and
braking the other half, worked out from the relativistic rocket equations:

| Trip | Ship time | Time outside | Top speed | Fuel ratio, perfect photon rocket |
|---|---|---|---|---|
| Proxima (4.24 ly) | 3.5 yr | 5.9 yr | 0.95 c | 39 : 1 |
| Aurelia → Sol (49 ly) | 7.7 yr | 50.9 yr | 0.9993 c | 2,760 : 1 |
| Galactic centre (26,700 ly) | 19.8 yr | 26,702 yr | ≈ c | 7.6 × 10⁸ : 1 |
| Andromeda (2.5 Mly) | 28.6 yr | 2.5 million yr | ≈ c | 6.7 × 10¹² : 1 |

Realistic fusion ships reach about 0.05–0.12 c, so Aurelia to Sol takes centuries. Breakthrough Starshot aimed for
20% of light speed with gram-scale probes, and has stalled. **This is why the straits matter: they're the only way to
get anywhere within a lifetime.** The table also drives the story's letters: a message to Earth and its answer take
98 years.

### 5.6 Straits (the one miracle)

**What physics says:**

- General relativity allows traversable wormholes (Morris & Thorne 1988), but the throat has to be held open by
  *exotic matter*: matter with negative energy density as a passing light ray sees it (a violation of the null energy
  condition). Quantum effects such as the Casimir effect do make small amounts of it. Recent papers reduce how much is
  needed, or find it in modified gravity. None of this is confirmed, and nobody knows how to make a macroscopic amount.
- **A wormhole is also a time machine waiting to happen** (Morris, Thorne & Yurtsever 1988). Move one mouth fast, or
  park it deep in a gravity well, and its clock falls behind the other mouth's. Through the throat, the two clocks stay
  in step. The same paper suggests **moving a mouth by charging it and pulling it with an electric field.**
- If a loop through wormholes would return you *before you left*, Hawking's **chronology protection conjecture**
  (1992) says vacuum fluctuations pile up in the throat and destroy it first (see also Kim & Thorne 1991). It's not
  proven; the game treats it as true.
- **What one looks like:** a sphere showing the other side's sky, lensed, with your own sky wrapped round its rim.
  James, von Tunzelmann, Franklin & Thorne (2015) rendered exactly this from a three-parameter metric: throat radius,
  throat length and lensing width.

**What the game takes from it.** Every strait has a **throat radius** (what fits through), a **length** (transit
time),
a **mass** (lensing, and what it costs to tow), a **time offset** between its mouths, and a **drift** (years per year,
if a mouth sits in a gravity well). Then:

- **Every route has a time price.** The route planner shows three numbers: distance, your own elapsed time, and how
  much time will have passed at home when you get back. Going out by one strait and back by another can cost years at
  home while only weeks pass for you. This is the twin paradox, played on a graph.
- **No loop may run backwards.** If a loop's time price drifts toward zero, it's a countdown: before the loop would let
  you arrive before you left, its weakest strait tears. (For the code: every cycle in the network graph must stay
  non-negative, the same check Bellman-Ford does for negative cycles.)
- **Radio goes through.** Relay buoys at the mouths make the network a faster-than-light messaging system. Anywhere off
  the network waits for light.
- **Mass is measured, not stated.** You learn a mouth's mass the way astronomers do, by timing rocks that orbit it
  (Kepler's third law).
- **Transit is a cinematic**, and it doubles as the loading screen while the next system bakes (§9.5).

**A worked number (the Act I clock).** A clock orbiting a black hole in a circle at radius r runs at √(1 − 3GM/rc²) of
the outside rate. At r = 30 GM/c² that's 0.949, about 5% slow. If the Glint's far mouth has slipped to that orbit, a
loop that today returns you 1.4 years after you left shortens by about 0.05 years every year. That gives **28 years**
before it would reach zero. If the Glint masses about 10¹⁵ kg (a 10 km asteroid), its collapse would release up to
mc² ≈ 9 × 10³¹ J. At 1 AU that's about 3 × 10⁸ J/m², roughly 2.7 days of sunlight arriving in an instant. In the
Shoals, next to Aurelia, it would be far worse.

### 5.7 Black holes

- **The Cinder system** has a dormant stellar black hole. That's real: Gaia BH1 (2022) is a Sun-like star orbiting a
  roughly 10-solar-mass black hole that gives off no light of its own. You find it from how the stars move and how it
  bends light, not from a glow.
- **M87\***: 6.5 billion solar masses. At the horizon of a hole that big, tides are gentle; time dilation is not. Its
  spin powers the jet (Blandford–Znajek), and a spinning hole's ergosphere could in principle be mined for energy
  (Penrose 1969). This is where the Unhurried live.

---

## 6. Bases

### 6.1 Why each world is hard

| World | Night / power | Radiation (dose equivalent) | Shelter that works | Local resources |
|---|---|---|---|---|
| Vesk (Moon-like) | About 4-day nights: it orbits Aurelia every 8.4 days at 36,000 km, tidally locked (the real Moon's nights are 14.8 days). Polar crater rims get near-constant sun. NASA's 40→100 kW fission reactor targets about 2030. | About 1.37 mSv/day at the surface (Chang'e-4) | 2 m or more of regolith, or a lava tube. A thin cover is a trap: secondary radiation makes dose *rise* for roughly the first metre. | Ice in shadowed craters (−200 °C), oxygen from regolith, helium-3 (parts per billion), metals |
| Lava tube (Vesk) | No sun inside | Tens of metres of rock overhead | The tube itself. The Mare Tranquillitatis pit (about 100 m across) opens onto a cave at least 45 m wide that holds a steady ~17 °C. | Shelter is the resource |
| Mars-like | Sunlight at about 43% of Earth's; global dust storms can last months (one ended the Opportunity rover in 2018) | 0.64–0.67 mSv/day at the surface (Curiosity RAD); 1.84 mSv/day in transit | Regolith berms, water walls | CO₂ → O₂ by solid-oxide electrolysis (MOXIE), water ice, methane via Sabatier |
| Eyeball world | Permanent day on one side; flares | Flares from the M-dwarf | Terminator sites; flare shelters | Night-side ice, day-side sun |
| Ice-shell moon | Giant planet's shadow | Sieverts per day near the giant | Under the ice (Europa's shell is 29 ± 10 km by Juno, 2025) | Water, salts, phosphates (found in Enceladus's plumes) |
| Titan-like | Faint sunlight through haze | Thick air is a good shield | Insulation; 94 K outside | Hydrocarbon lakes (but oxygen is scarce) |
| Gas giant aerostat | Fast days | Magnetosphere | Altitude and distance | Helium-3, hydrogen |
| Spin habitat (asteroid) | Any | Rock shielding | Spin no faster than about 2 rpm: 224 m radius for 1 g, 894 m at 1 rpm | Everything in the rock |

### 6.2 What a person needs per day

These are NASA's design figures (the *Baseline Values and Assumptions Document*, BVAD), used directly in the sim:

| Need | Per person per day |
|---|---|
| Oxygen | 0.82 kg (about 34 g/hour) |
| CO₂ to remove | 1.04 kg |
| Drinking and food water | about 2.5–3.5 kg (hygiene is extra) |
| Food | about 1.8 kg as packed |
| Heat to reject | about 100–140 W (body heat), on top of every machine |

**Scale check that becomes gameplay:** MOXIE on Mars made 122 g of oxygen over its whole mission, peaking at about
12 g/hour at 98% purity. One person breathes about 34 g/hour, so keeping one person alive takes **three MOXIE-class
units running nonstop.** A crew of six needs a plant. The ISS recycles about 98% of its water; a base that recycles less
needs a supply chain.

### 6.3 Power and heat

- **Sunlight:** 1,361 W/m² at Aurelia's distance (if it's 1 AU from its star), about 590 W/m² at a Mars-like distance,
  dimming during storms. Panels gather dust.
- **Nuclear:** fission (in the class of NASA's Fission Surface Power) runs through night and storms. RTGs power small
  outposts and rovers. Fusion is the late game.
- **Storage:** batteries for hours, regenerative fuel cells for days. Vesk's four-day night (fifteen on Earth's Moon) is the reason a moon base needs a
  reactor or a crater-rim site.
- **Heat:** in vacuum, the only way to lose heat is to radiate it. Every kilowatt you use comes back as heat, so
  radiators are a module with real area. Getting this wrong is the most common way a new player's base dies, and the
  most satisfying problem to fix.

### 6.4 Radiation

Each person carries a dose ledger. NASA's career limit is **600 mSv** (set in 2022), and the game uses it as the line
past which cancer risk climbs. Solar particle events come with minutes to hours of warning, so everyone has to reach a
storm shelter (a water-walled sleeping area works). Shelter depth and placement are real choices, and thin cover is
worse than it looks (§6.1).

### 6.5 Modules (first set)

- **Habitats:** rigid hab, inflatable hab, regolith-shelled hab (printed from sintered regolith), lava-tube liner.
- **Life support:** air plant (electrolysis, CO₂ scrubbing, solid-oxide electrolysis on CO₂ worlds), water recycler,
  greenhouse (LED or sunlight; Mars soil needs its perchlorate washed out first), suitport, dust lock, medbay.
- **Power and heat:** solar field, reactor, RTG, batteries, fuel cells, radiators.
- **Resources:** ice miner, regolith excavator, oxygen-from-regolith plant, Sabatier reactor, propellant depot, smelter,
  printer.
- **Transport:** landing pad (bermed), rover garage, mass driver (Vesk's low gravity makes this cheap), comms relay.
- **Shelter and people:** storm shelter, galley, quarters, gym (low gravity costs bone), school, chapel or garden.

### 6.6 Building

- Pick a site from orbital scans: slope, sunlight hours, shadowed ice nearby, a skylight.
- Placement snaps to the local tangent frame. Terrain under a module is levelled by a **stamp** stored in the save.
- Construction is done by drones, printers and your own hands. A module needs materials, time and power to build.
- Modules connect with tunnels, power lines and pipes. The sim follows flows through them (§9.9).

### 6.7 Logistics and economy

- **Δv is the price of everything.** Lifting from Vesk is cheap; lifting from Aurelia is expensive. So Vesk ends up
  supplying orbit, as the Moon could for Earth.
- **Production chains:** ice → water → H₂ + O₂ → propellant. CO₂ + H₂ → CH₄ + H₂O (Sabatier). For scale, one proposed
  six-person Mars ascent vehicle needs about 31 t of oxygen and 9 t of methane.
- **Traders, factions and contracts** sit on top of the chains. Prices follow scarcity and the time price of each
  route.

### 6.8 How bases fail (where stories come from)

Reactor trip during the long night; radiator punctured by a micrometeoroid; flare with crew outside; dust storm over
the solar field; pressure leak; plume damage from a careless landing; a crop blight in a closed loop; a medical
emergency 90 minutes from the nearest surgeon; a strike over dose limits. Each failure is a sim state the storyteller
(§8.8) can pick up and build a story around.

---

## 7. Life

### 7.1 Your body

- **Age:** you age in your own elapsed time, not universe time.
- **Gravity:** in microgravity, astronauts lose about 1–1.5% of hip and spine bone density a month. Nobody yet knows
  what Moon or Mars gravity does over years. The game uses a tunable curve and says so. Years on Vesk make Aurelia's
  1 g hard: going back down is a recovery arc.
- **Dose:** the ledger from §6.4.
- **Children born off-world:** a real unknown. The game makes a clear rule here and keeps it honest that it's invented.

### 7.2 People

Crew, friends, rivals, partners, children. Every relationship has a history, and that history is dated in *both* your
times. Each person has skills (piloting, engineering, botany, medicine, science, leadership), needs (sleep, light,
privacy, purpose) and opinions about what you've done.

### 7.3 Time

The journal shows every person you know with two ages: theirs and yours. A strait loop or a stay deep in a gravity well
opens a gap between them. The game makes those gaps visible and lets them hurt.

### 7.4 Generations

When you die (of age, dose or accident), you continue as an heir you've raised or mentored. Bases, relationships,
debts, reputation and unfinished conversations carry over (§8, Act IV).

### 7.5 Pace

When you're playing actively, time runs at a few minutes of game time per real second. Between chapters the game
jumps months or years and shows a summary of what happened. The base sim catches up in closed form (§9.9), not tick
by tick.

---

## 8. Story

### 8.1 Premise and theme

*Four hundred and twelve years ago the ark* Long Patience *crossed 49 light-years from Sol and put 3,000 sleepers down
on Aurelia. The landing went badly: the archive lander sank in the Gulf of Settling and took most of Earth's library
with it. Aurelians rebuilt (fusion, orbital yards, an old base on Vesk), but Earth is a 98-year round trip of letters
away, and no one wants to board a generation ship.*

*You're born in Port Halyard in 412 AL (after landing), with a twin named Ren.*

**Theme: everyone you love lives at a different speed.** The question the game asks: what is one life worth in a
universe this old? Its answer is what you build, who you raise, and which conversations you finish.

### 8.2 Cast (first pass)

- **You:** player-made (name, look, pronouns). You fly the white-and-orange ship from the existing three.
- **Ren:** your twin, flying the dark ship with teal trim. Restless; signs up for the first expedition.
- **Teodor "Teo" Achebe:** your classmate and rival, flying the red-and-gold ship. Later runs the Vesk Combine's yards.
- **Commander Ilse Varga:** runs Vesk station. Practical and tired. Teaches you that every gram counts.
- **Dr. Halvard Neis:** ring dynamicist. Spots the gap in the Shoals that something invisible keeps clear.
- **Minister Marisol Quan:** of the Aurelian Concord. Wants the Glint closed and has good reasons to.
- **Sefa Toleafoa:** matriarch of the Drift, people who've lived in spin habitats at 0.3 g for 70 years. She can't
  visit Aurelia's 1 g and wants to see the sea before she dies.
- **WREN:** Vesk's base AI. Honest about its limits. Not a villain, ever.
- **The Unhurried:** the strait builders. Barely a voice.

### 8.3 Factions

The **Aurelian Concord** (government, cautious), the **Vesk Combine** (industry: propellant, metals, helium-3), the
**Drift** (spin-habitat people of the Shoals, who are physically adapted to low gravity), the **Readers** (they believe
the strait offsets are scripture, and they're half right), and **Earth** (49 light-years away, speaking only in letters).

### 8.4 Acts

**Prologue: Graduation Flight (age 19).** The existing camera tour becomes the final exam: three ships in formation
through the Shoals, across the day side (Vesk a small crescent 36,000 km off), over the night-side cities. At the end, one star in the Shoals shows
up twice: a tiny Einstein ring around nothing.

**Act I: Vesk (ages 19–31).** Your first posting is Vesk, where the old base is failing. The new base goes down a
skylight into **the Cistern**, a lava tube, because tens of metres of rock beat any shield you could bring. You learn the four-day
night, ice mining in the polar craters, dust, and dose. Meanwhile, Neis's ring maps show a gap in the Shoals that
something heavy and invisible keeps clear, the way small moonlets clear gaps in Saturn's rings. You fly the survey and
find **the Glint**: a 300 m sphere with a different sky inside it. You measure its mass by timing the rocks that orbit
it. Ren joins the first expedition through. A laser letter from Earth arrives: 49 years in flight, answering one
Aurelia sent 98 years ago. It mentions "straits." *Earth knew.* Ren comes back by a different route, through **the
Undertow** out past Orun, **11 years after leaving and 4 months older.** You're 31; Ren is 20. Ren brings bad news: the
expedition's tug knocked the Glint's far mouth inward, toward the black hole in the Cinder system. Its clock now runs
5% slow. Neis does the sums: **28 years** until the loop would close. *(Base-building payoff: everything you built on
Vesk is what makes Act II possible.)*

**Act II: Cinder (ages 31–45).** Through the Glint is **Cinder**, a red dwarf that orbits a dormant black hole, and
**Hollin**, a world that always faces its star. You build on Hollin's terminator (the Dusk Line), with flare shelters,
night-side ice and day-side sun. On the night side stand radio-silent pillars. Neis notices the network's time offsets
form an exact pattern, ratios no accident would produce: the straits are a signature. Earth's next letter explains the
"Day of Two Suns": Sol had a strait in its outer system, it tore, and that's why Earth never sent another ark. Then
**the choice**, which you have to build:

- **Lift it:** charge the far mouth and haul it out of the black hole's well with a ring of field stations, powered by a
  colony on Hollin. This keeps the network.
- **Move home's mouth:** tow the Glint away from Aurelia, out of the Shoals. Slower and cheaper; it buys distance, not
  time.
- **Close it:** feed it ordinary matter until it pinches off. Aurelia is safe and cut off; the Undertow remains.

Each faction backs a different option, and each option is a base-building programme with a deadline.

**Act III: Many Skies (ages 40–60).** The long loops open up. The **LMC:** a base on a UV-blasted world under the
Tarantula's nebulae, where metals are scarce. **Andromeda:** a derelict Dyson swarm around an orange star, still
running with its builders long gone, still beaming light at something far away (in the spirit of Starshot, at the
scale of a star). Back home, a side arc on **Ketl:** microbes in the plume. That would be the first alien life ever
found, and it's microbial, because the science says that's where to look. The deadline arrives (you're about 59). The
choice you made in Act II plays out, and so does how well you built it.

**Act IV: The Unhurried (age 55 to the end, then your heir).** The pattern in the offsets points to **M87.** The
Unhurried live deep in M87\*'s well, where time runs about a thousand times slower: a year of yours is about nine hours
of theirs. They're unhurried thinkers too, so one of their sentences takes about three of your years. You start a conversation your heir will finish. What they reveal: they built the straits as listening
posts. Far away they've seen what might be a **bubble of lower vacuum**, expanding at nearly light speed. That's real
theoretical physics (Coleman & De Luccia 1980); the Higgs field may be metastable. The game takes one liberty: in real
estimates, a bubble forming within the age of the universe is absurdly unlikely, and here one may already have. They're
slow, so they can't finish the measurement. You're quick, so you can.

### 8.5 Endings

1. **Open Water:** the Glint is lifted and the network stays open. Your line helps finish the measurement. The
   epilogue jumps millions of years.
2. **Harbour:** the Glint is closed. Aurelia stays safe, small and at peace. Ren goes on without you.
3. **The Deep Well:** you go down to the Unhurried. You age a year while the universe ages a thousand. The last scene
   is from the far future.
4. **Letters Home:** you take the network as close to Sol as it reaches, then the slow road, and you deliver the answer
   in person.

**Failure** isn't game over: if the deadline passes, the Glint tears, the Shoals burn and Aurelia's facing hemisphere
is scorched. Life goes on, as a refugee story.

### 8.6 Side stories (authored)

*The Sunk Archive* (diving for the ark's library) · *Night Shift* (the reactor trips at the start of the four-day
night) · *Grandmother Sefa* (getting a woman built for 0.3 g down to see the sea) · *Murk Wings* (flying on the
Titan-like moon) · *Ketl's Breath* (the microbes) · *Dust* (perchlorate sickness at a dry outpost) · *Choir of
Pillars* (Hollin's night side) · *Ren's Log* (the 11-year loop, from the inside) · *Two Suns* (a world with double
sunsets) · *Orun's Deep* (an aerostat helium-3 mine in a storm).

### 8.7 Stories from the simulation

A **storyteller** watches sim state (resources, dose, morale, relationships, ages, time prices) and picks events:
flares, leaks, births, romances, feuds, rescues, letters. It paces them by tension and quiet stretches, and gives each
kind of world its own list. It never invents physics; it only finds drama in the numbers.

### 8.8 Writing rules

Show science through play, not lectures. No technobabble: if a word appears, the thing it names is in the game. Dates
are given in both times. Nobody is evil for nothing; every faction is right about something. Death is permanent and
mourned.

---

## 9. Technical architecture

### 9.1 Code layout (target)

```
src/
  main.ts              boot, loop, frame (stays small)
  universe/            seeds, addresses, galaxies, sectors, star/planet generators, anchor systems
  space/               frames, floating origin, orbits (Kepler, patched conics), time & time warp
  render/              planets (sphere + terrain), skies, straits, black holes, far-body clamp, materials library
  bake/                bakeCube + per-world bake recipes, bake queue and memory budget
  terrain/             quadtree, tile workers, height atlas, stamps, scatter
  base/                modules, placement, networks (power/air/water/heat), construction
  sim/                 life support flows, economy, health, storyteller (runs in a worker)
  people/              characters, relationships, ages, heirs
  story/               facts store, beats, ink dialogue, endings
  ship/ flight/        (existing ship.ts, flight.ts grow here)
  ui/                  HUD, maps, route planner, build menu, journal
  save/                IndexedDB, schema versions, migrations
  audio/               WebAudio graph per medium
```

### 9.2 Coordinates and precision

GPUs use 32-bit floats: at 640 km from the origin the smallest step is 6 cm; at 6,400 km it's 0.5 m. That makes
walking jitter.

- **World positions are float64** (plain JS numbers), relative to the current body's frame.
- **Floating origin:** each frame, the renderer draws everything relative to the camera, so the GPU only ever sees
  small numbers. Keep the logarithmic depth buffer; set the near plane to about 0.05 m on foot.
- Physics runs in a local bubble around the player (§9.10).
- Universe time is float64 seconds since landing, which is precise to microseconds over centuries.

### 9.3 Far things

Bodies beyond a few thousand km are drawn at a capped distance and scaled down to match (same angle on screen, same
look), with sorting kept in a fixed order. That keeps it to **one scene and one render pass**, as AGENTS.md wants. No
second "scaled space" pass.

### 9.4 Planet surfaces

- **A quadtree on the cube-sphere**, with tiles morphing smoothly between detail levels (CDLOD).
- **All tiles in one draw:** a single grid geometry as an `InstancedMesh`. Per instance: cube face, offset and scale,
  and a layer in a **height atlas** (`DataArrayTexture`). The vertex shader reads height from the atlas. 400 tiles of
  33×33 vertices is about 0.8M triangles in one draw call.
- **Tiles are generated in Web Workers** from the same terrain function that the bakes use, ported to TypeScript and
  seeded per tile. The worker heights are the source of truth for both rendering and collision, so the two always
  match.
- **Colour:** the baked cube gives the big picture; a small texture array (regolith, rock, ice, sand) plus slope and
  height splatting gives detail up close.
- **Scatter:** boulders as instances per tile (crater and boulder sizes follow real power-law distributions).
- **Stamps** (levelled pads, dug trenches) are stored in the save and applied when tiles are built.
- **Same program for every world:** a new world means new bakes and uniforms, never a new shader program.

### 9.5 Bakes and streaming

- Today Aurelia's bakes are about 134 MB for the 2048² surface cube with mips, plus about 34 MB each for relief and
  clouds. **About 200 MB for one detailed planet.** So:
  - only the nearest world or two are baked at full size;
  - everything else is baked at 512² (about 8 MB per cube);
  - full-size bakes are redone during the approach, a few faces per frame;
  - single-channel data (clouds) goes into single-channel targets.
- **A new system bakes during the strait transit or time warp.** The cinematic is the loading screen.
- Hard cap: about **512 MB of resident textures.**

### 9.6 Lights and stars

AGENTS.md: one sun, the planet's shine, a camera fill, and never adding or removing lights mid-flight. The plan keeps
all of that and adds one thing:

- **A second sun slot,** a directional light created at load with intensity 0. It lights up only in binary systems.
  Since it always exists, programs never recompile. *(When this lands, update AGENTS.md's Lights section in the same
  commit.)*
- Star colour and brightness are light uniforms (an M-dwarf is orange-red and dim; a white dwarf is blue-white).
- **Base lights at night** (floodlights, pads, windows) are emissive meshes plus **light decals**: a fixed-size uniform
  array (for example 16 spots) that the terrain and module shaders read. These are not real lights.

### 9.7 Straits and black holes

- **Lensing lookup, baked once:** integrate light rays through the wormhole metric (as in James et al. 2015) on the
  CPU at load, and store deflection against impact parameter in a small texture.
- **Per frame:** a sphere impostor computes each pixel's impact parameter and reads the deflection from the table. Rays
  that pass through the throat sample the **destination sky cube**, baked on approach. Rays that miss sample our sky,
  bent. This costs one texture lookup and two cube lookups per pixel.
- Black holes use the same method with a Schwarzschild/Kerr table, plus an accretion disk with Doppler beaming
  (brighter on the side coming toward you) and gravitational redshift.
- Guard every `sqrt`, division and `normalize`: a single NaN turns into a black square under bloom.

### 9.8 Bases and people

- Each module type is one `InstancedMesh` (or a `BatchedMesh` for variety), so a hundred-module base stays at a
  handful of draws.
- **Interiors** are separate geometry, compiled at load and visible only near or inside the base.
- Models come from Blender as glTF, with meshopt-compressed geometry and KTX2 textures. That replaces the code-built
  ship stand-ins.
- Characters are a few `SkinnedMesh` rigs with animation blending. The gait blend runs off the Froude number (§5.4).

### 9.9 Simulation

- **Fixed timestep,** separate from rendering: about 60 Hz for local physics, about 1 Hz for base flows.
- **The base sim runs in a worker** and is **event-driven during time warp.** It computes the time until the next
  event (a tank empties, a battery fills, a part fails) and jumps straight there. A ten-year chapter skip costs
  milliseconds.
- Orbits are on rails, using Kepler elements.

### 9.10 Physics

Rapier (WASM) in a **local bubble** around the player: rovers, landing gear, walking, modules as colliders. Terrain
collision comes from the worker heights. The bubble moves with the floating origin.

### 9.11 Story engine

- A **facts store** (key → value): `glint.found`, `ren.returned`, `year`.
- **Beats** fire when conditions over facts are met, including deadlines in universe time.
- Dialogue is written in **ink** (inkjs, MIT licence).
- Endings are just beats with heavy conditions.

### 9.12 Saves

IndexedDB holds the seeds plus deltas (bases, stamps, people, facts, discoveries), small enough to autosave on every
landing and docking. The schema is versioned with migrations from the first save.

### 9.13 Audio

The medium decides what you hear:

- **Vacuum:** only your suit, your breathing, and sound carried through anything you're touching.
- **Mars-like:** quieter, with two speeds of sound. Perseverance's microphones measured about 240 m/s for low pitches
  and about 250 m/s for high ones.
- **Titan-like:** loud, with a speed of sound near 200 m/s.

Music is adaptive to place and to how much time has passed.

### 9.14 How each AGENTS.md rule carries over

| Rule | How the plan keeps it |
|---|---|
| One half-float buffer → bloom → finish → FXAA | Unchanged. Re-entry glow, visor dust and the strait flash go in the finish shader. |
| No `OutputPass`, no MSAA | Unchanged |
| Bake once, look up every frame | Every world and every destination sky is a bake. Lensing is a baked table. |
| Every `ShaderMaterial` includes `LOGDEPTH_*` | Terrain, straits, black holes and decal shaders included. Add a lint check. |
| Fixed lights | Plus one second-sun slot, always present (§9.6) |
| Materials created at load, `compileAsync` before the loading screen goes | A materials library builds every program at boot, including interiors, skinned meshes, straits and black holes |
| Change uniforms, not programs | World types, star colours, binaries and night lighting are all uniforms |
| Many copies → `InstancedMesh` | Terrain tiles, boulders, modules, belts, crowds |
| No per-frame allocation or `traverse` | Quadtree selection and floating-origin rebasing reuse arrays |
| Update DOM text only when it changes | HUD and journal diff their text |

---

## 10. Budgets

Measured at 1.5x resolution on the reference MacBook. Today's numbers are the baseline.

| Scene | FPS | Programs (total, after load) | Draws | Triangles | Notes |
|---|---|---|---|---|---|
| Space, today | 60 | about 44 | about 115 | about 1.3M | Baseline |
| Low orbit / descent | 60 | 80 max, compiled at load | 200 | 1.8M | Terrain is one draw |
| Surface at a base | 60 | same | 300 | 2.5M | Modules instanced; scatter tiered |
| Inside a base | 60 | same | 200 | 1.5M | Exterior culled |
| Strait transit | 60 | same | 150 | 1.0M | While the next system bakes |
| Bake for a new system | n/a | n/a | n/a | n/a | 2 s or less, hidden by the transit |
| Resident GPU textures | n/a | n/a | n/a | n/a | 512 MB or less |
| Longest frame | 17 ms or less | | | | Anything over is a bug |

`renderer.info.programs.length` must not grow after the loading screen. Check it in every milestone.

---

## 11. Roadmap

Sizes are relative: S, M, L, XL. **The first playable goal is the vertical slice (M0–M2): fly down to Vesk, land at a
base, walk inside, and take off again.**

**Status (2026-12-01): the slice (M0–M2) is built and runs at 60 fps** (measured on an Apple M5: at most 70 draws,
0.9M triangles, 29 shader programs, none compiled after load). What's different from the plan above: collisions are
custom (boxes, discs and floors in the base's frame), not Rapier; there are no shadows yet (the terrain doesn't shadow
itself or the base); the cave is lit by light decals with no skylight shaft geometry; the suited figure is built from
code and animated by hand, not a rigged model; Tab-targeting isn't in (the Cistern is the only target); and the tour no
longer passes the gas giant or Vesk, because at true scale they're 0.4 AU and 36,000 km away.

| # | Milestone | Size | Done when |
|---|---|---|---|
| **M0** | **Groundwork:** split `main.ts` into world, view and loop. Universe clock. Float64 positions and floating origin. Switch to one-tenth scale (Aurelia 600 km, Vesk 110 km) and spread the orbits out. A perf harness that logs fps, draws, programs and frame times. Save skeleton. | M | The tour looks the same at the new scale at 60 fps, and the program count hasn't grown |
| **M1** | **Land on Vesk:** instanced quadtree terrain, worker tiles, the height atlas and detail shading. Powered descent, landing gear, plume dust. A bermed pad. | L | Orbit to touchdown with no load and no frame over 17 ms, within the descent budget |
| **M2** | **Walk into the base:** suited character with the Froude gait, airlock, the Cistern (one hand-built lava-tube base), interior, WREN, save and load. | L | **The slice:** fly, land, walk in, walk out, take off |
| M3 | **Build:** placement and stamps, the first modules, the power, heat, air and water network, dose, the event-driven catch-up sim, failures | XL | A player-built base survives a lunar night, or fails for a reason you can read |
| M4 | **Aurelia:** atmospheric entry, inside the clouds, close-up ocean, a seastead pad, weather | L | Land on a floating city at night |
| M5 | **Life:** characters, two ages, relationships, health, the journal, chapter skips, heirs | L | Play from age 19 to 31 with years passing |
| M6 | **Prologue and Act I**, with ink dialogue, the facts store and beats. The Earth letter. Ren's return. | L | Act I playable start to finish |
| M7 | **The Glint:** lensing table, destination sky, transit as loading screen, Cinder system (M-dwarf, dormant black hole, Hollin), second-sun slot, black hole render | L | Through and back; programs unchanged after load |
| M8 | **The universe:** Milky Way density model plus real nearby stars, the physics system generator, the world kinds from §4.4, galaxy and system maps, the route planner with time price. Revisit WebGPU here. | XL | Fly to a random star; it makes physical sense |
| M9 | **Other galaxies:** the LMC, Andromeda and M87 skies and rules, the jet, the Dyson swarm | L | Stand on a world under the Tarantula |
| M10 | **Acts II–IV, the four endings,** the storyteller, side stories | XL | The game is finishable four ways |
| M11 | **Polish:** audio by medium, accessibility, settings, low-end tuning, controller support | L | A full playthrough on the reference MacBook without fans spinning up |

---

## 12. Risks, and what to cut

| Risk | Mitigation |
|---|---|
| Scope: this is years of work | The vertical slice first. Every milestone ships something playable. Cut list below. |
| Terrain LOD complexity (seams, popping, precision) | One proven method (CDLOD) and floating origin from day one. Tested at real altitudes. |
| GPU memory with many baked worlds | A hard texture budget and lower-resolution bakes for far worlds (§9.5) |
| Art: characters, modules, interiors | Code-built stand-ins first (as the ships are now), then Blender/glTF |
| Writing volume | A small authored spine; let the storyteller fill the gaps |
| Precision bugs | Float64 world positions; an automated "walk on Aurelia's equator" jitter check |
| Motion sickness on foot and in spin habitats | Comfort options: field of view, head bob, a fixed horizon |
| WebGPU churn | Stay on WebGL2 until M8; keep code independent of the renderer |

**Cut in this order if needed:** Hoag's Object → playable gas giant aerostats → rovers (fly everywhere instead) →
heirs (one life only) → Andromeda (keep the LMC and M87) → Ending 4.

---

## 13. Sources

**Wormholes, time, black holes**
- Morris & Thorne, *Wormholes in spacetime and their use for interstellar travel*, Am. J. Phys. 56, 395 (1988)
- Morris, Thorne & Yurtsever, *Wormholes, time machines, and the weak energy condition*, PRL 61, 1446 (1988)
- Kim & Thorne, *Do vacuum fluctuations prevent the creation of closed timelike curves?*, PRD 43, 3929 (1991)
- Hawking, *Chronology protection conjecture*, PRD 46, 603 (1992)
- Maldacena & Milekhin, *Humanly traversable wormholes* (2020), [arXiv:2008.06618](https://arxiv.org/abs/2008.06618)
- James, von Tunzelmann, Franklin & Thorne, *Visualizing Interstellar's Wormhole* (2015), [arXiv:1502.03809](https://arxiv.org/abs/1502.03809); and *Gravitational lensing by spinning black holes…* [arXiv:1502.03808](https://arxiv.org/abs/1502.03808)
- Survey of Morris-Thorne wormhole properties: [arXiv:2202.07431](https://arxiv.org/html/2202.07431v3); thin-shell exotic matter: [arXiv:2508.17823](https://arxiv.org/pdf/2508.17823)
- Penrose (1969) on energy from spinning black holes; Blandford & Znajek (1977) on jets
- Gaia BH1: El-Badry et al. (2022), MNRAS. M87\*: Event Horizon Telescope Collaboration (2019)
- Vacuum decay: Coleman & De Luccia (1980); Higgs metastability: Degrassi et al. (2012)

**Bases, bodies, people**
- Lunar lava tube: Carrer et al., Nature Astronomy (2024), [ADS](https://ui.adsabs.harvard.edu/abs/2024NatAs...8.1119C); [Eos](https://eos.org/articles/lunar-lava-tube-revealed-beneath-collapsed-pit); [Astronomy](https://www.astronomy.com/space-exploration/lunar-lava-tube-could-shelter-a-future-moon-base/)
- Lunar poles, shadowed craters, peaks of light: [NASA moonbase environment](https://www.nasa.gov/reference/moonbase-environment/); [Space.com](https://space.com/moon-lunar-ice-poles-artemis-program)
- Lunar surface dose: Zhang et al., Science Advances (2020), Chang'e-4 LND. Regolith shielding: [IAC-24 abstract](https://iafastro.directory/iac/paper/id/82864/abstract-pdf/IAC-24,D3,IP,1,x82864.brief.pdf); [Akisheva & Gourinat 2021](https://mdpi.com/2076-3417/11/9/3853); [DLR 2024](https://elib.dlr.de/210448/1/ME-SBA-2024-Matthi%C3%A4-Berger%20Radiation%20Exposure%20and%20Shielding%20Effects%20on%20the%20Lunar%20Surface-SPACE%20WEATHER.pdf)
- Mars radiation (Curiosity RAD): [Scientific American](https://www.scientificamerican.com/article/radiation-on-mars-managea/); [JPL](https://www.jpl.nasa.gov/news/data-from-nasa-rovers-voyage-to-mars-aids-planning/)
- MOXIE: [JPL, end of mission](https://www.jpl.nasa.gov/news/nasas-oxygen-generating-experiment-moxie-completes-mars-mission/); [MIT](https://aeroastro.mit.edu/news-impact/oxygen-generating-experiment-moxie-completes-mars-mission); [PMC paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC9432831)
- Mars perchlorate: [Phoenix soil chemistry](https://experts.arizona.edu/en/publications/detection-of-perchlorate-and-the-soluble-chemistry-of-martian-soi/); [Martian regolith](https://en.wikipedia.org/wiki/Martian_regolith)
- Fission Surface Power: [ANS, Jan 2026](https://www.ans.org/news/2026-01-14/article-7674/nasa-doe-solidify-collaboration-on-a-lunar-surface-reactor/); [Lockheed Martin](https://www.lockheedmartin.com/en-us/news/features/2026/fission-surface-power-endless-power-in-the-lunar-night.html)
- Spin gravity limits: [Design Limits on Large Space Stations](https://arxiv.org/pdf/2408.00152); [Globus, rotation tolerance](https://space.nss.org/wp-content/uploads/Space-Settlement-Population-Rotation-Tolerance-Globus.pdf); [SpinCalc](https://www.artificial-gravity.com/sw/SpinCalc/); asteroid habitats [arXiv:2302.12353](https://arxiv.org/pdf/2302.12353)
- Europa's ice shell (Juno MWR, 2025): [JPL](https://www.jpl.nasa.gov/news/nasas-juno-measures-thickness-of-europas-ice-shell); [paper](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12827049/)
- Enceladus phosphates (Postberg et al., Nature 2023): [JPL](https://www.jpl.nasa.gov/news/nasa-cassini-data-reveals-building-block-for-life-in-enceladus-ocean/)
- Titan and Dragonfly: [Planetary Society](https://www.planetary.org/space-missions/dragonfly); [NASA](https://science.nasa.gov/solar-system/nasas-dragonfly-mission-sets-sights-on-titans-mysteries)
- Life-support figures: NASA *Baseline Values and Assumptions Document* (BVAD), NASA/TP-2015-218570. Career dose limit: NASA-STD-3001 (2022)
- Mars sound speeds: Maurice et al., Nature (2022)

**Stars, planets, galaxies**
- TRAPPIST-1 with JWST: [STScI, TRAPPIST-1 e](https://www.stsci.edu/contents/news-releases/2025/news-2025-109); [STScI, TRAPPIST-1 d](https://www.stsci.edu/contents/news-releases/2025/news-2025-120); [AAS Nova](https://aasnova.org/?p=14537)
- Breakthrough Starshot: [overview](https://en.wikipedia.org/wiki/Breakthrough_Starshot); [status, Scientific American](https://www.scientificamerican.com/article/the-quiet-demise-of-breakthrough-starshot-a-billionaires-interstellar/)
- Habitable zones: Kopparapu et al. (2013). Mass-radius: Chen & Kipping (2017). Cosmic shoreline: Zahnle & Catling (2017). Planets and metallicity: Fischer & Valenti (2005)
- Procedural galaxies (genre reference): [80.lv on Stellar Forge](https://80.lv/articles/generating-the-universe-in-elite-dangerous/); [PC Gamer](https://www.pcgamer.com/the-mind-bending-science-behind-the-planets-of-elite-dangerous)

**Browser tech**
- three.js `WebGPURenderer`: [manual](https://threejs.org/manual/en/webgpurenderer.html); [TSL and the WebGL2 fallback](https://discourse.threejs.org/t/tsl-and-webgl2-vs-webgpu/87974)
- Planet LOD and floating origin in the browser: [Babylon.js real-scale planet](https://forum.babylonjs.com/t/wip-real-scale-planet/56910); [Babylon.js large-world rendering](https://forum.babylonjs.com/t/new-large-world-rendering/61114); [three.js infinite engine on WebGPU](https://discourse.threejs.org/t/from-three-js-to-webgpu-my-insane-journey-building-an-infinite-3d-engine/90779)

*Figures computed for this plan (relativistic trips, Froude gaits, spin radii, float32 steps, collapse energy) use
the formulas quoted next to them. Recompute if you change an input.*
