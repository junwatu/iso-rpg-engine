import { Engine } from '../../engine/engine.js'
import { loadModel } from '../../engine/model.js'
import { DEFAULT_LOOK, loadCharacter } from '../characters/character.js'
import { Encounter } from '../characters/encounter.js'
import { Hands, PROPS } from '../characters/hands.js'
import { Harvest } from '../characters/harvest.js'
import { itemName } from '../characters/inventory.js'
import { Npc, patrolNear } from '../characters/npc.js'
import { OUTLAWS, Outlaw } from '../characters/outlaws.js'
import { Sparring } from '../characters/sparring.js'
import props from '../assets/props/props.glb?url'
import woodland from '../assets/props/woodland.glb?url'
import { Walker } from '../characters/walker.js'
import { Wardrobe } from '../characters/wardrobe.js'
import { Daylight } from '../scene/daylight.js'
import { siteFor } from '../scene/firepits.js'
import { START } from '../scene/map.js'
import { Realm } from '../scene/realm.js'
import { waterAt } from '../scene/water.js'
import { Soundscape } from './audio.js'
import { createCloseUp } from './closeup.js'
import { Glide, settle } from './ease.js'
import { Guide } from './guide.js'
import { Input } from './input/input.js'
import { Preferences, applyCalm, qualityScale } from './preferences.js'
import { CreationScreen, savedHero } from './screens/creation.js'
import { Backpack } from './screens/backpack.js'
import { BootScreen } from './screens/boot.js'
import { FightHud } from './screens/fight.js'
import { Hud } from './screens/hud.js'
import { JournalScreen } from './screens/journal.js'
import { Names } from './screens/names.js'
import { Scoreboard } from './screens/scoreboard.js'
import { SettingsScreen } from './screens/settings.js'
import { loadJournal, loadTraining } from './training.js'

const ZOOM = { min: 11, max: 40, start: 20, rate: 16 } // metres of view height, and how fast it follows
const DRAW_BACK = 2.6 // the same when the game begins and the camera leaves the close view
const FOLLOW = 10 // how fast the camera follows, per second
const CUT = { radius: 2.7, rate: 7 } // the see-through circle in metres, and how fast it opens
const PLACE = new URLSearchParams(location.search).get('at')?.split(',').map(Number) // ?at=x,z starts there at once
const OUTLAW_RANGE = 150 // metres from the hero at which an outlaw is spawned
const NOTICE = 11 // metres at which an unarmed hero is warned about a nearby outlaw

// The game itself: the hero walks, the world follows, and the camera keeps both in view. Returns what
// has to be done every frame.
function createGame(engine, realm, hero, walker, input, npcs, daylight, { prefs, sound, meshes }) {
  const { camera } = engine
  let zoom = ZOOM.start
  let rate = DRAW_BACK
  const scale = new Glide(Math.log(camera.viewHeight)) // zooming multiplies, so it glides in logarithms
  const look = camera.target.map((value) => new Glide(value))

  const guide = new Guide(engine, realm.land, walker)
  const sparring = new Sparring(walker, Math.random, loadTraining(hero.name))
  const encounter = new Encounter(walker, sparring.skills, Math.random)
  const scoreboard = new Scoreboard(sparring)
  const harvest = new Harvest(walker, realm)
  const { fires } = harvest
  const hud = new Hud(walker, sparring, harvest, daylight, () => !!encounter.target)
  const backpack = new Backpack(hero.rig)
  const journal = loadJournal(hero.name)
  walker.boons = journal.effects
  const journalScreen = new JournalScreen(journal, () => backpack.panel.hidePopover(), () => hero.position)
  hud.bar.append(journalScreen.toggle, backpack.toggle)
  backpack.toggle.addEventListener('click', () => journalScreen.close())
  backpack.listen(input, sparring)

  // Settings hold the world still while they are in front. Other sheets step aside for them.
  const settings = new SettingsScreen(prefs, {
    sound,
    onOpen: () => {
      hud.dismiss()
      backpack.panel.hidePopover()
      journalScreen.close()
      sound.setPaused(true)
      sound.tap()
    },
    onClose: () => {
      sound.setPaused(false)
      sound.tap()
    },
    onReturn: () => {
      location.href = location.pathname
    },
  })
  settings.listen(input)
  journalScreen.toggle.addEventListener('click', () => settings.close())
  backpack.toggle.addEventListener('click', () => settings.close())

  engine.renderScale = qualityScale(prefs.get('quality'))
  prefs.onChange((key, value) => {
    if (key === 'quality') engine.renderScale = qualityScale(value)
    else if (key === 'calm') applyCalm(prefs)
    else if (key === 'volume' || key === 'ambience' || key === 'effects')
      sound.setVolumes({ volume: prefs.get('volume'), ambience: prefs.get('ambience'), effects: prefs.get('effects') })
    else if (key === 'pace' && walker.running !== (value === 'run')) hud.toggle()
  })
  if (walker.running !== (prefs.get('pace') === 'run')) hud.toggle()

  const fight = new FightHud(encounter, {
    name: hero.name || 'You',
    onStrike: () => encounter.strike(),
    onGuard: (held) => encounter.guard(held),
    onTap: () => encounter.tapGuard(),
  })

  // A dark blanket for the moment the hero falls and wakes again.
  const curtain = document.createElement('div')
  curtain.className = 'curtain'
  curtain.ariaHidden = 'true'
  document.body.append(curtain)

  const names = new Names(npcs, (npc, detail) => {
    const [x, , z] = npc.actor.position
    hud.choose(detail, () => guide.travel([x, z]), null, npc)
  })

  const choose = (detail, tap = false, point = engine.pick(detail.x, detail.y)) => {
    // Keep the ground target even if the camera follows the hero while choosing.
    const [x, y, z] = point
    const item = hero.rig.itemAt(x, z, y, camera.basis.toEye)
    const npc = names.at(detail)
    const source = !item && !npc && harvest.at([x, y, z], camera.basis.toEye)
    const ground = !item && !npc && !source
    if (tap && ground) guide.travel([x, z])
    else hud.choose(detail, () => guide.travel([x, z]), item, npc, ground ? siteFor(x, z, realm.land) : source)
  }

  // --- Outlaws ---------------------------------------------------------------

  const outlaws = []
  const started = new Set() // definitions already spawned or being loaded
  const failed = new Set() // definitions whose actor could not be built
  let loading = false
  let fading = false
  let warned = 0

  // Spawn the next outlaw whose post is close enough to be seen, one at a time.
  const tend = () => {
    if (loading) return
    const [hx, , hz] = hero.position
    const def = OUTLAWS.find(
      (item) => !started.has(item) && !failed.has(item) && Math.hypot(item.at[0] - hx, item.at[1] - hz) < OUTLAW_RANGE,
    )
    if (!def) return
    started.add(def)
    loading = true
    Outlaw.spawn(engine, realm.land, meshes, def)
      .then((outlaw) => {
        outlaws.push(outlaw)
        names.add(outlaw, { hostile: true })
      })
      .catch((error) => {
        console.error(error)
        failed.add(def)
      })
      .finally(() => {
        loading = false
      })
  }

  const hasWeapon = () =>
    [...hero.rig.inventory.slots.values()].some(({ prop }) => (prop.power ?? 0) >= 2)

  const closingOutlaw = () => {
    for (const outlaw of outlaws) {
      if (outlaw.retired > 0 || outlaw.state !== 'chase' || outlaw.actor.hidden) continue
      const dx = outlaw.actor.position[0] - hero.position[0]
      const dz = outlaw.actor.position[2] - hero.position[2]
      if (Math.hypot(dx, dz) <= 6.5) return outlaw
    }
    return null
  }

  encounter.onEvent = (type, detail) => {
    if (type === 'swing') sound.swing(!!detail.high)
    else if (type === 'hit') sound.hit()
    else if (type === 'block') sound.block()
    else if (type === 'clash') sound.clash()
    else if (type === 'miss') sound.whoosh()
  }

  encounter.onFinish = (outcome, target, reward) => {
    if (outcome === 'win') {
      const loot = target.def?.loot ?? []
      for (const [prop, count] of loot) for (let i = 0; i < count; i++) hero.rig.inventory.add(prop)
      target.retire?.()
      sound.victory()
      const gained = Object.values(reward?.gained ?? {}).reduce((sum, n) => sum + n, 0)
      const won = loot.map(([prop, count]) => itemName(prop) + (count > 1 ? ' ×' + count : ''))
      let line = (won.length ? won.join(', ') + ' · ' : '') + '+' + gained + ' XP'
      if (reward?.advanced?.length) line += ' · ' + reward.advanced.join(' and ') + ' improved'
      if (reward?.unlocked?.length) line += ' · ' + reward.unlocked.join(', ') + ' learned'
      journalScreen.notify('Outlaw beaten', target.name + ' yields', line)
      return
    }
    // The hero is beaten: the scene goes dark, and returns with the hero winded where they fell.
    // The outlaw calms for longer than the rest of the timer so a rematch starts on fair footing.
    target.recover?.(18)
    sound.defeat()
    fading = true
    curtain.classList.add('on')
    setTimeout(() => {
      walker.stop()
      walker.stamina = Math.min(walker.stamina, 0.45)
    }, 520)
    setTimeout(() => {
      curtain.classList.remove('on')
      fading = false
      journalScreen.notify('Defeated', target.name + ' stands over you', 'You wake where you fell, winded. Rest a moment, then take up the fight again.')
    }, 1150)
  }

  // --- Input -----------------------------------------------------------------

  input.addEventListener('walk', ({ detail }) => {
    if (settings.open) return
    if (encounter.target) {
      if (input.device !== 'touch') encounter.strike()
      return
    }
    if (input.device === 'touch') choose({ ...detail, left: detail.x, top: detail.y }, true)
    else guide.go(detail)
  })
  input.addEventListener('actions', ({ detail }) => {
    if (settings.open) return
    if (encounter.target) return encounter.tapGuard()
    choose(detail)
  })
  input.addEventListener('strike', () => {
    if (!settings.open) encounter.strike()
  })
  input.addEventListener('guard', ({ detail }) => {
    if (!settings.open && encounter.target) encounter.guard(detail)
  })
  input.addEventListener('interact', () => {
    if (settings.open || encounter.target) return
    if (backpack.open || journalScreen.open) return
    const detail = { left: innerWidth / 2, top: innerHeight / 2 }
    const pit = fires.ahead(hero)
    if (pit) return hud.choose(detail, null, null, null, pit)
    const x = hero.position[0] + Math.sin(hero.heading)
    const z = hero.position[2] + Math.cos(hero.heading)
    choose(detail, false, [x, realm.land.height(x, z), z])
  })
  input.addEventListener('focus', ({ detail }) => {
    if (!settings.open) hud.focus(detail)
  })
  input.addEventListener('confirm', (event) => {
    if (settings.open) return
    if (encounter.target) {
      event.preventDefault()
      encounter.strike()
      return
    }
    hud.confirm(event)
  })
  input.addEventListener('back', () => {
    if (settings.open) return settings.close()
    if (encounter.target) return encounter.tapGuard()
    hud.dismiss()
    backpack.panel.hidePopover()
    journalScreen.close()
  })
  input.addEventListener('page', ({ detail }) => {
    if (detail === 'menu') {
      // Esc or Start closes whatever sheet is in front, and otherwise opens the settings.
      if (settings.open) return settings.close()
      if (hud.open) return hud.dismiss()
      if (backpack.open) return backpack.panel.hidePopover()
      if (journalScreen.open) return journalScreen.close()
      hud.dismiss()
      settings.openPanel()
      return
    }
    if (settings.open || encounter.target) return
    hud.dismiss()
    if (detail === 'inventory' || detail === 'character') {
      journalScreen.close()
      backpack.togglePage(detail === 'character')
    } else if (detail === 'map') {
      backpack.panel.hidePopover()
      journalScreen.togglePanel('map')
    } else {
      backpack.panel.hidePopover()
      journalScreen.close()
    }
  })
  input.addEventListener('pace', () => {
    if (!settings.open) hud.toggle()
  })
  input.addEventListener('zoom', ({ detail }) => {
    zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, zoom * detail))
    rate = ZOOM.rate
  })
  input.addEventListener('turn', ({ detail }) => camera.turn(detail))

  const frame = (seconds) => {
    const paused = settings.open
    const fighting = !!encounter.target
    const browsing = input.device === 'controller' && (backpack.open || hud.open || journalScreen.open)
    walker.steer = paused || fighting || browsing ? null : input.steer && camera.toGround(input.steer)
    if (!paused) {
      guide.update(seconds, fighting ? null : input.lead)
      walker.update(seconds)
      const found = journal.visit(hero.position)
      if (found.length) {
        journalScreen.announce(found)
        sound.chime()
      }
      journalScreen.update()
      if (daylight.advance(seconds, walker.sleepSeconds, walker.moving)) engine.sun = daylight.sun
      fires.advance(daylight.elapsed)
      if (!walker.action) fires.resting = null
      sparring.update(seconds)
      encounter.update(seconds)
      tend()
      const armed = hasWeapon()
      for (const outlaw of outlaws) outlaw.update(seconds, hero, encounter.target === outlaw, armed && !sparring.target)
      if (armed && !encounter.target && !sparring.target && !walker.action && !fading) {
        const outlaw = closingOutlaw()
        if (outlaw && encounter.start(outlaw)) {
          hud.dismiss()
          backpack.panel.hidePopover()
          journalScreen.close()
        }
      }
      if (warned > 0) warned -= seconds
      if (!armed && !encounter.target && warned <= 0) {
        for (const outlaw of outlaws) {
          if (outlaw.retired > 0 || outlaw.actor.hidden) continue
          const dx = outlaw.actor.position[0] - hero.position[0]
          const dz = outlaw.actor.position[2] - hero.position[2]
          if (Math.hypot(dx, dz) > NOTICE) continue
          warned = 24
          journalScreen.notify('Outlaw', outlaw.name + ' eyes you', 'You are unarmed. Open your Bag (I) and click a sword or axe to take it in hand.')
          break
        }
      }
      for (const npc of npcs) npc.update(seconds, hero, sparring.target === npc)
      scoreboard.update()
      hud.update()
      backpack.update()
      fight.update()
      realm.follow([hero.position[0], hero.position[2]])
      const [hx, , hz] = hero.position
      const { edge } = waterAt(hx, hz)
      const water = Number.isFinite(edge) ? Math.max(0, Math.min(1, 1 - Math.max(0, edge) / 14)) : 0
      sound.update(seconds, { moving: walker.moving, running: walker.running, water })
    } else {
      // While the menu holds the world still, keep the pages that are already drawn in step.
      journalScreen.update()
      hud.update()
      backpack.update()
      fight.update()
    }

    const camp = fires.resting
    const height = camp ? Math.max(3.6, 3.4 * innerHeight / innerWidth) : zoom
    camera.viewHeight = Math.exp(scale.toward(Math.log(height), camp ? DRAW_BACK : rate, seconds, 1e-5))
    const rests = !walker.moving && !scale.velocity
    const [x, y, z] = hero.position
    const centre = camp ? [(x + camp.x) / 2, y + 0.12, (z + camp.z) / 2] : hero.position
    const goal = rests ? camera.snap(centre) : centre
    camera.target = look.map((glide, i) => glide.toward(goal[i], FOLLOW, seconds))
    names.update(engine)
    const open = engine.isHidden(hero.position) ? 1 : 0
    engine.cut = {
      position: [...hero.position],
      radius: CUT.radius,
      strength: settle(engine.cut?.strength ?? 0, open, CUT.rate, seconds, 0.01),
    }
    engine.softness = settle(engine.softness, 0, DRAW_BACK * 2, seconds, 1e-5)
    engine.render()
  }
  frame.journal = journal
  frame.journalScreen = journalScreen
  frame.extra = { sparring, encounter, outlaws, settings, prefs, sound, hud, backpack, fight, guide }
  return frame
}

async function start(boot, prefs, sound, screen) {
  boot.stage('Waking the engine…', 0.05)
  const canvas = document.getElementById('view')
  const engine = await Engine.create(canvas)
  engine.renderScale = qualityScale(prefs.get('quality'))
  boot.stage('Reading the land…', 0.14)
  const daylight = new Daylight()
  engine.sun = daylight.sun
  const realm = new Realm(engine)
  const place = PLACE ?? START
  const look = screen?.look ?? { ...DEFAULT_LOOK, ...savedHero().look }
  const [person, equipment, goods] = await Promise.all([
    loadCharacter(look), loadModel(props), loadModel(woodland), realm.prepare(place),
  ])
  boot.stage('Shaping the traveller…', 0.26)
  const meshes = { ...equipment.meshes, ...goods.meshes }
  const hero = engine.addActor(person.skeleton, person.parts)
  hero.sizes = person.sizes
  const walker = new Walker(hero, person.motions, realm.land, person.walkClip)
  hero.rig = new Hands(walker, engine.renderer.actors, meshes)
  for (const prop of Object.values(PROPS)) hero.rig.inventory.add(prop)
  const wardrobe = new Wardrobe(engine, walker, look)
  const input = new Input(canvas)
  let view = null // what is done every frame, once there is something to see

  const stand = () => {
    const [x, z] = realm.land.nearestFree(...place) ?? place
    hero.position = [x, realm.land.height(x, z), z]
  }

  const openScreen = () => {
    stand()
    screen.onChange = (changes) => wardrobe.wear(changes).catch((error) => console.error(error))
    if (screen.look !== look) screen.onChange({ ...screen.look })
    screen.listen(input)
    view = createCloseUp(engine, hero, walker, screen)
    screen.open()
  }

  const advance = (seconds) => {
    input.update(seconds)
    view?.(seconds)
  }
  let last = performance.now()
  requestAnimationFrame(function frame(now) {
    advance(Math.min(0.1, (now - last) / 1000))
    last = now
    requestAnimationFrame(frame)
  })

  await realm.enter(place, (share) => {
    boot.stage(
      share < 0.3 ? 'Drawing the hills…' : share < 0.62 ? 'Planting the woods…' : share < 0.88 ? 'Waking the birds…' : 'Almost there…',
      0.28 + share * 0.64,
    )
    screen?.report(share)
  }, screen && openScreen)
  if (screen) {
    // The creation screen is behind the boot sheet; lift the sheet only once the land is ready.
    boot.stage('The road is ready', 1)
    boot.done()
    hero.name = (await screen.finished).name
    document.title = `${hero.name} · Stillmere`
  } else {
    hero.name = savedHero().name
    stand()
    Object.assign(engine.camera, { target: [...hero.position], viewHeight: ZOOM.start })
  }
  const npcs = []
  const route = patrolNear(realm.land, hero.position)
  if (route) {
    const trainer = await loadCharacter({ race: 'english', hair: 'grey', skin: 'brown' })
    npcs.push(
      Npc.spawn(engine, realm.land, meshes, trainer, {
        name: 'Edmund',
        route,
        gear: [['R', 'sword'], ['L', 'shield']],
      }),
    )
  }
  view = createGame(engine, realm, hero, walker, input, npcs, daylight, { prefs, sound, meshes })
  boot.stage('The road is ready', 1)
  boot.done()
  Object.assign(window, {
    engine, hero, walker, land: realm.land, realm, advance, wardrobe,
    journal: view.journal, journalScreen: view.journalScreen, ...view.extra,
  }) // for the console
}

const boot = new BootScreen()
const prefs = new Preferences()
applyCalm(prefs)
const sound = new Soundscape({ volume: prefs.get('volume'), ambience: prefs.get('ambience'), effects: prefs.get('effects') })
const wake = () => sound.unlock()
addEventListener('pointerdown', wake, { capture: true, once: true })
addEventListener('keydown', wake, { capture: true, once: true })
const screen = PLACE ? null : new CreationScreen()
start(boot, prefs, sound, screen).catch((error) => {
  console.error(error)
  boot.fail(error.message)
  screen?.fail(error.message)
})
