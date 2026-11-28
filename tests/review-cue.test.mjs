import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { assignShards, cueReviewShards, shardRows } from '../scripts/lib/cue-review.mjs'

const script = fileURLToPath(new URL('../scripts/review-cue.mjs', import.meta.url))
function fixture(t, count = 2) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'review-cue-cli-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'qa'))
  fs.mkdirSync(path.join(root, 'review'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ mode: 'narrated' }))
  fs.writeFileSync(path.join(root, 'storyboard.json'), JSON.stringify({ scenes: [{ id: 'scene', beat: 'unknown' }] }))
  const rows = Array.from({ length: count }, (_, i) => {
    const contactSheetPath = `review/${i}.png`
    fs.writeFileSync(path.join(root, contactSheetPath), 'image')
    return { sceneId: 'scene', cueId: `cue${i}`, phrase: `phrase ${i}`, expectedVisual: 'red circle', cueAbsoluteSec: 2, clipStartSec: 1, frameTimesSec: [0.5, 1, 1.8, 2], contactSheetPath, status: 'PENDING' }
  })
  assignShards(rows)
  fs.writeFileSync(path.join(root, 'qa/cue-review.json'), JSON.stringify({ status: 'PENDING', round: 1, rows }))
  const started = ['1-r1', '1-r1-retry', '1-r1-final', '1-r2', '1-r2-retry', '1-r2-retry-a1', '1-r3-a2', '2-r1', '4-r1']
  fs.writeFileSync(path.join(root, 'qa/runs.jsonl'), started.map(name => `${JSON.stringify({ kind: 'child-start', name: `cue-review-${name}` })}\n`).join(''))
  const read = () => JSON.parse(fs.readFileSync(path.join(root, 'qa/cue-review.json')))
  return { root, read }
}
const run = (root, ...args) => spawnSync(process.execPath, [script, root, ...args], { encoding: 'utf8' })
const record = (cue, at = '1', reviewer = 'cue-review-1-r1') => ['record', '--cue', `scene/${cue}`, '--reviewer', reviewer, '--at', at, '--hero', 'pass', '--text', 'pass', '--legible', 'pass', '--style', 'pass', '--seen', `disk ${cue}`, '--timing', 'appears on cue', '--note', `clear ${cue}`]

test('next, skip, record and top-level status', t => {
  const { root, read } = fixture(t)
  let result = run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1', '--count', '1')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /cue scene\/cue0/)
  assert.match(result.stdout, /phrase: phrase 0/)
  assert.match(result.stdout, /frame times \(clip seconds\):/)
  assert.match(result.stdout, /golden style sheets/)
  assert.doesNotMatch(result.stdout, /cue scene\/cue1/)
  assert.equal(run(root, 'skip', '--cue', 'scene/cue0', '--reviewer', 'cue-review-1-r1', '--reason', 'blank').status, 0)
  assert.deepEqual(read().rows[0].skippedBy, ['cue-review-1-r1'])
  assert.doesNotMatch(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1').stdout, /cue scene\/cue0/)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1-retry').stderr, /claimed by/)
  assert.match(run(root, 'status').stdout, /skipped: scene\/cue0 \(cue-review-1-r1\)/)
  assert.equal(run(root, ...record('cue0')).status, 0)
  assert.equal(read().status, 'PENDING')
  assert.notEqual(run(root, ...record('cue0')).status, 0)
  assert.equal(run(root, ...record('cue1', '2')).status, 0)
  assert.equal(read().rows[1].status, 'FAIL')
  assert.equal(read().status, 'FAIL')
  assert.match(run(root, 'status').stdout, /shard 1: 0 of 2 pending/)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1').stdout, /DONE shard 1/)
  assert.equal(run(root, ...record('cue1', '1.8'), '--replace').status, 0)
  assert.equal(read().status, 'PASS')
})

test('record validates independent reviewer, frame, observations and verdicts', t => {
  const { root, read } = fixture(t, 1)
  assert.notEqual(run(root, ...record('cue0', '1', 'main')).status, 0)
  assert.notEqual(run(root, ...record('cue0', '1.2')).status, 0)
  const invalid = record('cue0'); invalid[invalid.indexOf('--seen') + 1] = 'A RED CIRCLE appears'
  assert.notEqual(run(root, ...invalid).status, 0)
  const invalidVerdict = record('cue0'); invalidVerdict[invalidVerdict.indexOf('--hero') + 1] = 'maybe'
  assert.notEqual(run(root, ...invalidVerdict).status, 0)
  assert.equal(read().rows[0].status, 'PENDING')
  const fail = record('cue0'); fail[fail.indexOf('--legible') + 1] = 'fail'
  assert.equal(run(root, ...fail).status, 0)
  assert.equal(read().status, 'FAIL')
})

test('shards are contiguous, balanced and bounded; next serves at most three cues', t => {
  const { root, read } = fixture(t, 37)
  const info = cueReviewShards(root)
  assert.deepEqual(info.shards.map(s => s.total), [9, 9, 9, 10])
  assert.equal(info.pending, 37)
  assert.deepEqual(shardRows(read().rows, 2).map(row => row.cueId), Array.from({ length: 9 }, (_, i) => `cue${i + 9}`))
  const output = run(root, 'next', '--shard', '2', '--reviewer', 'cue-review-2-r1').stdout
  assert.deepEqual([...output.matchAll(/cue scene\/(cue\d+)\b/g)].map(match => match[1]), ['cue9', 'cue10', 'cue11'])
  assert.notEqual(run(root, 'next', '--shard', '2', '--reviewer', 'cue-review-2-r1', '--count', '4').status, 0)
  assert.notEqual(run(root, 'next', '--shard', '5', '--reviewer', 'cue-review-2-r1').status, 0)
})

test('concurrent record processes retain both updates', async t => {
  const { root, read } = fixture(t, 25)
  const child = args => new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, [script, root, ...args])
    let stderr = ''
    proc.stderr.on('data', data => { stderr += data })
    proc.on('error', reject)
    proc.on('close', code => resolve({ code, stderr }))
  })
  const results = await Promise.all([child(record('cue0')), child(record('cue24', '1', 'cue-review-4-r1'))])
  for (const result of results) assert.equal(result.code, 0, result.stderr)
  assert.equal(read().rows[0].status, 'PASS')
  assert.equal(read().rows[24].status, 'PASS')
  assert.equal(read().status, 'PENDING')
})

test('skipped-only shard requests a different reviewer', t => {
  const { root } = fixture(t, 1)
  assert.equal(run(root, 'skip', '--cue', 'scene/cue0', '--reviewer', 'cue-review-1-r1', '--reason', 'tool error').status, 0)
  const next = run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1')
  assert.equal(next.status, 0)
  assert.match(next.stdout, /SKIPPED shard 1: scene\/cue0/)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1-retry').stderr, /claimed by/)
})

test('only pending rows receive stable shards and reviewer IDs are constrained', t => {
  const rows = Array.from({ length: 19 }, (_, i) => ({ status: i < 3 ? 'PASS' : 'PENDING' }))
  assignShards(rows)
  assert.deepEqual(rows.slice(0, 3).map(row => row.shard), [undefined, undefined, undefined])
  assert.deepEqual(rows.slice(3).map(row => row.shard), [...Array(8).fill(1), ...Array(8).fill(2)])
  const { root, read } = fixture(t, 16)
  const shards = read().rows.map(row => row.shard)
  assert.equal(run(root, ...record('cue0')).status, 0)
  assert.deepEqual(read().rows.map(row => row.shard), shards)
  for (const command of [
    ['next', '--shard', '1', '--reviewer', 'cue-review-5'],
    ['skip', '--cue', 'scene/cue1', '--reviewer', 'cue-review-1-r1-final', '--reason', 'test'],
    record('cue1', '1', 'reviewer'),
  ]) assert.match(run(root, ...command).stderr, /reviewer must match/)
  assert.match(run(root, 'next', '--shard', '2', '--reviewer', 'cue-review-1-r1').stderr, /reviews shard 1, not 2/)
  assert.match(run(root, ...record('cue8', '1', 'cue-review-1-r1')).stderr, /belongs to shard 2/)
  assert.match(run(root, 'skip', '--cue', 'scene/cue8', '--reviewer', 'cue-review-1-r1-retry', '--reason', 'test').stderr, /belongs to shard 2/)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r2').stderr, /must use round 1/)
  assert.match(run(root, ...record('cue1', '1', 'cue-review-1-r2')).stderr, /must use round 1/)
  assert.match(run(root, 'skip', '--cue', 'scene/cue1', '--reviewer', 'cue-review-1-r2-retry', '--reason', 'test').stderr, /must use round 1/)
  assert.equal(read().rows[8].status, 'PENDING')
})

test('shard claims reject other reviewers until expiry or completion', t => {
  const { root, read } = fixture(t, 2)
  const first = 'cue-review-1-r1', retry = `${first}-retry`
  assert.equal(run(root, 'next', '--shard', '1', '--reviewer', first).status, 0)
  assert.match(run(root, ...record('cue0', '1', retry)).stderr, /claimed by/)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', retry).stderr, /claimed by/)
  const report = read()
  report.claims[1].claimedAtMs = Date.now() - 15 * 60 * 1000
  fs.writeFileSync(path.join(root, 'qa/cue-review.json'), JSON.stringify(report))
  assert.equal(run(root, 'next', '--shard', '1', '--reviewer', retry).status, 0)
  assert.equal(run(root, ...record('cue0', '1', retry)).status, 0)
  assert.equal(run(root, ...record('cue1', '1', retry)).status, 0)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', first).stdout, /DONE/)
  assert.equal(read().claims[1], undefined)
})

test('brief binds shard, reviewer and current round, accepting the dispatcher attempt suffix', t => {
  const { root, read } = fixture(t)
  const report = read()
  report.round = 3
  fs.writeFileSync(path.join(root, 'qa/cue-review.json'), JSON.stringify(report))
  const result = run(root, 'brief', '--shard', '1', '--reviewer', 'cue-review-1-r3-a2')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /shard 1.*cue-review-1-r3-a2.*Round 3/)
  assert.doesNotMatch(result.stdout, /\{\{|\}\}|SHARD|NAME/)
  assert.match(result.stdout, /run next again until DONE/)
  report.round = 2
  fs.writeFileSync(path.join(root, 'qa/cue-review.json'), JSON.stringify(report))
  assert.match(run(root, 'brief', '--shard', '1', '--reviewer', 'cue-review-1-r2-retry-a1').stdout, /Review every cue next prints/)
})

test('only a running reviewer that studio_dispatch started may record', t => {
  const { root } = fixture(t)
  assert.match(run(root, 'next', '--shard', '1', '--reviewer', 'cue-review-1-r1-a1').stderr, /not started by studio_dispatch/)
  fs.appendFileSync(path.join(root, 'qa/runs.jsonl'), `${JSON.stringify({ kind: 'child', name: 'cue-review-1-r1', stopReason: 'completed' })}\n`)
  assert.match(run(root, ...record('cue0')).stderr, /has finished/)
})
