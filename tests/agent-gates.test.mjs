import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gateState, recordGate } from '../scripts/lib/agent-gates.mjs'
import { isSupervised } from '../scripts/lib/approval.mjs'

test('approval defaults to autonomous', () => {
  assert.equal(isSupervised({}), false)
  assert.equal(isSupervised({ approval: 'autonomous' }), false)
  assert.equal(isSupervised({ approval: 'supervised' }), true)
})

test('gate verdicts bind to their artifact and reject invalid passes', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-gate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  for (const [gate, artifact] of [['student', 'narration.md'], ['storyboard', 'storyboard.json']]) {
    fs.writeFileSync(path.join(root, artifact), 'first')
    assert.equal(gateState(root, gate).ok, false)
    const student = gate === 'student' ? { retelling: 'An example in words', sections: [{ sectionId: 'preamble', followed: 'yes' }] } : {}
    recordGate(root, { gate, reviewer: 'independent', status: 'block', findings: [{ id: 'f1', severity: 'critical', criterion: 'clarity', evidence: 'first', impact: 'unclear', fix: 'clarify', status: 'open' }], ...student })
    assert.equal(gateState(root, gate).ok, false)
    recordGate(root, { gate, reviewer: 'independent', status: 'pass', ...student })
    assert.equal(gateState(root, gate).ok, true)
    fs.writeFileSync(path.join(root, artifact), 'changed')
    assert.equal(gateState(root, gate).ok, false)
    assert.throws(() => recordGate(root, { gate, reviewer: 'independent', status: 'pass', findings: [{ severity: 'blocker', quote: 'x', note: 'x' }] }))
  }
})

test('student gates enforce key section, lost sections and writer responses', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'student-gate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'narration.md'), 'A first sentence.\n\n## Key\n\nA difficult sentence.')
  fs.writeFileSync(path.join(root, 'throughline-map.json'), JSON.stringify({ sections: [{ sectionId: 'preamble' }, { sectionId: 'sec-01', role: 'key' }] }))
  const base = { gate: 'student', reviewer: 'listener', status: 'pass', retelling: 'A worked example in words', findings: [], sections: [{ sectionId: 'preamble', followed: 'yes' }, { sectionId: 'sec-01', followed: 'partly', lostAt: 'A difficult sentence.' }] }
  recordGate(root, base)
  assert.match(gateState(root, 'student').error, /open student findings/)
  base.sections[1].followed = 'yes'
  recordGate(root, base)
  assert.equal(gateState(root, 'student').ok, true)
})

test('legacy student receipt is accepted only for unchanged narration', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-student-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const narration = path.join(root, 'narration.md')
  fs.writeFileSync(narration, 'A sentence.')
  const record = recordGate(root, { gate: 'student', reviewer: 'listener', status: 'pass', retelling: 'An example in words', sections: [{ sectionId: 'preamble', followed: 'yes' }] })
  assert.equal(record.schemaVersion, 3)
  delete record.retelling
  delete record.sections
  record.schemaVersion = 1
  fs.writeFileSync(path.join(root, 'qa/agent-gates/student.json'), JSON.stringify(record))
  assert.equal(gateState(root, 'student').note, 'legacy student record: listener fields not checked')
  fs.writeFileSync(narration, 'A changed sentence.')
  assert.match(gateState(root, 'student').error, /stale/)
  assert.throws(() => recordGate(root, { gate: 'student', reviewer: 'listener', status: 'pass' }), /retelling/)
})
