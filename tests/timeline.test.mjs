import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildTimeline } from '../scripts/build-timeline.mjs'

function episode(t, scenes, chunks) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timeline-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'audio'))
  fs.writeFileSync(path.join(root, 'storyboard.json'), JSON.stringify({ schemaVersion: 1, scenes: scenes.map(([id, segments, pauseAfter]) => ({ id, source: `scenes/${id}.mjs`, narrationSegments: segments, ...(pauseAfter ? { pauseAfter } : {}) })) }))
  fs.writeFileSync(path.join(root, 'audio', 'manifest.json'), JSON.stringify({ schemaVersion: 1, chunks: chunks.map(([id, durationSec]) => ({ id, segmentId: id, path: `audio/${id}.wav`, durationSec })) }))
  return root
}

test('timeline scenes are frame-aligned, contiguous, hold through the pause before the next scene and end past the audio by the tail', (t) => {
  const root = episode(t, [['s01-open', ['seg-001', 'seg-002']], ['s02-close', ['seg-003']]], [['seg-001', 1.01], ['seg-002', 2.345], ['seg-003', 3.333]])
  const timeline = buildTimeline(root, { fps: 30, tail: 0.5, gap: 0.4, sceneGap: 1 })
  let end = 0
  for (const scene of timeline.scenes) {
    assert.ok(Math.abs(scene.startSec - end) < 1e-6, `${scene.id} starts at ${scene.startSec}, previous ends at ${end}`)
    assert.ok(Number.isInteger(Math.round(scene.durationSec * 30)) && Math.abs(scene.durationSec * 30 - Math.round(scene.durationSec * 30)) < 1e-6)
    end = scene.startSec + scene.durationSec
  }
  assert.ok(Math.abs(end - timeline.durationSec) < 1e-6)
  assert.deepEqual(timeline.audio.segments, [{ id: 'seg-001', startSec: 0 }, { id: 'seg-002', startSec: 1.41 }, { id: 'seg-003', startSec: 4.755 }])
  assert.deepEqual(timeline.scenes[0].keyframes, [1.41])
  assert.equal(timeline.scenes[1].startSec, Math.round(4.755 * 30) / 30)
  assert.equal(timeline.durationSec, Math.ceil((4.755 + 3.333 + 0.5) * 30) / 30)
})

test('a scene pauseAfter overrides the pause after its own segment only', (t) => {
  const root = episode(t, [['s01-open', ['seg-001', 'seg-002'], { 'seg-001': 1.5 }], ['s02-close', ['seg-003']]], [['seg-001', 1], ['seg-002', 1], ['seg-003', 1]])
  assert.deepEqual(buildTimeline(root, { gap: 0.4, sceneGap: 0.8 }).audio.segments.map((item) => item.startSec), [0, 2.5, 4.3])
  const foreign = episode(t, [['s01-open', ['seg-001'], { 'seg-002': 1 }], ['s02-close', ['seg-002']]], [['seg-001', 1], ['seg-002', 1]])
  assert.throws(() => buildTimeline(foreign), /pauseAfter names seg-002/)
})

test('series pacing sets the default gaps; the episode and the flags override it', (t) => {
  const series = fs.mkdtempSync(path.join(os.tmpdir(), 'series-'))
  t.after(() => fs.rmSync(series, { recursive: true, force: true }))
  fs.writeFileSync(path.join(series, 'project.json'), JSON.stringify({ schemaVersion: 1, pacing: { gapSec: 0.6, sceneGapSec: 1.2 } }))
  const root = path.join(series, 'episodes', 'ep-001')
  fs.mkdirSync(root, { recursive: true })
  fs.cpSync(episode(t, [['s01-open', ['seg-001', 'seg-002']], ['s02-close', ['seg-003']]], [['seg-001', 1], ['seg-002', 1], ['seg-003', 1]]), root, { recursive: true })
  const starts = (options) => buildTimeline(root, options).audio.segments.map((item) => item.startSec)
  assert.deepEqual(starts(), [0, 1.6, 3.8])
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ pacing: { sceneGapSec: 2 } }))
  assert.deepEqual(starts(), [0, 1.6, 4.6])
  assert.deepEqual(starts({ gap: 0.4 }), [0, 1.4, 4.4])
})

test('timeline rejects segments out of manifest order or left without a scene', (t) => {
  const swapped = episode(t, [['s01-open', ['seg-002', 'seg-001']]], [['seg-001', 1], ['seg-002', 1]])
  assert.throws(() => buildTimeline(swapped), /uses seg-002 where the audio manifest plays seg-001/)
  const orphan = episode(t, [['s01-open', ['seg-001']]], [['seg-001', 1], ['seg-002', 1]])
  assert.throws(() => buildTimeline(orphan), /seg-002 belong to no storyboard scene/)
})
