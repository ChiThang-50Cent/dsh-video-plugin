import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'

const ledger = root => path.join(root, 'qa', 'issues.json')
const load = root => fs.existsSync(ledger(root)) ? JSON.parse(fs.readFileSync(ledger(root), 'utf8')) : { schemaVersion: 1, items: [] }

const pause = new Int32Array(new SharedArrayBuffer(4))
function withLedgerLock(root, operation) {
  fs.mkdirSync(path.dirname(ledger(root)), { recursive: true })
  const lock = ledger(root) + '.lock'
  let descriptor
  for (;;) {
    try { descriptor = fs.openSync(lock, 'wx'); break } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        const owner = Number(fs.readFileSync(lock, 'utf8'))
        if (owner > 0) {
          try { process.kill(owner, 0) } catch (error) { if (error.code === 'ESRCH') fs.unlinkSync(lock) }
        } else if (Date.now() - fs.statSync(lock).mtimeMs > 1000) fs.unlinkSync(lock)
      } catch (error) { if (error.code !== 'ENOENT') throw error }
      Atomics.wait(pause, 0, 0, 5)
    }
  }
  try {
    fs.writeFileSync(descriptor, String(process.pid))
    return operation()
  } finally {
    fs.closeSync(descriptor)
    fs.unlinkSync(lock)
  }
}

export function recordIssue(episodeDir, fields) {
  return withLedgerLock(episodeDir, () => appendIssue(episodeDir, fields))
}

function appendIssue(episodeDir, { stage, gate, scope, reason, output, command = null, attempts = null }) {
  if (![stage, gate, scope, reason].every(value => typeof value === 'string' && value.trim())) throw new Error('issue requires stage, gate, scope, and reason')
  const id = createHash('sha256').update(JSON.stringify([gate, scope, reason])).digest('hex')
  const state = load(episodeDir)
  const existing = state.items.find(item => item.id === id)
  if (existing) return existing
  const item = { id, stage, gate, scope, reason, output: output ?? '', command, attempts, at: new Date().toISOString(), status: 'open' }
  state.items.push(item)
  fs.mkdirSync(path.dirname(ledger(episodeDir)), { recursive: true })
  const temporary = `${ledger(episodeDir)}.${randomUUID()}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`)
  fs.renameSync(temporary, ledger(episodeDir))
  return item
}

export function readIssues(episodeDir) {
  if (fs.existsSync(path.join(episodeDir, 'qa', 'blocked.json'))) withLedgerLock(episodeDir, () => migrateLegacyBlock(episodeDir))
  return load(episodeDir).items
}

export function waived(episodeDir, gate, scope) {
  return readIssues(episodeDir).some(item => item.status === 'open' && item.gate === gate && item.scope === scope)
}

function migrateLegacyBlock(root) {
  const source = path.join(root, 'qa', 'blocked.json')
  if (!fs.existsSync(source)) return
  const raw = fs.readFileSync(source, 'utf8')
  let old
  try { old = JSON.parse(raw) } catch { old = { reason: 'Invalid legacy block evidence', output: raw } }
  const record = old && typeof old === 'object' ? old : { reason: 'Invalid legacy block evidence', output: raw }
  appendIssue(root, { stage: record.stage || 'legacy', gate: record.gate || 'legacy', scope: record.scope || (record.gate === 'checkpoint' ? ({ 'G0 narration': 'script', 'storyboard review': 'storyboard', 'independent cue review': 'master' }[record.stage] ?? 'legacy') : 'legacy'), reason: record.reason || 'Legacy production block', output: record.output ?? raw, command: record.command, attempts: record.attempts })
  const history = path.join(root, 'qa', 'blocked-history')
  fs.mkdirSync(history, { recursive: true })
  fs.writeFileSync(path.join(history, `${randomUUID()}.json`), `${JSON.stringify({ ...record, resolution: { by: 'auto', note: 'converted to issue', at: new Date().toISOString() } }, null, 2)}\n`)
  fs.unlinkSync(source)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [episode, ...args] = process.argv.slice(2)
    if (!episode) throw new Error('usage: issues.mjs <episode> --stage <stage> --gate <gate> --scope <scope> --reason <reason> --output <excerpt> [--command <command>] [--attempts <count>]')
    const fields = {}
    for (let index = 0; index < args.length; index += 2) {
      const key = args[index].slice(2)
      if (!args[index].startsWith('--') || !['stage', 'gate', 'scope', 'reason', 'output', 'command', 'attempts'].includes(key) || args[index + 1] === undefined) throw new Error('invalid issue option')
      fields[key] = key === 'attempts' ? Number(args[index + 1]) : args[index + 1]
    }
    console.log(JSON.stringify(recordIssue(episode, fields), null, 2))
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
