# Long Light

A browser space game in Three.js, growing toward the story-driven open-universe game in [PLAN.md](PLAN.md). Today it's
the vertical slice:

1. The opening tour flies over the planet Aurelia.
2. You take the stick and fly to the moon Vesk.
3. You land at the Cistern base and walk in through its airlock.
4. A lift takes you 60 m down into a lava tube.
5. Then you walk back out and take off again.

```sh
npm install
npm run dev   # http://localhost:5174
```

Then the story: report to WREN, recover the crashed drone KESTREL, collect ice, fly Dr. Neis's survey gates, visit
Vesk Station (the old town), and find what keeps a gap in the Shoals clear.

## Controls

Click the game to capture the mouse (Esc frees it). The mouse looks around on foot and steers the ship; **[** and **]**
change its speed. **M** opens the map (again for the system map), **N** mutes the sound.

**Opening tour:**

- **F**: take the stick.
- **B**: start 1.5 km above the Cistern.
- **C**: start on foot in Vesk Station, the town, with your ship on its landing field. Or open
  http://localhost:5174/?town to go straight there.
- **Enter**: continue from your autosave.

**Flying:**

- Steer with the mouse. **W** and **S** set your speed, **Shift** is the afterburner, **A** and **D** roll, **X** stops.
- **T** flies the autopilot to your objective (the Cistern, or the gap in the Shoals).
- **G** switches to hover when you're near the ground.
- **,** and **.** change time warp.

**Hovering and landing:**

- **W A S D** drift, **Space** climbs, **C** descends, and **Shift** goes faster. Move the mouse to turn.
- Touch down at under 2.6 m/s. **Space** lifts off again; **E** steps out once you're down.

**On foot:**

- **W A S D** walk, **Shift** runs, **Space** jumps (two metres, in Vesk's gravity), **C** steps carefully.
- The mouse looks around (first person; **V** for third).
- **E** uses things: the airlock, the lift, WREN, and boarding the ship.
- **V** switches between first and third person.

**Anywhere:** **V** changes the camera, **H** hides the HUD, and **P** shows performance.

The game autosaves when you land, step out, cycle the airlock and talk to WREN.

Before changing anything, read [AGENTS.md](AGENTS.md), which has the performance rules.
# spacify
