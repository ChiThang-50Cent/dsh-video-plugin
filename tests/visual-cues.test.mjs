import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { computeVisualCues, loadVisualCues } from '../scripts/lib/visual-cues.mjs'
import { buildCues } from '../scripts/build-cues.mjs'

const sha = (x) => createHash('sha256').update(x).digest('hex')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-cues-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'audio'))
  const write = (name, value) => fs.writeFileSync(path.join(root, name), typeof value === 'string' ? value : JSON.stringify(value))
  const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name)))
  const text = 'Xin chào, Việt Nam. Xin chào!'
  const audio = 'audio bytes', narration = 'approved narration'
  const cue = { id: 'greeting', segmentId: 'seg-1', expectedVisual: 'Map', anchor: { kind: 'phrase', text: 'xin chào' } }
  write('narration.md', narration); write('audio/one.wav', audio)
  write('audio/segments.json', { narrationSha256: sha(narration), segments: [{ id: 'seg-1', audio: 'audio/one.wav', spokenText: text }] })
  write('audio/manifest.json', { narrationSha256: sha(narration), chunks: [{ id: 'seg-1', segmentId: 'seg-1', path: 'audio/one.wav', sha256: sha(audio), spokenTextSha256: sha(text), durationSec: 2 }] })
  write('storyboard.json', { scenes: [{ id: 's1', source: 'scenes/s1.mjs', narrationSegments: ['seg-1'], cues: [cue] }] })
  write('timeline.json', { narrationSha256: sha(narration), fps: 30, audio: { segments: [{ id: 'seg-1', startSec: 0 }] }, scenes: [{ id: 's1', source: 'scenes/s1.mjs', startSec: 0, durationSec: 3, narrationSegments: ['seg-1'] }] })
  write('audio/word-timings.json', { schemaVersion: 1, segments: [{ id: 'seg-1', audioSha256: sha(audio), spokenTextSha256: sha(text), source: 'test', words: ['Xin', 'chào,', 'Việt', 'Nam.', 'Xin', 'chào!'].map((text, i) => ({ text, startSec: i * 0.2, endSec: i * 0.2 + 0.1 })) }] })
  return { root, write, read }
}

test('coverage and repeated phrase selection are required', (t) => {
  const f = fixture(t), story = f.read('storyboard.json')
  assert.throws(() => computeVisualCues(f.root), /ambiguous/)
  story.scenes[0].cues[0].anchor.occurrence = 2
  f.write('storyboard.json', story)
  assert.equal(computeVisualCues(f.root).scenes[0].cues[0].timeSec, 0.8)
  story.scenes[0].cues = []
  f.write('storyboard.json', story)
  assert.throws(() => computeVisualCues(f.root), /coverage/)
})

test('Unicode normalization, approved phrase and stale word timings', (t) => {
  const f = fixture(t), story = f.read('storyboard.json')
  story.scenes[0].cues[0].anchor.text = 'Việt NAM'
  f.write('storyboard.json', story)
  assert.equal(computeVisualCues(f.root).scenes[0].cues[0].timeSec, 0.4)
  buildCues(f.root); assert.deepEqual(loadVisualCues(f.root), computeVisualCues(f.root))
  const segments = f.read('audio/segments.json'); segments.segments[0].spokenText += ' khác'; f.write('audio/segments.json', segments)
  assert.throws(() => computeVisualCues(f.root), /spoken text changed/)
  f.write('audio/one.wav', 'changed bytes')
  assert.throws(() => computeVisualCues(f.root), /audio hash mismatch/)
})

test('rejects invalid timestamp ordering, bounds, and multiword chunks', (t) => {
  const f = fixture(t), story = f.read('storyboard.json'), timing = f.read('audio/word-timings.json')
  story.scenes[0].cues[0].anchor.occurrence = 1; f.write('storyboard.json', story)
  for (const bad of [{ text: 'two words', startSec: 0, endSec: 0.1 }, { text: 'x', startSec: 0, endSec: 3 }, { text: 'x', startSec: 1, endSec: 0.1 }]) {
    const changed = structuredClone(timing); changed.segments[0].words[0] = bad; f.write('audio/word-timings.json', changed)
    assert.throws(() => computeVisualCues(f.root), /timestamp/)
  }
})

test('only a rounded scene-opening segment may precede its scene', (t) => {
  const f = fixture(t), story = f.read('storyboard.json'), timeline = f.read('timeline.json'), manifest = f.read('audio/manifest.json'), segments = f.read('audio/segments.json')
  f.write('audio/two.wav', 'two')
  segments.segments.push({ id: 'seg-2', audio: 'audio/two.wav', text: 'hello' }); f.write('audio/segments.json', segments)
  manifest.chunks.push({ id: 'seg-2', segmentId: 'seg-2', path: 'audio/two.wav', sha256: sha('two'), spokenTextSha256: sha('hello'), durationSec: 1 }); f.write('audio/manifest.json', manifest)
  story.scenes[0].cues[0].anchor = { kind: 'start' }
  story.scenes.push({ id: 's2', source: 'scenes/s2.mjs', narrationSegments: ['seg-2'], cues: [{ id: 'start', segmentId: 'seg-2', expectedVisual: 'Title', anchor: { kind: 'start' } }] }); f.write('storyboard.json', story)
  timeline.scenes[0].durationSec = 3; timeline.scenes.push({ id: 's2', source: 'scenes/s2.mjs', startSec: 3, durationSec: 2, narrationSegments: ['seg-2'] }); timeline.audio.segments.push({ id: 'seg-2', startSec: 2.99 }); f.write('timeline.json', timeline)
  assert.equal(computeVisualCues(f.root).scenes[1].cues[0].timeSec, 0)
  timeline.audio.segments[1].startSec = 2.9; f.write('timeline.json', timeline)
  assert.throws(() => computeVisualCues(f.root), /outside scene/)
})
