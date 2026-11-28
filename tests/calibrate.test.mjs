import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { score, validateCase } from '../scripts/calibrate.mjs'

const corpus = JSON.parse(fs.readFileSync(new URL('../library/calibration/cases.json', import.meta.url)))
const schema = JSON.parse(fs.readFileSync(new URL('../library/calibration/case.schema.json', import.meta.url)))
const script = new URL('../scripts/calibrate.mjs', import.meta.url).pathname

// Evaluate the JSON Schema keywords used by the case schema independently of the CLI validator.
function conforms(value, s) {
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (s.type && !(Array.isArray(s.type) ? s.type : [s.type]).includes(type)) return false
  if ('const' in s && value !== s.const) return false
  if (s.enum && !s.enum.includes(value)) return false
  if (s.oneOf && s.oneOf.filter(sub => conforms(value, sub)).length !== 1) return false
  if (s.allOf && !s.allOf.every(sub => conforms(value, sub))) return false
  if (s.if && conforms(value, s.if) && s.then && !conforms(value, s.then)) return false
  if (type === 'string' && ((s.minLength && value.length < s.minLength) || (s.pattern && !new RegExp(s.pattern).test(value)))) return false
  if (type === 'object') {
    if (s.minProperties && Object.keys(value).length < s.minProperties) return false
    if (s.required && s.required.some(k => !(k in value))) return false
    if (s.additionalProperties === false && Object.keys(value).some(k => !(k in (s.properties || {})))) return false
    if (s.properties && Object.entries(s.properties).some(([k, sub]) => k in value && !conforms(value[k], sub))) return false
  }
  return true
}

test('corpus cases satisfy the schema and cover all gates', () => {
  assert.deepEqual(new Set(corpus.map(c => c.gate)), new Set(['narration-g0', 'student', 'cue-review']))
  assert.equal(new Set(corpus.map(c => c.id)).size, corpus.length)
  for (const c of corpus) { assert.ok(conforms(c, schema), c.id); assert.ok(validateCase(c), c.id) }
})

test('score reports false-pass, false-block, recall and missing coverage', () => {
  const cases = corpus.filter(c => ['cold-open-miscount', 'spoken-promise', 'g0-clean', 'student-concrete'].includes(c.id))
  const result = score(cases, { schemaVersion: 1, verdicts: [
    { id: 'cold-open-miscount', verdict: 'pass' }, { id: 'spoken-promise', verdict: 'block' }, { id: 'g0-clean', verdict: 'block' }
  ] })
  assert.deepEqual(result.gates['narration-g0'], { scored: 3, falsePass: 1, falsePassDenominator: 2, falsePassRate: 0.5, falseBlock: 1, falseBlockDenominator: 1, falseBlockRate: 1 })
  assert.deepEqual(result.classes['cold-open-miscount'], { detected: 0, scored: 1, total: 1, recall: 0 })
  assert.equal(result.classes['spoken-promise'].recall, 1)
  assert.deepEqual(result.unscored, ['student-concrete'])
  assert.equal(result.gates.student.falsePassRate, null)
  assert.throws(() => score(cases, { schemaVersion: 1, verdicts: [{ id: 'missing', verdict: 'pass' }] }), /Unknown case/)
  assert.throws(() => score(cases, { schemaVersion: 1, verdicts: [{ id: 'g0-clean', verdict: 'pass' }, { id: 'g0-clean', verdict: 'block' }] }), /Duplicate verdict/)
})

test('CLI imports deterministic draft cases without overwriting labels', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calibrate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'library'))
  const row = { episode: 'projects/p/episodes/e', atSec: 3.5, sceneId: 'scene-1', cueId: null, kind: 'visual', note: 'Lệch tâm', masterSha256: 'abc', createdAt: '2026-01-01T00:00:00Z' }
  fs.writeFileSync(path.join(root, 'library', 'regressions.jsonl'), `${JSON.stringify(row)}\n`)
  const run = () => spawnSync(process.execPath, [script, 'import-regressions', root], { encoding: 'utf8' })
  const first = run(); assert.equal(first.status, 0, first.stderr)
  const report = JSON.parse(first.stdout); assert.equal(report.created, 1)
  const file = path.join(report.directory, fs.readdirSync(report.directory)[0])
  const draft = JSON.parse(fs.readFileSync(file)); assert.ok(conforms(draft, schema)); assert.ok(validateCase(draft)); assert.equal(draft.needsLabel, true); assert.deepEqual(draft.input.regression, row)
  fs.writeFileSync(file, 'human label')
  const second = run(); assert.equal(second.status, 0, second.stderr); assert.equal(JSON.parse(second.stdout).created, 0); assert.equal(fs.readFileSync(file, 'utf8'), 'human label')
})

test('score CLI emits JSON', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'calibrate-score-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = path.join(root, 'verdicts.json')
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, verdicts: [{ id: 'g0-clean', verdict: 'pass' }] }))
  const result = spawnSync(process.execPath, [script, 'score', file], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).gates['narration-g0'].falseBlockRate, 0)
})
