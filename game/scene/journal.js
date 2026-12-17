// The traveller's journal: the named places a hero has reached, and the small gift each one leaves
// with them. Every place in places.js has one entry, one boon and one hint of what lies there.
//
// A place is found when the hero comes within REACH metres of its middle. Finding one adds its boon
// to `effects`, which the walker reads every frame, so the gift applies at once and to any hero:
// a fox or a person, since none of it needs hands.

import { regionsAt } from './map.js'
import { PLACES } from './places.js'
import { REGIONS, REGION_NAMES } from './regions.js'

export const REACH = 16 // metres from the middle of a place at which it is found

// What a boon may change. Paces and recoveries are shares of the base value; sight is metres.
export const EFFECTS = ['walk', 'run', 'endurance', 'recovery', 'sleep', 'water', 'sight']

const UNITS = {
  walk: '% walking pace',
  run: '% running pace',
  endurance: '% running endurance',
  recovery: '% rest recovery',
  sleep: '% sleep recovery',
  water: '% water speed',
  sight: ' m finding range',
}

// Each place gets a name for its boon, a hint for the unvisited list and the effects it adds.
const GUIDE = {
  garden: { boon: 'First Steps', hint: 'An apple tree, boulder and hazel where the journey begins.', effects: { walk: 0.04 } },
  shore: { boon: 'Shore Legs', hint: 'A stony shore of daisies at the edge of Stillmere.', effects: { water: 0.06 } },
  green: { boon: 'Green Lope', hint: 'A great walnut shading poppies and cornflowers.', effects: { run: 0.05 } },
  ford: { boon: 'Ford Walker', hint: 'Riverstones and hawthorn where the road crosses the water.', effects: { water: 0.07 } },
  hollow: { boon: 'Hollow Rest', hint: 'A giant chestnut over mossy logs and ostrich ferns.', effects: { sleep: 0.1 } },
  dell: { boon: 'Dell Runner', hint: 'A dell awash with bluebells and mossy boulders.', effects: { run: 0.06 } },
  burn: { boon: 'After the Bolt', hint: 'Burnt spruces and fireweed where lightning once struck.', effects: { endurance: 0.07 } },
  tarn: { boon: 'Cloudmirror', hint: 'Cottongrass and granite around a still mountain tarn.', effects: { sight: 3 } },
  pass: { boon: 'Pass Stride', hint: 'Two great granite sentinels standing above the scree.', effects: { walk: 0.05 } },
  stones: { boon: 'Standing Patience', hint: 'A ring of tall standing stones among the heather.', effects: { recovery: 0.08 } },
  hag: { boon: 'Hagwater Grit', hint: 'Dead oaks and black obsidian beside dark water.', effects: { endurance: 0.06 } },
  causeway: { boon: 'Causeway Tread', hint: 'Bulrushes and marigolds lining a causeway through the fen.', effects: { water: 0.07 } },
  beach: { boon: 'Salt Air', hint: 'Shells and sea holly along a windswept strand.', effects: { sleep: 0.1 } },
  cove: { boon: 'Driftwood Paddle', hint: 'Driftwood and basalt piled where the sea gave them back.', effects: { water: 0.08 } },
  steps: { boon: 'Terrace Climb', hint: 'Limestone and lavender on a terraced hillside.', effects: { walk: 0.05 } },
  glade: { boon: 'Ember Glow', hint: 'A ring of red maples over a carpet of fallen leaves.', effects: { recovery: 0.09 } },
  down: { boon: 'Downland Lope', hint: 'A wide down covered in lupins.', effects: { run: 0.05 } },
  fallen: { boon: 'Over the Trunk', hint: 'A fallen trunk of enormous size among royal ferns.', effects: { walk: 0.04 } },
  throne: { boon: 'Moss Cushion', hint: 'A giant root fan crowned with moss.', effects: { sleep: 0.1 } },
  ring: { boon: 'Ring Steps', hint: 'A circle of fly agaric toadstools.', effects: { walk: 0.05 } },
  tumble: { boon: 'Tumbledown Hop', hint: 'A tumble of granite boulders on the high ground.', effects: { run: 0.05 } },
  widow: { boon: "Widow's Patience", hint: 'A towering granite rock above the scree.', effects: { endurance: 0.07 } },
  vein: { boon: 'Vein Finder', hint: 'A seam of white quartz running through the rock.', effects: { sight: 3 } },
  teeth: { boon: 'Obsidian Will', hint: 'Jagged obsidian shards standing like teeth.', effects: { endurance: 0.07 } },
  rowan: { boon: 'Lonely Watch', hint: 'A great rowan above bell heather.', effects: { sight: 3 } },
  olive: { boon: 'Thousand-Year Calm', hint: 'An ancient olive with rockrose at its roots.', effects: { recovery: 0.09 } },
  crown: { boon: 'Crown View', hint: 'A ring of pale chalk stones.', effects: { sight: 3 } },
  pipes: { boon: 'Organ Breath', hint: 'Basalt columns rising like organ pipes.', effects: { endurance: 0.07 } },
  beeches: { boon: 'Sevenfold Shade', hint: 'Seven tall beeches standing in a ring.', effects: { recovery: 0.08 } },
  embers: { boon: 'Red Hollow Warmth', hint: 'Red maples and sword ferns in a sheltered hollow.', effects: { sleep: 0.1 } },
  birches: { boon: 'White Birch Sprint', hint: 'White birches over bracken.', effects: { run: 0.05 } },
}

// Every place must have a guide entry, and every effect must be one the walker knows.
for (const key in PLACES) {
  const guide = GUIDE[key]
  if (!guide) throw new Error(`No journal entry for place "${key}"`)
  for (const effect in guide.effects)
    if (!EFFECTS.includes(effect)) throw new Error(`Unknown journal effect "${effect}" for place "${key}"`)
}
for (const key in GUIDE) if (!PLACES[key]) throw new Error(`Journal entry "${key}" has no place`)

function regionOf([x, z]) {
  const [index] = regionsAt(x, z).reduce((best, share) => (share[1] > best[1] ? share : best))
  return REGIONS[REGION_NAMES[index]].title
}

// All places in the order they are listed in places.js, each with its guide entry and region.
export const PLACE_LIST = Object.entries(PLACES).map(([key, { title, at }]) => ({
  key,
  title,
  at,
  region: regionOf(at),
  ...GUIDE[key],
}))

const BY_KEY = new Map(PLACE_LIST.map((place) => [place.key, place]))

// A line for the totals of several boons, e.g. "+4% walking pace · +3 m finding range".
export function describeEffects(effects) {
  const parts = []
  for (const dimension of EFFECTS) {
    const value = effects?.[dimension] ?? 0
    if (!value) continue
    const scale = dimension === 'sight' ? 1 : 100
    parts.push('+' + Math.round(value * scale) + UNITS[dimension])
  }
  return parts.join(' · ')
}

export class Journal {
  found = [] // place keys, in the order they were found
  effects = {} // summed boons, changed in place so the walker always reads the current gifts
  revision = 0

  constructor(saved, storage) {
    this.storage = storage
    this.#restore(saved)
    this.#refresh()
  }

  get total() {
    return PLACE_LIST.length
  }

  get count() {
    return this.found.length
  }

  // Metres from a place's middle at which it is found, widened by every sight boon.
  get radius() {
    return REACH + (this.effects.sight ?? 0)
  }

  get foundEntries() {
    return this.found.map((key) => BY_KEY.get(key))
  }

  get missingEntries() {
    return PLACE_LIST.filter(({ key }) => !this.has(key))
  }

  has(key) {
    return this.found.includes(key)
  }

  // Called with the hero's position every frame. Returns the entries newly found, in order.
  visit(position) {
    if (this.found.length >= PLACE_LIST.length) return []
    const [x, , z] = position
    const near = () =>
      PLACE_LIST.filter(
        (place) => !this.has(place.key) && Math.hypot(place.at[0] - x, place.at[1] - z) <= this.radius,
      )
    let found = near()
    if (!found.length) return []
    // Read again only when something is here, so another tab's finds count and no frame goes to waste.
    if (this.storage && this.#restore(this.storage.read())) {
      this.#refresh()
      found = near()
      if (!found.length) return []
    }
    for (const place of found) this.found.push(place.key)
    this.#refresh()
    this.saved = this.storage?.save({ found: this.found })
    return found
  }

  // Keep every valid place already found, adding any found elsewhere (for instance, in another tab).
  #restore(saved) {
    const keys = Array.isArray(saved?.found) ? saved.found : []
    let added = 0
    for (const key of keys) {
      if (!BY_KEY.has(key) || this.has(key)) continue
      this.found.push(key)
      added++
    }
    return added
  }

  #refresh() {
    let changed = false
    for (const dimension of EFFECTS) {
      let sum = 0
      for (const key of this.found) sum += BY_KEY.get(key).effects[dimension] ?? 0
      const value = Math.round(sum * 1e4) / 1e4
      if (this.effects[dimension] !== value) {
        this.effects[dimension] = value
        changed = true
      }
    }
    if (changed) this.revision++
  }
}
