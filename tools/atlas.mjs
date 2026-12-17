// Draws the in-game atlas from the same formulas as the land: a soft watercolour plate on paper
// with ink roads, contour lines and a coast rim. Run with: node tools/atlas.mjs [pixels]
// Writes game/assets/ui/atlas.png.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { LAYERS } from '../game/scene/ground.js'
import { HALF, spotAt, soilAt } from '../game/scene/map.js'
import { REGION_NAMES } from '../game/scene/regions.js'

const SIDE = Math.max(160, Math.round(Number(process.argv[2] ?? 640)))
const STEP = (2 * HALF) / SIDE
const FILE = 'game/assets/ui/atlas.png'

// Soft washes per region: open ground, then under trees.
const WASH = {
  stillmere: [[186, 196, 152], [130, 148, 112]],
  goldacre: [[224, 204, 146], [170, 174, 122]],
  elderwood: [[168, 178, 136], [100, 120, 92]],
  bluebells: [[190, 196, 172], [132, 146, 156]],
  darkfir: [[160, 174, 154], [88, 114, 104]],
  highlands: [[190, 190, 172], [136, 144, 128]],
  heath: [[208, 180, 168], [156, 130, 124]],
  fen: [[188, 194, 156], [132, 148, 122]],
  coast: [[228, 214, 178], [166, 176, 140]],
  sunward: [[210, 202, 160], [152, 154, 116]],
  blight: [[196, 180, 168], [134, 118, 110]],
  emberwood: [[216, 166, 130], [176, 108, 70]],
  downs: [[208, 210, 162], [158, 170, 118]],
}

const SOIL = {
  meadow: [190, 194, 144],
  litter: [176, 160, 126],
  dirt: [196, 170, 136],
  gravel: [190, 180, 160],
  sand: [232, 214, 172],
  mud: [156, 140, 118],
  dry: [210, 190, 150],
  alpine: [176, 178, 158],
}

const CROPS = {
  wheat: [236, 210, 140],
  barley: [228, 212, 156],
  rapeseed: [236, 220, 112],
  hay: [204, 204, 140],
  ploughed: [186, 156, 124],
  orchard: [176, 194, 134],
  sunflowers: [234, 198, 104],
  cabbages: [176, 198, 160],
  lavender: [184, 164, 206],
  olives: [190, 194, 152],
  vines: [180, 194, 136],
  fallow: [216, 198, 156],
}

const WATER = [160, 190, 198]
const SEA = [146, 178, 190]
const INK = [104, 86, 66]
const COAST = [118, 138, 140]
const PAPER = [244, 234, 212]
const CONTOUR = [166, 144, 110]

const side = SIDE
const place = (index) => (index + 0.5) * STEP - HALF
const spots = new Array(side * side)
for (let j = 0; j < side; j++) {
  for (let i = 0; i < side; i++) spots[j * side + i] = spotAt(place(i), place(j))
}
const heightOf = (i, j) => spots[Math.min(side - 1, Math.max(0, j)) * side + Math.min(side - 1, Math.max(0, i))].height

const pixels = Buffer.alloc(side * (side * 3 + 1))
for (let j = 0; j < side; j++) {
  const rowStart = j * (side * 3 + 1) + 1
  for (let i = 0; i < side; i++) {
    const k = j * side + i
    const spot = spots[k]
    const east = heightOf(i + 1, j) - spot.height
    const south = heightOf(i, j + 1) - spot.height
    spot.slope = Math.hypot(east, south) / STEP
    const [[index]] = [...spot.regions].sort((a, b) => b[1] - a[1])
    const name = REGION_NAMES[index]
    const wash = WASH[name] ?? WASH.stillmere
    let colour = [...wash[0]]
    const towards = (target, share) => {
      if (share <= 0) return
      const s = Math.min(1, share)
      colour = colour.map((value, c) => value + (target[c] - value) * s)
    }

    // Soil and fields tint the wash, softly, so the land keeps its paper tone.
    if (spot.above > 0.35) {
      const weights = soilAt(spot)
      let soil = [0, 0, 0]
      LAYERS.forEach((layer, l) => {
        const value = weights[l]
        if (!value) return
        for (let c = 0; c < 3; c++) soil[c] += value * (SOIL[layer]?.[c] ?? 180)
      })
      towards(soil, 0.26)
      if (spot.field?.border > 2) towards(CROPS[spot.field.crop] ?? [210, 190, 150], 0.72)
      else if (spot.road > 5) towards(wash[1], (1 - spot.open) * 0.74)
    }

    // A gentle light from the south-west, so hills read without harsh shading.
    const light = Math.max(0.85, Math.min(1.13, 1 + ((east + south) * 0.55) / STEP))
    colour = colour.map((value) => value * light)

    // Thin contour lines every ten metres.
    const level = Math.floor(spot.height / 10)
    if (spot.above > 0.3 && (level !== Math.floor(heightOf(i + 1, j) / 10) || level !== Math.floor(heightOf(i, j + 1) / 10))) {
      towards(CONTOUR, 0.4)
    }

    // Roads as a thin sepia trail.
    if (spot.road < 2.8 && spot.above > 0.25) towards(INK, 0.55)

    // Coast rim, then water.
    if (spot.above < 0.32 && spot.above >= 0 && spot.edge > 0.2) towards(COAST, 0.55)
    if (spot.above < 0) {
      const deep = Math.min(0.96, 0.62 - spot.above * 0.22)
      towards(spot.level === 0 ? SEA : WATER, deep)
    }

    // Paper tooth and a soft warm vignette toward the border.
    const edge = Math.min(i, j, side - 1 - i, side - 1 - j) / (side * 0.16)
    const vignette = 1 - 0.1 * Math.max(0, 1 - edge) ** 2
    const grain = ((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) * 5
    const start = rowStart + i * 3
    for (let c = 0; c < 3; c++) {
      const mixed = colour[c] * vignette + (PAPER[c] - colour[c]) * 0.06 + grain
      pixels[start + c] = Math.max(0, Math.min(255, Math.round(mixed)))
    }
  }
}

function png(width, height, data) {
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n
  })
  const crc = (bytes) => (bytes.reduce((c, b) => table[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length)
    out.writeUInt32BE(body.length)
    out.write(type, 4)
    body.copy(out, 8)
    out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const body = chunk('IDAT', deflateSync(data, { level: 9 }))
  return Buffer.concat([signature, chunk('IHDR', head), body, chunk('IEND', Buffer.alloc(0))])
}

writeFileSync(FILE, png(side, side, pixels))
console.log(`Wrote ${FILE}: ${side} x ${side} at ${STEP.toFixed(2)} m per pixel`)
