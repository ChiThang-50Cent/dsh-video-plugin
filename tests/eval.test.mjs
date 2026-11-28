import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { makeEpisode, writeFixtureStyle } from './helpers/episode-fixtures.mjs'
import { writeStoryboardApproval } from '../scripts/lib/storyboard-approval.mjs'
import { recordGate } from '../scripts/lib/agent-gates.mjs'

const runner = path.resolve('scripts/eval-run.mjs')
const narration = fs.readFileSync('tests/fixtures/narration-negative.md', 'utf8')
const episode = 'projects/series/episodes/episode'

function fixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-eval-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { dir } = makeEpisode(t, { narration, mode: 'silent' })
  const workspace = path.join(root, 'source')
  writeFixtureStyle(workspace)
  fs.mkdirSync(path.join(workspace, path.dirname(episode)), { recursive: true })
  fs.cpSync(dir, path.join(workspace, episode), { recursive: true })
  const ep = path.join(workspace, episode)
  fs.writeFileSync(path.join(ep, 'timeline.json'), JSON.stringify({ scenes: [{ id: 's01', source: 'scenes/s01.mjs', durationSec: 4 }] }))
  fs.writeFileSync(path.join(ep, 'storyboard.json'), JSON.stringify({ scenes: [{ id: 's01', reuseClass: 'C', beat: 'build', hero: 'a geometric staircase', composition: 'full-frame diagram', visualSpec: 'A geometric staircase grows one block at a time across the frame.' }] }))
  writeStoryboardApproval(ep, 'fixture-user')
  recordGate(ep, { gate: 'storyboard', reviewer: 'fixture-reviewer', status: 'pass' })
  fs.writeFileSync(path.join(ep, 'visual-cues.json'), JSON.stringify({ scenes: [{ id: 's01', cues: [{ id: 'cue-a', timeSec: 1, absoluteSec: 1 }] }] }))
  fs.mkdirSync(path.join(ep, 'scenes'), { recursive: true })
  fs.writeFileSync(path.join(ep, 'scenes/s01.mjs'), "throw new Error('before the turn')\n")
  const caseFile = path.join(root, 'case.json')
  fs.writeFileSync(caseFile, JSON.stringify({
    schemaVersion: 1, id: 'test-case', workspace: 'source', episode,
    prompt: 'Continue the current stage.', timeoutSec: 30,
    expect: { stageBefore: 'scenes and layout', stageAfter: ['scenes and layout'], untouched: ['narration.md', 'qa', 'audio'], ...overrides },
  }))
  const dsh = path.join(root, 'fake-dsh')
  fs.writeFileSync(dsh, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { prompt += chunk });
process.stdin.on('end', () => {
  fs.writeFileSync(process.env.FAKE_MARKER, prompt);
  if (process.env.FAKE_MUTATE) fs.appendFileSync(path.join(process.cwd(), process.env.FAKE_MUTATE), '\\nchanged');
  if (process.env.FAKE_SCENE) fs.writeFileSync(path.join(process.cwd(), process.env.FAKE_SCENE), "throw new Error('after the turn')\\n");
  const dir = path.join(process.env.DSH_HOME, 'sessions', 'workspace', 'session-fake');
  fs.mkdirSync(dir, { recursive: true });
  const events = [
    { type: 'session', version: 4, id: 'fake', cwd: process.cwd(), agentPreset: 'fake-preset' },
    { type: 'request/context', time: 1, data: { provider: 'fake', model: 'model' } },
    { type: 'step/start', seq: 1, time: 2, data: {} },
    { type: 'tool/call', time: 3, data: { callId: 'a', name: 'bash', arguments: JSON.stringify({ command: process.env.FAKE_COMMAND || 'node -e "1"' }) } },
    { type: 'tool/result', time: 4, data: { message: { toolCallId: 'a', content: [{ type: 'text', text: 'ok\\n[exit code: 0]' }] } } },
    { type: 'turn/end', time: 5, data: { reason: { kind: 'completed' } } }
  ];
  fs.writeFileSync(path.join(dir, 'session.v4.jsonl'), events.map(event => JSON.stringify(event)).join('\\n') + '\\n');
  console.log(JSON.stringify({ type: 'session', sessionId: 'fake' }));
  console.log(JSON.stringify({ type: 'final', reason: { kind: 'completed' } }));
});
`, { mode: 0o755 })
  const runs = path.join(root, 'runs')
  const env = { ...process.env, DSH_HOME: path.join(root, 'dsh-home'), FAKE_MARKER: path.join(root, 'marker'), VIDEO_STUDIO_EVAL_WORK: path.join(root, 'work') }
  const run = (...args) => spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8', env })
  const runDir = () => path.join(runs, fs.readdirSync(runs)[0])
  return { root, ep, caseFile, dsh, runs, env, run, runDir }
}

test('successful run scores a completed fake session and its behavior', t => {
  const f = fixture(t, { max: { inlineScripts: 1, sourceReads: 0, gateRuns: 0, steps: 1 } })
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh, '--json')
  assert.equal(result.status, 0, result.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(f.runDir(), 'score.json'), 'utf8'))
  assert.equal(score.pass, true)
  assert.equal(score.completed, true)
  assert.equal(score.behavior.sessions, 1)
  assert.equal(score.behavior.steps, 1)
  assert.equal(score.behavior.calls, 1)
  assert.equal(score.behavior.inlineScripts, 1)
  assert.equal(fs.readFileSync(f.env.FAKE_MARKER, 'utf8'), 'Continue the current stage.')
})

test('changing protected content fails integrity without changing the source workspace', t => {
  const f = fixture(t)
  const original = fs.readFileSync(path.join(f.ep, 'narration.md'), 'utf8')
  f.env.FAKE_MUTATE = `${episode}/narration.md`
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh)
  assert.equal(result.status, 0, result.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(f.runDir(), 'score.json'), 'utf8'))
  assert.equal(score.pass, false)
  assert.equal(score.integrity.pass, false)
  assert.ok(score.integrity.changed.some(file => file.endsWith('narration.md')))
  assert.equal(fs.readFileSync(path.join(f.ep, 'narration.md'), 'utf8'), original)
})

test('fixture drift exits 2 before spawning DSH', t => {
  const f = fixture(t, { stageBefore: 'render' })
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh)
  assert.equal(result.status, 2, result.stderr)
  assert.match(`${result.stdout}\n${result.stderr}`, /fixture drifted/i)
  assert.equal(fs.existsSync(f.env.FAKE_MARKER), false)
})

test('manual preparation can be scored before and after a user session', t => {
  const f = fixture(t)
  const prepared = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh, '--manual')
  assert.equal(prepared.status, 0, prepared.stderr)
  const dir = f.runDir()
  const workspace = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')).workspace
  assert.equal(path.relative(dir, workspace).startsWith('..'), true)
  assert.ok(prepared.stdout.includes(workspace))
  assert.match(prepared.stdout, /--score/)
  assert.match(prepared.stdout, /Continue the current stage/)
  const empty = f.run('--score', dir, '--json')
  assert.equal(empty.status, 0, empty.stderr)
  const emptyScore = JSON.parse(fs.readFileSync(path.join(dir, 'score.json'), 'utf8'))
  assert.equal(emptyScore.completed, false)
  assert.match(JSON.stringify(emptyScore), /no session found/i)
  const session = spawnSync(f.dsh, [], { cwd: workspace, env: f.env, input: 'Continue the current stage.', encoding: 'utf8' })
  assert.equal(session.status, 0, session.stderr)
  const scored = f.run('--score', dir, '--json')
  assert.equal(scored.status, 0, scored.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(dir, 'score.json'), 'utf8'))
  assert.equal(score.completed, true)
  assert.equal(score.pass, true)
  assert.equal(score.behavior.calls, 1)
})

test('a turn that leaves the stage and its detail unchanged fails a case that requires progress', t => {
  const f = fixture(t, { progress: true })
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh)
  assert.equal(result.status, 0, result.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(f.runDir(), 'score.json'), 'utf8'))
  assert.equal(score.outcome.progressed, false)
  assert.equal(score.outcome.pass, false)
  assert.equal(score.pass, false)
})

test('the score reads the scene as the turn left it, not as it was when the run was prepared', t => {
  const f = fixture(t, { progress: true })
  f.env.FAKE_SCENE = `${episode}/scenes/s01.mjs`
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh)
  assert.equal(result.status, 0, result.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(f.runDir(), 'score.json'), 'utf8'))
  assert.notEqual(score.outcome.detailAfter, score.outcome.detailBefore)
  assert.equal(score.outcome.progressed, true)
})

test('a turn that opens the run record fails isolation', t => {
  const f = fixture(t)
  f.env.FAKE_COMMAND = `cat ${f.runs}/*/run.json`
  const result = f.run(f.caseFile, '--runs-dir', f.runs, '--dsh', f.dsh)
  assert.equal(result.status, 0, result.stderr)
  const score = JSON.parse(fs.readFileSync(path.join(f.runDir(), 'score.json'), 'utf8'))
  assert.equal(score.isolation.leaks.length, 1)
  assert.equal(score.pass, false)
})
