import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setupTts } from '../scripts/setup-tts.mjs'
import { runAudioPreflight } from '../scripts/audio-preflight.mjs'
import { readTtsConfig } from '../scripts/lib/tts-config.mjs'
import { studioStatus } from '../scripts/studio-status.mjs'

function workspace(t) {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-tts-'))
  t.after(() => fs.rmSync(dataRoot, { recursive: true, force: true }))
  const venv = path.join(dataRoot, 'venv', 'bin')
  fs.mkdirSync(venv, { recursive: true })
  fs.writeFileSync(path.join(venv, 'python'), '#!/bin/sh\n', { mode: 0o755 })
  return { dataRoot, python: path.join(venv, 'python') }
}

const passing = (seen) => (options) => {
  seen.push({ options, env: process.env.SETUP_TTS_PROBE })
  return { readyForBatch: true, status: 'PASS', checkedAt: '2026-11-06T00:00:00.000Z', device: { kind: 'cuda', verified: true, detail: 'CUDA: RTX' }, voiceReference: { path: options.voiceReference }, sample: { output: '/tmp/sample.wav', metadata: { durationSec: 3 } }, errors: [] }
}

test('setup-tts tests the candidate runtime and saves it only after a passing sample', (t) => {
  const { dataRoot, python } = workspace(t)
  const seen = []
  const result = setupTts({ provider: 'vieneu', dataRoot, python, voice: 'Hải Đăng', requireGpu: true, env: { SETUP_TTS_PROBE: 'on' } }, { preflight: passing(seen) })
  assert.equal(result.written, true)
  assert.equal(seen[0].options.ttsConfig, false, 'the saved config must not leak into the test')
  assert.deepEqual([seen[0].options.provider, seen[0].options.providerCommand, seen[0].options.voice], ['vieneu', python, 'Hải Đăng'], 'VieNeu has no CLI: its interpreter is the provider command')
  assert.equal(seen[0].env, 'on')
  assert.equal(process.env.SETUP_TTS_PROBE, undefined, 'environment is restored after the test')
  const saved = readTtsConfig(dataRoot)
  assert.deepEqual([saved.provider, saved.python, saved.model, saved.providerCommand, saved.requireGpu, saved.device, saved.env.SETUP_TTS_PROBE, saved.verified.device, saved.verified.voice], ['vieneu', python, undefined, python, true, 'cuda', 'on', 'CUDA: RTX', 'Hải Đăng'])

  const failing = setupTts({ provider: 'vieneu', dataRoot, python, model: '/models/other', voiceReference: '/ref.wav', refText: 'Câu.' }, { preflight: () => ({ readyForBatch: false, status: 'FAIL', errors: ['no GPU'], sample: {} }) })
  assert.deepEqual([failing.written, failing.errors], [false, ['no GPU']])
  assert.equal(readTtsConfig(dataRoot).model, undefined, 'a failed run keeps the previous runtime')
  const seenDefault = []
  setupTts({ provider: 'vieneu', dataRoot, python }, { preflight: passing(seenDefault) })
  assert.equal(seenDefault[0].options.voice, 'Hải Đăng', 'without a voice the sample uses the default built-in voice')
  assert.throws(() => setupTts({ dataRoot, provider: 'piper', providerCommand: '/bin/piper' }, { preflight: passing([]) }), /needs a voice/)
})

test('audio preflight fills only unset options from a runtime saved for the same provider', (t) => {
  const { dataRoot, python } = workspace(t)
  fs.writeFileSync(path.join(dataRoot, 'tts.config.json'), JSON.stringify({ schemaVersion: 1, provider: 'vieneu', providerCommand: python, model: '/models/saved', requireGpu: true }))
  const probed = []
  const deps = { probeCommand: (command) => { probed.push(command); return { available: false } }, hardwareGpu: () => ({ available: false }) }
  const report = runAudioPreflight({ provider: 'vieneu', dataRoot }, deps)
  assert.deepEqual([probed[0], report.model, report.ttsConfig], [python, '/models/saved', path.join(dataRoot, 'tts.config.json')])
  assert.ok(report.errors.some((error) => /require-gpu|GPU/.test(error)), 'the saved GPU requirement applies')
  assert.equal(runAudioPreflight({ provider: 'vieneu', dataRoot, model: '/models/explicit' }, deps).model, '/models/explicit')
  const other = runAudioPreflight({ provider: 'espeak-ng', dataRoot }, deps)
  assert.deepEqual([probed.at(-1), other.model, other.ttsConfig], ['espeak-ng', null, null])
})

test('studio status lists missing setup in order; a narrated episode without a voice package uses the default voice', (t) => {
  const { dataRoot } = workspace(t)
  const fresh = studioStatus({ dataRoot })
  assert.equal(fresh.initialized, false)
  assert.equal(fresh.nextSteps.length, 3)
  assert.match(fresh.nextSteps[0], /init-workspace/)
  fs.mkdirSync(path.join(dataRoot, 'library', 'voices', 'narrator'), { recursive: true })
  fs.writeFileSync(path.join(dataRoot, 'library', 'catalog.json'), '{"schemaVersion":1,"entries":[]}')
  fs.writeFileSync(path.join(dataRoot, 'library', 'voices', 'narrator', 'reference.wav'), 'RIFF')
  fs.writeFileSync(path.join(dataRoot, 'library', 'voices', 'narrator', 'voice.json'), JSON.stringify({ schemaVersion: 1, id: 'narrator', provider: 'vieneu', language: 'vi', reference: { file: 'reference.wav', text: 'Câu.' }, rights: 'own' }))
  fs.writeFileSync(path.join(dataRoot, 'tts.config.json'), JSON.stringify({ schemaVersion: 1, provider: 'vieneu' }))
  const episode = path.join(dataRoot, 'projects', 'series', 'episodes', 'ep-001')
  fs.mkdirSync(episode, { recursive: true })
  fs.writeFileSync(path.join(episode, 'production.json'), JSON.stringify({ schemaVersion: 1, mode: 'narrated' }))
  const ready = studioStatus({ dataRoot })
  assert.deepEqual(ready.voices.map((voice) => voice.id), ['narrator'])
  assert.deepEqual(ready.nextSteps, [])
})
