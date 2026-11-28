import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { validateEpisode } from '../scripts/validate-episode.mjs'
import { qaMedia } from '../scripts/qa-media.mjs'
import { writeApproval } from '../scripts/lib/approval.mjs'
import { writeStoryboardApproval } from '../scripts/lib/storyboard-approval.mjs'
import { createEpisode } from '../scripts/new-episode.mjs'
import { makeEpisode, makeSegments, writeSegmentManifest, writeFixtureStyle } from './helpers/episode-fixtures.mjs'
import { resolveVisualStyle } from '../scripts/lib/render/theme.mjs'
import { loadVoicePackage } from '../scripts/lib/voice.mjs'
import { writeCueReviewFixture } from './helpers/cue-review-fixture.mjs'
import { measureMasterStreams } from '../scripts/lib/render/report.mjs'
import { renderEpisode, sceneKey } from '../scripts/render-episode.mjs'
import { computeVisualCues } from '../scripts/lib/visual-cues.mjs'
import { recordGate } from '../scripts/lib/agent-gates.mjs'

function sceneSource(id, durationSec, draw = '') {
  return `export const meta = ${JSON.stringify({ id, durationSec, width: 320, height: 180, fps: 30 })}\nexport function draw(ctx, t, api) { ${draw} }\n`
}

function bindReceipt(master) {
  const file = `${master}.render.json`
  const receipt = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {}
  receipt.outputSha256 = createHash('sha256').update(fs.readFileSync(master)).digest('hex')
  receipt.streamHashes = measureMasterStreams(master)
  fs.writeFileSync(file, JSON.stringify(receipt))
}

function prepareCueFixture(root, master) {
  const storyPath = path.join(root, 'storyboard.json')
  const story = JSON.parse(fs.readFileSync(storyPath))
  for (const scene of story.scenes) {
    scene.hero = 'a window and a beam of light'
    scene.composition = 'full-frame diagram'
    scene.visualSpec = 'A window appears as a beam of light moves across the room.'
  }
  fs.writeFileSync(storyPath, JSON.stringify(story))
  writeCueReviewFixture(root, master)
  const timeline = JSON.parse(fs.readFileSync(path.join(root, 'timeline.json')))
  const cues = computeVisualCues(root)
  const receiptPath = `${master}.render.json`
  const receipt = JSON.parse(fs.readFileSync(receiptPath))
  for (const [i, timed] of timeline.scenes.entries()) {
    const cue = cues.scenes[i].cues[0]
    fs.writeFileSync(path.join(root, timed.source), sceneSource(timed.id, timed.durationSec, `if (t >= api.cue(${JSON.stringify(cue.id)})) api.text('Morning', 20, 80, { size: 30 })`))
    const key = sceneKey({ ...timed, file: path.join(root, timed.source) }, root, { ...receipt.renderSettings, cues: cues.scenes[i].cues })
    receipt.scenes[i] = { id: timed.id, cacheKey: key.key, cacheable: key.cacheable }
  }
  fs.writeFileSync(receiptPath, JSON.stringify(receipt))
  const reviewPath = path.join(root, 'qa/cue-review.json')
  const review = JSON.parse(fs.readFileSync(reviewPath))
  for (const row of review.rows) row.sceneCacheKey = receipt.scenes.find(scene => scene.id === row.sceneId).cacheKey
  fs.writeFileSync(reviewPath, JSON.stringify(review))
  bindReceipt(master)
  const masterSha256 = createHash('sha256').update(fs.readFileSync(master)).digest('hex')
  fs.writeFileSync(path.join(root, 'qa/master-speech.json'), JSON.stringify({ schemaVersion: 1, masterSha256, status: 'PASS', segments: [{ id: timeline.audio.segments[0].id, status: 'PASS', problems: [] }] }))
  fs.mkdirSync(path.join(root, 'qa/checkpoints'), { recursive: true })
  fs.writeFileSync(path.join(root, 'qa/checkpoints/master.json'), JSON.stringify({ schemaVersion: 1, rounds: [{ hash: masterSha256, reviewers: { master: { findings: [], passing: true } } }] }))
  writeApproval(root, 'fixture-user')
  writeStoryboardApproval(root, 'fixture-user')
  recordGate(root, { gate: 'student', reviewer: 'fixture', status: 'pass', retelling: 'A worked example in words', sections: JSON.parse(fs.readFileSync(path.join(root, 'throughline-map.json'))).sections.map(s => ({ sectionId: s.sectionId, followed: 'yes' })) })
  recordGate(root, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
}

const DEFAULT_STYLE_SHA = resolveVisualStyle().sha256

function tempRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-release-'))
  writeFixtureStyle(dir)
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

function makeSilentMaster(dir) {
  if (spawnSync('ffprobe', ['-version']).status !== 0) return false
  const result = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=1',
    '-r', '30', '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p',
    path.join(dir, 'master.mp4'),
  ], { encoding: 'utf8' })
  return result.status === 0 && fs.existsSync(path.join(dir, 'master.mp4'))
}

function writeSilentRelease(root, { masterFile } = {}) {
  fs.mkdirSync(path.join(root, 'exports'), { recursive: true })
  fs.mkdirSync(path.join(root, 'audio'), { recursive: true })
  if (masterFile !== undefined) fs.copyFileSync(masterFile, path.join(root, 'exports', 'master.mp4'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ schemaVersion: 1, mode: 'silent', voiceOver: false }))
  fs.writeFileSync(path.join(root, 'storyboard.json'), JSON.stringify({
    schemaVersion: 1,
    scenes: [{ id: 's01-title', reuseClass: 'C', beat: 'title', templateId: 'title-v1', durationSec: 1, assets: [], hero: 'a window', composition: 'close-up object', visualSpec: 'A window opens and lets a beam of light cross the room.' }],
  }))
  writeStoryboardApproval(root, 'fixture-user')
  recordGate(root, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  fs.writeFileSync(path.join(root, 'timeline.json'), JSON.stringify({
    schemaVersion: 1, durationSec: 1, scenes: [{ id: 's01-title', source: 'scenes/s01-title.mjs', startSec: 0, durationSec: 1, keyframes: [0, 0.5, 0.9] }],
  }))
  fs.mkdirSync(path.join(root, 'scenes'), { recursive: true })
  fs.writeFileSync(path.join(root, 'scenes', 's01-title.mjs'), sceneSource('s01-title', 1))
  if (masterFile !== undefined) {
    const master = path.join(root, 'exports', 'master.mp4')
    const renderSettings = { engine: 'cpu', encoder: 'libx264', bodyFont: null, styleSha256: DEFAULT_STYLE_SHA }
    const scene = { id: 's01-title', source: 'scenes/s01-title.mjs', startSec: 0, durationSec: 1, file: path.join(root, 'scenes', 's01-title.mjs') }
    const key = sceneKey(scene, root, renderSettings)
    fs.writeFileSync(`${master}.render.json`, JSON.stringify({ schemaVersion: 1, output: master, cuesInputSha256: null, renderSettings, scenes: [{ id: scene.id, cacheKey: key.key, cacheable: key.cacheable }] }))
    bindReceipt(master)
  }
  fs.writeFileSync(path.join(root, 'audio', 'manifest.json'), JSON.stringify({ schemaVersion: 1, engine: null, chunks: [] }))
}

test('release rejects narration over the duration cap', async t => {
  const narration = fs.readFileSync('tests/fixtures/narration-negative.md', 'utf8')
  const { dir } = makeEpisode(t, { narration, production: { targetDurationSec: 300 } })
  fs.writeFileSync(path.join(dir, 'audio/manifest.json'), JSON.stringify({ chunks: [{ durationSec: 1200, pauseSec: 1 }] }))
  const result = await validateEpisode(dir, { release: true })
  assert.equal(result.ok, false)
  assert.match(result.release.errors.join('\n'), /narration is 1201\.0s, over the 1200s limit; cut to fit/)
})

test('a fresh episode is lint-clean but release INCOMPLETE, never PASS', async (t) => {
  const root = tempRoot(t)
  const created = createEpisode({ series: 'fresh-series', episode: 'ep-001', dataRoot: root, codeRoot: path.resolve(import.meta.dirname, '..') })
  const lint = await validateEpisode(created.episodeDir)
  assert.equal(lint.lint.ok, true, lint.lint.errors.join('\n'))
  assert.equal(lint.release.checked, false)
  assert.equal(lint.release.status, 'NOT_CHECKED')

  const release = await validateEpisode(created.episodeDir, { release: true })
  assert.equal(release.release.status, 'INCOMPLETE')
  assert.equal(release.ok, false)
  assert.notEqual(release.release.status, 'PASS')
  assert.ok(release.release.missing.some((item) => /master/.test(item)))
  assert.ok(release.release.missing.some((item) => /no scenes/.test(item)))
})

test('release requires a current style check and human approval unless autonomous', async t => {
  const { dir } = makeEpisode(t, { narration: '# Fixture\n\nFixture narration.', mode: 'silent', production: { approval: 'supervised' } })
  const style = resolveVisualStyle({ episodeRoot: dir }).dir
  const check = path.join(style, 'check.json')
  const approval = path.join(style, 'approval.json')
  const checked = fs.readFileSync(check)
  fs.unlinkSync(check)
  let result = await validateEpisode(dir, { release: true })
  assert.ok(result.errors.some(error => /check-visual-style/.test(error)))
  fs.writeFileSync(check, checked)
  fs.unlinkSync(approval)
  result = await validateEpisode(dir, { release: true })
  assert.ok(result.errors.some(error => /preview-visual-style/.test(error)))
  const production = JSON.parse(fs.readFileSync(path.join(dir, 'production.json')))
  production.approval = 'autonomous'
  fs.writeFileSync(path.join(dir, 'production.json'), JSON.stringify(production))
  result = await validateEpisode(dir, { release: true })
  assert.ok(!result.errors.some(error => /preview-visual-style|check-visual-style/.test(error)))
})

test('silent and text-only productions pass the non-narration release gate with real QA', async (t) => {
  const root = tempRoot(t)
  const master = path.join(root, 'tiny-master.mp4')
  if (!makeSilentMaster(root)) {
    t.skip('ffmpeg is not available to produce a tiny verification clip')
    return
  }
  fs.renameSync(path.join(root, 'master.mp4'), master)
  for (const mode of ['silent', 'text-only']) {
    const episode = path.join(root, 'projects', 'fixture', 'episodes', `episode-${mode}`)
    fs.mkdirSync(episode, { recursive: true })
    writeSilentRelease(episode, { masterFile: master })
    fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ schemaVersion: 1, mode, voiceOver: false }))
    const result = await validateEpisode(episode, { release: true })
    assert.equal(result.release.status, 'PASS', `${mode}: ${result.errors.join(' | ')}`)
    assert.equal(result.ok, true)
    assert.equal(result.mode, mode)
  }
})

test('release remeasures rendered streams and layout despite PASS artifacts', async (t) => {
  const root = tempRoot(t)
  if (!makeSilentMaster(root)) { t.skip('ffmpeg unavailable'); return }
  const seed = path.join(root, 'master.mp4')
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: seed })
  const audio = path.join(episode, 'audio', 'tone.wav')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', '-y', audio]).status, 0)
  fs.writeFileSync(path.join(episode, 'audio', 'manifest.json'), JSON.stringify({ chunks: [{ id: 'tone', path: 'audio/tone.wav', durationSec: 1 }] }))
  const rendered = await renderEpisode(episode, { overwrite: true, engine: 'cpu', encoder: 'libx264', threads: 1, concurrency: 1, minFreeMemMiB: 0 })
  const master = rendered.output
  const loudness = qaMedia(master, { width: 320, height: 180, fps: 30, quality: true, strictAudio: true }).checks.loudness
  assert.equal(loudness.status, 'PASS', JSON.stringify(loudness))
  const untouched = await validateEpisode(episode, { release: true })
  assert.equal(untouched.release.status, 'PASS', untouched.errors.join('\n'))
  const modified = path.join(episode, 'exports', 'modified.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-i', master, '-c:v', 'copy', '-af', 'volume=-0.4dB', '-c:a', 'aac', '-y', modified]).status, 0)
  fs.renameSync(modified, master)
  const receiptPath = `${master}.render.json`
  const receipt = JSON.parse(fs.readFileSync(receiptPath))
  receipt.outputSha256 = createHash('sha256').update(fs.readFileSync(master)).digest('hex')
  fs.writeFileSync(receiptPath, JSON.stringify(receipt))
  assert.match((await validateEpisode(episode, { release: true })).release.errors.join('\n'), /master was modified after render-episode.*render-episode\.mjs/)
  fs.writeFileSync(path.join(episode, 'scenes', 's01-title.mjs'), sceneSource('s01-title', 1, "api.text('first', 20, 80, { size: 30 }); api.text('second', 20, 80, { size: 30 })"))
  const layout = await validateEpisode(episode, { release: true })
  assert.match(layout.release.errors.join('\n'), /scene s01-title layout issues:.*check-layout\.mjs/)
})

test('a fabricated master or missing QA cannot pass release', async (t) => {
  const root = tempRoot(t)
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'fake-episode')
  fs.mkdirSync(path.join(episode, 'exports'), { recursive: true })
  fs.writeFileSync(path.join(episode, 'exports', 'master.mp4'), 'not really a video file '.repeat(200))
  writeSilentRelease(episode)
  const result = await validateEpisode(episode, { release: true })
  assert.notEqual(result.release.status, 'PASS')
  assert.equal(result.ok, false)
  assert.match(`${result.errors.join('\n')}\n${(result.release.missing ?? []).join('\n')}`, /cannot verify the final master|no video stream|ffprobe/i)
})

test('a released narration mode cannot skip G0 at release time', async (t) => {
  const root = tempRoot(t)
  const master = path.join(root, 'tiny-master.mp4')
  if (!makeSilentMaster(root)) {
    t.skip('ffmpeg is not available')
    return
  }
  fs.renameSync(path.join(root, 'master.mp4'), master)
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode-narrated')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: master })
  fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ schemaVersion: 1, mode: 'narrated', voiceOver: true }))
  // The silent QA says there is no audio stream, and there is no narration G0.
  const result = await validateEpisode(episode, { release: true })
  assert.notEqual(result.release.status, 'PASS')
  assert.match(result.errors.join('\n'), /narration G0|requires a final master with an audio stream|no narration artifacts/)
  assert.ok(result.release.missing.some(item => item.includes('qa/cue-review.json')))
})

test('a master marked stale by a narration revision cannot release', async (t) => {
  const root = tempRoot(t)
  const master = path.join(root, 'tiny-master.mp4')
  if (!makeSilentMaster(root)) {
    t.skip('ffmpeg is not available')
    return
  }
  fs.renameSync(path.join(root, 'master.mp4'), master)
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode-stale')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: master })
  fs.writeFileSync(path.join(episode, 'exports', 'master.stale.json'), JSON.stringify({ stale: true, reason: 'narration revised' }))
  const result = await validateEpisode(episode, { release: true })
  assert.equal(result.release.status, 'FAIL')
  assert.match(result.release.errors.join('\n'), /master\.stale\.json|superseded narration/)
})

test('release rejects stale artifacts and conflicting mode overrides while lint warns', async (t) => {
  const root = tempRoot(t)
  assert.equal(makeSilentMaster(root), true)
  const master = path.join(root, 'master.mp4')
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: master })
  const timelineFile = path.join(episode, 'timeline.json')
  const timeline = JSON.parse(fs.readFileSync(timelineFile))
  timeline.stale = true
  fs.writeFileSync(timelineFile, JSON.stringify(timeline))
  assert.equal((await validateEpisode(episode)).ok, true)
  assert.equal((await validateEpisode(episode, { release: true })).release.status, 'FAIL')
  const override = await validateEpisode(episode, { release: true, mode: 'narrated' })
  assert.ok(override.release.errors.some((error) => /conflicts/.test(error)))
  assert.equal(override.release.narration.ok, false)
})

test('a configured missing master never falls back to an older default master', async (t) => {
  const root = tempRoot(t)
  assert.equal(makeSilentMaster(root), true)
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: path.join(root, 'master.mp4') })
  for (const source of ['production.json', 'timeline.json']) {
    const file = path.join(episode, source)
    const original = JSON.parse(fs.readFileSync(file, 'utf8'))
    fs.writeFileSync(file, JSON.stringify({ ...original, finalOutput: 'exports/new-master.mp4' }))
    const result = await validateEpisode(episode, { release: true })
    assert.equal(result.release.status, 'INCOMPLETE')
    assert.ok(result.release.missing.some((message) => message.includes('exports/new-master.mp4')))
    assert.equal(result.release.master, null)
    fs.writeFileSync(file, JSON.stringify(original))
  }
})

test('release reconciles segments and probes hashed chunks', async (t) => {
  const root = tempRoot(t)
  assert.equal(makeSilentMaster(root), true)
  const episode = path.join(root, 'projects', 'fixture', 'episodes', 'episode')
  fs.mkdirSync(episode, { recursive: true })
  writeSilentRelease(episode, { masterFile: path.join(root, 'master.mp4') })
  fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ mode: 'narrated' }))
  fs.writeFileSync(path.join(episode, 'audio', 'segments.json'), JSON.stringify({ segments: [{ id: 'one', text: 'Hello' }, { id: 'two', text: 'World' }] }))
  const wav = path.join(episode, 'audio', 'chunk.wav')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=2', '-y', wav]).status, 0)
  const sha256 = createHash('sha256').update(fs.readFileSync(wav)).digest('hex')
  fs.writeFileSync(path.join(episode, 'audio', 'manifest.json'), JSON.stringify({ chunks: [
    { id: 'one', path: 'audio/chunk.wav', durationSec: 1, sha256 },
    { id: 'one', path: 'audio/chunk.wav', durationSec: 2 },
    { id: 'other', path: 'audio/chunk.wav', durationSec: 2, sha256 },
  ] }))
  const result = await validateEpisode(episode, { release: true })
  const errors = result.release.errors.join('\n')
  assert.match(errors, /repeats segment/)
  assert.match(errors, /unknown segment/)
  assert.match(errors, /no audio chunk/)
  assert.match(errors, /requires a sha256/)
  assert.match(errors, /declared duration/)
  assert.match(errors, /exceed timeline/)
  fs.writeFileSync(wav, 'not audio'.repeat(50))
  const corrupt = await validateEpisode(episode, { release: true })
  assert.ok(corrupt.release.missing.some((item) => /ffprobe/.test(item)))
})

test('fully verified narrated episode passes release', async (t) => {
  const narration = '# Buổi sáng\n\nÁnh sáng tràn qua khung cửa và đọng lại trên mặt bàn gỗ. Người nghe có thể hình dung một căn phòng yên tĩnh, nơi mọi vật còn đang ngủ. Không có con số nào cần kiểm chứng, không có tuyên bố khoa học nào được đưa ra. Đây chỉ là một đoạn mở đầu quan sát, để người xem chậm lại trước khi bước vào câu chuyện.\n\nRồi tiếng chim ngoài hiên cất lên, rất khẽ, như một dấu phẩy trong câu văn dài của buổi sớm. Không có gì phải chứng minh; chỉ có một trạng thái cần được nghe thấy.\n'
  const episode = makeEpisode(t, { narration })
  const segments = makeSegments(episode.parsed, episode.hash, 1)
  writeSegmentManifest(episode.dir, segments)
  const audio = path.join(episode.dir, 'audio', 'voice.wav')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', '-af', 'volume=6dB', '-y', audio]).status, 0)
  const master = path.join(episode.dir, 'exports', 'master.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:d=2:r=30', '-i', audio, '-c:v', 'mpeg4', '-c:a', 'aac', '-y', master]).status, 0)
  fs.writeFileSync(path.join(episode.dir, 'storyboard.json'), JSON.stringify({ scenes: [{ id: 's01-title', reuseClass: 'C', beat: 'title', templateId: 'title', narrationSegments: [segments.segments[0].id] }] }))
  fs.writeFileSync(path.join(episode.dir, 'timeline.json'), JSON.stringify({ durationSec: 2, scenes: [{ id: 's01-title', startSec: 0, durationSec: 2 }] }))
  fs.writeFileSync(path.join(episode.dir, 'audio', 'manifest.json'), JSON.stringify({ narrationSha256: episode.hash, engine: { voice: 'Hải Đăng' }, chunks: [{ id: segments.segments[0].id, path: 'audio/voice.wav', durationSec: 1, sha256: createHash('sha256').update(fs.readFileSync(audio)).digest('hex') }] }))
  prepareCueFixture(episode.dir, master)
  const speechPath = path.join(episode.dir, 'qa', 'speech.json')
  const voiceSha = createHash('sha256').update(fs.readFileSync(audio)).digest('hex')
  const writeSpeech = (row) => fs.writeFileSync(speechPath, JSON.stringify({ schemaVersion: 1, status: row.status, segments: [{ id: segments.segments[0].id, problems: [], ...row }] }))
  fs.rmSync(speechPath, { force: true })
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /qa\/speech\.json is missing/)
  writeSpeech({ sha256: voiceSha, status: 'FAIL', problems: [{ type: 'dropped', expected: 'tràn qua khung', heard: '' }] })
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /speech check failed .*dropped "tràn qua khung"/)
  writeSpeech({ sha256: '0'.repeat(64), status: 'PASS' })
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /checked another take/)
  writeSpeech({ sha256: voiceSha, status: 'PASS' })
  const result = await validateEpisode(episode.dir, { release: true })
  assert.equal(result.release.status, 'PASS', result.errors.join('\n'))
  const reviewPath = path.join(episode.dir, 'qa/cue-review.json')
  const review = JSON.parse(fs.readFileSync(reviewPath))
  review.rows[0].visual.hero = 'fail'
  fs.writeFileSync(reviewPath, JSON.stringify(review))
  assert.notEqual((await validateEpisode(episode.dir, { release: true })).release.status, 'PASS')
  review.rows[0].visual.hero = 'pass'
  fs.writeFileSync(reviewPath, JSON.stringify(review))
  const productionPath = path.join(episode.dir, 'production.json')
  const production = JSON.parse(fs.readFileSync(productionPath))
  fs.writeFileSync(productionPath, JSON.stringify({ ...production, approval: 'supervised' }))
  fs.rmSync(path.join(episode.dir, 'qa/storyboard-approval.json'))
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /storyboard approval: the user has not approved/)
  writeStoryboardApproval(episode.dir, 'fixture-user')
  fs.rmSync(path.join(episode.dir, 'qa', 'approval.json'))
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /approval: the user has not approved/)
  writeApproval(episode.dir, 'fixture-user')
  const manifestPath = path.join(episode.dir, 'audio', 'manifest.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath))
  manifest.chunks[0].sha256 = '1'.repeat(64)
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /approval: qa\/approval\.json belongs to another narration or audio/)
  manifest.chunks[0].sha256 = voiceSha
  fs.writeFileSync(manifestPath, JSON.stringify(manifest))
  fs.rmSync(path.join(episode.dir, 'qa', 'approval.json'))
  fs.writeFileSync(productionPath, JSON.stringify({ ...production, approval: 'autonomous' }))
  fs.rmSync(path.join(episode.dir, 'qa/agent-gates/storyboard.json'))
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /storyboard review:/)
  recordGate(episode.dir, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  fs.writeFileSync(productionPath, JSON.stringify({ ...production, approval: 'autonomous' }))
  const autonomous = await validateEpisode(episode.dir, { release: true })
  assert.equal(autonomous.release.status, 'PASS', autonomous.errors.join('\n'))
  fs.writeFileSync(productionPath, JSON.stringify({ ...production, approval: 'supervised', mode: 'mixed' }))
  assert.match((await validateEpisode(episode.dir, { release: true })).release.errors.join('\n'), /approval: the user has not approved/)
  writeApproval(episode.dir, 'fixture-user')
  const mixed = await validateEpisode(episode.dir, { release: true })
  assert.equal(mixed.release.status, 'PASS', mixed.errors.join('\n'))
  assert.equal(mixed.mode, 'mixed')
})

test('a selected voice package blocks release until the audio was synthesized with its current hash', async (t) => {
  const narration = '# Buổi sáng\n\nÁnh sáng tràn qua khung cửa và đọng lại trên mặt bàn gỗ. Người nghe có thể hình dung một căn phòng yên tĩnh, nơi mọi vật còn đang ngủ. Không có con số nào cần kiểm chứng, không có tuyên bố khoa học nào được đưa ra. Đây chỉ là một đoạn mở đầu quan sát, để người xem chậm lại trước khi bước vào câu chuyện.\n\nRồi tiếng chim ngoài hiên cất lên, rất khẽ, như một dấu phẩy trong câu văn dài của buổi sớm. Không có gì phải chứng minh; chỉ có một trạng thái cần được nghe thấy.\n'
  const fixture = makeEpisode(t, { narration })
  const dataRoot = tempRoot(t)
  const dir = path.join(dataRoot, 'projects', 'series', 'episodes', 'ep-001')
  fs.cpSync(fixture.dir, dir, { recursive: true })
  const segments = makeSegments(fixture.parsed, fixture.hash, 1)
  writeSegmentManifest(dir, segments)
  const audio = path.join(dir, 'audio', 'voice.wav')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', '-af', 'volume=6dB', '-y', audio]).status, 0)
  const master = path.join(dir, 'exports', 'master.mp4')
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=320x180:d=2:r=30', '-i', audio, '-c:v', 'mpeg4', '-c:a', 'aac', '-y', master]).status, 0)
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({ scenes: [{ id: 's01-title', reuseClass: 'C', beat: 'title', templateId: 'title', narrationSegments: [segments.segments[0].id] }] }))
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ durationSec: 2, scenes: [{ id: 's01-title', startSec: 0, durationSec: 2 }] }))
  fs.writeFileSync(path.join(dir, 'qa', 'speech.json'), JSON.stringify({ schemaVersion: 1, status: 'PASS', segments: [{ id: segments.segments[0].id, sha256: createHash('sha256').update(fs.readFileSync(audio)).digest('hex'), status: 'PASS', problems: [] }] }))
  const voiceDir = path.join(dataRoot, 'library', 'voices', 'narrator')
  fs.mkdirSync(voiceDir, { recursive: true })
  fs.writeFileSync(path.join(voiceDir, 'reference.wav'), 'RIFF-narrator')
  fs.writeFileSync(path.join(voiceDir, 'voice.json'), JSON.stringify({ schemaVersion: 1, id: 'narrator', provider: 'vieneu', language: 'vi', reference: { file: 'reference.wav', text: 'Câu mẫu.' }, rights: 'own voice' }))
  fs.writeFileSync(path.join(dataRoot, 'tts.config.json'), JSON.stringify({ schemaVersion: 1, provider: 'vieneu' }))
  fs.writeFileSync(path.join(dataRoot, 'projects', 'series', 'project.json'), JSON.stringify({ voicePackage: 'narrator' }))
  const writeAudio = (voicePackage, voice) => {
    fs.writeFileSync(path.join(dir, 'audio', 'manifest.json'), JSON.stringify({ narrationSha256: fixture.hash, engine: { voicePackage, voice }, chunks: [{ id: segments.segments[0].id, path: 'audio/voice.wav', durationSec: 1, sha256: createHash('sha256').update(fs.readFileSync(audio)).digest('hex') }] }))
    prepareCueFixture(dir, master)
  }

  writeAudio(null)
  const unrecorded = await validateEpisode(dir, { release: true })
  assert.match(unrecorded.release.errors.join('\n'), /selected voice package "narrator"/)
  writeAudio({ id: 'narrator', sha256: loadVoicePackage('narrator', dataRoot).sha256 })
  const matched = await validateEpisode(dir, { release: true })
  assert.equal(matched.release.status, 'PASS', matched.release.errors.join('\n'))
  fs.writeFileSync(path.join(voiceDir, 'reference.wav'), 'RIFF-rerecorded')
  const rerecorded = await validateEpisode(dir, { release: true })
  assert.match(rerecorded.release.errors.join('\n'), /selected voice package "narrator"/)

  fs.writeFileSync(path.join(dataRoot, 'projects', 'series', 'project.json'), JSON.stringify({}))
  const cloneWithoutSelection = await validateEpisode(dir, { release: true })
  assert.match(cloneWithoutSelection.release.errors.join('\n'), /default voice "Hải Đăng", but .* package "narrator"/)
  writeAudio(null, 'Hải Đăng')
  const defaultVoice = await validateEpisode(dir, { release: true })
  assert.equal(defaultVoice.release.status, 'PASS', defaultVoice.release.errors.join('\n'))
})
