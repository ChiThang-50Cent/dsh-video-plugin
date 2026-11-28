import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const sha = (text) => createHash('sha256').update(text).digest('hex')

// One attempt per changed input: rechecking an unchanged input (`input` is its content or hash) is not a
// new attempt, so batch rechecks of untouched scenes never trip the budget. An edit that leaves the same
// failure is `repeated`.
export function noteAttempt(root, { scope, signature, input }) {
  if (typeof scope !== 'string' || !scope.trim() || typeof signature !== 'string' || !signature.trim()) throw new Error('attempt scope and signature are required')
  const file = path.join(root, 'qa', 'attempts.json')
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { schemaVersion: 1, scopes: {} }
  const hash = sha(signature.normalize('NFC').trim().replace(/\s+/gu, ' '))
  const history = state.scopes[scope] ?? []
  const [lastOutput, lastInput] = (history.at(-1) ?? '').split('@')
  const inputHash = input === undefined ? undefined : sha(String(input))
  const distinctOf = () => new Set(history.map((entry) => entry.split('@')[0])).size
  if (inputHash !== undefined && lastInput === inputHash) return { attempts: history.length, distinct: distinctOf(), repeated: false, exhausted: false }
  const repeated = lastOutput === hash
  history.push(inputHash === undefined ? hash : `${hash}@${inputHash}`)
  state.scopes[scope] = history
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`)
  const distinct = distinctOf()
  return { attempts: history.length, distinct, repeated, exhausted: distinct > 5 }
}
