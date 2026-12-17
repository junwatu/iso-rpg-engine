// Outlaws: the armed strangers who keep the roads. Each one has a patch of road to wander, a look,
// a fighting style and a small purse of goods. They are spawned only when the hero draws near,
// chase when a weapon is carried and the hero comes close, give up at the edge of their patch, and
// stay away for a while after being beaten.
// The look of a person is loaded only when an outlaw is actually spawned, which keeps this module
// free of the browser-only character assembly for tests and tools.
import { Walker } from './walker.js'
import { Hands } from './hands.js'
import { Skills } from './skills.js'
import { axe, stick, stone, wood } from './crafting.js'

export const OUTLAW_PATIENCE = 180 // seconds a beaten outlaw stays away
const HIDE = 64 // metres beyond which an outlaw is not drawn or animated
const LEASH = 2.4 // how far from home, in notice ranges, an outlaw will chase
const REPLAN = 0.35 // seconds between pursuit paths
const CATCH = 4.5 // metres at which a chasing outlaw stops and waits for the fight to begin
const WAIT = 30 // metres the hero must be away before a beaten outlaw returns

// `at` is the post each outlaw keeps; `skills` are total experience points for the three skills,
// `delay` is how long the trainer waits between decisions, and `loot` is what falls when they lose.
export const OUTLAWS = [
  {
    name: 'Rook',
    title: 'Roadside brigand',
    at: [-424, 104],
    look: { race: 'english', body: 'male', skin: 'tan', hair: 'brown', hairstyle: 'hair-tied', beard: 'beard-short' },
    gear: [['R', 'sword']],
    hp: 3,
    notice: 12,
    delay: 0.62,
    speed: 3.9,
    focus: 'Balanced',
    skills: { Strength: 20, Defence: 8, Technique: 6 },
    loot: [[wood, 2], [stick, 1]],
  },
  {
    name: 'Sable',
    title: 'Mill road swordsman',
    at: [280, 104],
    look: { race: 'roman', body: 'female', skin: 'olive', hair: 'black', hairstyle: 'hair-tied', beard: null },
    gear: [['R', 'sword'], ['L', 'shield']],
    hp: 4,
    notice: 13,
    delay: 0.5,
    speed: 4.1,
    focus: 'Defence',
    skills: { Strength: 40, Defence: 22, Technique: 16 },
    loot: [[wood, 2], [stone, 2]],
  },
  {
    name: 'Gorse',
    title: 'Woodcutter turned thief',
    at: [-1448, -200],
    look: { race: 'greek', body: 'male', skin: 'olive', hair: 'black', hairstyle: 'hair-curly', beard: 'beard-full' },
    gear: [['R', axe]],
    hp: 3,
    notice: 12,
    delay: 0.55,
    speed: 4.0,
    focus: 'Strength',
    skills: { Strength: 46, Defence: 12, Technique: 10 },
    loot: [[wood, 3], [stick, 1]],
  },
  {
    name: 'Marrow',
    title: 'Fen highwayman',
    at: [344, 1000],
    look: { race: 'english', body: 'male', skin: 'pale', hair: 'grey', hairstyle: 'hair-cropped', beard: 'beard-goatee' },
    gear: [['R', 'sword'], ['L', 'shield']],
    hp: 4,
    notice: 13,
    delay: 0.52,
    speed: 4.1,
    focus: 'Technique',
    skills: { Strength: 58, Defence: 34, Technique: 30 },
    loot: [[stick, 2], [stone, 2], [wood, 1]],
  },
  {
    name: 'Thorne',
    title: 'Master of the pass',
    at: [552, -1432],
    look: { race: 'english', body: 'male', skin: 'tan', hair: 'red', hairstyle: 'hair-long', beard: 'beard-full' },
    gear: [['R', 'greatsword']],
    hp: 5,
    notice: 14,
    delay: 0.36,
    speed: 4.2,
    focus: 'Strength',
    skills: { Strength: 72, Defence: 28, Technique: 28 },
    loot: [[wood, 3], [stone, 3], [stick, 2]],
  },
]

// A second post a short walk along the road, so the outlaw potters back and forth instead of
// standing on one spot. Any clear, dry ground within a few strides will do.
function postNear(land, [x, z]) {
  const height = land.height(x, z)
  for (const [dx, dz] of [[5.5, 0], [-5.5, 0], [0, 5.5], [0, -5.5], [4, 4], [-4, 4], [4, -4], [-4, -4], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
    const goal = [x + dx, z + dz]
    if (!land.isFree(...goal) || land.depth(...goal) > 0.01) continue
    if (Math.abs(land.height(...goal) - height) > 0.8) continue
    const cost = land.lineCost([x, z], goal)
    if (!Number.isFinite(cost) || cost > Math.hypot(dx, dz) * 1.25) continue
    return goal
  }
  return [x, z]
}

export class Outlaw {
  hostile = true
  retired = 0 // seconds left before the outlaw may return
  state = 'home' // 'home' wanders the post; 'chase' closes in on the hero
  #wait = 2
  #replan = 0
  #calm = 0 // seconds after a win in which the outlaw will not start another fight
  #post

  constructor(def, walker, random = Math.random) {
    this.def = def
    this.name = def.name
    this.walker = walker
    this.actor = walker.actor
    this.random = random
    this.maxHp = def.hp
    this.hp = def.hp
    this.notice = def.notice ?? 13
    this.skills = new Skills({ xp: { ...def.skills }, focus: def.focus ?? 'Balanced' }, false)
    walker.running = true
    walker.run = def.speed ?? 4.1
    const [x, z] = def.at
    this.home = [x, z]
    this.away = postNear(walker.land, this.home)
    this.#post = this.home
    this.#place(...this.home)
  }

  // Builds the actor and its hands; the caller adds a hostile name tag and keeps the outlaw near.
  static async spawn(engine, land, meshes, def, random = Math.random) {
    const { loadCharacter } = await import('./character.js')
    const person = await loadCharacter(def.look)
    const actor = engine.addActor(person.skeleton, person.parts)
    actor.sizes = person.sizes
    const walker = new Walker(actor, person.motions, land, person.walkClip)
    actor.rig = new Hands(walker, engine.renderer.actors, meshes)
    for (const [side, item] of def.gear) actor.rig.equip(side, item)
    return new Outlaw(def, walker, random)
  }

  #place(x, z) {
    this.actor.position = [x, this.walker.land.height(x, z), z]
  }

  // Put the outlaw back on the post, whole and awake, once the hero has gone far enough.
  #returnHome() {
    const [x, z] = this.home
    this.#place(x, z)
    this.hp = this.maxHp
    this.retired = 0
    this.state = 'home'
    this.actor.hidden = false
    this.actor.heading = 0
    this.walker.stop()
    this.walker.stamina = 1
    this.walker.sparring = null
    this.actor.rig.gesture = null
    this.#wait = 1.5
    this.#calm = 0
    this.#replan = 0
  }

  // Beaten in a fight: gone from the road for a while, then back at the post.
  retire(seconds = OUTLAW_PATIENCE) {
    this.hp = 0
    this.retired = seconds
    this.state = 'home'
    this.actor.hidden = true
    this.walker.stop()
    this.walker.sparring = null
    this.actor.rig.gesture = null
    this.#replan = 0
  }

  // The hero fell instead: the outlaw keeps the field but is in no hurry to fight again.
  recover(calm = 12) {
    this.hp = this.maxHp
    this.retired = 0
    this.state = 'home'
    this.#calm = calm
    this.#wait = 1.5
    this.#replan = 0
    this.walker.stop()
    this.walker.sparring = null
    this.actor.rig.gesture = null
  }

  #face(hero, seconds) {
    const [x, , z] = this.actor.position
    const heading = Math.atan2(hero.position[0] - x, hero.position[2] - z)
    const delta = heading - this.actor.heading
    this.actor.heading += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-9 * seconds))
  }

  // Call every frame. `active` means an Encounter owns this outlaw's walker; `armed` says whether
  // the hero is carrying a weapon that could fight, which is what draws an outlaw out.
  update(seconds, hero, active = false, armed = false) {
    const [x, , z] = this.actor.position
    const distance = Math.hypot(hero.position[0] - x, hero.position[2] - z)
    if (this.retired > 0) {
      this.retired -= seconds
      // Wait for the hero to walk on before stepping back onto the road.
      if (this.retired > 0 || distance < WAIT) {
        if (this.retired <= 0) this.retired = 6
        this.actor.hidden = true
        return
      }
      this.#returnHome()
    }
    if (active) {
      this.actor.hidden = false
      this.state = 'chase'
      this.#wait = 2
      this.walker.update(seconds)
      return
    }
    this.actor.hidden = distance > HIDE
    if (this.actor.hidden) {
      if (this.walker.path.length) this.walker.stop()
      return
    }
    if (this.#calm > 0) this.#calm -= seconds
    const { walker, notice, home } = this
    const fromHome = Math.hypot(hero.position[0] - home[0], hero.position[2] - home[1])
    if (this.state === 'chase') {
      // Give up when the hero is unarmed, out of the patch, or busy with something else.
      if (!armed || this.#calm > 0 || fromHome > notice * LEASH || walker.action) {
        this.state = 'home'
        this.#wait = 1.2
        this.#replan = 0
        if (walker.path.length) walker.stop()
      }
    } else if (armed && this.#calm <= 0 && distance <= notice && !walker.action) {
      this.state = 'chase'
      this.#wait = 2
      this.#replan = 0
    }
    if (this.state === 'chase') {
      if (distance <= CATCH) {
        // Close enough: wait here, facing the hero, for the fight to begin.
        if (walker.path.length) walker.stop()
        this.#face(hero, seconds)
      } else {
        this.#replan -= seconds
        if (this.#replan <= 0) {
          this.#replan = REPLAN
          const goal = [hero.position[0], hero.position[2]]
          const path = walker.land.findPath([x, z], goal)
          const last = path.at(-1)
          // Only walk a path that really arrives; a hero across water or on a cliff is let be.
          walker.path = last && Math.hypot(last[0] - goal[0], last[1] - goal[1]) < 2 ? path : []
        }
      }
    } else {
      if (this.#wait > 0) this.#wait -= seconds
      if (!walker.path.length && this.#wait <= 0) {
        this.#post = this.#post === this.home ? this.away : this.home
        walker.path = [this.#post]
        this.#wait = 3 + this.random() * 5
      }
    }
    walker.update(seconds)
  }
}
