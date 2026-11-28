import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const sha = (data) => createHash('sha256').update(data).digest('hex')
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
export const isSupervised = production => production?.approval === 'supervised'


export function approvalInputs(root) {
  const manifest = read(path.join(root, 'audio', 'manifest.json'))
  if (!Array.isArray(manifest?.chunks) || !manifest.chunks.length) throw new Error('audio/manifest.json has no synthesized clips')
  return {
    narrationSha256: sha(fs.readFileSync(path.join(root, 'narration.md'))),
    audioSha256: sha(manifest.chunks.map((chunk) => `${chunk.segmentId ?? chunk.id}:${chunk.sha256}`).join('\n')),
  }
}

export function approvalState(root) {
  if (!isSupervised(read(path.join(root, 'production.json')))) return { ok: true, autonomous: true }
  const record = read(path.join(root, 'qa', 'approval.json'))
  if (!record) return { ok: false, error: 'the user has not approved the narration and voice' }
  let current
  try { current = approvalInputs(root) } catch (error) { return { ok: false, error: error.message } }
  if (record.schemaVersion !== 1 || record.narrationSha256 !== current.narrationSha256 || record.audioSha256 !== current.audioSha256) {
    return { ok: false, error: 'qa/approval.json belongs to another narration or audio; the user must approve the current preview' }
  }
  return { ok: true, record }
}

export function writeApproval(root, by) {
  const record = { schemaVersion: 1, ...approvalInputs(root), by, at: new Date().toISOString() }
  fs.mkdirSync(path.join(root, 'qa'), { recursive: true })
  fs.writeFileSync(path.join(root, 'qa', 'approval.json'), `${JSON.stringify(record, null, 2)}\n`)
  return record
}
