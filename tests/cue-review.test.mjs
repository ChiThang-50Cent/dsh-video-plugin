import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { computeVisualCues } from '../scripts/lib/visual-cues.mjs'
import { resolveVisualStyle } from '../scripts/lib/render/theme.mjs'
import { sceneKey } from '../scripts/render-episode.mjs'
import { previewCues } from '../scripts/preview-cues.mjs'
import { changedScenes, rowFails, validateCueReview } from '../scripts/lib/cue-review.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-review-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const write = (name, value) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); return file }
  const narration = 'hello', audio = 'audio bytes', nh = hash(narration)
  write('production.json', { mode: 'narrated' })
  write('narration.md', narration)
  write('audio/a.wav', audio)
  write('audio/segments.json', { narrationSha256: nh, segments: [{ id: 'seg', audio: 'audio/a.wav', spokenText: 'hello world' }] })
  write('audio/manifest.json', { narrationSha256: nh, chunks: [{ id: 'seg', segmentId: 'seg', path: 'audio/a.wav', durationSec: 1, sha256: hash(audio), spokenTextSha256: hash('hello world') }] })
  const cue = { id: 'cue', segmentId: 'seg', expectedVisual: 'A red circle', anchor: { kind: 'start' } }
  const scene = { id: 'scene', source: 'scene.mjs', narrationSegments: ['seg'] }
  write('storyboard.json', { scenes: [{ ...scene, cues: [cue] }] })
  const timed = { ...scene, startSec: 0, durationSec: 2 }
  write('timeline.json', { fps: 30, narrationSha256: nh, audio: { segments: [{ id: 'seg', startSec: 0 }] }, scenes: [timed] })
  const source = write('scene.mjs', 'export default 1')
  const cues = computeVisualCues(root); write('visual-cues.json', cues)
  const master = write('exports/master.mp4', 'master bytes')
  const settings = { engine: 'cpu', encoder: 'libx264', bodyFont: null, styleSha256: resolveVisualStyle({ episodeRoot: root }).sha256 }
  const key = sceneKey({ ...timed, file: source }, root, { ...settings, cues: cues.scenes[0].cues })
  write('exports/master.mp4.render.json', { schemaVersion: 1, output: master, outputSha256: hash('master bytes'), cuesInputSha256: cues.inputSha256, renderSettings: settings, scenes: [{ id: scene.id, cacheKey: key.key, cacheable: key.cacheable }] })
  const clip = 'clip bytes'; write('review/cues/clip.mp4', clip)
  const clipRow = { sceneId: 'scene', cueId: 'cue', clipStartSec: 0, clipEndSec: 1, clipPath: 'review/cues/clip.mp4', clipSha256: hash(clip), frameTimesSec: [0, 0.2, 0.5, 1] }
  const manifest = { schemaVersion: 1, masterSha256: hash('master bytes'), cuesInputSha256: cues.inputSha256, rows: [clipRow] }
  const manifestFile = write('review/cues/clips.json', manifest)
  const report = { schemaVersion: 1, status: 'PASS', masterSha256: manifest.masterSha256, cuesInputSha256: cues.inputSha256, clipManifest: 'review/cues/clips.json', clipManifestSha256: hash(fs.readFileSync(manifestFile)), rows: [{ ...clipRow, sceneCacheKey: key.key, segmentId: 'seg', phrase: '', expectedVisual: cue.expectedVisual, cueAbsoluteSec: 0, status: 'PASS', reviewer: 'Reviewer', observedVisual: 'A circle appears in red at the center', timingObservation: 'circle appears with the opening words', observedAtSec: 0.2, visual: { hero: 'pass', narrationText: 'pass', legible: 'pass', onStyle: 'pass', note: 'Red disk is clear on a light pane' } }] }
  const save = () => write('qa/cue-review.json', report)
  save()
  return { root, master, write, report, save }
}
test('cue review requires exact evidence and coverage', t => {
  const f = fixture(t); const validate = () => validateCueReview(f.root, f.master)
  assert.equal(validate().ok, true)
  f.report.rows[0].skippedBy = ['other-reviewer']; f.save(); assert.equal(validate().ok, true)
  f.report.rows[0].observedVisual = 'A red circle'; f.save(); assert.equal(validate().ok, false)
  f.report.rows[0].observedVisual = 'Circle visible in the center'; f.report.rows[0].timingObservation = ' '; f.save(); assert.equal(validate().ok, false)
  f.report.rows[0].timingObservation = 'circle appears with the word'; f.report.rows[0].observedAtSec = 0.3; f.save(); assert.match(validate().errors.join('\n'), /contact-sheet frame times/)
  f.report.rows[0].observedAtSec = 1; f.save(); assert.match(validate().errors.join('\n'), /first readable 1\.00 s after its cue/)
  f.report.rows[0].observedAtSec = 0.2; f.report.rows.push({ ...f.report.rows[0] }); f.save(); assert.equal(validate().ok, false)
  f.report.rows = []; f.save(); assert.equal(validate().ok, false)
  f.report.rows = [{ sceneId: 'other', cueId: 'unknown' }]; f.save(); assert.equal(validate().ok, false)
})

test('visual verdicts are required and each failure rejects the review', t => {
  const f = fixture(t)
  const row = f.report.rows[0]
  const visual = { ...row.visual }
  assert.equal(rowFails(row), false)
  assert.equal(validateCueReview(f.root, f.master).ok, true)
  delete row.visual
  f.save()
  assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /requires visual/)
  for (const field of ['hero', 'narrationText', 'legible', 'onStyle']) {
    row.visual = { ...visual, [field]: 'fail' }
    f.save()
    assert.equal(rowFails(row), true)
    assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /unresolved cue finding/)
    row.visual[field] = 'PASS'
    f.save()
    assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /requires visual/)
  }
  row.visual = { ...visual, note: '  ' }
  f.save()
  assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /requires visual/)
  assert.equal(rowFails({ status: 'FAIL' }), true)
  assert.equal(rowFails({ status: 'PENDING' }), false)
})
test('candidate, source, cues and generated clips are bound to review', async t => {
  for (const [name, file, content] of [['master', 'exports/master.mp4', 'changed'], ['source', 'scene.mjs', 'export default 2'], ['audio', 'audio/a.wav', 'changed'], ['cue document', 'visual-cues.json', '{}'], ['clip', 'review/cues/clip.mp4', 'changed'], ['manifest', 'review/cues/clips.json', '{}']]) {
    await t.test(name, t => { const f = fixture(t); f.write(file, content); assert.equal(validateCueReview(f.root, f.master).ok, false) })
  }
})

test('changed scenes are detected against the render receipt', t => {
  const f = fixture(t)
  assert.deepEqual([...changedScenes(f.root, f.master)], [])
  f.write('scene.mjs', 'export default 2')
  assert.deepEqual([...changedScenes(f.root, f.master)], ['scene'])
})

test('uncacheable dynamic imports cannot certify freshness', t => {
  const f = fixture(t)
  f.write('scene.mjs', 'export default import(someVariable)')
  const result = validateCueReview(f.root, f.master)
  assert.equal(result.ok, false)
  assert.match(result.errors.join('\n'), /unresolvable imports/)
})

test('rejects producer and repeated scripted observations', t => {
  const f = fixture(t)
  const row = { ...f.report.rows[0], reviewer: 'producer', observedAtSec: 0.5, observedVisual: 'In scene scene: A red circle', timingObservation: 'The cue matches.' }
  f.report.rows = Array.from({ length: 4 }, () => ({ ...row }))
  f.save()
  const errors = validateCueReview(f.root, f.master).errors.join('\n')
  for (const pattern of [/independent reviewer or a current author disposition/, /observedVisual.*templated/, /timingObservation.*templated/, /visual notes.*templated/, /visual observation repeats/]) assert.match(errors, pattern)
})

test('cue previews generate bounded contact sheets for real clips', t => {
  const f = fixture(t)
  const shiftedTimeline = JSON.parse(fs.readFileSync(path.join(f.root, 'timeline.json')))
  shiftedTimeline.audio.segments[0].startSec = 0
  f.write('timeline.json', shiftedTimeline)
  const shiftedCues = computeVisualCues(f.root)
  f.write('visual-cues.json', shiftedCues)
  const generated = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=180x320:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-y', f.master], { encoding: 'utf8' })
  assert.equal(generated.status, 0, generated.stderr)
  const receiptFile = path.join(f.root, 'exports/master.mp4.render.json')
  const receipt = JSON.parse(fs.readFileSync(receiptFile))
  receipt.cuesInputSha256 = shiftedCues.inputSha256
  receipt.scenes[0].cacheKey = sceneKey({ ...shiftedTimeline.scenes[0], file: path.join(f.root, 'scene.mjs') }, f.root, { ...receipt.renderSettings, cues: shiftedCues.scenes[0].cues }).key
  receipt.outputSha256 = hash(fs.readFileSync(f.master))
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  fs.unlinkSync(path.join(f.root, 'qa/cue-review.json'))
  const result = previewCues(f.root, 'exports/master.mp4')
  const report = JSON.parse(fs.readFileSync(result.report))
  const manifest = JSON.parse(fs.readFileSync(path.join(f.root, report.clipManifest)))
  const row = manifest.rows[0]
  assert.deepEqual(report.rows[0].visual, { hero: '', narrationText: '', legible: '', onStyle: '', note: '' })
  assert.equal(report.round, 1)
  assert.deepEqual(row.frameTimesSec, [0, 0, 0.4, 0.8, 0.9, 1.2, 1.6, 1.8])
  assert.equal(row.spanEndSec, 1.8)
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', path.join(f.root, row.contactSheetPath)], { encoding: 'utf8' })
  assert.equal(probe.status, 0, probe.stderr)
  assert.deepEqual([JSON.parse(probe.stdout).streams[0].width, JSON.parse(probe.stdout).streams[0].height], [1800, 1600])
  assert.match(fs.readFileSync(result.cueSheet, 'utf8'), /Contact sheet/)
  const reviewed = report.rows[0]
  Object.assign(reviewed, { status: 'PASS', reviewer: { kind: 'subagent', id: 'cue-review-1-r1' }, observedVisual: 'blue disk', timingObservation: 'visible immediately', observedAtSec: 0, visual: { hero: 'pass', narrationText: 'pass', legible: 'pass', onStyle: 'pass', note: 'clear disk' } })
  report.status = 'PASS'
  fs.writeFileSync(result.report, JSON.stringify(report))
  fs.appendFileSync(f.master, Buffer.from([0]))
  receipt.outputSha256 = hash(fs.readFileSync(f.master))
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  const second = previewCues(f.root, 'exports/master.mp4')
  const carried = JSON.parse(fs.readFileSync(second.report))
  assert.equal(carried.round, 2)
  assert.equal(carried.rows[0].clipPath, row.clipPath)
  assert.equal(carried.rows[0].contactSheetPath, row.contactSheetPath)
  assert.equal(fs.existsSync(path.join(path.dirname(second.cueSheet), 'cue-0001.mp4')), false)
  assert.equal(carried.rows[0].status, 'PASS')
  assert.equal(carried.rows[0].shard, undefined)
  assert.equal(carried.rows[0].carriedFrom.masterSha256, report.masterSha256)
  assert.equal(validateCueReview(f.root, f.master).ok, true)
  const archive = path.join(f.root, 'review/cue-review-history', `${report.masterSha256.slice(0, 12)}.json`)
  const original = fs.readFileSync(archive)
  const oldArchive = JSON.parse(original)
  oldArchive.rows[0].visual.note = 'forged'
  fs.writeFileSync(archive, JSON.stringify(oldArchive))
  assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /archived verdict differs/)
  oldArchive.rows[0].visual.note = reviewed.visual.note
  oldArchive.rows[0].sceneCacheKey = 'forged'
  fs.writeFileSync(archive, JSON.stringify(oldArchive))
  assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /archived verdict differs/)
  fs.unlinkSync(archive)
  assert.match(validateCueReview(f.root, f.master).errors.join('\n'), /carried review/)
  fs.writeFileSync(archive, original)
  fs.writeFileSync(second.report, JSON.stringify(report))
  assert.throws(() => previewCues(f.root, 'exports/master.mp4'), /archive already exists/)
  assert.deepEqual(fs.readFileSync(archive), original)
  fs.writeFileSync(second.report, JSON.stringify(carried))
  fs.unlinkSync(path.join(f.root, row.clipPath))
  fs.appendFileSync(f.master, Buffer.from([1]))
  receipt.outputSha256 = hash(fs.readFileSync(f.master))
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  const third = JSON.parse(fs.readFileSync(previewCues(f.root, 'exports/master.mp4').report))
  // The round follows the master checkpoint: two completed reviews leave no third round.
  assert.equal(third.round, 2)
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.root, 'qa/checkpoints/master.json'))).rounds.length, 2)
  assert.notEqual(third.rows[0].clipPath, row.clipPath)
  assert.equal(third.rows[0].status, 'PENDING')
  assert.equal(third.rows[0].shard, 1)
  // A storyboard edit that changes no pixels re-renders to the same master with new cue inputs; a new preview carries the verdicts.
  Object.assign(third.rows[0], { status: 'PASS', reviewer: { kind: 'subagent', id: 'cue-review-1-r2' }, observedVisual: 'blue disk', timingObservation: 'visible immediately', observedAtSec: third.rows[0].frameTimesSec[1], visual: reviewed.visual })
  fs.writeFileSync(path.join(f.root, 'qa/cue-review.json'), JSON.stringify({ ...third, status: 'PASS', cuesInputSha256: 'f'.repeat(64) }))
  const rebound = JSON.parse(fs.readFileSync(previewCues(f.root, 'exports/master.mp4').report))
  assert.equal(rebound.status, 'PASS')
  assert.equal(rebound.rows[0].carriedFrom.archive, `review/cue-review-history/${third.masterSha256.slice(0, 12)}.json`)
  assert.equal(validateCueReview(f.root, f.master).ok, true)
  assert.throws(() => previewCues(f.root, 'exports/master.mp4'), /same master and visual cues/)
})

test('cue near the master end uses eight chronological frames', t => {
  const f = fixture(t)
  const timeline = JSON.parse(fs.readFileSync(path.join(f.root, 'timeline.json')))
  timeline.audio.segments[0].startSec = 1
  f.write('timeline.json', timeline)
  const storyboard = JSON.parse(fs.readFileSync(path.join(f.root, 'storyboard.json')))
  storyboard.scenes[0].cues[0].anchor = { kind: 'manual', timeSec: 0.7, by: 'editor', note: 'near end' }
  f.write('storyboard.json', storyboard)
  const cues = computeVisualCues(f.root)
  f.write('visual-cues.json', cues)
  const generated = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-y', f.master], { encoding: 'utf8' })
  assert.equal(generated.status, 0, generated.stderr)
  const receiptFile = path.join(f.root, 'exports/master.mp4.render.json')
  const receipt = JSON.parse(fs.readFileSync(receiptFile))
  receipt.cuesInputSha256 = cues.inputSha256
  receipt.scenes[0].cacheKey = sceneKey({ ...timeline.scenes[0], file: path.join(f.root, 'scene.mjs') }, f.root, { ...receipt.renderSettings, cues: cues.scenes[0].cues }).key
  receipt.outputSha256 = hash(fs.readFileSync(f.master))
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  fs.unlinkSync(path.join(f.root, 'qa/cue-review.json'))
  const result = previewCues(f.root, 'exports/master.mp4')
  const row = JSON.parse(fs.readFileSync(result.report)).rows[0]
  assert.deepEqual(row.frameTimesSec, [1.2, 1.7, 1.767, 1.8, 1.967, 1.967, 1.967, 1.967])
  assert.equal(row.spanEndSec, 1.8)
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', path.join(f.root, row.contactSheetPath)], { encoding: 'utf8' })
  assert.equal(probe.status, 0, probe.stderr)
  assert.deepEqual([JSON.parse(probe.stdout).streams[0].width, JSON.parse(probe.stdout).streams[0].height], [1600, 1800])
})

test('mid-scene cue spans to the next cue less 0.2 seconds', t => {
  const f = fixture(t)
  const storyboard = JSON.parse(fs.readFileSync(path.join(f.root, 'storyboard.json')))
  storyboard.scenes[0].cues.push({ id: 'next', segmentId: 'seg', expectedVisual: 'A blue square', anchor: { kind: 'manual', timeSec: 0.8, by: 'editor', note: 'next idea' } })
  f.write('storyboard.json', storyboard)
  const cues = computeVisualCues(f.root)
  f.write('visual-cues.json', cues)
  const generated = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-y', f.master], { encoding: 'utf8' })
  assert.equal(generated.status, 0, generated.stderr)
  const receiptFile = path.join(f.root, 'exports/master.mp4.render.json')
  const receipt = JSON.parse(fs.readFileSync(receiptFile))
  const timeline = JSON.parse(fs.readFileSync(path.join(f.root, 'timeline.json')))
  receipt.cuesInputSha256 = cues.inputSha256
  receipt.scenes[0].cacheKey = sceneKey({ ...timeline.scenes[0], file: path.join(f.root, 'scene.mjs') }, f.root, { ...receipt.renderSettings, cues: cues.scenes[0].cues }).key
  receipt.outputSha256 = hash(fs.readFileSync(f.master))
  fs.writeFileSync(receiptFile, JSON.stringify(receipt))
  fs.unlinkSync(path.join(f.root, 'qa/cue-review.json'))
  const rows = JSON.parse(fs.readFileSync(previewCues(f.root, 'exports/master.mp4').report)).rows
  assert.ok(Math.abs(rows[0].spanEndSec - 0.6) < 1e-9)
  assert.deepEqual(rows[0].frameTimesSec, [0, 0, 0.3, 0.4, 0.6, 0.8, 1.2, 1.6])
  assert.equal(rows[1].spanEndSec, 1.8)
  assert.deepEqual(rows[1].frameTimesSec, [0.3, 0.8, 1.2, 1.3, 1.6, 1.8, 1.967, 1.967])
})
