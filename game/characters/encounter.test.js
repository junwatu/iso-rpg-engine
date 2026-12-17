import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { MOVES } from './duet.js'
import { Encounter, HERO_HP } from './encounter.js'
import { Skills } from './skills.js'
import { Walker } from './walker.js'
import { Hands, PROPS } from './hands.js'

const { motions } = JSON.parse(readFileSync(new URL('../assets/hero/parts.json', import.meta.url)))

function scene(random = () => 0.99) {
  const land = {
    isFree: () => true, height: () => 0, depth: () => 0, lineCost: () => 1,
    restSlope: () => [0, 0], slide: (_, goal) => goal, findPath: (_, goal) => [goal],
  }
  const layer = { createPart: () => ({ destroy() {} }), ground: new Set() }
  function participant() {
    const actor = { position: [0, 0, 0], heading: 0, skeleton: { names: [] } }
    const walker = new Walker(actor, motions, land)
    actor.rig = new Hands(walker, layer, PROPS)
    return walker
  }
  const hero = participant()
  const rivalWalker = participant()
  rivalWalker.actor.position = [3, 0, 0]
  rivalWalker.actor.rig.equip('R', 'sword')
  const target = {
    name: 'Rook',
    actor: rivalWalker.actor,
    walker: rivalWalker,
    skills: new Skills(),
    maxHp: 3,
    hp: 3,
    def: { delay: 0.5 },
    events: [],
    retire() {
      this.retired = true
    },
    recover() {
      this.recovered = true
      this.hp = this.maxHp
    },
  }
  const game = new Encounter(hero, new Skills(), random)
  const events = []
  const finishes = []
  game.onEvent = (type, detail) => events.push([type, detail])
  // Mirrors what the game does when a fight ends: the loser's outlaw retires, or recovers on a win.
  game.onFinish = (outcome, who, reward) => {
    if (outcome === 'win') target.retire()
    else target.recover()
    finishes.push([outcome, who, reward])
  }
  function tick(seconds) {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      hero.update(1 / 60)
      game.update(1 / 60)
      rivalWalker.update(1 / 60)
    }
  }
  return { land, hero, rivalWalker, target, game, events, finishes, tick }
}

function ready(item = 'sword', random = () => 0.99) {
  const s = scene(random)
  const { hero, target, game, tick } = s
  if (item) hero.actor.rig.equip('R', item)
  assert.ok(game.start(target))
  for (let i = 0; i < 300 && !game.active; i++) tick(1 / 60)
  assert.ok(game.active)
  const [player, opponent] = game.players
  return { ...s, player, opponent }
}

test('striking at every opening wins a fight, with loot health, practice and a single ending', () => {
  const { game, target, player, opponent, hero, rivalWalker, events, finishes, tick } = ready()
  assert.equal(game.start(target), false)
  assert.equal(game.heroHp, HERO_HP)
  assert.equal(game.enemyHp, 3)
  for (let i = 0; i < 60 * 25 && game.target; i++) {
    if (player.ready) game.strike()
    tick(1 / 60)
  }
  assert.equal(game.outcome, 'win')
  assert.equal(game.result, 'You win')
  assert.equal(target.hp, 0)
  assert.equal(target.retired, true)
  assert.equal(player.score, 3)
  assert.ok(opponent.score >= 0 && opponent.score < HERO_HP)
  assert.equal(game.target, null)
  assert.equal(player.trainer, undefined)
  assert.equal(hero.actor.rig.gesture, null)
  assert.equal(rivalWalker.actor.rig.gesture, null)
  assert.equal(hero.sparring, null)
  assert.equal(rivalWalker.sparring, null)
  assert.equal(finishes.length, 1)
  assert.equal(finishes[0][0], 'win')
  assert.equal(finishes[0][1], target)
  const gained = Object.values(finishes[0][2].gained).reduce((sum, n) => sum + n, 0)
  assert.ok(gained >= 9, 'practice becomes experience, got ' + gained)
  assert.equal(game.skills.revision, 1)
  assert.equal(events.at(-1)[0], 'win')
  assert.ok(events.some(([type, detail]) => type === 'swing' && detail.side === 'hero'))
  assert.ok(events.some(([type]) => type === 'hit'))
  // The result lingers for a while, then the card clears.
  tick(9)
  assert.equal(game.result, '')
})

test('a held guard blocks a visible blow and a tap guards one blow at a time', () => {
  for (const [item, move] of [['sword', MOVES[0]], ['greatsword', MOVES[3]]]) {
    const { game, opponent, player, hero, target, tick } = ready(item)
    opponent.trainer.update = () => {} // script the rival's attack by hand
    const contact = move.seconds * 0.58
    assert.ok(opponent.attack(move))
    tick(Math.max(0.15, contact - 0.5))
    assert.ok(game.incoming, item + ' should see the wind-up')
    assert.match(game.status, /winds up/)
    assert.ok(game.guard(true))
    tick(0.54)
    assert.equal(opponent.lastOutcome, 'Blocked', item + ' blocked')
    assert.equal(opponent.score, 0)
    assert.equal(game.heroHp, HERO_HP)
    assert.equal(player.practice.Defence, 6)
    assert.ok(hero.stamina < 1)
    game.guard(false)
    // A tap raises the guard for a moment, enough for a second blow of another line.
    tick(1.6)
    const next = MOVES[1]
    assert.ok(opponent.attack(next))
    tick(Math.max(0.15, next.seconds * 0.58 - 0.5))
    assert.ok(game.tapGuard())
    tick(0.54)
    assert.equal(opponent.lastOutcome, 'Blocked', item + ' tapped')
    assert.equal(target.hp, target.maxHp)
  }
})

test('an unguarded hero falls, practice is still earned and the outlaw keeps the field', () => {
  const { game, target, player, opponent, finishes, events, tick } = ready()
  for (let i = 0; i < 60 * 60 && game.target; i++) tick(1 / 60)
  assert.equal(game.outcome, 'lose')
  assert.equal(game.result, 'Rook wins')
  assert.equal(opponent.score, HERO_HP)
  assert.equal(game.heroHp, 0)
  assert.equal(target.hp, target.maxHp)
  assert.equal(target.recovered, true)
  assert.equal(target.retired, undefined)
  assert.equal(finishes.length, 1)
  assert.equal(finishes[0][0], 'lose')
  assert.ok(finishes[0][2].gained.Strength >= 3)
  assert.equal(player.score, 0)
  assert.equal(game.skills.revision, 1)
  assert.equal(events.at(-1)[0], 'lose')
})

test('a fight cannot start without a weapon response, and no strike or guard works on approach', () => {
  const { game, hero, target, tick, finishes } = scene()
  hero.actor.rig.equip('R', 'sword')
  assert.equal(game.strike(), false)
  assert.equal(game.tapGuard(), false)
  assert.ok(game.start(target))
  assert.equal(game.active, false)
  assert.match(game.status, /Closing on Rook/)
  assert.equal(game.strike(), false)
  assert.equal(game.guard(true), false)
  for (let i = 0; i < 300 && !game.active; i++) tick(1 / 60)
  assert.ok(game.active)
  // Losing the weapon from hand ends the fight where it stands, granting nothing.
  hero.actor.rig.stow('R')
  tick(1 / 60)
  assert.equal(game.target, null)
  assert.equal(game.result, '')
  assert.equal(game.reward, null)
  assert.equal(finishes.length, 0)
  assert.equal(game.skills.revision, 0)
  assert.equal(hero.sparring, null)
})

test('guard is refused while paused by the approach and does nothing without a fight', () => {
  const { game, target, tick } = scene()
  assert.equal(game.guard(true), false)
  assert.equal(game.guard(false), false)
  assert.ok(game.start(target))
  for (let i = 0; i < 300 && !game.active; i++) tick(1 / 60)
  game.stop('left')
  assert.equal(game.target, null)
  assert.equal(game.result, 'left')
  assert.equal(game.strike(), false)
  assert.equal(game.tapGuard(), false)
  tick(8.5)
  assert.equal(game.result, '')
})
