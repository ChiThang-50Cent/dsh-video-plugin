import fs from 'node:fs'
import path from 'node:path'

export function appendRun(episodeDir, record) {
  const file = path.join(episodeDir, 'qa/runs.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, `${JSON.stringify({ ...record, at: new Date().toISOString() })}\n`)
}

export function readRuns(episodeDir) {
  const file = path.join(episodeDir, 'qa/runs.jsonl')
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line))
}
