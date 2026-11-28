#!/usr/bin/env node
/**
 * Usage: node scripts/calibrate.mjs score <verdicts.json>
 *        node scripts/calibrate.mjs import-regressions <dataRoot>
 * Verdicts: {"schemaVersion":1,"verdicts":[{"id":"case-id","verdict":"pass|block"}]}.
 * Missing cases are reported as unscored and excluded from rate denominators.
 * Imported drafts are written under <dataRoot>/library/calibration/drafts/.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const corpusFile = fileURLToPath(new URL('../library/calibration/cases.json', import.meta.url))
const gates = ['narration-g0', 'student', 'cue-review']
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const nonempty = v => typeof v === 'string' && v.trim().length > 0

// Mirrors case.schema.json; used for both checked-in cases and imported drafts.
export function validateCase(c) {
  if (!object(c)) return false
  const keys = ['schemaVersion', 'id', 'gate', 'input', 'expect', 'defectClass', 'needsLabel']
  if (Object.keys(c).some(k => !keys.includes(k)) || keys.some(k => !(k in c))) return false
  if (c.schemaVersion !== 1 || typeof c.id !== 'string' || !/^[a-z0-9-]+$/.test(c.id) || ![...gates, null].includes(c.gate)) return false
  if (!object(c.input) || !Object.keys(c.input).length || typeof c.needsLabel !== 'boolean') return false
  if (c.defectClass !== null && !nonempty(c.defectClass)) return false
  if (c.expect !== null && (!object(c.expect) || Object.keys(c.expect).length !== 2 || !['pass', 'block'].includes(c.expect.verdict) || !nonempty(c.expect.criterion))) return false
  return c.needsLabel || (c.gate !== null && c.expect !== null && c.defectClass !== null)
}

export function score(cases, document) {
  if (!Array.isArray(cases) || cases.some(c => !validateCase(c))) throw new Error('Invalid calibration corpus')
  if (!object(document) || document.schemaVersion !== 1 || !Array.isArray(document.verdicts)) throw new Error('Verdicts must have schemaVersion 1 and a verdicts array')
  const byId = new Map()
  for (const c of cases) {
    if (byId.has(c.id)) throw new Error(`Duplicate case id: ${c.id}`)
    byId.set(c.id, c)
  }
  const verdicts = new Map()
  for (const row of document.verdicts) {
    if (!object(row) || !nonempty(row.id) || !['pass', 'block'].includes(row.verdict)) throw new Error('Invalid verdict row')
    if (!byId.has(row.id)) throw new Error(`Unknown case id: ${row.id}`)
    if (byId.get(row.id).needsLabel) throw new Error(`Unlabeled case: ${row.id}`)
    if (verdicts.has(row.id)) throw new Error(`Duplicate verdict: ${row.id}`)
    verdicts.set(row.id, row.verdict)
  }
  const result = { schemaVersion: 1, gates: {}, classes: {}, unscored: [] }
  for (const gate of gates) result.gates[gate] = { scored: 0, falsePass: 0, falsePassDenominator: 0, falsePassRate: null, falseBlock: 0, falseBlockDenominator: 0, falseBlockRate: null }
  for (const c of cases.filter(c => !c.needsLabel)) {
    if (c.expect.verdict === 'block') result.classes[c.defectClass] ??= { detected: 0, scored: 0, total: 0, recall: null }
    if (c.expect.verdict === 'block') result.classes[c.defectClass].total++
    if (!verdicts.has(c.id)) { result.unscored.push(c.id); continue }
    const actual = verdicts.get(c.id), expected = c.expect.verdict, g = result.gates[c.gate]
    g.scored++
    if (expected === 'block') {
      g.falsePassDenominator++
      if (actual === 'pass') g.falsePass++
      const cls = result.classes[c.defectClass]; cls.scored++; if (actual === 'block') cls.detected++
    } else {
      g.falseBlockDenominator++
      if (actual === 'block') g.falseBlock++
    }
  }
  for (const g of Object.values(result.gates)) {
    g.falsePassRate = g.falsePassDenominator ? g.falsePass / g.falsePassDenominator : null
    g.falseBlockRate = g.falseBlockDenominator ? g.falseBlock / g.falseBlockDenominator : null
  }
  for (const cls of Object.values(result.classes)) cls.recall = cls.scored ? cls.detected / cls.scored : null
  return result
}

export function importRegressions(root) {
  const source = path.join(root, 'library', 'regressions.jsonl')
  const lines = fs.readFileSync(source, 'utf8').split(/\r?\n/).filter(line => line.trim())
  const drafts = lines.map((line, i) => {
    let row
    try { row = JSON.parse(line) } catch { throw new Error(`Invalid JSON at regressions.jsonl line ${i + 1}`) }
    if (!object(row) || !nonempty(row.episode) || !Number.isFinite(row.atSec) || row.atSec < 0 || !nonempty(row.sceneId) || !(row.cueId === null || nonempty(row.cueId)) || !['visual', 'narration', 'audio', 'other'].includes(row.kind) || !nonempty(row.note) || !nonempty(row.masterSha256) || !nonempty(row.createdAt)) throw new Error(`Invalid regression at line ${i + 1}`)
    const id = `regression-${createHash('sha256').update(JSON.stringify(row)).digest('hex')}`
    return { schemaVersion: 1, id, gate: null, input: { regression: row }, expect: null, defectClass: null, needsLabel: true }
  })
  const directory = path.join(root, 'library', 'calibration', 'drafts')
  fs.mkdirSync(directory, { recursive: true })
  let created = 0
  for (const draft of drafts) {
    try { fs.writeFileSync(path.join(directory, `${draft.id}.json`), `${JSON.stringify(draft, null, 2)}\n`, { flag: 'wx' }); created++ } catch (error) { if (error.code !== 'EEXIST') throw error }
  }
  return { schemaVersion: 1, sourceRows: drafts.length, created, directory }
}

function main(args) {
  if (args.length !== 2 || !['score', 'import-regressions'].includes(args[0])) throw new Error('Usage: node scripts/calibrate.mjs score <verdicts.json> | import-regressions <dataRoot>')
  const result = args[0] === 'score'
    ? score(JSON.parse(fs.readFileSync(corpusFile, 'utf8')), JSON.parse(fs.readFileSync(args[1], 'utf8')))
    : importRegressions(path.resolve(args[1]))
  console.log(JSON.stringify(result, null, 2))
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)) } catch (error) { console.error(error.message); process.exitCode = 1 }
}
