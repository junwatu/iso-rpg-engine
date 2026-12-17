// Builds the fox hero for the isometric engine: an indexed, skinned mesh with vertex colours
// (albedo in rgb, roughness in a), a 25 joint skeleton that keeps the humanoid names the engine's
// wading code looks for, and baked clips (idle, walk, run, rest and water).
//   node tools/fox/build-fox.mjs            # writes game/assets/hero/fox-*.glb
//   node tools/fox/build-fox.mjs --check    # also prints pose and paw measurements
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = resolve(ROOT, 'game/assets/hero')

// The engine scales the root joint's height by sizes.legs and then adds sizes.lift. The fox keeps
// its authored proportions, so the clip root heights are written in "normalized" units.
export const FOX_LEGS = 0.32
const ROOT_REST_Y = 0.325
const LIFT = ROOT_REST_Y * (1 - FOX_LEGS)
const rootY = (worldY) => (worldY - LIFT) / FOX_LEGS

// --- Small math helpers ------------------------------------------------------

const TAU = Math.PI * 2
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (x) => { const t = clamp(x); return t * t * (3 - 2 * t) }
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

function qAxis(axis, angle) {
  const h = angle / 2
  const s = Math.sin(h)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]
}
const QX = (a) => qAxis([1, 0, 0], a)
const QY = (a) => qAxis([0, 1, 0], a)
const QZ = (a) => qAxis([0, 0, 1], a)
function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}
function qRotate(q, v) {
  const [x, y, z, w] = q
  const ix = w * v[0] + y * v[2] - z * v[1]
  const iy = w * v[1] + z * v[0] - x * v[2]
  const iz = w * v[2] + x * v[1] - y * v[0]
  const iw = -x * v[0] - y * v[1] - z * v[2]
  return [
    ix * w + iw * -x + iy * -z - iz * -y,
    iy * w + iw * -y + iz * -x - ix * -z,
    iz * w + iw * -z + ix * -y - iy * -x,
  ]
}
// Angles in degrees about each model axis, applied Y then X then Z.
const euler = ({ x = 0, y = 0, z = 0 } = {}) => qMul(QY(y), qMul(QX(x), QZ(z)))

// --- Palettes ----------------------------------------------------------------

const COATS = {
  red: {
    title: 'Red',
    orange: [0.60, 0.115, 0.012],
    back: [0.44, 0.072, 0.010],
    cream: [0.80, 0.72, 0.58],
    white: [0.88, 0.84, 0.76],
    dark: [0.028, 0.018, 0.013],
    swatch: [0.82, 0.38, 0.11],
  },
  cross: {
    title: 'Cross',
    orange: [0.34, 0.062, 0.012],
    back: [0.16, 0.030, 0.010],
    cream: [0.74, 0.66, 0.54],
    white: [0.86, 0.82, 0.74],
    dark: [0.026, 0.017, 0.013],
    swatch: [0.55, 0.26, 0.12],
  },
  silver: {
    title: 'Silver',
    orange: [0.075, 0.072, 0.078],
    back: [0.030, 0.030, 0.036],
    cream: [0.62, 0.60, 0.58],
    white: [0.84, 0.83, 0.80],
    dark: [0.020, 0.019, 0.020],
    swatch: [0.35, 0.35, 0.38],
  },
}
const EYE = [0.012, 0.010, 0.008]
const NOSE = [0.020, 0.014, 0.014]
const ROUGH = 0.86 // fur
const SHINE = 0.2 // eyes and nose

// --- Geometry accumulator ----------------------------------------------------

class Geo {
  pos = []
  nrm = []
  col = []
  wts = [] // array of [[bone, weight], ...]
  idx = []
  vertex(p, n, colour, rough, weights) {
    this.pos.push(p)
    this.nrm.push(norm3(n))
    this.col.push([colour[0], colour[1], colour[2], rough])
    const w = weights.filter(([, v]) => v > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4)
    const total = w.reduce((s, [, v]) => s + v, 0) || 1
    this.wts.push(w.map(([b, v]) => [b, v / total]))
    return this.pos.length - 1
  }
  tri(a, b, c) {
    if (a === b || b === c || a === c) return
    this.idx.push(a, b, c)
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d) }
}

// Smooth blend between bones along an ordered list of joint anchors.
// stops: [[value, bone], ...]; between neighbours the weight eases with smoothstep.
function chain(value, stops) {
  if (value <= stops[0][0]) return [[stops[0][1], 1]]
  const last = stops.at(-1)
  if (value >= last[0]) return [[last[1], 1]]
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, boneA] = stops[i]
    const [b, boneB] = stops[i + 1]
    if (value >= a && value <= b) {
      const t = smooth((value - a) / (b - a))
      return [[boneA, 1 - t], [boneB, t]]
    }
  }
  return [[last[1], 1]]
}
// Same, for anchors listed from high values to low values (legs by height).
function chainDown(value, stops) {
  return chain(-value, stops.map(([v, b]) => [-v, b]))
}

function ellipsoid(geo, { center, radii, lat = 8, lon = 14, color, weights }) {
  const [rx, ry, rz] = radii
  const rings = []
  for (let i = 1; i < lat; i++) {
    const th = -Math.PI / 2 + (i / lat) * Math.PI
    const st = Math.sin(th)
    const ct = Math.cos(th)
    const ring = []
    for (let j = 0; j < lon; j++) {
      const ph = (j / lon) * TAU
      const dir = [ct * Math.cos(ph), st, ct * Math.sin(ph)]
      const p = [center[0] + rx * dir[0], center[1] + ry * dir[1], center[2] + rz * dir[2]]
      const n = norm3([dir[0] / rx, dir[1] / ry, dir[2] / rz])
      const [c, rough] = color(p, dir)
      ring.push(geo.vertex(p, n, c, rough ?? ROUGH, weights(p, dir)))
    }
    rings.push(ring)
  }
  const pole = (sign) => {
    const dir = [0, sign, 0]
    const p = [center[0], center[1] + sign * ry, center[2]]
    const [c, rough] = color(p, dir)
    return geo.vertex(p, dir, c, rough ?? ROUGH, weights(p, dir))
  }
  const bottom = pole(-1)
  const top = pole(1)
  for (let j = 0; j < lon; j++) {
    const j1 = (j + 1) % lon
    geo.tri(bottom, rings[0][j1], rings[0][j])
    geo.tri(top, rings.at(-1)[j], rings.at(-1)[j1])
  }
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < lon; j++) {
      const j1 = (j + 1) % lon
      geo.quad(rings[i][j], rings[i][j1], rings[i + 1][j1], rings[i + 1][j])
    }
}

// A tube along a polyline with elliptical rings. points: [[x,y,z], ...] and radii: [[rx, ry], ...].
// color(p, t, angle, x) -> [rgb, roughness?]; weights(p, t) -> [[bone, weight], ...]
function tube(geo, { points, radii, sides = 10, color, weights, capStart = true, capEnd = true }) {
  const n = points.length
  // arc-length parameter for weights and colours
  const lengths = [0]
  for (let i = 1; i < n; i++) lengths.push(lengths.at(-1) + Math.hypot(...sub3(points[i], points[i - 1])))
  const total = lengths.at(-1)
  const ts = lengths.map((l) => l / total)
  const tangents = points.map((_, i) => norm3(sub3(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)])))
  const frames = tangents.map((t) => {
    const ref = Math.abs(t[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
    const right = norm3(cross(ref, t))
    const up = norm3(cross(t, right))
    return { right, up, t }
  })
  const grid = [] // positions per ring / side
  for (let i = 0; i < n; i++) {
    const { right, up } = frames[i]
    const [rx, ry] = radii[i]
    const ring = []
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * TAU
      const radial = add3(mul3(right, rx * Math.cos(a)), mul3(up, ry * Math.sin(a)))
      ring.push(add3(points[i], radial))
    }
    grid.push(ring)
  }
  // normals from neighbouring samples, then vertices
  const ids = []
  for (let i = 0; i < n; i++) {
    const ring = []
    for (let j = 0; j < sides; j++) {
      const along = sub3(grid[Math.min(n - 1, i + 1)][j], grid[Math.max(0, i - 1)][j])
      const around = sub3(grid[i][(j + 1) % sides], grid[i][(j + sides - 1) % sides])
      let normal = norm3(cross(along, around))
      const radial = sub3(grid[i][j], points[i])
      if (dot(normal, radial) < 0) normal = mul3(normal, -1)
      const a = (j / sides) * TAU
      const [c, rough] = color(grid[i][j], ts[i], a, i)
      ring.push(geo.vertex(grid[i][j], normal, c, rough ?? ROUGH, weights(grid[i][j], ts[i], a)))
    }
    ids.push(ring)
  }
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides
      geo.quad(ids[i][j], ids[i][j1], ids[i + 1][j1], ids[i + 1][j])
    }
  const cap = (i, sign) => {
    const { t } = frames[i]
    const dir = mul3(t, sign)
    const p = add3(points[i], mul3(dir, Math.min(radii[i][0], radii[i][1]) * 0.55))
    const [c, rough] = color(p, ts[i], Math.PI / 2, i)
    const pole = geo.vertex(p, dir, c, rough ?? ROUGH, weights(p, ts[i], 0))
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides
      if (sign > 0) geo.tri(pole, ids[i][j], ids[i][j1])
      else geo.tri(pole, ids[i][j1], ids[i][j])
    }
  }
  if (capStart) cap(0, -1)
  if (capEnd) cap(n - 1, 1)
}

// --- Skeleton ----------------------------------------------------------------

const JOINTS = {
  hips: { parent: null, pos: [0, 0.325, -0.19] },
  spine: { parent: 'hips', pos: [0, 0.335, -0.05] },
  chest: { parent: 'spine', pos: [0, 0.34, 0.09] },
  neck: { parent: 'chest', pos: [0, 0.385, 0.21] },
  head: { parent: 'neck', pos: [0, 0.475, 0.29] },
  'ear.L': { parent: 'head', pos: [0.05, 0.555, 0.288] },
  'ear.R': { parent: 'head', pos: [-0.05, 0.555, 0.288] },
  'upperarm.L': { parent: 'chest', pos: [0.066, 0.3, 0.115] },
  'forearm.L': { parent: 'upperarm.L', pos: [0.066, 0.175, 0.105] },
  'hand.L': { parent: 'forearm.L', pos: [0.066, 0.062, 0.115] },
  'upperarm.R': { parent: 'chest', pos: [-0.066, 0.3, 0.115] },
  'forearm.R': { parent: 'upperarm.R', pos: [-0.066, 0.175, 0.105] },
  'hand.R': { parent: 'forearm.R', pos: [-0.066, 0.062, 0.115] },
  'thigh.L': { parent: 'hips', pos: [0.068, 0.315, -0.2] },
  'shin.L': { parent: 'thigh.L', pos: [0.068, 0.19, -0.155] },
  'foot.L': { parent: 'shin.L', pos: [0.068, 0.085, -0.25] },
  'toe.L': { parent: 'foot.L', pos: [0.068, 0.028, -0.215] },
  'thigh.R': { parent: 'hips', pos: [-0.068, 0.315, -0.2] },
  'shin.R': { parent: 'thigh.R', pos: [-0.068, 0.19, -0.155] },
  'foot.R': { parent: 'shin.R', pos: [-0.068, 0.085, -0.25] },
  'toe.R': { parent: 'foot.R', pos: [-0.068, 0.028, -0.215] },
  tail1: { parent: 'hips', pos: [0, 0.318, -0.3] },
  tail2: { parent: 'tail1', pos: [0, 0.295, -0.42] },
  tail3: { parent: 'tail2', pos: [0, 0.255, -0.54] },
}
const NAMES = Object.keys(JOINTS)
const INDEX = Object.fromEntries(NAMES.map((name, i) => [name, i]))
const LOCAL = NAMES.map((name) => {
  const { parent, pos } = JOINTS[name]
  return parent ? sub3(pos, JOINTS[parent].pos) : [...pos]
})

// --- Mesh parts ---------------------------------------------------------------

function buildFox(p) {
  const fur = new Geo() // body, material 'skin'
  const shine = new Geo() // eyes and nose, plain glossy

  // Torso: back orange with a darker ridge, cream belly and chest bib.
  const torso = [
    [-0.3, 0.315, 0.028, 0.028],
    [-0.27, 0.32, 0.07, 0.08],
    [-0.2, 0.325, 0.092, 0.102],
    [-0.1, 0.328, 0.098, 0.11],
    [0.0, 0.332, 0.098, 0.112],
    [0.08, 0.336, 0.102, 0.114],
    [0.15, 0.345, 0.094, 0.108],
    [0.205, 0.36, 0.07, 0.09],
    [0.24, 0.372, 0.03, 0.045],
  ]
  tube(fur, {
    points: torso.map(([z, y]) => [0, y, z]),
    radii: torso.map(([, , rx, ry]) => [rx, ry]),
    sides: 14,
    color: (pt, t, a) => {
      const up = Math.sin(a)
      const cream = smooth((-up - 0.25) / 0.5)
      const bib = smooth((pt[2] - 0.09) / 0.08) * smooth((0.3 - up) / 0.6)
      const w = clamp(Math.max(cream, bib))
      const top = smooth((up - 0.2) / 0.5)
      let c = mix3(p.orange, p.back, top * 0.75)
      // cream fades toward the body colour at the sides
      c = mix3(c, p.cream, w)
      return [c, ROUGH]
    },
    weights: (pt) =>
      chain(pt[2], [
        [-0.24, 'hips'],
        [-0.06, 'spine'],
        [0.1, 'chest'],
      ]),
    capStart: true,
    capEnd: true,
  })

  // Neck: orange above, cream throat.
  const neck = [
    [0, 0.355, 0.17],
    [0, 0.39, 0.215],
    [0, 0.43, 0.25],
    [0, 0.468, 0.285],
  ]
  const neckR = [
    [0.075, 0.07],
    [0.068, 0.064],
    [0.06, 0.058],
    [0.058, 0.056],
  ]
  tube(fur, {
    points: neck,
    radii: neckR,
    sides: 12,
    color: (pt, t, a) => {
      const under = smooth((-Math.sin(a) - 0.05) / 0.55)
      return [mix3(p.orange, p.cream, under), ROUGH]
    },
    weights: (pt) =>
      chain(pt[1], [
        [0.36, 'chest'],
        [0.43, 'neck'],
        [0.475, 'head'],
      ]),
    capStart: false,
    capEnd: false,
  })

  // Head: orange crown, white cheeks and muzzle sides.
  ellipsoid(fur, {
    center: [0, 0.505, 0.315],
    radii: [0.076, 0.073, 0.082],
    lat: 10,
    lon: 18,
    color: (pt, dir) => {
      const cheek = smooth((-dir[1] - 0.02) / 0.32) * smooth((dir[2] + 0.2) / 0.5)
      const top = smooth((dir[1] - 0.15) / 0.5)
      let c = mix3(p.orange, p.back, top * 0.35)
      c = mix3(c, p.cream, cheek)
      return [c, ROUGH]
    },
    weights: () => [['head', 1]],
  })
  // Cheek ruffs
  for (const sx of [1, -1]) {
    ellipsoid(fur, {
      center: [sx * 0.056, 0.468, 0.305],
      radii: [0.03, 0.034, 0.04],
      lat: 6,
      lon: 10,
      color: (pt, dir) => [mix3(p.cream, p.white, smooth((dir[2] + 0.2) / 0.6)), ROUGH],
      weights: () => [['head', 1]],
    })
  }
  // Snout
  const snout = [
    [0, 0.487, 0.37],
    [0, 0.475, 0.422],
    [0, 0.466, 0.468],
    [0, 0.462, 0.492],
  ]
  const snoutR = [
    [0.05, 0.044],
    [0.036, 0.032],
    [0.024, 0.021],
    [0.016, 0.014],
  ]
  tube(fur, {
    points: snout,
    radii: snoutR,
    sides: 12,
    color: (pt, t, a) => {
      const under = smooth((0.2 - Math.sin(a)) / 0.45)
      return [mix3(p.orange, p.cream, under), ROUGH]
    },
    weights: () => [['head', 1]],
    capStart: false,
    capEnd: false,
  })
  // Nose
  ellipsoid(shine, {
    center: [0, 0.4655, 0.5],
    radii: [0.018, 0.015, 0.016],
    lat: 6,
    lon: 10,
    color: () => [NOSE, SHINE],
    weights: () => [['head', 1]],
  })
  // Eyes
  for (const sx of [1, -1]) {
    ellipsoid(shine, {
      center: [sx * 0.041, 0.52, 0.377],
      radii: [0.0115, 0.013, 0.012],
      lat: 6,
      lon: 10,
      color: () => [EYE, 0.12],
      weights: () => [['head', 1]],
    })
  }
  // Ears: cones with black tips and cream insides.
  for (const [sx, bone] of [[1, 'ear.L'], [-1, 'ear.R']]) {
    const pts = [
      [sx * 0.048, 0.552, 0.292],
      [sx * 0.057, 0.612, 0.278],
      [sx * 0.064, 0.672, 0.266],
    ]
    tube(fur, {
      points: pts,
      radii: [
        [0.034, 0.022],
        [0.026, 0.016],
        [0.004, 0.003],
      ],
      sides: 10,
      color: (pt, t, a) => {
        const tip = smooth((t - 0.5) / 0.28)
        const inner = smooth((Math.sin(a) - 0.25) / 0.4) * (1 - tip)
        return [mix3(mix3(p.orange, p.cream, inner), p.dark, tip), ROUGH]
      },
      weights: (pt, t) => [
        [bone, smooth(t / 0.2)],
        ['head', 1 - smooth(t / 0.2)],
      ],
      capStart: true,
      capEnd: true,
    })
  }
  // Chest bib
  ellipsoid(fur, {
    center: [0, 0.345, 0.232],
    radii: [0.064, 0.086, 0.046],
    lat: 8,
    lon: 12,
    color: (pt, dir) => [mix3(p.cream, p.white, 0.25 + 0.3 * smooth(dir[2])), ROUGH],
    weights: (pt) => [['chest', 1]],
  })

  // Front legs
  for (const [sx, side] of [[1, 'L'], [-1, 'R']]) {
    const x = sx * 0.066
    const pts = [
      [x, 0.3, 0.115],
      [x, 0.245, 0.112],
      [x, 0.175, 0.105],
      [x, 0.12, 0.11],
      [x, 0.062, 0.115],
      [x, 0.034, 0.128],
      [x, 0.022, 0.15],
    ]
    tube(fur, {
      points: pts,
      radii: [
        [0.04, 0.046],
        [0.034, 0.036],
        [0.027, 0.028],
        [0.022, 0.022],
        [0.02, 0.021],
        [0.021, 0.022],
        [0.018, 0.018],
      ],
      sides: 10,
      color: (pt, t) => {
        const sock = smooth((0.15 - pt[1]) / 0.055)
        return [mix3(p.orange, p.dark, sock), ROUGH]
      },
      weights: (pt) =>
        chainDown(pt[1], [
          [0.3, 'upperarm.' + side],
          [0.175, 'forearm.' + side],
          [0.062, 'hand.' + side],
        ]),
      capStart: true,
      capEnd: true,
    })
    ellipsoid(fur, {
      center: [x, 0.024, 0.142],
      radii: [0.027, 0.022, 0.042],
      lat: 6,
      lon: 10,
      color: () => [p.dark, ROUGH],
      weights: () => [['hand.' + side, 1]],
    })
  }

  // Hind legs
  for (const [sx, side] of [[1, 'L'], [-1, 'R']]) {
    const x = sx * 0.068
    const pts = [
      [x, 0.32, -0.205],
      [x, 0.255, -0.18],
      [x, 0.19, -0.155],
      [x, 0.14, -0.2],
      [x, 0.085, -0.25],
      [x, 0.052, -0.238],
      [x, 0.03, -0.215],
      [x, 0.022, -0.18],
    ]
    tube(fur, {
      points: pts,
      radii: [
        [0.058, 0.07],
        [0.048, 0.056],
        [0.036, 0.04],
        [0.026, 0.028],
        [0.021, 0.022],
        [0.02, 0.02],
        [0.021, 0.022],
        [0.018, 0.018],
      ],
      sides: 10,
      color: (pt, t) => {
        const sock = smooth((0.165 - pt[1]) / 0.06)
        return [mix3(p.orange, p.dark, sock), ROUGH]
      },
      weights: (pt) =>
        chainDown(pt[1], [
          [0.315, 'thigh.' + side],
          [0.19, 'shin.' + side],
          [0.085, 'foot.' + side],
          [0.028, 'toe.' + side],
        ]),
      capStart: true,
      capEnd: true,
    })
    ellipsoid(fur, {
      center: [x, 0.023, -0.2],
      radii: [0.027, 0.022, 0.045],
      lat: 6,
      lon: 10,
      color: () => [p.dark, ROUGH],
      weights: () => [['toe.' + side, 1]],
    })
  }

  // Tail: bushy brush with a white tip.
  const tail = [
    [0, 0.32, -0.29],
    [0, 0.315, -0.345],
    [0, 0.3, -0.42],
    [0, 0.272, -0.5],
    [0, 0.238, -0.58],
    [0, 0.205, -0.65],
    [0, 0.18, -0.705],
    [0, 0.165, -0.745],
  ]
  tube(fur, {
    points: tail,
    radii: [
      [0.03, 0.03],
      [0.05, 0.05],
      [0.062, 0.062],
      [0.068, 0.068],
      [0.062, 0.062],
      [0.048, 0.048],
      [0.03, 0.03],
      [0.008, 0.008],
    ],
    sides: 12,
    color: (pt, t) => {
      const tip = smooth((t - 0.66) / 0.1)
      return [mix3(p.orange, p.white, tip), ROUGH]
    },
    weights: (pt, t) =>
      chain(t, [
        [0.05, 'tail1'],
        [0.33, 'tail2'],
        [0.55, 'tail3'],
      ]),
    capStart: true,
    capEnd: true,
  })

  return { fur, shine }
}

// --- Poses and clips ----------------------------------------------------------

const STAND_Y = ROOT_REST_Y
const round = (v) => Math.round(v * 10000) / 10000

// A pose function returns joint rotations (degrees about model axes) plus root world position.
// Each clip: { seconds, loop, pose(t) } with t in [0, 1].
function makeClips() {
  const clips = {}
  const deg = (v) => (v * 180) / Math.PI

  // --- idle: breathing, slow look, ear flicks, tail sway.
  clips.idle = {
    seconds: 4.0,
    pose: (t) => {
      const u = TAU * t
      const breath = Math.sin(u * 2) // two breaths per loop
      const flick = (centre, width) => Math.exp(-(((t - centre) / width) ** 2))
      const rot = {
        hips: { x: 0 },
        spine: { x: 0.8 * breath },
        chest: { x: 1.2 * breath },
        neck: { y: 7 * Math.sin(u), x: -2 + 1.5 * Math.sin(u * 2 + 0.6) },
        head: { y: 4 * Math.sin(u + 0.5), x: 2 * Math.sin(u * 2 + 1.2) },
        'ear.L': { x: -6 * flick(0.28, 0.02) - 4 * flick(0.33, 0.02), z: 8 * flick(0.28, 0.025) },
        'ear.R': { x: -5 * flick(0.72, 0.02), z: -10 * flick(0.72, 0.03) },
        tail1: { x: 4 + 2 * breath, y: 9 * Math.sin(u + 0.4) },
        tail2: { y: 11 * Math.sin(u), x: 2 * breath },
        tail3: { y: 13 * Math.sin(u - 0.6), x: 2 * breath },
      }
      return { rot, pos: [0, STAND_Y + 0.003 * breath, -0.19] }
    },
  }

  // --- walk: trot. Diagonal pairs move together. A stride carries the fox ~0.62 m.
  const WALK = 0.52
  clips.walk = {
    seconds: WALK,
    pose: (t) => {
      const u = TAU * t
      const rot = {}
      for (const [side, ph] of [['L', 0], ['R', 0.5]]) {
        const a = TAU * (t + ph)
        const s = Math.cos(a)
        const fold = Math.max(0, -Math.sin(a))
        rot['upperarm.' + side] = { x: -30 * s + 5 * fold }
        rot['forearm.' + side] = { x: 68 * fold }
        rot['hand.' + side] = { x: 26 * fold - 6 * s }
      }
      for (const [side, ph] of [['L', 0.5], ['R', 0]]) {
        const a = TAU * (t + ph)
        const s = Math.cos(a)
        const fold = Math.max(0, -Math.sin(a))
        rot['thigh.' + side] = { x: -33 * s - 6 * fold }
        rot['shin.' + side] = { x: 58 * fold }
        rot['foot.' + side] = { x: 42 * fold }
        rot['toe.' + side] = { x: -18 * fold }
      }
      rot.hips = { x: 1.5 * Math.cos(2 * u) }
      rot.spine = { x: 2.2 * Math.sin(2 * u) }
      rot.chest = { x: -1.5 * Math.sin(2 * u) }
      rot.neck = { x: 2.5 * Math.cos(2 * u + 0.6), y: 2 * Math.sin(u) }
      rot.head = { x: -2.5 * Math.cos(2 * u + 0.6) }
      rot['ear.L'] = { x: 2 * Math.sin(2 * u + 0.4) }
      rot['ear.R'] = { x: 2 * Math.sin(2 * u + 0.4) }
      rot.tail1 = { x: 6 + 2 * Math.sin(2 * u), y: 6 * Math.sin(u) }
      rot.tail2 = { x: 2 * Math.sin(2 * u - 0.5), y: 8 * Math.sin(u - 0.5) }
      rot.tail3 = { y: 10 * Math.sin(u - 1) }
      const bob = -0.012 * Math.cos(2 * u)
      return { rot, pos: [0, STAND_Y - 0.003 + bob, -0.19] }
    },
  }

  // --- run: bounding gallop. Front pair leads, hind pair follows half a stride later.
  const RUN = 0.42
  clips.run = {
    seconds: RUN,
    pose: (t) => {
      const u = TAU * t
      const rot = {}
      for (const [side, ph] of [['L', 0], ['R', 0.07]]) {
        const a = TAU * (t + ph)
        const s = Math.cos(a)
        const fold = Math.max(0, -Math.sin(a))
        rot['upperarm.' + side] = { x: -46 * s + 8 * fold }
        rot['forearm.' + side] = { x: 86 * fold }
        rot['hand.' + side] = { x: 34 * fold - 8 * s }
      }
      for (const [side, ph] of [['L', 0.5], ['R', 0.57]]) {
        const a = TAU * (t + ph)
        const s = Math.cos(a)
        const fold = Math.max(0, -Math.sin(a))
        rot['thigh.' + side] = { x: -52 * s - 10 * fold }
        rot['shin.' + side] = { x: 72 * fold }
        rot['foot.' + side] = { x: 56 * fold }
        rot['toe.' + side] = { x: -24 * fold }
      }
      const rock = Math.sin(u + 0.8)
      rot.hips = { x: 6 * rock }
      rot.spine = { x: 7 * Math.sin(u + 0.4) }
      rot.chest = { x: 6 * Math.sin(u + 0.1) }
      rot.neck = { x: -14 + 4 * Math.sin(u + 0.4) }
      rot.head = { x: 8 - 3 * Math.sin(u + 0.4) }
      rot['ear.L'] = { x: -14 }
      rot['ear.R'] = { x: -14 }
      rot.tail1 = { x: 24 + 5 * Math.sin(u + 0.3), y: 3 * Math.sin(u) }
      rot.tail2 = { x: 8 + 6 * Math.sin(u - 0.2) }
      rot.tail3 = { x: 4 + 7 * Math.sin(u - 0.7) }
      const y = STAND_Y + 0.048 + 0.014 * Math.sin(2 * u + 0.8)
      return { rot, pos: [0, y, -0.19] }
    },
  }

  // --- lying pose (sphinx): belly down, forelegs stretched forward, hind legs folded.
  const LYING = {
    pos: [0, 0.127, -0.2],
    rot: {
      hips: { x: -1 },
      spine: { x: 1 },
      chest: { x: 2 },
      neck: { x: -24 },
      head: { x: 10 },
      'upperarm.L': { x: -57, z: -8 },
      'forearm.L': { x: -36 },
      'hand.L': { x: 19 },
      'upperarm.R': { x: -57, z: 8 },
      'forearm.R': { x: -36 },
      'hand.R': { x: 19 },
      'thigh.L': { x: -58, z: -6 },
      'shin.L': { x: 98 },
      'foot.L': { x: -65 },
      'toe.L': { x: 0 },
      'thigh.R': { x: -58, z: 6 },
      'shin.R': { x: 98 },
      'foot.R': { x: -65 },
      'toe.R': { x: 0 },
      tail1: { x: 6, y: 38 },
      tail2: { x: 4, y: 42 },
      tail3: { x: 2, y: 40 },
      'ear.L': { x: 4 },
      'ear.R': { x: 4 },
    },
  }

  const mixPose = (a, b, k) => {
    const rot = {}
    const names = new Set([...Object.keys(a.rot), ...Object.keys(b.rot)])
    for (const name of names) {
      const ra = a.rot[name] ?? {}
      const rb = b.rot[name] ?? {}
      rot[name] = {}
      for (const axis of ['x', 'y', 'z']) rot[name][axis] = lerp(ra[axis] ?? 0, rb[axis] ?? 0, k)
    }
    return {
      rot,
      pos: a.pos.map((v, i) => lerp(v, b.pos[i], k)),
    }
  }
  const stand = { pos: [0, STAND_Y, -0.19], rot: {} }

  // The legs swing forward while the body is still coming down, so the middle of the transfer
  // carries the fox a little higher and the paws never dip through the ground.
  const settlePose = (t, k) => {
    const p = mixPose(stand, LYING, k)
    p.pos[1] += 0.04 * Math.sin(Math.PI * k)
    return p
  }
  clips['lie-down'] = {
    seconds: 1.3,
    pose: (t) => settlePose(t, smooth(t)),
  }
  clips.rise = {
    seconds: 1.1,
    pose: (t) => settlePose(t, 1 - smooth(t)),
  }
  clips.sleep = {
    seconds: 4.0,
    pose: (t) => {
      const u = TAU * t
      const breath = Math.sin(u)
      const p = mixPose(stand, LYING, 1)
      p.rot.spine.x += 0.7 * breath
      p.rot.chest.x += 0.9 * breath
      p.rot.neck.x += 2 * breath
      p.rot['ear.L'].x += 2 * Math.sin(u + 1)
      p.rot['ear.R'].x += 2 * Math.sin(u + 1.4)
      p.rot.tail2.y += 3 * Math.sin(u * 0.5)
      p.pos[1] += 0.003 * breath
      return p
    },
  }

  // --- water poses: the body floats at surface level (origin 0.304 m below the surface).
  const SWIM_BASE = {
    pos: [0, 0.305, -0.19],
    rot: {
      hips: { x: -6 },
      spine: { x: -2 },
      chest: { x: -3 },
      neck: { x: -26 },
      head: { x: 14 },
      'ear.L': { x: 6 },
      'ear.R': { x: 6 },
      tail1: { x: 16 },
      tail2: { x: 6 },
      tail3: { x: 4 },
    },
  }
  const paddle = (t, amp = 1) => {
    const u = TAU * t
    const rot = {}
    for (const [side, ph] of [['L', 0], ['R', 0.5]]) {
      const a = TAU * (t + ph)
      const s = Math.cos(a)
      const pull = Math.max(0, Math.sin(a))
      rot['upperarm.' + side] = { x: -38 * s * amp - 14 }
      rot['forearm.' + side] = { x: 34 * pull * amp + 10 }
      rot['hand.' + side] = { x: 18 * pull * amp - 4 }
      rot['thigh.' + side] = { x: -34 * Math.cos(a + Math.PI) * amp + 8 }
      rot['shin.' + side] = { x: 30 * Math.max(0, Math.sin(a)) * amp + 8 }
      rot['foot.' + side] = { x: 22 * Math.max(0, Math.sin(a)) * amp }
      rot['toe.' + side] = { x: -10 * Math.max(0, Math.sin(a)) * amp }
    }
    return rot
  }
  const addRot = (base, extra) => {
    const rot = {}
    for (const name of new Set([...Object.keys(base), ...Object.keys(extra)])) {
      const a = base[name] ?? {}
      const b = extra[name] ?? {}
      rot[name] = { x: (a.x ?? 0) + (b.x ?? 0), y: (a.y ?? 0) + (b.y ?? 0), z: (a.z ?? 0) + (b.z ?? 0) }
    }
    return rot
  }
  clips.swim = {
    seconds: 0.9,
    pose: (t) => {
      const u = TAU * t
      const rot = addRot(SWIM_BASE.rot, paddle(t, 1))
      rot.hips = { x: -6 + 2 * Math.sin(u) }
      rot.neck = { x: -26 + 3 * Math.sin(u + 0.4) }
      rot.tail1 = { x: 16, y: 10 * Math.sin(u * 0.5 + 0.5) }
      rot.tail2 = { x: 6, y: 12 * Math.sin(u * 0.5) }
      rot.tail3 = { y: 12 * Math.sin(u * 0.5 - 0.5) }
      return { rot, pos: [0, 0.302 + 0.008 * Math.sin(u), -0.19] }
    },
  }
  clips.tread = {
    seconds: 1.3,
    pose: (t) => {
      const u = TAU * t
      const rot = addRot(SWIM_BASE.rot, paddle(t, 1))
      rot.hips = { x: -10 + 2 * Math.sin(u) }
      rot.neck = { x: -30 + 2 * Math.sin(u) }
      rot.tail1 = { x: 20, y: 14 * Math.sin(u) }
      rot.tail2 = { x: 8, y: 16 * Math.sin(u - 0.5) }
      rot.tail3 = { y: 16 * Math.sin(u - 1) }
      return { rot, pos: [0, 0.3 + 0.01 * Math.sin(u), -0.19] }
    },
  }
  clips['tread-deep'] = {
    seconds: 1.3,
    pose: (t) => {
      const u = TAU * t
      const rot = addRot(SWIM_BASE.rot, paddle(t, 1))
      rot.hips = { x: -3 + 2 * Math.sin(u) }
      rot.neck = { x: -32 + 2 * Math.sin(u) }
      rot.tail1 = { x: 12, y: 14 * Math.sin(u) }
      rot.tail2 = { x: 4, y: 16 * Math.sin(u - 0.5) }
      rot.tail3 = { y: 16 * Math.sin(u - 1) }
      return { rot, pos: [0, 0.292 + 0.01 * Math.sin(u), -0.19] }
    },
  }
  clips.launch = {
    seconds: 0.5,
    pose: (t) => {
      const k = smooth(t)
      const target = clips.swim.pose(0)
      const mixed = mixPose(stand, { pos: target.pos, rot: target.rot }, k)
      // a little push: the body lifts through the middle of the transition
      mixed.pos[1] += 0.035 * Math.sin(Math.PI * k)
      return mixed
    },
  }
  return clips
}

// --- Forward kinematics (for --check) ----------------------------------------

function worldJoints(rot, rootPos) {
  const world = {}
  const order = NAMES
  for (const name of order) {
    const { parent } = JOINTS[name]
    const local = LOCAL[INDEX[name]]
    const r = rot[name] ?? {}
    const q = euler({ x: ((r.x ?? 0) * Math.PI) / 180, y: ((r.y ?? 0) * Math.PI) / 180, z: ((r.z ?? 0) * Math.PI) / 180 })
    if (!parent) {
      world[name] = { pos: [...rootPos], q }
    } else {
      const pw = world[parent]
      const r = qRotate(pw.q, local)
      world[name] = { pos: add3(pw.pos, r), q: qMul(pw.q, q) }
    }
  }
  return world
}
// Exact lowest skinned point of each paw and of the body for a clip at phase t.
function skinnedMinY(geo, dominant, clip, t) {
  const p = clip.pose(t)
  const world = worldJoints(p.rot, p.pos)
  const lohi = {}
  for (let i = 0; i < geo.pos.length; i++) {
    const w = geo.wts[i]
    const v = geo.pos[i]
    let y = 0
    for (const [bone, share] of w) {
      const j = world[bone]
      const r = qRotate(j.q, sub3(v, JOINTS[bone].pos))
      y += share * (j.pos[1] + r[1])
    }
    const key = dominant[i]
    if (!(key in lohi)) lohi[key] = y
    else lohi[key] = Math.min(lohi[key], y)
  }
  return lohi
}
const GROUP = { 'hand.L': 'FL', 'hand.R': 'FR', 'toe.L': 'HL', 'toe.R': 'HR' }
function dominantGroup(geo) {
  return geo.wts.map((w) => GROUP[w[0][0]] ?? 'body')
}

// --- GLB writer ---------------------------------------------------------------

class Bin {
  chunks = []
  byteLength = 0
  add(typedArray, target) {
    const pad = (4 - (this.byteLength % 4)) % 4
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.byteLength += pad }
    const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength)
    const view = { start: this.byteLength, length: bytes.byteLength, target }
    this.chunks.push(bytes)
    this.byteLength += bytes.byteLength
    return view
  }
  concat() {
    const out = new Uint8Array(this.byteLength)
    let at = 0
    for (const chunk of this.chunks) { out.set(chunk, at); at += chunk.byteLength }
    return out
  }
}

function writeGLB(geoFor, coatName) {
  const { fur, shine } = geoFor
  const parts = [
    { name: 'fox', geo: fur },
    { name: 'fox-shine', geo: shine },
  ]
  const bin = new Bin()
  const bufferViews = []
  const accessors = []
  const view = (typed, target) => {
    const v = bin.add(typed, target)
    bufferViews.push({ buffer: 0, byteOffset: v.start, byteLength: v.length, ...(target ? { target } : {}) })
    return bufferViews.length - 1
  }
  const accessor = (def) => { accessors.push(def); return accessors.length - 1 }

  const nodes = []
  // joints first
  const jointNode = {}
  for (const name of NAMES) {
    jointNode[name] = nodes.length
    nodes.push({ name })
  }
  for (const name of NAMES) {
    const node = nodes[jointNode[name]]
    const { parent } = JOINTS[name]
    if (parent) {
      const local = LOCAL[INDEX[name]]
      node.translation = local.map(round)
      const p = nodes[jointNode[parent]]
      ;(p.children ??= []).push(jointNode[name])
    } else {
      node.translation = LOCAL[INDEX[name]].map(round)
    }
  }
  const skin = { joints: NAMES.map((n) => jointNode[n]), inverseBindMatrices: undefined }
  // inverse bind matrices: translation only (rest rotations are identity)
  const ibm = new Float32Array(NAMES.length * 16)
  NAMES.forEach((name, i) => {
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -JOINTS[name].pos[0], -JOINTS[name].pos[1], -JOINTS[name].pos[2], 1], i * 16)
  })
  skin.inverseBindMatrices = accessor({
    bufferView: view(ibm), componentType: 5126, count: NAMES.length, type: 'MAT4',
  })
  const skins = [skin]

  const meshes = []
  for (const { name, geo } of parts) {
    const count = geo.pos.length
    const pos = new Float32Array(count * 3)
    const nrm = new Float32Array(count * 3)
    const col = new Uint16Array(count * 4)
    const jnt = new Uint8Array(count * 4)
    const wgt = new Float32Array(count * 4)
    let min = [Infinity, Infinity, Infinity]
    let max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < count; i++) {
      const p = geo.pos[i]
      for (let k = 0; k < 3; k++) {
        pos[i * 3 + k] = p[k]
        nrm[i * 3 + k] = geo.nrm[i][k]
        min[k] = Math.min(min[k], p[k])
        max[k] = Math.max(max[k], p[k])
      }
      const c = geo.col[i]
      col[i * 4] = Math.round(clamp(c[0]) * 65535)
      col[i * 4 + 1] = Math.round(clamp(c[1]) * 65535)
      col[i * 4 + 2] = Math.round(clamp(c[2]) * 65535)
      col[i * 4 + 3] = Math.round(clamp(c[3]) * 65535)
      const w = geo.wts[i]
      for (let k = 0; k < 4; k++) {
        if (k < w.length) {
          jnt[i * 4 + k] = INDEX[w[k][0]]
          wgt[i * 4 + k] = w[k][1]
        } else {
          jnt[i * 4 + k] = 0
          wgt[i * 4 + k] = 0
        }
      }
    }
    const index = new Uint32Array(geo.idx)
    // pad index buffer to a multiple of 4 (already is)
    const attributes = {
      POSITION: accessor({ bufferView: view(pos, 34962), componentType: 5126, count, type: 'VEC3', min, max }),
      NORMAL: accessor({ bufferView: view(nrm, 34962), componentType: 5126, count, type: 'VEC3' }),
      COLOR_0: accessor({ bufferView: view(col, 34962), componentType: 5123, normalized: true, count, type: 'VEC4' }),
      JOINTS_0: accessor({ bufferView: view(jnt, 34962), componentType: 5121, count, type: 'VEC4' }),
      WEIGHTS_0: accessor({ bufferView: view(wgt, 34962), componentType: 5126, count, type: 'VEC4' }),
    }
    meshes.push({ name, primitives: [{ attributes, indices: accessor({ bufferView: view(index, 34963), componentType: 5125, count: index.length, type: 'SCALAR' }), mode: 4 }] })
    const meshNode = nodes.length
    nodes.push({ name, mesh: meshes.length - 1, skin: 0 })
    parts.find((part) => part.name === name).node = meshNode
  }

  const animations = []
  for (const [name, clip] of Object.entries(CLIPS)) {
    const segments = clip.segments
    const times = new Float32Array(segments + 1)
    for (let i = 0; i <= segments; i++) times[i] = (i / segments) * clip.seconds
    const input = accessor({
      bufferView: view(times), componentType: 5126, count: times.length, type: 'SCALAR', min: [0], max: [clip.seconds],
    })
    const channels = []
    const samplers = []
    const track = (path, node, values, type, width) => {
      const out = accessor({ bufferView: view(values), componentType: 5126, count: times.length, type })
      samplers.push({ input, output: out, interpolation: 'LINEAR' })
      channels.push({ sampler: samplers.length - 1, target: { node, path } })
    }
    // rotations for every joint that moves in this clip
    const samples = []
    for (let i = 0; i <= segments; i++) samples.push(clip.pose(i / segments))
    const used = new Set()
    for (const s of samples) for (const joint of Object.keys(s.rot)) if (s.rot[joint] && Object.values(s.rot[joint]).some((v) => Math.abs(v) > 1e-6)) used.add(joint)
    for (const joint of NAMES) {
      if (!used.has(joint)) continue
      const values = new Float32Array((segments + 1) * 4)
      for (let i = 0; i <= segments; i++) {
        const r = samples[i].rot[joint] ?? {}
        const q = euler({ x: (r.x ?? 0) * Math.PI / 180, y: (r.y ?? 0) * Math.PI / 180, z: (r.z ?? 0) * Math.PI / 180 })
        values.set(q.map(round), i * 4)
      }
      track('rotation', jointNode[joint], values, 'VEC4')
    }
    // root translation when the height or lean changes
    const moves = samples.some((s) => Math.abs(s.pos[1] - STAND_Y) > 1e-5 || Math.abs(s.pos[2] + 0.19) > 1e-5 || Math.abs(s.pos[0]) > 1e-5)
    if (moves) {
      const values = new Float32Array((segments + 1) * 3)
      for (let i = 0; i <= segments; i++) {
        const [x, y, z] = samples[i].pos
        values.set([round(x), round(rootY(y)), round(z)], i * 3)
      }
      track('translation', jointNode.hips, values, 'VEC3')
    }
    animations.push({ name, channels, samplers })
  }

  const json = {
    asset: { version: '2.0', generator: 'fox-builder' },
    scene: 0,
    scenes: [{ nodes: [jointNode.hips, parts[0].node, parts[1].node] }],
    nodes,
    meshes,
    skins,
    animations,
    accessors,
    bufferViews,
    buffers: [{ byteLength: 0 }],
  }
  const binBytes = bin.concat()
  json.buffers[0].byteLength = binBytes.byteLength
  const jsonText = new TextEncoder().encode(JSON.stringify(json))
  const jsonPad = (4 - (jsonText.byteLength % 4)) % 4
  const total = 12 + 8 + jsonText.byteLength + jsonPad + 8 + binBytes.byteLength
  const out = new Uint8Array(total)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, total, true)
  dv.setUint32(12, jsonText.byteLength + jsonPad, true)
  dv.setUint32(16, 0x4e4f534a, true)
  out.set(jsonText, 20)
  for (let i = 0; i < jsonPad; i++) out[20 + jsonText.byteLength + i] = 0x20
  const binAt = 20 + jsonText.byteLength + jsonPad
  dv.setUint32(binAt, binBytes.byteLength, true)
  dv.setUint32(binAt + 4, 0x004e4942, true)
  out.set(binBytes, binAt + 8)
  return { bytes: out, stats: { vertices: parts.map((p) => `${p.name}:${p.geo.pos.length}`).join(' '), triangles: parts.map((p) => p.geo.idx.length / 3).join('+'), bytes: total } }
}

// --- Main ---------------------------------------------------------------------

const CLIPS = makeClips()
for (const [name, clip] of Object.entries(CLIPS)) {
  clip.segments = name === 'walk' ? 16 : name === 'run' ? 14 : name === 'idle' ? 24 : name === 'sleep' ? 16 : 12
}
// Rest clip poses are defined in degrees in makeClips; keep the same convention there.

const check = process.argv.includes('--check')
if (check) {
  const geo = buildFox(COATS.red).fur
  const group = dominantGroup(geo)
  const scan = (name, ts) => {
    const lows = { FL: 9, FR: 9, HL: 9, HR: 9, body: 9 }
    const highs = { body: -9 }
    for (const t of ts) {
      const m = skinnedMinY(geo, group, CLIPS[name], t)
      for (const key of Object.keys(lows)) lows[key] = Math.min(lows[key], m[key] ?? 9)
    }
    console.log(`${name.padEnd(11)} lowest y: ` + Object.keys(lows).map((k) => `${k} ${lows[k].toFixed(3)}`).join('  '))
  }
  const loop = (n = 32) => Array.from({ length: n }, (_, i) => i / n)
  scan('idle', loop())
  scan('walk', loop())
  scan('run', loop())
  scan('lie-down', loop(16))
  scan('sleep', loop(16))
  scan('rise', loop(16))
  scan('swim', loop())
  scan('tread', loop())
  scan('tread-deep', loop())
  scan('launch', [0, 0.5, 1])
}

mkdirSync(OUT, { recursive: true })
for (const [name, palette] of Object.entries(COATS)) {
  const geo = buildFox(palette)
  const { bytes, stats } = writeGLB(geo, name)
  writeFileSync(resolve(OUT, `fox-${name}.glb`), bytes)
  console.log(`fox-${name}.glb`, JSON.stringify(stats))
}
