import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { finalReport } from '../scripts/final-report.mjs'

const put = (root, name, value) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }

test('final report identifies fixed cues and unverified speech', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'final-report-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  put(root, 'production.json', {})
  put(root, 'exports/master.mp4', 'master')
  put(root, 'timeline.json', { scenes: [{ id: 's', startSec: 0, durationSec: 20 }], audio: { segments: [{ id: 'line', startSec: 7 }] } })
  put(root, 'review/cue-review-history/old.json', { round: 1, rows: [{ sceneId: 's', cueId: 'c', status: 'FAIL' }] })
  put(root, 'qa/cue-review.json', { round: 2, rows: [{ sceneId: 's', cueId: 'c', status: 'PASS', cueAbsoluteSec: 5 }] })
  put(root, 'qa/speech.json', { segments: [{ id: 'line', verdict: 'asr-unverified', reason: 'uncertain' }] })
  const result = await finalReport(root, { dataRoot: root, validate: async () => ({ release: { status: 'PASS' } }) })
  const text = fs.readFileSync(result.path, 'utf8')
  assert.match(text, /0:05\.0 — fixed scene s, cue c/)
  assert.match(text, /0:07\.0 — asr-unverified speech line/)
  assert.match(text, /## Master speech\n\n- missing:/)
  assert.match(text, /## Rejected findings\n\n- None/)
  assert.match(text, /Release: PASS/)
  assert.match(text, /record-feedback\.mjs/)
  assert.ok(fs.existsSync(path.join(root, 'reports/retro.md')))
  assert.equal(fs.readFileSync(path.join(root, 'library/retro.jsonl'), 'utf8').trim().split('\n').length, 1)
})

test('known issue report works before a master exists and includes gate notes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-report-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  put(root, 'qa/blocked.json', { schemaVersion: 1, stage: 'synthesis', gate: 'audio', command: 'run synthesis', output: 'error', attempts: 2, reason: 'device unavailable', proposal: 'repair device', at: '2026-01-01T00:00:00Z' })
  put(root, 'qa/agent-gates/custom.json', { gate: 'custom', findings: [{ severity: 'note', quote: 'text', note: 'check this' }] })
  const result = await finalReport(root)
  const text = fs.readFileSync(result.path, 'utf8')
  assert.match(text, /No master yet/)
  assert.match(text, /Release: INCOMPLETE/)
  assert.match(text, /## Known issues/)
  for (const value of ['synthesis', 'audio', 'device unavailable', 'run synthesis', 'custom review note: check this']) assert.ok(text.includes(value))
  assert.equal(result.master, null)
})
