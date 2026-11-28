import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { makeEpisode } from './helpers/episode-fixtures.mjs'
import { episodePrompt, hasPendingCueReview } from '../scripts/studio-status.mjs'
import { writeStoryboardApproval } from '../scripts/lib/storyboard-approval.mjs'
import { resolveVisualStyle } from '../scripts/lib/render/theme.mjs'
import { storyboardEntrySha256 } from '../scripts/lib/frame.mjs'
import { sceneKey } from '../scripts/render-episode.mjs'
import { episodeStatus } from '../scripts/studio-status.mjs'
import { examplesForBeat, stylePackageSha256 } from '../scripts/lib/style-examples.mjs'
import { checkpointState } from '../scripts/lib/findings.mjs'
import { readIssues } from '../scripts/lib/issues.mjs'
import { recordGate } from '../scripts/lib/agent-gates.mjs'

test('visual style gate precedes storyboards and respects autonomous approval', t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent', production: { approval: 'supervised' } })
  const style = resolveVisualStyle({ episodeRoot: dir }).dir
  const check = path.join(style, 'check.json')
  const approval = path.join(style, 'approval.json')
  const receipt = fs.readFileSync(check)
  fs.unlinkSync(check)
  let status = JSON.parse(run(dir, '--prompt', '--json').stdout)
  assert.equal(status.stage, 'visual style')
  assert.match(status.prompt, /check-visual-style/)
  fs.writeFileSync(check, receipt)
  fs.unlinkSync(approval)
  status = JSON.parse(run(dir, '--prompt', '--json').stdout)
  assert.equal(status.stage, 'style approval')
  assert.match(status.prompt, /preview-visual-style.*--approve/)
  const production = JSON.parse(fs.readFileSync(path.join(dir, 'production.json')))
  production.approval = 'autonomous'
  fs.writeFileSync(path.join(dir, 'production.json'), JSON.stringify(production))
  status = JSON.parse(run(dir, '--prompt', '--json').stdout)
  assert.equal(status.stage, 'storyboard and timeline')
})

test('default autonomous mode skips style approval', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  const style = resolveVisualStyle({ episodeRoot: dir }).dir
  fs.unlinkSync(path.join(style, 'approval.json'))
  assert.equal((await episodeStatus(dir)).stage, 'storyboard and timeline')
})

test('an episode override of a series setting needs the user\'s quoted request', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  const project = path.resolve(dir, '..', '..', 'project.json')
  fs.writeFileSync(project, JSON.stringify({ schemaVersion: 1, pacing: { gapSec: 0.6, sceneGapSec: 1.2 } }))
  const production = JSON.parse(fs.readFileSync(path.join(dir, 'production.json')))
  fs.writeFileSync(path.join(dir, 'production.json'), JSON.stringify({ ...production, pacing: { gapSec: 0.3, sceneGapSec: 0.45 } }))
  const status = await episodeStatus(dir)
  assert.equal(status.stage, 'series settings')
  assert.match(status.detail, /pacing/)
  fs.writeFileSync(path.join(dir, 'request.md'), '> "Làm video ngắn, nghỉ ngắn thôi"\n')
  fs.writeFileSync(path.join(dir, 'production.json'), JSON.stringify({ ...production, pacing: { gapSec: 0.3, sceneGapSec: 0.45 }, seriesOverrides: { pacing: 'video ngắn' } }))
  assert.equal((await episodeStatus(dir)).stage, 'series settings')
  fs.writeFileSync(path.join(dir, 'production.json'), JSON.stringify({ ...production, pacing: { gapSec: 0.3, sceneGapSec: 0.45 }, seriesOverrides: { pacing: 'nghỉ ngắn thôi' } }))
  assert.notEqual((await episodeStatus(dir)).stage, 'series settings')
})

test('open feedback takes precedence when a master exists', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  fs.writeFileSync(path.join(dir, 'exports/master.mp4'), 'master')
  write(dir, 'qa/feedback.json', { schemaVersion: 1, items: [{ id: 'f1', status: 'open', kind: 'other', sceneId: 's01', atSec: 1, note: 'fix this' }] })
  const status = await episodeStatus(dir)
  assert.equal(status.stage, 'feedback fixes')
  assert.match(await episodePrompt(status), /fix this/)
  write(dir, 'qa/feedback.json', { schemaVersion: 1, items: [{ id: 'f2', status: 'open', kind: 'visual', sceneId: 's01', atSec: 1, note: 'move this' }] })
  assert.match(await episodePrompt(status), /edit the affected scene yourself/)
})

const cli = path.resolve('scripts/studio-status.mjs')
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
const write = (dir, name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value))
const narration = fs.readFileSync('tests/fixtures/narration-negative.md', 'utf8')
const claims = [
  { id: 'c01', claim: '3 + (-3) = 0', needle: 'ba cộng với âm ba bằng không', source: 'arithmetic', risk: 'low' },
  { id: 'c02', claim: '2 x (-3) = -6', needle: 'hai nhân âm ba là âm sáu', source: 'arithmetic', risk: 'low' },
  { id: 'c03', claim: 'distributivity forces (-2)(-3)=6', needle: 'âm sáu cộng với tích của âm hai và âm ba phải bằng không', derivation: '(-2)(3+(-3)) = 0; -6 + x = 0', risk: 'medium' },
]

test('root narration card includes findings without dispatch', async t => {
  const { dir } = makeEpisode(t, { narration, claims, createContracts: false })
  const status = { episode: dir, stage: 'G0 narration', writerNeeded: true, detail: 'Student gap: missing justification' }
  const dispatch = []
  const card = await episodePrompt(status, { dispatch })
  assert.match(card, /Student gap: missing justification/)
  assert.match(card, /validate-narration\.mjs.*--map/)
  assert.match(card, /revise-narration\.mjs/)
  assert.match(card, /do not rerun lint to chase warnings/)
  assert.equal(dispatch.length, 0)
})

test('script checkpoint dispatches independent accuracy and student reviewers together', async t => {
  const { dir } = makeEpisode(t, { narration, claims })
  const dispatch = []
  await episodePrompt({ episode: dir, stage: 'G0 narration', review: { needsReview: 'full', reviewers: [] } }, { dispatch })
  assert.deepEqual(dispatch.map(job => job.gate), ['g0', 'student'])
  assert.match(dispatch[1].prompt, /preview-narration\.mjs.*--spoken/)
  assert.ok(!dispatch[1].prompt.includes(path.join(dir, 'throughline-map.json')))
})

test('speech prompt exposes both flagged clips and adjudication', t => {
  const { dir } = makeEpisode(t, { narration, claims })
  recordGate(dir, { gate: 'student', reviewer: 'fixture', status: 'pass', retelling: 'A worked example in words', sections: JSON.parse(fs.readFileSync(path.join(dir, 'throughline-map.json'))).sections.map(s => ({ sectionId: s.sectionId, followed: 'yes' })) })
  write(dir, 'qa/audio-preflight.json', { status: 'PASS', readyForBatch: true })
  write(dir, 'audio/manifest.json', { chunks: [{ segmentId: 'a', sha256: '1' }, { segmentId: 'b', sha256: '2' }] })
  write(dir, 'qa/speech.json', { status: 'FAIL', segments: [{ id: 'a', sha256: '1', status: 'FAIL', problems: [{ type: 'dropped' }] }, { id: 'b', sha256: '2', status: 'FAIL', problems: [{ type: 'numbers' }] }] })
  const result = run(dir, '--prompt', '--json')
  assert.equal(result.status, 0, result.stderr)
  const status = JSON.parse(result.stdout)
  assert.equal(status.stage, 'check speech')
  assert.match(status.prompt, /a:.*dropped.*b:.*numbers/)
  assert.match(status.prompt, /check-speech\.mjs.*--adjudicate/)
  write(dir, 'qa/speech.json', { status: 'FAIL', segments: [{ id: 'a', sha256: '1', status: 'FAIL', redoRounds: 2 }, { id: 'b', sha256: '2', status: 'FAIL', redoRounds: 2 }] })
  assert.match(JSON.parse(run(dir, '--json').stdout).command, /--adjudicate/)
  write(dir, 'qa/speech.json', { status: 'FAIL', segments: [{ id: 'a', sha256: '1', status: 'FAIL', reason: 'critical-mismatch', redoRounds: 0 }, { id: 'b', sha256: '2', status: 'PASS' }] })
  let speechStatus = JSON.parse(run(dir, '--json').stdout)
  assert.equal(speechStatus.stage, 'check speech')
  assert.match(speechStatus.command, /--redo 'a'|--redo a/)
  write(dir, 'qa/speech.json', { status: 'FAIL', segments: [{ id: 'a', sha256: '1', status: 'FAIL', reason: 'critical-mismatch', redoRounds: 2 }, { id: 'b', sha256: '2', status: 'PASS' }] })
  speechStatus = JSON.parse(run(dir, '--json').stdout)
  assert.equal(speechStatus.stage, 'G0 narration')
  assert.match(speechStatus.detail, /Reword these critical-mismatch sentences yourself/)
})
test('over-cap narration returns to G0 after speech passes', async t => {
  const { dir } = makeEpisode(t, { narration, claims, production: { targetDurationSec: 300 } })
  recordGate(dir, { gate: 'student', reviewer: 'fixture', status: 'pass', retelling: 'A worked example in words', sections: JSON.parse(fs.readFileSync(path.join(dir, 'throughline-map.json'))).sections.map(s => ({ sectionId: s.sectionId, followed: 'yes' })) })
  write(dir, 'qa/audio-preflight.json', { status: 'PASS', readyForBatch: true })
  write(dir, 'audio/manifest.json', { chunks: [{ segmentId: 'a', sha256: '1', durationSec: 1200, pauseSec: 1 }] })
  write(dir, 'qa/speech.json', { status: 'PASS', segments: [{ id: 'a', sha256: '1', status: 'PASS' }] })
  const status = await episodeStatus(dir)
  assert.equal(status.stage, 'G0 narration')
  assert.match(status.detail, /narration is 1201\.0s, over the 1200s limit; cut to fit/)
})

test('scene authoring does not dispatch by default', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  write(dir, 'timeline.json', { scenes: [{ id: 's01', source: 'scenes/s01.mjs', durationSec: 4 }] })
  write(dir, 'storyboard.json', { scenes: [{ id: 's01' }] })
  const dispatch = []
  const card = await episodePrompt({ episode: dir, stage: 'scenes and layout', detail: 'pending' }, { dispatch })
  assert.equal(dispatch.length, 0)
  assert.match(card, /scenes\/s01\.mjs/)
})


test('scene and review cards include measured fixture details', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent', production: { frame: { width: 1080, height: 1920, fps: 30, platform: 'reels' } } })
  const style = resolveVisualStyle({ episodeRoot: dir }).dir
  fs.mkdirSync(path.join(style, 'examples'), { recursive: true })
  fs.writeFileSync(path.join(style, 'examples/manifest.json'), JSON.stringify({ schemaVersion: 1, examples: [{ id: 'build-reference', beats: ['build'], golden: { file: 'build.png' } }] }))
  const checkPath = path.join(style, 'check.json')
  const check = JSON.parse(fs.readFileSync(checkPath))
  check.packageSha256 = stylePackageSha256(style)
  fs.writeFileSync(checkPath, JSON.stringify(check))
  const approvalPath = path.join(style, 'approval.json')
  const approval = JSON.parse(fs.readFileSync(approvalPath))
  approval.packageSha256 = check.packageSha256
  fs.writeFileSync(approvalPath, JSON.stringify(approval))
  write(dir, 'timeline.json', { scenes: [{ id: 's01', source: 'scenes/s01.mjs', durationSec: 4 }, { id: 's02', source: 'scenes/s02.mjs', durationSec: 4 }] })
  write(dir, 'storyboard.json', { scenes: ['s01', 's02'].map((id, i) => ({ id, reuseClass: 'C', beat: 'build', hero: 'a staircase', composition: i ? 'side-by-side' : 'full-frame diagram', visualSpec: 'A staircase of blocks grows across the scene one step at a time.' })) })
  writeStoryboardApproval(dir, 'fixture-user')
  recordGate(dir, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  write(dir, 'visual-cues.json', { scenes: [{ id: 's01', cues: [{ id: 'cue-a', timeSec: 1, absoluteSec: 1 }] }] })
  const result = run(dir, '--prompt', '--json')
  assert.equal(result.status, 0, result.stderr)
  const status = JSON.parse(result.stdout)
  assert.equal(status.stage, 'scenes and layout')
  assert.equal(status.dispatch.length, 0)
  assert.match(status.prompt, /scenes\/s01\.mjs/)
  const first = run(dir, '--prompt', '--scene', 's01', '--json')
  assert.equal(first.status, 0, first.stderr)
  const firstCard = JSON.parse(first.stdout).prompt
  assert.match(firstCard, /cue-a/)
  assert.match(firstCard, /1080×1920@30, reels/)
  assert.match(firstCard, /centre x = 540/)
  assert.ok(firstCard.includes(path.resolve('skills/video-scene-code/api.md')))
  assert.ok(firstCard.includes(examplesForBeat(resolveVisualStyle({ episodeRoot: dir }).dir, 'build')[0].golden.file))
  assert.match(firstCard, /"hero":"a staircase"/)
  assert.ok(firstCard.includes(path.join(dir, 'work/s01/frames')))
  const selected = run(dir, '--prompt', '--scene', 's02', '--json')
  assert.equal(selected.status, 0, selected.stderr)
  const card = JSON.parse(selected.stdout).prompt
  assert.match(card, /scenes\/s02\.mjs/)
  assert.match(card, /--scene-id' 's02'/)
  assert.match(card, /contact sheet/)
  const marker = path.join(dir, 'other-scene-imported')
  fs.mkdirSync(path.join(dir, 'scenes'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'scenes/s01.mjs'), `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(marker)}, 'called'); throw new Error('broken other scene')`)
  const isolated = run(dir, '--prompt', '--scene', 's02')
  assert.equal(isolated.status, 0, isolated.stderr)
  assert.equal(fs.existsSync(marker), false)
  assert.notEqual(run(dir, '--prompt', '--scene', 'missing').status, 0)
  write(dir, 'qa/cue-review.json', { round: 7, rows: [{ sceneId: 's01', cueId: 'cue-a', status: 'PENDING', shard: 1 }] })
  const review = await episodePrompt({ episode: dir, stage: 'independent cue review', skill: 'video-qa', command: 'review', detail: 'PENDING', review: { needsReview: 'full' } })
  assert.match(review, /review-cue\.mjs/)
  assert.match(review, /1 \(1 of 1 pending\)/)
  assert.match(review, /cue-review-1-r7.*review-cue\.mjs.*'brief'.*'--shard' '1'.*'--reviewer' 'cue-review-1-r7'/)
})
test('scene prompts do not reset the attempt budget', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  write(dir, 'timeline.json', { scenes: [{ id: 's01', source: 'scenes/s01.mjs', durationSec: 1 }] })
  write(dir, 'storyboard.json', { scenes: [{ id: 's01', beat: 'build' }] })
  await episodePrompt({ episode: dir, stage: 'scenes and layout' }, { scene: 's01' })
  assert.equal(fs.existsSync(path.join(dir, 'work/s01/rounds.json')), false)
})

test('author cue observations card records real observations without dispatch', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  const dispatch = []
  const card = await episodePrompt({ episode: dir, stage: 'author cue observations', skill: 'video-qa', command: 'review-cue status', detail: 'Inspect s01/cue-a; do not request a third review.' }, { dispatch })
  assert.equal(dispatch.length, 0)
  assert.match(card, /s01\/cue-a/)
  assert.match(card, /review-cue\.mjs.*'record'.*--cue SCENE\/CUE --author/)
  assert.match(card, /inspect its contact sheet/i)
  assert.match(card, /observed verdicts rather than assuming pass/i)
})


test('storyboard edits mark only unchanged scene sources stale', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent', production: { approval: 'autonomous' } })
  const scene = { id: 's01', source: 'scenes/s01.mjs', durationSec: 1 }
  const entry = { id: 's01', reuseClass: 'C', beat: 'build', hero: 'a staircase', placementScale: 'centered', composition: 'diagram', transitionFromPrevious: 'Open on blocks', visualSpec: 'A staircase of blocks grows across the scene one step at a time.' }
  const source = path.join(dir, scene.source)
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'export const meta = { id: "s01", width: 160, height: 90, fps: 10, durationSec: 1 }; export function draw(ctx) { ctx.fillRect(20, 20, 30, 30) }\n')
  write(dir, 'timeline.json', { scenes: [scene] })
  write(dir, 'storyboard.json', { scenes: [entry] })
  const master = path.join(dir, 'exports/master.mp4')
  fs.writeFileSync(master, 'master')
  const settings = {}
  fs.writeFileSync(`${master}.render.json`, JSON.stringify({ renderSettings: settings, scenes: [{ id: scene.id, cacheKey: sceneKey({ ...scene, file: source }, dir, settings).key, storyboardSha256: storyboardEntrySha256(entry) }] }))
  entry.visualSpec += ' The blocks settle.'
  write(dir, 'storyboard.json', { scenes: [entry] })
  recordGate(dir, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  const status = await episodeStatus(dir)
  assert.equal(status.stage, 'scenes and layout')
  assert.match(status.detail, /storyboard entry changed since render; scene unchanged/)
  assert.match(await episodePrompt(status), /storyboard entry changed since render; scene unchanged/)
  fs.appendFileSync(source, '\n// revised scene\n')
  assert.doesNotMatch((await episodeStatus(dir)).detail ?? '', /storyboard entry changed since render/)
})

test('pending cue rows take precedence over failed rows until all are reviewed', () => {
  assert.equal(hasPendingCueReview({ rows: [{ status: 'FAIL' }, { status: 'PENDING' }] }), true)
  assert.equal(hasPendingCueReview({ rows: [{ status: 'FAIL' }, { status: 'PASS' }] }), false)
})

test('legacy block status migrates the issue without stopping', t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  write(dir, 'qa/blocked.json', { schemaVersion: 1, stage: 'scenes', gate: 'check-layout', command: 'check', output: 'issue', attempts: 3, reason: 'wrong gate', at: new Date().toISOString() })
  const status = run(dir, '--prompt', '--json')
  assert.equal(status.status, 0, status.stderr)
  assert.notEqual(JSON.parse(status.stdout).stage, 'blocked')
  assert.equal(readIssues(dir)[0].reason, 'wrong gate')
  assert.equal(fs.existsSync(path.join(dir, 'qa/blocked.json')), false)
})

test('stage card includes matching lessons unless disabled', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'status-lessons-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dir = path.join(root, 'projects', 'series', 'episodes', 'episode')
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.join(root, 'library'))
  fs.writeFileSync(path.join(root, 'library/lessons.json'), JSON.stringify({
    schemaVersion: 1,
    scripts: { 'check-speech': { failures: [{ pattern: 'numbers: expected <value> heard <value>', count: 23 }] } },
  }))
  const status = { episode: dir, stage: 'check speech', skill: 'video-audio', command: 'check' }
  const previous = process.env.VIDEO_STUDIO_LESSONS
  t.after(() => { if (previous === undefined) delete process.env.VIDEO_STUDIO_LESSONS; else process.env.VIDEO_STUDIO_LESSONS = previous })
  delete process.env.VIDEO_STUDIO_LESSONS
  const card = await episodePrompt(status)
  assert.match(card, /<known_failures>.*numbers: expected <value> heard <value> \(23; tightening candidate: Gate check-speech — numbers: expected <value> heard <value>\).*<\/known_failures>/)
  process.env.VIDEO_STUDIO_LESSONS = 'off'
  assert.doesNotMatch(await episodePrompt(status), /<known_failures>/)
})

test('script changed after the final review becomes an issue and advances status', async t => {
  const { dir } = makeEpisode(t, { narration, claims })
  const student = () => recordGate(dir, { gate: 'student', reviewer: 'fixture', status: 'pass', retelling: 'A worked example in words', sections: JSON.parse(fs.readFileSync(path.join(dir, 'throughline-map.json'))).sections.map(section => ({ sectionId: section.sectionId, followed: 'yes' })) })
  student()
  fs.appendFileSync(path.join(dir, 'narration.md'), '\n')
  const review = JSON.parse(fs.readFileSync(path.join(dir, 'narration-review.json')))
  const { createHash } = await import('node:crypto')
  review.narrationSha256 = createHash('sha256').update(fs.readFileSync(path.join(dir, 'narration.md'))).digest('hex')
  write(dir, 'narration-review.json', review)
  student()
  assert.equal(checkpointState(dir, 'script').round, 2)
  fs.appendFileSync(path.join(dir, 'narration.md'), '\n')
  const status = await episodeStatus(dir)
  assert.equal(status.stage, 'audio preflight')
  assert.ok(readIssues(dir).some(issue => issue.scope === 'script' && /changed after final review round/.test(issue.reason)))
})

test('layout attempt exhaustion records an issue and advances past layout', async t => {
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  const scene = { id: 's01', source: 'scenes/s01.mjs', durationSec: 1 }
  write(dir, 'timeline.json', { scenes: [scene] })
  write(dir, 'storyboard.json', { scenes: [{ id: 's01', reuseClass: 'C', beat: 'build', hero: 'a staircase', composition: 'diagram', visualSpec: 'A staircase of blocks grows across the scene one step at a time.' }] })
  recordGate(dir, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  const source = path.join(dir, scene.source)
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'export const meta = { id: "s01", width: 320, height: 180, fps: 10, durationSec: 1 }; export function draw(ctx, t, api) { api.text("one", 40, 70, { size: 20 }); api.text("two", 40, 70, { size: 20 }); }\n')
  const args = [path.resolve('scripts/check-layout.mjs'), source, '--episode-dir', dir, '--scene-id', scene.id, '--json']
  assert.equal(spawnSync(process.execPath, args, { encoding: 'utf8' }).status, 1)
  fs.appendFileSync(source, '\n// attempted fix\n')
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal((await episodeStatus(dir)).stage, 'render')
  assert.ok(readIssues(dir).some(issue => issue.gate === 'check-layout' && issue.scope === 'scene:s01'))
})
