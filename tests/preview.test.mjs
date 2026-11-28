import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { previewNarration } from '../scripts/preview-narration.mjs'

function episodeWithClips(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'audio', 'narration'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'qa'))
  const ids = ['seg-001', 'seg-002', 'seg-003']
  const chunks = ids.map((id) => {
    const file = path.join(dir, 'audio', 'narration', `${id}.wav`)
    assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', '-ar', '48000', '-y', file]).status, 0)
    return { id, path: `audio/narration/${id}.wav`, durationSec: 1, sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') }
  })
  fs.writeFileSync(path.join(dir, 'audio', 'segments.json'), JSON.stringify({ segments: [
    { id: 'seg-001', paragraphStart: true, text: 'Một.' },
    { id: 'seg-002', paragraphStart: false, text: 'Hai.' },
    { id: 'seg-003', paragraphStart: true, text: 'Ba.' },
  ] }))
  fs.writeFileSync(path.join(dir, 'audio', 'manifest.json'), JSON.stringify({ engine: { voice: 'Hải Đăng', settings: { tempo: 1.15 } }, chunks }))
  fs.writeFileSync(path.join(dir, 'qa', 'speech.json'), JSON.stringify({ segments: [
    { id: 'seg-001', sha256: chunks[0].sha256, status: 'PASS' },
    { id: 'seg-002', sha256: chunks[1].sha256, status: 'FAIL' },
    { id: 'seg-003', sha256: '0'.repeat(64), status: 'PASS' },
  ] }))
  return dir
}

test('preview places clips with sentence and paragraph pauses and flags clips without a current PASS', (t) => {
  const dir = episodeWithClips(t)
  const result = previewNarration(dir, { gap: 0.4, paragraphGap: 1 })
  assert.deepEqual(result.clips.map((clip) => [clip.id, clip.startSec, clip.speech]), [['seg-001', 0, 'PASS'], ['seg-002', 1.4, 'FAIL'], ['seg-003', 3.4, 'UNCHECKED']])
  assert.deepEqual(result.flagged, ['seg-002', 'seg-003'])
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', result.audio], { encoding: 'utf8' })
  assert.ok(Math.abs(Number(probe.stdout) - 4.4) < 0.1, probe.stdout)
  assert.match(fs.readFileSync(result.cueSheet, 'utf8'), /seg-002 at 0:01\.4 \(FAIL\)/)
})

test('preview refuses a clip that changed after synthesis', (t) => {
  const dir = episodeWithClips(t)
  fs.appendFileSync(path.join(dir, 'audio', 'narration', 'seg-002.wav'), Buffer.alloc(4))
  assert.throws(() => previewNarration(dir), /seg-002\.wav changed after synthesis/)
})
