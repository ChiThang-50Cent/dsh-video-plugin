import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { makeEpisode } from './helpers/episode-fixtures.mjs'
import { narrationReview } from '../scripts/narration-review.mjs'
import { validateNarration } from '../scripts/validate-narration.mjs'

const narration = fs.readFileSync('tests/fixtures/narration-documentary.md', 'utf8')
const reviewer = { reviewer: 'reviewer-1', kind: 'independent', method: 'fresh-context' }
const reviewFile = (dir) => path.join(dir, 'narration-review.json')

function withoutReview(t) {
  const episode = makeEpisode(t, { narration })
  fs.rmSync(reviewFile(episode.dir))
  return episode
}

test('a started review is well-formed and does not pass the gate', (t) => {
  const { dir, hash } = withoutReview(t)
  const result = narrationReview({ episode: dir, ...reviewer })
  assert.equal(result.action, 'created')
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(review.narrationSha256, hash)
  assert.equal(review.reviewer.readFullScript, false)
  const gate = validateNarration(dir)
  assert.equal(gate.ok, false)
  const structural = gate.errors.filter((error) => /must be an array|must be an object|is missing|must be one of|schemaVersion|hash does not match|not a SHA-256|is required/.test(error))
  assert.deepEqual(structural, [])
})

test('coverage follows the evidence the reviewer adds', (t) => {
  const { dir, parsed } = withoutReview(t)
  const before = narrationReview({ episode: dir, ...reviewer }).coverage
  assert.equal(before.sections.some((section) => section.cited), false)
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  const paragraph = parsed.paragraphs.at(-1)
  review.criteriaEvidence.pacing.push({ paragraph: paragraph.index, excerpt: paragraph.text.split(' ').slice(0, 4).join(' '), note: 'ends on the answer' })
  fs.writeFileSync(reviewFile(dir), JSON.stringify(review))
  const after = narrationReview({ episode: dir })
  assert.equal(after.action, 'unchanged')
  assert.deepEqual(after.coverage.sections.filter((section) => section.cited).map((section) => section.sectionId), [paragraph.sectionId])
  assert.equal(after.coverage.criteria.find((item) => item.criterion === 'pacing').evidence, 1)
})

test('an existing review is never rewritten, and a passing one cannot be reset', (t) => {
  const { dir } = makeEpisode(t, { narration })
  const bytes = fs.readFileSync(reviewFile(dir), 'utf8')
  assert.equal(narrationReview({ episode: dir, ...reviewer }).action, 'unchanged')
  assert.throws(() => narrationReview({ episode: dir, ...reviewer, reset: true }), /passing review/)
  assert.equal(fs.readFileSync(reviewFile(dir), 'utf8'), bytes)
})

test('reset restarts a review that has not passed and keeps its revision', (t) => {
  const { dir } = makeEpisode(t, { narration })
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  fs.writeFileSync(reviewFile(dir), JSON.stringify({ ...review, status: 'blocked', revision: 3, blockers: ['revised'], throughlineMap: 'custom-map.json', claimCheckFile: 'custom-claims.json' }))
  assert.equal(narrationReview({ episode: dir, ...reviewer, reset: true }).action, 'reset')
  const restarted = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(restarted.revision, 3)
  assert.equal(restarted.throughlineMap, 'custom-map.json')
  assert.equal(restarted.claimCheckFile, 'custom-claims.json')
  assert.deepEqual(restarted.criteriaEvidence.accuracy, [])
  assert.equal(restarted.status, 'blocked')
})

test('a named reviewer takes over a review left bound to the author or an older script', (t) => {
  const { dir } = makeEpisode(t, { narration })
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  const carried = { ...review.criteriaEvidence.accuracy[0], carriedFrom: { narrationSha256: 'b'.repeat(64) } }
  const authorBound = { ...review, status: 'blocked', reviewer: { kind: 'author', id: 'main-agent', method: 'draft', readFullScript: false }, blockers: ['revised'], criteriaEvidence: { ...review.criteriaEvidence, accuracy: [carried, review.criteriaEvidence.accuracy[0]] } }
  fs.writeFileSync(reviewFile(dir), JSON.stringify(authorBound))
  assert.equal(narrationReview({ episode: dir, ...reviewer }).action, 'reset')
  const taken = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(taken.reviewer.id, reviewer.reviewer)
  assert.deepEqual(taken.criteriaEvidence.accuracy, [carried])
  assert.equal(narrationReview({ episode: dir, ...reviewer }).action, 'unchanged')
  fs.writeFileSync(reviewFile(dir), JSON.stringify({ ...taken, narrationSha256: 'a'.repeat(64) }))
  assert.equal(narrationReview({ episode: dir, ...reviewer }).action, 'reset')
})

test('starting a review needs a named reviewer', (t) => {
  const { dir } = withoutReview(t)
  assert.throws(() => narrationReview({ episode: dir, kind: 'independent', method: 'fresh-context' }), /--reviewer/)
  assert.throws(() => narrationReview({ episode: dir, reviewer: 'reviewer-1' }), /--kind/)
  assert.equal(fs.existsSync(reviewFile(dir)), false)
})

test('cite and finding commands require real spoken excerpts', (t) => {
  const { dir, parsed } = withoutReview(t)
  narrationReview({ episode: dir, ...reviewer })
  const paragraph = parsed.paragraphs[0]
  const base = { episode: dir, criterion: 'accuracy', section: paragraph.sectionId, excerpt: paragraph.text }
  narrationReview({ ...base, action: 'cite', note: 'Checked against the source.' })
  assert.throws(() => narrationReview({ ...base, action: 'cite', excerpt: 'not spoken here' }), /spoken text/)
  narrationReview({ ...base, action: 'finding', subaction: 'add', severity: 'note', problem: 'Clarify this.', evidence: 'Ambiguous.', fix: 'Use a specific noun.' })
  narrationReview({ episode: dir, action: 'finding', subaction: 'resolve', id: 'F01', resolution: 'Clarified.' })
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(review.criteriaEvidence.accuracy[0].excerpt, paragraph.text)
  assert.equal(review.actionableFindings[0].status, 'fixed')
  assert.equal(review.actionableFindings[0].response.action, 'fixed')
  assert.equal(review.actionableFindings[0].response.reason, 'Clarified.')
})

test('bridge and load decisions validate current items and record reviewer identity', (t) => {
  const { dir } = makeEpisode(t, { narration: 'Một hai ba bốn năm sáu bảy tám chín mười một hai ba bốn năm sáu bảy tám chín mười.\n\n# Next section\n\nSecond spoken sentence.' })
  fs.rmSync(reviewFile(dir))
  const coverage = narrationReview({ episode: dir, ...reviewer }).coverage
  const bridge = coverage.bridges[0]
  assert.ok(bridge)
  assert.throws(() => narrationReview({ episode: dir, action: 'bridge', id: 'unknown', grade: 'pass' }), /current spoken view/)
  assert.throws(() => narrationReview({ episode: dir, action: 'bridge', id: bridge.id, grade: 'weak' }), /suggestion/)
  narrationReview({ episode: dir, action: 'bridge', id: bridge.id, grade: 'weak', suggestion: 'A transition.' })
  assert.throws(() => narrationReview({ episode: dir, action: 'load', code: 'load.unknown', paragraph: '1', status: 'accepted', reason: 'Fine' }), /current listener-load warning/)
  assert.ok(coverage.load.length)
  const item = coverage.load[0]
  narrationReview({ episode: dir, action: 'load', code: item.code, paragraph: String(item.paragraph), status: 'accepted', reason: 'Appropriate for this audience.' })
  const decisions = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(decisions.loadDecisions[0].reviewer, reviewer.reviewer)
  assert.ok(decisions.loadDecisions[0].at)
  const saved = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(saved.bridgeGrades[0].reviewer, reviewer.reviewer)
  assert.ok(saved.bridgeGrades[0].at)
})

test('review commands record scores and attestations, and reject an unsupported pass', (t) => {
  const { dir, parsed } = withoutReview(t)
  narrationReview({ episode: dir, ...reviewer })
  assert.throws(() => narrationReview({ episode: dir, action: 'verdict', status: 'pass' }), /cannot record pass/)
  narrationReview({ episode: dir, action: 'criterion', name: 'accuracy', status: 'pass', note: 'Checked.' })
  const paragraph = parsed.paragraphs[0]
  narrationReview({ episode: dir, action: 'central', section: paragraph.sectionId, excerpt: paragraph.text, example: 'A worked example.' })
  assert.throws(() => narrationReview({ episode: dir, action: 'cold-open' }), /--checked/)
  narrationReview({ episode: dir, action: 'cold-open', checked: true })
  narrationReview({ episode: dir, action: 'verdict', status: 'blocked' })
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(review.criteria.accuracy, 'pass')
  assert.equal(review.centralAnswerEvidence.excerpt, paragraph.text)
  assert.equal(review.coldOpenNumbersChecked, true)
  assert.equal(review.status, 'blocked')
})

test('a complete review can record a pass, clearing scaffold and revision blockers', (t) => {
  const { dir } = makeEpisode(t, { narration })
  const review = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  review.status = 'blocked'
  review.blockers = ['Narration was revised intentionally (fix); review changed sections.']
  fs.writeFileSync(reviewFile(dir), JSON.stringify(review))
  narrationReview({ episode: dir, action: 'verdict', status: 'pass' })
  const passed = JSON.parse(fs.readFileSync(reviewFile(dir), 'utf8'))
  assert.equal(passed.status, 'pass')
  assert.deepEqual(passed.blockers, [])
})

test('in a targeted round G0 records its verdict after adding findings, but only once', async (t) => {
  const { checkpointState } = await import('../scripts/lib/findings.mjs')
  const { dir, parsed } = withoutReview(t)
  const finding = (paragraph) => narrationReview({ episode: dir, action: 'finding', subaction: 'add', criterion: 'accuracy', section: paragraph.sectionId, excerpt: paragraph.text, severity: 'note', problem: 'Clarify this.', evidence: 'Ambiguous.', fix: 'Use a specific noun.' })
  narrationReview({ episode: dir, ...reviewer })
  finding(parsed.paragraphs[0])
  assert.equal(checkpointState(dir, 'script').round, 0, 'findings alone are not a finished review')
  narrationReview({ episode: dir, action: 'verdict', status: 'blocked' })
  assert.equal(checkpointState(dir, 'script').round, 1)
  fs.appendFileSync(path.join(dir, 'narration.md'), '\nMột câu mới được thêm vào sau khi sửa.\n')
  narrationReview({ episode: dir, ...reviewer, reviewer: 'reviewer-2' })
  finding(parsed.paragraphs[0])
  assert.equal(checkpointState(dir, 'script').round, 1, 'a targeted review in progress does not count yet')
  narrationReview({ episode: dir, action: 'verdict', status: 'blocked' })
  assert.equal(checkpointState(dir, 'script').round, 2)
  assert.throws(() => narrationReview({ episode: dir, action: 'verdict', status: 'blocked' }), /checkpoint review limit reached/)
})
