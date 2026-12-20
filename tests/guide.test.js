import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crop, project, guide, face, light, Stability } from '../src/analysis.js'
import { enhance } from '../src/filters.js'
import sample from '../src/coast-pose.json' with { type: 'json' }

const portrait = { points: sample, ratio: 1, mean: 140 }
test('Zoom stays in bounds for every aspect ratio', () => {
  for (const ratio of [3 / 4, 4 / 3, 1, 16 / 9, 9 / 16])
    for (const zoom of [1, 1.5, 2, 3]) {
      const box = crop(1080, 1920, ratio, zoom)
      assert.ok(
        box.x >= 0 && box.y >= 0 && box.x + box.width <= 1080.001 && box.y + box.height <= 1920.001,
      )
      assert.ok(Math.abs(box.width / box.height - ratio) < 0.001)
    }
})
test('Projection accounts for visible crop and mirrored selfie', () => {
  const box = crop(800, 600, 1)
  const p = project([{ x: 0.25, y: 0.2 }], 800, 600, box, true)[0]
  assert.ok(Math.abs(p.x - 5 / 6) < 0.001)
  assert.equal(p.y, 0.2)
})
test('Missing or dark subjects cannot trigger a shot', () => {
  assert.equal(face(undefined, 1), null)
  assert.equal(guide({ ...portrait, points: null }).score, null)
  assert.equal(guide({ ...portrait, mean: 33 }).ready, false)
  assert.equal(guide({ ...portrait, tilt: 8 }).ready, false)
})
test('Camera motion hints reverse for mirrored image', () => {
  const shifted = { ...portrait, points: sample.map((p) => ({ ...p, x: p.x + 0.15 })) }
  assert.match(guide(shifted).hint, /右移/)
  assert.match(guide({ ...shifted, mirror: true }).hint, /左移/)
})
test('Pose matching scores landmarks and ignores obscured wrists', () => {
  const original = guide({ ...portrait, reference: sample })
  assert.equal(original.score, 100)
  const revised = structuredClone(sample)
  revised[13].visibility = 0.9
  revised[14].y = 0.2
  const changed = guide({ ...portrait, reference: revised })
  assert.ok(changed.score < original.score)
  assert.match(changed.hint, /手臂/)
  revised[14].visibility = 0
  assert.equal(guide({ ...portrait, reference: revised }).score, 100)
})
test('Stable capture requires continuous measurements and resets on movement', () => {
  const timer = new Stability(),
    frame = guide(portrait)
  for (const t of [0, 500, 1000, 1500]) assert.equal(timer.check(frame, t), false)
  assert.equal(timer.check(frame, 1900), true)
  assert.equal(timer.check({ ...frame, person: { ...frame.person, x: 0.1 } }, 2100), false)
  assert.equal(timer.check(frame, 3400), false)
  assert.equal(timer.check({ ready: false }, 3650), false)
})
test('Image statistics and monochrome export operate on real pixels', () => {
  const data = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
  assert.equal(Math.round(light(data).mean), 128)
  data[0] = 0
  enhance(
    { canvas: { width: 2, height: 1 }, getImageData: () => ({ data }), putImageData: () => {} },
    { b: 1, c: 1, s: 0, t: 0 },
  )
  assert.equal(data[0], data[1])
  assert.equal(data[1], data[2])
  assert.equal(data[3], 255)
})
test('Selfie pose compares visual left to visual left', () => {
  const mirrored = structuredClone(sample)
  for (const [a, b] of [
    [2, 5],
    [11, 12],
    [13, 14],
    [15, 16],
    [23, 24],
    [25, 26],
    [27, 28],
  ]) {
    const temp = mirrored[a]
    mirrored[a] = mirrored[b]
    mirrored[b] = temp
  }
  assert.equal(guide({ ...portrait, points: mirrored, reference: sample, mirror: true }).score, 100)
})
