import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { isSupervised } from './approval.mjs'

const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null } }
const hash = root => createHash('sha256').update(fs.readFileSync(path.join(root, 'storyboard.json'))).digest('hex')

export function storyboardApprovalState(root) {
  if (!isSupervised(read(path.join(root, 'production.json')))) return { ok: true, autonomous: true }
  const record = read(path.join(root, 'qa/storyboard-approval.json'))
  if (!record) return { ok: false, error: 'the user has not approved the storyboard' }
  let current
  try { current = hash(root) } catch (error) { return { ok: false, error: error.message } }
  if (record.schemaVersion !== 1 || record.storyboardSha256 !== current) return { ok: false, error: 'qa/storyboard-approval.json belongs to another storyboard; the user must approve the current preview' }
  return { ok: true, record }
}

export function writeStoryboardApproval(root, by) {
  const record = { schemaVersion: 1, storyboardSha256: hash(root), by, at: new Date().toISOString() }
  fs.mkdirSync(path.join(root, 'qa'), { recursive: true })
  fs.writeFileSync(path.join(root, 'qa/storyboard-approval.json'), `${JSON.stringify(record, null, 2)}\n`)
  return record
}
