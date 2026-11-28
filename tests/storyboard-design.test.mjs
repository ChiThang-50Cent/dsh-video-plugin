import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { storyboardDesignIssues } from '../scripts/lib/storyboard-design.mjs'
import { storyboardApprovalState, writeStoryboardApproval } from '../scripts/lib/storyboard-approval.mjs'
import { episodeStatus, episodePrompt } from '../scripts/studio-status.mjs'
import { validateEpisode } from '../scripts/validate-episode.mjs'
import { writeFixtureStyle } from './helpers/episode-fixtures.mjs'
import { recordGate } from '../scripts/lib/agent-gates.mjs'

function fixture(t, mode = 'narrated') {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-gate-'))
  t.after(() => fs.rmSync(data, { recursive: true, force: true }))
  writeFixtureStyle(data)
  const root = path.join(data, 'projects', 'series', 'episodes', 'ep')
  fs.mkdirSync(path.join(root, 'audio'), { recursive: true })
  const write = (name, value) => fs.writeFileSync(path.join(root, name), JSON.stringify(value))
  write('production.json', { mode })
  write('audio/segments.json', { segments: [{ id: 'seg-1', text: 'The coins form a tall staircase on the table.' }] })
  write('audio/manifest.json', { chunks: [] })
  write('timeline.json', { durationSec: 2, scenes: [{ id: 'scene-one', startSec: 0, durationSec: 2, source: 'scenes/missing.mjs' }] })
  return { root, write }
}
const good = () => ({ scenes: [{ id: 'scene-one', reuseClass: 'C', beat: 'build', hero: 'coin staircase', placementScale: 'Centered, filling half the frame', composition: 'centered hero', transitionFromPrevious: 'Open on the empty table', visualGoal: 'show the coins', visualSpec: 'Coin columns rise in sequence to form a staircase across the table.', cues: [{ id: 'reveal', segmentId: 'seg-1', expectedVisual: 'Columns rise into a staircase.', onScreenText: ['10'], draws: ['shape'], timeSec: 0 }] }] })

test('design checks hero, detailed spec, narration echoes, quotations and labels', t => {
  const { root, write } = fixture(t)
  const story = good(), scene = story.scenes[0], cue = scene.cues[0]
  write('storyboard.json', story)
  assert.deepEqual(storyboardDesignIssues(root), [])
  delete scene.hero; scene.visualSpec = ' show   THE coins '; cue.expectedVisual = 'The coins form a tall staircase'; cue.onScreenText = ['the coins form a tall staircase']
  write('storyboard.json', story)
  assert.deepEqual(storyboardDesignIssues(root).map(issue => issue.type), ['hero', 'visualSpec', 'expectedVisual', 'onScreenText'])
  cue.expectedVisual = '“a drawing”'; delete cue.onScreenText
  write('storyboard.json', story)
  assert.deepEqual(storyboardDesignIssues(root).map(issue => issue.type), ['hero', 'visualSpec', 'expectedVisual', 'onScreenText'])
})

test('design checks pixel geometry and quoted drawn labels against cue and scene text', t => {
  const { root, write } = fixture(t)
  const story = good(), scene = story.scenes[0], cue = scene.cues[0]
  scene.placementScale = 'At x=200 and (120, 340), 40 px wide'
  scene.visualSpec = 'A staircase rises with label "Total" and nhãn “Thiếu” beneath it.'
  cue.expectedVisual = 'The staircase draws label "Total" at y=100.'
  write('storyboard.json', story)
  let issues = storyboardDesignIssues(root)
  assert.equal(issues.filter(issue => issue.type === 'pixelGeometry').length, 2)
  assert.equal(issues.filter(issue => issue.type === 'drawnLabel').length, 3)
  scene.placementScale = 'At x=50% and 40% wide within the safe area'
  scene.onScreenText = ['Thiếu']
  cue.expectedVisual = 'The staircase draws label "Total" within the safe area.'
  cue.onScreenText = ['Total']
  write('storyboard.json', story)
  issues = storyboardDesignIssues(root)
  assert.deepEqual(issues, [])
  cue.onScreenText = []
  write('storyboard.json', story)
  assert.equal(storyboardDesignIssues(root).filter(issue => issue.type === 'drawnLabel' && issue.cueId === cue.id).length, 1)
})

test('design rejects text heroes without rejecting secondary labels', t => {
  const { root, write } = fixture(t)
  write('production.json', { mode: 'narrated', language: 'vi' })
  const story = good(), scene = story.scenes[0], cue = scene.cues[0]
  for (const visual of ['Nhãn ἄτοπος đóng xuống cột phải', 'Chữ xuất hiện', 'Dòng chữ hiện ra', 'Tiêu đề đổi màu', 'Từ khóa xuất hiện', 'Chú thích hiện ra', 'The label appears', 'A caption changes', 'Title appears', 'Word changes']) {
    cue.expectedVisual = visual
    write('storyboard.json', story)
    const issue = storyboardDesignIssues(root).find(item => item.type === 'expectedVisual')
    assert.equal(issue?.cueId, cue.id, visual)
    assert.match(issue.message, /drawn object/)
  }
  for (const visual of ['Con dấu numeri absurdi đóng chéo lên dòng ấy', 'Bàn cân nghiêng, nhãn NỢ bên dưới', 'Từ góc trái, mũi tên bay vào giữa']) {
    cue.expectedVisual = visual
    write('storyboard.json', story)
    assert.deepEqual(storyboardDesignIssues(root), [], visual)
  }
  scene.hero = 'Nhãn ἄτοπος'
  write('storyboard.json', story)
  assert.match(storyboardDesignIssues(root).find(item => item.type === 'hero')?.message ?? '', /drawn object/)
})

test('design requires composition and detects consecutive repeated families', t => {
  const { root, write } = fixture(t)
  const scene = good().scenes[0]
  const story = { scenes: Array.from({ length: 6 }, (_, i) => ({ ...scene, id: `scene-${i + 1}` })) }
  story.scenes[1].composition = ' Centered  HERO '
  story.scenes[4].composition = 'split comparison'
  write('storyboard.json', story)
  assert.deepEqual(storyboardDesignIssues(root).filter(issue => issue.type === 'composition').map(issue => issue.sceneId), ['scene-4'])
  story.scenes[2].composition = '  '
  delete story.scenes[4].composition
  story.scenes[5].composition = 42
  write('storyboard.json', story)
  assert.deepEqual(storyboardDesignIssues(root).filter(issue => issue.type === 'composition').map(issue => issue.sceneId), ['scene-3', 'scene-5', 'scene-6'])
})

test('design rejects missing and unknown beat ids', t => {
  const { root, write } = fixture(t)
  const story = good()
  delete story.scenes[0].beat
  write('storyboard.json', story)
  assert.ok(storyboardDesignIssues(root).some(issue => issue.type === 'beat'))
  story.scenes[0].beat = 'unknown'
  write('storyboard.json', story)
  assert.ok(storyboardDesignIssues(root).some(issue => issue.type === 'beat'))
})

test('design binds catalog reuse to beat, style and retirement', t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'storyboard-reuse-'))
  t.after(() => fs.rmSync(data, { recursive: true, force: true }))
  const root = path.join(data, 'projects', 'series', 'episodes', 'ep')
  fs.mkdirSync(root, { recursive: true })
  fs.mkdirSync(path.join(data, 'library'), { recursive: true })
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ mode: 'silent' }))
  const story = good()
  Object.assign(story.scenes[0], { reuseClass: 'B', reuseFrom: 'example' })
  fs.writeFileSync(path.join(root, 'storyboard.json'), JSON.stringify(story))
  const catalog = entry => fs.writeFileSync(path.join(data, 'library/catalog.json'), JSON.stringify({ entries: [entry] }))
  catalog({ id: 'example', beat: 'build', visualStyle: 'default' })
  assert.equal(storyboardDesignIssues(root).filter(issue => issue.type === 'reuseFrom').length, 0)
  catalog({ id: 'example', beat: 'title', visualStyle: 'other', retired: { reason: 'old' } })
  assert.equal(storyboardDesignIssues(root).filter(issue => issue.type === 'reuseFrom').length, 3)
})

test('status routes design, approval, scenes; edits invalidate approval', async t => {
  const { root, write } = fixture(t, 'silent')
  const story = good()
  write('production.json', { mode: 'silent', approval: 'supervised', frame: { width: 1080, height: 1920, fps: 30, platform: 'reels' } })
  delete story.scenes[0].hero
  write('storyboard.json', story)
  let status = await episodeStatus(root)
  assert.equal(status.stage, 'storyboard design')
  assert.match(await episodePrompt(status), /check-storyboard/)
  story.scenes[0].hero = 'coin staircase'; write('storyboard.json', story)
  status = await episodeStatus(root)
  assert.equal(status.stage, 'storyboard approval')
  assert.match(await episodePrompt(status), /preview-storyboard.*--approve/)
  const preview = spawnSync(process.execPath, ['scripts/preview-storyboard.mjs', root], { encoding: 'utf8' })
  assert.equal(preview.status, 0, preview.stderr)
  assert.match(fs.readFileSync(preview.stdout.trim(), 'utf8'), /coin staircase[\s\S]*Drawn change[\s\S]*On-screen text/)
  const previewText = fs.readFileSync(preview.stdout.trim(), 'utf8')
  assert.match(previewText, /## Frame[\s\S]*1080×1920@30, reels[\s\S]*Safe margins px:[\s\S]*Centre x = 540/)
  assert.notEqual(spawnSync(process.execPath, ['scripts/preview-storyboard.mjs', root, '--approve']).status, 0)
  assert.match((await validateEpisode(root, { release: true })).release.errors.join('\n'), /storyboard approval/)
  writeStoryboardApproval(root, 'test')
  assert.equal((await episodeStatus(root)).stage, 'scenes and layout')
  story.scenes[0].visualSpec += ' The columns then settle.'; write('storyboard.json', story)
  assert.equal(storyboardApprovalState(root).ok, false)
  assert.equal((await episodeStatus(root)).stage, 'storyboard approval')
  write('production.json', { mode: 'silent', approval: 'autonomous' })
  assert.equal((await episodeStatus(root)).stage, 'storyboard review')
  recordGate(root, { gate: 'storyboard', reviewer: 'fixture-reviewer', status: 'pass' })
  assert.equal((await episodeStatus(root)).stage, 'scenes and layout')
  delete story.scenes[0].hero; write('storyboard.json', story)
  assert.equal((await episodeStatus(root)).stage, 'storyboard design')
})
