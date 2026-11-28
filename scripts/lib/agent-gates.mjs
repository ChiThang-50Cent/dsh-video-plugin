import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { waived } from './issues.mjs'
import { parseNarration, containsExcerpt } from './narration-model.mjs'
import { checkpointState, reviewHashAccepted, validFinding } from './findings.mjs'

export const STUDENT_RESULT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['status', 'retelling', 'sections', 'findings'],
  properties: {
    status: { type: 'string', enum: ['pass', 'block'] },
    retelling: { type: 'string' },
    sections: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['sectionId', 'followed'], properties: {
      sectionId: { type: 'string' }, followed: { type: 'string', enum: ['yes', 'partly', 'no'] },
      lostAt: { type: 'string' }, cuttable: { type: 'string' },
    } } },
    findings: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'severity', 'criterion', 'evidence', 'impact', 'fix', 'status'], properties: {
      id: { type: 'string' }, severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, criterion: { type: 'string' }, evidence: { type: 'string' }, impact: { type: 'string' }, fix: { type: 'string' }, status: { type: 'string', enum: ['open'] },
    } } },
  },
}

const readMap = root => {
  const file = path.join(root, 'throughline-map.json')
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
}
const gateFile = (root, gate) => path.join(root, 'qa', 'agent-gates', `${gate}.json`)
const save = (root, record) => {
  const file = gateFile(root, record.gate)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
}
const studentValid = record => nonempty(record.retelling) && Array.isArray(record.sections) && record.sections.length > 0
  && record.sections.every(s => nonempty(s.sectionId) && ['yes', 'partly', 'no'].includes(s.followed) && (s.followed === 'yes' || nonempty(s.lostAt)) && (s.cuttable === undefined || typeof s.cuttable === 'string'))
  && new Set(record.sections.map(s => s.sectionId)).size === record.sections.length

function studentProblems(root, record) {
  const map = readMap(root)
  const key = map.sections?.find(s => s.role === 'key') ?? map.sections?.find(s => s.answers === 'central' || s.answers === 'centralQuestion' || s.answers === map.centralQuestion)
  const threshold = map.studentCheck?.maxNo ?? 0
  const errors = []
  if (key && record.sections.find(s => s.sectionId === key.sectionId)?.followed !== 'yes') errors.push(`key section ${key.sectionId} not followed`)
  if (record.sections.filter(s => s.followed === 'no').length > threshold) errors.push(`too many sections not followed (maximum ${threshold})`)
  const spoken = parseNarration(fs.readFileSync(path.join(root, 'narration.md'), 'utf8')).normalizedSpoken
  const unresolved = record.findings.filter(f => f.severity === 'gap' && !nonempty(f.response?.keep) && containsExcerpt(spoken, f.quote))
  if (unresolved.length) errors.push(`${unresolved.length} student gaps need a writer response`)
  return errors
}

const artifacts = { student: 'narration.md', storyboard: 'storyboard.json' }
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const artifactHash = (root, gate) => {
  if (!Object.hasOwn(artifacts, gate)) throw new Error(`unknown agent gate: ${gate}`)
  return createHash('sha256').update(fs.readFileSync(path.join(root, artifacts[gate]))).digest('hex')
}
const validFindings = findings => Array.isArray(findings) && findings.every(f => validFinding(f) || (f && ['blocker', 'gap', 'note'].includes(f.severity) && nonempty(f.quote) && nonempty(f.note)))

export function gateState(root, gate) {
  const checkpoint = gate === 'student' ? 'script' : 'storyboard'
  checkpointState(root, checkpoint)
  if (waived(root, 'checkpoint', checkpoint) || waived(root, 'studio_dispatch', `${checkpoint}:${gate}`)) return { ok: true, error: null, note: 'Known issue recorded' }
  try {
    const hash = artifactHash(root, gate)
    const record = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'agent-gates', `${gate}.json`), 'utf8'))
    const legacyStudent = gate === 'student' && record.schemaVersion === 1 && record.retelling === undefined && record.sections === undefined
    const versionValid = gate === 'student' ? legacyStudent || [2, 3].includes(record.schemaVersion) : [1, 3].includes(record.schemaVersion)
    if (!versionValid || record.gate !== gate || !nonempty(record.reviewer) || !['pass', 'block'].includes(record.status) || !validFindings(record.findings) || !Number.isFinite(Date.parse(record.at)) || (gate === 'student' && !legacyStudent && !studentValid(record))) return { ok: false, error: `invalid ${gate} gate record` }
    if (record.artifactSha256 !== hash && !reviewHashAccepted(root, gate === 'student' ? 'script' : 'storyboard', gate, record.artifactSha256)) return { ok: false, error: `${gate} gate is stale` }
    if (record.schemaVersion === 3) {
      const state = checkpointState(root, gate === 'student' ? 'script' : 'storyboard')
      const relevant = state.blocking.filter(f => record.findings.some(item => item.id === f.id))
      return relevant.length ? { ok: false, error: `${relevant.length} open ${gate} findings`, record } : { ok: true, error: null, record }
    }
    const problems = gate === 'student' && !legacyStudent ? studentProblems(root, record) : []
    if (record.findings.some(f => f.severity === 'blocker')) problems.push('blocker finding')
    if (record.status !== 'pass') problems.push(`${gate} reviewer blocked`)
    if (problems.length) return { ok: false, error: problems.join('; '), record }
    return { ok: true, error: null, ...(legacyStudent ? { note: 'legacy student record: listener fields not checked' } : {}) }
  } catch (error) { return { ok: false, error: `${gate} gate: ${error.message}` } }
}

export function recordGate(root, { gate, reviewer, status, findings = [], retelling, sections }) {
  const checkpoint = gate === 'student' ? 'script' : 'storyboard'
  const state = checkpointState(root, checkpoint)
  if (state.round === 2 && (state.needsReview === null || state.reviewers.find(item => item.gate === gate)?.state === 'current')) throw new Error('checkpoint review limit reached')
  const artifactSha256 = artifactHash(root, gate)
  if (!nonempty(reviewer) || !['pass', 'block'].includes(status) || !validFindings(findings) || findings.some(f => !validFinding(f) || f.status !== 'open') || new Set(findings.map(f => f.id)).size !== findings.length) throw new Error('invalid reviewer, status, or unified findings')
  const record = { schemaVersion: 3, gate, reviewer, status, artifactSha256, findings: findings.map(f => ({ ...f })), at: new Date().toISOString() }
  if (gate === 'student') {
    Object.assign(record, { retelling, sections })
    if (!studentValid(record)) throw new Error('student requires retelling and per-section followed results with lostAt for unclear sections')
    const spoken = parseNarration(fs.readFileSync(path.join(root, 'narration.md'), 'utf8')).normalizedSpoken
    if (sections.some(s => nonempty(s.lostAt) && !containsExcerpt(spoken, s.lostAt))) throw new Error('student quotes must occur in spoken narration')
    const map = readMap(root)
    const key = map.sections?.find(s => s.role === 'key') ?? map.sections?.find(s => s.answers === 'central' || s.answers === 'centralQuestion' || s.answers === map.centralQuestion)
    const result = key && sections.find(s => s.sectionId === key.sectionId)
    if (key && result?.followed !== 'yes' && !record.findings.some(f => f.id === `key-${key.sectionId}`)) record.findings.push({ id: `key-${key.sectionId}`, severity: 'critical', criterion: 'key section comprehension', evidence: result?.lostAt || key.sectionId, impact: 'The listener could not follow the key section', fix: 'Clarify the key section', status: 'open' })
    if (Array.isArray(map.sections) && map.sections.some(s => !sections.some(result => result.sectionId === s.sectionId))) throw new Error('student must assess every mapped section')
  }
  save(root, record)
  checkpointState(root, checkpoint)
  return record
}

