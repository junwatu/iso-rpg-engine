// Plain data shared by the fox loader, the asset builder and its checks (no Vite-only imports).

// `sizes.legs` scales the engine's waist height, stride length and soak depth. The fox keeps its
// authored geometry, so the loader compensates the root height with `sizes.lift`.
export const FOX_LEGS = 0.32

// Metres per second the fox walks and runs. Each cycle covers the stride its clip was drawn for,
// so the feet keep pace with the ground.
export const FOX_SPEEDS = { walk: 1.2, run: 3.8 }

export const FOX_COATS = {
  red: {
    title: 'Red',
    story: 'Red fox. Russet coat, black stockings and a white brush tip.',
    swatch: [0.82, 0.38, 0.11],
  },
  cross: {
    title: 'Cross',
    story: 'Cross fox. A darker russet with a smoky back.',
    swatch: [0.52, 0.25, 0.12],
  },
  silver: {
    title: 'Silver',
    story: 'Silver fox. Charcoal coat with silver guard hairs.',
    swatch: [0.36, 0.36, 0.4],
  },
}

// `seconds` is the clip length, `speed` the metres per cycle divided by (legs * seconds).
const stride = (metres, seconds) => metres / (FOX_LEGS * seconds)

export const FOX_MOTIONS = {
  idle: { seconds: 4.0, speed: 0 },
  walk: { seconds: 0.52, speed: stride(0.62, 0.52) },
  run: { seconds: 0.42, speed: stride(1.6, 0.42) },
  'lie-down': { seconds: 1.3, speed: 0 },
  sleep: { seconds: 4.0, speed: 0 },
  rise: { seconds: 1.1, speed: 0 },
  launch: { seconds: 0.5, speed: 0 },
  swim: { seconds: 0.9, speed: 0 },
  tread: { seconds: 1.3, speed: 0 },
  'tread-deep': { seconds: 1.3, speed: 0 },
}

// How close the creation screen stands to the fox. The fox is about half a metre tall, so these
// are roughly half the distances used for a person. `finest` is the engine's sharpness limit.
export const FOX_FRAME = {
  whole: { metres: 2.8, height: 0.38 },
  face: { metres: 1.9, height: 0.46 },
  finest: 420,
}
