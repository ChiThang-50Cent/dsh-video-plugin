import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeEpisode } from './helpers/episode-fixtures.mjs'
import { writeStoryboardApproval } from '../scripts/lib/storyboard-approval.mjs'
import { recordGate } from '../scripts/lib/agent-gates.mjs'
import { dispatch } from '../scripts/lib/dispatch.mjs'
import { readRuns } from '../scripts/lib/runs-log.mjs'
import { readIssues } from '../scripts/lib/issues.mjs'

function sceneEpisode(t) {
  const { dir } = makeEpisode(t, { narration: '# Introduction\nA simple idea.\n', mode: 'silent', production: { sceneWorkers: true, frame: { width: 1080, height: 1920, fps: 30, platform: 'reels' } } })
  const ids = ['s01', 's02']
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ scenes: ids.map(id => ({ id, source: `scenes/${id}.mjs`, durationSec: 4 })) }))
  fs.writeFileSync(path.join(dir, 'storyboard.json'), JSON.stringify({ scenes: ids.map((id, i) => ({ id, reuseClass: 'C', beat: 'build', hero: 'a staircase', composition: i ? 'side-by-side' : 'full-frame diagram', visualSpec: 'A staircase of blocks grows across the scene one step at a time.' })) }))
  writeStoryboardApproval(dir, 'fixture')
  recordGate(dir, { gate: 'storyboard', reviewer: 'fixture', status: 'pass' })
  return dir
}

test('dispatcher bounds jobs, retries transient failures and records results', async t => {
  const dir = sceneEpisode(t)
  let active = 0, peak = 0
  const names = []
  let first = true
  const ctx = { subagents: { startActivation: async spec => {
    names.push(spec.name)
    peak = Math.max(peak, ++active)
    const result = first ? { stopReason: 'error', diagnostic: 'RATE_LIMIT' } : { stopReason: 'completed' }
    first = false
    active--
    return { result: Promise.resolve(result) }
  } } }
  const result = JSON.parse(await dispatch(ctx, { episode: dir }, { agent: {}, signal: new AbortController().signal }, { concurrency: 1, staggerMs: 0, maxRetries: 1 }))
  assert.equal(result.jobs.length, 2)
  assert.equal(peak, 1)
  assert.equal(new Set(names).size, 3)
  assert.ok(names.every(name => /^[a-z][a-z0-9-]{0,31}$/.test(name)))
  assert.equal(readRuns(dir).filter(row => row.retries === 1).length, 1)
  assert.equal(readRuns(dir).filter(row => row.kind === 'child').length, 3)
  assert.equal(readRuns(dir).filter(row => row.diagnostic === 'RATE_LIMIT').length, 1)
  assert.equal(fs.existsSync(path.join(dir, 'qa/blocked.json')), false)
})

test('permanent child failure records an issue without redispatching the failed gate', async t => {
  const dir = sceneEpisode(t)
  const ctx = { subagents: { startActivation: async () => ({ result: Promise.resolve({ stopReason: 'error', diagnostic: 'invalid preset' }) }) } }
  const result = JSON.parse(await dispatch(ctx, { episode: dir }, { agent: {}, signal: new AbortController().signal }, { concurrency: 1, staggerMs: 0, maxRetries: 1 }))
  assert.equal(result.jobs[0].outcome, 'error')
  assert.ok(readIssues(dir).some(issue => issue.output === 'invalid preset'))
  const again = JSON.parse(await dispatch(ctx, { episode: dir }, { agent: {}, signal: new AbortController().signal }, { staggerMs: 0 }))
  assert.equal(again.jobs.length, 0)
})

test('structured storyboard review is recorded as a gate', async t => {
  const dir = sceneEpisode(t)
  fs.unlinkSync(path.join(dir, 'qa/agent-gates/storyboard.json'))
  fs.rmSync(path.join(dir, 'qa/checkpoints/storyboard.json'), { force: true })
  fs.rmSync(path.join(dir, 'qa/runs.jsonl'), { force: true })
  let schema
  const ctx = { subagents: { startActivation: async spec => {
    schema = spec.outputSchema
    return { result: Promise.resolve({ stopReason: 'completed', structured: { status: 'pass', findings: [] } }) }
  } } }
  const result = JSON.parse(await dispatch(ctx, { episode: dir }, { agent: {}, signal: new AbortController().signal }, { staggerMs: 0 }))
  assert.equal(result.stage, 'storyboard review')
  assert.equal(schema.type, 'object')
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'qa/agent-gates/storyboard.json'))).status, 'pass')
})

test('failed checkpoint reviewer is waived and is not dispatched again', async t => {
  const dir = sceneEpisode(t)
  fs.unlinkSync(path.join(dir, 'qa/agent-gates/storyboard.json'))
  fs.rmSync(path.join(dir, 'qa/checkpoints/storyboard.json'), { force: true })
  fs.rmSync(path.join(dir, 'qa/runs.jsonl'), { force: true })
  let calls = 0
  const ctx = { subagents: { startActivation: async () => { calls++; return { result: Promise.resolve({ stopReason: 'error', diagnostic: 'invalid preset' }) } } } }
  const exec = { agent: {}, signal: new AbortController().signal }
  const result = JSON.parse(await dispatch(ctx, { episode: dir }, exec, { staggerMs: 0 }))
  assert.equal(result.stage, 'storyboard review')
  assert.notEqual(result.nextStage, 'storyboard review')
  assert.ok(readIssues(dir).some(issue => issue.gate === 'studio_dispatch' && issue.scope === 'storyboard:storyboard'))
  await dispatch(ctx, { episode: dir }, exec, { staggerMs: 0 })
  assert.equal(calls, 3, 'the second call authors two scene jobs, never repeats the failed reviewer')
})
