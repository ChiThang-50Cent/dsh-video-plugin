import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { appendRun, readRuns } from '../scripts/lib/runs-log.mjs'
import { episodeRetro, writeEpisodeRetro } from '../scripts/retro.mjs'

const cli = path.resolve('scripts/retro.mjs')

test('aggregates recurring diagnostics without leaking episode content', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const output = path.join(dir, 'lessons.json')
  for (const [i, secret] of ['secret first narration', 'secret second narration'].entries()) {
    const events = [{ type: 'session', id: `session-${i}`, cwd: dir, delegationDepth: 0 }]
    const lines = [
      `s0${i} overlap: text "${secret}" overlaps text "other secret" (42% of the smaller box)`,
      `s0${i} overlap: text "different words" overlaps text "another secret" (22% of the smaller box)`,
      'ERROR: review criteriaEvidence.accuracy must be an array',
      'NOTE: irrelevant boilerplate',
      `seg-001 FAIL | ${secret}`,
      ...(i === 0 ? ['seg-012 numbers: expected "1 2" heard "3"', 'seg-013 numbers: expected "4" heard "5"'] : ['numbers 6 7 -> 8']),
      `    at function (${secret})`,
      `"message": "${secret}"`,
      ...(i === 0 ? ['ERROR: unique failure'] : []),
    ]
    events.push({ type: 'tool/call', time: `2025-01-0${i + 1}T00:00:00Z`, data: { callId: `call-${i}`, name: 'bash', arguments: JSON.stringify({ command: 'node scripts/check-layout.mjs scene.mjs' }) } })
    events.push({ type: 'tool/result', time: `2025-01-0${i + 1}T00:00:01Z`, data: { message: { toolCallId: `call-${i}`, content: [{ type: 'text', text: lines.join('\n') }] } } })
    fs.writeFileSync(path.join(dir, `session-${i}.jsonl`), events.map(event => JSON.stringify(event)).join('\n') + '\n')
  }
  const result = spawnSync(process.execPath, [cli, '--sessions', dir, '--out', output, '--json'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const lessons = JSON.parse(fs.readFileSync(output, 'utf8'))
  assert.equal(lessons.schemaVersion, 1)
  assert.deepEqual(lessons.source, { sessions: 2, calls: 2 })
  assert.equal(lessons.scripts['check-layout'].medianRunsPerSession, 1)
  assert.deepEqual(lessons.scripts['check-layout'].failures, [
    { pattern: 'overlap: text <value> overlaps text <value> (<number> of the smaller box)', count: 4, sessions: 2 },
    { pattern: 'numbers: expected <value> heard <value>', count: 3, sessions: 2 },
  ])
  assert.doesNotMatch(JSON.stringify(lessons), /secret|unique failure|criteriaEvidence|NOTE/)
})

test('run records and recurring feedback produce a release retrospective', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'retro-episode-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const episode = path.join(root, 'projects/s/episodes/e')
  appendRun(episode, { kind: 'child', stage: 'scenes', stopReason: 'RATE_LIMIT', steps: 14, durationMs: 3000 })
  appendRun(episode, { kind: 'gate', stage: 'scenes', gate: 'check-layout', ok: false, codes: ['late-text'] })
  assert.equal(readRuns(episode).length, 2)
  assert.ok(readRuns(episode)[0].at)
  fs.mkdirSync(path.join(root, 'library'), { recursive: true })
  fs.writeFileSync(path.join(root, 'library/regressions.jsonl'), [{ episode: 'one', kind: 'opening' }, { episode: 'one', kind: 'opening' }, { episode: 'two', kind: 'opening' }].map(JSON.stringify).join('\n'))
  const result = episodeRetro(episode, { dataRoot: root, readSessions: false })
  assert.equal(result.summary.source, 'runs')
  assert.match(result.markdown, /RATE_LIMIT/)
  assert.match(result.markdown, /late-text/)
  assert.match(result.markdown, /Recurring feedback opening.*2 episodes/)
  writeEpisodeRetro(episode, { dataRoot: root, readSessions: false })
  assert.ok(fs.existsSync(path.join(episode, 'reports/retro.md')))
  assert.equal(fs.readFileSync(path.join(root, 'library/retro.jsonl'), 'utf8').trim().split('\n').length, 1)
})
