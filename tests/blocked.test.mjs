import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { readIssues, recordIssue, waived } from '../scripts/lib/issues.mjs'
import { validateEpisode } from '../scripts/validate-episode.mjs'
import { episodeStatus } from '../scripts/studio-status.mjs'
import { makeEpisode } from './helpers/episode-fixtures.mjs'

test('legacy block becomes an issue and status continues with archived resolution', async t => {
  const { dir } = makeEpisode(t, { narration: '# Example\n\nExample.', mode: 'silent' })
  const before = await episodeStatus(dir)
  const legacy = { schemaVersion: 1, stage: before.stage, gate: 'test', reason: 'persistent failure', output: 'diagnostic', command: 'test', attempts: 3, at: '2026-01-01T00:00:00Z' }
  await mkdir(path.join(dir, 'qa'), { recursive: true })
  await writeFile(path.join(dir, 'qa/blocked.json'), JSON.stringify(legacy))
  assert.equal((await episodeStatus(dir)).stage, before.stage)
  const issues = readIssues(dir)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].reason, legacy.reason)
  assert.equal(issues[0].status, 'open')
  const names = await readdir(path.join(dir, 'qa/blocked-history'))
  const archived = JSON.parse(await readFile(path.join(dir, 'qa/blocked-history', names[0]), 'utf8'))
  assert.equal(archived.resolution.by, 'auto')
  assert.equal(archived.resolution.note, 'converted to issue')
  await assert.rejects(readFile(path.join(dir, 'qa/blocked.json')), { code: 'ENOENT' })
  assert.equal(readIssues(dir).length, 1)
  const result = await validateEpisode(dir, { release: true })
  assert.match(result.warnings.join('\n'), /Known issue test.*persistent failure/)
  assert.ok(!result.release.errors.some(error => error.includes('persistent failure')))
})

test('issues are idempotent by gate, scope and reason', t => {
  const { dir } = makeEpisode(t, { narration: '# Example\n\nExample.', mode: 'silent' })
  const issue = { stage: 'check speech', gate: 'check-speech', scope: 'seg-001', reason: 'budget spent', output: 'latest take failed' }
  const first = recordIssue(dir, issue)
  assert.equal(recordIssue(dir, { ...issue, output: 'another diagnostic' }).id, first.id)
  assert.equal(readIssues(dir).length, 1)
  assert.equal(waived(dir, 'check-speech', 'seg-001'), true)
  assert.equal(waived(dir, 'check-speech', 'seg-002'), false)
})
