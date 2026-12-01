// One autosave slot in IndexedDB. Versioned: an old save the game can't read is ignored rather than misread.

export const SAVE_VERSION = 1

export type SaveData = {
  v: number
  t: number // universe time
  where: 'ship' | 'foot'
  mode: 'flight' | 'hover' | 'landed' | 'auto'
  landedPos: number[] // ship, Vesk's frame
  landedQuat: number[]
  pos: number[] // ship, world (consistent with t)
  vel: number[]
  quat: number[]
  dv: number
  walker: number[] // base frame
  yaw: number
  dose: number // mSv
  seen: string[] // story beats already played
  step?: string // the story's current job
  credits?: number
  ice?: number[] // ice cores taken
  best?: number // best survey-gate run, s
}

const DB = 'long-light', STORE = 'saves', KEY = 'auto'

function open() {
  return new Promise<IDBDatabase>((ok, fail) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
}

export async function save(data: SaveData) {
  try {
    const db = await open()
    await new Promise<void>((ok, fail) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(data, KEY)
      tx.oncomplete = () => ok()
      tx.onerror = () => fail(tx.error)
    })
    db.close()
    return true
  } catch (e) {
    console.warn('save failed', e)
    return false
  }
}

export async function load(): Promise<SaveData | undefined> {
  try {
    const db = await open()
    const data = await new Promise<SaveData | undefined>((ok, fail) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
      r.onsuccess = () => ok(r.result as SaveData | undefined)
      r.onerror = () => fail(r.error)
    })
    db.close()
    return data && data.v === SAVE_VERSION ? data : undefined
  } catch (e) {
    console.warn('load failed', e)
    return undefined
  }
}
