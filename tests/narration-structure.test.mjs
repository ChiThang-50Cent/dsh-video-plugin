import test from 'node:test'
import assert from 'node:assert/strict'
import { spokenView } from '../scripts/lib/spoken-view.mjs'
import { parseNarration } from '../scripts/lib/narration-model.mjs'
import { isFrozenLegacyMap, validateThroughlineMap } from '../scripts/lib/narration-integrity.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const text = 'Opening turn. Another sentence.\n\n# Key heading\n\nThe answer is here.\n\n# End heading\n\nA consequence follows from the answer.\n'
const map = () => ({ schemaVersion: 2, centralQuestion: 'Why?', promise: 'An answer', audience: 'Everyone', tension: { intuitiveAnswer: 'Maybe', whyInsufficient: 'Not enough', turnExcerpt: 'Opening turn.' }, cut: [], sections: [
  { sectionId: 'preamble', role: 'hook', answers: 'opening', raises: { id: 'q1', question: 'Why?' }, bridgeExcerpt: 'Opening turn.' },
  { sectionId: 'sec-01', role: 'key', answers: 'q1', raises: { id: 'q2', question: 'What follows?' }, bridgeExcerpt: 'The answer is here.' },
  { sectionId: 'sec-02', role: 'payoff', answers: 'q2', raises: { id: 'q3', question: 'What next?' }, bridgeExcerpt: 'A consequence follows from the answer.' },
] })
const check = (throughline) => validateThroughlineMap({ root: '/tmp', throughline, parsed: parseNarration(text) })

test('spoken view removes non-spoken markup and exposes bridges', () => {
  const view = spokenView('---\ntitle: A\n---\nFirst. <!-- secret -->\n\n# Heading\n\n```\nhidden\n```\n\n$$\nx=1\n$$\n\nSecond.')
  assert.deepEqual(view.paragraphs.map((p) => p.text), ['First.', 'Second.'])
  assert.deepEqual(view.bridges.map(({ before, after }) => [before, after]), [['First.', 'Second.']])
})

test('map validates chain, key, tail, hook and spoken bridges', () => {
  assert.equal(check(map()).ok, true)
  const broken = map()
  broken.sections[0].answers = 'central'
  broken.sections[1].answers = 'missing'
  broken.sections[1].bridgeExcerpt = 'Wrong.'
  broken.sections[2].role = 'test'
  const errors = check(broken).errors.join('\n')
  for (const code of ['map.hook', 'map.chain', 'map.bridge', 'map.post-key-tail']) assert.match(errors, new RegExp(code.replace('.', '\\.')))
  broken.sections[1].role = 'test'
  assert.match(check(broken).errors.join('\n'), /map\.key/)
})

test('legacy map is grandfathered only for a current passing review, not map validation', () => {
  const context = { root: '/tmp', throughline: { ...map(), schemaVersion: 1 }, parsed: parseNarration(text), sha256: 'abc', review: { status: 'pass', narrationSha256: 'abc' } }
  assert.equal(isFrozenLegacyMap(context), true)
  assert.match(validateThroughlineMap(context).errors.join('\n'), /map\.schema-version/)
  assert.equal(isFrozenLegacyMap({ ...context, review: { status: 'blocked', narrationSha256: 'abc' } }), false)
  assert.equal(isFrozenLegacyMap({ ...context, review: { status: 'pass', narrationSha256: 'stale' } }), false)
})

test('a style strand needs its share and no long untagged run, only in longer episodes', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'strand-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'library/styles/spine'), { recursive: true })
  fs.writeFileSync(path.join(root, 'library/styles/spine/structure.json'), JSON.stringify({ postKeyShare: 1, strand: { id: 'history', minShare: 0.3, maxGapSec: 5, fromSec: 0 } }))
  const episode = path.join(root, 'projects/p/episodes/e')
  fs.mkdirSync(episode, { recursive: true })
  fs.writeFileSync(path.join(root, 'projects/p/project.json'), JSON.stringify({ schemaVersion: 1, styleRefs: ['spine'] }))
  const story = 'Long ago a merchant kept a ledger of debts and could not explain why two debts multiplied made a gain.'
  const prose = `Opening turn. Another sentence.\n\n# Key heading\n\nThe answer is here.\n\n# Story\n\n${story}\n\n# End heading\n\nA consequence follows from the answer.\n`
  const throughline = map()
  throughline.sections.splice(2, 0, { sectionId: 'sec-02', role: 'consequence', answers: 'q2', raises: { id: 'q2b', question: 'Who?' }, bridgeExcerpt: story })
  Object.assign(throughline.sections[3], { sectionId: 'sec-03', answers: 'q2b' })
  const run = (env) => validateThroughlineMap({ root: episode, throughline, parsed: parseNarration(prose), ...env }).errors.join('\n')
  const before = process.env.VIDEO_STUDIO_ROOT
  process.env.VIDEO_STUDIO_ROOT = root
  t.after(() => { if (before === undefined) delete process.env.VIDEO_STUDIO_ROOT; else process.env.VIDEO_STUDIO_ROOT = before })
  assert.match(run(), /map\.strand-share/)
  throughline.sections[2].strand = 'history'
  assert.doesNotMatch(run(), /map\.strand/)
  fs.writeFileSync(path.join(root, 'library/styles/spine/structure.json'), JSON.stringify({ postKeyShare: 1, strand: { id: 'history', minShare: 0.9, maxGapSec: 5, fromSec: 600 } }))
  assert.doesNotMatch(run(), /map\.strand/)
})
