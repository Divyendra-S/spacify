import * as THREE from 'three'

// Who you can be (AGENTS.md "The figure"): five models from Grab3D (CC0, AI-assisted; see LICENSES/), all on the same
// 24-bone rig, so the one procedural gait drives any of them. Tab goes to the next; the choice is remembered. Only the
// one you are is loaded (each is about 14 MB): the next is fetched when you switch to it.
//
// `aura` is the colour of your magic (fx/magic.ts): the sparks, the bolts, the beam and the light they throw.
// `visor`: the astronaut's gold visor is sharpened to near a mirror (suit.ts). `white`: what the raw sun outside is held
// to on it, so a white suit stays under bloom's threshold.

export type Character = { id: string; name: string; url: string; visor: number; white: number; aura: THREE.Color; aura2: THREE.Color }

export const CAST: Character[] = [
  { id: 'astronaut', name: 'the astronaut', url: new URL('./astronaut.glb', import.meta.url).href, visor: 1, white: 0.66, aura: new THREE.Color(1.0, 0.6, 0.28), aura2: new THREE.Color(1.0, 0.9, 0.7) },
  { id: 'wizard', name: 'the wizard', url: new URL('./wizard.glb', import.meta.url).href, visor: 0, white: 0.85, aura: new THREE.Color(0.35, 0.5, 1.0), aura2: new THREE.Color(0.85, 0.55, 1.0) },
  { id: 'ninja', name: 'the ninja', url: new URL('./ninja.glb', import.meta.url).href, visor: 0, white: 0.85, aura: new THREE.Color(0.8, 0.22, 1.0), aura2: new THREE.Color(1.0, 0.45, 0.25) },
  { id: 'knight', name: 'the knight', url: new URL('./knight.glb', import.meta.url).href, visor: 0, white: 0.8, aura: new THREE.Color(1.0, 0.74, 0.3), aura2: new THREE.Color(1.0, 0.95, 0.75) },
  { id: 'cyborg', name: 'the cyborg', url: new URL('./cyborg.glb', import.meta.url).href, visor: 0, white: 0.8, aura: new THREE.Color(0.2, 0.85, 1.0), aura2: new THREE.Color(0.65, 1.0, 0.9) },
]

/** The one you were last (or the astronaut). */
export const castIndex = () => Math.max(0, CAST.findIndex(c => c.id === localStorage.getItem('ll-char')))
export const remember = (i: number) => localStorage.setItem('ll-char', CAST[i].id)
