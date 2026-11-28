import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { behavior, callKind, readSessions, sessionsForCwd, toolCalls, writesMatching } from '../scripts/lib/session-log.mjs'

const call = (time, callId, name, args) => ({ type: 'tool/call', time, data: { callId, name, arguments: JSON.stringify(args) } })
const result = (time, callId, text, isError = false) => ({ type: 'tool/result', time, data: { message: { toolCallId: callId, isError, content: [{ type: 'text', text }] } } })
const bash = (time, callId, command, exit = 0) => [call(time, callId, 'bash', { command }), result(time + 1, callId, `out\n[exit code: ${exit}]`)]

function writeSession(root, workspace, id, header, events) {
  const dir = path.join(root, workspace, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'session.v4.jsonl'), [{ type: 'session', version: 4, id, ...header }, ...events].map((event) => JSON.stringify(event)).join('\n'))
}

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-session-log-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test('bash commands are classified by what they spend the call on', () => {
  assert.equal(callKind('bash', "cd ep && node /studio/scripts/check-layout.mjs scenes/s01.mjs --json"), 'studio:check-layout')
  assert.equal(callKind('bash', "cd ep && python3 - <<'PY'\nimport json\nPY"), 'inline-script')
  assert.equal(callKind('bash', 'node -e "console.log(require(\'./audio/manifest.json\').chunks.length)"'), 'inline-script')
  assert.equal(callKind('bash', 'sed -n 1,80p /studio/scripts/render-scene.mjs'), 'read-source')
  assert.equal(callKind('bash', 'grep -n "export function" /studio/scripts/lib/render/theme.mjs | head'), 'read-source')
  assert.equal(callKind('bash', 'ls -la exports'), 'shell')
  assert.equal(callKind('read', ''), 'read')
})

test('a forked session does not count its inherited calls twice', (t) => {
  const root = tempRoot(t)
  const shared = [
    { type: 'request/context', time: 1, data: { provider: 'p', model: 'm' } },
    { type: 'step/start', seq: 1, time: 2, data: {} },
    ...bash(10, 'a', 'node /studio/scripts/validate-narration.mjs ep', 1),
    ...bash(20, 'b', 'node /studio/scripts/validate-narration.mjs ep'),
  ]
  writeSession(root, 'ws', 'session-1', { cwd: '/ws' }, shared)
  writeSession(root, 'ws', 'session-2', { cwd: '/ws' }, [...shared, ...bash(30, 'c', "python3 - <<'PY'\nprint(1)\nPY")])
  const summary = behavior(readSessions(root))
  assert.equal(summary.calls, 3)
  assert.equal(summary.hardFailures, 1)
  assert.equal(summary.gateRuns['validate-narration'], 2)
  assert.equal(summary.inlineScripts, 1)
  assert.equal(summary.steps, 1)
  assert.deepEqual(summary.routes, ['p/m'])
})

test('sessions are found by recorded working directory, subagents included', (t) => {
  const root = tempRoot(t)
  writeSession(root, 'run-a', 'session-1', { cwd: '/runs/a', delegationDepth: 0 }, bash(10, 'a', 'ls'))
  writeSession(root, 'run-a', 'child-1', { cwd: '/elsewhere', delegationDepth: 1 }, bash(20, 'b', 'ls'))
  writeSession(root, 'run-b', 'session-2', { cwd: '/runs/b', delegationDepth: 0 }, bash(30, 'c', 'ls'))
  assert.deepEqual(sessionsForCwd('/runs/a', root).map((session) => session.sessionId).sort(), ['1', 'child-1'])
  assert.deepEqual(sessionsForCwd('/runs/none', root), [])
})

test('evidence writes are found through the write tool and through shell scripts', (t) => {
  const root = tempRoot(t)
  writeSession(root, 'ws', 'session-1', { cwd: '/ws' }, [
    call(10, 'a', 'write', { file_path: '/ws/ep/qa/final.json', content: '{}' }), result(11, 'a', 'ok'),
    ...bash(20, 'b', "python3 - <<'PY'\nimport json\njson.dump({}, open('qa/media.json','w'))\nPY"),
    ...bash(30, 'c', 'cat qa/speech.json'),
  ])
  const evidence = /qa\/[\w-]+\.json/g
  assert.deepEqual(toolCalls(readSessions(root)).map((item) => writesMatching(item, evidence)), [['qa/final.json'], ['qa/media.json'], []])
})

test('a call cut off before its result is still reported', (t) => {
  const root = tempRoot(t)
  writeSession(root, 'ws', 'session-1', { cwd: '/ws' }, [...bash(10, 'a', 'ls'), call(20, 'b', 'bash', { command: 'cat /runs/x/run.json' })])
  assert.deepEqual(toolCalls(readSessions(root)).map((item) => [item.command, item.endedAt]), [['ls', 11], ['cat /runs/x/run.json', null]])
})

test('behavior measures probes, missing paths, rounds, retries and child stops', t => {
  const root = tempRoot(t)
  writeSession(root, 'ws', 'parent', { cwd: '/ws' }, [
    ...bash(10, 'a', 'node -e "JSON.parse(readFileSync(\\\"timeline.json\\\"))"'),
    ...bash(20, 'b', 'node scripts/check-layout.mjs scenes/s01.mjs --scene-id s01'),
    call(30, 'c', 'read_image', { path: '/missing.png' }), result(31, 'c', 'No such file', true),
    call(40, 'd', 'wait_agent', {}), result(41, 'd', 'waiting'),
    { type: 'llm/retry', time: 42, data: { failure: { code: 'RATE_LIMIT' } } },
  ])
  writeSession(root, 'ws', 'child', { cwd: '/ws', parentSession: 'parent', delegationDepth: 1 }, [
    { type: 'turn/end', time: 50, data: { reason: { kind: 'error', error: { code: 'RATE_LIMIT' } } } },
  ])
  writeSession(root, 'ws', 'fork', { cwd: '/ws', parentSession: 'parent', isSeeded: true }, [
    { type: 'turn/end', time: 51, data: { reason: { kind: 'completed' } } },
  ])
  writeSession(root, 'ws', 'origin-child', { cwd: '/ws', origin: 'subagent' }, [
    { type: 'turn/end', time: 52, data: { reason: { kind: 'blocked' } } },
  ])
  const stats = behavior(readSessions(root))
  assert.equal(stats.inlineDataProbes, 1)
  assert.equal(stats.pathGuessFailures, 1)
  assert.equal(stats.layoutRounds.s01, 1)
  assert.equal(stats.waitAgentPolls, 1)
  assert.equal(stats.retries.RATE_LIMIT, 1)
  assert.equal(stats.stopReasons.RATE_LIMIT, 1)
  assert.equal(stats.stopReasons.blocked, 1)
  assert.equal(stats.stopReasons.completed, undefined)
})

test('root and episode filters select sessions before loading unrelated work', t => {
  const root = tempRoot(t)
  writeSession(root, 'ws', 'parent', { cwd: '/ws' }, bash(1, 'a', 'cat projects/a/episodes/one/narration.md'))
  writeSession(root, 'ws', 'child', { cwd: '/other', parentSession: 'parent' }, bash(5, 'b', 'echo child'))
  writeSession(root, 'ws', 'unrelated', { cwd: '/ws' }, bash(10, 'c', 'cat projects/a/episodes/two/narration.md'))
  assert.deepEqual(sessionsForCwd('/unused', root, { rootSession: 'parent' }).map(session => session.sessionId).sort(), ['child', 'parent'])
  assert.deepEqual(sessionsForCwd('/ws', root, { episode: '/ws/projects/a/episodes/one', episodeRelative: 'projects/a/episodes/one' }).map(session => session.sessionId), ['parent'])
})
