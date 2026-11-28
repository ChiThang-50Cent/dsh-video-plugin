import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { writeCueInputs } from './helpers/cue-fixture.mjs'
import { noteAttempt } from '../scripts/lib/attempts.mjs'
import { readIssues } from '../scripts/lib/issues.mjs'

const require = createRequire(import.meta.url)
let dependencies = true
try { require.resolve('skia-canvas'); require.resolve('@mathjax/src/js/mathjax.js') } catch { dependencies = false }

function fixture(t, body, narrated = false, { durationSec = 3, text = 'Một.' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'layout-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const scene = path.join(root, 'scene.mjs')
  fs.writeFileSync(scene, `export const meta = { id: 'scene', durationSec: ${durationSec}, width: 320, height: 180, fps: 10 }\nexport function draw(ctx, t, api) { ${body} }\n`)
  if (narrated) {
    fs.mkdirSync(path.join(root, 'audio'))
    fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ mode: 'narrated', voiceOver: true }))
    fs.writeFileSync(path.join(root, 'audio', 'tone.wav'), 'fixture')
    writeCueInputs(root, [{ id: 'scene', source: 'scene.mjs', segmentId: 'seg-001', text, audio: 'audio/tone.wav', durationSec }])
  }
  return { scene, root }
}

const options = { skip: !dependencies && 'skia-canvas or MathJax is not installed' }
test('sampled crossfade and raw canvas geometry detect overlap, excluding backdrop', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const f = fixture(t, `api.backdrop(); ctx.save(); ctx.globalAlpha = Math.max(0, 1-t); api.text('old', 20, 80, { size: 30 }); ctx.restore(); ctx.save(); ctx.globalAlpha = Math.min(1, t); api.text('new', 20, 80, { size: 30 }); ctx.restore(); ctx.fillRect(20, 55, 100, 30)`)
  const report = await checkLayout(f.scene)
  assert.ok(report.issues.some(issue => issue.type === 'overlap'))
  assert.ok(report.issues.some(issue => issue.type === 'over-shape'))
  const background = fixture(t, `api.backdrop(); api.text('only', 20, 80, { size: 30 })`)
  assert.ok(!(await checkLayout(background.scene)).issues.some(issue => issue.type === 'over-shape'))
})
test('late text, late visual builds, and shape details are reported', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const { computeVisualCues } = await import('../scripts/lib/visual-cues.mjs')
  const f = fixture(t, `api.cue('reveal'); if (t >= 2) api.text('target', 20, 80, { size: 30 }); for (let i = 0; i < 5; i++) if (t >= 2 + i * 0.2) ctx.fillRect(20 + i * 20, 55, 18, 30)`, true, { durationSec: 4 })
  const storyboard = JSON.parse(fs.readFileSync(path.join(f.root, 'storyboard.json')))
  storyboard.scenes[0].cues[0].onScreenText = ['target']
  fs.writeFileSync(path.join(f.root, 'storyboard.json'), JSON.stringify(storyboard))
  fs.writeFileSync(path.join(f.root, 'visual-cues.json'), JSON.stringify(computeVisualCues(f.root)))
  const report = await checkLayout(f.scene, { episodeDir: f.root })
  assert.ok(report.warnings.some(item => item.type === 'late-text'))
  assert.ok(report.issues.some(item => item.type === 'late-cue-visual'))
  const overlap = report.issues.find(item => item.type === 'over-shape')
  assert.match(overlap.message, /bbox .*alpha/)
  assert.ok(overlap.frames > 1)
  assert.ok(report.summary['over-shape'] > 0)
})
test('a hero arriving six seconds after its cue is reported', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const f = fixture(t, `api.cue('reveal'); if (t >= 6) ctx.fillRect(20, 20, 180, 100)`, true, { durationSec: 7 })
  const report = await checkLayout(f.scene, { episodeDir: f.root })
  assert.ok(report.issues.some(item => item.type === 'late-cue-visual' && item.from === 6))
})
test('a visual that starts on time but is still fading in at +0.8 s is late', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const fade = end => `api.cue('reveal'); ctx.save(); ctx.globalAlpha = Math.min(1, Math.max(0, (t - 0.1) / ${end - 0.1})); ctx.fillRect(20, 20, 180, 100); ctx.restore()`
  const late = fixture(t, fade(1.6), true, { durationSec: 3 })
  assert.ok((await checkLayout(late.scene, { episodeDir: late.root })).issues.some(item => item.type === 'late-cue-visual'))
  const quick = fixture(t, fade(0.6), true, { durationSec: 3 })
  assert.ok(!(await checkLayout(quick.scene, { episodeDir: quick.root })).issues.some(item => item.type === 'late-cue-visual'))
})
test('a declared sequential build may land late; declared draws must newly appear during the cue', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const { computeVisualCues } = await import('../scripts/lib/visual-cues.mjs')
  const f = fixture(t, `api.cue('reveal'); for (let i = 0; i < 4; i++) if (t >= 0.2 + i * 1.2) api.board.line(20 + i * 60, 20, 60 + i * 60, 160)`, true, { durationSec: 6 })
  const late = await checkLayout(f.scene, { episodeDir: f.root })
  assert.ok(late.issues.some(item => item.type === 'late-cue-visual'), 'three of four strokes after +0.8 s fail an undeclared cue')
  const storyboard = JSON.parse(fs.readFileSync(path.join(f.root, 'storyboard.json')))
  Object.assign(storyboard.scenes[0].cues[0], { build: 'sequential', draws: ['line', 'arrow'] })
  fs.writeFileSync(path.join(f.root, 'storyboard.json'), JSON.stringify(storyboard))
  fs.writeFileSync(path.join(f.root, 'visual-cues.json'), JSON.stringify(computeVisualCues(f.root)))
  const report = await checkLayout(f.scene, { episodeDir: f.root })
  assert.ok(!report.issues.some(item => item.type === 'late-cue-visual'))
  assert.deepEqual(report.issues.filter(item => item.type === 'cue-missing-draw').map(item => item.message.match(/draws "(\w+)"/)[1]), ['arrow'])
})
test('a frame drawn on around content, a replaced intermediate and a declared fade are judged by what stays', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const { computeVisualCues } = await import('../scripts/lib/visual-cues.mjs')
  const withSecondCue = (f, cue) => {
    const storyboard = JSON.parse(fs.readFileSync(path.join(f.root, 'storyboard.json')))
    storyboard.scenes[0].cues.push({ id: 'turn', segmentId: 'seg-001', expectedVisual: 'The turn.', onScreenText: [], draws: [], anchor: { kind: 'manual', timeSec: 2, by: 'test', note: 'test' }, ...cue })
    fs.writeFileSync(path.join(f.root, 'storyboard.json'), JSON.stringify(storyboard))
    fs.writeFileSync(path.join(f.root, 'visual-cues.json'), JSON.stringify(computeVisualCues(f.root)))
  }
  const late = report => report.issues.filter(item => item.type === 'late-cue-visual').map(item => item.message.match(/cue "(\w+)"/)[1])
  // A small label lands at once; the large frame around it closes 1.4 s later.
  const framed = fixture(t, `api.cue('reveal'); if (t >= 2) { api.text('label', 130, 95, { size: 16 }); api.board.surround({ x: 40, y: 30, width: 240, height: 120 }, { progress: Math.min(1, Math.max(0, (t - 2.4) / 1)) }) }`, true, { durationSec: 4 })
  withSecondCue(framed)
  assert.deepEqual(late(await checkLayout(framed.scene, { episodeDir: framed.root })), [])
  // An intermediate shown on time and then replaced does not stand in for the result that arrives late.
  const step = fixture(t, `api.cue('reveal'); if (t >= 2 && t < 2.6) ctx.fillRect(20, 20, 200, 120); if (t >= 3.4) ctx.fillRect(40, 40, 100, 60)`, true, { durationSec: 4 })
  withSecondCue(step)
  assert.deepEqual(late(await checkLayout(step.scene, { episodeDir: step.root })), ['turn'])
  // A declared fade is verified from the recorded opacity of what was already on screen.
  const fade = body => { const f = fixture(t, `api.cue('reveal'); ${body}`, true, { durationSec: 4 }); withSecondCue(f, { draws: ['fade'] }); return f }
  const missing = async f => (await checkLayout(f.scene, { episodeDir: f.root })).issues.filter(item => item.type === 'cue-missing-draw').length
  const dims = fade(`ctx.save(); ctx.globalAlpha = t < 2 ? 1 : Math.max(0.2, 1 - (t - 2)); ctx.fillRect(20, 20, 200, 120); ctx.restore()`)
  assert.equal(await missing(dims), 0)
  const holds = fade(`ctx.fillRect(20, 20, 200, 120)`)
  assert.equal(await missing(holds), 1)
})
test('attempt budget detects repeated and distinct failures independently per scope', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'attempts-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  assert.deepEqual(noteAttempt(root, { scope: 'scene:a', signature: 'same  failure' }), { attempts: 1, distinct: 1, repeated: false, exhausted: false })
  assert.equal(noteAttempt(root, { scope: 'scene:a', signature: 'same\nfailure' }).repeated, true)
  for (let i = 1; i <= 6; i++) {
    const result = noteAttempt(root, { scope: 'scene:b', signature: `failure ${i}` })
    assert.equal(result.exhausted, i > 5)
    assert.equal(result.repeated, false)
  }
})

test('layout CLI waives an edit that repeats the failure, not a recheck of an unchanged scene', options, async t => {
  const f = fixture(t, `api.cue('reveal'); api.text('old', 20, 80, { size: 30 }); api.text('new', 20, 80, { size: 30 })`, true)
  const args = ['scripts/check-layout.mjs', f.scene, '--episode-dir', f.root, '--scene-id', 'scene', '--json']
  assert.equal(spawnSync(process.execPath, args, { encoding: 'utf8' }).status, 1)
  assert.equal(spawnSync(process.execPath, args, { encoding: 'utf8' }).status, 1, 'an unchanged scene is rechecked without spending an attempt')
  fs.appendFileSync(f.scene, '\n// tried a fix\n')
  const limited = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.equal(limited.status, 0)
  const issue = readIssues(f.root)[0]
  assert.equal(issue.attempts, 2)
  assert.equal(issue.gate, 'check-layout')
  assert.equal(issue.scope, 'scene:scene')
  const reports = JSON.parse(limited.stdout)
  assert.equal(reports[0].issues.length, 0)
  assert.ok(reports[0].warnings.length > 0)
})
test('layout CLI warns when a scene is substantially rewritten from its assignment reference', options, t => {
  const f = fixture(t, `api.cue('reveal'); ctx.fillRect(30, 30, 100, 70)`, true)
  const dir = path.join(f.root, 'work', 'scene')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'accepted.mjs'), 'one\ntwo\nthree\nfour\n')
  const result = spawnSync(process.execPath, ['scripts/check-layout.mjs', f.scene, '--episode-dir', f.root, '--scene-id', 'scene', '--json'], { encoding: 'utf8' })
  const reports = JSON.parse(result.stdout)
  assert.ok(reports[0].warnings.some(item => item.type === 'large-source-diff'))
  assert.equal(reports[0].summary['large-source-diff'], 1)
})


test('cue sync detects missing and unexplained visuals but clusters staggered reveals', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const check = async body => {
    const f = fixture(t, body, true)
    return checkLayout(f.scene, { episodeDir: f.root })
  }
  const missing = await check(`api.cue('reveal'); api.backdrop()`)
  assert.ok(missing.issues.some(issue => issue.type === 'cue-without-visual'))
  const extra = await check(`api.cue('reveal'); api.text('first', 20, 40); if (t >= 2) api.text('second', 20, 100)`)
  assert.ok(!extra.issues.some(issue => issue.type === 'visual-without-cue'))
  assert.ok(extra.warnings.some(issue => issue.type === 'visual-without-cue' && issue.from === 2 && issue.to === 2))
  const staggered = await check(`api.cue('reveal'); api.text('first', 20, 40); if (t >= 0.4) api.text('second', 20, 100); if (t >= 0.8) api.text('third', 20, 150)`)
  assert.ok(!staggered.issues.some(issue => issue.type === 'cue-without-visual'))
  assert.ok(!staggered.warnings.some(issue => issue.type === 'visual-without-cue'))
  const repeated = await check(`api.cue('reveal'); api.text('−1', 20, 40); if (t >= 2) api.text('−1', 20, 100)`)
  assert.ok(repeated.warnings.some(issue => issue.type === 'visual-without-cue' && issue.from === 2), 'a label already on screen appearing again is a visual onset')
})

test('text boxes overlapping by a 2 px sliver fail; a 2 px gap passes', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  // The second line's top sits `gap` px below the first line's bottom (same glyphs, so same ascent).
  const stacked = gap => fixture(t, `const a = api.text('Ag', 20, 60, { size: 20 }); api.text('Ag', 20, 60 + a.height + ${gap}, { size: 20 })`)
  assert.ok((await checkLayout(stacked(-2).scene)).issues.some(issue => issue.type === 'overlap'))
  assert.ok(!(await checkLayout(stacked(2).scene)).issues.some(issue => issue.type === 'overlap'))
})

test('small text is judged by role: body under 28 px, labels under 20 px at 1080p', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  // At 180 px tall the floors are 28/6 and 20/6 px.
  const small = async body => (await checkLayout(fixture(t, body).scene)).issues.filter(issue => issue.type === 'small-text').length
  assert.equal(await small(`api.text('body', 20, 80, { size: 4 })`), 1)
  assert.equal(await small(`api.text('body', 20, 80, { size: 5 })`), 0)
  assert.equal(await small(`api.tracked('LABEL', 20, 80, { size: 4 })`), 0)
  assert.equal(await small(`api.tracked('LABEL', 20, 80, { size: 3 })`), 1)
})

test('body text with no visual for 6 s is text-only; a shape, formula or bare headline is not', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const textOnly = async (body, durationSec = 7) => (await checkLayout(fixture(t, body, false, { durationSec }).scene)).issues.some(issue => issue.type === 'text-only')
  assert.ok(await textOnly(`api.text('just words', 20, 40, { size: 20 })`))
  assert.ok(!(await textOnly(`api.text('just words', 20, 40, { size: 20 })`, 5)))
  assert.ok(await textOnly(`api.text('just words', 20, 40, { size: 20 })`, 6))
  assert.ok(!(await textOnly(`api.text('just words', 20, 40, { size: 20 })`, 5.99)))
  const ending = fixture(t, `if (t >= 1) api.text('just words', 20, 40, { size: 20 })`, false, { durationSec: 7 })
  const span = (await checkLayout(ending.scene)).issues.find(issue => issue.type === 'text-only')
  assert.deepEqual([span.from, span.to], [1, 7])
  const interrupted = fixture(t, `api.text('just words', 20, 40, { size: 20 }); if (t >= 5.9) ctx.fillRect(20, 80, 120, 60)`, false, { durationSec: 7 })
  assert.ok(!(await checkLayout(interrupted.scene)).issues.some(issue => issue.type === 'text-only'))
  assert.ok(!(await textOnly(`api.text('just words', 20, 40, { size: 20 }); ctx.fillRect(20, 80, 120, 60)`)))
  assert.ok(!(await textOnly(`api.tracked('TITLE', 20, 40, { role: 'headline', size: 30 })`)))
  assert.ok(!(await textOnly(`api.board.math('(-1) + (-1) = -2', 20, 120, { size: 1 }); api.text('just words', 20, 40, { size: 20 })`)))
})

test('narrated cues warn when the settled foreground visual extent is under 4%', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const check = async (body, narrated = true) => {
    const f = fixture(t, body, narrated)
    return checkLayout(f.scene, { ...(narrated ? { episodeDir: f.root } : {}), every: 0.7 })
  }
  const tiny = await check(`api.cue('reveal'); if (t < 1) ctx.fillRect(10, 10, 100, 100); else ctx.fillRect(10, 10, 10, 10)`)
  assert.ok(tiny.warnings.some(issue => issue.type === 'small-cue-visual' && issue.from === 1 && issue.to === 1))
  assert.ok(!tiny.issues.some(issue => issue.type === 'small-cue-visual'))
  const large = await check(`api.cue('reveal'); ctx.fillRect(10, 10, 60, 40)`)
  assert.ok(!large.warnings.some(issue => issue.type === 'small-cue-visual'))
  const combined = await check(`api.cue('reveal'); ctx.fillRect(10, 10, 5, 5); api.formula('x', 100, 60, { size: 12 })`)
  assert.ok(!combined.warnings.some(issue => issue.type === 'small-cue-visual'))
  const ordinary = await check(`ctx.fillRect(10, 10, 10, 10)`, false)
  assert.ok(!ordinary.warnings.some(issue => issue.type === 'small-cue-visual'))
})

test('body text that repeats the scene narration is narration-echo; labels and other words are not', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const spoken = 'Sau một triệu ngày, trong lọ có bao nhiêu đồng xu?'
  const echo = async body => {
    const f = fixture(t, `api.cue('reveal'); ctx.fillRect(20, 100, 120, 60); ${body}`, true, { text: spoken })
    return (await checkLayout(f.scene, { episodeDir: f.root })).issues.some(issue => issue.type === 'narration-echo')
  }
  assert.ok(await echo(`api.text('sau một triệu ngày trong lọ có bao nhiêu', 10, 40, { size: 10 })`))
  assert.ok(!(await echo(`api.text('mỗi ngày thêm ba đồng vào lọ', 10, 40, { size: 10 })`)))
  assert.ok(!(await echo(`api.tracked('SAU MỘT TRIỆU NGÀY TRONG LỌ', 10, 40, { size: 10 })`)))
})

test('portrait balance, reels safe margins and short-side text minimum', options, async t => {
  const { checkLayout } = await import('../scripts/check-layout.mjs')
  const f = fixture(t, '')
  const run = async (body, episode = false) => {
    fs.writeFileSync(f.scene, `export const meta = { id: 'scene', durationSec: 1, width: 1080, height: 1920, fps: 10 }\nexport function draw(ctx, t, api) { ${body} }\n`)
    const unique = path.join(f.root, `${Math.random()}.mjs`)
    fs.copyFileSync(f.scene, unique)
    return checkLayout(unique, episode ? { episodeDir: f.root } : {})
  }
  assert.ok((await run('ctx.fillRect(370, 500, 200, 200)')).warnings.some(x => x.type === 'off-centre'))
  assert.ok(!(await run('ctx.fillRect(440, 500, 200, 200)')).warnings.some(x => x.type === 'off-centre'))
  assert.ok(!(await run("api.text('body', 400, 900, { size: 28 })")).issues.some(x => x.type === 'small-text'))
  assert.ok((await run("api.text('body', 400, 900, { size: 27 })")).issues.some(x => x.type === 'small-text'))
  fs.writeFileSync(path.join(f.root, 'production.json'), JSON.stringify({ mode: 'silent', voiceOver: false, frame: { width: 1080, height: 1920, fps: 10, platform: 'reels' } }))
  assert.ok((await run("api.text('body', 400, 1500, { size: 30 })", true)).issues.some(x => x.type === 'outside-safe-area'))
})
