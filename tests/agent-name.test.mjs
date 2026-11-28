import test from 'node:test'
import assert from 'node:assert/strict'
import { agentName } from '../scripts/lib/agent-name.mjs'

test('child names are stable, valid and distinguish long scene ids', () => {
  const ids = ['s03-answer-or-question-with-a-long-identifier', 's03-answer-or-question-with-another-identifier', '123', 'UPPER_case']
  const names = ids.map(id => agentName('scene-worker', id, 'r1'))
  assert.equal(new Set(names).size, names.length)
  for (const name of names) assert.match(name, /^[a-z][a-z0-9-]{0,31}$/)
  assert.equal(agentName('scene-worker', ids[0], 'r1'), names[0])
  assert.notEqual(agentName('', 'lead'), 'lead')
  assert.match(agentName('scene', 'S01_x'), /^scene-s01-x-[0-9a-f]{4}$/)
})
