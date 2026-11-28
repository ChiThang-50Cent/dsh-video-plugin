import fs from 'node:fs'
import { waived } from './issues.mjs'
import path from 'node:path'
import { createHash } from 'node:crypto'

export function masterSpeechState(root, masterFile) {
  const file = path.join(root, 'qa', 'master-speech.json')
  if (!fs.existsSync(file)) {
    if (masterFile && fs.existsSync(masterFile) && !fs.existsSync(path.join(root, 'qa', 'checkpoints', 'master.json'))) {
      try {
        const receipt = JSON.parse(fs.readFileSync(`${masterFile}.publish.json`, 'utf8'))
        const hash = createHash('sha256').update(fs.readFileSync(masterFile)).digest('hex')
        if (receipt.schemaVersion === 1 && receipt.platforms && typeof receipt.platforms === 'object' && Object.values(receipt.platforms).some(platform => platform?.sha256 === hash)) {
          return { ok: true, status: 'PASS', detail: 'Legacy published master matches its publish receipt; master speech was not checked.' }
        }
      } catch { /* No valid publish receipt. */ }
    }
    return { ok: false, status: 'missing', detail: 'Master speech has not been checked.' }
  }
  try {
    const report = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!masterFile || !fs.existsSync(masterFile)) return { ok: false, status: 'stale', detail: 'Master is missing.' }
    const hash = createHash('sha256').update(fs.readFileSync(masterFile)).digest('hex')
    if (report.schemaVersion !== 1 || report.masterSha256 !== hash || !Array.isArray(report.segments) || !['PASS', 'FAIL'].includes(report.status)) return { ok: false, status: 'stale', detail: 'Master speech evidence is invalid or does not match the master.' }
    return { ok: report.status === 'PASS' || waived(root, 'master-speech', 'master'), status: report.status, detail: `Master speech ${report.status}: ${report.segments.length} segments checked.` }
  } catch (error) { return { ok: false, status: 'stale', detail: `Cannot read master speech evidence: ${error.message}` } }
}
