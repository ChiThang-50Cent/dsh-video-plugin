import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { reconstructSpokenText, spokenMarkdown } from '../scripts/lib/speech-text.mjs'
import { spellLetters } from '../packs/vi/letters.mjs'
import { acceptTakes, adjudicateSpeech, checkSpeech, compareSpeech as compareLanguageSpeech, mergeReport } from '../scripts/check-speech.mjs'
import { transcribe } from '../scripts/asr.mjs'
const compareSpeech = (spoken, heard) => compareLanguageSpeech(spoken, heard, 'vi')
import { masterSpeechState } from '../scripts/lib/master-speech.mjs'

test('letter overrides replace only the standalone letter and pass the narration gate reconstruction', () => {
  const text = 'Mình gọi cạnh là n, thêm năm ô vào chữ L để được n cộng một.'
  const { document, changed } = spellLetters({ segments: [{ id: 'seg-001', text }, { id: 'seg-002', text: 'Không có chữ cái nào ở đây.' }] })
  assert.deepEqual(changed, [{ id: 'seg-001', letters: ['n→nờ', 'L→lờ'] }])
  const [segment, untouched] = document.segments
  assert.equal(segment.spokenText, 'Mình gọi cạnh là nờ, thêm năm ô vào chữ lờ để được nờ cộng một.')
  assert.equal(untouched.spokenText, undefined)
  assert.equal(reconstructSpokenText(segment.text, segment.spokenText, segment.pronunciation.overrides).ok, true)
  assert.equal(spellLetters(document).changed.length, 0, 'a second run adds nothing')
})

test('speech check reports dropped phrases, changed numbers and English letters but tolerates ASR spelling', () => {
  const types = (spoken, heard) => compareSpeech(spoken, heard).map((problem) => problem.type).sort()
  assert.deepEqual(types('được một nghìn sáu trăm tám mươi mốt, tức nờ bình phương.', 'Được 1,681, tức n bình phương.'), [])
  assert.deepEqual(types('Dải thứ hai có năm ô. Dải thứ ba có bảy ô.', 'Giải thứ hai có bảy ô.'), ['dropped', 'numbers'])
  assert.deepEqual(types('được một nghìn sáu trăm tám mươi mốt', 'được một sáu trăm tám mươi mốt'), ['numbers'])
  assert.deepEqual(types('Mình gọi cạnh hiện tại là n.', 'Mình gọi cạnh hiện tại là ơn.'), ['letter'])
  assert.deepEqual(types('a trừ b, tất cả bình phương', 'a chừ b tất cả bình phương'), [])
  assert.deepEqual(types('các dải là ba, năm, bảy, chín.', 'các giải là 3579.'), [])
  assert.deepEqual(types('tức bốn mươi mốt bình phương', 'tức bốn mươi một bình phương'), [])
  assert.deepEqual(types('một hình vuông hai nhân hai, rồi ba nhân ba.', 'một hình vuông 2x2, rồi 3x3.'), [])
  assert.ok(types('Hai cộng ba bằng năm', 'Hai trừ ba bằng năm').includes('operator'))
  assert.ok(types('Hai không bằng ba', 'Hai bằng ba').includes('negation'))
  // The voice looped on a phrase in a released episode; adjudication had waived it as ASR noise.
  assert.deepEqual(types('lại có câu trả lời, và câu trả lời là dương mười lăm.', 'lại có câu trả lời, và câu trả lời, và câu trả lời là dương 15.'), ['repeated'])
  assert.deepEqual(types('xin chào các bạn hôm nay', 'xin chào các bạn xin chào các bạn xin chào các bạn hôm nay'), ['repeated'])
  assert.deepEqual(types('xin chào các bạn hôm nay', 'xin chào các bạn xin chào các bạn vâng hôm nay'), ['repeated'])
  assert.deepEqual(types('Có ba chiếc bánh.', 'Có ba chiếc bánh nướng thơm ngon.'), ['added'])
})

test('master speech checks critical mismatches and binds evidence to the master', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'master-speech-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'audio'), { recursive: true })
  fs.mkdirSync(path.join(root, 'exports'))
  fs.writeFileSync(path.join(root, 'exports/master.mp4'), 'master')
  fs.writeFileSync(path.join(root, 'timeline.json'), JSON.stringify({ audio: { segments: [{ id: 'one', startSec: 0 }] } }))
  fs.writeFileSync(path.join(root, 'audio/segments.json'), JSON.stringify({ segments: [{ id: 'one', text: 'xin chào các bạn hôm nay' }] }))
  fs.writeFileSync(path.join(root, 'audio/manifest.json'), JSON.stringify({ chunks: [{ id: 'one', durationSec: 3 }] }))
  const injected = path.join(root, 'transcripts.json')
  fs.writeFileSync(injected, JSON.stringify({ one: 'xin chào các bạn xin chào các bạn hôm nay' }))
  const result = spawnSync(process.execPath, ['scripts/check-speech.mjs', root, '--master', '--transcripts', injected], { encoding: 'utf8' })
  assert.equal(result.status, 1, result.stderr)
  const report = JSON.parse(fs.readFileSync(path.join(root, 'qa/master-speech.json')))
  assert.equal(report.status, 'FAIL')
  assert.ok(report.segments[0].problems.some(problem => problem.type === 'repeated'))
  const master = path.join(root, 'exports/master.mp4')
  assert.equal(masterSpeechState(root, master).status, 'FAIL')
  fs.writeFileSync(master, 'changed')
  assert.equal(masterSpeechState(root, master).status, 'stale')
})
test('master speech reads a unit symbol ASR writes after a number as the unit, not a spoken letter', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'master-units-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'audio'), { recursive: true })
  fs.mkdirSync(path.join(root, 'exports'))
  fs.writeFileSync(path.join(root, 'exports/master.mp4'), 'master')
  fs.writeFileSync(path.join(root, 'timeline.json'), JSON.stringify({ audio: { segments: [{ id: 'one', startSec: 0 }, { id: 'two', startSec: 3 }] } }))
  fs.writeFileSync(path.join(root, 'audio/segments.json'), JSON.stringify({ segments: [{ id: 'one', text: 'lùi hai mét mỗi giây, ba giây trước' }, { id: 'two', text: 'gọi cạnh là n' }] }))
  fs.writeFileSync(path.join(root, 'audio/manifest.json'), JSON.stringify({ chunks: [{ id: 'one', durationSec: 3 }, { id: 'two', durationSec: 3 }] }))
  const injected = path.join(root, 'transcripts.json')
  fs.writeFileSync(injected, JSON.stringify({ one: 'Lùi 2m mỗi giây, 3 s trước.', two: 'gọi cạnh là m' }))
  spawnSync(process.execPath, ['scripts/check-speech.mjs', root, '--master', '--transcripts', injected], { encoding: 'utf8' })
  const report = JSON.parse(fs.readFileSync(path.join(root, 'qa/master-speech.json')))
  assert.deepEqual(report.segments.map(row => row.status), ['PASS', 'FAIL'])
})

test('only hash-bound published masters without speech evidence are grandfathered', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-master-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const master = path.join(root, 'master.mp4')
  fs.writeFileSync(master, 'master')
  const hash = createHash('sha256').update('master').digest('hex')
  const receipt = `${master}.publish.json`
  fs.writeFileSync(receipt, JSON.stringify({ schemaVersion: 1, platforms: { youtube: { sha256: hash } } }))
  assert.equal(masterSpeechState(root, master).ok, true)
  fs.writeFileSync(master, 'changed')
  assert.equal(masterSpeechState(root, master).status, 'missing')
  fs.writeFileSync(master, 'master')
  fs.mkdirSync(path.join(root, 'qa/checkpoints'), { recursive: true })
  const checkpoint = path.join(root, 'qa/checkpoints/master.json')
  fs.writeFileSync(checkpoint, '{}')
  assert.equal(masterSpeechState(root, master).status, 'missing')
  fs.unlinkSync(checkpoint)
  const evidence = path.join(root, 'qa/master-speech.json')
  fs.writeFileSync(evidence, 'invalid')
  assert.equal(masterSpeechState(root, master).status, 'stale')
  fs.writeFileSync(evidence, JSON.stringify({ schemaVersion: 1, masterSha256: hash, segments: [], status: 'FAIL' }))
  assert.equal(masterSpeechState(root, master).status, 'FAIL')
})

test('adjudication distinguishes non-critical ASR uncertainty from critical numbers and negation', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-adjudicate-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'audio'))
  const segments = [
    { id: 'a', text: 'Một khu vườn xanh tươi đẹp.', audio: 'audio/a.wav' },
    { id: 'b', text: 'Có hai chiếc bánh ở đây.', audio: 'audio/b.wav' },
    { id: 'c', text: 'Điều này không hề đúng.', audio: 'audio/c.wav' },
  ]
  for (const segment of segments) fs.writeFileSync(path.join(root, segment.audio), segment.id)
  fs.writeFileSync(path.join(root, 'audio/segments.json'), JSON.stringify({ segments }))
  const transcripts = { a: 'Một khoảng sân rộng bao la.', b: 'Có ba chiếc bánh ở đây.', c: 'Điều này hề đúng.' }
  const initial = await checkSpeech(root, { transcripts })
  // Negation can be below the ordinary flag threshold; adjudication handles a previously flagged row.
  initial.segments[2].status = 'FAIL'
  const result = await adjudicateSpeech(root, initial, { transcripts })
  assert.equal(result.segments[0].status, 'PASS')
  assert.equal(result.segments[0].verdict, 'asr-unverified')
  assert.equal(result.segments[1].reason, 'critical-mismatch')
  assert.equal(result.segments[2].reason, 'critical-mismatch')
  assert.equal(result.status, 'FAIL')
})

test('speech numbers recognize years and composed scales without hiding misreads', () => {
  for (const [expected, heard] of [
    ['hơn hai nghìn bảy trăm năm', 'hơn 2.700 năm'],
    ['hơn năm nghìn năm', 'hơn 5.000 năm'],
    ['hai nghìn bảy trăm ba mươi tám năm', '2.738 năm'],
    ['hơn một nghìn năm trăm tỉ xu', 'hơn 1.500 tỷ xu'],
    ['ba triệu', '3 triệu'],
  ]) assert.deepEqual(compareSpeech(expected, heard), [], `${expected} / ${heard}`)

  for (const [expected, heard] of [
    ['mười, mười ba, mười sáu, mười chín', '10, 6, 19'],
    ['mười tám, hai mươi mốt, hai mươi tư', '18, 21, 21, 24'],
    ['mười nhân mười sáu phẩy năm bằng một trăm sáu mươi lăm', '10 nhân 16,5, 10 nhân 16,5 bằng 165'],
    ['năm nhân mười sáu là tám mươi', '5 nhân 16 là 80, cộng tay cũng ra tám mươi'],
    ['ba triệu lẻ bảy', '3 triệu là 7'],
    ['ba triệu', '4 triệu'],
    ['một trăm linh năm', '100 năm'],
  ]) assert.ok(compareSpeech(expected, heard).length, `${expected} / ${heard}`)
})

test('Markdown formatting is removed from speech without removing multiplication', () => {
  const source = '# **Quan trọng**\n- *Hai* nhân hai là 2 * 2.'
  assert.equal(spokenMarkdown(source), 'Quan trọng\nHai nhân hai là 2 * 2.')
  assert.deepEqual(compareSpeech(source, 'Quan trọng hai nhân hai là 2 nhân 2.'), [])
})

test('year words compare consistently against written numerals', () => {
  assert.deepEqual(compareSpeech('hơn một năm', 'hơn 1 năm'), [])
  assert.deepEqual(compareSpeech('sau hai năm', 'sau 2 năm'), [])
  assert.ok(compareSpeech('sau hai năm', 'sau 3 năm').some((problem) => problem.type === 'numbers'))
})

test('a partial re-check replaces only its rows and a listener can accept only the take that was checked', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.writeFileSync(path.join(root, 'a.wav'), 'take-1')
  const sha = (text) => createHash('sha256').update(text).digest('hex')
  const full = { complete: true, status: 'FAIL', segments: [{ id: 'seg-001', audio: 'a.wav', sha256: sha('take-1'), status: 'FAIL' }, { id: 'seg-002', audio: 'b.wav', sha256: 'x', status: 'PASS' }] }
  const merged = mergeReport(full, { complete: false, status: 'PASS', segments: [{ id: 'seg-001', audio: 'a.wav', sha256: sha('take-1'), status: 'PASS' }] })
  assert.deepEqual([merged.status, merged.complete, merged.segments.map((row) => row.id)], ['PASS', true, ['seg-001', 'seg-002']])

  assert.throws(() => acceptTakes(full, root, ['seg-001'], { by: 'Minh' }), /--note/)
  const accepted = acceptTakes(structuredClone(full), root, ['seg-001'], { by: 'Minh', note: 'nghe rõ "một nghìn sáu trăm"' })
  assert.equal(accepted.status, 'PASS')
  assert.equal(accepted.segments[0].accepted.by, 'Minh')
  const flagged = { complete: true, status: 'FAIL', segments: [{ id: 'seg-001', audio: 'a.wav', sha256: sha('take-1'), status: 'FAIL', problems: [{ type: 'numbers' }] }] }
  assert.equal(mergeReport(accepted, flagged).segments[0].accepted.by, 'Minh', 'a full recheck of the same take keeps the listener verdict')
  assert.equal(mergeReport(accepted, flagged).status, 'PASS')
  const retake = { complete: true, status: 'FAIL', segments: [{ ...flagged.segments[0], sha256: sha('take-2') }] }
  assert.equal(mergeReport(accepted, retake).status, 'FAIL', 'a new take needs a new listen')
  const failedTwice = { complete: true, status: 'FAIL', segments: [{ ...retake.segments[0], spokenTextSha256: sha('old words'), redoRounds: 2, status: 'FAIL' }] }
  const sameWords = { complete: true, status: 'FAIL', segments: [{ ...failedTwice.segments[0], sha256: sha('take-3'), redoRounds: undefined }] }
  assert.equal(mergeReport(failedTwice, sameWords).segments[0].redoRounds, 3)
  const reworded = { complete: true, status: 'FAIL', segments: [{ ...sameWords.segments[0], spokenTextSha256: sha('new words') }] }
  assert.equal(mergeReport(failedTwice, reworded).segments[0].redoRounds, 0, 'a reworded sentence gets a fresh redo budget')
  fs.writeFileSync(path.join(root, 'a.wav'), 'take-2')
  assert.throws(() => acceptTakes(structuredClone(full), root, ['seg-001'], { by: 'Minh', note: 'ok' }), /audio changed/)
})

test('CLI refuses non-interactive take acceptance', () => {
  const result = spawnSync(process.execPath, ['scripts/check-speech.mjs', '.', '--accept', 'seg-001', '--by', 'listener', '--note', 'heard'], { input: 'yes\n', encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Only the person who listened.*interactive terminal/)
})

test('CLI refuses non-interactive review without changing the report', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-review-'))
  fs.writeFileSync(path.join(root, 'production.json'), JSON.stringify({ language: 'vi' }))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(path.join(root, 'qa'))
  const report = '{"status":"FAIL","segments":[]}\n'
  const file = path.join(root, 'qa', 'speech.json')
  fs.writeFileSync(file, report)
  const result = spawnSync(process.execPath, ['scripts/check-speech.mjs', root, '--review'], { input: 'y\n', encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /interactive terminal/)
  assert.equal(fs.readFileSync(file, 'utf8'), report)
})

test('a killed ASR process reports probable memory exhaustion', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-killed-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const python = path.join(dir, 'python')
  const audio = path.join(dir, 'audio.wav')
  fs.writeFileSync(python, '#!/bin/sh\nkill -KILL $$\n', { mode: 0o755 })
  fs.writeFileSync(audio, '')
  fs.writeFileSync(path.join(dir, 'tts.config.json'), JSON.stringify({ schemaVersion: 1, provider: 'vieneu', python }))
  assert.throws(() => transcribe([audio], { dataRoot: dir }), /ASR process was killed \(SIGKILL\) — likely out of memory/)
})
