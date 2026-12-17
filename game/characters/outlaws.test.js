import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { RACES } from './races.js'
import { PROPS } from './hands.js'
import { SKILLS } from './skills.js'
import { OUTLAWS, Outlaw, OUTLAW_PATIENCE } from './outlaws.js'
import { Walker } from './walker.js'
import { HALF } from '../scene/map.js'

const parts = JSON.parse(readFileSync(new URL('../assets/hero/parts.json', import.meta.url)))
const { motions } = parts
// The colour keys accepted by character.js; that module needs Vite's glob imports, so the test
// repeats the keys rather than loading the browser-only assembly.
const SKIN = ['pale', 'fair', 'tan', 'olive', 'brown', 'dark']
const HAIR = ['black', 'brown', 'red', 'blond', 'grey', 'white']

function flatLand() {
  return {
    isFree: () => true, height: () => 0, depth: () => 0, lineCost: ([ax, az], [bx, bz]) => Math.hypot(bx - ax, bz - az),
    slide: (_, goal) => goal, findPath: (_, goal) => [goal],
  }
}

const DEF = {
  name: 'Rook',
  at: [0, 0],
  hp: 3,
  notice: 10,
  delay: 0.6,
  speed: 4,
  focus: 'Balanced',
  skills: { Strength: 20, Defence: 8, Technique: 6 },
  loot: [],
}

function place(random = () => 0) {
  const land = flatLand()
  const actor = { position: [0, 0, 0], heading: 0, hidden: false, rig: { gesture: null } }
  const walker = new Walker(actor, motions, land)
  const outlaw = new Outlaw({ ...DEF }, walker, random)
  const hero = { position: [40, 0, 0] }
  const tick = (seconds, options = {}) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) outlaw.update(1 / 60, hero, options.active ?? false, options.armed ?? false)
  }
  return { land, actor, walker, outlaw, hero, tick }
}

test('outlaw definitions are complete, distinct and use real looks, skills and gear', () => {
  assert.equal(OUTLAWS.length, 5)
  assert.equal(new Set(OUTLAWS.map((def) => def.name)).size, OUTLAWS.length)
  for (const def of OUTLAWS) {
    assert.ok(def.name && def.title && def.look && def.gear.length && def.loot.length)
    assert.ok(def.hp >= 3 && def.notice >= 8 && def.delay > 0.25 && def.notice > 0)
    assert.ok(Math.abs(def.at[0]) < HALF && Math.abs(def.at[1]) < HALF)
    const { race, body, skin, hair, hairstyle, beard } = def.look
    assert.ok(race in RACES, def.name + ' race')
    assert.ok(body === 'male' || body === 'female', def.name + ' body')
    assert.ok(SKIN.includes(skin) && HAIR.includes(hair), def.name + ' colouring')
    assert.ok(!hairstyle || parts.hair.includes(hairstyle), def.name + ' hairstyle')
    assert.ok(!beard || parts.beards.includes(beard), def.name + ' beard')
    for (const [side, item] of def.gear) {
      assert.ok(side === 'L' || side === 'R')
      assert.ok(typeof item === 'string' ? item in PROPS : item?.mesh, def.name + ' gear')
    }
    for (const skill of SKILLS) assert.ok(Number.isInteger(def.skills[skill]) && def.skills[skill] >= 0, def.name + ' ' + skill)
    for (const [prop, count] of def.loot) assert.ok(prop?.mesh && Number.isInteger(count) && count > 0, def.name + ' loot')
  }
})

test('an unarmed hero is ignored; a drawn weapon draws the outlaw out', () => {
  const { outlaw, hero, actor, tick } = place()
  hero.position = [8, 0, 0] // inside the notice range, but empty handed
  tick(3, { armed: false })
  assert.equal(outlaw.state, 'home')
  assert.equal(outlaw.actor.hidden, false)
  tick(0.5, { armed: true })
  assert.equal(outlaw.state, 'chase')
  tick(3, { armed: true })
  const distance = Math.hypot(hero.position[0] - actor.position[0], hero.position[2] - actor.position[2])
  assert.ok(distance < 5.2 && distance > 3.5, 'closes to arm’s length, at ' + distance)
  assert.ok(Math.abs(actor.heading - Math.PI / 2) < 0.2, 'turns to face the hero')
})

test('the chase is given up beyond the patch and the outlaw goes home', () => {
  const { outlaw, hero, actor, tick } = place()
  hero.position = [8, 0, 0]
  tick(0.5, { armed: true })
  assert.equal(outlaw.state, 'chase')
  hero.position = [30, 0, 0] // further from home than notice * leash
  tick(0.2, { armed: true })
  assert.equal(outlaw.state, 'home')
  tick(20, { armed: true })
  const home = Math.hypot(actor.position[0], actor.position[2])
  assert.ok(home <= 5.6, 'stays by the post, at ' + home)
  assert.equal(outlaw.state, 'home')
})

test('an outlaw potters between the two posts and is hidden far away', () => {
  const { outlaw, hero, actor, tick } = place()
  let furthest = 0
  for (let i = 0; i < 60 * 24; i++) {
    outlaw.update(1 / 60, hero, false, false)
    furthest = Math.max(furthest, Math.hypot(actor.position[0], actor.position[2]))
    assert.ok(!outlaw.actor.hidden)
  }
  assert.ok(furthest > 2, 'walks the post, furthest ' + furthest)
  assert.ok(furthest <= 5.7, 'never strays far, furthest ' + furthest)
  hero.position = [80, 0, 0]
  tick(0.2)
  assert.equal(outlaw.actor.hidden, true)
})

test('an encounter owns the walker while it is active', () => {
  const { outlaw, hero, tick } = place()
  hero.position = [8, 0, 0]
  tick(0.2, { armed: true, active: true })
  assert.equal(outlaw.state, 'chase')
  // No trainer or encounter is moving the walker here, so it stays put once any path is done.
  const x = outlaw.actor.position[0]
  tick(0.1, { armed: true, active: true })
  assert.equal(outlaw.actor.position[0], x)
})

test('a beaten outlaw stays away, then returns home once the hero has gone', () => {
  const { outlaw, hero, actor, tick } = place()
  hero.position = [3, 0, 0]
  outlaw.retire(5)
  assert.equal(outlaw.hp, 0)
  assert.equal(outlaw.actor.hidden, true)
  assert.equal(outlaw.retired, 5)
  tick(5.5) // hero is still standing there
  assert.equal(outlaw.actor.hidden, true)
  tick(3)
  assert.equal(outlaw.actor.hidden, true)
  hero.position = [40, 0, 0]
  tick(3) // the wait runs out and the road is clear
  assert.equal(outlaw.actor.hidden, false)
  assert.equal(outlaw.retired, 0)
  assert.equal(outlaw.hp, outlaw.maxHp)
  assert.equal(outlaw.state, 'home')
  assert.ok(Math.hypot(actor.position[0], actor.position[2]) < 0.001)
  tick(20)
  assert.ok(Math.hypot(actor.position[0], actor.position[2]) <= 5.7, 'back on the post')
})

test('after winning, an outlaw keeps the field but waits before fighting again', () => {
  const { outlaw, hero, tick } = place()
  hero.position = [8, 0, 0]
  outlaw.recover(4)
  assert.equal(outlaw.hp, outlaw.maxHp)
  tick(2, { armed: true })
  assert.equal(outlaw.state, 'home')
  tick(3, { armed: true })
  assert.equal(outlaw.state, 'chase')
})

test('a full patience passes before a beaten outlaw is due back', () => {
  const { outlaw } = place()
  outlaw.retire()
  assert.equal(outlaw.retired, OUTLAW_PATIENCE)
})
