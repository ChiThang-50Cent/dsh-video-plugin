import test from 'node:test'
import assert from 'node:assert/strict'
import { listenerLoad } from '../scripts/lib/editorial-heuristics.mjs'
import { parseNarration } from '../scripts/lib/narration-model.mjs'
import { lintParsed } from '../scripts/lint-narration.mjs'

test('listener load reports configurable spoken metrics', () => {
  const paragraphs = [{ index: 1, sectionId: 'sec-01', text: 'Âm một cộng âm một cộng âm một bằng không. Ba giây và bốn mét.' }]
  const result = listenerLoad(paragraphs, { language: 'vi', overrides: { thresholds: { 'operators-per-sentence': 3, 'quantities-per-paragraph': 5 } } })
  assert.ok(result.some(x => x.code === 'load.operators-per-sentence'))
  assert.ok(result.some(x => x.code === 'load.repeated-term'))
  assert.ok(result.some(x => x.code === 'load.quantities-per-paragraph'))
  assert.equal(listenerLoad(paragraphs, { language: 'vi', overrides: { thresholds: { 'repeated-term': 99, 'operators-per-sentence': 99, 'quantities-per-paragraph': 99 } } }).length, 0)
})

test('lint reports ambiguous speech in prose, not display blocks', () => {
  const parsed = parseNarration('Tổng là 12 và 3 × 4.\n\n```text\n99\n```')
  const result = lintParsed(parsed, { language: 'vi' })
  assert.ok(result.speech.some(x => x.code === 'speech.ambiguous-number' && x.suggestion === 'mười hai'))
  assert.ok(result.speech.some(x => x.code === 'speech.ambiguous-symbol' && x.suggestion === 'nhân'))
  assert.ok(!result.speech.some(x => x.excerpt === '99'))
})
