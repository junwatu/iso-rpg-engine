// A fight with an outlaw. The rival is run by the sparring Trainer; the hero is played directly
// through strike() and guard(). Both sides use the same Fighter as sparring, so blows, guards and
// stamina behave alike, but the hero can take HERO_HP hits before falling and the outlaw has as
// many as its definition says. The encounter reports blows through onEvent and its ending through
// onFinish so the game can add sound, loot and consequences.
import { Fighter } from './fighter.js'
import { Trainer } from './trainer.js'
import { DISTANCE, MOVES } from './duet.js'
import { Skills } from './skills.js'
import { approach } from './sparring.js'

export const HERO_HP = 5 // hits the hero can take before losing a fight
const STEP = 1 / 120
const REACH = DISTANCE + 0.18
const MAX_HEIGHT_DIFFERENCE = 0.55
const RESULT_TIME = 8 // seconds the outcome stays readable after a fight
const TAP_GUARD = 0.55 // seconds a tap of the guard button keeps the guard raised

function blowOf(fighter) {
  if (fighter.lastOutcome === 'Hit') return 'hit'
  if (fighter.lastOutcome === 'Blocked') return 'block'
  if (fighter.lastOutcome === 'Clash') return 'clash'
  return 'miss'
}

export class Encounter {
  target = null
  result = ''
  outcome = '' // 'win', 'lose' or '' before a fight has been decided
  onEvent = null // called with (type, detail): swing, hit, block, clash, miss, win, lose
  onFinish = null // called with (outcome, target, reward) once the fighters have parted
  #path
  #elapsed = 0
  #finish = 0
  #replan = 0
  #inRange = false
  #held = false // the guard control is being held down
  #tap = 0 // seconds a tapped guard stays up
  #move = 0 // the next of the four moves strike() will ask for
  #heroSerial = 0
  #rivalSerial = 0

  constructor(walker, skills = new Skills(), random = Math.random) {
    this.walker = walker
    this.skills = skills
    this.random = random
  }

  start(target) {
    if (this.target || this.walker.action || target.actor.hidden || target.walker.action) return false
    const plan = approach(this.walker, target.actor)
    if (!plan) return false
    this.target = target
    this.players = [
      new Fighter(this.walker, 'You', this.skills),
      new Fighter(target.walker, target.name, target.skills),
    ]
    this.players[1].trainer = new Trainer(this.random, target.def?.delay ?? 0.48)
    this.reward = null
    this.outcome = ''
    this.#path = plan.path
    this.#elapsed = 0
    this.#finish = 0
    this.#replan = 0
    this.#inRange = false
    this.#held = false
    this.#tap = 0
    this.#move = 0
    this.#heroSerial = this.players[0].serial
    this.#rivalSerial = this.players[1].serial
    this.result = ''
    target.walker.stop()
    this.walker.approach(plan, () => this.#engage())
    return true
  }

  #engage() {
    this.#path = null
    this.walker.sparring = this.target.actor
    this.target.walker.sparring = this.walker.actor
  }

  get active() {
    return !!this.target && !this.#path && !this.#finish
  }

  // Remaining points on each side, for the fight card.
  get heroHp() {
    return this.players ? Math.max(0, HERO_HP - this.players[1].score) : 0
  }

  get enemyHp() {
    return this.players && this.target ? Math.max(0, this.target.maxHp - this.players[0].score) : 0
  }

  // True while the rival has a visible blow on the way that the hero may still guard.
  get incoming() {
    return this.active && this.#inRange && !!this.players[1].incoming
  }

  get status() {
    if (!this.target) return this.result
    if (this.#path) return 'Closing on ' + this.target.name
    if (!this.#inRange) return 'Out of reach'
    const [hero, rival] = this.players
    if (rival.incoming) return this.target.name + ' winds up — guard!'
    if (hero.mode === 'guard') return 'Guarding'
    if (hero.mode === 'attack') return (hero.lastOutcome ? hero.lastOutcome + ' — ' : 'Striking — ') + hero.move.name
    if (hero.mode === 'reaction') return hero.blocked ? 'Turned aside' : 'Hit!'
    return 'Strike when ready'
  }

  // Ask for the next blow. Moves cycle through the four cuts, so pressing on mixes low and high.
  strike() {
    if (!this.active || !this.#inRange) return false
    const hero = this.players[0]
    for (let i = 0; i < MOVES.length; i++) {
      const move = MOVES[(this.#move + i) % MOVES.length]
      if (hero.attack(move)) {
        this.#move = (this.#move + i + 1) % MOVES.length
        return true
      }
    }
    return false
  }

  // Hold the guard: raise it as soon as the hero is able, and raise it again while still held.
  guard(held = true) {
    if (!this.active) {
      this.#held = false
      return false
    }
    this.#held = !!held
    if (this.#held && this.#inRange) this.#raise()
    return this.#held
  }

  // A right-click, a button tap or a controller button: guard for a moment, enough for one blow.
  tapGuard() {
    if (!this.active) return false
    this.#tap = TAP_GUARD
    if (this.#inRange) this.#raise()
    return true
  }

  // The guard takes its direction from the visible blow, so a narrow two-handed guard still covers
  // the right line; otherwise it faces the centre.
  #raise() {
    const [hero, rival] = this.players
    if (!hero.ready) return
    hero.guard(rival.incoming ? rival.move : MOVES[2])
  }

  stop(result = '') {
    if (this.#path && this.#path === this.walker.path) this.walker.stop()
    this.#path = null
    this.result = result
    this.#elapsed = 0
    this.#held = false
    this.#tap = 0
    this.#inRange = false
    if (!this.target) return
    this.target.walker.stop()
    for (const { walker } of this.players) {
      walker.sparring = null
      walker.actor.rig.gesture = null
    }
    this.target = null
  }

  update(seconds) {
    if (!this.target) {
      if (this.result && (this.#elapsed += seconds) >= RESULT_TIME) this.result = ''
      return
    }
    // Changing what is in hand, kneeling or getting into water ends the fight where it stands.
    for (const { walker, revision } of this.players) {
      if (walker.action || walker.actor.afloat || walker.actor.rig.inventory.revision !== revision) return this.stop()
    }
    const { walker } = this
    if (this.#path) {
      if (walker.path === this.#path && walker.approaching) return
      if (walker.approaching) return this.stop()
      this.#engage()
    }
    if (walker.approaching || this.target.actor.hidden) return this.stop()
    const [x, y, z] = walker.actor.position
    const [tx, ty, tz] = this.target.actor.position
    const distance = Math.hypot(tx - x, tz - z)
    this.#inRange = distance <= REACH && Math.abs(ty - y) < MAX_HEIGHT_DIFFERENCE &&
      Number.isFinite(walker.land.lineCost([x, z], [tx, tz]))
    this.#follow(seconds, distance)

    // Keep both clocks on the same fixed tick, including simultaneous contacts.
    this.#elapsed += seconds
    while (this.target && this.#elapsed + 1e-10 >= STEP) {
      this.#elapsed -= STEP
      this.#step()
    }
  }

  #follow(seconds, distance) {
    const rival = this.players[1].walker
    this.#replan -= seconds
    if (this.#finish || (this.#inRange && Math.abs(distance - DISTANCE) < 0.13)) {
      if (rival.path.length) rival.stop()
      this.#replan = 0
      return
    }
    if (this.#replan > 0) return
    this.#replan = 0.2
    const plan = approach(rival, this.walker.actor)
    rival.path = plan?.path ?? []
  }

  #step() {
    const [hero, rival] = this.players
    const target = this.target
    if (!this.#finish && this.#inRange) {
      // The player's guard decisions and the rival's trainer run on the same tick.
      if (this.#held || this.#tap > 0) this.#raise()
      rival.trainer?.update(STEP, rival, hero)
      if (this.#tap > 0) this.#tap = Math.max(0, this.#tap - STEP)
    } else {
      hero.queue.length = rival.queue.length = 0
    }
    hero.advance(STEP)
    rival.advance(STEP)
    hero.sample(rival)
    rival.sample(hero)
    if (hero.serial !== this.#heroSerial) {
      this.#heroSerial = hero.serial
      this.#event('swing', { side: 'hero', high: !!hero.move.high })
    }
    if (rival.serial !== this.#rivalSerial) {
      this.#rivalSerial = rival.serial
      this.#event('swing', { side: 'rival', high: !!rival.move.high })
    }
    if (this.#finish) {
      this.#finish -= STEP
      if (this.#finish <= 0) this.#settle()
      return
    }
    const a = hero.atContact
    const b = rival.atContact
    if (a) hero.contact(rival, b, this.#inRange)
    if (b) rival.contact(hero, a, this.#inRange)
    if (a && b) this.#event('clash', { side: 'both' })
    else if (a) this.#event(blowOf(hero), { side: 'hero' })
    else if (b) this.#event(blowOf(rival), { side: 'rival' })
    if (hero.score >= target.maxHp || rival.score >= HERO_HP) {
      hero.queue.length = rival.queue.length = 0
      this.#finish = 0.8
    }
  }

  // The blow has landed and both have stepped back: award practice, write down the loser's health
  // and let the game know how it ended.
  #settle() {
    const [hero] = this.players
    const target = this.target
    const reward = this.skills.award(hero.practice, hero.focus)
    this.reward = reward
    const won = hero.score >= target.maxHp
    this.outcome = won ? 'win' : 'lose'
    target.hp = Math.max(0, target.maxHp - hero.score)
    this.stop(won ? 'You win' : target.name + ' wins')
    this.#event(won ? 'win' : 'lose', { target })
    this.onFinish?.(this.outcome, target, reward)
  }

  #event(type, detail) {
    this.onEvent?.(type, detail)
  }
}
