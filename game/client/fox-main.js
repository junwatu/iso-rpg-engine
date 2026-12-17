// The fox game: the same world, camera and walking as main.js, with the fox for a hero. It lives at
// fox.html; the human adventure is the main page, and everything that needs hands stays there.
import { Engine } from '../../engine/engine.js'
import { loadModel } from '../../engine/model.js'
import { loadCharacter } from '../characters/character.js'
import { DEFAULT_FOX, loadFox } from '../characters/fox.js'
import { FOX_FRAME } from '../characters/fox-spec.js'
import { Npc, patrolNear } from '../characters/npc.js'
import { Walker } from '../characters/walker.js'
import { Daylight } from '../scene/daylight.js'
import { START } from '../scene/map.js'
import { Realm } from '../scene/realm.js'
import { waterAt } from '../scene/water.js'
import { Soundscape } from './audio.js'
import { createCloseUp } from './closeup.js'
import { Glide, settle } from './ease.js'
import { Guide } from './guide.js'
import { Input } from './input/input.js'
import { Preferences, applyCalm, qualityScale } from './preferences.js'
import { FoxCreationScreen, savedFox } from './screens/fox-creation.js'
import { BootScreen } from './screens/boot.js'
import { Hud } from './screens/hud.js'
import { JournalScreen } from './screens/journal.js'
import { Names } from './screens/names.js'
import { SettingsScreen } from './screens/settings.js'
import { loadJournal } from './training.js'
import props from '../assets/props/props.glb?url'
import woodland from '../assets/props/woodland.glb?url'

// A fox is about a third of a person's height, so the camera starts nearer and may come closer.
const ZOOM = { min: 3.2, max: 30, start: 6.2, rate: 16 } // metres of view height, and how fast it follows
const DRAW_BACK = 2.2 // the same when the game begins and the camera leaves the close view
const FOLLOW = 10 // how fast the camera follows, per second
const CUT = { radius: 2, rate: 7 } // the see-through circle in metres, and how fast it opens
const PLACE = new URLSearchParams(location.search).get('at')?.split(',').map(Number) // ?at=x,z starts there at once

// The game itself: the fox walks, the world follows, and the camera keeps both in view. Returns what
// has to be done every frame.
function createGame(engine, realm, hero, walker, input, npcs, daylight, { prefs, sound }) {
  const { camera } = engine
  let zoom = ZOOM.start
  let rate = DRAW_BACK
  const scale = new Glide(Math.log(camera.viewHeight)) // zooming multiplies, so it glides in logarithms
  const look = camera.target.map((value) => new Glide(value))

  const guide = new Guide(engine, realm.land, walker)
  const hud = new Hud(walker, null, null, daylight) // no sparring, no herbs, no firepits: a fox has no hands
  const journal = loadJournal(hero.name)
  walker.boons = journal.effects
  const journalScreen = new JournalScreen(journal, null, () => hero.position)
  hud.bar.append(journalScreen.toggle)
  const names = new Names(npcs, (npc, detail) => {
    const [x, , z] = npc.actor.position
    hud.choose(detail, () => guide.travel([x, z]), null, npc)
  })

  const settings = new SettingsScreen(prefs, {
    sound,
    onOpen: () => {
      hud.dismiss()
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

  engine.renderScale = qualityScale(prefs.get('quality'))
  prefs.onChange((key, value) => {
    if (key === 'quality') engine.renderScale = qualityScale(value)
    else if (key === 'calm') applyCalm(prefs)
    else if (key === 'volume' || key === 'ambience' || key === 'effects')
      sound.setVolumes({ volume: prefs.get('volume'), ambience: prefs.get('ambience'), effects: prefs.get('effects') })
    else if (key === 'pace' && walker.running !== (value === 'run')) hud.toggle()
  })
  if (walker.running !== (prefs.get('pace') === 'run')) hud.toggle()

  const choose = (detail, tap = false) => {
    const [x, , z] = engine.pick(detail.x, detail.y)
    const npc = names.at(detail)
    if (tap && !npc) guide.travel([x, z])
    else hud.choose(detail, () => guide.travel([x, z]), null, npc)
  }
  input.addEventListener('walk', ({ detail }) => {
    if (settings.open) return
    if (input.device === 'touch') choose({ ...detail, left: detail.x, top: detail.y }, true)
    else guide.go(detail)
  })
  input.addEventListener('actions', ({ detail }) => {
    if (settings.open) return
    choose(detail)
  })
  input.addEventListener('focus', ({ detail }) => {
    if (!settings.open) hud.focus(detail)
  })
  input.addEventListener('confirm', (event) => {
    if (!settings.open) hud.confirm(event)
  })
  input.addEventListener('back', () => {
    if (settings.open) return settings.close()
    hud.dismiss()
    journalScreen.close()
  })
  input.addEventListener('page', ({ detail }) => {
    if (detail === 'menu') {
      if (settings.open) return settings.close()
      if (hud.open) return hud.dismiss()
      if (journalScreen.open) return journalScreen.close()
      hud.dismiss()
      settings.openPanel()
      return
    }
    if (settings.open) return
    hud.dismiss()
    if (detail === 'map') journalScreen.togglePanel('map')
    else journalScreen.close()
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
    const browsing = input.device === 'controller' && (hud.open || journalScreen.open)
    walker.steer = paused || browsing ? null : input.steer && camera.toGround(input.steer)
    if (!paused) {
      guide.update(seconds, input.lead)
      walker.update(seconds)
      const found = journal.visit(hero.position)
      if (found.length) {
        journalScreen.announce(found)
        sound.chime()
      }
      journalScreen.update()
      if (daylight.advance(seconds, walker.sleepSeconds, walker.moving)) engine.sun = daylight.sun
      for (const npc of npcs) npc.update(seconds, hero, false)
      hud.update()
      realm.follow([hero.position[0], hero.position[2]])
      const [hx, , hz] = hero.position
      const { edge } = waterAt(hx, hz)
      const water = Number.isFinite(edge) ? Math.max(0, Math.min(1, 1 - Math.max(0, edge) / 10)) : 0
      sound.update(seconds, { moving: walker.moving, running: walker.running, water })
    } else {
      journalScreen.update()
      hud.update()
    }

    camera.viewHeight = Math.exp(scale.toward(Math.log(zoom), rate, seconds, 1e-5))
    const rests = !walker.moving && !scale.velocity
    const goal = rests ? camera.snap(hero.position) : hero.position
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
  frame.extra = { settings, prefs, sound, hud, guide }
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
  const look = screen?.look ?? { ...DEFAULT_FOX, ...savedFox().look }
  const [fox, equipment, goods] = await Promise.all([
    loadFox(look), loadModel(props), loadModel(woodland), realm.prepare(place),
  ])
  boot.stage('Shaping the fox…', 0.26)
  const hero = engine.addActor(fox.skeleton, fox.parts)
  hero.sizes = fox.sizes
  const walker = new Walker(hero, fox.motions, realm.land, fox.walkClip, fox.speeds)
  const input = new Input(canvas)
  let shownCoat = fox.coat
  let wantedCoat = shownCoat
  let view = null // what is done every frame, once there is something to see

  // Swapping the coat swaps the painted mesh under the same skeleton. A slower load never
  // overwrites the coat the player chose last.
  const dress = async ({ coat }) => {
    if (!coat || coat === shownCoat) return
    wantedCoat = coat
    try {
      const next = await loadFox({ coat })
      if (wantedCoat !== coat) return
      engine.setActorParts(hero, next.parts)
      shownCoat = coat
    } catch (error) {
      console.error(error)
    }
  }

  const stand = () => {
    const [x, z] = realm.land.nearestFree(...place) ?? place
    hero.position = [x, realm.land.height(x, z), z]
  }

  const openScreen = () => {
    stand()
    screen.onChange = (changes) => dress(changes).catch((error) => console.error(error))
    screen.listen(input)
    view = createCloseUp(engine, hero, walker, screen, FOX_FRAME)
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
    document.title = `${hero.name} · Fox · Stillmere`
  } else {
    hero.name = savedFox().name ?? 'Fox'
    stand()
    Object.assign(engine.camera, { target: [...hero.position], viewHeight: ZOOM.start })
  }
  const npcs = []
  const route = patrolNear(realm.land, hero.position)
  if (route) {
    const trainer = await loadCharacter({ race: 'english', hair: 'grey', skin: 'brown' })
    const meshes = { ...equipment.meshes, ...goods.meshes }
    npcs.push(
      Npc.spawn(engine, realm.land, meshes, trainer, {
        name: 'Edmund',
        route,
        gear: [['R', 'sword'], ['L', 'shield']],
      }),
    )
  }
  view = createGame(engine, realm, hero, walker, input, npcs, daylight, { prefs, sound })
  boot.stage('The road is ready', 1)
  boot.done()
  Object.assign(window, {
    engine, hero, walker, land: realm.land, realm, advance, daylight,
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
const screen = PLACE ? null : new FoxCreationScreen()
start(boot, prefs, sound, screen).catch((error) => {
  console.error(error)
  boot.fail(error.message)
  screen?.fail(error.message)
})
