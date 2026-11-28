import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { recordFeedback, openFeedback, parseFeedbackTime } from '../scripts/lib/feedback.mjs'

const put = (root, name, value) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }

test('feedback maps time to scene and cue, persists a regression, and tracks edits', t => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'feedback-'))
  t.after(() => fs.rmSync(data, { recursive: true, force: true }))
  const root = path.join(data, 'projects/p/episodes/e')
  put(root, 'production.json', {})
  put(root, 'exports/master.mp4', 'master')
  put(root, 'narration.md', 'original')
  put(root, 'scenes/a.mjs', 'first')
  put(root, 'scenes/b.mjs', 'second')
  put(root, 'timeline.json', { scenes: [{ id: 'a', source: 'scenes/a.mjs', startSec: 0, durationSec: 10 }, { id: 'b', source: 'scenes/b.mjs', startSec: 10, durationSec: 20 }] })
  put(root, 'visual-cues.json', { scenes: [{ id: 'b', cues: [{ id: 'one', absoluteSec: 10 }, { id: 'two', absoluteSec: 13 }] }] })
  const visual = recordFeedback(root, { at: '0:14', note: 'move hero', kind: 'visual' })
  const narration = recordFeedback(root, { at: 15, note: 'unclear', kind: 'narration' })
  assert.equal(visual.sceneId, 'b'); assert.equal(visual.cueId, 'two')
  assert.equal(narration.atSec, 15)
  const rows = fs.readFileSync(path.join(data, 'library/regressions.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(rows.length, 2); assert.equal(rows[0].note, 'move hero'); assert.equal(rows[0].masterSha256, visual.masterSha256)
  assert.equal(openFeedback(root).length, 2)
  put(root, 'scenes/a.mjs', 'unrelated'); assert.equal(openFeedback(root).length, 2)
  put(root, 'scenes/b.mjs', 'changed'); assert.deepEqual(openFeedback(root).map(item => item.id), [narration.id])
  put(root, 'narration.md', 'revised'); assert.equal(openFeedback(root).length, 0)
  assert.throws(() => recordFeedback(root, { at: 30, note: 'outside' }), /outside/)
  assert.throws(() => parseFeedbackTime('1:60'), /timestamp/)
})
